# Steer with principle names

Jimmy has seven principles about the shape of code and design. Each one is short enough to name in chat and sharp enough to change a concrete decision. Jimmy applies Functional Composition whenever it writes or reshapes code. The other six load from the playbook or skill where their decision comes up, and you can call any of them by name.

## Steering in practice

Say the agent wrapped an existing client in a new service that does the same thing:

```text
minimize reader load. show me the caller code with and without the wrapper before keeping it.
```

Say a one-line bug fix has grown into a four-PR stack:

```text
smallest shippable change. what's the failing entry point, and what's the fix that ships alone?
```

Say a handler checks the same field in three places:

```text
boundary and type discipline. parse it once at the edge and pass the typed value.
```

Each phrase works because the rule behind it has a test the agent can run. The agent should say which decision the rule changed. A principle named with no change behind it means the agent cited the rule without applying it.

## The seven, briefly

- [Functional Composition](../../skills/jimmy/references/principles/functional-composition.md) builds behavior from small pure functions composed into pipelines, with effects at the edges and entry points as short orchestrators.
- [Minimize Reader Load](../../skills/jimmy/references/principles/minimize-reader-load.md) cuts the hops and hidden state a reader has to track, and keeps a new abstraction only if it makes real callers simpler.
- [Smallest Shippable Change](../../skills/jimmy/references/principles/smallest-shippable-change.md) ships the least change that fixes the observed problem and lands alone, and keeps deletion inside the boundary you drew.
- [Boundary and Type Discipline](../../skills/jimmy/references/principles/boundary-and-type-discipline.md) parses untrusted data once at the edge into a type that cannot hold a bad state, and trusts it inside.
- [Model the Domain](../../skills/jimmy/references/principles/model-the-domain.md) puts a repeated rule in one structure, so a new case adds a row instead of a branch.
- [Make Operations Idempotent](../../skills/jimmy/references/principles/make-operations-idempotent.md) makes a retried or interrupted step reach the same end state.
- [Build the Lever](../../skills/jimmy/references/principles/build-the-lever.md) writes the script that does or proves non-trivial work, so a reviewer can rerun it.

## Where the process rules live

How Jimmy proves a change, spends context, asks you questions, and plans PRs is not a principle. Those rules are steps in the docs that own them: [verification](../verification.md) for proof and behavior-level tests, [efficiency](../efficiency.md) for context, delegation, and design sketches, the [router](../../skills/jimmy/SKILL.md#working-with-the-user) for when to ask you and when to rethink after two failed fixes, the [plan format](../plan.md#writing-a-plan) for splitting work into units, and [`/correct`](../../skills/correct/SKILL.md) for turning a repeated correction into a check. Steer with plain words for those, such as "verify the real export".

A new principle earns a place only if it has a test that can fail and changes a code or design decision no existing doc already covers. A slogan with no test, or a restatement of a process doc, does not.

Next: [Make it yours](./09-make-it-yours.md).
