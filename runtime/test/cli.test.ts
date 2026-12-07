import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

// Runs the real CLI with Node, against real files, to pin the exit codes.

const CLI = join(import.meta.dirname, "..", "src", "cli.ts")
let dir = ""

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "jimmy-plan-"))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

const SPEC = "# Spec\n"
const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex")

const plan = (approval: string): string => `version: 1
id: demo
revision: 1
spec:
  path: spec.md
${approval}
target: { repo: owner/name, base: main, required_checks: [] }
scenarios:
  S1: Scenario one.
units:
  - id: P1
    title: Unit one
    kind: feature
    depends_on: []
    writes: ["src/**"]
    covers: [S1]
    risk: []
    interaction: false
    verify: [{ kind: unit, run: "check", cwd: "." }]
`

const run = (...args: string[]) => {
  const result = spawnSync(process.execPath, [CLI, "plan", "check", ...args], { cwd: dir, encoding: "utf8" })
  return { status: result.status, out: `${result.stdout}${result.stderr}` }
}

const approval = (hash: string) => `  sha256: ${hash}\n  approved_by: operator\n  approved_at: "2026-12-07T18:00:00Z"`

describe("jimmy plan check", () => {
  it("exits 0 for an approved plan and prints derived properties", () => {
    writeFileSync(join(dir, "spec.md"), SPEC)
    writeFileSync(join(dir, "plan.yaml"), plan(approval(sha256(SPEC))))
    const result = run("plan.yaml")
    expect(result.status).toBe(0)
    expect(result.out).toContain("PASS demo@1 (rules 1-5)")
    expect(result.out).toContain("P1    0     fast    no    auto")
  })

  it("exits 1 when the spec changed after approval", () => {
    writeFileSync(join(dir, "spec.md"), `${SPEC}edited\n`)
    writeFileSync(join(dir, "plan.yaml"), plan(approval(sha256(SPEC))))
    const result = run("plan.yaml")
    expect(result.status).toBe(1)
    expect(result.out).toContain("FAIL rule 1: spec changed since approval")
  })

  it("exits 1, not 2, when the spec is missing", () => {
    writeFileSync(join(dir, "plan.yaml"), plan(approval(sha256(SPEC))))
    const result = run("plan.yaml")
    expect(result.status).toBe(1)
    expect(result.out).toContain("FAIL spec-path")
  })

  it("exits 0 for a draft with --draft and 1 without it", () => {
    writeFileSync(join(dir, "spec.md"), SPEC)
    writeFileSync(join(dir, "plan.yaml"), plan(""))
    expect(run("plan.yaml", "--draft").status).toBe(0)
    expect(run("plan.yaml").status).toBe(1)
  })

  it("exits 2 for a missing plan or an invalid one", () => {
    expect(run("nope.yaml").status).toBe(2)
    writeFileSync(join(dir, "plan.yaml"), "version: 2\n")
    const result = run("plan.yaml")
    expect(result.status).toBe(2)
    expect(result.out).toContain("is not a valid plan")
  })
  it("exits 2, not 1, for usage errors", () => {
    expect(run().status).toBe(2)
    writeFileSync(join(dir, "plan.yaml"), plan(""))
    expect(run("plan.yaml", "--bogus").status).toBe(2)
  })
})
