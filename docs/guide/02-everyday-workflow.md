# Everyday workflow

Most days you hand Jimmy one change and want one PR back. The loop runs goal, understand, sketch, build, prove, review, publish. Small edits skip most of it. Jimmy scales the steps to the risk; you set the goal and hold the merge.

## 1. Give a goal and a finish line

Put the outcome and the proof in your first message. Add a scope limit if there is one.

```text
/jimmy add a --json flag to `report`. text output must stay byte-identical. run both forms on the sample project.
```

Jimmy matches a playbook from that (feature here; bug fix if you said "reproduce"), and turns your words into a contract with a case to keep and a case to reject. If a fact only you know is missing, such as the target repo or the audience, it asks one short question. Otherwise it states its reading as a decision you can overrule.

## 2. Understand before editing, when you're unsure

A question is not a change. Ask it as one and Jimmy stays read-only:

```text
/jimmy how does session restore pick which tabs to reopen? don't change anything.
```

[`/how`](../../skills/how/SKILL.md) traces behavior and ownership. [`/why`](../../skills/why/SKILL.md) digs through history and review threads for the reason. `/how teach` explains at your pace. To pick up a PR, branch, or yesterday's session, or to get caught up on a week of work, ask for that. [Session continuity](../../skills/jimmy/playbooks/session-continuity.md) treats the old notes as claims and checks them against live state first.

## 3. Sketch only when the shape is open

A data model or public interface that is hard to undo gets a short design step: at most two sketches, then one pick. A layout or interaction question gets a [prototype](../../skills/jimmy/playbooks/prototype.md), either throwaway variants or a flagged slice you can try. Nobody builds three full versions to compare signatures. If you want a checkpoint before code, say "stop at the sketch".

## 4. Build

The matched playbook drives the build. A [bug fix](../../skills/jimmy/playbooks/bug-fix.md) reproduces first. A [refactor](../../skills/jimmy/playbooks/refactoring.md) pins current behavior before moving it. A [perf issue](../../skills/jimmy/playbooks/perf-issue.md) measures a baseline and vets any speedup with its benchmark checklist. TypeScript edits pull in the [TypeScript rules](../../skills/typescript-best-practices/SKILL.md) automatically.

## 5. Prove it on the real thing

A green build is not proof. Jimmy runs the actual command, flow, or query and reads the result. For anything a user can see, it captures [visual proof](../verification.md#visual-proof) from the PR build, with a before state beside the after. The report ends with an [evidence block](../verification.md#evidence-records): contract, tree, each command with its result, reviews, and gaps. Read the gaps line first.

## 6. Review

Any behavior change gets an independent reviewer. Changes to retries, identity, ownership, cancellation, permissions, migrations, or shared state also get a contract challenge before the first edit, then a deep-tier reviewer on the diff. The rules are in the [review policy](../review.md). For a branch you want to judge yourself, use [PR review](../../skills/pr-review/SKILL.md). Ask for "blast radius" when a small diff could break something far away.

## 7. Publish, then land

[Opening a PR](../../skills/jimmy/playbooks/opening-a-pr.md) writes the description around the final diff and its evidence. [Babysit](../../skills/jimmy/playbooks/babysit.md) gets it to merge-ready: it reads CI, sorts review comments, and stops. Merging is yours. [Shipping](../../skills/jimmy/playbooks/shipping.md) lands a PR only when you ask, and only on evidence for the live head. Jimmy posts replies or resolves threads only with your say-so for that action.

## How Jimmy coordinates

People adopting Jimmy ask this first, so here is the model.

The lead is the agent you talk to. It holds the context and owns the result. When it hands a slice to a worker or a reviewer, it writes a compact brief: goal, files, decisions already made, checks to run. The helper returns PASS, ISSUES, or BLOCKED with commands and output, not a story.

The lead does not average those reports. It reads the actual diff, reruns each reviewer's reproduction, and merges findings that share a cause. Agreement between reviewers proves nothing on its own. What comes out is three lists: confirmed defects with a reproduction, open risks with the evidence still missing, and dropped findings with the reason. Style preferences and "this might break someday" land in the third list.

A confirmed defect blocks delivery. Everything else becomes a follow-up you can see. Fixes go in as one batch, then the lead rechecks the affected behavior. It reruns the whole panel only when a fix changes what was reviewed. A reviewer that only read code is marked `static`, and every parent report keeps that label. The [delegate contract](../delegation.md) has the details.

Next: [Spec to stack](03-spec-to-stack.md).
