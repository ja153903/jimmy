---
name: technical-writing
description: "Jimmy's writing standard for PR descriptions, commit messages, review comments, team updates, issues, specs, and repo docs, with an unslop pass that strips AI tells. Use for /technical-writing or when another skill routes prose through it."
disable-model-invocation: true
---

# Technical writing

Write so a teammate reads it once and knows what changed and what to do. It is done when every sentence carries a fact, a decision, or an action, and it still sounds like a person wrote it.

## Core rules

- Lead with the outcome or proposal, in one or two sentences. Context follows.
- Name the real thing. Copy file, flag, command, metric, and symbol names from the source of truth. A summary of six configured metrics hides which six.
- Show how the parts connect. When a spec touches several components, show rough code at the real call sites so the reader doesn't have to ask.
- Use active voice and everyday words. "The loader parses the file", not "the file is parsed".
- Mix sentence lengths. Ten seven-word sentences in a row read as machine output.
- Match the destination. Before drafting an announcement or a doc, read one recent example there and follow its shape. A repo's PR template or a host's AI-disclosure rule wins over this skill.
- Keep standalone text standalone. Before text leaves the team or goes public, strip private links, internal IDs, session URLs, and context the reader can't see.

## Formatting

Headings use sentence case, state the point, and carry no emojis. Default to short paragraphs. Use bullets only for parallel items and numbers only for steps. Don't pack nested stats and parentheticals into chat bullets. Give each number a plain sentence or a table row.

## Artifact shapes

| Artifact | Shape |
| --- | --- |
| PR description, commit message | Problem, change, tradeoffs, and how it was verified. Readable in under a minute. Link logs and tables instead of pasting them. |
| PR review comment | Peer prose: the concrete failure, why it matters, and a suggested direction. Drop triage tags like `[P2]` unless the operator or repo asks for them. |
| Announcement, status update | The shape of the channel's last post, with exact feature and metric names. |
| Issue, short spec | The problem first, then how the pieces connect. Safe to read in public. |
| Long-form doc | One mode per page, from the list below. |

The four modes for a README, guide, or reference page:

- Tutorial. The reader learns by building something and sees a result at each step.
- How-to. Steps to a goal, for a reader who already knows the basics.
- Reference. Dry, complete facts laid out like the thing they describe.
- Explanation. The why, with history, constraints, and tradeoffs.

Split a page that mixes modes and link the parts.

## Cut AI tells (unslop)

Run this pass before a draft ships. Rewrite what it catches and keep the meaning. Stop when the text reads like a colleague wrote it. Fixing a tell by making the prose choppy is its own failure.

- Filler. "In order to" is "to". "Due to the fact that" is "because". Delete "it is important to note that", stacked hedges, and generic closers.
- AI vocabulary. Crucial, delve, enhance, foster, pivotal, showcase, testament, underscore, leverage, utilize, "serves as". Use the plain word.
- Abstract-metaphor jargon. Substrate, wedge, vector, surface, scaffolding, paradigm, ratchet, flywheel, north star. Name the mechanism, such as "a limit that only goes down" for a ratchet.
- Rhetorical tells. "Not just X, but Y", forced groups of three, "-ing" tails like "ensuring reliability", aphorisms, and personified code ("the plan holds it"). Give each thing one name and keep it.
- Feelings instead of facts. "SQL you can read" names a feeling. "`.toSQL()` returns the exact string sent to the database" names the mechanism. A sentence that fits any project's docs says nothing about this one.
- Punctuation. No em dashes. Use a period or a comma. No mid-sentence colons. Straight quotes. Bold only what a reader scans for.
- Chatbot artifacts. "Great question!", "Certainly!", "I hope this helps!", "Let me know if...". Answer directly.
- Over-compression. Dropped articles, verbless fragments, and arrows. "Parser rejects bad date → exit 2" becomes "The parser rejects a bad date and exits with code 2."
