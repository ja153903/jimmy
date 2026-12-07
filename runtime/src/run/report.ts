import type { Action, FixCause, Reconciliation, UnitStatus } from "./reconcile.ts"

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
      return `implementer fixes ${FIX_LABEL[action.cause]}: ${action.findings.join("; ")}`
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
