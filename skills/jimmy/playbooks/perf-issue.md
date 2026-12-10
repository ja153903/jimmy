### Perf issue

Tie the change to measurement. The lead owns the baseline, implementation, and comparison.

When the request is only to find the cause, use [Diagnosis only](#diagnosis-only) instead of the steps below.

1. Capture the actual slow path and baseline. Use [benchmark checklist](perf-issue.md#benchmark-checklist) before acting on or reporting measured differences.
2. Find the limiter. Prefer removing unnecessary work, reusing valid work, and reducing frequency before concurrency or a cheaper implementation.
3. Implement one hypothesis at a time and verify outputs as well as timing. Delegate only independent experiments within the shared [budget](../../../docs/efficiency.md). A function boundary does not require an architecture panel.
4. Compare equivalent runs, including failures and retries. Report inconclusive results when measurement cannot support a difference. Keep the raw evidence.

Use [Opening a PR](opening-a-pr.md) when PR delivery is in scope. Report the measurement, method, limiter, verified behavior, and limitations. To keep pushing one metric toward a target, use [sustained optimization](#sustained-optimization).

#### Diagnosis only

Use this when the user wants the cause of slowness or memory growth and has not asked for a change. The goal is a cited diagnosis: which code owns the cost, and how sure you are. Stay read-only. No edits, commits, or PRs until the user authorizes a fix.

1. Start from a real signal. If the user handed you a CPU profile, heap snapshot, trace, or flamegraph, that capture is the dataset, so read it rather than re-run it. If there is no capture, take one with the stack's own profiler or runtime instrumentation before reading source for theories.
2. Shrink it before you read it. Captures and trace exports are often megabytes. Filter, aggregate, or query them in a script or a bounded subagent within the shared [budget](../../../docs/efficiency.md), and bring only the reduced result into the main thread: top frames by self and total time, the retainer path from a leaked object to a root, the span or step that holds the time.
3. Tie the finding to source. Name the file, symbol, and line that does the work or holds the memory. If the capture lacks symbols or source maps, say so. An unmapped frame is a lead, not a diagnosis.
4. Grade it honestly. One capture supports the strongest hypothesis, not a confirmed cause. A paired before and after capture, vetted with the [benchmark checklist](perf-issue.md#benchmark-checklist), is what confirms it, and that pairing is required once an optimization is attempted.

Report the capture and its path, the reduced finding, the source location, the confidence and what would raise it, and the next step. If the user then asks for the fix, continue with the steps above from the evidence you already have instead of starting over.

#### Benchmark checklist

Use this when you produce a performance number: a PR's before and after, a regression claim, a sustained-optimization harness, or a library or config choice. Answer each question with evidence from a run, not a guess about the code.

For a quick ballpark the user asked for, one run is enough. Still check questions 4 and 7, and say that it is one run. Skip the rest unless that run looks wrong. A choice between options is never a ballpark.

##### Before you run anything

- Write down the claim you expect to make, in the words you would ship ("export is 30% faster at p50 on the 60k-row dataset"). The questions test that sentence.
- Read the measurement script. Note what it times, counts, and ignores.
- Check the load average with `uptime` and the core count with `nproc`. If the machine is busy, find out what is running. If you cannot stop it, interleave the sides so both see the same noise, and say so in the report.

##### The questions

1. **Why not double?** Name the limiter. Profile in a run you do not report, because profilers and tracers slow the work down. Use CPU per process (`top`, `pidstat`), a runtime profiler (`node --cpu-prof`, `py-spy`, `perf`), I/O wait, and syscall counts (`strace -c` on Linux), then map the hot spot to source. Watch the load generator too: if it saturates first, you measured the load generator. If a change did not move the number, the limiter explains why, so find it before you call the change useless.
2. **Was it tuned?** Run every side the way production runs it: release builds, production flags and env, batching and transaction settings, connection pools, caches as warm or cold as production sees them, and the same versions and data. If one side runs on defaults, you compared configurations, not implementations. A limiter that is a setting (a commit per row, a debug build, a missing index) means that side is untuned. Tune it and measure again before you pick a winner. If you cannot tune it, do not pick a winner from that run. When the user is choosing what to adopt, narrowing the claim to the code as it ships today does not fix this, because they adopt the option, not today's settings.
3. **Did it break limits?** Do the arithmetic. Compare bytes per second with disk and network bandwidth, operations per second times cost per operation with your cores, and the time saved with the time the changed piece took. Removing a piece that takes 10% of the run can make the run at most about 11% faster. A result past a limit measured something other than the work, such as a cache, a no-op, or a bug.
4. **Did it error?** Count failures and non-success responses, and check that outputs are correct, not just present. Rejections are often fast, and timeouts and retries are slow. If the script does not count errors, add the count.
5. **Does it reproduce?** Run each side at least 5 times, alternating (A, B, A, B, and so on) so warmup, lazy initialization, caches, and drift favor neither. Report the median and range. A gap smaller than the run-to-run variation is no measurable difference. When the call is close, use a rank-sum test or the harness's own statistics.
6. **Does it matter?** Next to any micro result, measure the end-to-end path a user waits on, with realistic data sizes and concurrency, and report the micro result as a share of the whole. A helper that takes 1% of a request can make the request at most 1% faster, however fast the helper gets.
7. **Did it even happen?** Confirm the work ran inside the timed region: the request reached the server, the rows were written, the bytes were read, and the code used the result. Lazy code (generators nobody iterates, promises nobody awaits, results the JIT can discard) and timeouts produce numbers for work that never happened.

##### Report

- Lead with the verdict: faster, slower, no measurable difference, or inconclusive.
- Give the number with its unit, the run count, the range, and the limiter. For example, "p50 41 ms → 33 ms, median of 7 runs per side, range 32 to 35 ms after, bound by JSON parsing on one core."
- Call the verdict inconclusive when you claim a difference but cannot name the limiter, when a side ran untuned, or when you could not check questions 4 and 7. Name the gap.
- Keep a PR body to one primary number, per the [Opening a PR](opening-a-pr.md) playbook. Put the runs, range, and limiter evidence in a linked artifact or notes file.

##### Other perf material

- Vet this playbook's step 1 baseline before planning from it, and every number after that.
- Vet the [sustained optimization](#sustained-optimization) harness before it is frozen. The frozen harness then prints error and work counts, so each keep-or-revert checks questions 4 and 7 for free.

#### Sustained optimization

Use this when the user wants one measurable number pushed toward a target over many attempts. A single fix stays in the steps above. Comparing two variants across cases is [Eval](eval.md).

The loop is one hypothesis, one measurement, keep or revert. Stacked untested changes hide which one helped, and a win read from the code is not a win.

1. **Fix the target.** Pick a case that reproduces the user's complaint at realistic size and state. If none does, fix the repro first. Agree the metric, which direction is better, and a stop rule that pairs a target with a minimum number of attempts, so one lucky run cannot end the work.
2. **Freeze the harness.** Write one command that emits the metric, its error count, and a count of the work done. Show it separates the target case from easier ones, vet it with the [benchmark checklist](#benchmark-checklist), then stop changing it. Record the baseline and a green run of the regression gate (the tests that must keep passing).
3. **Keep a log out of the tree.** One entry per attempt: hypothesis, change, before, after, gate result, kept or reverted. Any compact form works: TSV, JSON, or a Markdown table in a scratch or report directory. Read it before each attempt.
4. **Loop.** Name the mechanism each hypothesis targets. Try them in the order of the limiter step above: remove work, reuse work, and reduce frequency before concurrency or a cheaper implementation. Measure with the frozen harness and run the gate. Keep a change only when the metric moves past noise, the gate stays green, and the error and work counts hold. Otherwise revert it fully. Commit each kept change on its own, staging only its files.
5. **Guard against overfitting.** When the metric is noisy or the case set is small, check kept changes against cases the loop did not tune on. A win that skips real work, breaks a test, or only helps the tuned cases is reverted.
6. **Stop honestly.** Stop at the stop rule, or when the ideas left cost more than they could gain. After several rejects in a row, try a different category of change before calling it a plateau. Do not loosen the stop rule to meet it.

Run attempts one at a time on a clean branch. Parallel attempts need the isolation the host supports, and many repositories do not allow extra git worktrees, so do not assume them. Delegated attempts count against the task-wide [budget](../../../docs/efficiency.md).

Open the PR with kept commits in the order they landed, per [Opening a PR](opening-a-pr.md) when delivery is in scope. Report the metric and target, baseline to final with the percent change, attempts kept and reverted, each kept change on one line, the log path, and the next idea worth trying.
