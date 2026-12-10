# Efficient Jimmy workflows

## Default path

Inspect relevant code, implement one solution, run focused verification, review the diff, and finish. The lead owns this path. A task spanning several files does not by itself need delegation or design exploration. Load one relevant playbook for substantive work; load additional skills only to resolve a specific question. Reuse unchanged instructions and findings within this workflow context.

## Available capabilities

Use the current session's native tools and supported schemas. Delegate a bounded task through an exposed agent tool, with a registered role or the role lens in the brief; Markdown reference files do not register roles. Without delegation, work directly and disclose any missing independent review. Do not guess model aliases, background fields, cloud execution, or isolation support.

Use discoverable skill locations from the current host's instructions when authoring skills. Read [settings](#settings) only when selecting a delegate or reviewer; inherit the parent when no supported override exists. Retrieve chat history only through an exposed tool for the intended chat or an exact supplied transcript path.

Future wakeups need an exposed scheduling tool and authorization for recurring work. If absent, finish the active session's work and report the next action and continuation limit. Use the repository's real checks and verify actual PR state through an available forge tool or CLI. A skill cannot grant an unavailable capability or authorize external messages, publishing, or merging.

## Escalation and budgets

Start with zero delegates, one implementation, and one review pass, unless the [review policy](review.md) requires independent review. A delegate starts cold and rereads what the lead already knows, and in practice delegates often repeat the lead's lookups, so delegation pays only when it buys independence, parallel elapsed time, or a context the lead should not carry. These are workflow defaults, not runtime-enforced quotas. User requests, repository-required checks, and required review take precedence; efficiency defaults never waive required review.

Escalate against a named question or risk:

