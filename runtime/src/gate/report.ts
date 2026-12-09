import type { GateFailure } from "./rules.ts"
import type { GateResult } from "./run.ts"

// Pure text for `jimmy gate`. The limits print on every run, so a pass is
// never read as more than the runtime observed.

const limits = (result: GateResult): ReadonlyArray<string> => [
  "Not observed: review and challenge results are agent-reported until jimmy run launches those runs (milestone 3).",
  "Not observed: plan approval; the plan file is trusted.",
  "Not checked: whether another PR claims the same unit.",
  ...(result.ciOptional
    ? ["Not checked: CI that has not reported or finished; --ci-optional lets it pass, and only failed CI holds."]
    : result.requiredChecks === 0
      ? ["Not checked: CI checks that never reported; the plan's target.required_checks is empty."]
      : [])
]

const ruleLabel = (failure: GateFailure): string =>
  typeof failure.rule === "number" ? `rule ${failure.rule}` : failure.rule

const MERGE_ADVICE = { auto: "auto", operator: "operator (offer to a human)" } as const

export const formatGate = (number: number, result: GateResult): string => {
  switch (result.kind) {
    case "held":
      return [
        `HOLD PR #${number}`,
        ...result.failures.map((failure) => `FAIL ${ruleLabel(failure)}: ${failure.message}`),
        `${result.failures.length} failure${result.failures.length === 1 ? "" : "s"}.`,
        ...limits(result)
      ].join("\n")
    case "passed":
      return [
        `PASS PR #${number}: ${result.unit} of ${result.revision}`,
        "Runtime fields:",
        `  head: ${result.head}`,
        `  base: ${result.base}`,
        `  patch_id: ${result.patchId}`,
        `Merge: ${MERGE_ADVICE[result.merge]}. jimmy gate never merges.`,
        ...limits(result)
      ].join("\n")
    default: {
      const exhaustive: never = result
      return exhaustive
    }
  }
}
