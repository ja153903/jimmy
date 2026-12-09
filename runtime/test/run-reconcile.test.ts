import { Result, Schema } from "effect"
import { describe, expect, it } from "vitest"
import { Sha } from "../src/gate/schema.ts"
import { parsePlanText } from "../src/plan/load.ts"
import { UnitId, type Plan } from "../src/plan/schema.ts"
import { parseLedger, unitFingerprint, type LedgerEvent } from "../src/run/ledger.ts"
import { loopStep } from "../src/run/execute.ts"
import { launchCap, LIMITS, orphanedRuns, reconcile, runSpend, type ForgePullRequest, type Clock, type RunBudget, type UnitStatus } from "../src/run/reconcile.ts"

const sha = (c: string) => Schema.decodeUnknownSync(Sha)(c.repeat(40))
const H1 = sha("1")
const H2 = sha("2")
const H3 = sha("3")

const PLAN = (p1Risk = "[]") => `version: 1
id: demo
revision: 1
spec: { path: spec.md }
target: { repo: owner/name, base: main, required_checks: [] }
scenarios:
  S1: One.
  S2: Two.
units:
  - id: P1
    title: Root
    kind: feature
    depends_on: []
    writes: ["src/a/**"]
    covers: [S1]
    risk: ${p1Risk}
    interaction: false
    verify: [{ kind: unit, run: "pnpm test", cwd: "." }]
  - id: P2
    title: Risky child
    kind: feature
    depends_on: [P1]
    writes: ["src/b/**"]
    covers: [S2]
    risk: [retries]
    interaction: false
    verify: [{ kind: unit, run: "pnpm test", cwd: "." }]
  - id: P3
    title: Second root
    kind: feature
    depends_on: []
    writes: ["src/c/**"]
    covers: [S1]
    risk: []
    interaction: false
    verify: [{ kind: unit, run: "pnpm test", cwd: "." }]
`

const parse = (text: string): Plan => {
  const parsed = parsePlanText(text)
  if (Result.isFailure(parsed)) throw new Error(parsed.failure.join("\n"))
  return parsed.success
}

const plan = parse(PLAN())
const unit = (id: string) => {
  const found = plan.units.find((candidate) => candidate.id === id)
  if (found === undefined) throw new Error(id)
  return found
}

// Events are built through the ledger's own decoder, so tests cannot write
// an event the runtime would refuse to read.
const ev = (type: string, unitId: string, fields: Record<string, unknown> = {}): LedgerEvent => {
  const parsed = parseLedger(JSON.stringify({ type, unit: unitId, revision: 1, at: "2026-12-07T18:00:00Z", ...fields }))
  if (Result.isFailure(parsed)) throw new Error(parsed.failure.join("\n"))
  const [event] = parsed.success
  if (event === undefined) throw new Error("no event")
  return event
}

const PLAN_DIGEST = "plan-digest"
// Large enough that no test below spends it unless it sets its own.
const BUDGET: RunBudget = { runUsd: 1000, perRunUsd: 5 }
// Gates at once unless a test spaces CI waits out.
const CLOCK: Clock = { now: new Date("2026-12-07T18:00:00Z"), gateIntervalMs: 0 }

const started = (id: string, parent = "main") =>
  ev("started", id, { branch: `jimmy/demo/${id}`, parent, fingerprint: unitFingerprint(unit(id)), planDigest: PLAN_DIGEST })

const open = (number: number, head: string, base = "main"): ForgePullRequest => ({
  number,
  head: sha(head),
  state: "OPEN",
  isDraft: false,
  baseRefName: base
})

const statusOf = (
  events: ReadonlyArray<LedgerEvent>,
  id: string,
  prs: ReadonlyArray<readonly [string, ReadonlyArray<ForgePullRequest>]> = [],
  target: Plan = plan
): UnitStatus => {
  const result = reconcile({ budget: BUDGET, clock: CLOCK, planDigest: PLAN_DIGEST, plan: target, events, pullRequests: new Map(prs.map(([key, list]) => [key as UnitId, list])) })
  if (result.kind === "hold") throw new Error(result.reasons.join("\n"))
  const found = result.units.find((entry) => entry.unit === id)
  if (found === undefined) throw new Error(id)
  return found.status
}

