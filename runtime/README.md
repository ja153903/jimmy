# Jimmy runtime

An optional TypeScript runtime, built on [Effect](https://effect.website), that enforces the parts of Jimmy's workflow a prose instruction cannot. The skills stay Markdown and keep working without it.

To use it, start with the [runtime guide](../docs/runtime-guide.md): setup, writing a plan, running it, reading the output, and what to do when a unit is blocked.

## Why it exists

Jimmy's goal is a workflow that takes a spec, or just a conversation, splits the work into PRs, and delivers them with proof. The skills already describe that pipeline: [Intake](../skills/jimmy/playbooks/intake.md) writes the spec, [Multi-phase plan](../skills/jimmy/playbooks/multi-phase-plan.md) splits it into a `plan.yaml`, and [Autopilot](../skills/jimmy/playbooks/autopilot.md) runs the units. Written only as prose, that pipeline had two weaknesses.

**An agent following prose is a lossy executor.** The autopilot playbooks used to contain a supervisor written in Markdown: hourly ticks that re-read the playbook to fix drift, stall detection by side effects, and subagent bookkeeping so a replacement can take over. Those are the jobs of a scheduler and a state store. Prose does them only as well as each agent remembers to.

**The agent being gated is also enforcing the gate.** A merge rule that says "only after review passes and the spec is unchanged" is checked by the same agent that wants the merge. The old autopilot playbook named the problem ("the owner is the one who wants green") and patched it with countersigns. Code can refuse outright.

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

It observes the PR head, merge base, patch id, changed paths, and CI itself through git and `gh`, reads the PR's attestation block for the agent's evidence, and reports every failing rule at once. It never merges. Same exit codes. Every run prints what it could not observe yet: run by hand, it reads the review result from the block (under `jimmy run`, the runtime wrote it from the review it launched), the plan file is trusted, and with an empty `target.required_checks` a required CI check that never reported is invisible to it.

`jimmy run` (milestone 3) runs a stacked plan until it cannot go further:

```sh
node src/cli.ts run path/to/plan.yaml --dry-run      # show each unit's next action; change nothing
node src/cli.ts run path/to/plan.yaml                # tick until done, held, or nothing can act
node src/cli.ts run path/to/plan.yaml --once         # one tick
node src/cli.ts run path/to/plan.yaml --allow-domain registry.npmjs.org --budget-usd 5 --run-budget-usd 50
```

It requires the plan to pass `plan check --stack`, reads the run ledger beside the plan, looks up each started unit's PR, and computes every unit's next action. Without `--dry-run` it runs those actions, four at a time, records each outcome in the ledger, and ticks again. It stops when every unit is verified or blocked, the run is held, no unit can act (the rest wait, as on a spent run budget), the runtime's own infrastructure fails, or a tick records nothing. A unit whose gate held on CI gates again only `--poll-seconds` (default 60) after that hold, so a CI wait spends time rather than ticks, however busy other units keep the loop; when only CI waits are left, the loop sleeps until the next gate is due. `--once` runs one tick and exits; it and `--dry-run` gate at once. A unit goes: start, implement (the implementer also writes the unit's contract), the runtime's own verify run, push, open the PR, review, attest, gate. It exits 2 if git, `gh`, or the ledger failed; an agent's failure is a ledger event, and two in a row block the unit. The implementer runs Claude Code's default agent with the jimmy plugin loaded, and their brief says the runtime owns verification and review, so they do not run their own; reviewers run the plugin's `reviewer` agent, at the deep tier on Opus for units with risk, and check the contract against the spec along with the diff. Every brief states the agent run's spend cap (`--budget-usd`, default 5), the clock time its hour ends, and what the plan's run budget (`--run-budget-usd`, default 50) has left; a fix brief also says which of its two rounds it is. An implementer that hits a problem outside the code, such as a dependency the sandbox cannot fetch, returns `blocked` with a reason, and the unit is held for a human at once instead of spending its fix rounds. Any agent can also return `problems`, things in the task or environment that look broken but did not stop it; the runtime records them and prints them after each tick.

