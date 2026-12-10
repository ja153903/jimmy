# Spec to stack

Some work is too big for one PR: a migration, a cross-service change, a program of fixes. Jimmy carries it from a conversation to a stack of verified PRs in three gated steps. You approve each gate, and you merge.

A single ticket skips straight to one PR. [Ticket to PR](../../skills/jimmy/playbooks/ticket-to-pr.md) reads the issue, states a contract, implements it, and opens a PR that links back:

```text
/jimmy implement #123 and open a PR
```

## Step 1. Spec

Talk the idea through, then ask:

```text
/jimmy turn this conversation into a spec
```

[Intake](../../skills/jimmy/playbooks/intake.md) writes goals with their sources, non-goals, numbered scenarios, and open decisions, each with a default. An idea someone floated and nobody agreed to does not become a goal. Your gate: confirm the spec or change a decision.

## Step 2. Plan

[Multi-phase plan](../../skills/jimmy/playbooks/multi-phase-plan.md) first tries to prove one PR is enough. Too many PRs is the usual failure. When the split is real, it writes a `plan.yaml` where each unit lists the files it owns, the scenarios it covers, its risk, and whether a user drives it. The [plan format](../plan.md) is the schema, and `jimmy plan check` rejects a plan whose graph, coverage, or file ownership is wrong. Your gate: review the split and say go. That go records the spec's approval.

## Step 3. Run

[Autopilot](../../skills/jimmy/playbooks/autopilot.md) carries the plan. Where the runtime can host it, that means `jimmy run`: each unit runs in a sandboxed clone, the runtime runs the checks itself, records every step in an append-only ledger, pushes the branch, and writes a PR attestation. `jimmy gate` refuses a merge when that evidence doesn't match the live head. Where the runtime can't host it, Autopilot coordinates the same steps from the chat.

By default every PR stops at verified and you land the stack bottom first. `jimmy run` stops every PR at verified; it does not merge yet. In auto-merge mode, which runs from the chat coordinator, units with no listed risk that no user drives merge once the gate passes. Anything else still waits for you to approve that unit by name. Units of a confirmed plan skip the separate contract challenge unless you ask for one or the unit is ambiguous, because the spec already fixes their contract; the deep reviewer checks the diff against it.

The [runtime guide](../runtime-guide.md) covers setup, flags, reading the output, blocked units, and `jimmy clean`. The [attestation format](../attestation.md) explains what the gate checks.

## Leaving it running

Unattended work needs three things: a finish line a tool can check, the writes it may make, and a record you can audit later. A time limit is not a finish line.

```text
/jimmy move every caller to the new parser in its own worktree.
done when no old callers remain, the parser fixtures pass, and the old API is gone.
commit checkpoints and keep a decision log. stop and report if a check can't pass.
```

[Autonomous run](../../skills/jimmy/playbooks/autonomous-run.md) handles one long task like that. [Orchestrate](../../skills/jimmy/playbooks/orchestrate.md) is for a standing program that outlives a task. Either way, the decision log is one line per choice: what, why, the evidence, and the result.

A prompt can't keep a closed session alive. Later wakeups need a scheduling tool your host actually exposes. Without one, Jimmy finishes what it can now and tells you nothing is armed.

Next: [Steering and principles](04-steering-and-principles.md).
