---
name: pr-review
description: Review a PR, branch, or final implementation diff for correctness and concrete maintainability costs, with evidence, composition checks, and explicit verification limits; or, in Blast radius mode, find what a change breaks elsewhere and prove the fact its safety rests on. Use for PR review, "blast radius of X", or "what could this break".
---

# PR review

Pick the mode. **Review** (default) returns findings on a PR, branch, or diff. **Blast radius** when the user asks what a change could break elsewhere, or about a small diff they don't trust yet.

## Review

Return actionable findings and an honest account of coverage. Use this procedure for requested reviews and the lead's final implementation review. A standalone review produces findings without repairs. An implementation review retains its authority to fix in-scope violations.

### Establish the review contract

Apply the shared [review policy](../../docs/review.md), [verification evidence](../../docs/verification.md), and [efficiency rules](../../docs/efficiency.md). Preserve explicitly configured review limits and model choices in the [settings](../../docs/efficiency.md#settings) precedence. A findings-only review defaults to static inspection unless the user authorizes execution; label its result `static`, and keep the label when the review runs inside another workflow. Carry command limits, review scope, and authorized writes into reviewer briefs. Review preferences do not weaken required implementation checks.

Identify the target, base, head, and intended behavior from the request, PR description, linked requirements, and repository instructions. Check the author's interpretation against the requirements. Record inaccessible requirements and consequential ambiguity as coverage gaps. For a stack, use the actual parent as the base and account for earlier dependencies.

Record commit IDs and relevant working-tree state. For local and implementation reviews, inspect the complete final diff, including staged, unstaged, untracked, and delegated changes. Distinguish local changes from the published PR. Do not silently review a stale head or omit an untracked implementation file.

### Inspect behavior and consequences

Trace affected callers, contracts, ownership, and state transitions beyond the changed lines. Identify regressions introduced or exposed by the change. Report unrelated pre-existing problems separately only when material, with their provenance.

Check the boundary the tests actually exercise. Look for synchronous mocks replacing deferred completion, omitted ownership providers, transformed inputs validated but not consumed, and smoke checks that bypass the production loader or consumer. A test count does not establish those guarantees. Apply findings across the affected diff and analogous paths rather than only the examples named in an earlier round.

Scale depth to the affected behavior. For permissions, migrations, retries, identity, cancellation, and shared state, trace relevant valid and invalid cases, event ordering, partial failures, and recovery. Check compatibility with existing callers, persisted data, and mixed versions when applicable. A wording-only change does not need a lifecycle audit.

Record whether [review policy](../../docs/review.md) requires independent review and why. When triggered, use [interrogate](../interrogate/SKILL.md) under the same scope and evidence standard. Another pass by the same agent is not independent. Report unavailable required independence without claiming review completion.

### Check composition and engineering taste

Apply repository rules and [Functional Composition](../jimmy/references/principles/functional-composition.md). Inspect the areas the diff reaches; report a file or symbol and result for each one that applies, and leave out the ones it does not reach:

| Area | What to inspect |
| --- | --- |
| Domain purity and explicit inputs | Decisions receive relevant values explicitly. Time, randomness, configuration, and hidden state do not silently determine their results. |
| Visible side effects | Callers visibly coordinate reads, writes, logging, and transactions. Helpers do not conceal effects behind apparent calculations. |
| Caller-owned data | Functions preserve inputs unless mutation is part of their explicit contract. Local mutation of fresh data is allowed. |
| Responsibility boundaries | Functions, components, hooks, and modules isolate understandable responsibilities. Avoid pass-through layers, scattered domain assumptions, and duplicate sources of truth. Clear loops and simple inline expressions are allowed. |

Enforce engineering taste when it follows an applicable rule or has a concrete maintenance cost. Name what becomes harder or less reliable, where the cost occurs, and a simpler change that addresses it. Consider constraints and tradeoffs before recommending restructuring. A small helper can clarify one responsibility even with one caller.

Do not flag equivalent loop styles, naming preferences, file length alone, or hypothetical future flexibility. Do not demand a rewrite merely because another design is possible. A minor rule violation is not automatically a blocker. Companion review lenses do not lower this evidence bar or override the findings filter.

### Check comments

A comment either tells the next reader something the code can't, or it costs them time and trust. Judge each comment in the reviewed diff after reading the code around it. Leave comments outside the diff alone.

Flag these, with the exact line and the harm:

- Narration that restates the next line, or plan notes pasted into source.
- A comment the change made stale: it still describes old control flow, a removed parameter, or behavior the code no longer has.
- Commented-out code and decorative banners.
- A suppression (`@ts-ignore`, `@ts-expect-error`, `eslint-disable`, a skipped or loosened check) that hides a type, correctness, or safety bug. Recommend fixing the defect, not rewording the suppression.

Keep these unflagged: a short why, invariant, or boundary-contract note; a constraint set by an external tool, platform, or version; public API docs; license headers; formatter and codegen directives; a style-only suppression that states its reason; issue or RFC links; and deliberate-shortcut markers the repository's instructions define, when they name the tradeoff or follow-up.

A comment that claims a rule ("do not remove", "must stay in sync") is a lead, not a verdict. Check the nearby code or history. If the rule is false, flag the comment. If it is real and a type, test, or lint could hold it, recommend that, and send a recurring class to [correct](../correct/SKILL.md). Never recommend deleting a real warning that nothing else enforces.

Comment findings meet the same evidence bar and findings filter as the rest of the review. A findings-only review reports them and deletes nothing. When you delegate, put this section in the `reviewer` brief under the hygiene lens.

### Assess verification

Inspect tests for the changed behavior, boundary cases, and meaningful failure paths. Check whether assertions would detect the claimed regression. Passing tests alone do not establish correctness.

Identify applicable existing lint, type, and architecture checks from repository instructions and executable configuration. Run them for implementation completion. For findings-only review, run only what the execution policy permits. Inspect commands and prerequisites first. Do not install dependencies or alter the environment merely to expand coverage.

Record executed commands, working directory, scope, reviewed input state, and observed results. Distinguish checks you ran from author claims and existing CI evidence. Reuse evidence only while relevant inputs remain unchanged. Missing, unavailable, or prohibited checks are gaps, not passes. Do not label failures pre-existing without baseline evidence.

### Validate and prioritize findings

Check each candidate against actual code and reachable callers. Merge duplicate root causes. Each finding includes:

- Severity and precise source location, preferably the smallest relevant changed range.
- Triggering condition, expected behavior, actual failure or maintenance cost, and practical impact.
- Supporting code, an applicable rule, or observed evidence. Distinguish static reasoning from executed reproduction.
- A focused correction or simpler alternative when useful, without repairs during findings-only review.

Use repository severity conventions. Otherwise use P0 for an immediate critical issue, P1 for a serious issue requiring prompt correction, P2 for an actionable defect or material maintainability cost, and P3 for a minor issue. Severity follows demonstrated impact. State whether a finding prevents approval and why. Keep optional improvements separate from blockers.

Apply the findings filter. Under `correctness`, omit taste-only findings. Under `all`, require the same concrete cost or repository rule for maintainability feedback. Discard subjective preferences and unsupported speculation. Keep material unresolved security, migration, concurrency, or data-loss risks visible with the exact missing evidence. Do not present those risks as confirmed defects.

To act on comments other reviewers or bots left on an open PR, use [Comment triage](../jimmy/playbooks/babysit.md#comment-triage).

### Complete the review

Recheck fixes and affected behavior after authorized edits. Refresh the relevant diff and evidence after head, base, or working-tree changes. Do not restart an entire panel unless the change warrants it.

Keep the lead's reviewed input and findings in task state and the handoff. For a standalone findings-only review, return the findings without writing records unless separately authorized. The orchestrator records actual independent reviews under the shared [review records](../../docs/review.md#records), tied to the exact brief each reviewer received. Do not submit a lead self-review as an independent review record. A lead review does not satisfy required independence or the [delivery requirements](../../docs/review.md#delivery).

Return findings first, ordered by severity, followed by a concise review record:

- Reviewed base, head, local state, and scope.
- Results for the composition areas the diff reaches, with file or symbol evidence.
- Commands and outcomes, evidence reused, and coverage gaps.
- Unresolved violations, justified exceptions, material risks, and anything preventing approval.

An empty findings list is valid. Say "no findings" within the reviewed scope and disclose verification limits. Do not imply approval while required evidence or review remains unavailable. AI review is judgment, not proof. Do not claim hooks or CI enforcement unless configured and verified. Prefer scoped deterministic rules for recurring mechanical violations when tooling changes are authorized.

A verdict does not authorize source repairs, commits, pushes, GitHub comments, formal approval, CI retries, monitoring, or merging. Perform those actions only when separately authorized by the task.

## Blast radius

Find what a change breaks somewhere else, before it ships.

Companion to `how` and `why`. `how` tells you what the code does. `why` tells you why it's shaped that way. Blast radius tells you what it breaks somewhere else.

Listing the callers is not the job. The agent can grep those in a second. The job is the breakage grep won't show you.

### Don't trust your own writeup

A blast-radius writeup that sounds right is worthless. It reads as convincing whether or not it's true. So don't hand back the writeup. Find the one or two facts the whole thing depends on and prove them by running code.

#### How sure are you

For each fact the change's safety depends on, get it as far down this list as is cheap, and say where it stopped.

1. You said so. Worthless on its own.
2. You pointed at the line. A real `file:line`, or the library's own source.
3. You showed the bad case can't happen. You walked the failure step by step and it doesn't reach.
4. You ran it. A script or test that calls the real code and fails loud if you're wrong.
5. You reproduced it in the running app.

Step 4 is usually one small script that imports the same library the app ships and calls the exact function you're worried about.

### Steps

1. Read the change. The diff, the symbols it adds, changes, and deletes, and what it now does differently, including the part the diff doesn't spell out. Use `why` step 2 to pull the PR and commits.
2. Find the one fact it's safe because of. Most changes that look risky are safe because of a single fact, like "this call only drops already-dead cache entries and does nothing else". Find that fact. If it holds, most risky cases are cleared at once. Spend your time here, not on a long list of maybes.
3. Look where grep stops. Read the source of the library you call, and check its pinned version and any local patch. Work out when things run: microtasks, unmount and teardown, Solid versus React. Follow what a symbol search misses: the JSON an API returns, a DB column, a wire format, another language reading the same bytes, a feature flag, code three hops downstream.
4. Be honest about each risk. Give it a real chance of happening and a real cost if it does. Keep the risks you confirmed. List the ones you checked and cleared separately. Same rules as `why`. Cite a real `file:line`, a search that finds nothing is still an answer, and never make up a caller or an API.
5. Prove the one fact. Write a script or test that runs the real code, run it, and paste what happened.
6. For a big or wide change, run it as an `arena`. Ask more than one model the same question and merge the answers. Different models catch different real bugs.

### What to hand back

- **What it does.** What changed, including the part that isn't obvious.
- **The one fact it's safe because of.** State it, say which step you got it to, and show the proof. If you couldn't prove it, write unproven.
- **Risks.** Each names how it breaks, the `file:line`, how likely and how bad, and how to check. Paste the proof for the ones that matter.
- **Cleared.** What you checked and why it's fine.
- **Before you merge.** The cheapest test or repro that catches the real bug, including the script you wrote.

Write it through the unslop pass in [technical-writing](../technical-writing/SKILL.md#cut-ai-tells-unslop), cite real code, and strip anything private before it goes anywhere public.

**Reply:** the writeup above, with the one safety fact either proven or marked unproven.

Adapted from [figma/jimmy PR review](https://github.com/figma/jimmy/blob/1a941381334cf8683a4e0814fc759baf0e873852/skills/pr-review/SKILL.md). The package retains the upstream MIT license in [LICENSE](../../LICENSE).
