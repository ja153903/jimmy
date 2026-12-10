### Investigation

Investigations are read-only unless the user also authorizes changes. Answer directly from targeted evidence and cite relevant locations. Reuse existing grounding. Use [how](../../how/SKILL.md) for behavior or ownership and [why](../../why/SKILL.md) for rationale only when their guidance is needed.

For a choice, compare tradeoffs and recommend an option. Separate observations from inferences and missing evidence. Do not produce a mandatory onboarding report, throughput checkpoint, design arena, or separate synthesis agent. Independent searches can use [swarm](../../../docs/efficiency.md#swarm) under the shared [budget](../../../docs/efficiency.md).

For a failure or alert (a 5xx spike, a failing E2E step, an error in a trace), start from the signal itself: status code, failing step or locator, timestamps. Line it up against recent deploys, feature flag and experiment changes, config or secret rotations, and sibling monitors before you name a cause, and rule out recent changes that cannot produce that exact signal. Narrow the time window and filter or aggregate large logs and trace exports before pulling raw lines into context. When telemetry is scrubbed or a source such as the warehouse is out of reach, say what was observed, mark the missing link as unconfirmed, and name the check that would confirm it. If the user then authorizes a fix, hand the evidence to [Bug fix](bug-fix.md) or [Perf issue](perf-issue.md) instead of investigating again.

Before reporting a launch blocker, identify what the launch changes, which eligible path reaches the harm, and what evidence supports the severity. Carry unresolved preconditions into the summary.

Report the answer, supporting evidence, and material uncertainty. Do not create commits or PRs for a read-only investigation.
