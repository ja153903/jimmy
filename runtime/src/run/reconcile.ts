import type { Sha } from "../gate/schema.ts"
import { parentBranch, reviewTier, unitBranch, type ReviewTier } from "../plan/derive.ts"
import type { Plan, Unit, UnitId } from "../plan/schema.ts"
import { unitFingerprint, type AgentRole, type DispatchedAction, type LedgerEvent } from "./ledger.ts"

// The reconciler: plan + ledger + forge in, each unit's next step out. It is
// pure and keeps no memory, so a tick after a crash computes the same answer.
// Stack mode: a dependent starts only once its dependency is verified, and
// nothing pushes after verification, so no branch ever needs a restack.

export const LIMITS = {
  challengeIssues: 2,
  fixes: 2,
  missingReviews: 3,
  // Sandbox or checkout errors while running verify at one head.
  checkErrors: 2,
  agentFailures: 2,
  // Gate runs at one head while CI is pending or a required check is absent.
  gateWaits: 30,
  // The least list-price spend worth launching an agent with; below it, the
  // run budget counts as spent.
  minLaunchUsd: 0.1,
  // How long the forge may keep showing an older head the runtime pushed
  // after a newer push, and how often to look again meanwhile.
  forgeLagMs: 5 * 60_000,
  forgeRecheckMs: 10_000
} as const

export type ForgePullRequest = {
  readonly number: number
  readonly head: Sha
  readonly state: string
  readonly isDraft: boolean
  readonly baseRefName: string
}

// runUsd: the whole run's spend limit. perRunUsd: one agent run's cap, which
// a run that recorded no usage is counted at.
export type RunBudget = { readonly runUsd: number; readonly perRunUsd: number }

// now: when this reconciliation runs. gateIntervalMs: how long a gate that
// held on CI waits before the next gate run, so a CI wait spends time, not
// ticks; 0 gates at once.
export type Clock = { readonly now: Date; readonly gateIntervalMs: number }

export type ReconcileInput = {
  readonly plan: Plan
  readonly budget: RunBudget
  readonly clock: Clock
  // sha256 of plan.yaml's bytes now; a unit started under another holds the run.
  readonly planDigest: string
  readonly events: ReadonlyArray<LedgerEvent>
  // PRs on each started unit's branch, from the plan repository's owner only.
  readonly pullRequests: ReadonlyMap<UnitId, ReadonlyArray<ForgePullRequest>>
}

export type Action =
  | {
      readonly kind: "start"
      readonly unit: UnitId
      readonly branch: string
      readonly parent: string
      readonly fingerprint: string
      readonly planDigest: string
    }
  | { readonly kind: "write-contract"; readonly unit: UnitId }
  | { readonly kind: "challenge"; readonly unit: UnitId; readonly round: number }
  | { readonly kind: "revise-contract"; readonly unit: UnitId; readonly findings: ReadonlyArray<string> }
  | { readonly kind: "implement"; readonly unit: UnitId }
  | { readonly kind: "fix"; readonly unit: UnitId; readonly cause: FixCause; readonly findings: ReadonlyArray<string>; readonly round: number }
  | { readonly kind: "verify"; readonly unit: UnitId; readonly head: Sha }
  | { readonly kind: "push"; readonly unit: UnitId; readonly branch: string; readonly head: Sha; readonly lease: Sha | null }
  | { readonly kind: "open-pr"; readonly unit: UnitId; readonly branch: string; readonly base: string }
  | { readonly kind: "adopt-pr"; readonly unit: UnitId; readonly number: number }
  | { readonly kind: "review"; readonly unit: UnitId; readonly number: number; readonly tier: ReviewTier; readonly head: Sha }
  | { readonly kind: "attest"; readonly unit: UnitId; readonly number: number; readonly head: Sha }
  | { readonly kind: "gate"; readonly unit: UnitId; readonly number: number; readonly head: Sha }

// Why a pushed implementation needs another round: review findings, failed CI,
// or a contract revised after the code was written.
export type FixCause = "review" | "ci" | "contract" | "checks"

