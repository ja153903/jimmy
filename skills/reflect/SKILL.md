---
name: reflect
description: "Turn what a session taught into skill edits: review the conversation for recurring, evidence-backed lessons and propose concrete edits, or capture the user working style as a personal -mode skill. Use for /reflect, \"automate me\", or \"create/update my -mode skill\"."
disable-model-invocation: true
---

Read [efficiency](../../docs/efficiency.md) once per workflow context for task-wide budgets and available capabilities.

# Reflect

Pick the mode. **Lessons** reviews this conversation and proposes edits to existing skills. **Automate me** drafts or revises the user personal `-mode` skill.

## Lessons

Review the current conversation for recurring, evidence-backed lessons. A one-off or an issue already covered by guidance the agent ignored does not justify a new rule.

Use the conversation context, an exposed history tool for this chat, or an exact supplied transcript path. If raw history is unavailable, use a scoped digest and disclose the evidence limit. Do not select a guessed newest transcript.

Consider the [judgment](references/judgment-reviewer.md), [tooling](references/tooling-reviewer.md), and [divergent](references/divergent-reviewer.md) lenses. Apply the task-wide [efficiency budget](../../docs/efficiency.md). Use a bounded independent reviewer when justified or explicitly requested; otherwise review directly and disclose missing independence. Give delegates the transcript or digest and relevant lens, using supported roles and inherited models by default.

Synthesize Accepted / Rejected / Backlog findings using the criteria in the [synthesizer brief](references/synthesizer.md). Spot-check citations. Prefer a correction to an existing skill over creating a new skill; prefer a structural check when it can enforce the property reliably.

Show concrete proposed edits and their destinations before requesting any approval that is still needed. Honor existing authorization. Apply only changes within the user's scope. File backlog items externally only when explicitly authorized.

Edit maintained source, never an installed cache. Use an available skill creator for substantive skill changes, or edit directly when none exists. Validate frontmatter and local links, inspect the resulting instructions, and exercise realistic requests when behavior changes.

Report edits applied, evidence, deferred findings, and remaining limits. Do not push or open a PR unless requested.

## Automate me

A guided flow for turning the user's working conventions into a skill agents will follow. The output is one `-mode` skill tailored to them (e.g. `jay-mode`, `priya-mode`).

This skill orchestrates three others: an inline mining pass (see step 1), an available skill creator (authoring), and the unslop pass in technical-writing (prose discipline). It sequences them. It doesn't replace them.

### Flow

#### 0. Check for an existing skill

Find existing mode skills through the available catalog or a skill directory supplied by the host. If one exists, confirm intent through an available question tool or plain text (unless they already said "update my skill" or similar):

- Update the existing skill (default for repeat runs)
- Start fresh (rare, ask why before doing it)

Update mode changes the rest of the flow:
- Step 1 mines only history since the skill was last edited (`git log -1 --format=%cI <path>`).
- Step 2 asks what's changed or missing, not what to capture from zero.
- Step 4 edits the existing file in place. Preserve sections the user hasn't contradicted. Revise ones with new evidence. Add new sections only for genuinely new rules.

#### 1. Mine their history

Use an exposed history tool for the requested workspace and time window, or exact transcript paths supplied by the user or session. If history is unavailable, collect the working preferences directly from the user. Do not search guessed transcript directories or unrelated chats.

Survey recent agent conversations within that scope for recurring patterns. Run multiple parallel subagents across slices of history (e.g. last 2-4 weeks, split into independent slices within the remaining worker budget). Inherit the parent model by default; use model or reasoning overrides only when the current delegation tool supports them. Each slice mining subagent reads transcripts from the workspace-scoped path the parent provides, looks for the signals below, and returns a short structured list of patterns it saw with evidence pointers. Default signals worth hunting:

