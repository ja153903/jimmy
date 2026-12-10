### Autopilot

Carry an approved `plan.yaml` to verified PRs, where the merge gate, not the agent that wrote the code, decides when a unit is done. The [runtime](../../../runtime/README.md) enforces the invariants in code: plan validity, scheduling, the ledger, retry and spend caps, pushes, attestation, and the gate. This playbook covers the judgment around it: which executor fits, when to hold, and when the split is wrong.

**Modes.** The operator picks one; a request to describe the run is not a go.

- **Verify-only**, the default. Every PR stops at verified, and the operator lands them with [Shipping](shipping.md).
- **Auto-merge.** Units whose [derived merge](../../../docs/plan.md#derived-properties) is `auto` merge once the gate passes at the head that lands. Every other unit stops at verified until the operator approves that unit's merge by name. A blanket grant or an agent's countersign does not count. `jimmy run` does not merge yet, so this mode always runs under the coordinator.

**Before the first unit.** The plan passes `jimmy plan check <plan.yaml>`, including the approved spec hash. Refuse a plan that fails and report every failing rule.

#### Pick the executor

Use **`jimmy run`** when the plan is a stack (each unit has at most one dependency), the mode is verify-only, the `claude` CLI and `gh` run on this machine, and the unit `verify` commands run offline in its sandbox or with a few named `--allow-domain` hosts. Follow the [runtime guide](../../../docs/runtime-guide.md): commit the plan and spec to the base branch, run `jimmy plan check --stack`, preview with `jimmy run --dry-run`, then run with `--budget-usd` and `--run-budget-usd` set to what the operator agreed to spend. Do not run a supervisor of your own next to it. Your part is reading what it prints, explaining each blocked unit with the guide's [blocked reasons](../../../docs/runtime-guide.md#when-a-unit-is-blocked), and replanning.

Use the **coordinator** below otherwise: a cloud worker without the local sandbox, a non-Claude harness, a repository whose builds need remote caches or credentials, parallel units that wait on merges, a deploy-sequenced rollout, or auto-merge mode.

#### Coordinator

You play the runtime's role, so keep its rules even where no code enforces them.

1. **One owner per unit.** Spawn it in an isolated checkout under the [delegate contract](../../../docs/delegation.md). The owner implements, writes the unit's [behavioral contract](../../../docs/verification.md#behavioral-contract) with its first implementation, runs the unit's `verify` commands, opens the PR per [Opening a PR](opening-a-pr.md), and keeps it green per [Babysit](babysit.md). It edits only its unit's `writes`. It force-pushes only its own branch, with `--force-with-lease` pinned to the SHA it last pushed, and on any push it did not make it stops and reports to you. Run a separate [contract challenge](../../../docs/review.md#contract-challenge) before the first edit only when the operator asks or the unit's behavior is still ambiguous; `jimmy run` dropped it after it cost more than a neighboring unit and blocked on spec gaps before any code existed.
2. **Schedule from the graph.** Units with no dependency path between them run in parallel off the base. In verify-only mode, a dependent stacks on its one dependency's branch once that dependency is verified, which leaves nothing to restack. Otherwise a dependent waits for its dependencies to merge. A deploy prerequisite in the plan's companion `plan.md` holds the consumer until the provider is verified live, even after the provider merges, unless the consumer ships behind a flag that is off by default.
3. **Review from outside the owner.** Launch the reviewer yourself at each new head: one fast-tier reviewer for a unit with empty `risk`, one deep-tier reviewer for a unit with `risk`, which also checks the contract against the spec. An `interaction: true` unit needs live proof on the real surface, through an available browser, application, or terminal driver, with screenshots saved for the operator. A verdict of `ISSUES` holds the unit until a fresh `PASS` at a newer head. A review carries over a clean rebase when the patch id is unchanged; checks and CI run again.
4. **Attest and gate.** The owner writes the agent fields of the PR's [attestation](../../../docs/attestation.md). You fill the runtime fields from what you observed, including the reviewer run you launched. Run `jimmy gate <pr> --plan <plan.yaml>`, adding `--stack` for a stacked unit, at every head. Any nonzero exit holds. Without the runtime, check the [gate rules](../../../docs/attestation.md#gate) by hand and say so in the report. A unit is verified when the gate passes at its current head.
5. **Wait on events.** Follow owners, reviewers, and CI with the host's native wait and status tools, such as `gh pr checks <pr> --watch`. Message an owner to give it work, not to ask how it is doing. Do not run polling loops or re-read trunk on a timer.
6. **Stay inside the bounds.** A unit gets two fix rounds for review findings, failing checks, or failed CI, and two agent failures in a row. Hitting either, or the spend the operator set, blocks the unit with its exact state and what it spent. An owner that hits a gap outside the code, such as a missing dependency, an unreachable host, or a broken external service, returns `blocked` with the cause at once instead of spending fix rounds or weakening a check.
7. **Merge only in auto-merge mode, and only `auto` units.** The owner rebases onto the current base and pushes its own branch; the coordinator then runs the gate at the head that will land and merges on a pass. The review carries over the rebase only when the patch id is unchanged. Read the PR back to confirm it merged, since a queued PR or an armed auto-merge is not a merge. Never give or bypass an approval the forge enforces, mark a PR ready, or add a merge-queue label without the operator's go for that unit.

#### Hold rules

Under either executor, hold a unit and do not offer it for merge when its diff leaves its `writes`, edits the plan or the spec, fails a required check, lacks live proof on an interaction unit, or carries an unresolved `ISSUES` verdict. When the spec no longer matches `spec.sha256`, start no new unit and hold every merge. A revision that removes a `risk` entry, sets `interaction` to false, or drops a `required_checks` entry loosens a gate, and so does disabling a check or weakening a test. None of these happens without the operator's approval, however stuck the unit is.

#### Replan and cut back

Replan when a unit shows hidden coupling, an overlap with another unit's `writes`, or evidence that fewer PRs would do. Pause the affected units, and show the operator the evidence and the simpler split. Under the coordinator, revise the plan per its [revision rules](../../../docs/plan.md#revisions) and check it again; units whose fields changed lose their evidence. `jimmy run` does not replan in place, so restart under a new plan id per [Changing the plan](../../../docs/runtime-guide.md#changing-the-plan). Cutting a stack back is a good outcome. Once the operator agrees, close the PRs it no longer needs.

On the operator's stop, every owner stops writing and reports where it stands.

**Reply:** lead with the calls waiting on the operator. Then each PR with its state, verdict, review tier, and evidence, keeping any `static` label; what merged; each blocked unit with its cause; what the run spent; and parked follow-ups.