export type UnitStatus =
  | { readonly kind: "act"; readonly action: Action }
  | { readonly kind: "waiting"; readonly reason: string }
  // Nothing to do until a time: the next gate run while CI catches up, or
  // another look while the forge catches up with a push.
  | { readonly kind: "polling"; readonly reason: string; readonly until: Date }
  | { readonly kind: "running"; readonly role: AgentRole; readonly session: string }
  | { readonly kind: "blocked"; readonly reason: string }
  | { readonly kind: "verified"; readonly head: Sha }

export type Reconciliation =
  | { readonly kind: "hold"; readonly reasons: ReadonlyArray<string> }
  | {
      readonly kind: "units"
      readonly units: ReadonlyArray<{ readonly unit: UnitId; readonly status: UnitStatus }>
      readonly done: boolean
    }

type Indexed = { readonly event: LedgerEvent; readonly index: number }
type Of<T extends LedgerEvent["type"]> = Extract<LedgerEvent, { type: T }>
type IndexedOf<T extends LedgerEvent["type"]> = { readonly event: Of<T>; readonly index: number }

const isType =
  <T extends LedgerEvent["type"]>(type: T) =>
  (entry: Indexed): entry is IndexedOf<T> =>
    entry.event.type === type

const all = <T extends LedgerEvent["type"]>(events: ReadonlyArray<Indexed>, type: T): ReadonlyArray<IndexedOf<T>> =>
  events.filter(isType(type))

const last = <T extends LedgerEvent["type"]>(events: ReadonlyArray<Indexed>, type: T): IndexedOf<T> | undefined =>
  all(events, type).at(-1)

const act = (action: Action): UnitStatus => ({ kind: "act", action })
const blocked = (reason: string): UnitStatus => ({ kind: "blocked", reason })

// The session id of a successful run that this event ends, by what the run
// was launched to do. A fix may revise the contract on its way, so only its
// implementation ends it.
const successSession = (action: DispatchedAction, event: LedgerEvent): string | undefined => {
  switch (action) {
    case "write-contract":
    case "revise-contract":
      return event.type === "contract" ? event.session : undefined
    case "implement":
    case "fix":
      return event.type === "implemented" ? event.session : undefined
    case "challenge":
      return event.type === "challenge" ? event.run : undefined
    case "review":
      return event.type === "review" ? event.run : undefined
    default: {
      const exhaustive: never = action
      return exhaustive
    }
  }
}

const ROLE_ACTIONS: Record<AgentRole, ReadonlyArray<DispatchedAction>> = {
  implementer: ["write-contract", "revise-contract", "implement", "fix"],
  challenger: ["challenge"],
  reviewer: ["review"]
}

// A success event counts only if its run did not fail afterwards: a fixer may
// write a contract and then crash, and that crash still counts.
const isSuccess = (role: AgentRole, event: LedgerEvent, failedSessions: ReadonlySet<string>): boolean =>
  ROLE_ACTIONS[role].some((action) => {
    const session = successSession(action, event)
    return session !== undefined && !failedSessions.has(session)
  })

const ROLES: ReadonlyArray<AgentRole> = ["implementer", "challenger", "reviewer"]

const running = (events: ReadonlyArray<Indexed>): UnitStatus | undefined => {
  const dispatched = last(events, "dispatched")
  if (dispatched === undefined) return undefined
  const { role, action, session } = dispatched.event
  const ended = events.some(
    (entry) =>
      entry.index > dispatched.index &&
      (successSession(action, entry.event) === session ||
        ((entry.event.type === "agent-failed" || entry.event.type === "abandoned") && entry.event.role === role && entry.event.session === session))
  )
  return ended ? undefined : { kind: "running", role, session }
}

