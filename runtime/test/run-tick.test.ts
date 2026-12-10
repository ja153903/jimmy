import { execFileSync, spawn, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

// Runs real ticks of `jimmy run` against real git repositories and the real
// sandbox runtime. claude and gh are stubs: claude records its argv and
// environment and answers per role; gh keeps PRs in a JSON file.

const CLI = join(import.meta.dirname, "..", "src", "cli.ts")
const SPEC = "# Spec\n\nP1 writes src/a/x.txt.\n"

const plan = (verify: string, risk: string, cwd: string) => `version: 1
id: demo
revision: 1
spec:
  path: spec.md
  sha256: ${createHash("sha256").update(SPEC).digest("hex")}
  approved_by: operator
  approved_at: "2026-12-07T18:00:00Z"
target: { repo: owner/name, base: main, required_checks: [] }
scenarios:
  S1: The file exists.
units:
  - id: P1
    title: Root
    kind: feature
    depends_on: []
    writes: ["src/a/**"]
    covers: [S1]
    risk: ${risk}
    interaction: false
    verify: [{ kind: unit, run: "${verify}", cwd: "${cwd}" }]
`

const CLAUDE_STUB = `#!/usr/bin/env node
const { execFileSync } = require("node:child_process")
const { writeFileSync, mkdirSync } = require("node:fs")
const args = process.argv.slice(2)
const session = args[args.indexOf("--session-id") + 1]
const prompt = args[args.length - 1]
const record = process.env.STUB_RECORD
mkdirSync(record, { recursive: true })
writeFileSync(record + "/" + session + ".json", JSON.stringify({ args, cwd: process.cwd(), ghToken: process.env.GH_TOKEN ?? null }))
const mode = require("node:fs").existsSync(process.env.STUB_MODE) ? require("node:fs").readFileSync(process.env.STUB_MODE, "utf8").trim() : ""
let output
if (mode === "garbage") {
  process.stdout.write("not json")
  process.exit(0)
} else if (prompt.startsWith("You are writing")) {
  output = { interpretation: "Write the file.", keep: ["the file exists"], reject: ["other paths"] }
} else if (prompt.startsWith("Implement") && mode === "blocked") {
  output = { scenarios: [], gaps: [], findings: [], blocked: { reason: "the sandbox cannot reach registry.npmjs.org" } }
} else if (prompt.startsWith("Implement") && mode === "no-commit") {
  output = { contract: { interpretation: "Write the file.", keep: ["the file exists"], reject: ["other paths"] }, scenarios: [], gaps: [], findings: [] }
} else if (prompt.startsWith("Implement")) {
  mkdirSync("src/a", { recursive: true })
  writeFileSync("src/a/x.txt", "hello\\n")
  execFileSync("git", ["add", "src/a/x.txt"])
  execFileSync("git", ["commit", "-q", "-m", "P1"])
  const contract = prompt.includes("There is no contract yet") ? { contract: { interpretation: "Write the file.", keep: ["the file exists"], reject: ["other paths"] } } : {}
  output = { ...contract, scenarios: [{ id: "S1", status: "covered", evidence: [0] }], gaps: [], findings: [] }
} else {
  output = { verdict: "pass", findings: [] }
}
if (mode === "problems") output = { ...output, problems: ["git config --global was denied"] }
const modelUsage = { "claude-opus-5-5": { inputTokens: 10, outputTokens: 20, cacheReadInputTokens: 3000, cacheCreationInputTokens: 400, thinkingTokens: 5, costUSD: 0.25 } }
process.stdout.write(JSON.stringify({ is_error: false, subtype: "success", session_id: session, num_turns: 2, duration_ms: 1500, modelUsage, structured_output: output }))
`

const GH_STUB = `#!/usr/bin/env node
const { execFileSync } = require("node:child_process")
const { readFileSync, writeFileSync, existsSync } = require("node:fs")
const file = process.env.STUB_GH
const state = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { prs: [] }
const save = () => writeFileSync(file, JSON.stringify(state))
const sha = (ref) => execFileSync("git", ["-C", process.env.STUB_ORIGIN, "rev-parse", ref], { encoding: "utf8" }).trim()
const args = process.argv.slice(2)
const flag = (name) => args[args.indexOf(name) + 1]
const stdin = () => readFileSync(0, "utf8")
const [group, verb] = args
if (group === "pr" && verb === "list") {
  const prs = state.prs.filter((pr) => pr.head === flag("--head"))
  process.stdout.write(JSON.stringify(prs.map((pr) => ({ number: pr.number, headRefOid: sha("refs/heads/" + pr.head), state: "OPEN", isDraft: false, baseRefName: pr.base, headRepositoryOwner: { login: "owner" } }))))
} else if (group === "pr" && verb === "create") {
  const number = state.prs.length + 1
  state.prs.push({ number, head: flag("--head"), base: flag("--base"), body: stdin() })
  save()
  process.stdout.write("https://github.com/owner/name/pull/" + number + "\\n")
} else if (group === "pr" && verb === "edit") {
  state.prs.find((pr) => pr.number === Number(args[2])).body = stdin()
  save()
} else if (group === "pr" && verb === "view") {
  const pr = state.prs.find((candidate) => candidate.number === Number(args[2]))
  const stubMode = existsSync(process.env.STUB_MODE) ? readFileSync(process.env.STUB_MODE, "utf8").trim() : ""
  const noCi = stubMode === "no-ci"
  process.stdout.write(JSON.stringify({ state: "OPEN", isDraft: false, headRefOid: stubMode === "stale-view" ? "a".repeat(40) : sha("refs/heads/" + pr.head), baseRefName: pr.base, baseRefOid: sha("refs/heads/" + pr.base), body: pr.body, statusCheckRollup: noCi ? [] : [{ __typename: "CheckRun", name: "test", workflowName: "ci", status: "COMPLETED", conclusion: "SUCCESS", startedAt: "2026-12-07T18:00:00Z" }] }))
} else {
  process.stderr.write("gh stub: unexpected " + args.join(" ") + "\\n")
  process.exit(1)
}
`

let dir = ""
let repo = ""

// A fresh CI runner has no git identity, so every commit here names one.
const GIT_IDENTITY = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" }
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", env: { ...process.env, ...GIT_IDENTITY } }).trim()

const setup = (verify: string, risk = "[]", cwd = ".") => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "jimmy-tick-")))
  const bin = join(dir, "bin")
  mkdirSync(bin)
  writeFileSync(join(bin, "claude"), CLAUDE_STUB)
  writeFileSync(join(bin, "gh"), GH_STUB)
  chmodSync(join(bin, "claude"), 0o755)
  chmodSync(join(bin, "gh"), 0o755)
  const origin = join(dir, "origin.git")
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin])
  repo = join(dir, "repo")
  execFileSync("git", ["init", "-q", "-b", "main", repo])
  mkdirSync(join(repo, "plan"))
  writeFileSync(join(repo, "plan", "spec.md"), SPEC)
  writeFileSync(join(repo, "plan", "plan.yaml"), plan(verify, risk, cwd))
  writeFileSync(join(repo, ".gitignore"), "plan/ledger.jsonl\n")
  git(repo, "add", ".")
  git(repo, "commit", "-q", "-m", "plan")
  git(repo, "remote", "add", "origin", origin)
  git(repo, "push", "-q", "origin", "main")
}