What agents spend is measured in tokens. After each `claude -p` run the runtime records its per-model input, output, thinking, and cache tokens from the run's `modelUsage`, with claude's list-price cost, and every tick prints tokens by unit and stage (implement, fix, review). The run budget is a hard backstop counted at that list price, not your bill: once what is left would give each of a tick's launches less than $0.10, no agent launches until it is raised, though pushes, PRs, and gates go on. A run that recorded no usage, because it was stopped or died with the runtime, counts at the per-run cap. Launches in one tick split what is left, rounded down to the cent, so they cannot overspend it together.

How it keeps agents from changing the outcome:

- **Agents run in their own clones.** Each `claude -p` run gets a fresh repository under `${XDG_STATE_HOME:-~/.local/state}/jimmy/<plan>/`, made by fetching over `file://`, so it shares no files with your repository. The runtime takes back only the branch's commits, then inspects them in your repository.
- **Agents run in Claude Code's sandbox.** Writes are confined to the clone, the network is closed except for `--allow-domain` hosts, there is no GitHub token in their environment, and they cannot read the ledger, the runtime's records, or common credential files (`~/.ssh`, `~/.config/gh`, `~/.aws`, `~/.npmrc`, and others). Plugins load from this repository only; your user and project settings, MCP servers, and CLAUDE.md files do not load. Reviewers cannot edit files.
- **The runtime runs the checks.** After each implementation it runs the unit's `verify` commands at the committed head in a fresh clone, inside Anthropic's sandbox runtime (`srt`), with the same limits. Those results are the attested checks. A check that needs the network, or an interaction unit's `live` check, needs `--allow-domain`. A check that runs longer than `--check-timeout-seconds` (default 1200) fails, and an agent run is stopped after an hour.
- **CI decides by default.** The gate holds until CI reports and passes at the PR head. `--ci-optional`, on `jimmy run` and `jimmy gate`, lets missing or unfinished CI pass, so the runtime's sandboxed verify run is the only check; CI that failed still holds.
- **The runtime pushes and writes the PR.** It pushes with a lease against the head it last pushed, opens the PR, writes the attestation block, and records the block's digest. The gate holds if the PR body's block is not the one it wrote.

- **One runtime per plan, and a crash recovers by running again.** A run holds a lock file in the plan's state directory across its ticks; a second `jimmy run` exits 2 while the first is alive, and a lock whose process is gone is taken over. A tick first records any agent run an earlier process left without an outcome as `abandoned`: the unit retries it, and it never counts toward the two failures that block a unit. A push that landed before the runtime could record it is recorded on the retry instead of blocking the unit.

`jimmy clean` reclaims what runs leave in the state directory. It only previews unless you pass `--apply`:

```sh
node src/cli.ts clean                                  # list crash leftovers for every plan
node src/cli.ts clean --apply                          # remove them
node src/cli.ts clean --plan <id> --all --apply        # also remove runs/ and refs/jimmy/<id>/
```

By default it removes only scratch: `clones/`, `review/`, `verify/`, and lock files whose process is gone. It removes them while holding the plan's lock, so it skips a plan whose run is alive. The lock has the same limit as for two runs: a clean and a run that take over one stale lock at the same instant can both win. `--all` also removes the plan's `runs/` records and its `refs/jimmy/<id>/` refs, in the repository the run recorded. It does this only when the plan cannot resume: the plan file now carries another id, or the ledger shows every unit verified or blocked. A missing plan file does not count, because another branch or checkout may still hold it. Otherwise it exits 2 and removes nothing. `--force` purges anyway, which you need for a missing plan file or for state made before runs recorded their plan file. It never touches the ledger, branches, remote-tracking refs, or files it does not know.