const kindOf = (status: UnitStatus): string => (status.kind === "act" ? status.action.kind : status.kind)

const reviewEvent = (id: string, head: string, verdict: string, run = "rev-1") =>
  ev("review", id, {
    run,
    tier: id === "P2" ? "deep" : "fast",
    mode: "executed",
    range: `x..${head.repeat(40)}`,
    head: head.repeat(40),
    verdict,
    findings: verdict === "issues" ? [{ summary: "bug" }] : []
  })

const gated = (id: string, head: string, ci: string, failures: ReadonlyArray<{ rule: string; message: string }> = []) =>
  ev("gated", id, { head: head.repeat(40), result: failures.length === 0 && ci === "green" ? "pass" : "hold", ci, failures })

// P1 from start to verified.
const p1Verified: ReadonlyArray<LedgerEvent> = [
  started("P1"),
  ev("dispatched", "P1", { role: "implementer", action: "implement", session: "s1" }),
  ev("implemented", "P1", { session: "s1", head: H1 }),
  ev("checked", "P1", { head: H1, outcome: "passed", failures: [] }),
  ev("pushed", "P1", { head: H1 }),
  ev("pr", "P1", { number: 10 }),
  ev("dispatched", "P1", { role: "reviewer", action: "review", session: "rev-1" }),
  reviewEvent("P1", "1", "pass"),
  ev("attested", "P1", { head: H1, digest: "d" }),
  gated("P1", "1", "green")
]
const p1Prs = ["P1", [open(10, "1")]] as const

