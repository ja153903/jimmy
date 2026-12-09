import { randomUUID } from "node:crypto"
import { Data, Duration, Effect, FileSystem, Path, Result, Schema, Semaphore } from "effect"
import { ensurePullRequestCommits, mergeBase, patchId, viewPullRequest } from "../gate/observe.ts"
import { ciState, ciSummary } from "../gate/rules.ts"
import { runGate } from "../gate/run.ts"
import type { Contract, Sha } from "../gate/schema.ts"
import { unitBranch, type ReviewTier } from "../plan/derive.ts"
import type { Plan, Unit, UnitId } from "../plan/schema.ts"
import { runText, runToExit } from "../process.ts"
import {
  ContractOutput,
  decodeOutput,
  ImplementationOutput,
  launchAgent,
  VerdictOutput,
  type AgentEnvironment,
  type OutputSchema,
  type ImplementationOutput as Implementation
} from "./agent.ts"
import { blockDigest, buildAttestation, pullRequestBody } from "./attest.ts"
import { challengeBrief, contractBrief, implementBrief, reviewBrief, type BriefInput } from "./brief.ts"
import { deleteRef, fetch, git, HARDENED, isAncestor, revParse, seedClone, updateRef } from "./git.ts"
import { observeForge } from "./observe.ts"
import { appendEvent, readLedger, type AgentRole, type DispatchedAction, type LedgerEvent } from "./ledger.ts"
import { agentAction, launchCap, orphanedRuns, reconcile, runSpend, type Action, type Reconciliation } from "./reconcile.ts"
import { runVerify } from "./verify.ts"

// Executes one reconciler action and appends its outcome to the ledger. An
// agent's failure is a ledger event; only the runtime's own infrastructure
// (git, gh, the ledger file) fails the effect.

// The reviewer agent pins no model, so each tier names one; otherwise a deep
// review would run on whatever model the account defaults to.
const TIER_MODEL: Record<ReviewTier, string> = { fast: "sonnet", deep: "opus" }

export type RunContext = {
  readonly plan: Plan
  readonly planPath: string
  readonly spec: string
  readonly repo: string
  readonly stateRoot: string
  readonly ledgerPath: string
  // The operator lets absent or unfinished CI pass the gate; failed CI holds.
  readonly ciOptional: boolean
  // The whole run's list-price spend limit, across every agent run.
  readonly runBudgetUsd: number
  readonly environment: AgentEnvironment
}

// This tick's share of the run budget: each agent launch's cap, and what the
// whole run has left.
export type TickBudget = { readonly launchUsd: number; readonly remainingUsd: number }

export class RunStateMissing extends Data.TaggedError("RunStateMissing")<{ readonly reason: string }> {}

type Of<T extends LedgerEvent["type"]> = Extract<LedgerEvent, { type: T }>

type Locks = {
  // Serializes git writes to the main repository and ledger appends.
  readonly repo: Semaphore.Semaphore
  readonly ledger: Semaphore.Semaphore
}

const lastOf = <T extends LedgerEvent["type"]>(events: ReadonlyArray<LedgerEvent>, unit: UnitId, type: T): Of<T> | undefined =>
  events.filter((event): event is Of<T> => event.type === type && event.unit === unit).at(-1)

const refs = (plan: Plan, unit: UnitId) => {
  const root = `refs/jimmy/${plan.id}/${unit}`
  return { start: `${root}/start`, head: (sha: Sha) => `${root}/h/${sha}`, candidate: (session: string) => `${root}/c/${session}` }
}

const runFile = (path: Path.Path, context: RunContext, unit: UnitId, name: string) => path.join(context.stateRoot, "runs", unit, name)

const writeJson = (file: string, value: unknown) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    yield* fs.makeDirectory(path.dirname(file), { recursive: true })
    yield* fs.writeFileString(file, JSON.stringify(value, null, 2))
  })

