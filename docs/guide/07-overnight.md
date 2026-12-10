# Run work while you sleep

An unattended run needs a finish condition that a tool can check, permission boundaries, and a record of decisions. The host must also support a process or scheduled task that will keep running. Check the tools exposed in the current session before promising unattended continuation. A promise in a prompt does not keep a closed session alive.

## Set a checkable finish condition

Name the starting branch, permitted writes, verification command, and stop condition. For example:

```text
Use Jimmy to migrate every caller to the new parser in an isolated worktree.
Finish when no old callers remain, all parser fixtures pass, and the old API is deleted.
Commit reversible checkpoints and keep a decision log.
Stop and report if the checks cannot pass or a required tool is unavailable.
```

Use the [autonomous run playbook](../../skills/jimmy/playbooks/autonomous-run.md) for one task. A large migration may first need [intake](../../skills/jimmy/playbooks/intake.md) and a [multi-phase plan](../../skills/jimmy/playbooks/multi-phase-plan.md). A planned set of PRs needs [Autopilot](../../skills/jimmy/playbooks/autopilot.md). Use [Orchestrate](../../skills/jimmy/playbooks/orchestrate.md) only for a standing program that outlives one task. Use only tools and capabilities exposed in the current session.

For each change, run the real check and record the result. Keep an append-only decision log, one line per decision with what, why, evidence (a commit, path, or command), and result. An agent can summarize that log when you return. Treat transcript access as available only when the exact task or path is supplied by the user or an exposed tool.

## Schedule only through an available tool

For later wakeups, use an actual recurring task or automation tool that the host exposes and the user has authorized. If the tool is absent, finish the current session's work and report that future runs cannot be armed. Do not use a sleeping shell process as a substitute.

Scheduling and cloud execution depend on actual host capabilities. This package does not install an automation service. Use a native exposed tool when one exists.

A duration is not a finish condition. Ask for a result that can pass or fail, such as a test suite and an old-call-site count.

## Go from a conversation to a stack of PRs

For work bigger than one PR, run it in three steps and hold a gate at each one:

1. **Spec.** After talking the idea through, ask for one. The [Intake playbook](../../skills/jimmy/playbooks/intake.md) writes goals, non-goals, numbered scenarios, and open decisions with defaults. Confirm it, or change the decisions.
2. **Plan.** The [Multi-phase plan playbook](../../skills/jimmy/playbooks/multi-phase-plan.md) splits the confirmed spec into PR-sized units in a `plan.yaml` ([format](../plan.md)). Review the split, then say go.
3. **Run.** [Autopilot](../../skills/jimmy/playbooks/autopilot.md) runs the plan with `jimmy run` or, where the runtime cannot host it, as a coordinator. By default it stops each PR at verified for you to land. In auto-merge mode it merges the low-risk units itself and waits for your approval on the rest.

```text
/jimmy turn this conversation into a spec
```

A single ticket skips the first two steps. The [Ticket to PR playbook](../../skills/jimmy/playbooks/ticket-to-pr.md) turns the issue into a contract, implements it, and opens a PR that links it:

```text
/jimmy implement #123 and open a PR
```

To run a plan outside a chat, the optional runtime's `jimmy run` checks the plan, runs each unit in a sandbox, and stops every PR at verified. The [runtime guide](../runtime-guide.md) covers setup.

Next: [Steer with principle names](./08-principles.md).
