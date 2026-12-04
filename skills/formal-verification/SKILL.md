---
name: formal-verification
description: "Create, maintain, and read formal verification for the code where a bug costs the most and tests reach the least: generate a project-local verify skill, bring it back in line after code changes, and draw TLA+ results as a Mermaid statechart. Use for /formal-verification, \"model-check this race\", \"prove this invariant\", \"is the model still true to the code\", or to show a bug as a path through states."
disable-model-invocation: true
---

Read [efficiency](../../docs/efficiency.md) once per workflow context for task-wide budgets and available capabilities.

# Formal verification

Pick the mode. **Create** a verify skill for a concrete uncovered ordering or property. **Maintain** it when covered code changed without a recheck. **Statechart** reads a TLA+ result and draws it for the person who decides.

## Create

A test checks the cases that someone thought to write. Formal verification checks every case in a stated scope: every order of steps in a model, every input up to a bound, or every input. This skill finds the part of the repo where that matters most, verifies one property of it, and leaves a project-local skill that lets the next agent check a change against that property. Write that skill for an agent who reads it cold, mid-change, and has never seen your work. The user must be able to trust the result and act on it without learning the verification language.

### Choose the target from the code

Answer from the codebase, and ask the user only what you cannot observe. If the user named an area or a bug, start there.

A good target is a promise the code makes, where a break harms users and tests rarely reach the case that breaks it. Choose the strongest such target in the repo, not the one that is easiest to verify.

### Let the question choose the tool

Pick the tool that answers the question at the lowest cost: a model checker, a proof assistant, an SMT-backed verifier, or another tool. Whether events can happen in a bad order usually suits a model checker over a small model of the design, and TLA+ is the default for that in any language. Whether the code itself behaves for every input, as with memory safety, overflow, or a data-structure invariant, usually suits a verifier that runs on the code. If no verifier runs on this language, say so, and test the real code with generated inputs, not a hand model of the function. A property that must hold at every size, where a bound is not enough, can need a proof. Prefer a tool that the repo's developers can install and run, and tell the user why you chose it.

### What makes it good

- **True to the code.** Every part of the model or proof points to code that a reviewer can open. What the verification treats as one indivisible step is one indivisible step in the code. Names come from this repo.
- **Able to fail.** A check that you have never seen fail proves nothing. Show each property failing on a broken variant of the code it guards, such as a removed check or a reordered step.
- **Findings stay findings.** When the current code breaks the property, report it with the counterexample in the code's terms. Do not weaken the property or the model until it passes, and do not change product code unless the user asks.
- **Honest about scope.** Say what is verified, under which bounds and assumptions, and what is left out. A pass covers the model or the bound, not the whole system.
- **Readable without the tool.** State the property and the harm in one plain sentence each. Tell a counterexample as a short sequence of steps in the code's words.
- **Cheap to rerun.** One command, a reproducible tool version, and a run short enough that the next agent will use it on every relevant change.
- **Kept in step with the code.** Record which files and functions each check covers, and the commit at which you last confirmed that the verification describes them. When the covered code changes after that commit, the next agent can see that the verification needs another look.
- **Honest about dirty files.** Inspect staged, unstaged, and untracked changes to covered inputs. A sync commit describes only inputs that match that commit. When covered inputs differ from HEAD, record the checked HEAD together with the pending diff or content hashes, and leave the commit checkpoint pending until those contents are committed and rechecked. Do not create a commit merely to manufacture a checkpoint.

### Generate the verify skill

Write a project-local skill with frontmatter that names the area and says when to use it. Without frontmatter, the skill never registers. From the skill alone, the next agent must be able to tell whether a change touches the verified code, run the check, tell a real bug from a modeling error, and update the verification when a change is intended. Put the coverage record and the sync commit in the skill, and tell the next agent to move the sync commit forward only after it confirms that the verification describes the code at the new commit, with no pending changes to covered inputs. Tell it to record a check against a dirty checkout as HEAD plus the pending diff or content hashes, not as a new sync commit. Use this repo's real commands, paths, and nouns, and leave no placeholders.