const readJson = <S extends Schema.Top & { readonly DecodingServices: never }>(schema: S, file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const text = yield* fs.readFileString(file).pipe(Effect.mapError((error) => new RunStateMissing({ reason: `${file}: ${error.message}` })))
    const json = yield* Effect.try({ try: () => JSON.parse(text), catch: () => new RunStateMissing({ reason: `${file} is not JSON` }) })
    const decoded = decodeOutput(schema, json)
    if (Result.isFailure(decoded)) return yield* new RunStateMissing({ reason: `${file}: ${decoded.failure}` })
    return decoded.success
  })

export const executeAction = (context: RunContext, events: ReadonlyArray<LedgerEvent>, locks: Locks, budget: TickBudget, action: Action) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const { plan, repo, environment } = context
    const unit = plan.units.find((candidate) => candidate.id === action.unit)
    if (unit === undefined) return yield* new RunStateMissing({ reason: `unit ${action.unit} is not in the plan` })
    const unitRefs = refs(plan, unit.id)
    const branch = unitBranch(plan, unit.id)
    const brief: BriefInput = {
      unit,
      spec: context.spec,
      branch,
      limits: {
        budgetUsd: budget.launchUsd,
        agentTimeout: environment.agentTimeout,
        // Counted from before the clone is seeded, so it errs early.
        deadline: new Date(Date.now() + Duration.toMillis(environment.agentTimeout)),
        runRemainingUsd: budget.remainingUsd,
        runBudgetUsd: context.runBudgetUsd
      }
    }
    const repoWrite = locks.repo.withPermits(1)

    const meta = () => ({ unit: unit.id, revision: plan.revision, at: new Date().toISOString() })
    const emit = (event: LedgerEvent) => locks.ledger.withPermits(1)(appendEvent(context.ledgerPath, event))

    const contractOf = (session: string) => readJson(ContractOutput, runFile(path, context, unit.id, `${session}.contract.json`))
    const latestContract = Effect.gen(function* () {
      const event = lastOf(events, unit.id, "contract")
      return event === undefined ? undefined : yield* contractOf(event.session)
    })
    const latestImplementation = Effect.gen(function* () {
      const event = lastOf(events, unit.id, "implemented")
      if (event === undefined) return yield* new RunStateMissing({ reason: `${unit.id} has no implementation` })
      return yield* readJson(ImplementationOutput, runFile(path, context, unit.id, `${event.session}.implementation.json`))
    })
    const startSha = revParse(repo, unitRefs.start)

    // Appends dispatched, seeds a fresh clone at sha, runs the agent there,
    // and hands its structured output (or why there is none) to `after`. The
    // clone is removed once the outcome is in the ledger.
    const agentRun = <A, E extends { readonly message: string }, R>(spec: {
      readonly role: AgentRole
      readonly action: DispatchedAction
      readonly sha: Sha
      readonly branch: string | undefined
      readonly agent: string | undefined
      readonly model: string | undefined
      readonly readOnly: boolean
      readonly prompt: string
      readonly schema: OutputSchema
      readonly after: (session: string, dir: string, output: unknown) => Effect.Effect<Result.Result<A, string>, E, R>
    }) =>
      Effect.gen(function* () {
        const session = randomUUID()
        const dir = path.join(context.stateRoot, spec.role === "implementer" ? "clones" : "review", session)
        yield* emit({ ...meta(), type: "dispatched", role: spec.role, action: spec.action, session })
        const outcome = yield* Effect.gen(function* () {
          const seeded = yield* seedClone(repo, dir, spec.sha, spec.branch).pipe(Effect.result)
          if (Result.isFailure(seeded)) return Result.fail(`could not prepare the clone: ${seeded.failure.message}`)
          const run = yield* launchAgent(environment, { ...spec, session, cwd: dir, budgetUsd: budget.launchUsd })
          if (run.usage !== undefined) yield* emit({ ...meta(), type: "usage", role: spec.role, action: spec.action, session, ...run.usage })
          if (run.problems.length > 0) yield* emit({ ...meta(), type: "problems", role: spec.role, session, problems: run.problems })
          const output = run.output
          if (Result.isFailure(output)) return output
          // A runtime error while taking the result still ends this session,
          // so the unit is never left running; the error then fails the tick.
          return yield* spec.after(session, dir, output.success).pipe(
            Effect.tapError((cause) =>
              emit({ ...meta(), type: "agent-failed", role: spec.role, session, reason: `the runtime could not record the result: ${cause.message}` })
            )
          )
        }).pipe(Effect.ensuring(fs.remove(dir, { recursive: true, force: true }).pipe(Effect.ignore)))
        if (Result.isFailure(outcome)) yield* emit({ ...meta(), type: "agent-failed", role: spec.role, session, reason: outcome.failure })
      })

    switch (action.kind) {
      case "start": {
        if (action.parent === plan.target.base) {
          yield* repoWrite(fetch(repo, "origin", [`+refs/heads/${action.parent}:${unitRefs.start}`]))
        } else {
          const parentUnit = plan.units.find((candidate) => unitBranch(plan, candidate.id) === action.parent)
          const pushed = parentUnit === undefined ? undefined : lastOf(events, parentUnit.id, "pushed")
          if (pushed === undefined) return yield* new RunStateMissing({ reason: `${action.parent} has no pushed head` })
          yield* repoWrite(updateRef(repo, unitRefs.start, pushed.head))
        }
        return yield* emit({ ...meta(), type: "started", branch: action.branch, parent: action.parent, fingerprint: action.fingerprint, planDigest: action.planDigest })
      }
      case "write-contract":
      case "revise-contract": {
        const revise =
          action.kind === "revise-contract" ? { previous: yield* latestContract, findings: action.findings } : undefined
        return yield* agentRun({
          role: "implementer",
          action: action.kind,
          sha: yield* startSha,
          branch: undefined,
          agent: undefined,
          model: undefined,
          readOnly: true,
          prompt: contractBrief(brief, revise),
          schema: ContractOutput,
          after: (session, _dir, output) =>
            Effect.gen(function* () {
              const contract = decodeOutput(ContractOutput, output)
              if (Result.isFailure(contract)) return contract
              yield* writeJson(runFile(path, context, unit.id, `${session}.contract.json`), contract.success)
              yield* emit({ ...meta(), type: "contract", session })
              return Result.succeed(undefined)
            })
        })
      }
      case "challenge": {
        return yield* agentRun({
          role: "challenger",
          action: "challenge",
          sha: yield* startSha,
          branch: undefined,
          agent: "jimmy:reviewer",
          model: TIER_MODEL.deep,
          readOnly: true,
          prompt: challengeBrief(brief, yield* latestContract),
          schema: VerdictOutput,
          after: (session, _dir, output) =>
            Effect.gen(function* () {
              const verdict = decodeVerdict(output)
              if (Result.isFailure(verdict)) return verdict
              yield* emit({ ...meta(), type: "challenge", run: session, verdict: verdict.success.verdict, findings: verdict.success.findings })
              return Result.succeed(undefined)
            })
        })
      }
      case "implement":
      case "fix": {
        const start = yield* startSha
        const from = lastOf(events, unit.id, "implemented")?.head ?? start
        const contract = yield* latestContract
        return yield* agentRun({
          role: "implementer",
          action: action.kind,
          sha: from,
          branch,
          agent: undefined,
          model: undefined,
          readOnly: false,
          prompt: implementBrief(brief, contract, action.kind === "fix" ? { cause: action.cause, findings: action.findings, round: action.round } : undefined),
          schema: ImplementationOutput,
          after: (session, dir, output) =>
            Effect.gen(function* () {
              const decoded = decodeImplementation(unit, contract, output)
              if (Result.isFailure(decoded)) return decoded
              if (decoded.success.kind === "blocked") {
                // The run also ends as failed, so the session is closed even
                // if an operator later removes the blocked line to retry.
                yield* emit({ ...meta(), type: "blocked", reason: `the implementer reported: ${decoded.success.reason}` })
                return Result.fail(`reported blocked: ${decoded.success.reason}`)
              }
              const implementation = decoded.success.implementation
              const candidate = unitRefs.candidate(session)
              const head = yield* repoWrite(
                Effect.gen(function* () {
                  yield* fetch(repo, `file://${dir}`, [`+refs/heads/${branch}:${candidate}`])
                  return yield* revParse(repo, candidate)
                }).pipe(Effect.ensuring(deleteRef(repo, candidate).pipe(Effect.ignore)))
              ).pipe(Effect.result)
              if (Result.isFailure(head)) return Result.fail(`no commit on ${branch}: ${head.failure.message}`)
              if (head.success === from) return Result.fail(`${branch} did not move from ${from}`)
              if (!(yield* isAncestor(repo, start, head.success))) return Result.fail(`${head.success} does not descend from the parent ${start}`)
              yield* repoWrite(updateRef(repo, unitRefs.head(head.success), head.success))
              const { contract: revised, ...rest } = implementation
              yield* writeJson(runFile(path, context, unit.id, `${session}.implementation.json`), rest)
              if (revised !== undefined) {
                yield* writeJson(runFile(path, context, unit.id, `${session}.contract.json`), revised)
                yield* emit({ ...meta(), type: "contract", session })
              }
              yield* emit({ ...meta(), type: "implemented", session, head: head.success })
              return Result.succeed(undefined)
            })
        })
      }
      case "verify": {
        const dir = path.join(context.stateRoot, "verify", randomUUID())
        const checked = yield* runVerify({ environment, repo, dir, unit, head: action.head })
        return yield* emit({ ...meta(), type: "checked", head: action.head, outcome: checked.outcome, failures: checked.failures })
      }
      case "push": {
        const lease = `--force-with-lease=refs/heads/${action.branch}:${action.lease ?? ""}`
        const pushed = yield* repoWrite(
          runToExit("git", ["-C", repo, ...HARDENED, "push", "--quiet", "--no-verify", lease, "origin", `${action.head}:refs/heads/${action.branch}`])
        )
        if (pushed.exitCode === 0) return yield* emit({ ...meta(), type: "pushed", head: action.head })
        const stderr = pushed.stderr.trim()
        if (/stale info|\[rejected\]/.test(stderr)) {
          // A push that landed before the runtime died unrecorded fails its
          // lease on the retry; the branch is already where it should be.
          if ((yield* remoteHead(repo, action.branch)) === action.head) return yield* emit({ ...meta(), type: "pushed", head: action.head })
          return yield* emit({ ...meta(), type: "blocked", reason: `${action.branch} moved outside the runtime: ${stderr}` })
        }
        return yield* new RunStateMissing({ reason: `git push ${action.branch}: exit ${pushed.exitCode}: ${stderr}` })
      }
      case "open-pr": {
        const url = yield* runText(
          "gh",
          ["pr", "create", "-R", plan.target.repo, "--head", action.branch, "--base", action.base, "--title", `${unit.id}: ${unit.title}`, "--body-file", "-"],
          { stdin: new TextEncoder().encode(`${unit.id}: ${unit.title}\n\nOpened by \`jimmy run\`. The attestation block arrives after review.\n`) }
        )
        const number = Number(/\/pull\/(\d+)\s*$/.exec(url)?.[1])
        if (!Number.isInteger(number) || number < 1) return yield* new RunStateMissing({ reason: `gh pr create printed ${url.trim()}` })
        return yield* emit({ ...meta(), type: "pr", number })
      }
      case "adopt-pr":
        return yield* emit({ ...meta(), type: "pr", number: action.number })
      case "review": {
        const base = yield* pullRequestBase(context, locks, action.number, action.head)
        const range = `${base}..${action.head}`
        return yield* agentRun({
          role: "reviewer",
          action: "review",
          sha: action.head,
          branch: undefined,
          agent: "jimmy:reviewer",
          model: TIER_MODEL[action.tier],
          readOnly: true,
          prompt: reviewBrief(brief, yield* latestContract, range),
          schema: VerdictOutput,
          after: (session, _dir, output) =>
            Effect.gen(function* () {
              const verdict = decodeVerdict(output)
              if (Result.isFailure(verdict)) return verdict
              yield* emit({
                ...meta(),
                type: "review",
                run: session,
                tier: action.tier,
                // The runtime cannot observe whether the reviewer executed anything.
                mode: "static",
                range,
                head: action.head,
                verdict: verdict.success.verdict,
                findings: verdict.success.findings
              })
              return Result.succeed(undefined)
            })
        })
      }
      case "attest": {
        const base = yield* pullRequestBase(context, locks, action.number, action.head)
        const review = events.filter((event): event is Of<"review"> => event.type === "review" && event.unit === unit.id && event.head === action.head).at(-1)
        const contract = yield* latestContract
        if (review === undefined || contract === undefined) return yield* new RunStateMissing({ reason: `${unit.id} has no review or contract at ${action.head}` })
        const attestation = buildAttestation({
          plan,
          unit,
          head: action.head,
          base,
          patchId: yield* patchId(repo, base, action.head),
          contract,
          implementation: yield* latestImplementation,
          review,
          challenge: lastOf(events, unit.id, "challenge")
        })
        const body = pullRequestBody(unit, attestation)
        const digest = blockDigest(body)
        if (Result.isFailure(digest)) return yield* new RunStateMissing({ reason: digest.failure })
        yield* runText("gh", ["pr", "edit", String(action.number), "-R", plan.target.repo, "--body-file", "-"], { stdin: new TextEncoder().encode(body) })
        return yield* emit({ ...meta(), type: "attested", head: action.head, digest: digest.success })
      }
      case "gate": {
        const result = yield* repoWrite(runGate(action.number, context.planPath, { stack: true, ciOptional: context.ciOptional }, repo))
        const pr = yield* viewPullRequest(plan.target.repo, action.number)
        const ci = ciSummary(ciState(pr.statusCheckRollup, plan.target.required_checks))
        const attested = events.filter((event): event is Of<"attested"> => event.type === "attested" && event.unit === unit.id && event.head === action.head).at(-1)
        const digest = blockDigest(pr.body)
        // The block must be the one the runtime wrote at this head.
        const tampered =
          attested !== undefined && Result.isSuccess(digest) && digest.success === attested.digest
            ? []
            : [{ rule: "attestation", message: `PR #${action.number}'s attestation block is not the one the runtime wrote at ${action.head}` }]
        const failures = [...(result.kind === "held" ? result.failures.map((failure) => ({ rule: String(failure.rule), message: failure.message })) : []), ...tampered]
        return yield* emit({ ...meta(), type: "gated", head: action.head, result: failures.length === 0 ? "pass" : "hold", ci, failures })
      }
      default: {
        const exhaustive: never = action
        return exhaustive
      }
    }
  })

