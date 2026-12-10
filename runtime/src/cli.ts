#!/usr/bin/env node
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Duration, Effect, FileSystem, Option, Path, Schema } from "effect"
import { Argument, Command, Flag } from "effect/cli"
import { formatGate } from "./gate/report.ts"
import type { GateMode } from "./gate/rules.ts"
import { runGate } from "./gate/run.ts"
import { cleanFailed, cleanPlans, formatClean } from "./run/clean.ts"
import { runContext } from "./run/context.ts"
import { runLoop, runTick } from "./run/execute.ts"
import { readLedger, type LedgerEvent } from "./run/ledger.ts"
import { withRunLock } from "./run/lock.ts"
import { observeForge } from "./run/observe.ts"
import { reconcile } from "./run/reconcile.ts"
import { formatLedger, formatRun, formatTick } from "./run/report.ts"
import { derivePlan } from "./plan/derive.ts"
import { loadPlan, PlanUnreadable, readSpecFile, sha256Hex } from "./plan/load.ts"
import { formatFailures, formatPass } from "./plan/report.ts"
import { PlanId } from "./plan/schema.ts"
import { validatePlan, type Mode } from "./plan/validate.ts"

// Exit codes: 0 pass, 1 rule failures, 2 anything else: the plan cannot be
// read or parsed, gh or git failed, the command was misused, or the tool
// crashed. Callers treat any nonzero exit as hold.
const EXIT = { pass: 0, failures: 1, error: 2 } as const

const setExitCode = (code: number) => Effect.sync(() => {
  process.exitCode = code
})

const checkPlan = (planPath: string, mode: Mode) =>
  Effect.gen(function* () {
    const loaded = yield* loadPlan(planPath)
    const spec = yield* readSpecFile(loaded)
    const failures = validatePlan(loaded.plan, spec, mode)
    if (failures.length > 0) {
      yield* Console.log(formatFailures(failures))
      return yield* setExitCode(EXIT.failures)
    }
    yield* Console.log(formatPass(loaded.plan, mode, derivePlan(loaded.plan)))
    return yield* setExitCode(EXIT.pass)
  }).pipe(
    Effect.catchTags({
      PlanUnreadable: (error) =>
        Console.error(`cannot read ${error.path}: ${error.reason}`).pipe(Effect.andThen(setExitCode(EXIT.error))),
      PlanMalformed: (error) =>
        Console.error([`${error.path} is not a valid plan:`, ...error.issues].join("\n")).pipe(
          Effect.andThen(setExitCode(EXIT.error))
        )
    })
  )

const reportError = (message: string) => Console.error(message).pipe(Effect.andThen(setExitCode(EXIT.error)))

const gatePullRequest = (number: number, planPath: string, mode: GateMode) =>
  Effect.gen(function* () {
    const result = yield* runGate(number, planPath, mode)
    yield* Console.log(formatGate(number, result))
    return yield* setExitCode(result.kind === "passed" ? EXIT.pass : EXIT.failures)
  }).pipe(
    Effect.catchTags({
      PlanUnreadable: (error) => reportError(`cannot read ${error.path}: ${error.reason}`),
      PlanMalformed: (error) => reportError([`${error.path} is not a valid plan:`, ...error.issues].join("\n")),
      ProcessFailed: (error) => reportError(`${error.command} failed: ${error.reason}`),
      ForgeMalformed: (error) => reportError(`gh returned an unexpected pull request: ${error.reason}`),
      CommitsUnavailable: (error) => reportError(`cannot observe the PR's commits: ${error.reason}`)
    })
  )

const gate = Command.make(
  "gate",
  {
    pr: Argument.Int("pr").pipe(Argument.withDescription("The PR number")),
    plan: Flag.String("plan").pipe(Flag.withDescription("The plan.yaml the PR's unit belongs to")),
    stack: Flag.Boolean("stack").pipe(Flag.withDefault(false), Flag.withDescription("Expect the PR to target its dependency's branch")),
    ciOptional: Flag.Boolean("ci-optional").pipe(Flag.withDefault(false), Flag.withDescription("Let missing or unfinished CI pass; failed CI still holds"))
  },
  ({ pr, plan, stack, ciOptional }) => gatePullRequest(pr, plan, { stack, ciOptional })
)

type RunOptions = {
  readonly dryRun: boolean
  readonly once: boolean
  readonly pollSeconds: number
  readonly allowDomains: ReadonlyArray<string>
  readonly budgetUsd: number
  readonly runBudgetUsd: number
  readonly checkTimeoutSeconds: number
  readonly ciOptional: boolean
}

