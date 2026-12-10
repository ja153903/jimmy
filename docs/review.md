# Review policy

This is the authoritative review policy. Other skills and playbooks link here instead of restating the triggers.

## Lead review

The lead reviews every completed diff against the user's contract and the repository's required checks. Use [PR review](../skills/pr-review/SKILL.md) for requested reviews and the lead's final implementation review. It supplies inspection and reporting guidance; this policy remains authoritative for independent review and delivery.

## Independent review triggers

Require independent review for any implementation that changes observable behavior, including local-only tasks. Judge the diff and its callers, including changes to defaults, configuration, instructions that govern agent behavior, and refactors that could change runtime behavior.

Independent review is required when the diff changes logic or event ordering that governs any of:

- retries
- operation or session identity
- ownership
- cancellation
- permissions
- migrations
- shared mutable state

It is also required when the diff weakens tests: it deletes a test file, removes or changes an assertion, or skips or focuses a test (`.skip`, `.only`, `xit`, `@Disabled`, and similar).

This includes intended behavior-preserving refactors of that logic or ordering. The trigger is the observable change in the code; the implementer does not need to identify a specific defect or risk first.

Documentation, formatting, and symbol-only renames do not trigger independent review by topic alone. An explicit user request or a repository requirement also triggers independent review.

Use [interrogate](../skills/interrogate/SKILL.md) to run it.

## Contract challenge

When the planned change will fire an independent review trigger, run a contract challenge before the first edit. The diff review still runs afterward; the challenge does not replace it.

One exception: a unit of a confirmed plan, run by `jimmy run` or the [Autopilot](../skills/jimmy/playbooks/autopilot.md) coordinator, skips the separate challenge. The confirmed spec and `plan.yaml` already fix its contract, and its deep-tier reviewer checks the implementer's contract against the spec along with the diff ([plan review tier](plan.md)). Run the challenge anyway when the operator asks or the unit's behavior is still ambiguous.

The challenger is independent of the author and works from source only: the user's request, relevant documented behavior, the [behavioral contract](verification.md#behavioral-contract) with its paired cases, and read access to the current code. There is no diff yet. The challenger looks for:

- a real consumer, caller, or retained client the contract ignores
- an ordinary lifecycle event the contract would wrongly invalidate or wrongly allow
- a plausible harmful fix that satisfies every planned check
- a reading of the request the contract silently narrows or widens

