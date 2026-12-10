# Plan format

A plan is the contract between the planner and the runtime. The planner writes it from an approved spec. The runtime validates it, schedules its units, and gates each unit's PR on an [attestation](attestation.md). Judgment lives in the planner and the skills; this file defines what the runtime can check.

A plan states intent only. Unit state (owner, branch, head SHA, verdict) lives in the runtime's ledger, never in the plan.

## File

One YAML file per plan, `plan.yaml`, stored beside its spec.

```yaml
version: 1
id: offline-sync
revision: 1
spec:
  path: spec.md
  sha256: 9f2c...e1        # spec file content at approval
  approved_by: ja153903
  approved_at: "2026-12-07T18:00:00Z"
target:
  repo: owner/name
  base: main
  required_checks: [CI / test, CI / lint]
scenarios:
  S1: Edits made offline appear on the server after reconnect.
  S2: A conflicting edit keeps both versions and flags the conflict.
units:
  - id: P1
    title: Add the sync queue interface
    kind: interface
    depends_on: []
    writes: ["src/sync/types.ts"]
    covers: []
    risk: []
    interaction: false
    verify:
      - { kind: unit, run: "pnpm test src/sync", cwd: "." }
  - id: P2
    title: Replay queued edits on reconnect
    kind: feature
    depends_on: [P1]
    writes: ["src/sync/replay/**"]
    covers: [S1, S2]
    risk: [retries, shared-state]
    interaction: true
    verify:
      - { kind: unit, run: "pnpm test src/sync/replay", cwd: "." }
      - { kind: live, run: "scenario S1 through the app driver", cwd: "." }
```

## Fields