describe("reconcile", () => {
  it("starts independent roots in parallel and makes dependents wait (K1, K2)", () => {
    expect(kindOf(statusOf([], "P1"))).toBe("start")
    expect(kindOf(statusOf([], "P3"))).toBe("start")
    expect(statusOf([], "P2")).toEqual({ kind: "waiting", reason: "waits for P1 to be verified" })
  })

  it("walks a fast unit from start to verified, one action per step (K3, K5)", () => {
    const expected = ["start", "implement", "running", "verify", "push", "open-pr", "review", "running", "attest", "gate", "verified"]
    const seen = [statusOf([], "P1")]
    for (let step = 1; step <= p1Verified.length; step++) {
      const prs = step >= 6 ? [p1Prs] : []
      seen.push(statusOf(p1Verified.slice(0, step), "P1", prs))
    }
    expect(seen.map(kindOf)).toEqual(expected)
  })

  it("starts a dependent only once its dependency is verified, on the dependency's branch (R1)", () => {
    expect(kindOf(statusOf(p1Verified.slice(0, -1), "P2", [p1Prs]))).toBe("waiting")
    expect(statusOf(p1Verified, "P2", [p1Prs])).toEqual({
      kind: "act",
      action: { kind: "start", unit: "P2", branch: "jimmy/demo/P2", parent: "jimmy/demo/P1", fingerprint: unitFingerprint(unit("P2")), planDigest: PLAN_DIGEST }
    })
  })

  it("never implements a risk unit before a passing challenge (R6)", () => {
    const base = [...p1Verified, started("P2", "jimmy/demo/P1")]
    expect(kindOf(statusOf(base, "P2", [p1Prs]))).toBe("write-contract")
    const contracted = [...base, ev("contract", "P2", { session: "s2" })]
    expect(statusOf(contracted, "P2", [p1Prs])).toMatchObject({ kind: "act", action: { kind: "challenge", round: 1 } })
    const challenged = (verdict: string, run: string) => ev("challenge", "P2", { run, verdict, findings: verdict === "issues" ? [{ summary: "gap" }] : [] })
    const issues = [...contracted, challenged("issues", "c1")]
    expect(statusOf(issues, "P2", [p1Prs])).toMatchObject({ kind: "act", action: { kind: "revise-contract", findings: ["gap"] } })
    const revised = [...issues, ev("contract", "P2", { session: "s2" })]
    expect(statusOf(revised, "P2", [p1Prs])).toMatchObject({ kind: "act", action: { kind: "challenge", round: 2 } })
    expect(kindOf(statusOf([...revised, challenged("pass", "c2")], "P2", [p1Prs]))).toBe("implement")
    expect(kindOf(statusOf([...revised, challenged("issues", "c2")], "P2", [p1Prs]))).toBe("blocked")
  })

  it("re-challenges when a fix changes the contract", () => {
    const passed = [
      ...p1Verified,
      started("P2", "jimmy/demo/P1"),
      ev("contract", "P2", { session: "s2" }),
      ev("challenge", "P2", { run: "c1", verdict: "pass", findings: [] }),
      ev("implemented", "P2", { session: "s2", head: H2 }),
      ev("contract", "P2", { session: "s2" })
    ]
    expect(kindOf(statusOf(passed, "P2", [p1Prs]))).toBe("challenge")
  })

  it("never pushes code written before a revised contract (review finding 1)", () => {
    const deep = [
      ...p1Verified,
      started("P2", "jimmy/demo/P1"),
      ev("contract", "P2", { session: "s2" }),
      ev("challenge", "P2", { run: "c1", verdict: "pass", findings: [] }),
      ev("implemented", "P2", { session: "s2", head: H2 }),
      ev("pushed", "P2", { head: H2 }),
      ev("pr", "P2", { number: 11 }),
      reviewEvent("P2", "2", "issues"),
      ev("contract", "P2", { session: "fx" }),
      ev("implemented", "P2", { session: "fx", head: H3 }),
      ev("challenge", "P2", { run: "c2", verdict: "issues", findings: [{ summary: "C2 is wrong" }] }),
      ev("contract", "P2", { session: "fx2" }),
      ev("challenge", "P2", { run: "c3", verdict: "pass", findings: [] })
    ]
    const prs = [p1Prs, ["P2", [open(11, "2", "jimmy/demo/P1")]]] as const
    expect(statusOf(deep, "P2", prs)).toMatchObject({ kind: "act", action: { kind: "fix", cause: "contract" } })
    const beforePr = [...p1Verified, started("P2", "jimmy/demo/P1"), ev("contract", "P2", { session: "s" }), ev("challenge", "P2", { run: "c1", verdict: "pass", findings: [] }), ev("implemented", "P2", { session: "s", head: H2 }), ev("contract", "P2", { session: "s" }), ev("challenge", "P2", { run: "c2", verdict: "pass", findings: [] })]
    expect(kindOf(statusOf(beforePr, "P2", [p1Prs]))).toBe("implement")
  })

  it("honors blocked and failure caps for a unit that never started (review finding 2)", () => {
    expect(statusOf([ev("blocked", "P1", { reason: "worktree add failed" })], "P1")).toEqual({ kind: "blocked", reason: "worktree add failed" })
    const failed = (session: string) => ev("agent-failed", "P1", { role: "implementer", session, reason: "x" })
    expect(kindOf(statusOf([failed("a"), failed("b")], "P1"))).toBe("blocked")
  })

  it("treats a gate pass as verification and never gates a passed head again (review finding 3)", () => {
    expect(statusOf(p1Verified, "P1", [p1Prs])).toEqual({ kind: "verified", head: H1 })
    expect(statusOf([...p1Verified, gated("P1", "1", "green")], "P1", [p1Prs])).toEqual({ kind: "verified", head: H1 })
  })

  it("keeps a fix running when it revises the contract on its way (review finding 5)", () => {
    const fixing = [...p1Verified.slice(0, 7), reviewEvent("P1", "1", "issues"), ev("dispatched", "P1", { role: "implementer", action: "fix", session: "fx" }), ev("contract", "P1", { session: "fx" })]
    expect(statusOf(fixing, "P1", [p1Prs])).toEqual({ kind: "running", role: "implementer", session: "fx" })
  })

  it("counts a fixer that wrote a contract and then crashed as a failure (recheck finding)", () => {
    const round = (session: string) => [
      ev("dispatched", "P1", { role: "implementer", action: "fix", session }),
      ev("contract", "P1", { session }),
      ev("agent-failed", "P1", { role: "implementer", session, reason: "crashed" })
    ]
    const reviewed = [...p1Verified.slice(0, 7), reviewEvent("P1", "1", "issues")]
    expect(kindOf(statusOf([...reviewed, ...round("f1")], "P1", [p1Prs]))).toBe("fix")
    expect(statusOf([...reviewed, ...round("f1"), ...round("f2")], "P1", [p1Prs])).toEqual({
      kind: "blocked",
      reason: "the implementer failed 2 times in a row"
    })
  })

  it("holds the run when a started branch or parent differs from the plan (review finding 6)", () => {
    const fingerprint = unitFingerprint(unit("P1"))
    for (const fields of [{ branch: "main", parent: "main" }, { branch: "jimmy/demo/P1", parent: "evil" }]) {
      const moved = ev("started", "P1", { ...fields, fingerprint, planDigest: PLAN_DIGEST })
      expect(reconcile({ budget: BUDGET, clock: CLOCK, planDigest: PLAN_DIGEST, plan, events: [moved], pullRequests: new Map() })).toMatchObject({ kind: "hold" })
    }
  })

  it("caps agent failures per role before re-issuing the action (F3, R3)", () => {
    const failed = (session: string) => ev("agent-failed", "P1", { role: "implementer", session, reason: "crashed" })
    expect(kindOf(statusOf([started("P1"), failed("a")], "P1"))).toBe("implement")
    expect(statusOf([started("P1"), failed("a"), failed("b")], "P1")).toEqual({ kind: "blocked", reason: "the implementer failed 2 times in a row" })
  })

  it("reports a dispatched agent with no outcome as running, not as a new launch (F6)", () => {
    expect(statusOf([started("P1"), ev("dispatched", "P1", { role: "implementer", action: "implement", session: "s1" })], "P1")).toEqual({
      kind: "running",
      role: "implementer",
      session: "s1"
    })
  })

  it("blocks a PR head the runtime did not push before any push, review, or gate (R2, F5)", () => {
    const fixing = [...p1Verified.slice(0, 7), reviewEvent("P1", "1", "issues"), ev("implemented", "P1", { session: "s1", head: H2 }), ev("checked", "P1", { head: H2, outcome: "passed", failures: [] })]
    expect(statusOf(fixing, "P1", [["P1", [open(10, "1")]]])).toMatchObject({ kind: "act", action: { kind: "push", head: H2, lease: H1 } })
    expect(statusOf(fixing, "P1", [["P1", [open(10, "9")]]])).toMatchObject({ kind: "blocked", reason: expect.stringContaining("not pushed by the runtime") })
    expect(statusOf(fixing, "P1", [["P1", [{ ...open(10, "1"), state: "CLOSED" }]]])).toEqual({ kind: "blocked", reason: "PR #10 is closed" })
    expect(statusOf(fixing, "P1", [["P1", [{ ...open(10, "1"), isDraft: true }]]])).toEqual({ kind: "blocked", reason: "PR #10 is a draft" })
    expect(statusOf(fixing, "P1", [["P1", [open(10, "1", "release")]]])).toMatchObject({ kind: "blocked" })
  })

  it("selects the recorded PR by number among older ones on the branch (F7)", () => {
    const prs = [{ ...open(4, "9"), state: "CLOSED" }, open(10, "1")]
    expect(kindOf(statusOf(p1Verified.slice(0, 6), "P1", [["P1", prs]]))).toBe("review")
  })

  it("adopts a PR opened before a crash, and refuses one it did not open (F6)", () => {
    const pushed = p1Verified.slice(0, 5)
    expect(statusOf(pushed, "P1", [["P1", [open(10, "1")]]])).toMatchObject({ kind: "act", action: { kind: "adopt-pr", number: 10 } })
    expect(kindOf(statusOf(pushed, "P1", [["P1", [open(10, "9")]]]))).toBe("blocked")
    expect(kindOf(statusOf(pushed, "P1", [["P1", [{ ...open(9, "1"), state: "CLOSED" }]]]))).toBe("open-pr")
  })

  it("bounds review loops: two fixes, then block; missing verdicts three times, then block (R3)", () => {
    const withPr = p1Verified.slice(0, 6)
    const reviewed = [...withPr, reviewEvent("P1", "1", "issues")]
    expect(statusOf(reviewed, "P1", [p1Prs])).toMatchObject({ kind: "act", action: { kind: "fix", cause: "review", findings: ["bug"] } })
    const twoFixes = [
      ...reviewed,
      ev("implemented", "P1", { session: "s1", head: H2 }),
      ev("pushed", "P1", { head: H2 }),
      reviewEvent("P1", "2", "issues"),
      ev("implemented", "P1", { session: "s1", head: H3 }),
      ev("pushed", "P1", { head: H3 }),
      reviewEvent("P1", "3", "issues")
    ]
    expect(statusOf(twoFixes, "P1", [["P1", [open(10, "3")]]])).toEqual({ kind: "blocked", reason: "review still finds issues after 2 fixes" })
    const missing = Array.from({ length: LIMITS.missingReviews }, (_, index) => reviewEvent("P1", "1", "missing", `r${index}`))
    expect(kindOf(statusOf([...withPr, ...missing.slice(0, -1)], "P1", [p1Prs]))).toBe("review")
    expect(kindOf(statusOf([...withPr, ...missing], "P1", [p1Prs]))).toBe("blocked")
  })

  it("needs a new attestation at a new head before gating (F2)", () => {
    const attestedOld = [...p1Verified.slice(0, 9), ev("implemented", "P1", { session: "s1", head: H2 }), ev("pushed", "P1", { head: H2 }), reviewEvent("P1", "2", "pass")]
    expect(statusOf(attestedOld, "P1", [["P1", [open(10, "2")]]])).toMatchObject({ kind: "act", action: { kind: "attest", head: H2 } })
  })

  it("waits on pending CI, fixes failed CI, and never gates forever (K4, F4)", () => {
    const ready = p1Verified.slice(0, 9)
    const rule1 = { rule: "1", message: "CI has not finished at head: ci / test" }
    expect(kindOf(statusOf([...ready, gated("P1", "1", "pending", [rule1])], "P1", [p1Prs]))).toBe("gate")
    const failedCi = gated("P1", "1", "failed", [{ rule: "1", message: "CI failed at head: ci / test" }])
    expect(statusOf([...ready, failedCi], "P1", [p1Prs])).toMatchObject({ kind: "act", action: { kind: "fix", cause: "ci" } })
    const waits = Array.from({ length: LIMITS.gateWaits }, () => gated("P1", "1", "pending", [rule1]))
    expect(statusOf([...ready, ...waits], "P1", [p1Prs])).toMatchObject({ kind: "blocked", reason: expect.stringContaining("CI did not pass") })
    const other = gated("P1", "1", "green", [{ rule: "6", message: "src/x.ts is outside P1's writes" }])
    expect(statusOf([...ready, other], "P1", [p1Prs])).toEqual({ kind: "blocked", reason: "the gate holds: src/x.ts is outside P1's writes" })
  })

  it("blocks dependents of a blocked unit and is done when nothing can move", () => {
    const blockedP1 = [started("P1"), ev("blocked", "P1", { reason: "operator stop" })]
    expect(statusOf(blockedP1, "P2")).toEqual({ kind: "blocked", reason: "depends on P1, which is blocked" })
    const p3Blocked = [...blockedP1, started("P3"), ev("blocked", "P3", { reason: "operator stop" })]
    const result = reconcile({ budget: BUDGET, clock: CLOCK, planDigest: PLAN_DIGEST, plan, events: p3Blocked, pullRequests: new Map() })
    expect(result).toMatchObject({ kind: "units", done: true })
  })

  it("holds the whole run for another revision, an unknown unit, or a changed unit (R5, F8)", () => {
    const other = { ...started("P1"), revision: 2 }
    expect(reconcile({ budget: BUDGET, clock: CLOCK, planDigest: PLAN_DIGEST, plan, events: [other], pullRequests: new Map() })).toMatchObject({ kind: "hold" })
    expect(reconcile({ budget: BUDGET, clock: CLOCK, planDigest: PLAN_DIGEST, plan, events: [ev("blocked", "P9", { reason: "x" })], pullRequests: new Map() })).toMatchObject({ kind: "hold" })
    const riskier = parse(PLAN("[permissions]"))
    expect(reconcile({ budget: BUDGET, clock: CLOCK, planDigest: PLAN_DIGEST, plan: riskier, events: [started("P1"), ev("implemented", "P1", { session: "s", head: H1 })], pullRequests: new Map() })).toEqual({
      kind: "hold",
      reasons: ["unit P1 changed since it started; replanning is not supported yet"]
    })
  })
})

