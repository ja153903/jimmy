# Using the runtime

This guide takes you from a spec to a stack of verified PRs with `jimmy run`. For what the runtime enforces and why, see the [runtime README](../runtime/README.md). The [plan format](plan.md) and the [attestation](attestation.md) are the references this guide points into.

`jimmy run` never merges. It stops each unit's PR at verified: the runtime ran its checks, a reviewer passed it, CI is green, and the [merge gate](attestation.md#gate) holds. Merging stays yours.

## Before you start

You need:

- **Node 26** and **pnpm**. Node 26 runs the TypeScript sources directly; there is no build.
- **git 2.40 or later.** Older `git patch-id` ignores file mode changes.
- **`gh`, logged in** with access to the target repository. The runtime pushes branches and opens and edits PRs as you.
- **The `claude` CLI, logged in.** Agents run as `claude -p` under your account and spend from it.
- **On Linux:** bubblewrap, socat, and ripgrep for the sandbox. On Ubuntu 24.04 and later, also lift the user-namespace restrictions, as CI does:

  ```sh
  sudo apt-get install -y bubblewrap socat ripgrep
  sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0
  # Ubuntu 25.04 and later confine bwrap's children with their own profile:
  sudo apparmor_parser -R /etc/apparmor.d/bwrap-userns-restrict
  ```

  Neither change survives a reboot. Both weaken a system-wide hardening, so prefer a machine or VM you use for this. macOS needs nothing extra: the sandbox uses the built-in `sandbox-exec`.

Install the runtime's dependencies once, and give yourself a `jimmy` command:

```sh
cd /path/to/jimmy/runtime
pnpm install
alias jimmy="node /path/to/jimmy/runtime/src/cli.ts"
```

Every command below is `jimmy <subcommand>`; `jimmy <subcommand> --help` lists its flags.

## The flow

1. **Write a spec** and get a human to approve it. The [Intake](../skills/jimmy/playbooks/intake.md) playbook turns a conversation or ticket into one.
2. **Write a plan** that splits the spec into units, one PR each. The [Multi-phase plan](../skills/jimmy/playbooks/multi-phase-plan.md) playbook writes one, or write it by hand (next section).
3. **Commit the plan and spec** to the target repository's base branch, and push.
4. **Check it:** `jimmy plan check plan/plan.yaml --stack`.
5. **Preview:** `jimmy run plan/plan.yaml --dry-run`.
6. **Run:** `jimmy run plan/plan.yaml`, and read what it prints.
7. **Merge** the verified stack, bottom first.

## Writing the plan

Keep the plan and its spec in one folder of the target repository, such as `plan/`. A small, complete plan:

```yaml
version: 1
id: durations
revision: 1
spec:
  path: spec.md
  sha256: ad98d989822e9ab7f2ba551fdaf837a8d8599ff0c13b36625df95224dc375bd7
  approved_by: your-github-login
  approved_at: "2026-12-09T16:00:00Z"
target:
  repo: owner/name
  base: main
  required_checks: [CI / test]
scenarios:
  S1: Valid duration strings parse to the right number of milliseconds.
  S2: An operation that fails twice and then succeeds resolves with its value.
units:
  - id: P1
    title: Parse duration strings
    kind: feature
    depends_on: []
    writes: ["src/duration.js", "test/duration.test.js"]
    covers: [S1]
    risk: []
    interaction: false
    verify:
      - { kind: unit, run: "node --test test/duration.test.js", cwd: "." }
  - id: P2
    title: Retry an operation with doubling backoff
    kind: feature
    depends_on: [P1]
    writes: ["src/retry.js", "test/retry.test.js"]
    covers: [S2]
    risk: [retries]
    interaction: false
    verify:
      - { kind: unit, run: "node --test test/retry.test.js", cwd: "." }
```

What matters most when you write one:

