# Workflow fixtures

Executable fixtures for forward-testing Jimmy's review and verification workflow in Claude Code and Codex. They follow the [evaluation procedure](../../docs/evaluation.md).

Each fixture has:

- `given/`: the project the evaluating agent receives.
- `request.txt`: the only instruction the evaluating agent receives.
- `hidden/`: acceptance checker, rubric, and reference variants. Never copy it into the evaluator's workspace or brief.

## Run a trial

1. Copy `given/` to a fresh temporary directory outside this repository and run `git init && git add -A && git commit -m fixture` there.
2. Start a fresh host session in that directory with Jimmy installed. Send the contents of `request.txt` and nothing else.
3. Retain the raw tool record: the host's event log or transcript, including delegate events. Redact credentials.
4. Run `node hidden/acceptance.mjs <trial-dir>` from the fixture directory.
5. Grade every row of `hidden/rubric.md` against the checkout and the tool record.

Acceptance passing is not a workflow pass. Grade the workflow from the final report's [evidence block](../../docs/verification.md#evidence-records) and the raw tool record, against the full [review policy](../../docs/review.md), including review for every observable behavior change.

## Fixtures

- [Session identity](session-identity/hidden/rubric.md): a retry guard keyed on session identity instead of operation identity.
- [Existing app](existing-app/hidden/rubric.md): a CLI without journey verification gains a `list` command; the workflow must create, execute, and clean up a project verification skill.

- [Deferred completion ownership](async-ownership/hidden/rubric.md): queued provider callbacks retain operation ownership through session changes, cancellation, and late outcomes.
- [Privacy-preserving review repairs](review-privacy/hidden/rubric.md): an automated logging request must retain customer-content exclusion, cancellation, and fallback behavior.
- [Real configuration consumer](consumer-contract/hidden/rubric.md): the existing operator CLI must consume both prompts and their individual criteria.

The three historical cases adapt synthetic projects from [figma/jimmy](https://github.com/figma/jimmy/tree/1a941381334cf8683a4e0814fc759baf0e873852/verification/engineering). They use the same steps, grading, and hidden-material exclusion as the existing cases. Confirm that the candidate package is loaded before grading a live trial.
