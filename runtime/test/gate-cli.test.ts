import { spawnSync, execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

// Runs the real CLI with real git. Only gh is a stub, because the forge is the
// one thing these tests cannot run: it prints a fixture pull request.

const CLI = join(import.meta.dirname, "..", "src", "cli.ts")
const SPEC = "# Spec\n"

let root = ""
let repoDir = ""
let planDir = ""
let binDir = ""

const git = (...args: string[]) => execFileSync("git", args, { cwd: repoDir, encoding: "utf8" }).trim()

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "jimmy-gate-cli-"))
  repoDir = join(root, "repo")
  planDir = join(root, "plan")
  binDir = join(root, "bin")
  for (const dir of [repoDir, planDir, binDir]) execFileSync("mkdir", ["-p", dir])
  git("init", "-q", "-b", "main")
  git("config", "user.email", "test@example.com")
  git("config", "user.name", "test")
  writeFileSync(join(repoDir, "README.md"), "readme\n")
  git("add", "-A")
  git("commit", "-qm", "base")
  git("checkout", "-qb", "feature")
  execFileSync("mkdir", ["-p", join(repoDir, "src")])
  writeFileSync(join(repoDir, "src", "a.ts"), "export const a = 1\n")
  git("add", "-A")
  git("commit", "-qm", "feature")
  writeFileSync(join(planDir, "spec.md"), SPEC)
  writeFileSync(join(planDir, "plan.yaml"), `version: 1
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
    title: Unit one
    kind: feature
    depends_on: []
    writes: ["src/**"]
    covers: [S1]
    risk: []
    interaction: false
    verify: [{ kind: unit, run: "pnpm test", cwd: "." }]
`)
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const attestation = (tree: string, range: string) => `\`\`\`jimmy-attestation
version: 1
plan: demo@1
unit: P1
contract:
  interpretation: Adds a.
  keep: [a is 1.]
  reject: [a is never 2.]
checks:
  - { kind: unit, run: "pnpm test", cwd: ".", exit: 0, result: "1 passed", tree: ${tree} }
scenarios:
  - { id: S1, status: covered, evidence: [0] }
challenge:
  status: not_required
review:
  tier: fast
  range: ${range}
  mode: executed
  verdict: pass
  findings: []
gaps: []
\`\`\``

const stubGh = (body: string, exit = 0) => {
  const fixture = join(root, "pr.json")
  writeFileSync(
    fixture,
    JSON.stringify({
      state: "OPEN",
      isDraft: false,
      headRefOid: git("rev-parse", "feature"),
      baseRefName: "main",
      baseRefOid: git("rev-parse", "main"),
      body,
      statusCheckRollup: [{ __typename: "CheckRun", name: "test", workflowName: "ci", status: "COMPLETED", conclusion: "SUCCESS", startedAt: "2026-12-07T10:00:00Z" }],
      url: "ignored by the gate"
    })
  )
  const script = join(binDir, "gh")
  writeFileSync(script, `#!/bin/sh\n${exit === 0 ? `cat '${fixture}'` : "echo 'gh: not found' >&2"}\nexit ${exit}\n`)
  chmodSync(script, 0o755)
}

const gate = (...args: string[]) => {
  const result = spawnSync(process.execPath, [CLI, "gate", ...args], {
    cwd: repoDir,
    encoding: "utf8",
    env: { ...process.env, PATH: `${binDir}:${process.env.PATH ?? ""}` }
  })
  return { status: result.status, out: `${result.stdout}${result.stderr}` }
}

describe("jimmy gate", () => {
  it("exits 0 and prints the runtime fields for an attested head", () => {
    const head = git("rev-parse", "feature")
    const base = git("rev-parse", "main")
    stubGh(`Adds a.\n\n${attestation(head, `${base}..${head}`)}\n`)
    const result = gate("7", "--plan", join(planDir, "plan.yaml"))
    expect(result.out).toContain("PASS PR #7: P1 of demo@1")
    expect(result.out).toContain(`head: ${head}`)
    expect(result.out).toContain("Merge: auto.")
    expect(result.out).toContain("Not observed: review and challenge results are agent-reported")
    expect(result.out).toContain("target.required_checks is empty")
    expect(result.status).toBe(0)
  })

  it("exits 1 for checks attested at another tree", () => {
    const head = git("rev-parse", "feature")
    const base = git("rev-parse", "main")
    stubGh(attestation(base, `${base}..${head}`))
    const result = gate("7", "--plan", join(planDir, "plan.yaml"))
    expect(result.out).toContain("FAIL rule 2")
    expect(result.status).toBe(1)
  })

  it("exits 1 when a required check never reported, and stops printing that limit", () => {
    const planFile = join(planDir, "plan.yaml")
    writeFileSync(planFile, readFileSync(planFile, "utf8").replace("required_checks: []", "required_checks: [ci / e2e]"))
    const head = git("rev-parse", "feature")
    const base = git("rev-parse", "main")
    stubGh(attestation(head, `${base}..${head}`))
    const result = gate("7", "--plan", planFile)
    expect(result.out).toContain("FAIL rule 1: required check ci / e2e did not report at head")
    expect(result.out).not.toContain("required_checks is empty")
    expect(result.status).toBe(1)
  })

  it("exits 1 when the PR body has no attestation", () => {
    stubGh("No block here.")
    const result = gate("7", "--plan", join(planDir, "plan.yaml"))
    expect(result.out).toContain("FAIL attestation: the PR body has no jimmy-attestation block")
    expect(result.status).toBe(1)
  })

  it("exits 2 when gh fails, never 0", () => {
    stubGh("", 1)
    const result = gate("7", "--plan", join(planDir, "plan.yaml"))
    expect(result.out).toContain("gh: not found")
    expect(result.status).toBe(2)
  })

  it("exits 2 for usage errors and an unreadable plan", () => {
    expect(gate("7").status).toBe(2)
    expect(gate("seven", "--plan", "plan.yaml").status).toBe(2)
    stubGh("")
    expect(gate("7", "--plan", join(planDir, "missing.yaml")).status).toBe(2)
  })
})
