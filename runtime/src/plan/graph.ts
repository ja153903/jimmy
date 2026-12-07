import type { Unit, UnitId } from "./schema.ts"

// Dependency graph helpers. Every traversal tracks visited nodes, so a cyclic
// or dangling graph terminates; rule 2 reports those defects separately.

export type DependencyIndex = ReadonlyMap<UnitId, ReadonlyArray<UnitId>>

export const dependencyIndex = (units: ReadonlyArray<Unit>): DependencyIndex =>
  new Map(units.map((unit) => [unit.id, unit.depends_on]))

export const reachableFrom = (index: DependencyIndex, start: UnitId): ReadonlySet<UnitId> => {
  const visited = new Set<UnitId>()
  const pending = [...(index.get(start) ?? [])]
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (visited.has(next)) continue
    visited.add(next)
    pending.push(...(index.get(next) ?? []))
  }
  return visited
}

export type Waves =
  | { readonly kind: "acyclic"; readonly levels: ReadonlyArray<ReadonlyArray<UnitId>> }
  | { readonly kind: "cyclic"; readonly stuck: ReadonlyArray<UnitId> }

// Kahn's algorithm by levels: wave 0 has no dependencies inside the plan.
export const topologicalWaves = (index: DependencyIndex): Waves => {
  const placed = new Set<UnitId>()
  const levels: Array<ReadonlyArray<UnitId>> = []
  for (;;) {
    const ready = [...index.entries()]
      .filter(([id, deps]) => !placed.has(id) && deps.every((dep) => placed.has(dep) || !index.has(dep)))
      .map(([id]) => id)
    if (ready.length === 0) break
    for (const id of ready) placed.add(id)
    levels.push(ready)
  }
  const stuck = [...index.keys()].filter((id) => !placed.has(id))
  return stuck.length === 0 ? { kind: "acyclic", levels } : { kind: "cyclic", stuck }
}