// The sha origin's branch points at, or undefined when it has none.
const remoteHead = (repo: string, branch: string) =>
  git(repo, ["ls-remote", "origin", `refs/heads/${branch}`]).pipe(Effect.map((text) => text.split("\t")[0]?.trim() || undefined))

// The merge-base of the PR's base and head, as the gate computes it.
const pullRequestBase = (context: RunContext, locks: Locks, number: number, head: Sha) =>
  Effect.gen(function* () {
    const pr = yield* viewPullRequest(context.plan.target.repo, number)
    yield* locks.repo.withPermits(1)(ensurePullRequestCommits(context.repo, number, pr))
    return yield* mergeBase(context.repo, pr.baseRefOid, head)
  })

const decodeVerdict = (output: unknown) => {
  const verdict = decodeOutput(VerdictOutput, output)
  if (Result.isSuccess(verdict) && verdict.success.verdict === "pass" && verdict.success.findings.length > 0) {
    return Result.fail("verdict pass came with findings")
  }
  return verdict
}

type Implemented = { readonly kind: "blocked"; readonly reason: string } | { readonly kind: "done"; readonly implementation: Implementation }

const decodeImplementation = (unit: Unit, contract: Contract | undefined, output: unknown): Result.Result<Implemented, string> => {
  const decoded = decodeOutput(ImplementationOutput, output)
  if (Result.isFailure(decoded)) return Result.fail(decoded.failure)
  if (decoded.success.blocked !== undefined) return Result.succeed({ kind: "blocked", reason: decoded.success.blocked.reason })
  const outOfRange = decoded.success.scenarios.flatMap((scenario) => scenario.evidence.filter((index) => index >= unit.verify.length).map((index) => `${scenario.id}: ${index}`))
  if (outOfRange.length > 0) return Result.fail(`scenario evidence names checks the unit does not have: ${outOfRange.join(", ")}`)
  if (contract === undefined && decoded.success.contract === undefined) return Result.fail("returned no contract, and the unit has none")
  return Result.succeed({ kind: "done", implementation: decoded.success })
}

