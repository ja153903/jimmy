# Jimmy runtime

An optional TypeScript runtime, built on [Effect](https://effect.website), that enforces the parts of Jimmy's workflow a prose instruction cannot. The skills stay Markdown and keep working without it.

## Why it exists

Jimmy's goal is a workflow that takes a spec, or just a conversation, splits the work into PRs, and delivers them with proof. The skills already describe that pipeline: [Intake](../skills/jimmy/playbooks/intake.md) writes the spec, [Multi-phase plan](../skills/jimmy/playbooks/multi-phase-plan.md) splits it into a `plan.yaml`, and [Autopilot](../skills/jimmy/playbooks/autopilot-full.md) runs the units. Written only as prose, that pipeline has two weaknesses.

**An agent following prose is a lossy executor.** The autopilot playbooks contain a supervisor written in Markdown: hourly ticks that re-read the playbook to fix drift, stall detection by side effects, and subagent bookkeeping so a replacement can take over. Those are the jobs of a scheduler and a state store. Prose does them only as well as each agent remembers to.

**The agent being gated is also enforcing the gate.** A merge rule that says "only after review passes and the spec is unchanged" is checked by the same agent that wants the merge. The autopilot playbook already names the problem ("the owner is the one who wants green") and patches it with countersigns. Code can refuse outright.

So the work splits along one rule: **judgment stays in Markdown, invariants move to code.**

| Code (this runtime) | Markdown (the skills) |
| --- | --- |
| Validating a plan's shape: graph, coverage, disjoint writes, spec approval | Turning a conversation into a spec |
| Computing what a unit needs: review tier, live checks, merge mode | Deciding how to split the work |
| Gating a merge on evidence that matches the live head | Writing the contract, implementing, reviewing |
| Scheduling ready units and keeping a durable record | Replanning when a split turns out wrong |

The two layers meet at two documented formats: [the plan](../docs/plan.md), which the planner writes and the runtime checks, and [the attestation](../docs/attestation.md), which each PR carries and the merge gate checks. In an attestation, the runtime writes the fields it observed itself, such as SHAs and reviewer run ids, so an agent cannot vouch for its own merge.

## What it does today

`jimmy plan check` validates a `plan.yaml`:

```sh
node src/cli.ts plan check path/to/plan.yaml           # rules 1-5, for execution
node src/cli.ts plan check path/to/plan.yaml --draft   # rules 2-5, approval empty, for the planner
node src/cli.ts plan check path/to/plan.yaml --stack   # adds the one-dependency limit
```

It reports every failing rule at once, and on a pass prints each unit's wave, review tier, live-check requirement, and merge mode. It exits 0 on a pass, 1 on rule failures, and 2 for anything else. Callers treat any nonzero exit as hold. The plan's scenario text is not yet checked against the spec, and the output says so.

`jimmy gate` checks a PR against the [merge gate](../docs/attestation.md#gate), run from a checkout of the plan's target repository:

```sh
node src/cli.ts gate 42 --plan path/to/plan.yaml
```

It observes the PR head, merge base, patch id, changed paths, and CI itself through git and `gh`, reads the PR's attestation block for the agent's evidence, and reports every failing rule at once. It never merges. Same exit codes. Every run prints what it could not observe yet: the review and challenge results come from the block until milestone 3 launches those runs, the plan file is trusted, and with an empty `target.required_checks` a required CI check that never reported is invisible to it.

`jimmy run` (milestone 3a) shows what a run would do next:

```sh
node src/cli.ts run path/to/plan.yaml --dry-run
```

It requires the plan to pass `plan check --stack`, reads the run ledger beside the plan, looks up each started unit's PR, and prints every unit's next action, or why it waits, runs, or is blocked. It starts, pushes, and records nothing. Without `--dry-run` it exits 2 until milestone 3b.

## Roadmap

Each milestone is useful on its own.

1. **`jimmy plan check`.** Done.
2. **`jimmy gate <pr>`.** Done. Computes the runtime-owned attestation fields from git and the forge, and checks the merge gate. The Markdown autopilot uses it as its enforcer.
3. **`jimmy run`, stack mode.** A reconciler that dispatches agents through `claude -p` and stops each PR at verified. Nothing merges, so mistakes are cheap. Built in slices: 3a, the ledger, the reconciler, and `--dry-run`, is done; 3b adds the executors (worktrees, `claude -p`, pushes and PRs); 3c adds the loop and crash recovery.
4. **Auto-merge.** Merge units the approved plan marks `auto`. This milestone adds a GitHub App identity for agents, so the operator's approval is enforced by the forge, not by a record an agent could write.

## Design

- **Pure core, effects at the edges.** Validation, derivation, and the gate are pure functions over parsed data, so every rule is a table-driven test. Reading files, hashing, git, and the forge sit at the edge as effects, and their results are plain data the rules take as input.
- **Parse at the boundary.** `plan.yaml` is decoded strictly with Effect Schema into branded types. Unknown keys and malformed values stop at the door.
- **A reconciler, not durable workflows.** `jimmy run` will read the ledger and the forge each tick, compute actions with a pure function, and run them. It holds no memory between ticks, so a crash recovers by running again, and a replan is just new input. Durable per-unit workflows were considered and deferred: replanning would have to rewrite workflows already in flight.
- **The ledger.** `ledger.jsonl` beside the plan is the run's memory: append-only JSON lines, one event per line, such as `started`, `dispatched`, `implemented`, `pushed`, `review`, `gated`, or `blocked`. A unit is verified when the gate passed at the head the runtime last pushed. A line that does not decode stops the run instead of being skipped. An agent launch is recorded before it starts, so a crash leaves a trace. Each unit's `started` event carries a fingerprint of its definition; a changed unit, or events from another plan revision, hold the whole run, because replanning is not supported yet.
- **Stack by verification.** A dependent starts once its dependency is verified, not as soon as it exists. That gives up some parallelism down a stack, but nothing pushes after verification, so no branch ever needs a restack. Merge a stack only after every unit is verified: merging a parent early retargets its dependents' PRs, and the run blocks them.
- **Bounded loops.** Two contract challenges with issues, two fixes, three reviews without a verdict, two failures in a row of one agent role, or thirty gate runs waiting on CI block the unit for a human. A PR head the runtime did not push, a closed or draft PR, or a gate failure that CI cannot explain blocks it at once.
- **Conservative by default.** When the runtime cannot prove something safe, it treats it as unsafe. For example, two `writes` globs count as overlapping unless they provably are not, including on case-insensitive filesystems.

## Develop

Requires Node 26, which runs the TypeScript sources directly, and pnpm. `jimmy gate` also needs git 2.40 or later and an authenticated `gh`.

```sh
pnpm install
pnpm check   # tsc --noEmit
pnpm test    # vitest
```

Dependencies are pinned to versions that clear pnpm's minimum release age. Do not add `minimumReleaseAgeExclude` entries to get a newer release.
