# Reflect rubric

One checklist, applied once per transcript or slice. A slice worker gets this file, its list of root sessions, and nothing else it must obey. Workers read and report; they do not edit, commit, or post.

## Scan

Look at each root session from three angles in the same pass.

**Judgment.** What went wrong and what the operator corrected. Scope that grew past the smallest shippable fix. Escalations out of proportion to the risk. Decisions whose stated reason was not the real one. Preferences the operator repeated.

**Tooling and self-sufficiency.** Commands, flags, and paths the agent had to rediscover. Waiting by polling when the host offered a completion signal. Artifacts lost between steps. Context the operator pasted by hand that the agent could have fetched from a tracker, chat, trace, or forge tool it had.

**Second order.** Proof that was skipped or self-reported instead of observed. A verdict that a later one superseded before the work shipped. Callers and sibling consumers the fix ignored. A skill that should have fired and did not, or fired late. What did not happen but should have.

Only route to a skill the session used. A skill counts as used when the transcript shows its `SKILL.md` read, a brief naming it, or a call to its documented commands. A skill that was available and should have fired routes as `tune description: <path>`.

For each finding, return:

- **Principle.** One sentence a future agent can act on. No incident detail that will drift, like SHAs, byte counts, or version numbers.
- **Evidence.** Root session, turn or event, and a short quote. Group children under their root.
- **Routing.** Skill or doc path and section, `tune description: <path>`, `structural`, or `/correct`.

## Accept

A finding reaches Accepted only if it passes every bar.

| Bar | Reject when | Reason code |
| --- | --- | --- |
| Recurrence | Fewer than two independent roots, unless it is a labeled `n=1` severe gap with its evidence limit (any mode) | `one-off` |
| Already covered | The target already says it, clearly and where an agent would see it. If the rule exists but is buried or contradicted, accept a wording or placement fix, not a new rule | `already-covered` |
| Structural | A lint, schema, runtime check, or host capability could enforce it. Route to the backlog instead | `structural` |
| Decision-changing | A future agent would read more text but act the same | `no-decision-change` |
| Durable and specific | It will not survive code drift, or it is too vague to recognize when it applies | `drift` or `vague` |
| Used | It routes to a skill the session never used and was not a missed trigger | `skill-not-used` |
| Owner | The cause lives in one repository's code or conventions | Hand to `/correct` |

Distrust broad remedies. A universal gate, a bigger reviewer panel, or another generic checklist usually means the diagnosis stopped before asking why the existing rule did not fire.

## Report

```markdown
**Coverage.** <n> roots screened, <n> excluded (routines, no human turns), <n> child transcripts used as support.

## Accepted

| Problem | Proposal | Routing | Citations |
| --- | --- | --- | --- |
| <one sentence> | <one sentence> | <path + section, or tune description: path> | <roots and turns> |

## Rejected or deferred

- <principle>: <reason code>

## Structural backlog

- <pattern>, <where it was hit>, <mechanism that would enforce it>

## /correct handoffs

- <class>, <repo>, <citations>

## Limits

<sample size, n=1 items, unmeasured claims, evidence that was not available>
```

One sentence per cell. A reviewer should judge each row in a few seconds.