Limits: a secret outside the denied paths is readable by agents, and the runtime pushes whatever an agent commits, so the review and the gate are what see a leaked file. Whether the macOS keychain is reachable from the sandbox is unverified. The review mode is always recorded as `static`, because the runtime cannot observe what a reviewer executed. Verify commands cannot write outside their checkout, so a tool that needs a cache in your home directory fails there.

## Roadmap

Each milestone is useful on its own.

1. **`jimmy plan check`.** Done.
2. **`jimmy gate <pr>`.** Done. Computes the runtime-owned attestation fields from git and the forge, and checks the merge gate. Autopilot's coordinator uses it as its enforcer where `jimmy run` cannot host a plan.
3. **`jimmy run`, stack mode.** A reconciler that dispatches agents through `claude -p` and stops each PR at verified. Nothing merges, so mistakes are cheap. Done, built in slices: 3a, the ledger, the reconciler, and `--dry-run`; 3b, the executors (sandboxed clones, `claude -p`, the runtime's own verify run, pushes, PRs, and attestation); and 3c, the loop, the lock, crash recovery, token measurement, and the run budget. A real smoke run verified a two-unit stack.
4. **Auto-merge.** Merge units the approved plan marks `auto`. This milestone adds a GitHub App identity for agents, so the operator's approval is enforced by the forge, not by a record an agent could write.

## Design

- **Pure core, effects at the edges.** Validation, derivation, and the gate are pure functions over parsed data, so every rule is a table-driven test. Reading files, hashing, git, and the forge sit at the edge as effects, and their results are plain data the rules take as input.
- **Parse at the boundary.** `plan.yaml` is decoded strictly with Effect Schema into branded types. Unknown keys and malformed values stop at the door.
- **A reconciler, not durable workflows.** `jimmy run` will read the ledger and the forge each tick, compute actions with a pure function, and run them. It holds no memory between ticks, so a crash recovers by running again, and a replan is just new input. Durable per-unit workflows were considered and deferred: replanning would have to rewrite workflows already in flight.
- **The ledger.** `ledger.jsonl` beside the plan is the run's memory: append-only JSON lines, one event per line, such as `started`, `dispatched`, `usage`, `implemented`, `checked`, `pushed`, `review`, `attested`, `gated`, or `blocked`. A unit is verified when the gate passed at the head the runtime last pushed. A line that does not decode stops the run instead of being skipped. An agent launch is recorded before it starts, so a crash leaves a trace. Each unit's `started` event carries a fingerprint of its definition and a digest of `plan.yaml`; an edited plan, a changed unit, or events from another plan revision hold the whole run, because replanning is not supported yet.
- **Stack by verification.** A dependent starts once its dependency is verified, not as soon as it exists. That gives up some parallelism down a stack, but nothing pushes after verification, so no branch ever needs a restack. Merge a stack only after every unit is verified: merging a parent early retargets its dependents' PRs, and the run blocks them.
- **Bounded loops.** Two fixes (for review findings, failing verify commands, or failed CI), two sandbox errors running verify at one head, three reviews without a verdict, two failures in a row of one agent role, or thirty gate runs waiting on CI block the unit for a human. A PR head the runtime did not push, a closed or draft PR, or a gate failure that CI cannot explain blocks it at once.
- **Conservative by default.** When the runtime cannot prove something safe, it treats it as unsafe. For example, two `writes` globs count as overlapping unless they provably are not, including on case-insensitive filesystems.

## Develop

Requires Node 26, which runs the TypeScript sources directly, and pnpm. `jimmy gate` and `jimmy run` also need git 2.40 or later and an authenticated `gh`; `jimmy run` needs the `claude` CLI. The tests run the real sandbox runtime: `sandbox-exec` on macOS, bubblewrap on Linux (see the [guide](../docs/runtime-guide.md#before-you-start) for its setup). CI runs them on Linux.

```sh
pnpm install
pnpm check   # tsc --noEmit
pnpm test    # vitest
```

Dependencies are pinned to versions that clear pnpm's minimum release age. Do not add `minimumReleaseAgeExclude` entries to get a newer release.
