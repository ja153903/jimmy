# Verification

## Behavioral contract

Before implementation, derive expected behavior from the user's request and the surrounding supported flows. A bug reproduction identifies one failing case, not the complete contract.

Before adding or changing a retry, identity, ownership, permission, or cancellation guard, answer:

> What ordinary event can change the value this guard checks without invalidating the user's operation?

Trace the operation's lifetime separately from the lifetime of the session, component, connection, or object used to represent it.

Derive paired cases:

- A supported operation that must remain valid across a relevant ordinary event.
- A replaced, skipped, cancelled, or unauthorized operation that must be rejected.

Choose cases that distinguish the intended condition from an overly broad substitute. Assert what a caller or user can observe, so a check fails when the behavior breaks and survives an internal rewrite. Verify both outcomes with the cheapest faithful checks.

Example: if the contract allows retries after navigation or reconnection, session recreation must not invalidate the pending operation. Replacing or skipping that operation must still invalidate it. A guard keyed on session identity fails the first case; deleting the guard fails the second.

Write the contract and paired cases in task state before the first edit (see [evidence records](#evidence-records)). When the change will fire an independent review trigger, run the [contract challenge](review.md#contract-challenge) on them before editing. Keep the verification choice and [review-trigger](review.md) decision in task state. Before completion, match each obligation to observed evidence or an explicit coverage gap.

## Verification planning

Plan verification during planning, not after implementation.

| Situation | Required action |
| --- | --- |
| Any behavioral change | Trace the real entry point, affected callers, and existing data. Identify what must keep working and verify the most plausible regression through that entry point. Reuse existing checks and project verification skills when they cover it. |
| Affected journey lacks a repeatable real-app check | Drive the real entry point directly, capture the action and resulting state, and report the missing repeatable check as a gap. |
| Journey already has verification instructions | Update and exercise the affected entries with the implementation. |
| Changed module, schema, or interface has consumers | Verify through at least one real consumer that loads or calls it as production does: the importing package, the CLI, the retained client, or the generated catalog. A unit check of the changed code alone does not cover consumers. |
| A plausible harmful fix exists | Name the wrong fix a hurried author would make, such as deleting the guard, widening the condition, or keying on the wrong identity. Confirm at least one planned check fails against it, by running it against that variant when cheap, or report the gap. |
| Lifecycle behavior changes | List the transitions the operation crosses (create, update, retry, reconnect, reload, teardown, migration) and check the supported ones the change can reach, not only the steady state. A step that can rerun after a crash or retry must meet [Make Operations Idempotent](../skills/jimmy/references/principles/make-operations-idempotent.md). |
| Existing formal coverage applies | Find existing types, schemas, property tests, model checks, or contract tests covering the changed path. Extend them instead of adding a weaker parallel check, and keep them passing. Never relax a formal check to make the change pass. |
| Ordering, retries, ownership, or shared state changes | State the invariant, relevant events, user harm, and which event orderings the chosen checks cover. |
| Task or repository calls for visual proof | Decide during planning which action and resulting state the proof must show. Capture it on the PR build while the app and test account are available, and keep the exportable original so it can be attached later without rebuilding the fixture. After publishing, read back the PR body or comment to confirm the attachment. Record which paths the capture covers and any material gaps. A findings-only PR review stays static by default. |
| Tool or environment is unavailable | Complete independent checks and report the precise remaining gap. |

The linked generator skills are explicit-only for implicit routing; when a row requires one, open its SKILL.md and follow it.

## Network failure and recovery

For affected network-dependent journeys, select failures from the requests the journey actually makes. Cover connection failure, stalled requests reaching their timeout, and applicable transient server errors or rate limits.

For mutations, also cover a server commit whose response never reaches the client. A rejected request does not exercise this uncertain outcome.

Inject faults deterministically at an existing boundary in an isolated test environment. Drive the real user entry point. Observe the error, completion time, preserved input and durable state, bounded retries, and supported recovery.

After an uncertain write and any supported retry, inspect server-side state for duplicate effects. Restore fault injection during cleanup, including after failed attempts.

Record expected and observed behavior, fault timing, recovery, and durable state. Report unavailable injection or observation as coverage gaps. Mark journeys without network dependencies as not applicable.

## Evidence records

Evidence is plain Markdown in task state and the final report. No script, database, or committed log is needed. Keep one short block:

```markdown
**Contract.** <interpretation>. Keep: <case>. Reject: <case>.
**Tree.** <`git rev-parse --short HEAD`> plus <`git status --short`, or "clean">
**Checks.** `<command>` -> exit <code>, <one-line observed result>
**Challenge.** <reviewer> on the contract: VERDICT: PASS | ISSUES (<disposition>) | not required | missing
**Review.** <trigger or why none>; <reviewer> on <base>..<tree>, <static | executed>: VERDICT: PASS | ISSUES (<findings and disposition>) | missing
**Publication.** <PR URL, read-back head SHA, base, draft state> | not published
**Visual proof.** <action and state shown, paths covered, attachment read back> | not required
**Gaps.** <what was not covered>
```

For each check you cite, record the command, exit code, observed result, and the tree it ran on; a commit SHA alone does not identify a dirty checkout. Note what the check depends on outside the tree, such as tool versions and environment or service state, and the scope it covers. Receipts keep the end of the output, so do not print secrets in checks.

Reuse a successful check only when its recorded tree matches the current tree, its other inputs are unchanged, and its scope covers the current acceptance criterion. For a small task, direct inspection of changes since the check is sufficient. If dependencies or input state are unclear, rerun the check. Never treat a timestamp, agent assertion, or prior success on a different checkout as proof.

Invalidate evidence when code, tests, dependencies, configuration, or relevant runtime state changes. Changes outside a proven dependency scope need not invalidate a focused check. Repository-required final checks still apply; do not replace them with a narrower check. A previously failed check needs fresh passing evidence after repair.

After merging worker outputs or grafting arena candidates, verify the integrated artifact. Isolated candidate checks do not cover integration. An external UI or live service check can become stale without a file change; reobserve it when current state matters.

The final answer names the checks and their observed outcome. Report a missing runtime check as a limit, not a pass, and keep a static review labelled static in every report that cites it. Stop when the required checks and material risks are covered; add another check only for a changed input, a failure, or a named uncovered risk.