const failedTooOften = (events: ReadonlyArray<Indexed>): UnitStatus | undefined => {
  for (const role of ROLES) {
    const failedSessions = new Set(
      events.flatMap((entry) => (entry.event.type === "agent-failed" && entry.event.role === role ? [entry.event.session] : []))
    )
    const lastSuccess = events.findLastIndex((entry) => isSuccess(role, entry.event, failedSessions))
    const failures = events
      .slice(lastSuccess + 1)
      .filter((entry) => entry.event.type === "agent-failed" && entry.event.role === role)
    if (failures.length >= LIMITS.agentFailures) return blocked(`the ${role} failed ${failures.length} times in a row`)
  }
  return undefined
}

const STILL: Record<FixCause, string> = {
  checks: "verify still fails",
  review: "review still finds issues",
  ci: "CI still fails",
  contract: "the code still predates its contract"
}

const fixOrBlock = (unit: Unit, events: ReadonlyArray<Indexed>, cause: FixCause, findings: ReadonlyArray<string>): UnitStatus => {
  const fixes = all(events, "implemented").length - 1
  return fixes >= LIMITS.fixes ? blocked(`${STILL[cause]} after ${fixes} fixes`) : act({ kind: "fix", unit: unit.id, cause, findings, round: fixes + 1 })
}

// The forge view of the unit's recorded PR. Anything the runtime did not do
// itself stops the unit for a human.
const checkPullRequest = (
  clock: Clock,
  events: ReadonlyArray<Indexed>,
  parent: string,
  recorded: number,
  pushedHead: Sha | undefined,
  pullRequests: ReadonlyArray<ForgePullRequest>
): UnitStatus | undefined => {
  const forge = pullRequests.find((candidate) => candidate.number === recorded)
  if (forge === undefined) return blocked(`PR #${recorded} is not on the forge`)
  if (forge.state !== "OPEN") return blocked(`PR #${recorded} is ${forge.state.toLowerCase()}`)
  if (forge.isDraft) return blocked(`PR #${recorded} is a draft`)
  if (forge.baseRefName !== parent) {
    return blocked(
      `PR #${recorded} targets ${forge.baseRefName}, not ${parent}; if its parent merged early, merge a stack only after every unit is verified`
    )
  }
  if (forge.head === pushedHead) return undefined
  // Right after a push the forge can still report the head before it. That
  // is lag, not someone else's push, while it is a head the runtime pushed
  // earlier and the latest push is recent.
  const latestPush = last(events, "pushed")
  const earlier = all(events, "pushed").some((entry) => entry.event.head === forge.head)
  const sincePush = latestPush === undefined ? Infinity : clock.now.getTime() - Date.parse(latestPush.event.at)
  if (earlier && sincePush < LIMITS.forgeLagMs) {
    return {
      kind: "polling",
      reason: `for the forge to show PR #${recorded} at ${pushedHead}; it still shows ${forge.head}`,
      until: new Date(clock.now.getTime() + LIMITS.forgeRecheckMs)
    }
  }
  return blocked(
    earlier
      ? `PR #${recorded} still shows the runtime's earlier head ${forge.head}, ${Math.round(sincePush / 60_000)} minutes after it pushed ${pushedHead}`
      : `PR #${recorded} head ${forge.head} was not pushed by the runtime`
  )
}

const deepContract = (unit: Unit, events: ReadonlyArray<Indexed>): UnitStatus | undefined => {
  const contract = last(events, "contract")
  if (contract === undefined) return act({ kind: "write-contract", unit: unit.id })
  const challenges = all(events, "challenge")
  const latest = challenges.at(-1)
  if (latest === undefined || latest.index < contract.index) {
    return act({ kind: "challenge", unit: unit.id, round: challenges.length + 1 })
  }
  if (latest.event.verdict === "pass") return undefined
  const issues = challenges.filter((entry) => entry.event.verdict === "issues").length
  return issues >= LIMITS.challengeIssues
    ? blocked(`the contract challenge found issues ${issues} times`)
    : act({ kind: "revise-contract", unit: unit.id, findings: latest.event.findings.map((finding) => finding.summary) })
}

