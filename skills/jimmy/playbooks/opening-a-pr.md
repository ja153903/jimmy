### Opening a PR

Use this when PR delivery is within the user's scope. Follow the repository's contribution rules and current host tools. Inspect the actual diff, exclude unrelated changes, and complete required checks. Reuse valid [verification evidence](../../../docs/verification.md); do not rerun checks merely because this is a new phase.

Apply the shared [delivery requirements](../../../docs/review.md#delivery) to the final diff before pushing or publishing. Reuse the review and verification from implementation when they still cover that diff.

Write a concise title and description around the final problem, behavior, material tradeoffs, and observed validation. Use the repository template when present.

For a user-visible change, follow [visual proof](../../../docs/verification.md#visual-proof): capture and inspect it on the PR build before opening the PR, and keep the original outside `/tmp` for attachment. A UX PR opened on unit tests alone needs a second pass. When a later push changes the UI, replace the stale captures before reporting the PR updated.

Create the PR through an available forge tool or CLI and attach it when the host exposes an attachment tool.

Read the publication back before reporting it. Query the forge (for example `gh pr view <pr> --json url,state,isDraft,baseRefName,headRefName,headRefOid,title,body,comments`) and confirm the head SHA equals the tree your evidence covers, the base is the intended target, the draft state is what you meant, the body names the linked ticket when there is one, and any visual proof is attached. A create or push command's success message is not proof. Record the read-back in the evidence block's `Publication` line, and the attachment check in its `Visual proof` line. On a mismatch, fix it or report it; never report the intended state as the actual one. Repeat the read-back after every later push. Preserve user gates for publishing, merging, and [external actions](../../../docs/review.md#external-actions). If PR creation is unavailable, deliver the local diff and state the gap. Do not invent a PR link.
