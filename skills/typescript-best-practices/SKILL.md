---
name: typescript-best-practices
description: TypeScript best practices. Use when reading or editing any .ts or .tsx file.
---

# TypeScript best practices

The goal is TypeScript where the compiler refuses the bugs we keep fixing by hand: a state with fields that cannot go together, external data trusted before it was checked, a field read through `!`, a new variant that no switch handles. This skill turns the [Boundary and Type Discipline](../jimmy/references/principles/boundary-and-type-discipline.md) and [Functional Composition](../jimmy/references/principles/functional-composition.md) principles into TypeScript. Read those for the reasoning; this page says what it looks like in code.

A change is done when a reviewer finds no `as` outside `as const`, no `any`, no non-null `!`, and no `@ts-ignore`; every value from outside the process passes one schema decode before use; every variant type is a discriminated union; and every switch over one ends in a `never` check.

## Precedence over simplification

Simplification guidance, from any source, aims at fewer lines and fewer layers. When it conflicts with this skill, this skill wins on type safety and loses on ceremony.

- **Keep** any construct that rules out an illegal state, an unchecked cast, or an ambiguous boundary: a discriminated union, a boundary decode, a brand that stops a real mix-up, a `never` check, a named step. Never trade one for an optional-field bag, a cast, or a `!` to save lines.
- **Cut** any type or wrapper that adds indirection and prevents no failure: a brand on a value nobody could confuse, a non-empty wrapper on a function that is already total, a nested utility type that hides the signature, a pass-through function. [Minimize Reader Load](../jimmy/references/principles/minimize-reader-load.md) and the [Smallest Shippable Change](../jimmy/references/principles/smallest-shippable-change.md) govern these.

## Let the compiler hold the mechanical rules

Prose is the weakest enforcement. Where a flag or lint rule can block a mistake, turn it on and stop reviewing for it.

| Mistake | Blocked by |
|---------|------------|
| Implicit `any`, unchecked `null` | `strict` |
| Reading `xs[i]` or `record[key]` as always present | `noUncheckedIndexedAccess` |
| `{ x?: T }` silently accepting `x: undefined` | `exactOptionalPropertyTypes` |
| Value imports used only as types | `verbatimModuleSyntax` |
| Enums, namespaces, parameter properties | `erasableSyntaxOnly` |
| Switch fallthrough, missing returns | `noFallthroughCasesInSwitch`, `noImplicitReturns` |
| Explicit `any` | `@typescript-eslint/no-explicit-any` |
| `as T` casts (allow `as const`) | `@typescript-eslint/consistent-type-assertions` with `assertionStyle: "never"` |
| Non-null `!` | `@typescript-eslint/no-non-null-assertion` |
| `@ts-ignore`, `@ts-expect-error` without a reason | `@typescript-eslint/ban-ts-comment` |
| Unhandled union member in a switch | `@typescript-eslint/switch-exhaustiveness-check` |
| Stray `console.log` in shipped code | `no-console` |

`runtime/tsconfig.json` sets the first five rows. It does not yet set the two switch flags and has no linter, so the remaining rows are still review items there. In a repository that already lints, add the rule instead of a comment. Do not add a linter as a side effect of an unrelated change.

## Rules that need judgment

No tool decides these. Each has a real example from `runtime/src/` in [TypeScript patterns](references/patterns.md).

- **Discriminated unions over optional-field bags.** If a field only makes sense in one state, put it in that state's variant. A bag like `{ action; prompt?; orderedIds? }` lets contradictory values compile and pushes `if (x.orderedIds)` checks onto every reader.
- **Parse once at the boundary.** CLI output, files, API responses, and stream events enter as `unknown` and pass one decode with the repository's existing schema library. Derive the type from the schema rather than writing a parallel interface. Reject extra keys in formats you own; tolerate them in another tool's output, which grows fields over time. Past the boundary, trust the type and drop defensive re-checks.
- **Narrow soundly.** Prefer a discriminant check, then `in`, `typeof`, or `instanceof`, then a type predicate. A predicate checks everything its return type claims. One that checks a single field and claims a whole payload is worse than `as`, because a safe-sounding name hides the hole.
- **Exhaustiveness.** Every switch over a union ends with a `default` arm that assigns the value to `never`, so adding a variant breaks the build at each place that must handle it.
- **`satisfies` for literals.** Check a returned or table literal against its type with `satisfies`. It keeps literal types and never widens or forces a value the way `as` does.
- **Brand only to stop a mix-up.** Brand ids and hashes that sit next to other strings of the same shape. Create the brand in the schema that validates it, never with `as`. Plain `string` and `number` are fine everywhere else.
- **Pure core, thin edge.** Decisions are pure functions over `readonly` data that tests call directly. The edge reads, decodes, calls the core, and writes. Edge errors are typed and handled where the program reports them. In React the hook is the edge: it owns state, effects, and dependency arrays, and calls pure helpers.
- **Exact contract types.** A prop or parameter type matches what callers pass and what the callee needs. Widening `string` to `ReactNode | null` "for flexibility" loses a guarantee and buys nothing.
- **Real tests.** Run the real thing where you can: real git repositories, real files, the real CLI. Stub only what cannot run locally, such as a network service or a paid model.

## What over-application looks like

Following this skill badly produces its own defects. Reject these in review as firmly as a cast.

- Brands on every primitive (`LineCount`, `DurationMs`) where no mix-up is plausible.
- Conditional and mapped types that take longer to read than the code they guard.
- A type predicate written to dodge the `as` ban that verifies less than it claims.
- Adding Effect or Zod to a repository that uses neither, or an interface written beside an existing schema.
- `if (!x.field)` checks deep in pure code after the boundary already decoded `x`.
- Cohesive logic split into one-line wrappers, or a hook extraction that changes dependency arrays or mount behavior.
