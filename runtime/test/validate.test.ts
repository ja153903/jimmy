import { Result } from "effect"
import { describe, expect, it } from "vitest"
import { derivePlan } from "../src/plan/derive.ts"
import { parsePlanText } from "../src/plan/load.ts"
import type { Plan } from "../src/plan/schema.ts"
import { isRfc3339, readApproval, validatePlan, type Mode, type SpecFile } from "../src/plan/validate.ts"

const SPEC_HASH = "a".repeat(64)
const specRead: SpecFile = { kind: "read", sha256: SPEC_HASH }
const draft: Mode = { draft: true, stack: false }
const full: Mode = { draft: false, stack: false }

type UnitYaml = { id: string; kind?: string; deps?: string[]; writes?: string[]; covers?: string[]; risk?: string[]; interaction?: boolean; live?: boolean }

const unitYaml = (unit: UnitYaml): string => `  - id: ${unit.id}
    title: Unit ${unit.id}
    kind: ${unit.kind ?? "feature"}
    depends_on: [${(unit.deps ?? []).join(", ")}]
    writes: [${(unit.writes ?? [`src/${unit.id}/**`]).map((glob) => JSON.stringify(glob)).join(", ")}]
    covers: [${(unit.covers ?? []).join(", ")}]
    risk: [${(unit.risk ?? []).join(", ")}]
    interaction: ${unit.interaction ?? false}
    verify:
      - { kind: ${unit.live ? "live" : "unit"}, run: "check", cwd: "." }`

const planYaml = (options: { approval?: string; scenarios?: string[]; units: UnitYaml[]; specPath?: string }): string => `version: 1
id: demo
revision: 1
spec:
  path: ${options.specPath ?? "spec.md"}
${options.approval ?? ""}
target: { repo: owner/name, base: main, required_checks: [] }
scenarios:
${(options.scenarios ?? ["S1"]).map((id) => `  ${id}: Scenario ${id}.`).join("\n")}
units:
${options.units.map(unitYaml).join("\n")}`

const parse = (text: string): Plan => {
  const parsed = parsePlanText(text)
  if (Result.isFailure(parsed)) throw new Error(parsed.failure.join("\n"))
  return parsed.success
}

const approved = `  sha256: ${SPEC_HASH}
  approved_by: operator
  approved_at: "2026-12-07T18:00:00Z"`

const simpleUnits: UnitYaml[] = [{ id: "P1", covers: ["S1"] }]

const rulesOf = (plan: Plan, spec: SpecFile, mode: Mode) => validatePlan(plan, spec, mode).map((failure) => failure.rule)

describe("approval", () => {
  it("keeps an approved plan with an unchanged spec", () => {
    expect(validatePlan(parse(planYaml({ approval: approved, units: simpleUnits })), specRead, full)).toEqual([])
  })

  it("keeps a draft with empty approval fields", () => {
    expect(validatePlan(parse(planYaml({ units: simpleUnits })), specRead, draft)).toEqual([])
  })

  it("treats null, empty, and whitespace-only fields as unapproved", () => {
    const blank = `  sha256: null\n  approved_by: ""\n  approved_at: "   "`
    expect(readApproval(parse(planYaml({ approval: blank, units: simpleUnits })).spec)).toEqual({ kind: "unapproved" })
  })

  it("rejects a spec edited after approval", () => {
    const failures = validatePlan(parse(planYaml({ approval: approved, units: simpleUnits })), { kind: "read", sha256: "b".repeat(64) }, full)
    expect(failures).toEqual([expect.objectContaining({ rule: 1, message: expect.stringContaining("spec changed since approval") })])
  })

  it("rejects a partial approval as a rule 1 failure", () => {
    const partial = `  sha256: ${SPEC_HASH}`
    const failures = validatePlan(parse(planYaml({ approval: partial, units: simpleUnits })), specRead, full)
    expect(failures).toEqual([expect.objectContaining({ rule: 1, message: expect.stringContaining("missing approved_by, approved_at") })])
  })

  it("rejects a self-filled approval in draft mode", () => {
    expect(rulesOf(parse(planYaml({ approval: approved, units: simpleUnits })), specRead, draft)).toEqual(["draft"])
  })

  it("rejects an unapproved plan in full mode", () => {
    expect(rulesOf(parse(planYaml({ units: simpleUnits })), specRead, full)).toEqual([1])
  })

  it("rejects a malformed approved_at and an uppercase sha256", () => {
    const bad = `  sha256: ${"A".repeat(64)}\n  approved_by: operator\n  approved_at: yesterday`
    const messages = validatePlan(parse(planYaml({ approval: bad, units: simpleUnits })), specRead, full).map((failure) => failure.message)
    expect(messages).toEqual([
      expect.stringContaining("not an RFC 3339 time"),
      expect.stringContaining(`64 lowercase hex characters; the spec hashes to ${SPEC_HASH}`)
    ])
  })

  it("reports an unreadable spec as rule 1 alongside other rules", () => {
    const plan = parse(planYaml({ approval: approved, units: [{ id: "P1", covers: [] }] }))
    expect(rulesOf(plan, { kind: "unreadable", reason: "gone" }, full)).toEqual(["spec-path", 1, 3, 3, 3])
  })

  it.each(["/abs/spec.md", "../elsewhere/spec.md"])("rejects spec.path %s", (specPath) => {
    expect(rulesOf(parse(planYaml({ specPath, units: simpleUnits })), specRead, draft)).toEqual(["spec-path"])
  })

  it("validates RFC 3339 strictly", () => {
    expect(isRfc3339("2026-12-07T18:00:00Z")).toBe(true)
    expect(isRfc3339("2026-12-07T18:00:00.5+02:00")).toBe(true)
    expect(isRfc3339("2026-12-07")).toBe(false)
    expect(isRfc3339("2026-13-45T99:00:00Z")).toBe(false)
    expect(isRfc3339("2026-02-31T00:00:00Z")).toBe(false)
    expect(isRfc3339("2026-01-01T24:00:00Z")).toBe(false)
    expect(isRfc3339("2028-02-29T00:00:00Z")).toBe(true)
    expect(isRfc3339("2026-02-29T00:00:00Z")).toBe(false)
  })
})

describe("graph and coverage", () => {
  it("reports a cycle as rule 2 without hanging, and derives nothing", () => {
    const plan = parse(planYaml({ units: [{ id: "P1", deps: ["P2"], covers: ["S1"] }, { id: "P2", deps: ["P1"], covers: ["S1"] }] }))
    expect(rulesOf(plan, specRead, draft)).toEqual([2])
    expect(derivePlan(plan)).toEqual({ kind: "cyclic" })
  })

  it("reports duplicate ids and unknown dependencies", () => {
    const plan = parse(planYaml({ units: [{ id: "P1", covers: ["S1"], deps: ["P9"] }, { id: "P1", covers: ["S1"], writes: ["lib/**"] }] }))
    expect(validatePlan(plan, specRead, draft).map((failure) => failure.message)).toEqual([
      "unit id P1 is used more than once",
      "P1 depends on unknown unit P9"
    ])
  })

  it("requires every scenario covered and every covers id to exist", () => {
    const plan = parse(planYaml({ scenarios: ["S1", "S2"], units: [{ id: "P1", covers: ["S1", "S3"] }] }))
    expect(validatePlan(plan, specRead, draft).map((failure) => failure.message)).toEqual([
      "scenario S2 is not covered by any unit",
      "P1 covers S3, which is not in scenarios"
    ])
  })

  it("requires an uncovering unit to be enabling and depended on", () => {
    const plan = parse(planYaml({ units: [{ id: "P1", kind: "feature", covers: [] }, { id: "P2", covers: ["S1"] }] }))
    expect(rulesOf(plan, specRead, draft)).toEqual([3, 3])
    const fine = parse(planYaml({ units: [{ id: "P1", kind: "interface", covers: [] }, { id: "P2", deps: ["P1"], covers: ["S1"] }] }))
    expect(validatePlan(fine, specRead, draft)).toEqual([])
  })
})

describe("writes", () => {
  it("rejects possibly overlapping writes between parallel units", () => {
    const plan = parse(planYaml({ units: [{ id: "P1", covers: ["S1"], writes: ["src/**"] }, { id: "P2", covers: ["S1"], writes: ["src/a.ts"] }] }))
    expect(rulesOf(plan, specRead, draft)).toEqual([4])
  })

  it("allows overlapping writes when one unit depends on the other, even transitively", () => {
    const plan = parse(planYaml({
      units: [
        { id: "P1", kind: "interface", covers: [], writes: ["src/**"] },
        { id: "P2", kind: "enabling", covers: [], deps: ["P1"], writes: ["lib/**"] },
        { id: "P3", deps: ["P2"], covers: ["S1"], writes: ["src/a.ts"] }
      ]
    }))
    expect(validatePlan(plan, specRead, draft)).toEqual([])
  })

  it("rejects brace and ./ globs instead of comparing them as literals", () => {
    const plan = parse(planYaml({ units: [{ id: "P1", covers: ["S1"], writes: ["src/{a,b}/x.ts"] }, { id: "P2", covers: ["S1"], writes: ["./src/a/x.ts"] }] }))
    expect(validatePlan(plan, specRead, draft).map((failure) => failure.message)).toEqual([
      expect.stringContaining("outside the plan dialect"),
      expect.stringContaining(". or ..")
    ])
  })

  it("catches a wildcard overlap a literal string comparison would miss", () => {
    const plan = parse(planYaml({ units: [{ id: "P1", covers: ["S1"], writes: ["src/a/*"] }, { id: "P2", covers: ["S1"], writes: ["src/a/x.ts"] }] }))
    expect(rulesOf(plan, specRead, draft)).toEqual([4])
  })
})

describe("live and stack", () => {
  it("requires a live check for an interaction unit", () => {
    expect(rulesOf(parse(planYaml({ units: [{ id: "P1", covers: ["S1"], interaction: true }] })), specRead, draft)).toEqual([5])
    expect(validatePlan(parse(planYaml({ units: [{ id: "P1", covers: ["S1"], interaction: true, live: true }] })), specRead, draft)).toEqual([])
  })

  it("enforces at most one dependency only in stack mode", () => {
    const plan = parse(planYaml({
      units: [
        { id: "P1", kind: "interface", covers: [] },
        { id: "P2", kind: "interface", covers: [] },
        { id: "P3", deps: ["P1", "P2"], covers: ["S1"] }
      ]
    }))
    expect(validatePlan(plan, specRead, draft)).toEqual([])
    expect(rulesOf(plan, specRead, { draft: true, stack: true })).toEqual(["stack"])
  })
})

describe("derivation", () => {
  it("derives waves, review tier, live checks, and merge mode", () => {
    const plan = parse(planYaml({
      units: [
        { id: "P1", kind: "interface", covers: [] },
        { id: "P2", deps: ["P1"], covers: ["S1"], risk: ["retries"] },
        { id: "P3", deps: ["P1"], covers: ["S1"], interaction: true, live: true }
      ]
    }))
    expect(derivePlan(plan)).toEqual({
      kind: "derived",
      units: [
        { id: "P1", wave: 0, reviewTier: "fast", liveRequired: false, merge: "auto" },
        { id: "P2", wave: 1, reviewTier: "deep", liveRequired: false, merge: "operator" },
        { id: "P3", wave: 1, reviewTier: "fast", liveRequired: true, merge: "operator" }
      ]
    })
  })
})

describe("parsing", () => {
  it("rejects unknown keys and reports every issue", () => {
    const parsed = parsePlanText(planYaml({ units: simpleUnits }).replace("depends_on:", "depend_on:").replace("revision: 1", "revision: 0"))
    expect(Result.isFailure(parsed)).toBe(true)
    if (Result.isFailure(parsed)) {
      const text = parsed.failure.join("\n")
      expect(text).toContain("depend_on")
      expect(text).toContain("revision")
    }
  })

  it("rejects YAML that expands through too many aliases instead of crashing", () => {
    const ten = (name: string) => `[${Array.from({ length: 10 }, () => `*${name}`).join(", ")}]`
    const bomb = `a: &a [x, x, x, x, x, x, x, x, x, x]\nb: &b ${ten("a")}\nc: &c ${ten("b")}\nd: ${ten("c")}\n`
    expect(Result.isFailure(parsePlanText(bomb))).toBe(true)
  })

  it("requires target.required_checks", () => {
    const text = planYaml({ units: simpleUnits }).replace(", required_checks: []", "")
    expect(Result.isFailure(parsePlanText(text))).toBe(true)
  })

  it("rejects duplicate keys", () => {
    expect(Result.isFailure(parsePlanText(`${planYaml({ units: simpleUnits })}\nversion: 1`))).toBe(true)
  })

  it("keeps an unquoted approved_at a string", () => {
    const unquoted = `  sha256: ${SPEC_HASH}\n  approved_by: operator\n  approved_at: 2026-12-07T18:00:00Z`
    expect(validatePlan(parse(planYaml({ approval: unquoted, units: simpleUnits })), specRead, full)).toEqual([])
  })
})
