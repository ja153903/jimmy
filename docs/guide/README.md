# The Jimmy guide

Jimmy started as a fork of pstack. Three things set it apart now.

- **Judgment stays in Markdown, invariants move to code.** pstack is a set of habits written as prose, and it asks the agent writing the code to police its own gates. Jimmy keeps investigation, design, scoping, implementation, and review in Markdown skills that Claude Code and Codex both read. The optional TypeScript runtime (`jimmy plan check`, `jimmy run`, `jimmy gate`) enforces the rest in code: plan validity, checks run in a sandbox, an append-only ledger, and PR attestations whose runtime-owned fields are computed from git and the forge.
- **The coordinator verifies.** The lead that holds the context checks what its workers and reviewers hand back instead of stacking their reports. It wants proof from the real artifact, labels a code-only review `static`, challenges a risky contract before the first edit, and keeps confirmed bugs, open risks, and dropped noise apart.
- **One package, any repo, and it hardens itself.** The same install works in both hosts, in a small repo or a large monorepo. `/correct`, `/reflect`, and the eval fixtures turn a repeated miss into a pinned check, not a longer checklist.

This guide is for people. Agents read the skills and the policies in `docs/`, so nothing here is an instruction to them.

## Pick your loop

Most work fits one of three loops. Start with the one that matches the size of the job.

| Loop | You bring | Chapter |
| --- | --- | --- |
| One PR | A goal and a way to check it | [Everyday workflow](02-everyday-workflow.md) |
| Several PRs | A conversation or a ticket too big for one PR | [Spec to stack](03-spec-to-stack.md) |
| Compounding | A mistake you keep correcting, or a skill you want to change | [Make it yours](05-make-it-yours.md) |

The other chapters support those loops:

1. [Setup](01-setup.md): install, invoke, and optional reviewer settings.
2. [Everyday workflow](02-everyday-workflow.md): one change from goal to merged PR, and how the coordinator treats its helpers.
3. [Spec to stack](03-spec-to-stack.md): intake, `plan.yaml`, `jimmy run`, and unattended runs.
4. [Steering and principles](04-steering-and-principles.md): one-line nudges and the principle names behind them.
5. [Make it yours](05-make-it-yours.md): `/correct`, `/reflect`, skill edits, and evals.
6. [Recipes and pitfalls](06-recipes-and-pitfalls.md): prompts to copy and traps to skip.

Examples write `/jimmy` for short. Claude Code namespaces plugin skills, so type `/jimmy:jimmy`, `/jimmy:how`, and so on. In Codex, name `jimmy` in the prompt.

## The one habit

Say what you want and how you will know it worked. Leave the process to Jimmy.

```text
/jimmy retried exports write the same row twice. reproduce it, fix it, and show the row count before and after.
```

That line is enough to pick the bug-fix playbook, demand a reproduction, and end with evidence you can check. Naming skills or steps in the prompt mostly gets in the way.

Next: [Setup](01-setup.md).
