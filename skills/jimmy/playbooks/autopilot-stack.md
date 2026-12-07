### Autopilot-stack

Run the Autopilot-full playbook, but do not merge.

1. **In place of step 5, stop at verified.** Stop when each PR is verified and green at its current head, then hand the PRs to the operator. After the handoff, nobody pushes without the operator's go. Every loop tick prompt names this file, so each tick sees the no-merge rule.
2. **Stack a PR only when it builds on another PR.** This is the one exception to step 3. Each PR rebases onto its parent PR's branch, and the stack root rebases onto trunk. A new head on the lower PR restacks the PRs above it, and a PR whose `git patch-id` the restack leaves unchanged keeps its shipping verdict. Recheck the [delivery requirements](../../../docs/review.md#delivery) before pushing a restacked head.
3. **From a plan, stack by the graph.** Autopilot-full's plan rules apply and win over step 2 here, except that no unit merges and a dependent starts without waiting for a merge. A restack keeps only the review and challenge by patch-id; checks rerun at the new head. A unit with one dependency stacks on that dependency's branch, and a unit with none branches from trunk. Refuse a plan where any unit has more than one dependency, and ask the operator to replan so each unit has at most one.

**Reply:** list each PR with its verdict, in place of what merged.
