import { posix } from "node:path"
import { globSyntaxError, globsMayOverlap } from "./glob.ts"
import { dependencyIndex, reachableFrom, topologicalWaves } from "./graph.ts"
import type { Plan, Unit } from "./schema.ts"

// The validity rules from docs/plan.md as pure functions. Every rule runs and
// every failure is returned, so one report covers the whole plan.

export type RuleId = 1 | 2 | 3 | 4 | 5 | "spec-path" | "draft" | "stack"

export type RuleFailure = { readonly rule: RuleId; readonly message: string }

export type Mode = { readonly draft: boolean; readonly stack: boolean }

// The spec file as the edge observed it. Hashing happens at the edge; rules
// only compare.
export type SpecFile =
  | { readonly kind: "read"; readonly sha256: string }
  | { readonly kind: "unreadable"; readonly reason: string }

export type Approval =
  | { readonly kind: "unapproved" }
  | { readonly kind: "approved"; readonly sha256: string; readonly approvedBy: string; readonly approvedAt: string }
  | { readonly kind: "partial"; readonly missing: ReadonlyArray<string> }

const presentText = (value: string | null | undefined): string | undefined => {
  const trimmed = value?.trim()
  return trimmed === undefined || trimmed === "" ? undefined : trimmed
}

export const readApproval = (spec: Plan["spec"]): Approval => {
  const sha256 = presentText(spec.sha256)
  const approvedBy = presentText(spec.approved_by)
  const approvedAt = presentText(spec.approved_at)
  if (sha256 !== undefined && approvedBy !== undefined && approvedAt !== undefined) {
    return { kind: "approved", sha256, approvedBy, approvedAt }
  }
  if (sha256 === undefined && approvedBy === undefined && approvedAt === undefined) {
    return { kind: "unapproved" }
  }
  const fields: ReadonlyArray<[string, string | undefined]> = [
    ["sha256", sha256],
    ["approved_by", approvedBy],
    ["approved_at", approvedAt]
  ]
  return { kind: "partial", missing: fields.filter(([, value]) => value === undefined).map(([name]) => name) }
}

export const specPathError = (path: string): string | undefined => {
  if (posix.isAbsolute(path)) return "is absolute"
  const normalized = posix.normalize(path)
  if (normalized === ".." || normalized.startsWith("../")) return "leaves the plan's folder"
  return undefined
}

const SHA256 = /^[0-9a-f]{64}$/
const RFC3339 = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d+)?(?:Z|[+-](\d{2}):(\d{2}))$/

const daysInMonth = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate()

// Checks field ranges explicitly; Date.parse rolls 02-31 into March and
// accepts 24:00. A leap second (:60) is rejected, which only errs strict.
export const isRfc3339 = (text: string): boolean => {
  const match = RFC3339.exec(text)
  if (match === null) return false
  const field = (group: number): number => Number(match[group] ?? "0")
  const [year, month, day] = [field(1), field(2), field(3)]
  return (
    month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month) &&
    field(4) <= 23 && field(5) <= 59 && field(6) <= 59 && field(8) <= 23 && field(9) <= 59
  )
}

const fail = (rule: RuleId, message: string): RuleFailure => ({ rule, message })

const checkSpecPath = (plan: Plan, spec: SpecFile): ReadonlyArray<RuleFailure> => {
  const pathError = specPathError(plan.spec.path)
  if (pathError !== undefined) return [fail("spec-path", `spec.path ${plan.spec.path} ${pathError}`)]
  if (spec.kind === "unreadable") return [fail("spec-path", `spec ${plan.spec.path} cannot be read: ${spec.reason}`)]
  return []
}

const checkApprovedSpec = (plan: Plan, spec: SpecFile): ReadonlyArray<RuleFailure> => {
  const approval = readApproval(plan.spec)
  switch (approval.kind) {
    case "unapproved":
      return [fail(1, "spec is not approved: sha256, approved_by, and approved_at are empty")]
    case "partial":
      return [fail(1, `spec approval is incomplete: missing ${approval.missing.join(", ")}`)]
    case "approved": {
      const computed = spec.kind === "read" ? spec.sha256 : undefined
      return [
        ...(isRfc3339(approval.approvedAt) ? [] : [fail(1, `approved_at ${approval.approvedAt} is not an RFC 3339 time`)]),
        ...(SHA256.test(approval.sha256)
          ? []
          : [fail(1, `sha256 must be 64 lowercase hex characters${computed ? `; the spec hashes to ${computed}` : ""}`)]),
        ...(computed !== undefined && SHA256.test(approval.sha256) && computed !== approval.sha256
          ? [fail(1, `spec changed since approval: approved ${approval.sha256}, now ${computed}`)]
          : []),
        ...(computed === undefined ? [fail(1, "spec hash cannot be compared because the spec cannot be read")] : [])
      ]
    }
    default: {
      const _exhaustive: never = approval
      return _exhaustive
    }
  }
}

