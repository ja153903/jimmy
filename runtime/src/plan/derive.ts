import { dependencyIndex, topologicalWaves } from "./graph.ts"
import type { Plan, Unit, UnitId } from "./schema.ts"

// Derived properties from docs/plan.md. Call only on a plan that passed
// validation; a cyclic graph has no waves.

export type ReviewTier = "fast" | "deep"
export type MergeMode = "auto" | "operator"

export type DerivedUnit = {
  readonly id: UnitId
  readonly wave: number
  readonly reviewTier: ReviewTier
  readonly liveRequired: boolean
  readonly merge: MergeMode
}

export const reviewTier = (unit: Unit): ReviewTier => (unit.risk.length === 0 ? "fast" : "deep")

// Stack mode: each unit's branch, and the branch its PR targets: its one
// dependency's branch, or the plan's base for a root.
export const unitBranch = (plan: Plan, id: UnitId): string => `jimmy/${plan.id}/${id}`

export const parentBranch = (plan: Plan, unit: Unit): string => {
  const [dependency] = unit.depends_on
  return dependency === undefined ? plan.target.base : unitBranch(plan, dependency)
}

export const mergeMode = (unit: Unit): MergeMode => (unit.risk.length === 0 && !unit.interaction ? "auto" : "operator")

export type Derivation =
  | { readonly kind: "derived"; readonly units: ReadonlyArray<DerivedUnit> }
  | { readonly kind: "cyclic" }

export const derivePlan = (plan: Plan): Derivation => {
  const waves = topologicalWaves(dependencyIndex(plan.units))
  if (waves.kind === "cyclic") return { kind: "cyclic" }
  return {
    kind: "derived",
    units: waves.levels.flatMap((ids, wave) =>
      plan.units
        .filter((unit) => ids.includes(unit.id))
        .map((unit) => ({
          id: unit.id,
          wave,
          reviewTier: reviewTier(unit),
          liveRequired: unit.interaction,
          merge: mergeMode(unit)
        }))
    )
  }
}
