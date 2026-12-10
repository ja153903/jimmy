### Prototype

A prototype answers a question that is cheaper to settle by building something than by debating it. The output is a decision, or an experimental slice the operator can try. It is not the finished feature.

First, name the open question: which layout, which interaction, which timing, or whether an experimental control earns its place. If the design is already decided, there is nothing to prototype. Use [Feature](feature.md) or [Bug fix](bug-fix.md) instead.

Then pick the mode. The word "prototype" covers both, so choose from the request and the code, not the word.

**Throwaway variants.** Use this when the question is about shape and two or three alternatives are cheap to make, such as two chart layouts or two spacing options for a list.

1. Build two or three labeled variants in a scratch directory or a short script, apart from production source. Use the lightest tool that renders the idea. Speed matters more than code quality here, and tests are not needed. When the design space has no precedent, see [Exhaust the Design Space](../references/principles/exhaust-the-design-space.md).
2. Look at each result. Capture a screenshot or rendered image for a visual question, or the printed output or timing for a behavioral one, then open the capture and confirm it shows what you meant. A blank or clipped render settles nothing.
3. Present the variants side by side with their tradeoffs and your pick. Keep the captures somewhere that outlives `/tmp`, so the operator can still see them after the session ends.
4. Hand the chosen direction to Feature for the real build. Say plainly that the variant code is throwaway.

**Flag-gated in-app slice.** Use this when the operator wants to try a new feature inside an existing app, such as a new control on a live view. A disconnected scratch app would not answer that question, because the point is how the feature behaves among the real surfaces.

1. Check that nothing in the codebase already does this, including adjacent features that cover part of it. Report any overlap before building. This is persisted code, so resolve the [repository contract](../../../docs/repository-fit.md) first.
2. Build the smallest vertical slice behind a feature flag that is off by default. Reuse the app's existing primitives and patterns. With the flag off, the app should behave exactly as before.
3. Verify with the app's own checks and with [visual proof](../../../docs/verification.md#visual-proof) of the interaction, flag off and flag on.
4. Deliver as a draft PR through [Opening a PR](opening-a-pr.md), or as a local branch when PR delivery is out of scope. Label it experimental.

You are done when the operator can make the decision, or try the slice, from what you hand back.

**Reply:** the question, the mode, what you built (variants or slice), the evidence with where it is saved, tradeoffs, your recommendation, and the scratch path or branch. For variants, say the code is throwaway. For a slice, name the flag and anything left unverified.
