import type { Derivation } from "./derive.ts"
import type { Plan } from "./schema.ts"
import type { Mode, RuleFailure } from "./validate.ts"

// Pure text for `jimmy plan check`. The scenario note is always printed, so a
// pass is never read as checking the plan's scenarios against the spec text.

const SCENARIO_NOTE = "Not checked: scenario text against the spec."

const ruleLabel = (failure: RuleFailure): string =>
  typeof failure.rule === "number" ? `rule ${failure.rule}` : failure.rule

const modeLabel = (mode: Mode): string =>
  [mode.draft ? "draft: rules 2-5, approval empty" : "rules 1-5", ...(mode.stack ? ["stack"] : [])].join(", ")

export const formatFailures = (failures: ReadonlyArray<RuleFailure>): string =>
  [
    ...failures.map((failure) => `FAIL ${ruleLabel(failure)}: ${failure.message}`),
    `${failures.length} failure${failures.length === 1 ? "" : "s"}.`,
    SCENARIO_NOTE
  ].join("\n")

export const formatPass = (plan: Plan, mode: Mode, derivation: Derivation): string => {
  const header = `PASS ${plan.id}@${plan.revision} (${modeLabel(mode)})`
  if (derivation.kind === "cyclic") return [header, SCENARIO_NOTE].join("\n")
  const rows = derivation.units.map((unit) =>
    [unit.id, String(unit.wave), unit.reviewTier, unit.liveRequired ? "yes" : "no", unit.merge]
  )
  const table = [["unit", "wave", "review", "live", "merge"], ...rows]
  const widths = table[0]?.map((_, column) => Math.max(...table.map((row) => row[column]?.length ?? 0))) ?? []
  const lines = table.map((row) => row.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join("  ").trimEnd())
  return [header, ...lines, SCENARIO_NOTE].join("\n")
}
