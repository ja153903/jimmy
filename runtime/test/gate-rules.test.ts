import { Result, Schema } from "effect"
import { describe, expect, it } from "vitest"
import { attestationBlocks, readAttestation } from "../src/gate/extract.ts"
import { checkGate, ciState, ciSummary, type GateInput, type Observed, type PullRequestState } from "../src/gate/rules.ts"
import { Sha, type Attestation, type CiEntry } from "../src/gate/schema.ts"
import { parsePlanText } from "../src/plan/load.ts"
import type { Plan, Unit } from "../src/plan/schema.ts"
import type { SpecFile } from "../src/plan/validate.ts"

const HEAD = "a".repeat(40)
const OLD_HEAD = "c".repeat(40)
const BASE = "b".repeat(40)
const SPEC_HASH = "d".repeat(64)
const spec: SpecFile = { kind: "read", sha256: SPEC_HASH }

const PLAN = `version: 1
id: demo
revision: 2
spec:
  path: spec.md
  sha256: ${SPEC_HASH}
  approved_by: operator
  approved_at: "2026-12-07T18:00:00Z"
target: { repo: owner/name, base: main, required_checks: [] }
scenarios:
  S1: One.
  S2: Two.
units:
  - id: P1
    title: Plain
    kind: feature
    depends_on: []
    writes: ["src/sync/**"]
    covers: [S1]
    risk: []
    interaction: false
    verify: [{ kind: unit, run: "pnpm test", cwd: "." }]
  - id: P2
    title: Risky
    kind: feature
    depends_on: [P1]
    writes: ["src/sync/replay/**"]
    covers: [S2]
    risk: [retries]
    interaction: true
    verify: [{ kind: live, run: "drive S2", cwd: "." }]
`

const plan = ((): Plan => {
  const parsed = parsePlanText(PLAN)
  if (Result.isFailure(parsed)) throw new Error(parsed.failure.join("\n"))
  return parsed.success
})()

const unitOf = (id: string): Unit => {
  const unit = plan.units.find((candidate) => candidate.id === id)
  if (unit === undefined) throw new Error(id)
  return unit
}

type Overrides = { unit?: string; checks?: string; scenarios?: string; review?: string; challenge?: string; plan?: string }

const block = (overrides: Overrides = {}) => `version: 1
plan: ${overrides.plan ?? "demo@2"}
unit: ${overrides.unit ?? "P1"}
head: ${"f".repeat(40)}
contract:
  interpretation: Edits replay once.
  keep: [A queued edit replays.]
  reject: [A discarded edit never replays.]
checks:
${overrides.checks ?? `  - { kind: unit, run: "pnpm test", cwd: ".", exit: 0, result: "9 passed", tree: ${HEAD} }`}
scenarios:
${overrides.scenarios ?? "  - { id: S1, status: covered, evidence: [0] }"}
challenge:
${overrides.challenge ?? "  status: not_required"}
review:
${overrides.review ?? `  tier: fast
  range: ${BASE}..${HEAD}
  mode: executed
  verdict: pass
  findings: []`}
gaps: []
`

const attest = (overrides: Overrides = {}): Attestation => {
  const parsed = readAttestation(`Summary\n\n\`\`\`jimmy-attestation\n${block(overrides)}\`\`\`\n`)
  if (Result.isFailure(parsed)) throw new Error(parsed.failure.join("\n"))
  return parsed.success
}

const green: PullRequestState = { state: "OPEN", isDraft: false, baseRefName: "main", ci: { kind: "green" } }

const observed: Observed = {
  head: Schema.decodeUnknownSync(Sha)(HEAD),
  base: Schema.decodeUnknownSync(Sha)(BASE),
  patchId: "p1",
  changedPaths: ["src/sync/a.ts"],
  reviewDiff: { kind: "observed", patchId: "p1" },
  planFiles: []
}