describe("parseLedger", () => {
  it("refuses a bad line or an unknown event type instead of skipping it (R4)", () => {
    const good = JSON.stringify({ type: "blocked", unit: "P1", revision: 1, at: "2026-12-07T18:00:00Z", reason: "x" })
    expect(Result.isSuccess(parseLedger(`${good}\n\n`))).toBe(true)
    expect(parseLedger(`${good}\nnot json`)).toEqual(Result.fail([expect.stringContaining("line 2")]))
    expect(Result.isFailure(parseLedger(JSON.stringify({ type: "merged", unit: "P1", revision: 1, at: "2026-12-07T18:00:00Z" })))).toBe(true)
    expect(Result.isFailure(parseLedger(JSON.stringify({ type: "blocked", unit: "P1", revision: 1, at: "2026-12-07T18:00:00Z", reason: "x", extra: 1 })))).toBe(true)
    expect(Result.isFailure(parseLedger(JSON.stringify({ type: "pr", unit: "P1", revision: 1, at: "2026-12-07T18:00:00Z", number: -3 })))).toBe(true)
    expect(Result.isFailure(parseLedger(JSON.stringify({ type: "blocked", unit: "P1", revision: 1, at: "yesterday", reason: "x" })))).toBe(true)
  })

  it("counts each run at its recorded list price, and a run with no usage at the per-run cap", () => {
    const usage = (session: string, costUsd: number) =>
      ev("usage", "P1", { role: "implementer", action: "implement", session, turns: 3, durationMs: 1000, models: [{ model: "m", input: 1, output: 2, cacheRead: 3, cacheWrite: 4, thinking: 0, costUsd }] })
    const dispatched = (session: string) => ev("dispatched", "P1", { role: "implementer", action: "implement", session })
    expect(runSpend([started("P1"), dispatched("a"), usage("a", 0.25), dispatched("b")], 5)).toBe(5.25)
    // A usage event with no dispatch (none should exist) adds nothing.
    expect(runSpend([usage("x", 9)], 5)).toBe(0)
  })

  it("holds agent launches once the run budget is spent, but not the runtime's own steps", () => {
    const failedOnce = [started("P1"), ev("dispatched", "P1", { role: "implementer", action: "implement", session: "a" }), ev("agent-failed", "P1", { role: "implementer", session: "a", reason: "x" })]
    const p1Under = (runUsd: number, events: ReadonlyArray<LedgerEvent>) => {
      const result = reconcile({ budget: { runUsd, perRunUsd: 5 }, clock: CLOCK, planDigest: PLAN_DIGEST, plan, events, pullRequests: new Map() })
      return result.kind === "units" ? result.units.find((entry) => entry.unit === "P1")?.status : result
    }
    expect(p1Under(5, failedOnce)).toEqual({ kind: "waiting", reason: "the run budget is spent: $5.00 of $5 at list price, too little left to launch 1 agent" })
    // $0.09 left is less than any launch is worth.
    expect(p1Under(5.09, failedOnce)).toMatchObject({ kind: "waiting" })
    expect(p1Under(5.1, failedOnce)).toMatchObject({ kind: "act", action: { kind: "implement" } })
    expect(p1Under(1, p1Verified.slice(0, 4))).toMatchObject({ kind: "act", action: { kind: "push" } })
  })

  it("splits what is left among launches, rounded down so the shares never exceed it", () => {
    expect(launchCap({ runUsd: 5, perRunUsd: 5 }, 0, 3)).toBe(1.66)
    expect(launchCap({ runUsd: 50, perRunUsd: 5 }, 0, 2)).toBe(5)
    expect(launchCap({ runUsd: 5, perRunUsd: 5 }, 4.996, 1)).toBe(0)
    expect(launchCap({ runUsd: 5, perRunUsd: 5 }, 9, 1)).toBe(0)
  })

  it("never blocks a unit for runs that died with the runtime (review)", () => {
    const abandoned = (session: string) => [
      ev("dispatched", "P1", { role: "implementer", action: "implement", session }),
      ev("abandoned", "P1", { role: "implementer", session })
    ]
    expect(statusOf([started("P1"), ...abandoned("a"), ...abandoned("b"), ...abandoned("c")], "P1")).toMatchObject({ kind: "act", action: { kind: "implement" } })
  })

  it("numbers fix rounds", () => {
    const reviewed = [...p1Verified.slice(0, 7), reviewEvent("P1", "1", "issues")]
    expect(statusOf(reviewed, "P1", [p1Prs])).toMatchObject({ kind: "act", action: { kind: "fix", round: 1 } })
    const fixed = [...reviewed, ev("dispatched", "P1", { role: "implementer", action: "fix", session: "f1" }), ev("implemented", "P1", { session: "f1", head: H2 })]
    expect(statusOf(fixed, "P1", [p1Prs])).toMatchObject({ kind: "act", action: { kind: "verify" } })
  })

  it("finds runs dispatched without an outcome, and only those (crash recovery)", () => {
    const open = ev("dispatched", "P1", { role: "reviewer", action: "review", session: "rev-2" })
    expect(orphanedRuns(p1Verified)).toEqual([])
    expect(orphanedRuns([...p1Verified, open])).toEqual([{ unit: "P1", revision: 1, role: "reviewer", session: "rev-2" }])
    expect(orphanedRuns([...p1Verified, open, ev("agent-failed", "P1", { role: "reviewer", session: "rev-2", reason: "x" })])).toEqual([])
    expect(orphanedRuns([...p1Verified, open, ev("abandoned", "P1", { role: "reviewer", session: "rev-2" })])).toEqual([])
  })
})