The challenger ends with `VERDICT: PASS` or `VERDICT: ISSUES` and cites file and line for each finding. Revise the contract and planned checks for confirmed findings before implementing. Record the challenge in the [evidence block](verification.md#evidence-records). If independence is unavailable, report the missing challenge; self-review does not substitute.

## Reviewer tier

Match reviewer cost to the diff. Use the `reviewer` role and name its lens in the brief; correctness is the default. A diff that trips only the general behavior-change trigger gets one reviewer on the host's faster model tier. Reserve the deep tier for a diff that trips a listed trigger above, an explicit request, or a fast review that surfaces a material concern it cannot settle. Requested reviewer models, a model named in the role's own definition, and [settings](efficiency.md#settings) take precedence in that order.

The reviewer starts from the brief, opens only the callers and files needed to test a specific hypothesis, and stops once it reaches a verdict. A fixed call count would cut off the review that needs one more caller as readily as it trims a wandering one, so the stopping rule is the verdict, not a number.

## Reviewer input

Reviewers receive:

- the original user request
- relevant documented behavior
- the author's interpretation of the request (the behavioral contract)
- the surrounding lifecycle of the changed code
- the complete relevant diff
- observed verification results for the reviewed tree, including the commands, outcomes, and coverage gaps

Reviewers check the author's interpretation against the user's contract as well as checking the implementation. A correct implementation of a wrong interpretation is a finding.

After the repository checks pass, focus independent review on what those checks could have missed. Ask for the affected caller or input, the failure mechanism, and the expected and observed behavior. Include the reproducer when practical. Treat an established repository convention as actionable when the reviewer can cite it. Fix confirmed findings and rerun affected checks. Keep unresolved material risks visible in the delivery report.

## Records

Record in task state:

- the review trigger, or the concrete reason no trigger applies
- the latest review request, with its reviewed `<base>..<tree>`, mode, and verdict
- the reviewed input state (commit plus relevant staged, unstaged, and untracked files)
- findings
- disposition of each finding

Record the review in the [evidence block](verification.md#evidence-records). No script is involved:

- **Brief.** Write the [reviewer input](#reviewer-input) as one Markdown message: the request, the contract, the verification summary, and the complete output of `git diff <base>` plus untracked files. Give every reviewer the same brief.
- **Base.** Use the pre-change revision for local work and the PR merge base (`git merge-base origin/<target> HEAD`) for PR delivery.
- **Verdict.** The reviewer ends with `VERDICT: PASS` or `VERDICT: ISSUES` as the final nonblank line. Record who reviewed, the base and tree, the verdict, and each finding's disposition.
- **Mode.** Record whether the reviewer executed anything. A review that only read code is `static`. A static PASS says the reviewer found no defect by reading; it does not prove runtime behavior.
- **Coverage.** A PASS covers only the diff the reviewer was shown. When a later change touches a file that fired a trigger, the earlier PASS no longer covers it; brief again. An unresolved ISSUES on an overlapping file blocks delivery. The latest verdict governs: a PASS on a narrow path is superseded by ISSUES on an expanded path, and a fix for those ISSUES that changes behavior or a triggering file needs a renewed verdict under this rule.

Carry a static limit through every nested workflow. A delegate, a PR review inside babysit or autopilot, or a shipping lane that reviewed statically reports `static`, and every parent repeats it in its own report. No parent upgrades a static PASS to a runtime pass, and a summary never drops the limit.

Apply the triggers above as written; never argue a fired trigger away.

If required independence is unavailable, report the missing review and do not claim review completion. Self-review does not substitute for required independent review.

## Count and rounds

Honor explicitly requested reviewer counts, then counts from [settings](efficiency.md#settings). Otherwise use one independent reviewer and one round.

After fixes, recheck the changed scope and affected behavior. Repeat independent review when a fix introduces a new trigger or invalidates the earlier review, for example by changing the reviewed interpretation or the guarded logic itself.

## Delivery

Before reporting implementation work as complete, pushing commits, or publishing a PR, verify the actual diff against the behavioral contract and required repository checks. When independent review is required, compare the outgoing diff with the `<base>..<tree>` recorded for the latest verdict, and confirm that verdict is a PASS covering it with its confirmed findings resolved. If an edit since then invalidates that coverage, obtain a renewed verdict before pushing. Reuse valid evidence across local handoff and PR preparation. Recheck affected behavior and renew review coverage after changes that invalidate it.

Run the applicable pre-publication checks locally or in an isolated environment. Check forge-only CI once the outgoing diff has been published and require it for merge readiness.

If a required check or review fails or is missing, or confirmed findings remain unresolved, keep the work local and report the blocker and the evidence you have. For a PR already open, keep the new changes local until they meet the same requirements.

## External actions

Posting a reply on a PR, issue, or ticket and resolving a review thread are external actions. Take each only with the user's explicit authority for that kind of action in the current task, such as "reply to the review comments" or "resolve the threads you fixed". Authority to fix, push, babysit, or open a PR does not include replying or resolving. Without it, draft the reply in the report and leave the thread open. Resolve only threads whose finding you fixed or disproved, after the fix is pushed. Never resolve a thread a human reviewer must judge.

## Recurring PR findings

Use actual PR review comments when available. Confirm the finding against the diff and repository conventions, then look for the same cause across comparable changes. Encode recurring mechanical findings in lint or type checks, behavior failures in regression tests, and repository conventions in the instructions read before editing. Prefer extending an existing check or instruction.

Compare actionable findings per comparable PR and regressions found after merge before and after a workflow change. Deduplicate findings by cause and use the same observation window and reviewer setup when practical. Report when the available sample is too small to judge the effect.
