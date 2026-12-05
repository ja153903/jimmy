# Efficient Jimmy workflows

## Default path

Inspect relevant code, implement one solution, run focused verification, review the diff, and finish. The lead owns this path. A task spanning several files does not by itself need delegation or design exploration. Load one relevant playbook for substantive work; load additional skills only to resolve a specific question. Reuse unchanged instructions and findings within this workflow context.

## Available capabilities

Use the current session's native tools and supported schemas. Delegate a bounded task through an exposed agent tool, with a registered role or the role lens in the brief; Markdown reference files do not register roles. Without delegation, work directly and disclose any missing independent review. Do not guess model aliases, background fields, cloud execution, or isolation support.

Use discoverable skill locations from the current host's instructions when authoring skills. Read model preferences only from an explicitly configured location, and only when selecting a delegate; inherit the parent when no supported override exists. Retrieve chat history only through an exposed tool for the intended chat or an exact supplied transcript path.

Future wakeups need an exposed scheduling tool and authorization for recurring work. If absent, finish the active session's work and report the next action and continuation limit. Use the repository's real checks and verify actual PR state through an available forge tool or CLI. A skill cannot grant an unavailable capability or authorize external messages, publishing, or merging.

## Escalation and budgets

Start with zero delegates, one implementation, and one review pass, unless the [review policy](review.md) requires independent review. These are workflow defaults, not runtime-enforced quotas. User requests, repository-required checks, and required review take precedence; efficiency defaults never waive required review.

Escalate against a named question or risk:

- Unclear ownership or an expensive-to-reverse interface: compare at most two short design sketches in the lead, choose, then implement once. Use [design choices](../skills/jimmy/SKILL.md#design-choices).
- Independent work with disjoint outputs that repays startup and integration: use at most two workers total across the task. Use [swarm](#swarm). Parallelism targets elapsed time and may increase total tokens.
- A [review policy](review.md) trigger, or a concrete correctness or security risk needing another perspective: use one independent reviewer and one review round unless a count is configured or requested. Use [interrogate](../skills/interrogate/SKILL.md).
- Competing implementations would resolve consequential uncertainty that sketches or a small experiment cannot: use [arena](#arena), with two candidates and lead selection. An arena uses the worker budget, not a separate allowance.

Budgets apply to the whole task, not separately to each phase or delegate. Delegates do not spawn more agents by default. Before exceeding a default, state the unresolved question, evidence that existing work cannot answer it, the additional work, and its stopping condition. Continue within existing authorization; a budget increase alone does not require permission. Explicit panel sizes and exhaustive investigations override the matching default. Do not quietly replace an explicit independent review with self-review.

A failed check requires diagnosis and repair, not abandonment to meet a budget. Recheck the fix and affected behavior. Avoid restarting whole panels for a local defect. When progress depends on missing access or user input, report the precise gap.

## Context and models

Cost scales with turns times context, since every turn rereads it. Ground once and reuse file pointers and a short finding summary; reopen changed files or investigate unresolved evidence. Read the sections you need rather than whole files, and avoid reprinting diffs and output already seen. Delegates follow the [delegate contract](delegation.md). The lead synthesizes results directly, without a separate explainer or judge by default.

Read host model preferences only when selecting a delegate. Default to inheritance and supported tools. Honor valid configured model and effort choices. If choosing an effort level, use the lowest exposed level appropriate to the slice and raise it for demonstrated difficulty. Choose reviewer models by the [reviewer tier](review.md#reviewer-tier).

## Verification and finish

Use [verification evidence](verification.md) to reuse checks only while their inputs remain valid. Complete repository-required checks. Finish when the acceptance criteria and material risks are covered; do not repeat checks for each workflow phase. Keep the final report to the outcome, commands and observed results, and unresolved limits. Report measured savings only with host usage and elapsed-time evidence, including delegates.

## Arena

First identify the uncertainty that sketches or a small experiment cannot resolve. For ordinary design choices, use [design choices](../skills/jimmy/SKILL.md#design-choices) and implement once. An explicit arena request takes precedence.

State the artifact, acceptance checks, selection rule, and concrete comparison criteria before spawning. Default to two candidates in separate checkouts or output directories, charged against the task-wide [efficiency budget](#escalation-and-budgets). Use the [delegate contract](delegation.md), supported host tools, and valid model preferences. Do not assume model diversity when both candidates inherit the same model.

Candidates receive the same task and constraints without seeing each other's results. The lead inspects the outputs and verification evidence and selects a base against the criteria. No separate judge by default. A requested cross-judge or a named unresolved risk can justify one within the review budget.

Port another candidate's change only when it demonstrably improves the selected result. Grafting is optional, not a required phase. Verify the integrated artifact after any changes. Report the choice, evidence, and any missing candidate; a dropout is not agreement. Fix local defects without rerunning the whole arena unless the decision itself is invalidated.

## Swarm

Name the done predicate and independent slices. Apply the task-wide [efficiency budget](#escalation-and-budgets). Default to at most two workers total across the task; a requested count takes precedence. Do not split tightly coupled code merely to use workers. Partition by exclusive files or isolated output artifacts.

Use the [delegate contract](delegation.md) and current host agent tool. Spawn independent slices concurrently when supported. Each worker verifies its own output and returns concise evidence; no nested delegation by default.

The lead inspects outputs, integrates, and verifies the integrated artifact. Report missing slices as gaps, never passes. Retry only against a specific failure and account for the extra work in the task budget. Synthesize directly, without another agent.

Parallel slices target elapsed time and may increase tokens. For racing competing full implementations, use [arena](#arena) and declare the selection rule before starting.
