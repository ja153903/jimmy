# Delegate contract

Read this only when delegating. Use the host's exposed agent tool and schema. Prefer a fresh agent with a compact brief over inheriting the full chat. If the host cannot omit history, say so when measuring context cost. A file pointer reduces briefing size but the delegate still pays to read the file.

The lead supplies:

- Goal and acceptance criteria, including the specific unresolved question.
- Exclusive write ownership or a read-only scope, checkout path, relevant files and symbols, and a short summary of established facts. Summarize the parts of large shared documents (specs, syllabi, guides) the slice depends on instead of telling the delegate to read them whole.
- Constraints and decisions already made, exact checks to run, and the task's remaining agent and review budget.
- The `worker` role for writers and `reviewer` for read-only review, with the lens or the amount left to decide stated in the brief. Pick the model tier that can finish the slice without repeated repair: the faster tier for fully specified edits, the deeper one where the slice needs judgment. Set it through the agent tool's model override, using the `[review]` `fast_model` and `deep_model` settings as the names for each tier; without an override the delegate inherits the parent's model, so disclose that.
- No nested delegation by default. Read relevant leaf guidance only; do not restart Jimmy's routing or the parent's playbook.

For code writers, include the exact scoped instruction paths, package boundaries, required check commands and working directories from the repository contract. Have each writer follow [Jimmy worker](worker.md), including resolving the [repository contract](repository-fit.md) again for its exact targets.

For writers, state that others share the codebase: preserve their edits and adapt to them. Use disjoint files or isolated checkouts. Shared writes serialize. Send only the diff and context needed for independent review; do not prime a reviewer with a previous reviewer's conclusions.

Return PASS, ISSUES, or BLOCKED with changed files or findings, exact commands and observed results, and any unresolved question. Include verification scope and input state so the lead can assess whether evidence is still valid. A reviewer states whether its result is `static` or executed; the lead keeps that label in its own report. Do not repeat the prompt, narrate exploration, or return full source and logs unless needed to establish a failure.

While a delegate runs, do independent work if there is any; do not poll it or read files to pass the time. If the launch receipt says the host resumes you when the delegate finishes, yield to it. Otherwise wait through a completion subscription the host supports, or one blocking wait if that is all it offers. If the host offers neither, report the gap rather than polling. Fetch the result once the delegate finishes.

The lead inspects the actual diff and evidence and owns the final result. Delegate self-reports do not replace verification. Reuse the result while its source remains unchanged. No separate synthesis agent by default.
