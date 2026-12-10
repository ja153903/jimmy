# Recipes and pitfalls

Short prompts that earn their keep, then the traps that cost the most. Swap in your own paths and finish lines. Prompts already shown in earlier chapters are not repeated here.

## Recipes

**Get the problem restated before any code.**

```text
/jimmy read this thread and tell me the actual issue in plain english. no code changes yet.
```

A misreading surfaces in one message instead of one PR.

**Mechanics, then history.**

```text
/how does the config loader resolve overrides? then /why did that order change last month?
```

**A second opinion on a costly design.**

```text
/jimmy run an arena on our approach to the sync protocol. treat our design as one candidate.
```

Arena is for decisions that are expensive to reverse. Candidates work blind to each other, and the lead picks a base against criteria stated up front.

**Many independent checks, one report.**

```text
/jimmy swarm: run check.sh in every package under packages/. one worker per package, one report.
```

**A skeptical branch review.**

```text
/interrogate this branch. read-only. only real bugs or behavior regressions, no style notes.
```

**Test first, when it's cheap.**

```text
/jimmy reproduce the double write. if a cheap test path exists, write the failing test first.
```

"If cheap" lets Jimmy run the real command instead of a test built on brittle mocks.

**Fix with proof you can watch.**

```text
/jimmy reproduce this in the running app on main. if it reproduces, fix it and attach a before and after recording.
```

**Vet a number before it ships.**

```text
/jimmy run the benchmark checklist on this 40% speedup before it goes in the PR.
```

**Catch up on a chat you left.**

```text
catch me up. what changed, and what's waiting on me? for each decision give your pick and the evidence.
```

**Plain words, please.**

```text
say that again shorter, without jargon.
```

**Keep going overnight.**

```text
going to bed. keep going until every fixture passes, and keep a decision log I can read in the morning.
```

"Going to bed" is not a pause. The full contract for unattended runs is in [Spec to stack](03-spec-to-stack.md#leaving-it-running).

## Pitfalls

- **Leading with your theory.** The agent searches where you pointed. Ask for its restatement first, then share your hunch.
- **Taking a `static` review as live proof.** A reviewer that only read code found no bug by reading. It did not run anything. Ask for the executed check.
- **Skipping visual proof on a UI change.** A passing test says nothing about what renders. Ask for a capture from the PR build, before and after.
- **Trusting a green build.** It proves the code compiles. Ask for the real command, stored value, or profile.
- **Listing skills in the prompt.** "/how, then /why, then arena" overrides an order the playbook already knows. Give the goal; name a skill only to change a default.
- **A finish line nothing can check.** "Make it better" or "work for two hours" gives a run nothing to pass. Name a command or artifact.
- **Polishing a plan with no code behind it.** Review of an abstract plan invents risks. Prototype the open questions, then review what exists.
- **Two writers in one checkout.** They overwrite each other. Ask for a separate worktree per writer.
- **Accepting every review comment.** Bots and people mix real catches with noise. Jimmy keeps findings it can reproduce and lists what it dropped and why. Overrule it either way.
- **Assuming a model you didn't set.** Delegates inherit the session's model unless your [settings](../efficiency.md#settings) say otherwise. [Setup](01-setup.md#after-replacing-an-older-install) shows how to check.
- **Correcting the same mistake by hand.** Twice is the signal. Use `/correct`.
- **Writing a `SKILL.md` freehand.** Go through the [skill authoring playbook](../../skills/jimmy/playbooks/authoring-a-skill.md).

Habits stick from use. Run one real task, then come back to this page.

Back to the [guide index](README.md).
