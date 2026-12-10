### Shipping

**Landing can't be undone, and it is the human's call. Land only the PRs you were told to land, only when evidence covers the live head, and believe the forge, not the command.**

A PR moves through three playbooks: [Opening a PR](opening-a-pr.md) publishes it, [Babysit](babysit.md) gets it to merge-ready, and this one lands it. Start here only on an explicit request to merge, land, or ship that PR, or for a verified `auto` plan unit once the runtime merges on its own. A request to implement, open, or babysit stops at merge-ready. Without that request, don't merge, mark a draft ready, enable auto-merge, or add a merge-queue label. Those are [external actions](../../../docs/review.md#external-actions) too.

GitHub is the forge, through `gh`.

1. **Gate the live head.** Read the PR's current `headRefOid` first. Every check below is about that SHA, not the one you remember.
   - **Plan-backed PR.** Run `jimmy gate <pr> --plan <plan.yaml>` in a checkout of the target repo, adding `--stack` for a stacked unit. It checks the [merge gate](../../../docs/attestation.md#gate) in code. Any nonzero exit is a hold. Report every failing rule and the limits it prints. Don't argue past it in prose.
   - **Ad-hoc PR, or no runtime.** Check the same things by hand with `gh pr view <pr> --json state,isDraft,baseRefName,headRefOid,mergeStateStatus,reviewDecision` and `gh pr checks <pr> --required`. The PR is `OPEN` and not a draft. Its base is trunk, or its parent branch in a stack. Each required check passed at this head. Read them one by one, because an aggregate rollup can hide a check that never reported or a stale cancelled run. `mergeStateStatus` is `CLEAN` or `HAS_HOOKS`. `UNKNOWN` means re-read, and `DIRTY` or `BEHIND` is work to do first. Review and proof follow [Independent review triggers](../../../docs/review.md#independent-review-triggers), [Delivery](../../../docs/review.md#delivery), and [Verification planning](../../../docs/verification.md#verification-planning). That means live or visual proof when the change affects interaction, not a live verifier on every docs or pure-logic PR.

   A required check that hasn't reported holds the PR, however green the rest looks and whoever approved. Name the missing check. Never add a CI bypass tag, skip hooks or signing, or approve your own human-gated review.

2. **Carry a review verdict only across a clean rebase.** A verdict covers one patch. After a rebase onto trunk, compare `git patch-id --verbatim` for the reviewed range with the same for the new range. If they match, the review carries over. Local checks and forge CI still run again at the new head. If the update hit a conflict, or changed any hunk, resolve it so both trunk's contract and the PR's still hold. Rerun the affected checks, get a focused review of the files that changed, and wait for green CI. An `ISSUES` verdict never carries.

3. **Use the repo's merge mechanism.** Don't assume a merge method. Check branch rules (`gh api repos/<owner>/<repo>/rules/branches/<trunk>`) for a merge queue, and `gh repo view --json squashMergeAllowed,mergeCommitAllowed,rebaseMergeAllowed` for allowed methods. With one method allowed, use it. With several, match what trunk's recent history shows. If that is still unclear, ask once.
   - **Merge queue.** Enqueue only when your authorization covers it and the repo lets agents do it. Otherwise stop at verified merge-ready and give the operator the exact command or button.
   - **Auto-merge.** Arm `--auto` only when asked to. It lands whatever head is ready, so the evidence must cover the current head and nothing more should be pushed.

4. **Land, then read it back.** Merge with `gh pr merge <pr>` and the method from step 3. Then run `gh pr view <pr> --json state,mergedAt,baseRefName,mergeCommit`. A PR has landed when `state` is `MERGED`, `mergedAt` is set, and `baseRefName` is trunk. Exit 0 isn't proof, because it also means "queued" or "auto-merge armed." In that case, report the real state and leave the branch alone while it waits.

5. **One PR is the default. Land a stack from the bottom, one at a time.** A single PR on trunk needs no stack bookkeeping. For a stack, the run is the contiguous set of PRs from the bottom that pass steps 1 and 2. The first one that fails is the ceiling, and nothing above it lands.
   - Never merge a PR whose base is still its parent's branch, because it merges into that branch, not trunk. Wait for the parent to read `MERGED`. Then move the successor onto trunk, retarget it with `gh pr edit <pr> --base <trunk>`, push with `--force-with-lease`, and gate it again at its new head. Its base is now trunk, so drop `--stack` from that gate run; `--stack` expects the parent's branch as the base and would hold. During landing, that is the only change you make to a branch or base. A merge lands whatever the branch holds at that moment.
   - Merged is not deployed. If the successor needs the parent live, for example a new endpoint, route, or schema, hold it. Land it once the parent's deploy is confirmed live, or once the successor sits behind a flag that is off by default. Report that hold by name.
   - Stop at the ceiling. Going further needs new evidence, so it is a fresh pass from step 1.

Shipping ends when the PR reads `MERGED`. Watching the rollout after that belongs to the repo's own runbook.

**Reply:** what landed, with the merge commit and the read-back that confirmed it. What holds and why: a failing gate rule, a missing check, a deploy dependency, or missing authorization. The evidence each landed PR rested on, including any carried verdict and its patch-id match. Keep any `static` label from the review.
