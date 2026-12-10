---
name: correct
description: "Harden a repository against a mistake agents keep repeating. Start from the evidence the operator has (a correction, PR links, review threads, transcripts, a CI failure) or from their recent work, confirm the mistake is a real class, and enforce it at the highest layer the owning package allows. Prove each check catches a real past failure and spares a valid control. Hand workflow lessons to /reflect. Use for /correct."
disable-model-invocation: true
---

# Correct

`/correct` changes the target repository so that the next agent or human hits a guard before they repeat a known mistake. It does not change how agents work across repositories; that is `/reflect`. It does not review one outgoing diff; that is `pr-review` or `/interrogate`, which hand repeats here.

Read [verification](../../docs/verification.md) for paired cases and [recurring PR findings](../../docs/review.md#recurring-pr-findings) for how recurrence is measured. This skill applies both.

## 1. Pick the run mode

| Invocation | Mode | Edits allowed before approval |
| --- | --- | --- |
| `/correct <mistake>`, PR links, review threads, transcripts, a CI or QA failure | **Targeted** | Small mechanical fixes (step 5) |
| `/correct <path or package>` | **Targeted**, scoped to that subtree | Small mechanical fixes |
| Bare `/correct` | **Discovery** | None. Report candidates and wait for a pick |

For bare `/correct`, scope to the operator's own recent branches, PRs, and sessions, or to the package the checkout is working in. In a large monorepo with no obvious active package, ask one short scoping question. Never scan unrelated teams' history.

## 2. Gather evidence inside the scope

Start from what the operator supplied. Then look within the same scope for matching recent commits, reverts, review comments, closed or abandoned drafts, session transcripts, and scoped agent instruction files. Repeat evidence in a large repo usually lives in transcripts and review misses, not `git log`, so check those when they are available, and say when they are not.

## 3. Classify each candidate

Give each candidate exactly one verdict:

- **Repository class.** It happened at least twice across independent commits, PRs, threads, or sessions, and the cause lives in this repo. In targeted mode, one verified high-severity incident the operator named also counts.
- **Workflow lesson.** It repeats because of how the agent operates, not because of the repo: polling child agents, skipping visual proof on UX PRs, pushing past a reviewer's `ISSUES`. Leave the repo alone and write a handoff for `/reflect` with the citations, in the [shape it expects](../reflect/SKILL.md#1-pick-the-input).
- **Already guarded.** An existing passing check covers it and was bypassed once. Report the check. Add nothing.
- **One-off.** A single anecdote or nitpick. Reject it in one line. Permanent ceremony for a one-off is a cost, not a fix.

Cite every occurrence. A class without citations is a guess.

## 4. Choose the enforcement layer

Work down this list and stop at the first layer that blocks the class inside the package that owns it:

1. **Structure.** One owner per piece of state, one supported path per task, internals the wrong caller cannot import, one source of truth instead of hand-synced lists. Delete the old way an agent would copy.
2. **Types.** Make the bad state unwritable.
3. **Lint or check script.** The error names the file, type, or function to use instead.
4. **Behavioral test** next to the code. A negative assertion must also prove the triggering action ran and succeeded, or it passes vacuously.
5. **Review convention plus pinned eval**, for patterns only a reviewer model can see.
6. **Prose**, only for a judgment call that no check can make without unacceptable false positives. Put it in the nearest scoped agent instruction file, with one concrete failure example, labeled unenforced, and record why each higher layer failed.

Once a check enforces a rule, delete any prose that restates it. Prose that recurred is evidence prose failed: move it up a layer. Do not keep a rule-to-enforcement table; the check is the record.

When a check would flag existing violations outside the change, ratchet it: fail only on new or touched violations, or scope it to the owning package. Never mass-edit legacy call sites. An exception goes on the offending line with a reason.

## 5. Respect the approval line

**Proceed without asking** when the operator invoked a targeted run and the fix is small, local, reversible, and inside one owned package: a regression test, a pinned eval case, a narrow type constraint, or a scoped lint or convention. Do it on a working branch and follow the host's delivery policy: commit locally by default, or open a draft PR on an ephemeral remote worker. Never mark a PR ready or merge.

**Stop and present** the change, its blast radius, and the simpler lower-layer alternative when the fix needs any of:

- A cross-package or cross-service refactor, or a public API or schema change.
- A new global CI job, a repo-wide pre-commit hook, or an edit to root or shared agent instructions.
- A product-scope decision.
- Relaxing a test or lint.

After approval, route boundary changes through Jimmy's design or [intake](../jimmy/playbooks/intake.md) flow.

**Refuse**, and report the boundary, any edit to an installed skill cache, another team's code, generated config or ownership files, or any change that weakens or silences an existing test or linter.

External actions such as posting comments, filing issues elsewhere, or publishing a ready PR need explicit authorization from the current task. Without it, draft the text in the reply.

## 6. Prove it

**Deterministic check** (type, lint, test, CI script). Before calling the class fixed, show that:

- it fails on a real past mistake, either the historical commit or PR or a faithful fixture modeled on it,
- it passes after the fix,
- it passes on at least one valid paired control that must stay allowed, and
- it runs through the same command locally and in CI.

A check that is not wired into CI is not a fix yet. Say so.

**Non-deterministic check** (review prompt, model-graded convention). Pin the motivating failure and at least one passing control as eval cases. Compare baseline and candidate over multiple draws: use the repo's eval standard if it has one, otherwise at least three draws per case per arm. Report catch rate, false-positive rate, and sample limits. One good run proves nothing. [Eval](../jimmy/playbooks/eval.md) covers the setup.

Record the baseline in the commit message or PR description: the class signature, the motivating references, and the enforcing mechanism. A later run can then compare comparable PRs or sessions before and after, using the recurring-PR-findings rule.

## 7. Report

Keep it compact and auditable:

- **Classes.** Each evaluated class with citations, and each rejected or deferred candidate with its one-line reason.
- **Layer.** The layer chosen and why the layer above it did not work.
- **Proof.** The exact before, after, and control commands with their results, or the eval metrics, plus limits.
- **Changes.** Files changed or proposed, and prose removed.
- **Handoffs.** Anything sent to `/reflect` or to Jimmy's design or intake flow.

In discovery mode, the report is a ranked candidate list. Stop there.