const reviewAndGate = (clock: Clock, unit: Unit, events: ReadonlyArray<Indexed>, number: number, head: Sha): UnitStatus => {
  const reviews = all(events, "review").filter((entry) => entry.event.head === head)
  const review = reviews.at(-1)
  if (review === undefined) return act({ kind: "review", unit: unit.id, number, tier: reviewTier(unit), head })
  switch (review.event.verdict) {
    case "missing": {
      const missing = reviews.filter((entry) => entry.event.verdict === "missing").length
      return missing >= LIMITS.missingReviews
        ? blocked(`the reviewer returned no verdict ${missing} times`)
        : act({ kind: "review", unit: unit.id, number, tier: reviewTier(unit), head })
    }
    case "issues":
      return fixOrBlock(unit, events, "review", review.event.findings.map((finding) => finding.summary))
    case "pass":
      break
    default: {
      const exhaustive: never = review.event.verdict
      return exhaustive
    }
  }
  if (!all(events, "attested").some((entry) => entry.event.head === head)) return act({ kind: "attest", unit: unit.id, number, head })
  const gates = all(events, "gated").filter((entry) => entry.event.head === head)
  const gate = gates.at(-1)
  if (gate === undefined) return act({ kind: "gate", unit: unit.id, number, head })
  if (gate.event.result === "pass") return { kind: "verified", head }
  const beyondCi = gate.event.failures.filter((failure) => failure.rule !== "1")
  if (beyondCi.length > 0) return blocked(`the gate holds: ${beyondCi.map((failure) => failure.message).join("; ")}`)
  switch (gate.event.ci) {
    case "failed":
      return fixOrBlock(unit, events, "ci", gate.event.failures.map((failure) => failure.message))
    case "green":
    case "none":
    case "missing":
    case "pending": {
      if (gates.length >= LIMITS.gateWaits) return blocked(`CI did not pass after ${gates.length} gate runs at ${head}`)
      const due = Date.parse(gate.event.at) + clock.gateIntervalMs
      return due > clock.now.getTime()
        ? { kind: "polling", reason: "for CI; the next gate run is due", until: new Date(due) }
        : act({ kind: "gate", unit: unit.id, number, head })
    }
    default: {
      const exhaustive: never = gate.event.ci
      return exhaustive
    }
  }
}

const startedStatus = (input: ReconcileInput, unit: Unit, events: ReadonlyArray<Indexed>): UnitStatus => {
  const pushedHead = last(events, "pushed")?.event.head
  if (pushedHead !== undefined && all(events, "gated").some((entry) => entry.event.head === pushedHead && entry.event.result === "pass")) {
    return { kind: "verified", head: pushedHead }
  }
  const inFlight = running(events)
  if (inFlight !== undefined) return inFlight

  const branch = unitBranch(input.plan, unit.id)
  const parent = parentBranch(input.plan, unit)
  const pullRequests = input.pullRequests.get(unit.id) ?? []
  const recorded = last(events, "pr")?.event.number
  if (recorded !== undefined) {
    const forgeProblem = checkPullRequest(input.clock, events, parent, recorded, pushedHead, pullRequests)
    if (forgeProblem !== undefined) return forgeProblem
  }

  if (reviewTier(unit) === "deep") {
    const contract = deepContract(unit, events)
    if (contract !== undefined) return contract
  }
  const implemented = last(events, "implemented")
  if (implemented === undefined) return act({ kind: "implement", unit: unit.id })
  // Code written before the latest contract was built against a contract
  // that has since changed; it is never pushed or reviewed as is.
  const contract = last(events, "contract")
  if (contract !== undefined && implemented.index < contract.index) {
    return recorded === undefined
      ? act({ kind: "implement", unit: unit.id })
      : fixOrBlock(unit, events, "contract", ["the contract changed after this code was written; implement it again"])
  }
  if (implemented.event.head !== pushedHead) {
    const head = implemented.event.head
    const checks = all(events, "checked").filter((entry) => entry.event.head === head)
    const latest = checks.at(-1)
    if (latest === undefined) return act({ kind: "verify", unit: unit.id, head })
    switch (latest.event.outcome) {
      case "error": {
        const errors = checks.filter((entry) => entry.event.outcome === "error").length
        return errors >= LIMITS.checkErrors
          ? blocked(`verify could not run at ${head}: ${latest.event.failures.join("; ")}`)
          : act({ kind: "verify", unit: unit.id, head })
      }
      case "failed":
        return fixOrBlock(unit, events, "checks", latest.event.failures)
      case "passed":
        return act({ kind: "push", unit: unit.id, branch, head, lease: pushedHead ?? null })
      default: {
        const exhaustive: never = latest.event.outcome
        return exhaustive
      }
    }
  }
  if (recorded === undefined) {
    const open = pullRequests.filter((candidate) => candidate.state === "OPEN")
    const [only, ...others] = open
    if (only === undefined) return act({ kind: "open-pr", unit: unit.id, branch, base: parent })
    if (others.length > 0) return blocked(`${open.length} open PRs on ${branch}`)
    return only.head === pushedHead
      ? act({ kind: "adopt-pr", unit: unit.id, number: only.number })
      : blocked(`open PR #${only.number} on ${branch} was not opened by the runtime`)
  }
  return reviewAndGate(input.clock, unit, events, recorded, implemented.event.head)
}