const env = () => ({
  ...process.env,
  PATH: `${join(dir, "bin")}:${process.env.PATH ?? ""}`,
  XDG_STATE_HOME: join(dir, "state"),
  STUB_RECORD: join(dir, "record"),
  STUB_GH: join(dir, "gh.json"),
  STUB_MODE: join(dir, "mode"),
  STUB_ORIGIN: join(dir, "origin.git"),
  GH_TOKEN: "secret-token",
  ...GIT_IDENTITY
})

const tick = (...flags: string[]) => {
  const args = flags.includes("--dry-run") || flags.includes("--loop") ? flags.filter((flag) => flag !== "--loop") : ["--once", ...flags]
  const result = spawnSync(process.execPath, [CLI, "run", "plan/plan.yaml", ...args], { cwd: repo, encoding: "utf8", env: env() })
  return { status: result.status, out: `${result.stdout}${result.stderr}` }
}

const ledgerTypes = () =>
  readFileSync(join(repo, "plan", "ledger.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((line) => String(JSON.parse(line).type))

type Recorded = { readonly args: ReadonlyArray<string>; readonly cwd: string; readonly ghToken: string | null }

const recorded = (): ReadonlyArray<Recorded> =>
  readdirSync(join(dir, "record")).map((name) => JSON.parse(readFileSync(join(dir, "record", name), "utf8")))

const flagValue = (args: ReadonlyArray<string>, name: string) => args[args.indexOf(name) + 1]

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe("jimmy run, one tick at a time", () => {
  beforeEach(() => setup("test -f src/a/x.txt"))

  it("walks a fast unit from start to verified (K1, K2)", { timeout: 120_000 }, () => {
    const outputs = Array.from({ length: 8 }, () => tick())
    outputs.forEach((output) => expect(output.status, output.out).toBe(0))
    expect(ledgerTypes()).toEqual([
      "started",
      "dispatched",
      "usage",
      "contract",
      "implemented",
      "checked",
      "pushed",
      "pr",
      "dispatched",
      "usage",
      "review",
      "attested",
      "gated"
    ])
    const last = tick()
    expect(last.out).toMatch(/P1\s+verified/)
    expect(last.out).toContain("Done")
    // Tokens by stage, from each run's modelUsage; spend at list price.
    expect(last.out).toContain("Spent $0.50 of the $50 run budget at list price.")
    expect(last.out).toContain("P1 implement: 1 run, in 10, out 20, thinking 5, cache read 3.0k, cache write 400")
    expect(last.out).toContain("P1 review: 1 run,")

    const ledger = readFileSync(join(repo, "plan", "ledger.jsonl"), "utf8")
    const head = git(join(dir, "origin.git"), "rev-parse", "refs/heads/jimmy/demo/P1")
    const lastEvent = JSON.parse(ledger.trim().split("\n").at(-1) ?? "{}")
    expect(lastEvent).toMatchObject({ type: "gated", head, result: "pass", ci: "green", failures: [] })
    // Clones are gone once their outcome is recorded.
    for (const name of ["clones", "review", "verify"]) {
      const path = join(dir, "state", "jimmy", "demo", name)
      expect(existsSync(path) ? readdirSync(path) : []).toEqual([])
    }
  })

  it("launches each role sandboxed, without a GitHub token, outside the repository (F10)", { timeout: 120_000 }, () => {
    for (let index = 0; index < 6; index += 1) expect(tick().status).toBe(0)
    const runs = recorded()
    // The implementer runs Claude Code's default agent; the runtime already owns review and verify.
    const implementer = runs.find((run) => run.args.at(-1)?.startsWith("Implement") === true)
    const reviewer = runs.find((run) => flagValue(run.args, "--agent") === "jimmy:reviewer")
    if (implementer === undefined || reviewer === undefined) throw new Error(`missing runs: ${JSON.stringify(runs)}`)
    for (const run of [implementer, reviewer]) {
      expect(run.ghToken).toBeNull()
      expect(run.cwd.startsWith(join(dir, "state", "jimmy", "demo"))).toBe(true)
      expect(flagValue(run.args, "--setting-sources")).toBe("")
      expect(flagValue(run.args, "--permission-mode")).toBe("auto")
      expect(run.args).toContain("--strict-mcp-config")
      // claude's strict schema validation rejects prefixItems.
      expect(flagValue(run.args, "--json-schema")).not.toContain("prefixItems")
      expect(run.args).toContain("Bash(git push:*)")
      const settings = JSON.parse(flagValue(run.args, "--settings") ?? "{}")
      expect(settings.sandbox).toMatchObject({ enabled: true, allowUnsandboxedCommands: false, network: { allowedDomains: [] } })
      expect(settings.permissions.blockWritesOutsideWorkingDirectories).toBe(true)
      expect(settings.sandbox.filesystem.denyRead).toContain(join(repo, "plan", "ledger.jsonl"))
    }
    expect(implementer.args).not.toContain("--agent")
    expect(implementer.args.at(-1)).toContain("This run ends at $5 of model spend or after 1h (at 20")
    expect(implementer.args.at(-1)).toContain("The plan's whole run has $50 left of its $50 budget")
    expect(flagValue(implementer.args, "--max-budget-usd")).toBe("5.00")
    expect(flagValue(implementer.args, "--json-schema")).toContain('"problems"')
    expect(implementer.args).not.toContain("Edit")
    expect(reviewer.args).toContain("Edit")
    expect(flagValue(reviewer.args, "--model")).toBe("sonnet")
  })
})

describe("jimmy run verify", () => {
  beforeEach(() => setup("test -f src/a/missing.txt"))

  it("sends a unit whose verify fails in the sandbox back to its implementer (F3)", { timeout: 120_000 }, () => {
    for (let index = 0; index < 3; index += 1) expect(tick().status).toBe(0)
    const ledger = readFileSync(join(repo, "plan", "ledger.jsonl"), "utf8")
    expect(ledger).toContain('"outcome":"failed"')
    expect(tick().out).toMatch(/P1\s+next\s+implementer fixes failing verify commands \(round 1\)/)
    expect(tick().status).toBe(0)
    const fixer = recorded().find((run) => run.args.at(-1)?.includes("The unit's verify commands failed") === true)
    expect(fixer?.args.at(-1)).toContain("This is fix round 1 of 2.")
  })
})

const ledgerText = () => readFileSync(join(repo, "plan", "ledger.jsonl"), "utf8")

describe("jimmy run refuses what it did not do", () => {
  beforeEach(() => setup("test -f src/a/x.txt"))

  it("blocks after the implementer twice leaves no commit or answers garbage (R1, F4)", { timeout: 120_000 }, () => {
    expect(tick().status).toBe(0)
    writeFileSync(join(dir, "mode"), "no-commit")
    expect(tick().status).toBe(0)
    expect(ledgerText()).toContain("did not move from")
    writeFileSync(join(dir, "mode"), "garbage")
    expect(tick().status).toBe(0)
    expect(ledgerText()).toContain("without JSON output")
    expect(ledgerTypes().filter((type) => type === "implemented")).toEqual([])
    expect(tick().out).toMatch(/P1\s+blocked\s+the implementer failed 2 times in a row/)
  })

  it("holds the unit at once when the implementer reports a problem outside the code", { timeout: 120_000 }, () => {
    expect(tick().status).toBe(0)
    writeFileSync(join(dir, "mode"), "blocked")
    expect(tick().status).toBe(0)
    // The blocked report also closes its session as a failed run.
    expect(ledgerTypes().slice(-2)).toEqual(["blocked", "agent-failed"])
    expect(ledgerTypes().filter((type) => type === "implemented")).toEqual([])
    expect(tick().out).toMatch(/P1\s+blocked\s+the implementer reported: the sandbox cannot reach registry.npmjs.org/)
  })

  it("blocks a push when the remote branch is not where the runtime left it (R3)", { timeout: 120_000 }, () => {
    for (let index = 0; index < 3; index += 1) expect(tick().status).toBe(0)
    git(repo, "push", "-q", "origin", "main:refs/heads/jimmy/demo/P1")
    expect(tick().status).toBe(0)
    expect(ledgerTypes().at(-1)).toBe("blocked")
    expect(ledgerText()).toContain("moved outside the runtime")
  })

  it("records no gate result when the forge shows the PR at another head (review)", { timeout: 120_000 }, () => {
    for (let index = 0; index < 7; index += 1) expect(tick().status).toBe(0)
    expect(ledgerTypes().at(-1)).toBe("attested")
    writeFileSync(join(dir, "mode"), "stale-view")
    const lagging = tick()
    expect(lagging.status).toBe(2)
    expect(lagging.out).toContain(`the forge shows PR #1 at ${"a".repeat(40)}`)
    expect(ledgerTypes().at(-1)).toBe("attested")
    rmSync(join(dir, "mode"))
    expect(tick().status).toBe(0)
    expect(JSON.parse(ledgerText().trim().split("\n").at(-1) ?? "{}")).toMatchObject({ type: "gated", result: "pass" })
  })

  it("blocks when the PR's attestation block is not the one the runtime wrote (R5, F6)", { timeout: 120_000 }, () => {
    for (let index = 0; index < 7; index += 1) expect(tick().status).toBe(0)
    const state = JSON.parse(readFileSync(join(dir, "gh.json"), "utf8"))
    state.prs[0].body = state.prs[0].body.replace('"gaps": []', '"gaps": ["edited by someone else"]')
    writeFileSync(join(dir, "gh.json"), JSON.stringify(state))
    expect(tick().status).toBe(0)
    const gated = JSON.parse(ledgerText().trim().split("\n").at(-1) ?? "{}")
    expect(gated).toMatchObject({ type: "gated", result: "hold", failures: [{ rule: "attestation" }] })
    expect(tick().out).toMatch(/P1\s+blocked\s+the gate holds: PR #1's attestation block is not the one the runtime wrote/)
  })
})

describe("jimmy run, a unit with risk", () => {
  beforeEach(() => setup("test -f src/a/x.txt", "[retries]"))

  it("implements a risk unit with its own contract, then gets a deep review (R6)", { timeout: 180_000 }, () => {
    for (let index = 0; index < 8; index += 1) expect(tick().status).toBe(0)
    expect(ledgerTypes()).toEqual(["started", "dispatched", "usage", "contract", "implemented", "checked", "pushed", "pr", "dispatched", "usage", "review", "attested", "gated"])
    expect(JSON.parse(ledgerText().trim().split("\n").at(-1) ?? "{}")).toMatchObject({ result: "pass" })
    const implementer = recorded().find((run) => run.args.at(-1)?.startsWith("Implement") === true)
    expect(implementer?.args.at(-1)).toContain("There is no contract yet: return one in contract.")
    const reviewer = recorded().find((run) => run.args.at(-1)?.startsWith("Review") === true)
    // The reviewer agent pins no model, so the deep tier names one, and it checks the implementer's reading of the spec.
    expect(flagValue(reviewer?.args ?? [], "--model")).toBe("opus")
    expect(reviewer?.args.at(-1)).toContain("a correct implementation of a wrong reading is a finding")
    expect(recorded().filter((run) => run.args.at(-1)?.startsWith("Challenge") === true)).toEqual([])
  })
})

describe("jimmy run settles every action", () => {
  it("fails a verify command that hangs, after its timeout (review 1)", { timeout: 120_000 }, () => {
    setup("sleep 60")
    for (let index = 0; index < 3; index += 1) expect(tick("--check-timeout-seconds", "2").status).toBe(0)
    expect(ledgerText()).toMatch(/"outcome":"failed","failures":\["check 0 \(sleep 60\) did not finish within 2s"\]/)
  })

  it("fails a check whose cwd the commit does not have, instead of calling it an infrastructure error (review 2)", { timeout: 120_000 }, () => {
    setup("true", "[]", "packages/missing")
    for (let index = 0; index < 3; index += 1) expect(tick().status).toBe(0)
    expect(ledgerText()).toContain('"outcome":"failed"')
    expect(ledgerText()).toContain("its cwd packages/missing does not exist")
  })

  it("ends the session when the runtime cannot record an agent's result (review 3)", { timeout: 120_000 }, () => {
    setup("test -f src/a/x.txt")
    expect(tick().status).toBe(0)
    // The runtime's records directory is a file, so saving the output fails.
    writeFileSync(join(dir, "state", "jimmy", "demo", "runs"), "")
    const failed = tick()
    expect(failed.status).toBe(2)
    expect(failed.out).toContain("P1 implement")
    expect(ledgerTypes().at(-1)).toBe("agent-failed")
    expect(tick("--dry-run").out).toMatch(/P1\s+next\s+implement/)
  })
})

describe("jimmy run --ci-optional", () => {
  beforeEach(() => setup("test -f src/a/x.txt"))

  it("verifies a unit whose PR has no CI only when the operator makes CI optional", { timeout: 120_000 }, () => {
    writeFileSync(join(dir, "mode"), "no-ci")
    for (let index = 0; index < 8; index += 1) expect(tick().status).toBe(0)
    expect(JSON.parse(ledgerText().trim().split("\n").at(-1) ?? "{}")).toMatchObject({ type: "gated", result: "hold", ci: "none" })
    expect(tick("--ci-optional").status).toBe(0)
    expect(JSON.parse(ledgerText().trim().split("\n").at(-1) ?? "{}")).toMatchObject({ type: "gated", result: "pass", ci: "none" })
    expect(tick("--dry-run").out).toMatch(/P1\s+verified/)
  })
})

describe("jimmy run budgets and problem reports", () => {
  beforeEach(() => setup("test -f src/a/x.txt"))

  it("caps a launch at what the run budget has left, and keeps running the runtime's own steps once it is spent", { timeout: 120_000 }, () => {
    expect(tick("--run-budget-usd", "3").status).toBe(0)
    expect(tick("--run-budget-usd", "3").status).toBe(0)
    const [implementer] = recorded()
    expect(flagValue(implementer?.args ?? [], "--max-budget-usd")).toBe("3.00")
    expect(implementer?.args.at(-1)).toContain("This run ends at $3 of model spend")
    // The implementation recorded $0.25, so a $0.25 run budget is spent.
    expect(tick("--run-budget-usd", "0").out).toMatch(/P1\s+next\s+run the verify commands/)
    // No lock or pending lock file is left behind.
    expect(readdirSync(join(dir, "state", "jimmy", "demo")).filter((name) => name.startsWith("lock"))).toEqual([])
  })

  it("records problems an agent reports and still takes its result", { timeout: 120_000 }, () => {
    expect(tick().status).toBe(0)
    writeFileSync(join(dir, "mode"), "problems")
    const output = tick()
    expect(output.status, output.out).toBe(0)
    expect(ledgerTypes().slice(-4)).toEqual(["usage", "problems", "contract", "implemented"])
    expect(output.out).toContain("Agents reported problems:\n  P1 implementer: git config --global was denied")
  })
})

describe("jimmy run crash recovery", () => {
  beforeEach(() => setup("test -f src/a/x.txt"))

  const appendLedger = (event: Record<string, unknown>) =>
    writeFileSync(join(repo, "plan", "ledger.jsonl"), `${ledgerText()}${JSON.stringify({ unit: "P1", revision: 1, at: "2026-12-07T18:00:00Z", ...event })}\n`)

  const leftover = (plan: string) => {
    const path = join(dir, "state", "jimmy", plan, "clones", "stale")
    mkdirSync(path, { recursive: true })
    writeFileSync(join(path, "f"), "x")
    return path
  }

  it("sweeps its own plan's crash leftovers at the start of a tick, and no other plan's", { timeout: 120_000 }, () => {
    const own = leftover("demo")
    const other = leftover("other")
    expect(tick().status).toBe(0)
    expect(existsSync(own)).toBe(false)
    expect(existsSync(join(other, "f"))).toBe(true)
    // The marker jimmy clean reads to tell whether the plan can still resume.
    expect(JSON.parse(readFileSync(join(dir, "state", "jimmy", "demo", "plan.json"), "utf8"))).toEqual({
      planPath: join(realpathSync(repo), "plan", "plan.yaml"),
      repo: realpathSync(repo)
    })
  })

  it("sweeps nothing while another live run holds the plan lock", { timeout: 120_000 }, () => {
    const own = leftover("demo")
    const holder = spawn("sleep", ["60"])
    try {
      writeFileSync(join(dir, "state", "jimmy", "demo", "lock"), String(holder.pid))
      // The holder's marker; a refused run must not overwrite it.
      const markerPath = join(dir, "state", "jimmy", "demo", "plan.json")
      const holderMarker = JSON.stringify({ planPath: "/elsewhere/plan/plan.yaml", repo: "/elsewhere" })
      writeFileSync(markerPath, holderMarker)
      const output = tick()
      expect(output.status, output.out).toBe(2)
      expect(output.out).toContain(`another jimmy run (pid ${holder.pid})`)
      expect(existsSync(join(own, "f"))).toBe(true)
      expect(readFileSync(markerPath, "utf8")).toBe(holderMarker)
    } finally {
      holder.kill()
    }
  })

  it("fails a run an earlier process left without an outcome, then carries on", { timeout: 120_000 }, () => {
    expect(tick().status).toBe(0)
    appendLedger({ type: "dispatched", role: "implementer", action: "implement", session: "lost" })
    expect(tick("--dry-run").out).toMatch(/P1\s+running\s+implementer session lost/)
    expect(tick().status).toBe(0)
    expect(ledgerText()).toContain('"type":"abandoned","unit":"P1","revision":1')
    expect(ledgerTypes().slice(-6)).toEqual(["dispatched", "abandoned", "dispatched", "usage", "contract", "implemented"])
    // The lost run spent nothing anyone measured, so it counts at the cap.
    expect(tick("--dry-run").out).toContain("Spent $5.25 of the $50 run budget at list price; 1 run recorded no usage and count at $5 each.")
  })

  it("records a push that landed before the runtime could record it", { timeout: 120_000 }, () => {
    for (let index = 0; index < 3; index += 1) expect(tick().status).toBe(0)
    const implemented = ledgerText().trim().split("\n").map((line) => JSON.parse(line)).find((event) => event.type === "implemented")
    git(repo, "push", "-q", "origin", `refs/jimmy/demo/P1/h/${implemented.head}:refs/heads/jimmy/demo/P1`)
    expect(tick().status).toBe(0)
    expect(JSON.parse(ledgerText().trim().split("\n").at(-1) ?? "{}")).toMatchObject({ type: "pushed", head: implemented.head })
  })

  it("refuses to run beside a live runtime and takes over a lock its owner left behind", { timeout: 120_000 }, () => {
    const lock = join(dir, "state", "jimmy", "demo", "lock")
    mkdirSync(join(dir, "state", "jimmy", "demo"), { recursive: true })
    writeFileSync(lock, String(process.pid))
    const refused = tick()
    expect(refused.status).toBe(2)
    expect(refused.out).toContain(`another jimmy run (pid ${process.pid}) holds ${lock}`)
    expect(existsSync(join(repo, "plan", "ledger.jsonl"))).toBe(false)
    // A pid no process has: the lock is stale.
    writeFileSync(lock, "2147483646")
    expect(tick().status).toBe(0)
    expect(ledgerTypes()).toEqual(["started"])
    expect(existsSync(lock)).toBe(false)
  })
})

describe("jimmy run, looping", () => {
  beforeEach(() => setup("test -f src/a/x.txt"))

  it("runs ticks until the unit is verified, in one invocation", { timeout: 120_000 }, () => {
    const output = tick("--loop", "--poll-seconds", "0")
    expect(output.status, output.out).toBe(0)
    expect(output.out).toContain("tick 1: P1 start jimmy/demo/P1 from main")
    expect(output.out).toMatch(/P1\s+verified/)
    expect(output.out).toContain("Stopped: every unit is verified or blocked.")
    expect(ledgerTypes().at(-1)).toBe("gated")
    expect(existsSync(join(dir, "state", "jimmy", "demo", "lock"))).toBe(false)
  })

  it("waits on CI between gate runs, then stops once the unit is blocked", { timeout: 240_000 }, () => {
    // --poll-seconds 0 keeps the test fast; the reconciler tests cover the spacing.
    writeFileSync(join(dir, "mode"), "no-ci")
    const output = tick("--loop", "--poll-seconds", "0")
    expect(output.status, output.out).toBe(0)
    expect(ledgerTypes().filter((type) => type === "gated")).toHaveLength(30)
    expect(output.out).toMatch(/P1\s+blocked\s+CI did not pass after 30 gate runs/)
  })

  it("sleeps until the next gate run is due instead of gating again at once", { timeout: 120_000 }, () => {
    writeFileSync(join(dir, "mode"), "no-ci")
    const output = spawnSync(process.execPath, [CLI, "run", "plan/plan.yaml", "--poll-seconds", "2"], { cwd: repo, encoding: "utf8", env: env(), timeout: 30_000 })
    // Still waiting on CI when the timeout stops it: a few gate runs, spaced out, not 30.
    expect(output.status).toBe(130)
    // Interrupted mid-wait, it still released the lock.
    expect(existsSync(join(dir, "state", "jimmy", "demo", "lock"))).toBe(false)
    const gates = ledgerTypes().filter((type) => type === "gated").length
    // Spaced 2s apart inside a 30s window: at most 30 / 2 + 1 gate runs.
    expect(gates).toBeGreaterThanOrEqual(2)
    expect(gates).toBeLessThanOrEqual(16)
  })

  it("stops when no unit can act, without spinning", { timeout: 120_000 }, () => {
    const output = tick("--loop", "--poll-seconds", "0", "--run-budget-usd", "0")
    expect(output.status, output.out).toBe(0)
    expect(output.out).toContain("Stopped: no unit can act; the rest are waiting.")
    expect(ledgerTypes()).toEqual(["started"])
  })
})
