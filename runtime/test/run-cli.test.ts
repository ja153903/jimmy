import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Result } from "effect"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { parsePlanText } from "../src/plan/load.ts"
import { unitFingerprint } from "../src/run/ledger.ts"

// Runs the real CLI. gh is a stub that prints one PR for any branch.

const CLI = join(import.meta.dirname, "..", "src", "cli.ts")
const SPEC = "# Spec\n"
const HEAD = "1".repeat(40)

const PLAN = `version: 1
id: demo
revision: 1
spec:
  path: spec.md
  sha256: ${createHash("sha256").update(SPEC).digest("hex")}
  approved_by: operator
  approved_at: "2026-12-07T18:00:00Z"
target: { repo: owner/name, base: main, required_checks: [] }
scenarios:
  S1: One.
units:
  - id: P1
    title: Root
    kind: interface
    depends_on: []
    writes: ["src/a/**"]
    covers: []
    risk: []
    interaction: false
    verify: [{ kind: unit, run: "pnpm test", cwd: "." }]
  - id: P2
    title: Child
    kind: feature
    depends_on: [P1]
    writes: ["src/b/**"]
    covers: [S1]
    risk: []
    interaction: false
    verify: [{ kind: unit, run: "pnpm test", cwd: "." }]
`

let dir = ""
let bin = ""

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "jimmy-run-"))
  bin = join(dir, "bin")
  mkdirSync(bin)
  writeFileSync(join(dir, "spec.md"), SPEC)
  writeFileSync(join(dir, "plan.yaml"), PLAN)
  const list = JSON.stringify([
    { number: 3, headRefOid: HEAD, state: "OPEN", isDraft: false, baseRefName: "main", headRepositoryOwner: { login: "owner" } },
    { number: 4, headRefOid: HEAD, state: "OPEN", isDraft: false, baseRefName: "main", headRepositoryOwner: { login: "someone-else" } }
  ])
  writeFileSync(join(dir, "prs.json"), list)
  writeFileSync(join(bin, "gh"), `#!/bin/sh\ncat '${join(dir, "prs.json")}'\n`)
  chmodSync(join(bin, "gh"), 0o755)
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

const p1 = (() => {
  const parsed = parsePlanText(PLAN)
  if (Result.isFailure(parsed)) throw new Error(parsed.failure.join("\n"))
  const unit = parsed.success.units[0]
  if (unit === undefined) throw new Error("no unit")
  return unit
})()

const line = (fields: Record<string, unknown>) =>
  JSON.stringify({ unit: "P1", revision: 1, at: "2026-12-07T18:00:00Z", ...fields })

const run = (...args: string[]) => {
  const result = spawnSync(process.execPath, [CLI, "run", "plan.yaml", ...args], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ""}` }
  })
  return { status: result.status, out: `${result.stdout}${result.stderr}` }
}

describe("jimmy run --dry-run", () => {
  it("prints the first actions for an empty ledger", () => {
    const result = run("--dry-run")
    expect(result.out).toContain("DRY RUN demo@1")
    expect(result.out).toMatch(/P1\s+next\s+start jimmy\/demo\/P1 from main/)
    expect(result.out).toMatch(/P2\s+waiting\s+waits for P1 to be verified/)
    expect(result.status).toBe(0)
  })

  it("adopts the runtime's own PR from the forge and writes nothing (R7)", () => {
    const ledger = [
      line({ type: "started", branch: "jimmy/demo/P1", parent: "main", fingerprint: unitFingerprint(p1), planDigest: createHash("sha256").update(PLAN).digest("hex") }),
      line({ type: "implemented", session: "s1", head: HEAD }),
      line({ type: "checked", head: HEAD, outcome: "passed", failures: [] }),
      line({ type: "pushed", head: HEAD })
    ].join("\n")
    writeFileSync(join(dir, "ledger.jsonl"), `${ledger}\n`)
    const result = run("--dry-run")
    expect(result.out).toMatch(/P1\s+next\s+record PR #3/)
    expect(result.status).toBe(0)
    expect(readFileSync(join(dir, "ledger.jsonl"), "utf8")).toBe(`${ledger}\n`)
  })

  it("exits 2 for a malformed ledger and without --dry-run", () => {
    writeFileSync(join(dir, "ledger.jsonl"), `${line({ type: "merged" })}\n`)
    const bad = run("--dry-run")
    expect(bad.out).toContain("is not a valid ledger")
    expect(bad.status).toBe(2)
    expect(run().status).toBe(2)
  })

  it("exits 1 for a plan that fails plan check in stack mode", () => {
    writeFileSync(join(dir, "plan.yaml"), PLAN.replace("depends_on: [P1]", "depends_on: [P1, P1]"))
    expect(run("--dry-run").status).toBe(1)
  })
})