const input = (overrides: Partial<GateInput> & { attest?: Overrides } = {}): GateInput => ({
  mode: { stack: false, ciOptional: false },
  plan,
  spec,
  unit: unitOf(overrides.attest?.unit ?? "P1"),
  attestation: attest(overrides.attest),
  pullRequest: green,
  observed,
  ...overrides
})

const rules = (gateInput: GateInput) => checkGate(gateInput).map((failure) => failure.rule)

describe("checkGate", () => {
  it("passes a complete attestation at head (K1)", () => {
    expect(checkGate(input())).toEqual([])
  })

  it("ignores the agent's head and carries review over a clean rebase (K2, R6)", () => {
    const rebased = attest({ review: `  tier: fast\n  range: ${OLD_HEAD}..${OLD_HEAD}\n  mode: executed\n  verdict: pass\n  findings: []` })
    expect(checkGate(input({ attestation: rebased, observed: { ...observed, reviewDiff: { kind: "observed", patchId: "p1" } } }))).toEqual([])
  })

  it("holds checks attested at an older head (R1)", () => {
    const stale = `  - { kind: unit, run: "pnpm test", cwd: ".", exit: 0, result: "ok", tree: ${OLD_HEAD} }`
    expect(rules(input({ attest: { checks: stale } }))).toEqual([2])
  })

  it("holds a failed check", () => {
    const failed = `  - { kind: unit, run: "pnpm test", cwd: ".", exit: 1, result: "1 failed", tree: ${HEAD} }`
    expect(rules(input({ attest: { checks: failed } }))).toEqual([2])
  })

  it("holds a review of a different diff (R2) and an unverifiable one", () => {
    expect(rules(input({ observed: { ...observed, reviewDiff: { kind: "observed", patchId: "other" } } }))).toEqual([5])
    expect(rules(input({ observed: { ...observed, reviewDiff: { kind: "unavailable", reason: "gone" } } }))).toEqual([5])
    expect(rules(input({ observed: { ...observed, reviewDiff: { kind: "malformed" } } }))).toEqual([5])
  })

  it("holds an empty diff even when the review range is also empty", () => {
    expect(rules(input({ observed: { ...observed, patchId: "", reviewDiff: { kind: "observed", patchId: "" } } }))).toEqual([5])
  })

  it.each<[string, PullRequestState]>([
    ["pending CI", { ...green, ci: { kind: "not-green", failed: [], pending: ["test"], missing: [] } }],
    ["absent CI", { ...green, ci: { kind: "none" } }],
    ["a missing required check", { ...green, ci: { kind: "not-green", failed: [], pending: [], missing: ["ci / test"] } }],
    ["a draft", { ...green, isDraft: true }],
    ["a closed PR", { ...green, state: "CLOSED" }]
  ])("holds %s under rule 1 (R3)", (_, pullRequest) => {
    expect(rules(input({ pullRequest }))).toEqual([1])
  })

  it.each<[string, PullRequestState]>([
    ["pending CI", { ...green, ci: { kind: "not-green", failed: [], pending: ["test"], missing: [] } }],
    ["absent CI", { ...green, ci: { kind: "none" } }],
    ["a missing required check", { ...green, ci: { kind: "not-green", failed: [], pending: [], missing: ["ci / test"] } }]
  ])("passes %s when CI is optional", (_, pullRequest) => {
    expect(checkGate(input({ mode: { stack: false, ciOptional: true }, pullRequest }))).toEqual([])
  })

  it("still holds failed CI, a draft, or a closed PR when CI is optional", () => {
    const optional = { stack: false, ciOptional: true }
    const failed: PullRequestState = { ...green, ci: { kind: "not-green", failed: ["ci / test"], pending: ["lint"], missing: ["ci / e2e"] } }
    expect(checkGate(input({ mode: optional, pullRequest: failed }))).toEqual([{ rule: 1, message: "CI failed at head: ci / test" }])
    expect(rules(input({ mode: optional, pullRequest: { ...green, isDraft: true } }))).toEqual([1])
    expect(rules(input({ mode: optional, pullRequest: { ...green, state: "CLOSED" } }))).toEqual([1])
  })

  it("holds when the spec changed after approval (R4)", () => {
    expect(rules(input({ spec: { kind: "read", sha256: "e".repeat(64) } }))).toEqual([6])
  })

  it("holds a path outside writes, including the old side of a rename (R5)", () => {
    expect(rules(input({ observed: { ...observed, changedPaths: ["lib/old.ts", "src/sync/old.ts"] } }))).toEqual([6])
  })

  it("passes a rename inside writes (K4)", () => {
    expect(checkGate(input({ observed: { ...observed, changedPaths: ["src/sync/old.ts", "src/sync/new.ts"] } }))).toEqual([])
  })

  it("holds a plan revision mismatch and a PR on another base", () => {
    expect(rules(input({ attest: { plan: "demo@1" } }))).toEqual([6])
    expect(rules(input({ pullRequest: { ...green, baseRefName: "release" } }))).toEqual([6])
  })

  it("in stack mode, expects a dependent's PR to target its dependency's branch (F1)", () => {
    const p2 = {
      unit: "P2",
      scenarios: "  - { id: S2, status: covered, evidence: [0] }",
      checks: `  - { kind: live, run: "drive S2", cwd: ".", exit: 0, result: "ok", tree: ${HEAD} }`,
      challenge: "  status: pass",
      review: `  tier: deep\n  range: ${BASE}..${HEAD}\n  mode: executed\n  verdict: pass\n  findings: []`
    }
    const changed = { ...observed, changedPaths: ["src/sync/replay/x.ts"] }
    const stacked = { ...green, baseRefName: "jimmy/demo/P1" }
    expect(checkGate(input({ mode: { stack: true, ciOptional: false }, attest: p2, observed: changed, pullRequest: stacked }))).toEqual([])
    expect(rules(input({ mode: { stack: false, ciOptional: false }, attest: p2, observed: changed, pullRequest: stacked }))).toEqual([6])
    expect(rules(input({ mode: { stack: true, ciOptional: false }, attest: p2, observed: changed }))).toEqual([6])
  })

  it("holds a PR that edits the plan or its spec", () => {
    expect(rules(input({ observed: { ...observed, changedPaths: ["src/sync/plan.yaml"], planFiles: ["src/sync/plan.yaml"] } }))).toEqual([6])
  })

  it("holds a unit claimed to dodge a stricter unit's rules (R11)", () => {
    const failures = checkGate(input({ observed: { ...observed, changedPaths: ["src/sync/replay/x.ts"] } }))
    expect(failures).toEqual([{ rule: 6, message: expect.stringContaining("P2 needs stricter review than P1") }])
  })

  it("holds a risk unit with a fast review or no passing challenge, and no live check (R9)", () => {
    const p2 = {
      unit: "P2",
      scenarios: "  - { id: S2, status: covered, evidence: [0] }"
    }
    const changed = { ...observed, changedPaths: ["src/sync/replay/x.ts"] }
    expect(rules(input({ attest: p2, observed: changed }))).toEqual([4, 5, 5])
    const strict = {
      ...p2,
      checks: `  - { kind: live, run: "drive S2", cwd: ".", exit: 0, result: "ok", tree: ${HEAD} }`,
      challenge: "  status: pass",
      review: `  tier: deep\n  range: ${BASE}..${HEAD}\n  mode: executed\n  verdict: pass\n  findings: []`
    }
    expect(checkGate(input({ attest: strict, observed: changed }))).toEqual([])
  })

  it("holds an open finding (R10) and a non-pass verdict", () => {
    const review = (verdict: string, finding: string) =>
      `  tier: fast\n  range: ${BASE}..${HEAD}\n  mode: executed\n  verdict: ${verdict}\n  findings: [${finding}]`
    expect(rules(input({ attest: { review: review("pass", "{ summary: x, disposition: open }") } }))).toEqual([5])
    expect(rules(input({ attest: { review: review("issues", "") } }))).toEqual([5])
    expect(checkGate(input({ attest: { review: review("pass", "{ summary: x, disposition: deferred, follow_up: \"#12\" }") } }))).toEqual([])
  })

  it("requires every covered scenario entry to be covered with real evidence", () => {
    expect(checkGate(input({ attest: { scenarios: "  - { id: S1, status: gap, evidence: [0] }" } }))).toEqual([
      { rule: 3, message: "scenario S1 is a gap; a human decides" }
    ])
    expect(rules(input({ attest: { scenarios: "  - { id: S1, status: covered, evidence: [] }" } }))).toEqual([3])
    expect(rules(input({ attest: { scenarios: "  - { id: S1, status: covered, evidence: [3] }" } }))).toEqual([3])
    expect(rules(input({ attest: { scenarios: "  - { id: S2, status: covered, evidence: [0] }" } }))).toEqual([3])
    const mixed = "  - { id: S1, status: covered, evidence: [0] }\n  - { id: S1, status: gap, evidence: [] }"
    expect(rules(input({ attest: { scenarios: mixed } }))).toEqual([3])
  })

  it("reports every failing rule in one run (K3)", () => {
    const stale = `  - { kind: unit, run: "pnpm test", cwd: ".", exit: 0, result: "ok", tree: ${OLD_HEAD} }`
    const all = input({
      attest: { checks: stale, plan: "demo@1" },
      pullRequest: { ...green, isDraft: true },
      observed: { ...observed, reviewDiff: { kind: "observed", patchId: "other" } }
    })
    expect(rules(all)).toEqual([1, 2, 5, 6])
  })
})

