### Multi-phase or multi-PR plan

**You own the plan, not the code. The plan is a checklist an owner runs box by box and the operator audits from the evidence.** The plan is the deliverable. Do not implement.

1. When the change is one or two files with an obvious approach, skip the plan. Say so and stop.
2. Settle open questions by prototype before you write. Run `playbooks/prototype.md` for each. Keep the branch, the SHA, and the screenshots for Appendix A. Ask the operator only about a product or preference call that no run can settle. Give options (the [Never Block on the Human](../../jimmy/references/principles/never-block-on-the-human.md) principle).
3. Explore in subagents with an exposed delegation tool and the [worker brief](../../../docs/worker.md) (the [Guard the Context Window](../../jimmy/references/principles/guard-the-context-window.md) principle). Use the exposed delegation tool and supported options, following the shared efficiency budget. Each returns file pointers, conventions, test commands, and entry points. No inlined dumps.
4. Copy the skeleton below into the plan file and fill every placeholder. Unless the operator names a path, write the file beside its spec, by default under the agent store's `docs/<change slug>/`, and use that folder name as the plan `id`. Keep every heading and every sub-block in the order shown. Use the spec from [Intake](intake.md) for this change when its `Status:` line reads `confirmed` and every open decision records an outcome; otherwise take it back to the operator first. With no Intake spec, write `spec.md` beside the plan with Intake's skeleton and checks, and build the plan on each open decision's default. Beside the plan, write `plan.yaml` in the [plan format](../../../docs/plan.md). Split the work by the format's [writing rules](../../../docs/plan.md#writing-a-plan). One unit is one PR, one change with its own evidence (the [Sequence work into verifiable units](../../jimmy/references/principles/sequence-verifiable-units.md) principle), and gets one section with its unit id. `plan.yaml` owns each unit's dependencies, files, scenarios, risk, and interaction. The Markdown plan does not restate them. Set `target.required_checks` to the CI check runs that must pass before a merge, read from the target branch's protection rules or its workflows, and say in the hand-back when the list is empty. Leave the `spec` approval fields empty. Name the execution playbook in **How to read this**. Pick `playbooks/autopilot-full.md` when the run may merge. Pick `playbooks/autopilot-stack.md` when the operator lands the PRs. A standing program takes `playbooks/orchestrate.md`.
5. Write under `/technical-writing` in full, including its unslop pass. The body is one Diátaxis mode, how-to. Appendices hold explanation and reference. Each heading states the task or the finding. No long dashes. No mid-sentence colons.
6. Check the plan against the skeleton, outside code fences, and fix each miss (the [Encode Lessons in Structure](../../jimmy/references/principles/encode-lessons-in-structure.md) principle):
   - No long dashes, curly quotes, or mid-sentence colons in prose.
   - An H1, an intro under ten lines, then **How to read this** with the box rule, the evidence rule, the execution playbook path, and the verification rule sentence.
   - **Program checklist** holds, in order, Arm the program, Spawn owners, PR mechanics, Verdict and merge, and Boot recipe, and names the `git show origin/main:` reads, the hourly audit, and the status message.
   - `plan.yaml` passes [validity](../../../docs/plan.md#validity) rules 2 to 5 (run `jimmy plan check --draft <plan.yaml>`, adding `--stack` for autopilot-stack, when the [runtime](../../../runtime) is available; otherwise check by hand), `spec.path` names the spec the plan implements, its approval fields are empty, and every unit has exactly one PR section carrying its id. `scenarios` holds exactly the spec's scenarios not marked `Removed.`, with ids and text unchanged. When the execution playbook is `playbooks/autopilot-stack.md`, every unit has at most one dependency.
   - At least one PR section before **Close the program**. Each has exactly the sub-blocks Unit, Build, You see, Verify unit, Verify live, Verify perf, Review gate, and Merge, in that order. A verify live or review gate block that says `None.` has no boxes.
   - Each verify block opens with the verification rule sentence. For a unit with `interaction: true`, Verify live names the lane model and has Lane 1, the regression lane against trunk, then one lane per scenario the unit covers, each naming a ``Save `<file>` `` screenshot and a "Pass when" predicate. Otherwise it says `None.` Verify perf has exactly the Metric, Probe, Baseline, and Rule boxes, in order. A review gate has boxes exactly when the unit's [derived merge](../../../docs/plan.md#derived-properties) is not `auto`, and names the operator; for an interaction unit it also names the screenshots and the video.
   - After **Close the program**, only appendices, including Prototype evidence.
7. Hand back. Post the plan, spec, and `plan.yaml` paths and the check result, then stop. If the operator changes a default the plan was built on, revise the plan and check it again before approval. At the operator's explicit go, before hashing, record each open decision's outcome in the spec and set its `Status:` line to `confirmed <date>`. Then record the approval in `plan.yaml`: `approved_by` the operator, `approved_at` as a quoted timestamp, and `sha256` of `spec.md` as approved. Never fill these without that go. Execution then starts under the execution playbook the plan names.

**Verification.** Tests alone are not sufficient verification. A PR is verified only when every box in its unit, live, and perf blocks is checked (the [Prove It Works](../../jimmy/references/principles/prove-it-works.md) principle). That sentence is the verification rule. Every verification block opens with it. A block that says `None.` has no boxes to check. The live block has lanes exactly when the unit has `interaction: true`: the regression lane plus one lane per covered scenario, at the PR head, driving the real surface through its control skill, per the swarm section of the efficiency doc, on the `swarm workers` model (default `inherit-parent`). Each lane is one box with a concrete scenario, the screenshot it saves, and its pass predicate. One lane is the **Regression lane against trunk.** It runs the same load-bearing scenario on trunk and head. If trunk does not have the feature, the lane records that fact and gates the behavior the diff adds plus the end state the user waits for instead of inventing a trunk result. The perf gate is dual-sided. Trunk and head must both produce the named metric. If trunk lacks the feature, also isolate the work the diff adds and set an absolute budget for that work plus the end-to-end state the user waits for. Do not claim a ratio between unlike scenarios. The perf block names the metric, the interleaved probe, the trunk baseline measured first, and the rule with the number that fails. A unit whose derived merge is not `auto` is review-gated. The operator reviews it in chat before merge and approves that unit's merge by name, with screenshots and a video when it changes an interaction. Any other unit writes `**Review gate.** None. <PR id> is not review-gated.` and no boxes under it.

**Control skill.** Pick it by surface. Use an available browser or application driver for graphical UIs and a terminal driver for CLIs and TUIs. Native mobile uses whatever simulator-driving skill the repo has. A PR that touches two surfaces gets lanes on both. A surface with no control skill is a risk in Appendix C, and its live block still names how each lane drives it.

````markdown
# <Program> plan

<Under ten lines. What changes, for whom, the rule the program enforces, and the PR ids in order.>

## How to read this

One box is one unit of work. Every box names the evidence that checks it. A nested box is a sub-step of the box above it. Check a box only when its evidence exists, a file, a log line, a screenshot, a test run, or a SHA. The body is a how-to. The appendices explain and record.

The program runs `skills/jimmy/playbooks/<execution playbook>.md`. <Who merges, and which PR ids are the operator's items that stop at merge-ready.>

Tests alone are not sufficient verification. A PR is verified only when every box in its unit, live, and perf blocks is checked.

## Program checklist

### Arm the program

- [ ] State the protocol and this plan to the operator, then stop. Start execution only on the operator's explicit go.
- [ ] Read these from trunk at program start. Re-read them at every tick.
  - [ ] `git show origin/main:skills/jimmy/playbooks/<execution playbook>.md`
  - [ ] `git show origin/main:docs/efficiency.md`, for its swarm section
  - [ ] `git show origin/main:<control skill path>`
  - [ ] `git show origin/main:skills/jimmy/playbooks/opening-a-pr.md`
  - [ ] `git show origin/main:skills/<each other leaf skill the program uses>`
- [ ] On the operator's go, schedule an hourly audit with the tick prompt below through an exposed scheduling tool; if absent, record the continuation gap. Never leave the cadence to memory.
- [ ] Use this tick prompt, verbatim. "Re-read the execution playbook from trunk. Audit the operation against it and fix drift in this tick. Probe every active lane and judge progress by side effects only. Stand down a stuck lane and dispatch its replacement now. Then post a short status message to the operator in chat only when the audit found a tracked change that no earlier status message reported, such as a PR opened, a code-ready head, a round launched or closed, a verdict, a merge, a stuck agent and the action taken, a blocker added or cleared, or a decision only the operator can make. Name every such change and nothing else. Do not repeat a table, the merged list, or an unchanged blocker. If the audit found none, end the turn with no reply text. Either way, log this tick's row in your decision trail. The row names the items reported, or none."
- [ ] On the operator's hold or stand-down, send every owner a zero-writes order at once.

### Spawn owners

- [ ] Spawn one owner per PR with the full lifecycle the execution playbook names.
- [ ] Schedule from `<path>/plan.yaml` by its [derived properties](../../../docs/plan.md#derived-properties), per the execution playbook's plan rules.
- [ ] Hold the file boundaries. Each unit touches only its `writes`.
- [ ] Hold the review gate. <PR ids> are not derived `auto`. Each waits for the operator's review in chat and a merge approval by name.

### PR mechanics, for every PR

- [ ] Resolve the forge once. Default to `gh`; if `command -v origin` succeeds and Origin can resolve the repository, use `origin pr` for every PR operation. Record any fallback to `gh`. Never require `gt`.
- [ ] Open the PR ready, never draft, per **Opening a PR**. Use the run's built-in PR tool when it has one, else `origin pr create --status open --base <base-branch>` or `gh pr create --base <base-branch>` according to the resolved forge. A stack child targets its parent branch.
- [ ] Apply the shared [delivery requirements](../../../docs/review.md#delivery) to every outgoing diff. Push with hooks on.
- [ ] Before each commit, clean the diff per [Clean before you commit](../../../docs/guide/05-build-and-clean.md#clean-before-you-commit): remove unsupported guards, dead compatibility paths, and unrelated edits, with `/deslop` when it is installed. Run `/no-comments` before review.
- [ ] Triage every bot and security-reviewer comment per [Comment triage](babysit.md#comment-triage).
- [ ] Rebase onto current trunk before the code-ready report and babysit. Keep that merge base in fix rounds. Rebase again only at merge prep, on a `git merge-tree` conflict with trunk, on a CI failure that comes from a change on trunk, or when a known concurrent change to the same files lands.

### Verdict and merge, for every PR

- [ ] A full swarm runs once, at the code-ready head. Another full swarm runs only for new behavior, a redesign, or a large new diff. A rebase, a merge-conflict resolution, or a minor fix gets a single verifier at the new head, and a wording-only change gets none. Run each full swarm per the [swarm](../../../docs/efficiency.md#swarm) section of the efficiency doc. One gates lane. The live lanes from the PR's **Verify, live** block, if any. The perf lane from its **Verify, perf** block. Two or more audit lanes, each with its own focus, that read the diff and the receipts and distrust the PR body. The root audits the receipts in the merge-ready report before the verdict.
- [ ] Judge every finding by the execution playbook's blocking rule. The verdict is clean when none blocks. A failure on trunk behavior in a lane marked `Regression lane against trunk.` is recorded against trunk and does not block the PR. A new head gets a fresh verdict. The patch-id rule carries only the review and challenge, and every check, live lanes included, runs again at the head that lands.
- [ ] <The merge or handoff rule from the execution playbook's plan rules.>

### Boot recipe, for every live lane

Each live lane uses an isolated checkout at the PR head with the required runtime. Drive through an available browser, application, or CLI driver. Report any unavailable execution environment.

- [ ] `git fetch origin <head-branch> && git checkout <head SHA>`.
- [ ] <Start the backend and the surface. Wait for ready.>
- [ ] <Deliver input only through the control skill's commands. Name the read-only diagnostics.>
- [ ] Save every screenshot to `/tmp/swarm-<pr-id>/worker-<n>/<slug>.png` and return the paths with the report.

## <Task as a verb phrase> (<PR id>)

**Unit.** `<unit id>` in `plan.yaml`, which holds its dependencies, files, scenarios, risk, and interaction.

**Build.**

- [ ] <One change. Name the symbol and the file.>

**You see.**

- [ ] <One observable result, with the exact log line or screen state.>

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when every box in its unit, live, and perf blocks is checked.

- [ ] <Test file and the case it gains.> Run `<command>`.

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when every box in its unit, live, and perf blocks is checked. <For `interaction: true`: lanes on `<swarm workers model>` at the PR head, per the boot recipe. Otherwise `None.` and no boxes.>

- [ ] Lane 1. Regression lane against trunk. Run <the same load-bearing scenario> at trunk and head. If trunk lacks the feature, record that and gate <the behavior the diff adds plus the end state the user waits for>. Save `<slug>.png`. Pass when <predicate>.
- [ ] Lane 2. Scenario <S id>. <How the lane drives it.> Save `<slug>.png`. Pass when <predicate>.
- [ ] <One more lane per covered scenario.>

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when every box in its unit, live, and perf blocks is checked.

- [ ] Metric. <What is measured at both trunk and head. If trunk lacks the feature, also name the diff-added work and the end-to-end state the user waits for.>
- [ ] Probe. <The command or procedure, run at trunk and at the head, interleaved. Both sides must produce the metric.>
- [ ] Baseline. Record the trunk <value> first.
- [ ] Rule. <Head against trunk, with the number that fails. If the scenarios differ, add absolute budgets for the diff-added work and the user-visible end state instead of an invalid ratio.>

**Review gate.** The operator reviews before merge. <When derived merge is `auto`: `None. <PR id> is not review-gated.` and no boxes.>

- [ ] <Interaction units.> Copy lane <n> screenshots into `<media path>/<pr-id>-review-<slug>.png`.
- [ ] <Interaction units.> Record a 30 to 60 second video of the change on a lane VM. Save it as `<media path>/<pr-id>-review.mp4`.
- [ ] Post the diff, the attestation, and any screenshots and video in chat. Stop at merge-ready. Wait for the operator's merge approval for this unit by name.

**Merge.**

- [ ] Root's clean verdict at the exact head SHA.
- [ ] The PR's attestation passes the [gate](../../../docs/attestation.md#gate) at that SHA.
- [ ] Bugbot triage done.
- [ ] Rebased onto current trunk, patch-id unchanged, and every check rerun at the new head.
- [ ] <The root merges after re-deriving the attestation and passing the gate, or the root appends it to the base-branch stack and the operator lands it bottom-up.>

## Close the program

- [ ] Every box above is checked with its evidence.
- [ ] Reply to the operator with the report the execution playbook names.

## Appendix A. Prototype evidence

<Each open question a prototype answered, with the branch, the SHA, and the artifact links. Each question that stays unproven.>

## Appendix B. Alternatives rejected

<Each approach weighed and why it lost.>

## Appendix C. Risks

<Each risk with the PR it lands in and what the owner watches.>

## Appendix D. Links and reading list

<Docs to read before editing. Which PRs get `skills/how/SKILL.md` and `skills/interrogate/SKILL.md`. Where the decision log lives.>
````

**Reply:** the plan, spec, and `plan.yaml` paths, the PR ids with their dependencies and the review-gated set, what the prototypes proved and what stays unproven, and the check result.
