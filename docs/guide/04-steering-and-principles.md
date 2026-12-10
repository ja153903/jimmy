# Steering and principles

A run drifts. It wraps a client that didn't need wrapping, grows a one-line fix into a stack, or reports success off a build log. You don't need a paragraph to pull it back. One line usually does it.

## Steer by naming what went wrong

Say the thing you see, in plain words:

```text
i asked for a repro, not a fix. stop and show me the failing case.
```

```text
that's a build log. run the real export and show me the rows.
```

```text
you've tried two fixes. stop patching and tell me what both got wrong.
```

The last one isn't arbitrary. After two failed attempts at the same thing, Jimmy is meant to step back and propose another approach. Naming the rule speeds that up.

## Steer by principle name

For the shape of code, Jimmy has a short set of named principles. Each has a test the agent can run, so naming one changes a concrete decision rather than the tone of the reply.

| When you see | Say | Principle |
| --- | --- | --- |
| A new wrapper or layer that does what the old one did | "minimize reader load. show callers with and without it" | [Minimize Reader Load](../../skills/jimmy/references/principles/minimize-reader-load.md) |
| A small fix turning into a plan | "smallest shippable change. what ships alone?" | [Smallest Shippable Change](../../skills/jimmy/references/principles/smallest-shippable-change.md) |
| The same field checked in three places | "parse it once at the edge" | [Boundary and Type Discipline](../../skills/jimmy/references/principles/boundary-and-type-discipline.md) |
| A new case added as another `if` | "model the domain. make it a row" | [Model the Domain](../../skills/jimmy/references/principles/model-the-domain.md) |
| A retry that could double-write | "make it idempotent" | [Make Operations Idempotent](../../skills/jimmy/references/principles/make-operations-idempotent.md) |
| Proof done by hand that nobody can rerun | "build the lever. script it" | [Build the Lever](../../skills/jimmy/references/principles/build-the-lever.md) |

[Functional Composition](../../skills/jimmy/references/principles/functional-composition.md) is always on: small pure steps, effects at the edges, thin entry points. You only need to name it when a function has started doing everything.

Expect the reply to say which decision the principle changed. A principle cited with nothing different in the code was quoted, not applied. Push back on that.

## What isn't a principle

How Jimmy proves work, spends context, asks you questions, and splits plans are process rules. They live in [verification](../verification.md), [efficiency](../efficiency.md), and the [plan format](../plan.md). Steer those with plain words, like "verify the real artifact" or "one PR is enough".

A candidate principle earns a place only if it has a test that can fail and changes a decision no existing doc covers. A slogan doesn't.

Next: [Make it yours](05-make-it-yours.md).
