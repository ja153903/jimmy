import { Schema } from "effect"

// The plan.yaml format from docs/plan.md, decoded at the boundary.

export const UnitId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9_-]*$/)),
  Schema.brand("UnitId")
)
export type UnitId = typeof UnitId.Type

export const ScenarioId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^S[1-9][0-9]*$/)),
  Schema.brand("ScenarioId")
)
export type ScenarioId = typeof ScenarioId.Type

export const RISKS = [
  "retries",
  "identity",
  "ownership",
  "cancellation",
  "permissions",
  "migrations",
  "shared-state",
  "test-weakening"
] as const
export const Risk = Schema.Literals(RISKS)
export type Risk = typeof Risk.Type

export const UnitKind = Schema.Literals(["interface", "refactor", "feature", "fix", "enabling"])
export type UnitKind = typeof UnitKind.Type

export const CheckKind = Schema.Literals(["unit", "live", "perf", "repo"])
export type CheckKind = typeof CheckKind.Type

const Slug = Schema.String.pipe(Schema.check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)))

export const PlanId = Slug
export type PlanId = typeof PlanId.Type

// Approval fields stay raw text here. Whether they form a complete approval is
// rule 1's question, so a partial approval is reported with every other failure.
const ApprovalText = Schema.optionalKey(Schema.NullOr(Schema.String))

export const Check = Schema.Struct({
  kind: CheckKind,
  run: Schema.NonEmptyString,
  cwd: Schema.NonEmptyString
})
export type Check = typeof Check.Type

export const Unit = Schema.Struct({
  id: UnitId,
  title: Schema.NonEmptyString,
  kind: UnitKind,
  depends_on: Schema.Array(UnitId),
  writes: Schema.NonEmptyArray(Schema.String),
  covers: Schema.Array(ScenarioId),
  risk: Schema.Array(Risk),
  interaction: Schema.Boolean,
  verify: Schema.NonEmptyArray(Check)
})
export type Unit = typeof Unit.Type

export const Plan = Schema.Struct({
  version: Schema.Literal(1),
  id: PlanId,
  revision: Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(1))),
  spec: Schema.Struct({
    path: Schema.NonEmptyString,
    sha256: ApprovalText,
    approved_by: ApprovalText,
    approved_at: ApprovalText
  }),
  target: Schema.Struct({
    repo: Schema.NonEmptyString,
    base: Schema.NonEmptyString,
    // CI check runs, by GitHub's "workflow / job" name, that must pass at
    // head. Required so the planner decides; an empty list is a stated choice.
    required_checks: Schema.Array(Schema.NonEmptyString)
  }),
  scenarios: Schema.Record(ScenarioId, Schema.NonEmptyString),
  units: Schema.NonEmptyArray(Unit)
})
export type Plan = typeof Plan.Type

export const decodePlan = Schema.decodeUnknownResult(Plan, {
  errors: "all",
  onExcessProperty: "error"
})