const checkDraftApproval = (plan: Plan): ReadonlyArray<RuleFailure> =>
  readApproval(plan.spec).kind === "unapproved"
    ? []
    : [fail("draft", "a draft must leave sha256, approved_by, and approved_at empty; only the operator's go fills them")]

const duplicates = <A>(values: ReadonlyArray<A>): ReadonlyArray<A> =>
  [...new Set(values.filter((value, index) => values.indexOf(value) !== index))]

const checkGraph = (plan: Plan): ReadonlyArray<RuleFailure> => {
  const ids = plan.units.map((unit) => unit.id)
  const known = new Set(ids)
  const waves = topologicalWaves(dependencyIndex(plan.units))
  return [
    ...duplicates(ids).map((id) => fail(2, `unit id ${id} is used more than once`)),
    ...plan.units.flatMap((unit) =>
      unit.depends_on.filter((dep) => !known.has(dep)).map((dep) => fail(2, `${unit.id} depends on unknown unit ${dep}`))
    ),
    ...(waves.kind === "cyclic" ? [fail(2, `dependency cycle through ${waves.stuck.join(", ")}`)] : [])
  ]
}

const ENABLING_KINDS: ReadonlySet<Unit["kind"]> = new Set(["interface", "refactor", "enabling"])

const checkCoverage = (plan: Plan): ReadonlyArray<RuleFailure> => {
  const scenarioIds = Object.keys(plan.scenarios)
  const covered = new Set<string>(plan.units.flatMap((unit) => unit.covers))
  const dependedOn = new Set<string>(plan.units.flatMap((unit) => unit.depends_on))
  return [
    ...scenarioIds.filter((id) => !covered.has(id)).map((id) => fail(3, `scenario ${id} is not covered by any unit`)),
    ...plan.units.flatMap((unit) =>
      unit.covers
        .filter((id) => !(id in plan.scenarios))
        .map((id) => fail(3, `${unit.id} covers ${id}, which is not in scenarios`))
    ),
    ...plan.units
      .filter((unit) => unit.covers.length === 0)
      .flatMap((unit) => [
        ...(ENABLING_KINDS.has(unit.kind)
          ? []
          : [fail(3, `${unit.id} covers no scenario, so its kind must be interface, refactor, or enabling, not ${unit.kind}`)]),
        ...(dependedOn.has(unit.id) ? [] : [fail(3, `${unit.id} covers no scenario and no unit depends on it`)])
      ])
  ]
}

const checkWrites = (plan: Plan): ReadonlyArray<RuleFailure> => {
  const syntaxFailures = plan.units.flatMap((unit) =>
    unit.writes.flatMap((glob) => {
      const error = globSyntaxError(glob)
      return error === undefined ? [] : [fail(4, `${unit.id} writes ${glob}, which ${error}`)]
    })
  )
  const index = dependencyIndex(plan.units)
  const reach = new Map(plan.units.map((unit) => [unit.id, reachableFrom(index, unit.id)]))
  const ordered = (a: Unit, b: Unit): boolean => (reach.get(a.id)?.has(b.id) ?? false) || (reach.get(b.id)?.has(a.id) ?? false)
  const validGlobs = (unit: Unit): ReadonlyArray<string> => unit.writes.filter((glob) => globSyntaxError(glob) === undefined)
  const overlapFailures = plan.units.flatMap((a, i) =>
    plan.units
      .slice(i + 1)
      .filter((b) => a.id !== b.id && !ordered(a, b))
      .flatMap((b) =>
        validGlobs(a).flatMap((globA) =>
          validGlobs(b)
            .filter((globB) => globsMayOverlap(globA, globB))
            .map((globB) => fail(4, `${a.id} and ${b.id} can run in parallel but ${globA} and ${globB} may overlap`))
        )
      )
  )
  return [...syntaxFailures, ...overlapFailures]
}

const checkLive = (plan: Plan): ReadonlyArray<RuleFailure> =>
  plan.units
    .filter((unit) => unit.interaction && !unit.verify.some((check) => check.kind === "live"))
    .map((unit) => fail(5, `${unit.id} has interaction: true but no live check`))

const checkStack = (plan: Plan): ReadonlyArray<RuleFailure> =>
  plan.units
    .filter((unit) => unit.depends_on.length > 1)
    .map((unit) => fail("stack", `${unit.id} has ${unit.depends_on.length} dependencies; stacking allows at most one`))

export const validatePlan = (plan: Plan, spec: SpecFile, mode: Mode): ReadonlyArray<RuleFailure> => [
  ...checkSpecPath(plan, spec),
  ...(mode.draft ? checkDraftApproval(plan) : checkApprovedSpec(plan, spec)),
  ...checkGraph(plan),
  ...checkCoverage(plan),
  ...checkWrites(plan),
  ...checkLive(plan),
  ...(mode.stack ? checkStack(plan) : [])
]
