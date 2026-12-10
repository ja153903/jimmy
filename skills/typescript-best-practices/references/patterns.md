# TypeScript patterns

Worked examples for the [TypeScript best practices](../SKILL.md) skill. Each one is copied from Jimmy's runtime in `runtime/src/`, which uses Effect 4. A short note after each says how the same rule reads in a Zod and React codebase. The rules are the point; the library is whatever the repository already uses.

## Discriminated unions

`runtime/src/plan/validate.ts` reads three optional approval fields from a plan. Instead of passing the three nullable strings on, it turns them into a union where each state carries only what is true of it:

```ts
export type Approval =
  | { readonly kind: "unapproved" }
  | { readonly kind: "approved"; readonly sha256: string; readonly approvedBy: string; readonly approvedAt: string }
  | { readonly kind: "partial"; readonly missing: ReadonlyArray<string> }
```

Code that holds an `approved` value reads `approvedAt` as a `string`. No reader checks for `undefined`.

The same rule applies inside a schema. In `runtime/src/gate/schema.ts`, a review finding marked `deferred` cannot decode without its follow-up link:

```ts
// A deferred finding cannot exist without its follow-up link.
export const Finding = Schema.Union([
  Schema.Struct({ summary: NonEmptyText, disposition: Schema.Literals(["fixed", "disproved", "open"]) }),
  Schema.Struct({ summary: NonEmptyText, disposition: Schema.Literal("deferred"), follow_up: NonEmptyText })
])
```

The shape to reject is the flat bag, where every field is optional and the reader guesses which ones go together. This pair is illustrative, not runtime code:

```ts
// Don't
type Receipt = { status: "applied" | "rejected"; orderedIds?: string[]; reason?: string }

// Do
type Receipt =
  | { readonly status: "applied"; readonly orderedIds: ReadonlyArray<string> }
  | { readonly status: "rejected"; readonly reason: string }
```

In-memory unions in the runtime use `kind`. Serialized ones keep the field name their format already has: ledger events use `type`, findings use `disposition`, and `gh` check entries use `__typename`. Default to one name and change it only to match a format on disk or on the wire.

Zod: `z.discriminatedUnion("status", [...])`.

## Exhaustiveness

Every switch over a union ends in a `never` assignment. `ciSummary` in `runtime/src/gate/rules.ts`:

```ts
export const ciSummary = (ci: CiState): CiSummary => {
  switch (ci.kind) {
    case "green":
    case "none":
      return ci.kind
    case "not-green":
      return ci.failed.length > 0 ? "failed" : ci.missing.length > 0 ? "missing" : "pending"
    default: {
      const exhaustive: never = ci
      return exhaustive
    }
  }
}
```

Add a fourth `CiState` variant and this stops compiling until it is handled. Returning the `never` value keeps the function's return type honest without a throw. A switch that returns nothing can assign and stop.

## Parse at the boundary

`runtime/src/plan/schema.ts` defines the plan format once, as a schema. The TypeScript type comes from it, so the two cannot drift:

```ts
export const Plan = Schema.Struct({
  version: Schema.Literal(1),
  id: Slug,
  // ...
  units: Schema.NonEmptyArray(Unit)
})
export type Plan = typeof Plan.Type

export const decodePlan = Schema.decodeUnknownResult(Plan, {
  errors: "all",
  onExcessProperty: "error"
})
```

The plan is a format Jimmy owns, so an unknown key is a mistake and decoding fails. The pull request JSON from `gh` belongs to another tool that adds fields over time, so `runtime/src/gate/schema.ts` decodes it tolerantly:

```ts
// gh adds fields over time; extra keys are ignored here, unlike in the block.
export const decodePullRequest = Schema.decodeUnknownResult(PullRequest, { errors: "all" })
```

`errors: "all"` collects every problem, so one report covers the whole file.

The edge turns a decode failure into a typed error and hands the core a `Plan`. From `runtime/src/plan/load.ts`:

```ts
export const parsePlanText = (text: string): Result.Result<Plan, ReadonlyArray<string>> => {
  const data = parseYamlData(text)
  if (Result.isFailure(data)) return Result.fail(data.failure)
  const decoded = decodePlan(data.success)
  return Result.isSuccess(decoded)
    ? Result.succeed(decoded.success)
    : Result.fail([SchemaIssue.makeFormatterDefault()(decoded.failure.issue)])
}
```

Nothing in `runtime/src/plan/validate.ts` checks whether `plan.units` exists or is empty. The schema already said it is a non-empty array.

Zod: `type Plan = z.infer<typeof Plan>`. `z.object({...}).strict()` rejects extra keys for owned formats; the default `z.object` strips them, which suits external payloads. Use `safeParse` at the edge and keep `parse` throws out of pure code.

## Brands, where a mix-up is real

A unit id, a scenario id, and a commit SHA are all strings, and they travel together through the gate. Branding them makes passing one where another belongs a compile error. The brand comes from the same schema that checks the pattern, so no `as` is needed. From `runtime/src/gate/schema.ts`:

```ts
export const Sha = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/)),
  Schema.brand("Sha")
)
export type Sha = typeof Sha.Type
```

The runtime leaves everything else plain: check commands, file paths, titles, and branch names are `string`. Brand a value when you can name the mix-up it prevents.

Zod: `z.string().regex(/.../).brand<"Sha">()`.

## Sound narrowing