// Leftover clones from an interrupted tick. Safe because the run lock keeps
// any other tick of this plan from running.
export const clearWorkDirectories = (stateRoot: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    for (const name of ["clones", "review", "verify"]) yield* fs.remove(path.join(stateRoot, name), { recursive: true, force: true })
  })

export const newLocks = Effect.all({ repo: Semaphore.make(1), ledger: Semaphore.make(1) })

const describeError = (error: { readonly _tag: string; readonly message: string }): string =>
  "reason" in error && typeof error.reason === "string" ? `${error._tag}: ${error.reason}` : `${error._tag}: ${error.message}`

export type TickResult = { readonly reconciliation: Reconciliation; readonly failures: ReadonlyArray<string> }

// Ends every agent run an earlier runtime process left without an outcome,
// so its unit is not reported running forever. Call only under the run lock.
const closeOrphanedRuns = (context: RunContext) =>
  Effect.gen(function* () {
    const orphans = orphanedRuns(yield* readLedger(context.ledgerPath))
    for (const orphan of orphans) {
      yield* appendEvent(context.ledgerPath, {
        type: "abandoned",
        unit: orphan.unit,
        revision: orphan.revision,
        at: new Date().toISOString(),
        role: orphan.role,
        session: orphan.session
      })
    }
  })