const unitId = Schema.decodeUnknownSync(UnitId)

describe("loopStep", () => {
  const NOW = new Date("2026-12-07T18:00:00Z")
  const units = (statuses: ReadonlyArray<UnitStatus>, done = false) => ({
    reconciliation: { kind: "units" as const, units: statuses.map((status, index) => ({ unit: unitId(`P${index + 1}`), status })), done },
    failures: []
  })
  const gate = { kind: "act" as const, action: { kind: "gate" as const, unit: unitId("P1"), number: 1, head: H1 } }
  const ciWait = (seconds: number): UnitStatus => ({ kind: "polling", reason: "for CI", until: new Date(NOW.getTime() + seconds * 1000) })
  const gatedHold = gated("P1", "1", "pending")

  it("stops on failures, holds, done, nothing to act, and a tick that recorded nothing", () => {
    expect(loopStep({ ...units([gate]), failures: ["x"] }, [gatedHold], NOW)).toMatchObject({ kind: "stop", failed: true })
    expect(loopStep({ reconciliation: { kind: "hold", reasons: ["r"] }, failures: [] }, [], NOW)).toMatchObject({ kind: "stop", failed: false })
    expect(loopStep(units([{ kind: "verified", head: H1 }], true), [], NOW)).toMatchObject({ kind: "stop", reason: "every unit is verified or blocked" })
    expect(loopStep(units([{ kind: "waiting", reason: "w" }]), [], NOW)).toMatchObject({ kind: "stop", reason: "no unit can act; the rest are waiting", failed: false })
    expect(loopStep(units([gate]), [], NOW)).toMatchObject({ kind: "stop", failed: true })
  })

  it("ticks again at once after progress, and sleeps until the earliest gate is due when only CI waits are left", () => {
    expect(loopStep(units([gate, ciWait(30)]), [gatedHold], NOW)).toEqual({ kind: "continue", waitMs: 0 })
    expect(loopStep(units([ciWait(30), ciWait(10), { kind: "waiting", reason: "w" }]), [], NOW)).toEqual({ kind: "continue", waitMs: 10_000 })
    expect(loopStep(units([ciWait(-5)]), [], NOW)).toEqual({ kind: "continue", waitMs: 0 })
  })
})