describe("readAttestation", () => {
  it("rejects a missing block, two blocks, and an unclosed block (R7)", () => {
    expect(readAttestation("no block")).toEqual(Result.fail([expect.stringContaining("no jimmy-attestation block")]))
    const one = `\`\`\`jimmy-attestation\n${block()}\`\`\`\n`
    expect(readAttestation(`${one}\n${one}`)).toEqual(Result.fail([expect.stringContaining("2 jimmy-attestation blocks")]))
    expect(readAttestation(`\`\`\`jimmy-attestation\n${block()}`)).toEqual(Result.fail([expect.stringContaining("not closed")]))
  })

  it("ignores a block quoted inside another fence and reads CRLF bodies", () => {
    const quoted = `\`\`\`\`markdown\n\`\`\`jimmy-attestation\nversion: 9\n\`\`\`\n\`\`\`\`\n`
    const real = `~~~jimmy-attestation\n${block()}~~~\n`
    expect(attestationBlocks(quoted)).toEqual(Result.succeed([]))
    expect(Result.isSuccess(readAttestation(`${quoted}${real}`.replaceAll("\n", "\r\n")))).toBe(true)
  })

  it("rejects unknown keys and a deferred finding without a follow-up (R10)", () => {
    const wrap = (text: string) => `\`\`\`jimmy-attestation\n${text}\`\`\`\n`
    expect(Result.isFailure(readAttestation(wrap(`${block()}extra: 1\n`)))).toBe(true)
    const deferred = `  tier: fast\n  range: x\n  mode: executed\n  verdict: pass\n  findings: [{ summary: x, disposition: deferred }]`
    expect(Result.isFailure(readAttestation(wrap(block({ review: deferred }))))).toBe(true)
  })
})

