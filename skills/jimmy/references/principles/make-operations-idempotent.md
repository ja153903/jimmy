# Make Operations Idempotent

A step that changes state should reach the same end state whether it runs once, twice, or after a crash halfway through.

**Applies when** you write a command, migration, job, lifecycle hook, or processing loop that can be retried, restarted, or interrupted.

**What it changes.** Write the step to look at what exists now, compare it with the goal, and do only the difference. Do not write it to replay what the last run intended. A step shaped like that finds nothing to do on a repeat.

Anything a run leaves behind (a lock, a temp file, a claimed job, a half-written row) needs a way for the next run to tell that it is stale. Base that on evidence that holds no matter where the last run stopped: write to a temp path and rename into place, compare by content rather than by timestamp or order, record ownership with something the next run can check.

**The test:** for each step, answer three questions. What happens if it runs twice in a row? What happens if the last run died at each point inside it? Do all of those end in the same state? An answer of "it depends on what was left behind" means the step needs a reconciliation pass.

**Limit.** This is for steps that can actually repeat. A pure function is already safe to rerun. An external action that cannot be undone, such as sending a message or charging a card, needs an idempotency key or a record checked before acting, not just a careful retry.