`runtime/src/run/reconcile.ts` filters ledger events by type. The predicate's claim is exactly the check it makes, so later code reads variant fields with no `!` or `as`:

```ts
type Of<T extends LedgerEvent["type"]> = Extract<LedgerEvent, { type: T }>
type IndexedOf<T extends LedgerEvent["type"]> = { readonly event: Of<T>; readonly index: number }

const isType =
  <T extends LedgerEvent["type"]>(type: T) =>
  (entry: Indexed): entry is IndexedOf<T> =>
    entry.event.type === type

const all = <T extends LedgerEvent["type"]>(events: ReadonlyArray<Indexed>, type: T): ReadonlyArray<IndexedOf<T>> =>
  events.filter(isType(type))
```

A predicate over `unknown` is acceptable when it verifies every part of its claim. `isRecord` in `runtime/src/run/agent.ts` claims only "a non-array object", and checks exactly that:

```ts
const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
```

The predicate to reject checks one field and claims a whole payload:

```ts
// Don't: checks `id`, claims every field of Payload
function isPayload(x: unknown): x is Payload {
  return typeof x === "object" && x !== null && "id" in x
}
```

If you need a whole shape, write a schema.

## `satisfies` on literals

`observeReviewDiff` in `runtime/src/gate/observe.ts` builds each `ReviewDiff` variant inline. `satisfies` checks each literal against the union and keeps the `kind` literal narrow:

```ts
export const observeReviewDiff = (cwd: string, range: string) =>
  Effect.gen(function* () {
    if (!isReviewRange(range)) return { kind: "malformed" } satisfies ReviewDiff
    const [from = "", to = ""] = range.split("..")
    if (!(yield* allPresent(cwd, [from, to]))) {
      return { kind: "unavailable", reason: "its commits are not in the local repository" } satisfies ReviewDiff
    }
    return { kind: "observed", patchId: yield* patchId(cwd, from, to) } satisfies ReviewDiff
  })
```

A typo in `kind` or a missing `reason` fails here, at the literal, instead of somewhere downstream. Note `[from = "", to = ""]`: under `noUncheckedIndexedAccess` a destructured element may be `undefined`, and a default handles it without `!`.

## Typed errors at the edge

Each edge failure is its own tagged class. From `runtime/src/plan/load.ts`:

```ts
export class PlanMalformed extends Data.TaggedError("PlanMalformed")<{
  readonly path: string
  readonly issues: ReadonlyArray<string>
}> {}
```

The CLI handles them by tag in one place, and the compiler knows which tags each command can raise. From `runtime/src/cli.ts`:

```ts
Effect.catchTags({
  PlanUnreadable: (error) => reportError(`cannot read ${error.path}: ${error.reason}`),
  PlanMalformed: (error) => reportError([`${error.path} is not a valid plan:`, ...error.issues].join("\n")),
  ProcessFailed: (error) => reportError(`${error.command} failed: ${error.reason}`),
  ForgeMalformed: (error) => reportError(`gh returned an unexpected pull request: ${error.reason}`),
  CommitsUnavailable: (error) => reportError(`cannot observe the PR's commits: ${error.reason}`)
})
```

A missing spec file is not one of these. `readSpecFile` returns it as data (`{ kind: "unreadable", reason }`), because the validator reports it alongside every other rule failure. Decide which failures stop the program and which are findings, and type them differently.

Without Effect: return a discriminated `Result` from the edge function, or throw one error class per failure and narrow with `instanceof` at the top level.

## Composition

Keep the core pure and the edge thin. The gate is split in two. `runtime/src/gate/rules.ts` opens with:

```ts
// The merge gate from docs/attestation.md as a pure function over what the
// runtime observed. Every rule runs, so one report lists every failure.
```

and `runtime/src/gate/run.ts` with:

```ts
// Reads the plan, the PR, and git in the current directory, then applies the
// gate. Observation happens here; every decision is in rules.ts.
```

`runGate` reads, decodes, and observes, then calls `checkGate` once with plain readonly data. Rules are short named functions composed with spreads and pipelines, such as `checkReview` in `runtime/src/gate/rules.ts`:

```ts
return [
  ...(review.verdict === "pass" ? [] : [fail(5, `review verdict is ${review.verdict}`)]),
  ...checkReviewedDiff(input),
  ...review.findings
    .filter((finding) => finding.disposition === "open")
    .map((finding) => fail(5, `finding is open: ${finding.summary}`)),
  ...(deep && review.tier !== "deep" ? [fail(5, `${unit.id} has risk, so it needs a deep review, not ${review.tier}`)] : [])
]
```

`runtime/test/gate-rules.test.ts` tests these rules by calling them with values. No process, file, or mock is involved.

React: the hook is the edge. It owns state, sensors, effects, and dependency arrays, and calls pure helpers such as `reorder(items: ReadonlyArray<Item>, from: number, to: number)` that tests call directly. Extracting a helper must not change what the hook depends on or when it mounts.

## Real tests

`runtime/test/run-tick.test.ts` runs real ticks of `jimmy run` against real git repositories and the real sandbox. Only `claude` and `gh` are stubs, because one is a paid model and the other is a network service:

```ts
// Runs real ticks of `jimmy run` against real git repositories and the real
// sandbox runtime. claude and gh are stubs: claude records its argv and
// environment and answers per role; gh keeps PRs in a JSON file.
```

Mock at the outermost boundary you cannot run, and run everything inside it for real.