describe("ciState", () => {
  type CheckRun = Extract<CiEntry, { __typename: "CheckRun" }>
  const run = (name: string, conclusion: string, startedAt: string, status = "COMPLETED"): CheckRun => ({
    __typename: "CheckRun",
    name,
    workflowName: "ci",
    status,
    conclusion,
    startedAt
  })

  it("is green only when every latest run passes", () => {
    expect(ciState([], [])).toEqual({ kind: "none" })
    expect(ciState([run("test", "SUCCESS", "1"), { __typename: "StatusContext", context: "deploy", state: "SUCCESS" }], [])).toEqual({ kind: "green" })
    expect(ciState([run("test", "", "1", "IN_PROGRESS")], [])).toEqual({ kind: "not-green", failed: [], pending: ["ci / test"], missing: [] })
    expect(ciState([run("test", "STALE", "1")], [])).toEqual({ kind: "not-green", failed: ["ci / test"], pending: [], missing: [] })
  })

  it("never lets a commit status stand in for a check run of the same name", () => {
    const failed: CiEntry = { ...run("test", "FAILURE", "2026-12-01T10:00:00Z"), workflowName: "CI" }
    const posted: CiEntry = { __typename: "StatusContext", context: "CI / test", state: "SUCCESS", startedAt: "2026-12-01T10:05:00Z" }
    expect(ciState([failed, posted], [])).toEqual({ kind: "not-green", failed: ["CI / test"], pending: [], missing: [] })
  })

  it("holds a queued re-run that has no start time behind an older success", () => {
    const passed = run("test", "SUCCESS", "2026-12-01T10:00:00Z")
    expect(ciState([passed, { ...run("test", "", "", "QUEUED"), conclusion: null, startedAt: null }], []).kind).toBe("not-green")
    expect(ciState([passed, run("test", "", "0001-01-01T00:00:00Z", "QUEUED")], []).kind).toBe("not-green")
    expect(ciState([{ __typename: "StatusContext", context: "deploy", state: "PENDING" }], []).kind).toBe("not-green")
  })

  it("summarizes CI for the ledger, failures first", () => {
    expect(ciSummary({ kind: "not-green", failed: ["a"], pending: ["b"], missing: ["c"] })).toBe("failed")
    expect(ciSummary({ kind: "not-green", failed: [], pending: ["b"], missing: ["c"] })).toBe("missing")
    expect(ciSummary({ kind: "not-green", failed: [], pending: ["b"], missing: [] })).toBe("pending")
    expect(ciSummary({ kind: "none" })).toBe("none")
  })

  it("holds a required check that never reported, even when everything else passed", () => {
    const passed = run("lint", "SUCCESS", "1")
    expect(ciState([passed], ["ci / test"])).toEqual({ kind: "not-green", failed: [], pending: [], missing: ["ci / test"] })
    expect(ciState([], ["ci / test"])).toEqual({ kind: "not-green", failed: [], pending: [], missing: ["ci / test"] })
    expect(ciState([passed, run("test", "SUCCESS", "1")], ["ci / test"])).toEqual({ kind: "green" })
  })

  it("never lets a commit status satisfy a required check", () => {
    const posted: CiEntry = { __typename: "StatusContext", context: "ci / test", state: "SUCCESS" }
    expect(ciState([run("lint", "SUCCESS", "1"), posted], ["ci / test"])).toEqual({ kind: "not-green", failed: [], pending: [], missing: ["ci / test"] })
  })

  it("never lets a workflowless check run satisfy or override a required check", () => {
    const impostor: CiEntry = { ...run("CI / test", "SUCCESS", "2026-12-01T10:05:00Z"), workflowName: null }
    expect(ciState([impostor], ["CI / test"])).toEqual({ kind: "not-green", failed: [], pending: [], missing: ["CI / test"] })
    const real: CiEntry = { ...run("test", "FAILURE", "2026-12-01T10:00:00Z"), workflowName: "CI" }
    expect(ciState([real, impostor], ["CI / test"])).toEqual({ kind: "not-green", failed: ["CI / test"], pending: [], missing: [] })
  })

  it("lets the latest re-run of a check decide, in either order", () => {
    const failed = run("test", "FAILURE", "2026-12-07T10:00:00Z")
    const rerun = run("test", "SUCCESS", "2026-12-07T11:00:00Z")
    expect(ciState([failed, rerun], [])).toEqual({ kind: "green" })
    expect(ciState([rerun, failed], [])).toEqual({ kind: "green" })
    expect(ciState([rerun, { ...failed, startedAt: "2026-12-07T12:00:00Z" }], [])).toEqual({ kind: "not-green", failed: ["ci / test"], pending: [], missing: [] })
  })
})
