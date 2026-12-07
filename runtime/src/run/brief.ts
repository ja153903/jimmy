import type { Contract } from "../gate/schema.ts"
import type { Unit } from "../plan/schema.ts"
import type { FixCause } from "./reconcile.ts"

// The prompts the runtime gives each agent. Agents cannot read the plan's
// ledger or the runtime's records, so everything they need is inline here.

export type BriefInput = { readonly unit: Unit; readonly spec: string; readonly branch: string }

const unitSection = ({ unit, spec }: BriefInput) => `## Unit ${unit.id}: ${unit.title}

${JSON.stringify({ kind: unit.kind, writes: unit.writes, covers: unit.covers, risk: unit.risk, interaction: unit.interaction, verify: unit.verify }, null, 2)}

## Spec

${spec}`

const contractSection = (contract: Contract | undefined) =>
  contract === undefined ? "" : `\n\n## Behavioral contract\n\n${JSON.stringify(contract, null, 2)}`

const list = (items: ReadonlyArray<string>) => items.map((item) => `- ${item}`).join("\n")

export const contractBrief = (input: BriefInput, revise: { readonly previous: Contract | undefined; readonly findings: ReadonlyArray<string> } | undefined) => `You are writing the behavioral contract for one unit of a plan, before any code exists. Do not edit files.
Return interpretation (what the unit must do, in one paragraph), keep (behaviors that must hold, each checkable), and reject (inputs or states that must be refused), as in the jimmy plugin's docs/verification.md "Behavioral contract".
${revise === undefined ? "" : `\nA challenge found these issues with the previous contract. Address each one.\n\n${list(revise.findings)}${contractSection(revise.previous)}\n`}
${unitSection(input)}`

export const challengeBrief = (input: BriefInput, contract: Contract | undefined) => `Challenge this behavioral contract before any code is written. Read the repository as needed; do not edit files.
Return verdict "pass" with no findings if it is complete and correct for the spec, or "issues" with one finding per concrete problem.
${contractSection(contract)}

${unitSection(input)}`

const FIX_REASON: Record<FixCause, string> = {
  review: "A review found these issues",
  ci: "CI failed with",
  contract: "The contract changed after the code was written",
  checks: "The unit's verify commands failed when the runtime ran them"
}

export const implementBrief = (input: BriefInput, contract: Contract | undefined, fix: { readonly cause: FixCause; readonly findings: ReadonlyArray<string> } | undefined) => `Implement this unit on the current branch (${input.branch}) and commit your work with git. Never push.
Change only paths matching the unit's writes globs. The runtime runs each verify command itself at your final commit, in a sandbox without network, so make them pass there.
${contract === undefined ? "There is no contract yet: return one in contract (interpretation, keep, reject)." : "Return contract only if you had to revise it."}
Return scenarios: one entry per id in covers, status "covered" with evidence = indexes into the unit's verify list that exercise it, or "gap"; gaps: anything left undone; findings: ${fix === undefined ? "an empty list." : 'one entry per finding below, with disposition "fixed", "disproved", or "deferred" (with follow_up).'}
${fix === undefined ? "" : `\n${FIX_REASON[fix.cause]}:\n\n${list(fix.findings)}\n`}${contractSection(contract)}

${unitSection(input)}`

export const reviewBrief = (input: BriefInput, contract: Contract | undefined, range: string) => `Review the diff ${range} (run git diff ${range}) for correctness against the contract and the spec. Do not edit files.
Return verdict "pass" with no findings, or "issues" with one finding per concrete defect.
${contractSection(contract)}

${unitSection(input)}`
