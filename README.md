# Jimmy

A directory of coding skills shared by Claude Code and Codex. This repository is the package. Edit skills directly; no build step is required.

Jimmy started as a fork of pstack and has grown into its own workflow. Judgment stays in Markdown skills, while an optional runtime enforces plans, sandboxed checks, and merge gates in code. The lead verifies what its workers and reviewers hand back instead of stacking their reports. `/correct`, `/reflect`, and the eval fixtures turn a repeated miss into a pinned check. The [guide](docs/guide/README.md) explains each of these.

```text
skills/       Skills and their references and assets
agents/       Claude Code subagents the plugin ships
docs/         Shared workflow guidance
runtime/      Optional TypeScript runtime (Effect) that checks plans and runs them; see docs/runtime-guide.md
verification/ Workflow fixtures for evaluating Jimmy
```

Both `.claude-plugin/plugin.json` and `.codex-plugin/plugin.json` point to `./skills/`. Claude Code also loads the subagents in `agents/`. Both marketplace entries install this repository root.

## Install

Use the absolute path to this repository.

Codex:

```sh
codex plugin marketplace add /absolute/path/to/jimmy
codex plugin add jimmy@jimmy
```

Claude Code:

```text
/plugin marketplace add /absolute/path/to/jimmy
/plugin install jimmy@jimmy
```

Start a new chat after installation. Invoke `jimmy` in Codex or `/jimmy:jimmy` in Claude Code. If you installed from an old `plugins/dist/...` marketplace, replace that registration with the repository root. Keep one Jimmy installation per host. After replacing one, ask Jimmy to check the effective settings, as [setup](docs/guide/01-setup.md#after-replacing-an-older-install) shows.

## How to use it

Give Jimmy a goal and a way to check it. It picks the playbook, verifies on the real artifact, runs the required reviews, and reports evidence: the contract, the commands and their results, each review's verdict, and what stayed unchecked.

**One task.** State the outcome and the proof in one line:

```text
/jimmy:jimmy add a --json flag. text output stays byte-identical. verify both forms.
```

**A ticket.** Hand over the issue. [Ticket to PR](skills/jimmy/playbooks/ticket-to-pr.md) turns it into a contract, implements it, and opens a PR that links it:

```text
/jimmy:jimmy implement #123 and open a PR
```

**From a conversation to PRs.** For work bigger than one PR, run the pipeline in three steps. You hold a gate at each one.

1. **Spec.** After talking the idea through, ask for a spec. [Intake](skills/jimmy/playbooks/intake.md) writes goals, non-goals, numbered scenarios, and open decisions with defaults. Confirm it, or change the decisions.
   ```text
   /jimmy:jimmy turn this conversation into a spec
   ```
2. **Plan.** [Multi-phase plan](skills/jimmy/playbooks/multi-phase-plan.md) splits the confirmed spec into PR-sized units in a `plan.yaml` ([format](docs/plan.md)). Each unit declares its files, the scenarios it covers, its risk, and whether a user drives it. Review the split, then say go. Your go records the spec's approval.
3. **Run.** [Autopilot](skills/jimmy/playbooks/autopilot.md) runs the plan, with [`jimmy run`](docs/runtime-guide.md) when the runtime can host it and as a coordinator when it cannot. By default it stops each PR at verified for you to land. In auto-merge mode it merges low-risk units itself. A standing program uses [Orchestrate](skills/jimmy/playbooks/orchestrate.md) instead. A unit that fires a review trigger or changes something a user drives still waits for your merge approval by name. Each PR carries an [attestation](docs/attestation.md) that its merge gate checks.

Independent review runs whenever a change alters behavior. Edits that touch retries, identity, ownership, cancellation, permissions, migrations, or shared state also get a contract challenge before the first edit and a deep-tier reviewer. Units of a confirmed plan skip the separate challenge unless you ask for one or the unit is ambiguous, because the spec fixes their contract and the deep-tier reviewer checks it against the diff. A review that only read code is labelled `static` in every report. Jimmy never posts replies or resolves threads without your authority for that action. It merges only units the approved plan marks auto-merge, and anything else only with your approval by name.

Optional reviewer settings, such as counts and models, live in a TOML file described in [settings](docs/efficiency.md#settings). The [guide](docs/guide/README.md) is the human tour: what sets Jimmy apart from pstack, the one-PR and spec-to-stack loops, steering prompts, and how to harden Jimmy with `/correct`, `/reflect`, and evals.

## Use and maintain

Start with [Jimmy](skills/jimmy/SKILL.md). Read the [efficiency rules](docs/efficiency.md) for task-wide budgets and capability fallbacks, and the [delegate contract](docs/delegation.md) when delegating. The [principle index](skills/jimmy/references/principles/README.md) lists the code principles agents load.

Edit `skills/` and supporting resources directly. Instructions use the current session's available tools. Agent briefs do not register host roles. Model selection, history access, cloud execution, and scheduling depend on the host's actual capabilities. Optional reviewer settings live in a TOML file described in [settings](docs/efficiency.md#settings) and validated by [its schema](docs/settings.schema.json).

Preserve invocation policy when editing: an explicit-only skill carries `disable-model-invocation: true` in `SKILL.md` and `policy.allow_implicit_invocation: false` in `agents/openai.yaml`. Both metadata files coexist beside the same instructions.

## Verify

The skills are Markdown only: they coordinate by linking to each other. After an edit, check that relative links resolve and that each `SKILL.md` keeps its frontmatter. The optional runtime in `runtime/` needs Node 26 and pnpm: run `pnpm install`, `pnpm check`, and `pnpm test` there. `node runtime/src/cli.ts plan check <plan.yaml>` validates a plan against [the plan format](docs/plan.md). Fresh-host behavior checks follow [the evaluation procedure](docs/evaluation.md).

## Credit

Jimmy derives from [pstack by Lauren Tan](https://github.com/cursor/plugins/tree/c742dd61706fbacc1b95f1a20b7b988cf096ce6c/pstack), originally based on pstack 0.15.36 at commit `c742dd61706fbacc1b95f1a20b7b988cf096ce6c`. Its MIT license is preserved in [LICENSE](LICENSE).
