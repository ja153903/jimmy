### Worktree and simulator cleanup

1. Snapshot and audit. Record `df -h /`. Take paths from `git worktree list --porcelain`, never hand-typed, since a hand-typed path can miss worktrees outside the repository directory ([Encode Lessons in Structure](../../jimmy/references/principles/encode-lessons-in-structure.md)). Set the base to the PR target (`origin/HEAD` unless PRs target another branch) and fetch it. For each worktree other than the main one, build one table row:

   | Column | Command |
   | --- | --- |
   | size | `du -sh <wt>` |
   | age | days since `git -C <wt> log -1 --format=%ct` |
   | merged | `git merge-base --is-ancestor <head> <base>` (misses squash merges, so PR state wins) |
   | dirty | `git -C <wt> status --porcelain`: tracked lines are `wip:N`, only `??` lines are `scratch:N`, none is `clean` |
   | PR | match the branch in `gh pr list --author @me --state all --json number,state,headRefName` (or `origin pr list`) |
   | last chat | newest transcript naming the path, only when the user supplied the transcript directory |

   Suggest a bucket in this order: `hold-wip` for `wip`, `hold-open-pr` for an open or draft PR, `verify-recent-chat` for a chat in the last four days, `safe` for merged with an old chat, else `review`. The transcript scan is slow, so background it.
2. The bucket is advice, not permission. The pinned and active chats are the real artifact ([Prove It Works](../../jimmy/references/principles/prove-it-works.md)). Get that set from the user or sidebar and cross-check every candidate. The audit has marked `safe` a worktree the user had pinned, so the pinned set wins.
3. Verify usage before deleting. For every `verify-recent-chat` row, or anything you doubt, fan subagents out to read the transcripts and report whether the chat is pinned or ongoing and which worktrees it touches ([Guard the Context Window](../../jimmy/references/principles/guard-the-context-window.md), transcripts are bulk). A pinned chat spawns arena and repro trees into sibling worktrees via background subagents, and those are in use even when their names never hit the sidebar. Use the exposed delegation tool and supported options, following the shared efficiency budget.
4. Pause on irreversible loss. `wip:N` is N tracked uncommitted edits. Show the diff and get a decision first, since removing a clean worktree is recoverable from its branch but uncommitted work is gone. `scratch:N` is untracked throwaway, safe to drop, but name the files. Per Autonomy, clean and merged and not-in-use proceeds. `wip` and in-use pause.
5. Prune the confirmed set. Per path, `git worktree remove --force <path>`. If the dir survives on ignored build artifacts, `rm -rf` it, then `git worktree prune`. Branch refs survive, so no commits are lost. Confirm with `df -h /` and re-list.
6. Simulators and other reclaimers. Simulators are usually the next-biggest win. `xcrun simctl --set testing delete all` (XCTestDevices clones), `xcrun simctl delete unavailable`, and `xcrun simctl runtime list` then `runtime delete <id>` for old runtimes. More when needed: Xcode `DerivedData` and `iOS DeviceSupport`, package caches (pnpm, uv, brew, yarn). Clear only caches the user has not said to keep.

This is the one playbook that deletes user state with no code review to catch a slip, so the gates above are the review.

**Reply:** `df -h /` before and after with space reclaimed, the worktrees pruned, and a one-line reason for each held back (in-use by which chat, or uncommitted work).