describe("CI waits spend time, not ticks (review)", () => {
  const p1HeldAt = (at: string) => [...p1Verified.slice(0, 9), ev("gated", "P1", { head: H1, result: "hold", ci: "pending", failures: [], at })]
  const p1At = (now: string, events: ReadonlyArray<LedgerEvent>) => {
    const result = reconcile({ budget: BUDGET, clock: { now: new Date(now), gateIntervalMs: 60_000 }, planDigest: PLAN_DIGEST, plan, events, pullRequests: new Map([[unitId("P1"), [open(10, "1")]]]) })
    return result.kind === "units" ? result.units.find((entry) => entry.unit === "P1")?.status : result
  }

  it("holds a unit's next gate until the interval since its last hold has passed, whatever else acts", () => {
    const held = p1HeldAt("2026-12-07T18:00:00Z")
    expect(p1At("2026-12-07T18:00:30Z", held)).toEqual({ kind: "polling", reason: "for CI; the next gate run is due", until: new Date("2026-12-07T18:01:00Z") })
    expect(p1At("2026-12-07T18:01:00Z", held)).toMatchObject({ kind: "act", action: { kind: "gate" } })
    // Ticks that other units drive spend none of P1's gate runs.
    const busy = [...held, started("P3"), ev("dispatched", "P3", { role: "implementer", action: "implement", session: "p3" })]
    expect(p1At("2026-12-07T18:00:59Z", busy)).toMatchObject({ kind: "polling" })
  })
})