// Stack mode only: every unit has at most one dependency. Without --dry-run,
// one tick: every action the reconciler names runs once.
const runPlan = (planPath: string, options: RunOptions) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const fs = yield* FileSystem.FileSystem
    const loaded = yield* loadPlan(planPath)
    const { plan } = loaded
    const spec = yield* readSpecFile(loaded)
    const failures = validatePlan(plan, spec, { draft: false, stack: true })
    if (failures.length > 0) {
      yield* Console.log(formatFailures(failures))
      return yield* setExitCode(EXIT.failures)
    }
    const planDigest = sha256Hex(yield* fs.readFile(planPath).pipe(Effect.mapError((error) => new PlanUnreadable({ path: planPath, reason: error.message }))))
    const ledgerPath = path.join(loaded.planDir, "ledger.jsonl")
    const revision = `${plan.id}@${plan.revision}`
    const budget = { runUsd: options.runBudgetUsd, perRunUsd: options.budgetUsd }
    const printLedger = (events: ReadonlyArray<LedgerEvent>) => {
      const text = formatLedger(events, budget)
      return text === "" ? Effect.void : Console.log(text)
    }
    if (options.dryRun) {
      const events = yield* readLedger(ledgerPath)
      const pullRequests = yield* observeForge(plan, events)
      // A manual tick gates at once; only the loop spaces CI waits out.
      const clock = { now: new Date(), gateIntervalMs: 0 }
      yield* Console.log(formatRun(revision, reconcile({ plan, budget, clock, planDigest, events, pullRequests }), true))
      yield* printLedger(events)
      return yield* setExitCode(EXIT.pass)
    }
    const specPath = path.join(loaded.planDir, plan.spec.path)
    const specText = yield* fs.readFileString(specPath).pipe(Effect.mapError((error) => new PlanUnreadable({ path: specPath, reason: error.message })))
    const context = yield* runContext({ plan, planPath: path.resolve(planPath), planDir: loaded.planDir, spec: specText, ledgerPath, ...options })
    const reportFailures = (failures: ReadonlyArray<string>) =>
      reportError(["The runtime could not finish these actions:", ...failures.map((failure) => `  ${failure}`)].join("\n"))
    if (options.once) {
      const tick = yield* withRunLock(context.stateRoot, runTick(context, planDigest, 0))
      yield* Console.log(formatRun(revision, tick.reconciliation, false))
      yield* printLedger(yield* readLedger(ledgerPath))
      return yield* tick.failures.length === 0 ? setExitCode(EXIT.pass) : reportFailures(tick.failures)
    }
    const printTick = (tick: { readonly reconciliation: Parameters<typeof formatTick>[1] }, index: number) => {
      const text = formatTick(index, tick.reconciliation)
      return text === "" ? Effect.void : Console.log(text)
    }
    const ended = yield* withRunLock(context.stateRoot, runLoop(context, planDigest, Duration.seconds(Math.max(0, options.pollSeconds)), printTick))
    yield* Console.log(formatRun(revision, ended.tick.reconciliation, false))
    yield* Console.log(`Stopped: ${ended.reason}.`)
    yield* printLedger(yield* readLedger(ledgerPath))
    if (ended.tick.failures.length > 0) return yield* reportFailures(ended.tick.failures)
    return yield* setExitCode(ended.failed ? EXIT.error : EXIT.pass)
  }).pipe(
    Effect.catchTags({
      PlanUnreadable: (error) => reportError(`cannot read ${error.path}: ${error.reason}`),
      PlanMalformed: (error) => reportError([`${error.path} is not a valid plan:`, ...error.issues].join("\n")),
      LedgerUnreadable: (error) => reportError(`cannot read ${error.path}: ${error.reason}`),
      LedgerMalformed: (error) => reportError([`${error.path} is not a valid ledger:`, ...error.issues].join("\n")),
      ProcessFailed: (error) => reportError(`${error.command} failed: ${error.reason}`),
      ForgeMalformed: (error) => reportError(`gh returned unexpected pull requests: ${error.reason}`),
      RunLocked: (error) => reportError(`another jimmy run (pid ${error.pid}) holds ${error.path}; delete the file if that process is not running jimmy`),
      PlatformError: (error) => reportError(`the run's files: ${error.message}`)
    })
  )