- Response preferences (length, tone, format, "dumb it down" corrections)
- Delegation habits (subagents, models, specialized workflows, parallelism)
- Verification posture (what "done" means, unit tests vs live repro, reviewers)
- Code and prose discipline (style, principles cited, lint/format tools)
- Process conventions (worktrees, commits, PRs, review/merge tooling)
- Meta preferences (fixing skills mid-task, proposing new ones)

Cross-check across slices before elevating a signal. Patterns seen in 2+ slices are high-confidence. Lone signals are weak and usually get dropped.

#### 2. Ask the user directly

Mining misses intent that hasn't come up yet. Use an available question tool or ask concise questions in plain text.

Shape: one or two questions with 4-6 options each, multiple selections for category questions only when the tool supports them. Start broad ("Which areas matter most?"), then follow up on selected areas with specific options. After the structured rounds, one free-form chat question catches anything the options missed.

Don't dump 20 questions.

#### 3. Cluster findings

Group the combined signals into sections. Common ones (use only what applies):

- **Response style**: length, tone, format.
- **Autonomy**: how much to do without asking, MCP tool use.
- **Understand first**: which skills to reach for when scoping or investigating a change.
- **Subagents**: default, parallelism, model-to-task, specialized workflows.
- **Prose / code discipline**: principles, lint tools, style guides.
- **Review and verify**: repro posture, verification skills, live-testing tools.
- **Process**: git worktrees, commits, PRs, review/merge tooling.
- **Skills**: skill-authoring habits, fix-the-skill-first, proposing new skills.

The **jimmy** skill shows the shape. Read it for granularity. Don't copy its content. The user's rules are not the same as jimmy's.

#### 4. Draft the skill

Use an available skill creator skill to author the skill. Placement:

- Path: preserve the existing destination when updating. For a new skill, use the current host's discoverable project or personal skill directory, according to the user's request.
- Handle: the user's first name or chosen identifier.
- Frontmatter `description`: trigger on their name + `/<handle>-mode` + "work in their style", not on generic keywords like "write code" or "review PR".
- Frontmatter formatting: follow an available skill creator's YAML rules. Keep `description` as one YAML scalar. Quote it or use `description: >-` with indented continuation lines when punctuation or wrapping requires it.
- Frontmatter `disable-model-invocation: true` by default. Opt out only if the user explicitly wants their mode to apply on every turn.

#### 5. Iterate on prose

Apply the unslop pass in technical-writing and an available skill creator's writing guidelines to every line.

Show the draft to the user and take feedback. Expect multiple iterations. Cut ruthlessly. A mode skill is not a manual.

#### 6. Land it

Work in a worktree off main. Commit and open a PR. Don't push to main directly.

### Guardrails

- **Don't overfit to one conversation.** A preference stated once and contradicted another time is noise. Require multiple instances before codifying it.
- **Don't be clever.** Restating other skills' contents, inventing metaphors, or writing "poetic" prose for an agent reader is cost without benefit. Keep it operational.
- **Reference, don't inline.** Other skills the user relies on should appear as path references, not pasted excerpts. Same for any principle docs they maintain elsewhere.
- **Keep sections minimal.** Only add a section if the user has a specific, non-default rule there. "Communicate clearly" is not a section. "Short paragraphs. Tables when comparing options. Bullets only when items are genuinely parallel." is.
- **Name conventions generic.** Use "the user" or "the human" in imperatives, not the author's first name.
- **Don't force symmetry.** If a user has no process rules worth writing down, skip the Process section entirely.

### Evaluation

A `-mode` skill is subjective output. A an available skill creator-style test/iterate benchmark loop isn't useful here. Vibe-check with the user: does it read like them? Did it miss anything? Then ship.

Run a description-optimization loop only if the skill's trigger accuracy turns out to be a problem in practice.

### When not to use

- User wants a task-specific skill (not working conventions): an available skill creator alone, no mining required.
- User wants to capture one narrow workflow (e.g. "how I write commit messages"). That's a regular skill, not a mode skill.
