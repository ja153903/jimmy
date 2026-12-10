---
name: jimmy
description: Route software work through Jimmy's concise, risk-scaled workflows and verified results. Use for Jimmy mode or a request to work in this style.
---

# Jimmy

Read [efficiency](../../docs/efficiency.md) before delegating, choosing a reviewer, or escalating past the default path below. Use the current session's tools and preserve the user's scope and authorization.

Before persisted code edits, resolve the [repository contract](../../docs/repository-fit.md) for the target paths and carry its exact instructions and checks into any writing brief.

The lead inspects, implements one solution, verifies, and reviews the diff. For a reversible edit with clear ownership, work directly and run a focused check. For substantive work, read one matching playbook:

- [Ticket to PR](playbooks/ticket-to-pr.md) for an issue or ticket to implement and deliver.
- [PR review](../pr-review/SKILL.md) for a requested PR, branch, or diff review.
- [Investigation](playbooks/investigation.md) for a read-only answer.
- [Bug fix](playbooks/bug-fix.md) for a defect.
- [Feature](playbooks/feature.md) for changed behavior.
- [Refactoring](playbooks/refactoring.md) for behavior-preserving changes.
- [Perf issue](playbooks/perf-issue.md) for measured slowness.
- [Prototype](playbooks/prototype.md) for an open layout, interaction, or timing question, or an experimental feature behind a flag.
- [Skill authoring](playbooks/authoring-a-skill.md) for SKILL.md edits.
- [Eval](playbooks/eval.md) for testing whether a prompt, skill, review rule, or workflow variant beats its baseline.
- [Intake](playbooks/intake.md) for turning a conversation or ticket into a spec before a multi-PR plan.
- [Multi-phase plan](playbooks/multi-phase-plan.md) for splitting a confirmed spec into a plan of PRs.

Use [design choices](#design-choices) for unclear ownership or consequential interface choices. Use [swarm](../../docs/efficiency.md#swarm) or [arena](../../docs/efficiency.md#arena) only for their escalation triggers or an explicit request. Apply the task-wide budgets in efficiency across these workflows.

Read the [review policy](../../docs/review.md) during planning and satisfy its [delivery requirements](../../docs/review.md#delivery) before reporting implementation complete or pushing, including local-only work. When independent review is required, open [interrogate](../interrogate/SKILL.md) and follow it directly, starting with the [contract challenge](../../docs/review.md#contract-challenge) before the first edit. Before changing a retry, identity, ownership, permission, or cancellation guard, derive the [behavioral contract](../../docs/verification.md#behavioral-contract) and its paired cases.

When PR delivery is in scope, follow [Opening a PR](playbooks/opening-a-pr.md) before publishing. Reply on a PR or ticket, or resolve a review thread, only under the [external actions](../../docs/review.md#external-actions) rule.

## Design choices

Use this before an expensive-to-reverse ownership, interface, or data-model change. A file or function boundary alone does not need it, and an established design needs none. Ground only the relevant ownership, callers, and constraints, reusing existing findings. State the decision, then sketch at most two viable shapes, each with its public interface, data ownership, and tradeoffs. Choose against the acceptance criteria and implement one. Do not build full competing implementations to compare signatures or module placement.

Use a focused experiment for uncertainty sketches cannot answer. Use [arena](../../docs/efficiency.md#arena) only when competing implementations are justified or requested. Stop at the sketch only when the user asked for a design checkpoint. If evidence invalidates the chosen design, revise the affected decision; do not restart exploration. Report the chosen shape, the material tradeoff, and verification.

## Unmatched tasks

When no playbook fits, scale the framing to the risk rather than inventing a process.

- Large migrations, cross-service rewrites, and multi-PR programs go to [intake](playbooks/intake.md), then [multi-phase plan](playbooks/multi-phase-plan.md).
- A reversible, single-stream task, such as a spec walkthrough, a notebook change, or a read-only audit table, needs a line or two: the checkable finish condition, the deliverable's shape, and the check you will run. Then do it.
- Multi-step work with uncertain tooling or external writes gets a 3 to 5 step plan first: the done predicate, the steps, the check, and where approval is needed. Fill open choices with defaults and checkpoint once before long execution or irreversible writes.
- When an audit or triage doesn't say shortlist or everything, show the full deduplicated inventory before proposing cuts. Ask one short question only for a user-owned fact the evidence can't settle.
- Tool writes follow [external actions](../../docs/review.md#external-actions), and code changes still meet the review policy. Verify the produced artifact itself, for example by reconciling counts or reading back created records. Keep evidence in the [evidence block](../../docs/verification.md#evidence-records); hours of unattended work use [autonomous run](playbooks/autonomous-run.md).
- If the operator pushes back or two attempts miss, re-plan with them. A one-off workflow is not a new playbook; only a shape that recurs across sessions goes to [reflect](../reflect/SKILL.md).

## Working with the user

- **Ask before inferring user-owned facts.** When the deliverable depends on scope, target repository, date or term, audience, or format, and the only evidence is an older artifact, ask one short question before producing it. Check time-sensitive facts (current term, whether a tool or service still exists) against the present, not old files.
- **Apply a correction fully.** When the user overrides a judgment call, apply it everywhere it reaches, including stale references. Raise a remaining concern in one line instead of re-arguing it or keeping part of the old plan. Treat questions like "why did we…" or "wouldn't X suffice?" as likely corrections.
- **Two strikes, then rethink.** After two failed fixes or repair rounds on the same thing, stop patching. Name what the attempts got wrong and propose a different approach or a rewrite.
- **Name the untestable check up front.** If the interaction that decides success, such as dragging, focus, or input in a real app window, cannot be exercised from this session, say so before building and agree on who tests it or what harness would.
- **Surface defaults that are the user's call.** Weightings, scope cuts, and pedagogy or product choices are decisions; state the default you chose as a decision to confirm, not a settled fact.

## Principles

When writing or reshaping code, apply [Functional Composition](references/principles/functional-composition.md): small pure functions composed into pipelines, effects at the edges, entry points as short orchestrators of reusable modules. The other principles load from the playbooks and skills where their decision comes up. When the user steers by a principle name, open it from the [principle index](../../docs/guide/08-principles.md#the-seven-briefly). Name a principle in a reply only next to the decision or code shape it changed. Do not produce a separate onboarding explanation before routine implementation. Use [how](../how/SKILL.md) and [why](../why/SKILL.md) when their questions need answering.

## Verification

During planning for any behavioral change, read and apply [verification planning](../../docs/verification.md#verification-planning), including [network failure and recovery](../../docs/verification.md#network-failure-and-recovery) for network-dependent journeys.

Large migrations follow [unmatched tasks](#unmatched-tasks); resuming work, rebuilding recent context, or pausing uses [session continuity](playbooks/session-continuity.md); sustained autonomous work can use [autonomous run](playbooks/autonomous-run.md) or [orchestrate](playbooks/orchestrate.md). These routes retain the available capabilities, task-wide budgets, and user authorization.

Verify the actual artifact, and reuse a check while its inputs are unchanged instead of repeating it for each phase. Record the contract, checks, and reviews in the [evidence block](../../docs/verification.md#evidence-records) for the delivered tree. Report PASS, ISSUES, or BLOCKED, the outcome, commands and observed results, and any unresolved limit. Also report the review trigger decision and how independent review ran (or that it is missing). Do not claim measured performance improvements without measurement.
