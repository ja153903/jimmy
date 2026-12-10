### Session continuity

Work outlives a session. A break, a model switch, compaction, or a fresh session on another host all drop what the agent held in its head. This playbook gets that back cheaply and leaves it behind safely. It has three modes that share one resume capsule:

- **Pickup.** The user points at a PR, issue, branch, plan, or one named prior session and wants to continue it.
- **Recall.** The user asks to rebuild context across a time window with no single artifact to start from ("catch me up on X from last week").
- **Pause.** The user explicitly asks you to stop and leave a checkpoint.

"Keep going", "going to bed, keep going", and "don't stop" are not pauses. Keep working.

Whether the user resumes the same thread (host `/resume`, a compaction summary) or starts fresh pointed at an artifact, the same rule holds: what the old context says is a claim, and live state settles it.

#### Where the truth lives

Read sources in this order and stop once the capsule is complete. Earlier sources win when they disagree.

1. Live git and forge state: `git status`, `git log`, branch and `HEAD`, the diff against the base, PR body, review threads, CI checks.
2. Jimmy runtime state when a plan is running: `plan.yaml` and `ledger.jsonl` (see [where things live](../../../docs/runtime-guide.md#where-things-live)). Read the ledger. Never edit it; the runtime owns it.
3. The linked issue or external project state, through tools the host exposes.
4. Host persistent memory. Treat each note as a dated hint and check it against items 1 to 3.
5. Session history, only through a history tool the host exposes or a path the user gave you. Read a session's summary or final result first. Open the full transcript only when a specific decision or failure turns on exactly what ran. Do not guess transcript locations from workspace names. If no history is available, say so and work from the other sources.

Prior chats are worth reading for what durable artifacts miss: rejected approaches, operator boundaries, and why a draft was left the way it is. Everything else is already in git, the PR, or the ledger.

#### The resume capsule

Pickup builds it, Recall leads with it, Pause writes it. Five short fields, grounded in live state, with no transcript dumps:

1. **Target and live state.** Repo, branch, `HEAD` SHA, linked PR, issue, or plan, and one status tag: `[merged #N]`, `[open PR #N]`, `[draft #N]`, `[in flight <branch>]`, `[blocked]`, or `[wip]`.
2. **Settled decisions and boundaries.** Approaches the operator rejected, so nobody proposes them again, and constraints such as code they asked you to keep.
3. **Verified and unverified.** Checks that passed at the current `HEAD`, with the command. Anything run at an older `HEAD`, or claimed without a recorded command, is unverified.
4. **Waiting calls and blockers.** Human decisions or external dependencies, each with options and a recommended default.
5. **First next action.** One concrete step, plus the files or artifacts to open.

When an older summary or memory note disagrees with live state (trunk moved, the PR closed or was force-pushed, CI went red), put the disagreement in the capsule and act on live state.

#### Pickup

1. Read the sources above for the named target. A single linked PR or issue usually needs only items 1 to 4, plus at most the linked session's summary when intent or a rejected option is unclear. Do not fan out across other chats.
2. Build the capsule. Carry every boundary and rejected approach forward.
3. Reuse verification that ran at the unchanged `HEAD` instead of repeating it, per [evidence records](../../../docs/verification.md#evidence-records). Mark the rest as needing verification before delivery.
4. Name the resume point and hand the remaining work to the matching Jimmy playbook. Pickup ends there.

**Reply:** the capsule, what you inherited versus redid (ideally nothing redone), any stale claim you overrode, and the playbook you routed to.

#### Recall

1. Lock the scope and state it back: the window (default the last 7 days), the topic, and the workspace (default the active one; read another project's history only when asked). Do not quietly shrink "all" into "recent N".
2. Read session history through exposed tools only. Search for the topic, then read summaries of the matching sessions. Fan out to parallel readers only when the matching corpus is too large to read directly, and give them a cap under the shared [budget](../../../docs/efficiency.md). Wide sweeps are expensive, so keep them for requests that are really about the whole window.
3. Check every PR, branch, and issue the history surfaces against live state.
4. Run [why](../../why/SKILL.md)'s broader shared-record sweep (team chat, docs, error tracking) only when the user asks for team or production history, or live state shows a regression nothing in the history explains.
5. Write the brief. Lead with the capsule for the topic as a whole. Then one line per thread with exactly one status tag, then at most five recurring problems (including fixes that shipped and were reverted), then the single next move. Stay on the topic; an adjacent thread goes in only if it blocks this one. Cite sessions by id and other findings by source, and strip private context before any public output.

Turning patterns across sessions into skill or workflow edits is [reflect](../../reflect/SKILL.md), not Recall. Deep "why was it built this way" archaeology is [why](../../why/SKILL.md).

**Reply:** the brief.

#### Pause

Only on an explicit request.

1. Stop at a safe boundary. Finish the current atomic step or back it out, start nothing new, and cancel nested subagents.
2. Save uncommitted edits in one `wip:` commit on the current branch. If the tree is broken, say so in one line of the commit body. Push only when the branch already has a remote or a draft PR, or the host is ephemeral and pushing is authorized.
3. Write the capsule somewhere that survives the session: the host's persistent agent store or the active plan directory, else `${XDG_STATE_HOME:-~/.local/state}/jimmy/checkpoints/<repo>-<branch>.md` (replace `/` in the branch name with `-`, and create the directory first), else a gitignored file in the workspace. Never only `/tmp` on an ephemeral host. Also put it in the `wip:` commit body. If a decision log exists, point to it instead of copying it. An owned draft PR body is fine when that PR is already the handoff.
4. Leave everything else alone. Do not open a PR, flip draft or ready state, comment on a PR or issue, or touch `ledger.jsonl` without explicit authorization.

**Reply:** where you stopped, the commits you made and whether the tree is clean, the capsule's path, and the first action on resume. This is a pause, not a final report.