If the check is a TLA+ model, tell the next agent to read every result with the [Statechart](#statechart) mode of the pstack `/formal-verification` skill. It shows each invariant violation the checker finds as its shortest path in plain words. When the check passes, `/formal-verification` draws a chart of how the system moves between states. Refer to `/formal-verification` by name. Its commands, options, and file paths change between releases and machines, so copy none of them into the generated skill or its scripts.

### Prove it before you hand off

Follow the generated skill once, as the next agent would, on a scratch change that breaks the property in the real code. Keep deliberate broken variants in an isolated scratch copy, never in the user's checkout. Preserve the user's execution and edit scope, and install verification dependencies only when authorized. It must catch the break. Then drop the scratch change and confirm that the check is back where it started: passing, or failing only on the findings you will report. A verify skill that was never run is a draft. If the skill misses the break or a step does not run, fix the skill or the verification, not the scratch change.

### Hand off

Tell the user what you verified, which tool you used and why, the bounds, what the check found in plain words, how to run it, and what it does not cover. Suggest a second target only if you found a close one. Point the user at the [Maintain](#maintain) mode for bringing the verification back in line after changes that did not recheck it.

## Maintain

A formal check proves a property of what it describes. When the code changes and the verification does not, the check can keep passing while it describes code that no longer exists. That pass is the dangerous case, because it looks like a proof. This skill is the upkeep loop for a verify skill that [Create](#create) generated, or for any project-local skill that runs a model checker, prover, or code-level verifier against named code. The project-local skill handles a change that an agent makes while it uses that skill. This skill handles the changes that skipped it: merges, edits made without the skill, and drift that builds up across many commits.

### Outcomes

Give each check one outcome, and say which:

- **in sync**: no change since the last sync alters what the check describes, and the check passes.
- **updated**: the code changed, the verification now describes the new code, and the check passes.
- **bug**: the verification describes the current code, and the code breaks the property. This is a finding about the code. It is not drift.
- **blocked**: the check could not be brought back in line or could not run. Say exactly why.

A check can be both updated and bug: the update makes the verification describe the code again, and then the property fails on it.

### Edit scope

Edit only the verification: models, harnesses, property files, and the verify skill itself. Never edit product code during a run, unless the user asks you to. When a property fails on the current code, do not weaken the property or the model to make it pass. Report the failure.

### Pass

1. **Find the checks.** A verify skill has no fixed name, so find it by what it does: a project skill that runs a model checker, a prover, or another verifier against named code. Read each one you find, or the one the user named. For each check, collect the property, the code it covers, the bounds and assumptions, the command that runs it, and the commit where it was last confirmed to describe the code. If no verify skill exists, switch to the [Create](#create) mode. If the skill does not record a sync commit, use the last commit that changed the verification files, and say that you did.

2. **Run it as it is.** Run each check once before you change anything, and record the result. A pass here does not tell you that the code is correct. It tells you that the old description still holds. A failure here can be drift or a bug. Do not decide which until step 5.

3. **Read every change to covered code.** Diff the covered files from the sync commit to the current commit, and read each commit message. Also look for code that moved: a covered function that is renamed, split, or moved to another file is still covered code. Also look for new code that touches the state that a check guards, such as a new function that writes the same fields. For each change, decide which of these it is:
   - **No effect.** The change does not alter anything the verification describes, such as formatting, comments, or code paths that the verification does not cover. Check this against the model or harness, not against the commit message.
   - **The verification no longer describes the code.** A step that was one indivisible action is now two, a branch was added or removed, a check moved, a new path reaches the guarded state, or a value now has a different range. The model or harness must change.
   - **The promise changed on purpose.** The change alters what the code promises, and evidence in the change says that this is intended: the doc comment, the tests, the changelog, or the commit message. The property must change, and you must cite that evidence.
   - **The promise may be broken.** The code changed, and no evidence says that the promise changed. Treat a failure that follows as a bug candidate.

4. **Update from the code, not from the result.** Change the model or harness so that each changed part again points to code that a reviewer can open, and keep one indivisible step in the code as one step in the verification. Write the update from the code before you rerun, and do not shape it by what makes the check pass. Change a property only for a promise that changed on purpose. Write down the old wording, the new wording, and the evidence. Keep the bounds unless the change makes them wrong. If you must reduce a bound, say so in the report.

5. **Rerun and judge each result.**
   - **Pass:** the check can now pass on a description that has lost the ability to fail. Break the new code the way the property guards against, such as removing a new check or reordering a new step, and confirm that the check catches it. Then drop the break.
   - **Fail:** replay the counterexample against the real code, step by step. If a step cannot happen in the code, the verification is wrong. Fix the verification, and say what was wrong. If every step can happen, it is a bug. Name the commit that introduced it, tell the counterexample as a sequence of steps in the code's own words, and state the harm in one sentence. If a cheap test or reproduction against the real code shows the bug, add it to the report as evidence. Do not commit it to the product code.

6. **Update the verify skill.** Update the code that each check covers, the commands, the bounds, the assumptions, and the sync commit. Set the sync commit to the commit that you checked, only when covered inputs have no staged, unstaged, or untracked changes; otherwise record HEAD plus the pending diff or content hashes and leave the checkpoint pending, following [create-formal-verification-skill](SKILL.md#create). Do not move the sync commit for a blocked check, and say so in the report. Then follow the verify skill once as the next agent would, so that you know its steps still run.

### Report

Tell the user, for each check:

- the outcome, and the commits that you read;
- what changed in the verification and why, with a short reason for each change: the code changed shape, or the promise changed on purpose (with the evidence);
- the rerun result, and the break that you used to show the updated check can still fail;
- each bug, in plain words: the counterexample as steps in the code's words, the harm, and the commit that introduced it;
- what the verification still does not cover, including new code that it should cover and does not.

Say outright which failures were drift in the verification and which were bugs in the code. For a check that passed before you updated it and fails after, say that the old pass was on a stale description.

Put the verification updates in a change of their own, separate from any product fix.

## Statechart

The chart shows how a system moves between states, in the words of the person who reads it. That person, the reader, decides whether the behavior is right.

### Run

Work in a scratch folder outside the repo. Write a TLA+ spec and its config. Then run TLC yourself, with one worker, past violations, dumping the state graph:

```sh
"$JAVA" -XX:+UseParallelGC -cp "$TLA2TOOLS" tlc2.TLC -workers 1 -continue \
  -dump dot,actionlabels states SPEC.tla -config SPEC.cfg > tlc.out 2>&1
```

Use an existing TLC installation: `TLA2TOOLS` is its `tla2tools.jar` and `JAVA` a Java 11 or later binary. If TLC is not installed, `mise` or a package manager can install it with network access; follow the host's execution permissions. If TLC cannot run, report the missing dependency; do not claim a model-checking pass from a diagram alone.

`tlc.out` holds each broken rule and its counterexample trace. TLC explores breadth-first, so each trace is a shortest path. `states.dot` holds every reachable state with its variable values, and every step labeled with its action.

### Write the spec

- Write each rule that the reader agrees to as an INVARIANT. A rule can be about a screen, a result, a stored value, or a message. If the model has no variable for a rule, add the variable. Never weaken a rule to make it hold.
- Write `Next` as a disjunction of the actions, such as `YouPressPlay \/ YouPressStop`. If you do not, TLC names every step `Next`.
- TLC reports a state with no step out as a deadlock, also when it is a correct end state. Add to `Next` an action that is true only in the end states and changes nothing, such as `Done == phase \in {"paid", "failed"} /\ UNCHANGED vars`, and give its arrow a label in the chart.

### Draw the chart

You turn `states.dot` into `chart.mmd` by hand. This is the work that needs judgment: the words on each state and arrow, the phases and their colors, and the title. Keep the chart to models of about 500 states or fewer; above that, draw only the bug paths from `tlc.out` and say so.

Pick the form from the system:

- A flat chart, `stateDiagram-v2` with one state per label, for one main mode.
- Composite states for parent and child modes.
- One parallel region per independent part, separated with `--`, such as Playback and Volume.

Map each model state to a label. Label each state with what the reader can see or cares about, such as "Paying" or "Lease held, write pending". Keep variable names out of labels. Model states that share a label become one chart state. Map each step to an arrow between the labels of its two states. Write each arrow label as the user sees it happen, such as "you press play" or "the connect fails". Do not name the code or the TLA+ action. Two actions that end the same in the chart get the same label, so that they share one arrow. Do not draw a step that stays in one label; split the label when the reader must see such a step.

When a step can occur only in some conditions, end its label with the condition in brackets, in the reader's words, such as `you press play [while the file loads]`. When a value that no label shows decides where a step goes, name the result in the label, such as "the roster read fails".

Optionally group states into phases and give each group a color class (`class sN teal`), and add a title in the frontmatter. Label every model state and step the same way each time, so the chart and the report agree.

Aim for about 20 arrows or fewer, because a busier chart is hard to read. First use coarser labels. Give one label to values that act the same, and leave out a detail that the reader does not need, such as a call in flight whose return changes nothing. Keep each state of a bug path, and keep each mark. Do not merge two states that break different rules, because the reader then cannot see which rule breaks where. If the chart is still too busy, hide steps the reader does not need, such as a reset that every state has. Obey these rules when you hide steps:

- Keep each chart state reachable by arrows from a start state.
- Keep at least one arrow out of each chart state that has a step out in the model.
- Hide all the steps of an arrow, or none of them. When you hide only some, its condition gets narrower.
- In the hand-off, say which steps the chart hides.

### Mark the bugs

- Find each state that breaks a rule from the traces in `tlc.out` and by evaluating the rule on the values in `states.dot`. A chart state where every model state behind it breaks a rule gets `class sN breaks`. When only some do, it gets `class sN mayBreak`. Add `classDef breaks` and `classDef mayBreak` lines so any Mermaid viewer shows the marks, and add a legend note that names the rules of each mark. When two rules break in one state, say in the hand-off which state breaks which rule.
- Mark each state on a trace's path with `class sN bugPath`, and each state a PROPERTY counterexample repeats forever with `class sN repeats`.
- With `-continue`, TLC goes past a state that breaks a rule, so the chart shows the states after a bug. A model with no limit on its states can then run without end. Keep the constants small, or add a CONSTRAINT.
- With a VIEW or a SYMMETRY, TLC counts states it treats as the same as one state. An arrow can lead to that one state rather than the state the step reaches; say so.
- TLC checks the rules in states past a CONSTRAINT or ACTION_CONSTRAINT but does not explore them or check them for deadlock. A deadlock there does not show.
- If TLC stops on an error or you stop a run early, list the rules it did not check under "Rules not checked". A rule that is not checked can hold or break.

### Show the chart

Show `chart.mmd` to the user as a `mermaid` code block. When an image helps, use a renderer already available in the host or project. For Pele, follow [the rendering reference](references/render.md). Keep the Mermaid text and its marks as the source of truth. If rendering is unavailable, give the Mermaid text and report; diagram rendering is not required to run the verification.

### Hand off

Give each chart and its Mermaid text to the person who must decide. Add one line for each bug: the rule, the reader's sentence for that rule, and the path as numbered steps from the trace in `tlc.out`. Say what the model leaves out. Give the TLC command that makes the files again.

When the model describes code, replay each bug path against the real code, as a test or a live repro, one step for each action. If a bug does not occur, think that the model is wrong until you show that it is not.