// Splits what the run budget has left among this tick's agent launches, so
// launches running side by side cannot overspend it together.
const tickBudget = (context: RunContext, events: ReadonlyArray<LedgerEvent>, actions: ReadonlyArray<Action>): TickBudget => {
  const budget = { runUsd: context.runBudgetUsd, perRunUsd: context.environment.budgetUsd }
  const spent = runSpend(events, budget.perRunUsd)
  const launches = actions.filter((action) => agentAction(action) !== undefined).length
  return { launchUsd: launchCap(budget, spent, launches), remainingUsd: Math.max(0, budget.runUsd - spent) }
}

// One tick: observe, reconcile, and run every action (four at a time). Every
// action settles and records its outcome before the tick returns; failures
// of the runtime's own infrastructure are collected, not thrown. Call only
// under the run lock. gateIntervalMs: see Clock.
export const runTick = (context: RunContext, planDigest: string, gateIntervalMs: number) =>
  Effect.gen(function* () {
    yield* clearWorkDirectories(context.stateRoot)
    yield* closeOrphanedRuns(context)
    const events = yield* readLedger(context.ledgerPath)
    const pullRequests = yield* observeForge(context.plan, events)
    const budget = { runUsd: context.runBudgetUsd, perRunUsd: context.environment.budgetUsd }
    const clock = { now: new Date(), gateIntervalMs }
    const reconciliation = reconcile({ plan: context.plan, budget, clock, planDigest, events, pullRequests })
    if (reconciliation.kind === "hold") return { reconciliation, failures: [] } satisfies TickResult
    const actions = reconciliation.units.flatMap(({ status }) => (status.kind === "act" ? [status.action] : []))
    const locks = yield* newLocks
    const share = tickBudget(context, events, actions)
    const results = yield* Effect.forEach(
      actions,
      (action) =>
        executeAction(context, events, locks, share, action).pipe(
          Effect.mapError((error) => `${action.unit} ${action.kind}: ${describeError(error)}`),
          Effect.result
        ),
      { concurrency: 4 }
    )
    return { reconciliation, failures: results.flatMap((result) => (Result.isFailure(result) ? [result.failure] : [])) } satisfies TickResult
  })

