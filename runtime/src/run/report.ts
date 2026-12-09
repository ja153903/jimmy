import type { LedgerEvent } from "./ledger.ts"
import { runSpend, type Action, type FixCause, type Reconciliation, type RunBudget, type UnitStatus } from "./reconcile.ts"

// Pure text for `jimmy run`.

const FIX_LABEL: Record<FixCause, string> = {
  review: "review findings",
  ci: "CI failures",
  contract: "code that predates its contract",
  checks: "failing verify commands"
}

export const describeAction = (action: Action): string => {
  switch (action.kind) {
    case "start":
      return `start ${action.branch} from ${action.parent}`
    case "write-contract":
      return "implementer writes the contract"
    case "challenge":
      return `challenger reviews the contract (round ${action.round})`
    case "revise-contract":
      return `implementer revises the contract: ${action.findings.join("; ")}`
    case "implement":
      return "implementer implements the unit"
    case "fix":
      return `implementer fixes ${FIX_LABEL[action.cause]} (round ${action.round}): ${action.findings.join("; ")}`
    case "verify":
      return `run the verify commands in the sandbox at ${action.head}`
    case "push":
      return `push ${action.head} to ${action.branch}${action.lease === null ? "" : ` (lease ${action.lease})`}`
    case "open-pr":
      return `open a PR from ${action.branch} into ${action.base}`
    case "adopt-pr":
      return `record PR #${action.number}, already open for the pushed head`
    case "review":
      return `${action.tier} reviewer reviews PR #${action.number} at ${action.head}`
    case "attest":
      return `write the attestation on PR #${action.number} at ${action.head}`
    case "gate":
      return `gate PR #${action.number} at ${action.head}`
    default: {
      const exhaustive: never = action
      return exhaustive
    }
  }
}

const describeStatus = (status: UnitStatus): [string, string] => {
  switch (status.kind) {
    case "act":
      return ["next", describeAction(status.action)]
    case "waiting":
      return ["waiting", status.reason]
    case "waiting-ci":
      return ["waiting", `for CI; the next gate run is due at ${status.until.toISOString()}`]
    case "running":
      return ["running", `${status.role} session ${status.session}`]
    case "blocked":
      return ["blocked", status.reason]
    case "verified":
      return ["verified", `at ${status.head}`]
    default: {
      const exhaustive: never = status
      return exhaustive
    }
  }
}

export const formatRun = (revision: string, reconciliation: Reconciliation, dryRun: boolean): string => {
  if (reconciliation.kind === "hold") {
    return [`HOLD ${revision}`, ...reconciliation.reasons.map((reason) => `  ${reason}`)].join("\n")
  }
  const rows = reconciliation.units.map(({ unit, status }) => [unit, ...describeStatus(status)])
  const width = (column: number) => Math.max(...rows.map((row) => row[column]?.length ?? 0))
  const lines = rows.map((row) => `${(row[0] ?? "").padEnd(width(0))}  ${(row[1] ?? "").padEnd(width(1))}  ${row[2] ?? ""}`)
  const footer = reconciliation.done
    ? "Done: every unit is verified or blocked."
    : dryRun
      ? "Dry run: nothing was started, pushed, or recorded."
      : ""
  return [`${dryRun ? "DRY RUN" : "RUN"} ${revision}`, ...lines, footer].filter((line) => line !== "").join("\n")
}

type Usage = Extract<LedgerEvent, { type: "usage" }>
type Problems = Extract<LedgerEvent, { type: "problems" }>

const isUsage = (event: LedgerEvent): event is Usage => event.type === "usage"
const isProblems = (event: LedgerEvent): event is Problems => event.type === "problems"

const count = (tokens: number) =>
  tokens >= 1_000_000 ? `${(tokens / 1_000_000).toFixed(1)}M` : tokens >= 1_000 ? `${(tokens / 1_000).toFixed(1)}k` : String(tokens)

type Totals = { readonly runs: number; readonly input: number; readonly output: number; readonly cacheRead: number; readonly cacheWrite: number; readonly thinking: number }

const ZERO: Totals = { runs: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, thinking: 0 }

const addUsage = (totals: Totals, usage: Usage): Totals =>
  usage.models.reduce(
    (sum, model) => ({
      ...sum,
      input: sum.input + model.input,
      output: sum.output + model.output,
      cacheRead: sum.cacheRead + model.cacheRead,
      cacheWrite: sum.cacheWrite + model.cacheWrite,
      thinking: sum.thinking + model.thinking
    }),
    { ...totals, runs: totals.runs + 1 }
  )

// Tokens by unit and by what each run was launched to do, so a stage's cost
// (the contract and its challenge, review, fixes) can be compared.
const tokensByStage = (events: ReadonlyArray<LedgerEvent>): ReadonlyMap<string, Totals> =>
  events.filter(isUsage).reduce((stages, usage) => {
    const key = `${usage.unit} ${usage.action}`
    return new Map(stages).set(key, addUsage(stages.get(key) ?? ZERO, usage))
  }, new Map<string, Totals>())

const formatStage = ([stage, totals]: readonly [string, Totals]) =>
  `  ${stage}: ${totals.runs} run${totals.runs === 1 ? "" : "s"}, in ${count(totals.input)}, out ${count(totals.output)}, thinking ${count(totals.thinking)}, cache read ${count(totals.cacheRead)}, cache write ${count(totals.cacheWrite)}`

export const formatLedger = (events: ReadonlyArray<LedgerEvent>, budget: RunBudget): string => {
  const dispatched = events.filter((event) => event.type === "dispatched").length
  if (dispatched === 0) return ""
  const unmeasured = dispatched - events.filter(isUsage).length
  const spend = `Spent $${runSpend(events, budget.perRunUsd).toFixed(2)} of the $${budget.runUsd} run budget at list price${
    unmeasured > 0 ? `; ${unmeasured} run${unmeasured === 1 ? "" : "s"} recorded no usage and count at $${budget.perRunUsd} each` : ""
  }.`
  const problems = events.filter(isProblems).flatMap((event) => event.problems.map((problem) => `  ${event.unit} ${event.role}: ${problem}`))
  return [
    spend,
    "Tokens by stage:",
    ...[...tokensByStage(events)].map(formatStage),
    ...(problems.length > 0 ? ["Agents reported problems:", ...problems] : [])
  ].join("\n")
}

// One line per action a loop tick ran, as it goes.
export const formatTick = (index: number, reconciliation: Reconciliation): string =>
  reconciliation.kind === "hold"
    ? `tick ${index}: held`
    : reconciliation.units
        .flatMap(({ unit, status }) => (status.kind === "act" ? [`tick ${index}: ${unit} ${describeAction(status.action)}`] : []))
        .join("\n")
