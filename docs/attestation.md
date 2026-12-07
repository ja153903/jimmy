# Attestation format

An attestation is the machine-readable form of the [evidence block](verification.md#evidence-records) for one [plan](plan.md) unit at one head. The runtime merges a unit's PR only when a valid attestation covers the PR's live head.

## Who writes what

The agent that wants the merge cannot be the only source of its proof. Each field has one author:

- **runtime** fields record what the runtime observed itself: SHAs, patch id, and which run reviewed. The runtime overwrites any agent value for them.
- **agent** fields record judgment: the contract, check results, scenario coverage, findings, and gaps.

The runtime launches the reviewer and challenger itself, so their identity and verdict come from runs it observed, not from the author's report.

## Location

One fenced block in the PR body with the info string `jimmy-attestation`. Replace it on every new head; keep earlier ones in the runtime ledger.

````markdown
```jimmy-attestation
version: 1
plan: offline-sync@1
unit: P2
head: 4b1e9c0d7a...        # runtime
base: 81aa02f3c4...        # runtime
patch_id: 7c0f...          # runtime
contract:
  interpretation: Queued edits replay once, in order, after reconnect.
  keep: [An edit queued before a socket reconnect still replays.]
  reject: [An edit the user discarded never replays.]
checks:
  - { kind: unit, run: "pnpm test src/sync/replay", cwd: ".", exit: 0, result: "42 passed", tree: 4b1e9c0d7a... }
  - { kind: live, run: "scenario S1 through the app driver", cwd: ".", exit: 0, result: "edit visible on server after reconnect", tree: 4b1e9c0d7a... }
scenarios:
  - { id: S1, status: covered, evidence: [1] }
  - { id: S2, status: gap, evidence: [] }
challenge:
  status: pass
  run: chal-01JF...        # runtime
review:
  tier: deep
  run: rev-01JF...         # runtime
  range: 81aa02f3c4..4b1e9c0d7a
  mode: executed
  verdict: pass
  findings:
    - { summary: "replay skipped after app restart", disposition: fixed }
gaps: [S2 conflict path not exercised live]
```
````

## Fields

| Field | Author | Meaning |
| --- | --- | --- |
| `version` | agent | Format version. This document defines `1`. |
| `plan` | agent | `<plan id>@<revision>` the unit belongs to. |
| `unit` | agent | The plan unit id. |
| `head` | runtime | Full SHA of the attested commit. |
| `base` | runtime | Merge base with the unit's target branch. |
| `patch_id` | runtime | `git patch-id --stable` of `base..head`. |
| `contract` | agent | The [behavioral contract](verification.md#behavioral-contract): interpretation plus `keep` and `reject` cases. |
| `checks[]` | agent | Each check run: `kind`, `run`, `cwd`, `exit`, one-line `result`, and the `tree` it ran on. |
| `scenarios[]` | agent | Each scenario in the unit's `covers`: `status` (`covered` or `gap`) and `evidence` as indexes into `checks`. |
| `challenge.status` | runtime | `pass`, `issues`, `not_required`, or `missing`. |
| `challenge.run` | runtime | The challenger run id. |
| `review.tier` | runtime | `fast` or `deep`. |
| `review.run` | runtime | The reviewer run id. With several audit lanes, the lane at the unit's review tier. |
| `review.range` | runtime | `base..head` the reviewer was shown. |
| `review.mode` | runtime | `static` or `executed`. |
| `review.verdict` | runtime | `pass`, `issues`, or `missing`. |
| `review.findings[]` | agent | Each finding with `disposition`: `fixed`, `disproved`, `deferred` (with a follow-up link), or `open`. |
| `gaps` | agent | What was not covered, in plain words. |

## Gate

The runtime merges, or offers the merge to a human per the plan's [merge rule](plan.md#derived-properties), only when every rule holds:

1. **Live head.** `head` equals the PR's current head SHA, and forge CI is green at that SHA.
2. **Clean evidence.** Every check has `exit: 0` and `tree` equal to `head`. A dirty tree cannot be attested.
3. **Coverage.** Every scenario in the unit's `covers` has status `covered` with at least one evidence index. A `gap` blocks auto-merge and goes to a human.
4. **Live proof.** A unit with `interaction: true` has a passing `live` check.
5. **Review.** `review.verdict` is `pass`, `review.range` ends at `head`, and no finding is `open`. A unit with non-empty `risk` also needs `challenge.status: pass` and `review.tier: deep`.
6. **Plan match.** `plan` names the current plan revision, the spec file still matches the plan's `spec.sha256`, and the diff touches only paths in the unit's `writes`.

A new head invalidates the attestation, with one exception: when the new head's `patch_id` equals the attested one, as after a clean rebase, the review and challenge carry over. The checks and CI do not carry over and run again at the new head.

A `static` review never satisfies the live proof rule, and every report that cites it keeps the `static` label.