| Field | Type | Meaning |
| --- | --- | --- |
| `version` | integer | Format version. This document defines `1`. |
| `id` | slug | Stable plan identity across revisions. |
| `revision` | integer | Starts at 1. Each replan increments it. |
| `spec.path` | path | The spec the plan implements, relative to the plan file and inside its folder. The hash covers the file's raw bytes, so a line-ending or BOM change counts as an edit; a symlinked spec hashes its target. |
| `spec.sha256` | hex | Hash of the spec file when a human approved it. |
| `spec.approved_by`, `spec.approved_at` | string, quoted RFC 3339 | The human approval. Quote the timestamp so YAML keeps it a string. |
| `target.repo`, `target.base` | string | Forge repository and the trunk units land on. |
| `target.required_checks` | list of strings | CI check runs that must pass at every unit's head, by GitHub's `workflow / job` name. Required; an empty list states that the gate checks only what reported. Only a check run from a workflow satisfies one, never a commit status or a check run posted outside a workflow. |
| `scenarios` | map of id to text | Acceptance scenarios, copied verbatim from the spec without the goal tag. Omit scenarios the spec marks `Removed.` |
| `units[].id` | string | Unique within the plan. Used as the PR id. |
| `units[].title` | string | One change, as a verb phrase. |
| `units[].kind` | enum | `interface`, `refactor`, `feature`, `fix`, or `enabling`. |
| `units[].depends_on` | unit ids | Units that must merge first, or that this unit stacks on. |
| `units[].writes` | globs | Every file path the unit may change, relative to the repository root. Segments are literal text, `*` within a segment, or `**` as a whole segment. A bare directory names only that path; use `dir/**` for its contents. Braces, brackets, `?`, `!`, extglobs, `.` or `..` segments, `//`, a trailing `/`, and absolute paths are invalid. |
| `units[].covers` | scenario ids | Scenarios this unit makes pass. |
| `units[].risk` | enum list | [Review triggers](review.md#independent-review-triggers) the unit fires: `retries`, `identity`, `ownership`, `cancellation`, `permissions`, `migrations`, `shared-state`, `test-weakening`. Empty when none. |
| `units[].interaction` | boolean | True when the unit changes something a user drives. |
| `units[].verify` | list | Checks, each with `kind` (`unit`, `live`, `perf`, `repo`), `run`, and `cwd`. |

## Validity

The runtime refuses a plan that fails any rule, and reports every failing rule at once. `jimmy plan check <plan.yaml>` in [`runtime/`](../runtime) checks rules 1 to 5; `--draft` checks rules 2 to 5 with empty approval fields, and `--stack` adds the one-dependency limit. It exits 0 on a pass, 1 on rule failures, and 2 when the plan cannot be read or parsed, the command is misused, or the tool fails. Treat any nonzero exit as hold.

1. **Approved spec.** `spec.sha256` matches the spec file now. An edited spec needs a new approval.
2. **Graph.** Unit ids are unique, every `depends_on` names a unit in the plan, and the graph has no cycle.
3. **Coverage.** Every scenario appears in some unit's `covers`, and every id in a `covers` list names a scenario in `scenarios`. A unit with empty `covers` has kind `interface`, `refactor`, or `enabling`, and some unit depends on it.
4. **Disjoint writes.** Two units where neither depends on the other, directly or transitively, have no overlapping `writes`. When overlap cannot be decided, treat the globs as overlapping. Two globs are disjoint only when, at the same segment position, both hold literal text that differs, or when they have different segment counts and neither contains `**`.
5. **Live check.** A unit with `interaction: true` has at least one `live` check.

The planner checks rules 2 to 5 before hand-back and leaves the `spec` approval fields empty. Rule 1 holds only after the operator approves the spec. Never fill the approval fields to pass it; a plan with empty approval fields is not executable.

## Derived properties

The runtime derives these from the plan. Neither the plan nor a playbook sets them.

| Property | Rule |
| --- | --- |
| Parallel or stacked | Units with no dependency path between them run in parallel off `target.base`. A unit with unmerged dependencies waits for them to merge, or, when the execution playbook stacks, stacks on the branch of its one dependency. A stacking playbook refuses a unit with more than one dependency. |
| Review tier | Empty `risk`: one fast-tier reviewer. Non-empty `risk`: one deep-tier reviewer, which also checks the implementer's contract against the spec. `jimmy run` runs no separate contract challenge: in its first smoke run, two challenges of a small unit's contract cost more than the whole neighbouring unit and blocked it on spec gaps before any code existed. |
| Live verification | Required only when `interaction` is true. |
| Merge | `auto` when `risk` is empty and `interaction` is false. Otherwise the operator approves that unit's merge by name; a blanket grant or an agent's countersign does not count. |

The merge rule is a starting default for the operator to confirm or tune per repository.

## Writing a plan

The planner splits the spec against these rules. The runtime can check only the validity rules; these need judgment.

1. **Each unit merges on its own.** Trunk stays working after every unit: the change is additive, behind a flag, or lands an interface first. When callers deploy separately from the change, one unit adds the new interface, later units move callers, and a final unit removes the old one.
2. **Interfaces first.** Put shared types, schemas, and contracts in an early `interface` unit, so later units run in parallel against a fixed boundary.
3. **Isolate risk.** Put the changes that fire a review trigger in their own small unit. A narrow risky unit gets deep review and a human merge while the rest flows through.
4. **Refactor before feature.** A behavior-preserving `refactor` unit precedes the behavior change, so each diff asks one kind of review question.
5. **Size for review.** A unit is one change a reviewer can judge in one pass. Split a unit whose diff mixes unrelated concerns.

## Revisions

Replan when a unit reports that the split is wrong, such as a hidden coupling or an overlap with another unit's writes. Revise only the affected units and increment `revision`.

- A merged unit cannot change. Add a new unit instead.
- Changing a unit's `writes`, `covers`, `risk`, `interaction`, or `verify` invalidates its attestations. Its next head needs fresh evidence. Other units keep their evidence and restamp `plan` to the new revision.
- A revised plan must pass every validity rule before the runtime schedules from it.
- A revision that removes a `risk` entry, sets `interaction` to false, or removes a `required_checks` entry loosens a gate and needs the operator's approval.