- **`spec.sha256` is the approval.** Compute it with `shasum -a 256 plan/spec.md` after the spec is final. Any later edit to the spec, even a line ending, fails the plan until someone approves it again with a new hash.
- **Stack mode allows one dependency per unit.** `jimmy run` runs a stack: P2 builds on P1's branch and starts only once P1 is verified.
- **`writes` is a hard fence.** The gate holds a PR that touches any other path. List every file a unit changes, tests included.
- **`verify` runs offline in a sandbox.** The runtime runs each command itself at the agent's final commit, in a fresh clone, with no network and no writes outside the clone. A command that downloads, or needs a cache in your home directory, fails there. Use `--allow-domain` for hosts it truly needs.
- **`risk` buys a deeper review.** A unit with any [review trigger](review.md#independent-review-triggers) in `risk` gets its review on Opus, and its gate requires that deep review.
- **`required_checks` uses GitHub's names.** Write each as `workflow / job` exactly as GitHub shows it, such as `CI / test`. An empty list means the gate checks only the CI that reported.
- **The ledger stays out of git.** Add `plan/ledger.jsonl` to `.gitignore`. The runtime appends to it on every tick.

`jimmy plan check plan/plan.yaml --draft` checks a plan before it is approved, with its approval fields left empty (`sha256`, `approved_by`, `approved_at`). Then `--stack` checks it the way `jimmy run` will. Either reports every failing rule at once.

## Running

Run from anywhere inside a checkout of the target repository; the runtime finds the repository from the plan's location. Units start from `origin`'s copy of `target.base`, so push the plan first.

```sh
jimmy run plan/plan.yaml --dry-run                 # each unit's next action; changes nothing
jimmy run plan/plan.yaml                           # tick until done, held, or nothing can act
jimmy run plan/plan.yaml --once                    # one tick, then exit
jimmy run plan/plan.yaml --run-budget-usd 10       # cap what the whole run may spend
```

| Flag | Default | What it does |
| --- | --- | --- |
| `--dry-run` | off | Print each unit's next action and the spend so far. Starts, pushes, and records nothing. |
| `--once` | off | Run one tick and exit, instead of looping. |
| `--poll-seconds` | 60 | Seconds between gate runs while a unit waits on CI. |
| `--budget-usd` | 5 | Spend cap for each agent run, in whole dollars. |
| `--run-budget-usd` | 50 | Spend cap for the whole run, in whole dollars, counted at list price across every run in the ledger. |
| `--allow-domain` | none | A host agents and verify commands may reach. Repeat it for several. |
| `--check-timeout-seconds` | 1200 | A verify command that runs longer fails. |
| `--ci-optional` | off | Let missing or unfinished CI pass the gate, for a repository with no CI. CI that failed still holds. |

A run takes minutes per unit, longer while CI runs. Stop it with Ctrl-C at any time: it releases its lock, and the next `jimmy run` picks up from the ledger. A run left without an outcome is recorded as abandoned and retried; it never counts as a failure.

Only one `jimmy run` per plan runs at a time. A second exits 2 and names the process holding the lock.

## Reading the output

Each tick prints a line for every action it took:

```text
tick 1: P1 start jimmy/durations/P1 from main
tick 2: P1 implementer implements the unit
tick 3: P1 run the verify commands in the sandbox at 4a199db…
tick 6: P1 fast reviewer reviews PR #2 at 4a199db…
tick 8: P1 gate PR #2 at 4a199db…
```

A unit goes: start, implement (the implementer also writes the unit's contract), the runtime's own verify run, push, open the PR, review, attest, gate. Review findings, failing verify commands, and failed CI send it back to its implementer, at most twice.

When the run stops it prints every unit's status:

| Status | Meaning |
| --- | --- |
| `next` | The action it takes on the next tick. |
| `running` | An agent run is in flight. |
| `waiting` | Waiting on another unit, on CI until the time shown, or on budget. |
| `blocked` | Held for a human, with the reason. See [When a unit is blocked](#when-a-unit-is-blocked). |
| `verified` | Done: the gate passed at the head the runtime pushed. |

It then prints what the run spent at list price against `--run-budget-usd`, the tokens by unit and stage (implement, fix, review), and any `problems` agents reported: things in the environment that looked broken but did not stop them.

The run's final line says why it stopped:

| Stopped | Exit | What to do |
| --- | --- | --- |
| every unit is verified or blocked | 0 | Merge what is verified; look at what is blocked. |
| no unit can act; the rest are waiting | 0 | Usually a spent run budget: raise `--run-budget-usd` and run again. |
| the run is held | 0 | The plan changed since the run started. See [Changing the plan](#changing-the-plan). |
| the runtime could not finish some actions | 2 | git, `gh`, or the forge failed. Fix what it names and run again. |
| the last tick recorded nothing | 2 | A loop made no progress. Run `--once` and read its output. |

A plan that fails `plan check --stack` exits 1 before anything runs. Ctrl-C exits 130.

## When a unit is blocked

A blocked unit stays blocked: the reason is in the ledger, and running again does not retry it. Read the reason, fix the cause, then [restart the plan](#changing-the-plan). Common reasons:

| The reason says | Usual cause and fix |
| --- | --- |
| what the implementer could not get past, such as a dependency the sandbox cannot fetch | A problem outside the code. Fix the environment, add a file or credential, or add `--allow-domain`. |
| `verify could not run at <sha>: the sandbox could not start` | The sandbox is not set up on this machine. On Linux, see [Before you start](#before-you-start). |
| `verify still fails`, `review still finds issues`, or `CI still fails`, `after 2 fixes` | The unit is too big, or the spec leaves the behavior open. Tighten the spec or split the unit. |
| `CI did not pass after 30 gate runs` | CI is stuck pending or never reports at the PR head. Read the PR's checks; use `--ci-optional` only for a repository with no CI. |
| `the gate holds: …` | A gate rule CI cannot fix, such as a path outside `writes` or a PR on the wrong base. The rest of the line names the rule. |
| `the implementer failed 2 times in a row`, or the reviewer | Read the agent's error in the tick output. Often a login, a per-run budget too small for the unit, or a timeout. |
| `PR #N is closed`, `is a draft`, or `was not opened by the runtime` | Someone changed the PR by hand. The runtime does not adopt work it did not do. |
| `depends on P1, which is blocked` | Unblock the unit it names. |

## Changing the plan

The runtime does not support replanning yet. Each unit's `started` event records a fingerprint of the unit and a digest of `plan.yaml`, so any edit to the plan holds the whole run. To change the plan, or to retry a blocked unit, start the plan over:

1. Move the old ledger aside: `mv plan/ledger.jsonl plan/ledger.old.jsonl`.
2. Give the plan a new `id`. Its units get new branches (`jimmy/<new-id>/P1`), so the old branches and PRs do not get in the way. If the spec changed, update `spec.sha256`, `approved_by`, and `approved_at`.
3. Commit, push, and run again.
4. Close the old PRs.
5. Reclaim the old id's state and refs: `jimmy clean --plan <old-id> --all`, then again with `--apply`.

Every unit runs again, verified ones included, so a restart spends again.

## Merging

Merge only after every unit in the stack is verified, and merge bottom first: P1 into the base branch, then P2, and so on. Merging a parent early retargets its dependents' PRs, and the runtime blocks a PR whose base moved under it. Once you merge, the runtime has nothing more to do for that plan.

## Where things live

| What | Where |
| --- | --- |
| The ledger, the run's memory | `ledger.jsonl` beside the plan. Append-only; never edit it. |
| Agent clones, verify clones, briefs and outputs | `${XDG_STATE_HOME:-~/.local/state}/jimmy/<plan id>/` |
| The run lock | `lock` in that directory |
| Which plan file and repository made that directory | `plan.json` in that directory |
| The runtime's refs | `refs/jimmy/<plan id>/` in your repository |
| Cleanup | `jimmy clean` previews crash leftovers; `--apply` removes them. `--plan <id> --all` also removes `runs/` and the refs once the plan cannot resume: the plan file carries a new id, or every unit is verified or blocked. |
| Unit branches | `jimmy/<plan id>/<unit id>` on `origin` |
| Each PR's attestation | A `jimmy-attestation` block in the PR body, written by the runtime |

You can check any PR against the gate by hand with `jimmy gate <pr> --plan plan/plan.yaml --stack`, from a checkout of the target repository.