const actionsOf = (reconciliation: Reconciliation): ReadonlyArray<Action> =>
  reconciliation.kind === "units" ? reconciliation.units.flatMap(({ status }) => (status.kind === "act" ? [status.action] : [])) : []

// What the loop does after a tick. failed: the stop is an error, not an end.
// waitMs: how long to sleep first, until the earliest gate run is due when
// nothing but CI waits is left.
export type LoopStep =
  | { readonly kind: "continue"; readonly waitMs: number }
  | { readonly kind: "stop"; readonly reason: string; readonly failed: boolean }

const stop = (reason: string, failed = false): LoopStep => ({ kind: "stop", reason, failed })

// recorded: the ledger events the tick appended. Every action appends at
// least one, so a tick that ran actions and recorded nothing would repeat
// itself forever; the loop stops instead of capping ticks at a number.
export const loopStep = (tick: TickResult, recorded: ReadonlyArray<LedgerEvent>, now: Date): LoopStep => {
  if (tick.failures.length > 0) return stop("the runtime could not finish some actions", true)
  if (tick.reconciliation.kind === "hold") return stop("the run is held")
  if (tick.reconciliation.done) return stop("every unit is verified or blocked")
  if (actionsOf(tick.reconciliation).length === 0) {
    const dues = tick.reconciliation.units.flatMap(({ status }) => (status.kind === "waiting-ci" ? [status.until.getTime()] : []))
    return dues.length === 0 ? stop("no unit can act; the rest are waiting") : { kind: "continue", waitMs: Math.max(0, Math.min(...dues) - now.getTime()) }
  }
  if (recorded.length === 0) return stop("the last tick recorded nothing, so another would not progress", true)
  return { kind: "continue", waitMs: 0 }
}

// Ticks until loopStep stops. A unit whose gate held on CI gates again only
// after pollInterval, and the loop sleeps when nothing else can act. Call
// only under the run lock, which it holds across ticks.
export const runLoop = <E, R>(
  context: RunContext,
  planDigest: string,
  pollInterval: Duration.Duration,
  onTick: (tick: TickResult, index: number) => Effect.Effect<void, E, R>
) =>
  Effect.gen(function* () {
    for (let index = 1; ; index += 1) {
      const before = (yield* readLedger(context.ledgerPath)).length
      const tick = yield* runTick(context, planDigest, Duration.toMillis(pollInterval))
      const recorded = (yield* readLedger(context.ledgerPath)).slice(before)
      yield* onTick(tick, index)
      const step = loopStep(tick, recorded, new Date())
      if (step.kind === "stop") return { tick, reason: step.reason, failed: step.failed }
      if (step.waitMs > 0) yield* Effect.sleep(Duration.millis(step.waitMs))
    }
  })