const runLevelHolds = (plan: Plan, planDigest: string, events: ReadonlyArray<LedgerEvent>): ReadonlyArray<string> => {
  const units = new Map(plan.units.map((unit) => [unit.id, unit]))
  const revisions = [...new Set(events.map((event) => event.revision))].filter((revision) => revision !== plan.revision)
  const unknown = [...new Set(events.map((event) => event.unit))].filter((id) => !units.has(id))
  const changed = events.flatMap((event) => {
    if (event.type !== "started") return []
    const unit = units.get(event.unit)
    if (unit === undefined) return []
    const same =
      unitFingerprint(unit) === event.fingerprint &&
      unitBranch(plan, unit.id) === event.branch &&
      parentBranch(plan, unit) === event.parent
    return same ? [] : [event.unit]
  })
  const edited = events.some((event) => event.type === "started" && event.planDigest !== planDigest)
  return [
    ...(edited ? ["plan.yaml changed since a unit started; replanning is not supported yet"] : []),
    ...revisions.map((revision) => `the ledger has events from plan revision ${revision}; replanning is not supported yet`),
    ...unknown.map((id) => `the ledger names unit ${id}, which is not in the plan`),
    ...changed.map((id) => `unit ${id} changed since it started; replanning is not supported yet`)
  ]
}

// The agent run an action launches, if it launches one.
export const agentAction = (action: Action): DispatchedAction | undefined => {
  switch (action.kind) {
    case "write-contract":
    case "revise-contract":
    case "implement":
    case "fix":
    case "challenge":
    case "review":
      return action.kind
    case "start":
    case "verify":
    case "push":
    case "open-pr":
    case "adopt-pr":
    case "attest":
    case "gate":
      return undefined
    default: {
      const exhaustive: never = action
      return exhaustive
    }
  }
}

// List-price spend so far. A dispatched run with no usage event, because it
// was stopped or died with the runtime, counts at the per-run cap.
export const runSpend = (events: ReadonlyArray<LedgerEvent>, perRunUsd: number): number => {
  const measured = new Map<string, number>(
    events.flatMap((event) => (event.type === "usage" ? [[event.session, event.models.reduce((sum, model) => sum + model.costUsd, 0)]] : []))
  )
  return events.reduce((sum, event) => (event.type === "dispatched" ? sum + (measured.get(event.session) ?? perRunUsd) : sum), 0)
}

// Agent runs dispatched with no outcome. Under the run lock nothing else is
// running, so each one died with an earlier runtime process.
export type OrphanedRun = { readonly unit: UnitId; readonly revision: number; readonly role: AgentRole; readonly session: string }