const run = Command.make(
  "run",
  {
    plan: Argument.String("plan").pipe(Argument.withDescription("The plan.yaml to run")),
    dryRun: Flag.Boolean("dry-run").pipe(Flag.withDefault(false), Flag.withDescription("Print each unit's next action; start, push, and record nothing")),
    once: Flag.Boolean("once").pipe(Flag.withDefault(false), Flag.withDescription("Run one tick and exit instead of looping")),
    pollSeconds: Flag.Int("poll-seconds").pipe(Flag.withDefault(60), Flag.withDescription("Seconds between gate runs while a unit waits on CI")),
    allowDomains: Flag.String("allow-domain").pipe(Flag.atLeast(0), Flag.withDescription("A host agents and verify commands may reach; repeat for several")),
    budgetUsd: Flag.Int("budget-usd").pipe(Flag.withDefault(5), Flag.withDescription("Spend cap for each agent run, in whole dollars")),
    runBudgetUsd: Flag.Int("run-budget-usd").pipe(Flag.withDefault(50), Flag.withDescription("Spend cap for the whole run at list price, in whole dollars")),
    checkTimeoutSeconds: Flag.Int("check-timeout-seconds").pipe(Flag.withDefault(1200), Flag.withDescription("A verify command that runs longer fails")),
    ciOptional: Flag.Boolean("ci-optional").pipe(Flag.withDefault(false), Flag.withDescription("Let missing or unfinished CI pass the gate; failed CI still holds"))
  },
  ({ plan, dryRun, once, pollSeconds, allowDomains, budgetUsd, runBudgetUsd, checkTimeoutSeconds, ciOptional }) =>
    runPlan(plan, { dryRun, once, pollSeconds, allowDomains, budgetUsd, runBudgetUsd, checkTimeoutSeconds, ciOptional })
)

const isPlanId = Schema.is(PlanId)

const cleanState = (input: { readonly plan: Option.Option<string>; readonly all: boolean; readonly force: boolean; readonly apply: boolean }) =>
  Effect.gen(function* () {
    const plan = Option.getOrUndefined(input.plan)
    if (plan !== undefined && !isPlanId(plan)) return yield* reportError(`${plan} is not a plan id`)
    if (input.all && plan === undefined) return yield* reportError("--all needs --plan <id>")
    if (input.force && !input.all) return yield* reportError("--force only applies with --all")
    const options = { plan, all: input.all, force: input.force, apply: input.apply }
    const reports = yield* cleanPlans(options)
    yield* Console.log(formatClean(reports, options.apply))
    return yield* setExitCode(cleanFailed(options, reports) ? EXIT.error : EXIT.pass)
  }).pipe(
    Effect.catchTags({
      ProcessFailed: (error) => reportError(`${error.command} failed: ${error.reason}`),
      PlatformError: (error) => reportError(`the run's files: ${error.message}`)
    })
  )

const clean = Command.make(
  "clean",
  {
    plan: Flag.String("plan").pipe(Flag.optional, Flag.withDescription("Clean only this plan id")),
    all: Flag.Boolean("all").pipe(Flag.withDefault(false), Flag.withDescription("With --plan, also remove runs/ and refs/jimmy/<id>/ once the plan cannot resume")),
    force: Flag.Boolean("force").pipe(Flag.withDefault(false), Flag.withDescription("With --all, purge state that records no plan file")),
    apply: Flag.Boolean("apply").pipe(Flag.withDefault(false), Flag.withDescription("Remove what the preview lists; without it nothing is removed"))
  },
  (input) => cleanState(input)
)

const check = Command.make(
  "check",
  {
    plan: Argument.String("plan").pipe(Argument.withDescription("The plan.yaml to check")),
    draft: Flag.Boolean("draft").pipe(Flag.withDefault(false), Flag.withDescription("Check a plan before approval, with its approval fields empty")),
    stack: Flag.Boolean("stack").pipe(Flag.withDefault(false), Flag.withDescription("Also require one dependency per unit, as jimmy run does"))
  },
  ({ plan, draft, stack }) => checkPlan(plan, { draft, stack })
)

const jimmy = Command.make("jimmy").pipe(
  Command.withSubcommands([Command.make("plan").pipe(Command.withSubcommands([check])), gate, run, clean])
)

Command.run(jimmy, { version: "0.1.0" }).pipe(
  // The CLI framework has already printed the usage error.
  Effect.catch(() => setExitCode(EXIT.error)),
  Effect.catchDefect((defect) => Console.error(String(defect)).pipe(Effect.andThen(setExitCode(EXIT.error)))),
  Effect.provide(NodeServices.layer),
  NodeRuntime.runMain
)
