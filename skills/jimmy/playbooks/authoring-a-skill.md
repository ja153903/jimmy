### Authoring or modifying a skill

Use an available host skill creator. Keep the entrypoint concise and move conditional detail into linked references. Preserve the user's scope and existing invocation policy. Edit the skill and its supporting resources directly.

Write for a capable model. Give the goal, why it matters, and how to tell it is done; prescribe steps only where their order or completeness matters, and give each rule you keep its when and why. Leave out emphasis (IMPORTANT, MUST, CRITICAL), scripted reasoning, and reminders to double-check: they act as an uncalibrated effort signal and add work without accuracy. When output looks shallow, raise effort before adding instructions. Offer delegation and say when it pays rather than requiring it, and set a delegate's focus in its brief instead of adding a fixed role. Show an unattended agent the real time and spend limits it runs under, and give it a way to report a problem it cannot fix. Remove a rule the current model no longer needs.

Validate frontmatter and links, inspect the edited skill, and exercise realistic requests when the change affects routing or behavior. Package checks alone do not establish behavioral correctness. A focused independent forward-test can be justified within the shared [budget](../../../docs/efficiency.md); give it the request and relevant artifacts without the intended answer. To compare the edit against the baseline, use [Eval](eval.md).

Use [Opening a PR](opening-a-pr.md) when PR delivery is in scope. Report changed decisions, validation evidence, and untested behavior.
