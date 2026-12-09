import { Duration } from "effect"
import type { Contract } from "../gate/schema.ts"
import type { Unit } from "../plan/schema.ts"
import { LIMITS, type FixCause } from "./reconcile.ts"

// The prompts the runtime gives each agent. Agents cannot read the plan's
// ledger or the runtime's records, so everything they need is inline here.

// budgetUsd: this run's spend cap. deadline: when its time limit stops it.
// The run budget covers every agent of the plan's run together.
export type BriefLimits = {
  readonly budgetUsd: number
  readonly agentTimeout: Duration.Duration
  readonly deadline: Date
  readonly runRemainingUsd: number
  readonly runBudgetUsd: number
}

export type BriefInput = {
  readonly unit: Unit
  readonly spec: string
  readonly branch: string
  readonly limits: BriefLimits
}

const usd = (amount: number) => (Number.isInteger(amount) ? String(amount) : amount.toFixed(2))

// Agents plan around limits they can see; a hidden cap only cuts work off.
const limitsSection = (limits: BriefLimits) => `## Limits

This run ends at $${usd(limits.budgetUsd)} of model spend or after ${Duration.format(limits.agentTimeout)} (at ${limits.deadline.toISOString()}; \`date -u\` shows the time), whichever comes first. A run that reaches either limit is recorded as failed and its clone is discarded. The plan's whole run has $${usd(limits.runRemainingUsd)} left of its $${usd(limits.runBudgetUsd)} budget, at list price. Use what the unit needs; finishing early earns nothing.

## Problems

If the task or this environment looks broken but you can still do the work, such as a missing file, a denied command, or a tool failing for reasons unrelated to the unit, name what broke in problems and keep going. Never include a secret's value or a file's contents. Nobody reads problems during the run; they go to the operator afterwards.`

const unitSection = ({ unit, spec, limits }: BriefInput) => `## Unit ${unit.id}: ${unit.title}

${JSON.stringify({ kind: unit.kind, writes: unit.writes, covers: unit.covers, risk: unit.risk, interaction: unit.interaction, verify: unit.verify }, null, 2)}

## Spec

${spec}

${limitsSection(limits)}`

const contractSection = (contract: Contract | undefined) =>
  contract === undefined ? "" : `\n\n## Behavioral contract\n\n${JSON.stringify(contract, null, 2)}`

const list = (items: ReadonlyArray<string>) => items.map((item) => `- ${item}`).join("\n")

export const contractBrief = (input: BriefInput, revise: { readonly previous: Contract | undefined; readonly findings: ReadonlyArray<string> } | undefined) => `You are writing the behavioral contract for one unit of a plan, before any code exists. Do not edit files.
Return interpretation (what the unit must do, in one paragraph), keep (behaviors that must hold, each checkable), and reject (inputs or states that must be refused).
Choose keep and reject cases that tell the intended condition apart from an overly broad substitute: a supported operation that must stay valid across an ordinary event (a retry, reconnect, reload, or restart), and a replaced, skipped, or unauthorized one that must be refused.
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

export type FixBrief = { readonly cause: FixCause; readonly findings: ReadonlyArray<string>; readonly round: number }

export const implementBrief = (input: BriefInput, contract: Contract | undefined, fix: FixBrief | undefined) => `Implement this unit on the current branch (${input.branch}) and commit your work with git. Never push.
Before editing, read the repository's instruction files that apply to the paths you change (CLAUDE.md, AGENTS.md, and nested or scoped ones) and follow them: they do not load on their own in this run.
Change only paths matching the unit's writes globs. The runtime runs each verify command itself at your final commit, in a sandbox without network, so make them pass there.
After you return, the runtime opens the PR and an independent reviewer checks the diff against the contract and the spec, so you need not run your own review or contract challenge. The jimmy plugin's skills are loaded if one helps.
If something outside the code stops you, such as a dependency the sandbox cannot fetch, a missing file or credential, or a tool failing for reasons unrelated to your change, return blocked with the reason instead of working around it: the runtime then holds the unit for a human rather than retrying it.
${contract === undefined ? "There is no contract yet: return one in contract (interpretation, keep, reject)." : "Return contract only if you had to revise it."}
Return scenarios: one entry per id in covers, status "covered" with evidence = indexes into the unit's verify list that exercise it, or "gap"; gaps: anything left undone; findings: ${fix === undefined ? "an empty list." : 'one entry per finding below, with disposition "fixed", "disproved", or "deferred" (with follow_up).'}
${fix === undefined ? "" : `\n${FIX_REASON[fix.cause]}:\n\n${list(fix.findings)}\n\nThis is fix round ${fix.round} of ${LIMITS.fixes}. If the problem remains after the last round, the unit is held for a human.\n`}${contractSection(contract)}

${unitSection(input)}`

export const reviewBrief = (input: BriefInput, contract: Contract | undefined, range: string) => `Review the diff ${range} (run git diff ${range}) for correctness against the contract and the spec, and against the repository's instruction files (CLAUDE.md, AGENTS.md, and nested or scoped ones) for the changed paths. Do not edit files.
Return verdict "pass" with no findings, or "issues" with one finding per concrete defect.
${contractSection(contract)}

${unitSection(input)}`
