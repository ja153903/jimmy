### Eval

Use this to decide whether variant B beats baseline A: a prompt, skill, review rule, workflow change, or model and effort swap. The answer must hold across cases, controls, and draws, with nothing lost along the way. Raising one number one change at a time is a different job: see [sustained optimization](perf-issue.md#sustained-optimization).

The lead owns the design and the verdict. A comparison you cannot reproduce or audit is not evidence, so keep the raw outputs of every trial.

#### 1. Pick the harness

Reuse what exists before building anything.

- **The repository has an eval harness.** Use its cases, runner, and graders. Add the motivating case and a passing control in its format. Its draw count wins if it is higher than the floors below.
- **The change is to Jimmy itself.** Behavior goes through the [workflow fixtures](../../../verification/workflow/README.md): copy `given/` to a fresh repository outside the Jimmy tree, send only `request.txt`, and grade from the retained checkout and raw tool record against `hidden/`. Routing rows and cost or time comparisons follow [evaluating workflow behavior and cost](../../../docs/evaluation.md).
- **Nothing exists.** Build the smallest fixture that shows the behavior: a temporary repository, one target case, at least one control the baseline already handles, and a written check for each. Keep it reproducible from a committed fixture or a script, not from memory.

#### 2. Keep the arms comparable

Change one thing. Pin the same base and head commits, runner binary, model, effort, fixture state, and case set in both arms. A difference in anything else makes the result about that instead.

Run each trial in a clean environment: a fresh session, and no personal instruction files, memory, or settings that only one arm would see.

Keep what decides the grade away from the candidate: rubrics, expected answers, `hidden/` directories, the motivating diagnosis, and any hint that a specific rule is under test. Directory names like `evals/` or `test/` in a real harness are fine. The goal is no leaked answer, not a list of banned words.

Before scoring, confirm the variant actually reached the runner. Check the prompt or skill text in the execution record: every candidate run should carry it and no baseline run should. A run that fails this check is invalid. Fix the setup and rerun it rather than scoring it.

#### 3. Sample enough to trust it

- **Behavioral, prompt, or convention checks:** at least 3 draws per case per arm. One draw is inconclusive whatever it shows.
- **Cost or elapsed time:** at least 5 runs per arm, alternating A, B, A, B. Report median, range, and success rate. A gap inside run-to-run variation is no difference. The [benchmark checklist](perf-issue.md#benchmark-checklist) applies.
- **Controls:** pair every target case with a passing control. Report control false positives and total output volume (comments, findings, edits) beside the catch rate, so an arm that fires on everything cannot pass as a recall win.
- **Held-out cases:** before recommending broad rollout, run a frozen set that excludes the motivating case. A jump on the motivating case with no held-out gain is overfitting, and the report says so.
- **Errors:** count network, rate-limit, capacity, runner, and grader failures apart from candidate misses. Keep their artifacts. Rerun on identical inputs when the failure is clearly infrastructure. Never drop a failure from a pass rate or a median quietly.

#### 4. Grade from artifacts

Grade from diffs, tool calls, per-stage outputs, and checker results. A candidate saying it followed a skill proves nothing. When a pipeline has stages, such as discovery then filtering, look at each stage, so you can tell a prompt that found nothing from one whose finding a later filter dropped.

Check the grader too. A semantic match that ignores location, or a check that accepts a partial fix, will pass the wrong output. Read a sample of passing and failing outputs yourself.

Verifiable checks and your own reading score most cases. Add a judge agent only when the user asks for a model comparison or the output is open prose that no check can decide. Then run the model comparison apart from any workflow change, give the judge neutral arm labels, and count it against the [efficiency](../../../docs/efficiency.md) budget.

#### 5. Decide

Recommend **promote** only when all three hold: the target rate improves or holds with no lost catches on existing cases, controls stay clean, and the held-out set shows the gain. Recommend **iterate** when the signal is real but one of those fails. Recommend **reject** when the variant loses or the signal sits inside the noise.

**Reply:** the variant diff; pinned commits, runner, model, and effort; per-case and per-control results by arm with draw counts; output volume deltas; infrastructure and grader errors listed apart; sample-size limits; the command or artifact paths that reproduce it; and promote, iterate, or reject with the reason.