- Unclear ownership or an expensive-to-reverse interface: compare at most two short design sketches in the lead, choose, then implement once. Use [design choices](../skills/jimmy/SKILL.md#design-choices).
- Independent work with disjoint outputs that repays startup and integration: use [swarm](#swarm), with two workers across the task as the backstop. Parallelism targets elapsed time and may increase total tokens.
- A [review policy](review.md) trigger, or a concrete correctness or security risk needing another perspective: use one independent reviewer and one review round unless a count is configured or requested. Use [interrogate](../skills/interrogate/SKILL.md).
- Competing implementations would resolve consequential uncertainty that sketches or a small experiment cannot: use [arena](#arena), with two candidates and lead selection. An arena uses the worker budget, not a separate allowance.

Budgets apply to the whole task, not separately to each phase or delegate. Delegates do not spawn more agents by default. Before exceeding a default, state the unresolved question, evidence that existing work cannot answer it, the additional work, and its stopping condition. Continue within existing authorization; a budget increase alone does not require permission. Explicit panel sizes and exhaustive investigations override the matching default. Do not quietly replace an explicit independent review with self-review.

A failed check requires diagnosis and repair, not abandonment to meet a budget. Recheck the fix and affected behavior. Avoid restarting whole panels for a local defect. When progress depends on missing access or user input, report the precise gap.

## Context and models

Cost scales with turns times context, since every turn rereads it. Ground once and reuse file pointers and a short finding summary; reopen changed files or investigate unresolved evidence. Read the sections you need rather than whole files, and avoid reprinting diffs and output already seen. Delegates follow the [delegate contract](delegation.md). The lead synthesizes results directly, without a separate explainer or judge by default.

Read [settings](#settings) only when selecting a delegate. Default to inheritance and supported tools. Honor valid configured model and effort choices. If choosing an effort level, use the lowest exposed level appropriate to the slice and raise it for demonstrated difficulty. Choose reviewer models by the [reviewer tier](review.md#reviewer-tier).

## Settings

Jimmy settings are optional. After the user replaces or reinstalls Jimmy, run [After replacing Jimmy](#after-replacing-jimmy) once. Load them lazily: read the file at the decision that uses it (choosing a delegate model, a reviewer model, or a reviewer count or round limit), never at workflow start, and reuse the parsed values for the rest of the task. Look only at the path in `JIMMY_SETTINGS`, else `~/.config/jimmy/settings.toml`. A missing file means defaults. A file that fails to parse, or a value outside [the settings schema](settings.schema.json), means defaults for the affected key; report the invalid key once.

```toml
[review]
reviewers = 1                 # independent reviewers per required review
rounds = 1                    # review rounds before reporting unresolved findings
fast_model = "sonnet"         # model for the faster reviewer tier
deep_model = "opus"           # model for the deep reviewer tier
```

Precedence, highest first:

1. The user's request in the current task.
2. A model named explicitly in the role's own definition: the `model:` frontmatter of a Markdown agent in `agents/`, or `model` in its `.codex/agents/*.toml` counterpart. A settings value never replaces that choice.
3. The `[review]` preferences in the settings file.
4. The host's inherited model and this policy's defaults.

Use a setting only when the host exposes the named model; otherwise inherit and disclose the substitution. Settings tune cost and count. They never waive a required review, a contract challenge, or a repository check.

### After replacing Jimmy

When the user says this installation replaced another Jimmy package, or asks whether old preferences still apply, run this check once. It is the one time Jimmy reads settings outside a delegate or reviewer choice, and the one time it looks at a second path: the previous config, at the location the user or the old package's documentation gives.

- **Settings file.** Name the file this installation reads, from the path rule above. Preferences carry over only as `[review]` keys valid under the schema. A config at any other path carries nothing.
- **Unrepresented preferences.** List legacy preferences with no schema key, such as role-specific models, budgets, and review options beyond reviewer count, rounds, and tier models. Nothing reads them.
- **Silent defaults.** If the old config exists but the file above is missing, Jimmy runs on defaults. An invalid key falls back alone. Report which keys run on defaults instead of assuming the old preferences apply.
- **Effective model.** Run one delegated task and report the model and effort the host shows for it. If the host shows neither, report that gap rather than an assumed value.

## Verification and finish

Use [verification evidence](verification.md) to reuse checks only while their inputs remain valid. Complete repository-required checks. Finish when the acceptance criteria and material risks are covered; do not repeat checks for each workflow phase. Keep the final report to the outcome, commands and observed results, and unresolved limits. Report measured savings only with host usage and elapsed-time evidence, including delegates.

## Arena

First identify the uncertainty that sketches or a small experiment cannot resolve. For ordinary design choices, use [design choices](../skills/jimmy/SKILL.md#design-choices) and implement once. An explicit arena request takes precedence.

State the artifact, acceptance checks, selection rule, and concrete comparison criteria before spawning. Default to two candidates in separate checkouts or output directories, charged against the task-wide [efficiency budget](#escalation-and-budgets). Use the [delegate contract](delegation.md), supported host tools, and valid [settings](#settings). Do not assume model diversity when both candidates inherit the same model.

Candidates receive the same task and constraints without seeing each other's results. The lead inspects the outputs and verification evidence and selects a base against the criteria. No separate judge by default. A requested cross-judge or a named unresolved risk can justify one within the review budget.

Port another candidate's change only when it demonstrably improves the selected result. Grafting is optional, not a required phase. Verify the integrated artifact after any changes. Report the choice, evidence, and any missing candidate; a dropout is not agreement. Fix local defects without rerunning the whole arena unless the decision itself is invalidated.

## Swarm

Name the done predicate and independent slices. Apply the task-wide [efficiency budget](#escalation-and-budgets): two workers across the task is the backstop, and a requested count takes precedence. Do not split tightly coupled code merely to use workers. Partition by exclusive files or isolated output artifacts.

Use the [delegate contract](delegation.md) and current host agent tool. Spawn independent slices concurrently when supported. Each worker verifies its own output and returns concise evidence; no nested delegation by default.

The lead inspects outputs, integrates, and verifies the integrated artifact. Report missing slices as gaps, never passes. Retry only against a specific failure and account for the extra work in the task budget. Synthesize directly, without another agent.

Parallel slices target elapsed time and may increase tokens. For racing competing full implementations, use [arena](#arena) and declare the selection rule before starting.