export const orphanedRuns = (events: ReadonlyArray<LedgerEvent>): ReadonlyArray<OrphanedRun> => {
  const indexed = events.map((event, index) => ({ event, index }))
  const units = [...new Set(events.map((event) => event.unit))]
  return units.flatMap((unit) => {
    const dispatched = last(indexed.filter((entry) => entry.event.unit === unit), "dispatched")
    const status = running(indexed.filter((entry) => entry.event.unit === unit))
    return status?.kind === "running" && dispatched !== undefined
      ? [{ unit, revision: dispatched.event.revision, role: status.role, session: status.session }]
      : []
  })
}

// Each of this tick's agent launches gets an equal share of what the run
// budget has left, at most the per-run cap, rounded down to the cent so the
// shares never add up to more than is left. The epsilon keeps float error
// (5.1 - 5 is 0.0999...) from costing a cent.
export const launchCap = (budget: RunBudget, spent: number, launches: number): number =>
  Math.floor(Math.min(budget.perRunUsd, Math.max(0, budget.runUsd - spent) / Math.max(1, launches)) * 100 + 1e-6) / 100

const isAgentLaunch = (status: UnitStatus): boolean => status.kind === "act" && agentAction(status.action) !== undefined

// Holds every agent launch when their shares would fall below the least
// worth launching with; the runtime's own steps go on.
type UnitEntry = { readonly unit: UnitId; readonly status: UnitStatus }

const withinBudget = (budget: RunBudget, spent: number, units: ReadonlyArray<UnitEntry>): ReadonlyArray<UnitEntry> => {
  const launches = units.filter((entry) => isAgentLaunch(entry.status)).length
  if (launches === 0 || launchCap(budget, spent, launches) >= LIMITS.minLaunchUsd) return units
  const reason = `the run budget is spent: $${spent.toFixed(2)} of $${budget.runUsd} at list price, too little left to launch ${launches} agent${launches === 1 ? "" : "s"}`
  return units.map((entry) => (isAgentLaunch(entry.status) ? { unit: entry.unit, status: { kind: "waiting", reason } } : entry))
}

export const reconcile = (input: ReconcileInput): Reconciliation => {
  const { plan } = input
  const reasons = runLevelHolds(plan, input.planDigest, input.events)
  if (reasons.length > 0) return { kind: "hold", reasons }

  const indexed = input.events.map((event, index) => ({ event, index }))
  const statuses = new Map<UnitId, UnitStatus>()
  const statusOf = (unit: Unit): UnitStatus => {
    const known = statuses.get(unit.id)
    if (known !== undefined) return known
    const events = indexed.filter((entry) => entry.event.unit === unit.id)
    const reason = last(events, "blocked")
    const status =
      reason !== undefined
        ? blocked(reason.event.reason)
        : (failedTooOften(events) ??
          (events.some((entry) => entry.event.type === "started") ? startedStatus(input, unit, events) : notStartedStatus(unit)))
    statuses.set(unit.id, status)
    return status
  }
  // The plan passed validation, so the graph is acyclic and this recursion ends.
  const notStartedStatus = (unit: Unit): UnitStatus => {
    const dependencies = plan.units.filter((candidate) => unit.depends_on.includes(candidate.id))
    const stuck = dependencies.find((dependency) => statusOf(dependency).kind === "blocked")
    if (stuck !== undefined) return blocked(`depends on ${stuck.id}, which is blocked`)
    const pending = dependencies.filter((dependency) => statusOf(dependency).kind !== "verified")
    if (pending.length > 0) return { kind: "waiting", reason: `waits for ${pending.map((dependency) => dependency.id).join(", ")} to be verified` }
    return act({
      kind: "start",
      unit: unit.id,
      branch: unitBranch(plan, unit.id),
      parent: parentBranch(plan, unit),
      fingerprint: unitFingerprint(unit),
      planDigest: input.planDigest
    })
  }

  const spent = runSpend(input.events, input.budget.perRunUsd)
  const units = withinBudget(input.budget, spent, plan.units.map((unit) => ({ unit: unit.id, status: statusOf(unit) })))
  return {
    kind: "units",
    units,
    done: units.every(({ status }) => status.kind === "verified" || status.kind === "blocked")
  }
}
