# Principle index

Open the file for a principle when the user steers by its name or a playbook's decision calls for it. Each file holds the test that tells you whether the rule changed the code. Cite a principle only beside the decision it changed.

| Name | Reach for it when |
| --- | --- |
| [Functional Composition](functional-composition.md) | Writing or reshaping any code. Pure steps in a pipeline, effects at the edges, thin entry points. Always on. |
| [Minimize Reader Load](minimize-reader-load.md) | A new layer, wrapper, or indirection is on the table. Keep it only if real callers read simpler. |
| [Smallest Shippable Change](smallest-shippable-change.md) | The fix or plan is growing. Ship the least change that solves the observed problem alone. |
| [Boundary and Type Discipline](boundary-and-type-discipline.md) | Untrusted input crosses into the code. Parse once at the edge into a type that rules out bad states. |
| [Model the Domain](model-the-domain.md) | One rule is checked in several branches. Move it into a single structure so a new case is a new row. |
| [Make Operations Idempotent](make-operations-idempotent.md) | A step can be retried or interrupted. A second run must land on the same end state. |
| [Build the Lever](build-the-lever.md) | Non-trivial work or proof is done by hand. Write the script so a reviewer can rerun it. |

Process rules, such as proof, context budgets, when to ask the user, and plan splitting, are not principles. They live in [verification](../../../../docs/verification.md), [efficiency](../../../../docs/efficiency.md), the [router](../../SKILL.md#working-with-the-user), and the [plan format](../../../../docs/plan.md#writing-a-plan).