describe("the forge catching up with a push (smoke run)", () => {
  // P1 reviewed with issues at H1, fixed at H2, and H2 pushed at 18:00.
  const fixedAndPushed = [
    ...p1Verified.slice(0, 7),
    reviewEvent("P1", "1", "issues"),
    ev("dispatched", "P1", { role: "implementer", action: "fix", session: "f1" }),
    ev("implemented", "P1", { session: "f1", head: H2 }),
    ev("checked", "P1", { head: H2, outcome: "passed", failures: [] }),
    ev("pushed", "P1", { head: H2, at: "2026-12-07T18:00:00Z" })
  ]
  const p1With = (now: string, forgeHead: string) => {
    const result = reconcile({ budget: BUDGET, clock: { now: new Date(now), gateIntervalMs: 0 }, planDigest: PLAN_DIGEST, plan, events: fixedAndPushed, pullRequests: new Map([[unitId("P1"), [open(10, forgeHead)]]]) })
    return result.kind === "units" ? result.units.find((entry) => entry.unit === "P1")?.status : result
  }

  it("waits while the forge still shows the runtime's earlier head soon after a push", () => {
    expect(p1With("2026-12-07T18:00:02Z", "1")).toEqual({
      kind: "polling",
      reason: `for the forge to show PR #10 at ${H2}; it still shows ${H1}`,
      until: new Date("2026-12-07T18:00:12Z")
    })
    expect(p1With("2026-12-07T18:00:02Z", "2")).toMatchObject({ kind: "act", action: { kind: "review", head: H2 } })
  })

  it("blocks when the lag outlasts its limit, or for a head the runtime never pushed", () => {
    expect(p1With("2026-12-07T18:05:00Z", "1")).toEqual({ kind: "blocked", reason: `PR #10 still shows the runtime's earlier head ${H1}, 5 minutes after it pushed ${H2}` })
    expect(p1With("2026-12-07T18:00:02Z", "3")).toEqual({ kind: "blocked", reason: `PR #10 head ${H3} was not pushed by the runtime` })
  })
})
