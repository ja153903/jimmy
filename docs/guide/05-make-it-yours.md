# Make it yours

Jimmy improves by turning misses into checks, not by growing prose. Three tools do that, each at a different layer. `/correct` hardens the target repo. `/reflect` changes Jimmy's own skills. The eval playbook proves a change helps before you keep it.

Start small. Use Jimmy plainly, watch where it fails, and act when the same failure shows up twice.

## Harden the repo with `/correct`

You've typed the same correction in two sessions. That fix belongs in the repo, where every future run hits it.

```text
/correct agents keep calling the database client directly instead of the repository layer
```

[`/correct`](../../skills/correct/SKILL.md) takes whatever evidence you have: the correction, PR links, review threads, a CI failure. Run bare, it scans your recent work and returns a ranked list for you to pick from. It confirms the mistake is a real class, then enforces it at the highest layer the owning package allows: structure or types first, then a lint or test, prose last and labeled unenforced. A check counts only if it fails on a real past mistake, passes on a valid control, and runs the same locally and in CI.

Small fixes inside one package land on a branch. Cross-package refactors, new global CI jobs, and root agent instructions wait for your approval. A lesson about how agents work, rather than about the repo, is handed to `/reflect`.

## Change the skills with `/reflect`

```text
/reflect the last week of sessions. what keeps going wrong?
```

[`/reflect`](../../skills/reflect/SKILL.md) reviews one session, a sweep of recent ones, or a `/correct` handoff against one rubric. It keeps a lesson only if it recurs across sessions and would change a future decision. You get proposed edits to skill and doc sources, or an issue draft, and nothing changes until you approve. One strange session is an anecdote.

## Edit or write a skill

```text
/jimmy write a skill for checking database migrations in this repo
```

The [skill authoring playbook](../../skills/jimmy/playbooks/authoring-a-skill.md) keeps the entry point short, states goals over steps, and checks frontmatter and links. A sentence in a skill becomes an instruction some future agent follows, so let the playbook hold the bar. For human-facing prose (READMEs, PR descriptions, specs), [`/technical-writing`](../../skills/technical-writing/SKILL.md) applies Jimmy's writing standard and an unslop pass.

Keep skill edits in their own PR. A skill change tangled into feature work can't be reviewed or measured.

## Prove the change with an eval

A skill edit touches every future session. Treat it as an experiment.

```text
/jimmy change the review skill to flag missing migrations, and eval it against the current version.
```

The [eval playbook](../../skills/jimmy/playbooks/eval.md) compares the variant with the baseline, one variable at a time, in fresh sessions that never see the rubric. It runs several draws per case, pairs each target case with a passing control, and checks held-out cases before it recommends anything. For changes to Jimmy itself, it drives the [workflow fixtures](../../verification/workflow/README.md): a project, a one-line request, and a hidden checker and rubric. Grades come from diffs and tool records, not from what the agent claims.

Read some raw outputs before you accept a verdict. If the grader passes something you'd reject, fix the grader first.

Next: [Recipes and pitfalls](06-recipes-and-pitfalls.md).
