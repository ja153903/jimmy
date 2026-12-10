# Build the Lever

When work is more than a couple of edits you can see at a glance, write the script that does it or proves it, and run that instead of working by hand.

**Applies when** you face a migration, a codemod-shaped edit across many files, a repeated analysis, or a check you will want to run again; or when you notice an agent repeating the same manual steps.

**What it changes.** The output includes a file: a codemod, generator, query, or check script. A reviewer can read it and rerun it, which turns "trust me" into "run this". Hand edits can only be checked by redoing them.

- Do one unit by hand to learn the recipe. Then write the tool, rerun it on that unit, and diff against your hand version.
- Make the tool safe to rerun (see [Make Operations Idempotent](make-operations-idempotent.md)).
- If one script can process every unit, run it yourself. Do not fan out workers to hand-apply what a script does in one pass.
- When work does fan out, put the recipe, the check, and the files not to touch in one file every worker reads, outside their write scope.
- Commit the tool when the work will outlive the session.

**The test:** if you say you applied this, is there a script, codemod, generator, or shared worker recipe in the diff or the task record? If not, you did not apply it.

**Limit.** Build the smallest script that does or checks the job, not a framework. Skip it for a trivial edit. Turning a repeated correction into a lasting lint or check is a different job; that belongs to [`/correct`](../../../correct/SKILL.md).
