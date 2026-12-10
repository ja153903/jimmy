import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { NodeServices } from "@effect/platform-node"
import { Effect, FileSystem, Layer } from "effect"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { cleanPlans } from "../src/run/clean.ts"

// Runs the real `jimmy clean` against a temp state directory and a real git
// repository with an origin, so refs, branches, and remote-tracking refs are
// all real.

const CLI = join(import.meta.dirname, "..", "src", "cli.ts")
const SPEC = "# Spec\n"
const GIT_IDENTITY = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" }

const P2 = `
  - id: P2
    title: Child
    kind: feature
    depends_on: [P1]
    writes: ["src/b/**"]
    covers: []
    risk: []
    interaction: false
    verify: [{ kind: unit, run: "true", cwd: "." }]
`

const plan = (id: string, more = "") => `version: 1
id: ${id}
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
    kind: feature
    depends_on: []
    writes: ["src/a/**"]
    covers: [S1]
    risk: []
    interaction: false
    verify: [{ kind: unit, run: "true", cwd: "." }]
${more}`

let dir = ""
let repo = ""
let state = ""
let unpushed = ""
const children: Array<ChildProcess> = []

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", env: { ...process.env, ...GIT_IDENTITY } }).trim()

const clean = (...args: string[]) => {
  const result = spawnSync(process.execPath, [CLI, "clean", ...args], { cwd: repo, encoding: "utf8", env: { ...process.env, XDG_STATE_HOME: dir } })
  return { status: result.status, out: `${result.stdout}${result.stderr}` }
}

const root = (id: string) => join(state, id)
const touch = (path: string) => {
  mkdirSync(join(path, ".."), { recursive: true })
  writeFileSync(path, "x")
}
const refs = () => git(repo, "for-each-ref", "--format=%(refname)").split("\n").filter((line) => line !== "")
// Every path under the state directory, so a preview can be shown to change nothing.
const snapshot = () => (existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String).sort() : [])

const livePid = () => {
  const child = spawn("sleep", ["60"])
  children.push(child)
  if (child.pid === undefined) throw new Error("sleep did not start")
  return child.pid
}
// A pid with no process: a short-lived child that has exited.
const deadPid = () => {
  const result = spawnSync("sh", ["-c", "echo $$"], { encoding: "utf8" })
  return Number(result.stdout.trim())
}

const marker = (id: string, planPath: string) => writeFileSync(join(root(id), "plan.json"), JSON.stringify({ planPath, repo }))
const ledger = (lines: ReadonlyArray<Record<string, unknown>>) =>
  writeFileSync(join(repo, "plan", "ledger.jsonl"), lines.map((line) => `${JSON.stringify({ unit: "P1", revision: 1, at: "2026-12-07T18:00:00Z", ...line })}\n`).join(""))

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "jimmy-clean-")))
  state = join(dir, "jimmy")
  const origin = join(dir, "origin.git")
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin])
  repo = join(dir, "repo")
  execFileSync("git", ["init", "-q", "-b", "main", repo])
  mkdirSync(join(repo, "plan"))
  writeFileSync(join(repo, "plan", "spec.md"), SPEC)
  writeFileSync(join(repo, "plan", "plan.yaml"), plan("demo"))
  git(repo, "add", ".")
  git(repo, "commit", "-q", "-m", "plan")
  git(repo, "remote", "add", "origin", origin)
  git(repo, "push", "-q", "origin", "main", "main:refs/heads/jimmy/demo/P1")
  git(repo, "fetch", "-q", "origin")
  git(repo, "branch", "-q", "jimmy/demo/P1", "main")
  const main = git(repo, "rev-parse", "main")
  unpushed = git(repo, "commit-tree", "-p", main, "-m", "unpushed", `${main}^{tree}`)
  git(repo, "update-ref", "refs/jimmy/demo/P1/start", main)
  git(repo, "update-ref", `refs/jimmy/demo/P1/h/${unpushed}`, unpushed)
  git(repo, "update-ref", "refs/jimmy/demo-2/P1/start", main)
  for (const name of ["clones/a/f", "review/b/f", "verify/c/f", "verify/c.srt.json", "runs/P1/s.implementation.json"]) touch(join(root("demo"), name))
})

afterEach(() => {
  for (const child of children.splice(0)) child.kill()
  rmSync(dir, { recursive: true, force: true })
})

describe("jimmy clean, scratch", () => {
  it("previews without touching anything", () => {
    writeFileSync(join(root("demo"), "lock"), String(deadPid()))
    const before = snapshot()
    const output = clean()
    expect(output.status, output.out).toBe(0)
    expect(output.out).toContain("demo: would remove clones/, stale lock, review/, verify/")
    expect(output.out).toContain("Nothing was removed.")
    expect(snapshot()).toEqual(before)
  })

  it("keeps a live run's clone however old, and removes a crashed run's fresh clone", () => {
    touch(join(root("live"), "clones", "old", "f"))
    utimesSync(join(root("live"), "clones", "old"), new Date("2020-01-01"), new Date("2020-01-01"))
    const pid = livePid()
    writeFileSync(join(root("live"), "lock"), String(pid))
    writeFileSync(join(root("demo"), "lock"), String(deadPid()))
    const output = clean("--apply")
    expect(output.status, output.out).toBe(0)
    expect(output.out).toContain(`live: skipped; jimmy run (pid ${pid}) holds its lock`)
    expect(existsSync(join(root("live"), "clones", "old", "f"))).toBe(true)
    expect(readFileSync(join(root("live"), "lock"), "utf8")).toBe(String(pid))
    expect(existsSync(join(root("demo"), "clones"))).toBe(false)
  })

  it("removes scratch and stale locks but keeps runs/, refs, and anything not jimmy's", () => {
    const dead = deadPid()
    writeFileSync(join(root("demo"), "lock"), String(dead))
    writeFileSync(join(root("demo"), `lock.${dead}`), String(dead))
    touch(join(state, "Not_A_Plan", "clones", "x"))
    touch(join(state, "stray.txt"))
    const outside = join(dir, "outside")
    touch(join(outside, "keep"))
    rmSync(join(root("demo"), "review"), { recursive: true })
    symlinkSync(outside, join(root("demo"), "review"))
    const refsBefore = refs()
    const output = clean("--apply")
    expect(output.status, output.out).toBe(0)
    expect(readdirSync(root("demo")).sort()).toEqual(["runs"])
    expect(existsSync(join(outside, "keep"))).toBe(true)
    expect(existsSync(join(state, "Not_A_Plan", "clones", "x"))).toBe(true)
    expect(existsSync(join(state, "stray.txt"))).toBe(true)
    expect(refs()).toEqual(refsBefore)
  })
})

describe("jimmy clean --plan <id> --all", () => {
  const planPath = () => join(repo, "plan", "plan.yaml")

  it("refuses while the plan file still has the id and a unit can run, then purges once the id changes", () => {
    marker("demo", planPath())
    ledger([
      { type: "started", branch: "jimmy/demo/P1", parent: "main", fingerprint: "f", planDigest: "d" },
      { type: "implemented", session: "s", head: unpushed }
    ])
    const refsBefore = refs()
    const refused = clean("--plan", "demo", "--all", "--apply")
    expect(refused.status, refused.out).toBe(2)
    expect(refused.out).toContain("P1 can still run")
    expect(existsSync(join(root("demo"), "runs", "P1"))).toBe(true)
    expect(existsSync(join(root("demo"), "clones"))).toBe(true)
    expect(refs()).toEqual(refsBefore)

    writeFileSync(planPath(), plan("demo-3"))
    const preview = clean("--plan", "demo", "--all")
    expect(preview.status, preview.out).toBe(0)
    expect(preview.out).toContain(`refs/jimmy/demo/P1/h/${unpushed} (not on any remote-tracking ref)`)
    expect(preview.out).toMatch(/refs\/jimmy\/demo\/P1\/start\n/)
    const purged = clean("--plan", "demo", "--all", "--apply")
    expect(purged.status, purged.out).toBe(0)
    expect(existsSync(root("demo"))).toBe(false)
    expect(refs()).toEqual(refsBefore.filter((ref) => !ref.startsWith("refs/jimmy/demo/")))
    expect(refs()).toEqual(expect.arrayContaining(["refs/heads/jimmy/demo/P1", "refs/jimmy/demo-2/P1/start", "refs/remotes/origin/jimmy/demo/P1"]))
    expect(existsSync(join(repo, "plan", "ledger.jsonl"))).toBe(true)
  })

  it("purges a plan whose ledger shows every unit finished, keeping files jimmy did not write", () => {
    marker("demo", planPath())
    ledger([{ type: "blocked", reason: "held" }])
    touch(join(root("demo"), "notes.txt"))
    const output = clean("--plan", "demo", "--all", "--apply")
    expect(output.status, output.out).toBe(0)
    expect(output.out).toContain("every unit is verified or blocked")
    expect(readdirSync(root("demo"))).toEqual(["notes.txt"])
    expect(refs().filter((ref) => ref.startsWith("refs/jimmy/demo/"))).toEqual([])
  })

  it("counts an unstarted unit behind a blocked one as finished, as the reconciler does", () => {
    writeFileSync(planPath(), plan("demo", P2))
    marker("demo", planPath())
    ledger([{ type: "blocked", reason: "held" }])
    const output = clean("--plan", "demo", "--all", "--apply")
    expect(output.status, output.out).toBe(0)
    expect(existsSync(join(root("demo"), "runs"))).toBe(false)
  })

  it("refuses when the plan file is missing, since another checkout may resume it, unless forced", () => {
    marker("demo", join(repo, "elsewhere", "plan.yaml"))
    const refsBefore = refs()
    const refused = clean("--plan", "demo", "--all", "--apply")
    expect(refused.status, refused.out).toBe(2)
    expect(refused.out).toContain("another branch or checkout may still run it")
    expect(existsSync(join(root("demo"), "runs", "P1"))).toBe(true)
    expect(refs()).toEqual(refsBefore)
    const forced = clean("--plan", "demo", "--all", "--force", "--apply")
    expect(forced.status, forced.out).toBe(0)
    expect(existsSync(root("demo"))).toBe(false)
    expect(refs().filter((ref) => ref.startsWith("refs/jimmy/demo/"))).toEqual([])
  })

  it("refuses state with no marker unless forced", () => {
    const refused = clean("--plan", "demo", "--all", "--apply")
    expect(refused.status, refused.out).toBe(2)
    expect(existsSync(join(root("demo"), "runs"))).toBe(true)
    const forced = clean("--plan", "demo", "--all", "--force", "--apply")
    expect(forced.status, forced.out).toBe(0)
    expect(existsSync(root("demo"))).toBe(false)
    expect(refs().filter((ref) => ref.startsWith("refs/jimmy/demo/"))).toEqual([])
  })

  it("refuses a plan a live run holds, and reports refs left without a state directory", () => {
    marker("demo", join(repo, "gone.yaml"))
    writeFileSync(join(root("demo"), "lock"), String(livePid()))
    const refsBefore = refs()
    const held = clean("--plan", "demo", "--all", "--apply")
    expect(held.status, held.out).toBe(2)
    expect(existsSync(join(root("demo"), "clones", "a", "f"))).toBe(true)
    expect(refs()).toEqual(refsBefore)

    rmSync(root("demo"), { recursive: true })
    const orphaned = clean("--plan", "demo", "--all", "--apply")
    expect(orphaned.status, orphaned.out).toBe(0)
    expect(orphaned.out).toContain("demo: no state directory; these refs remain and were not removed:")
    expect(refs()).toEqual(refsBefore)
  })

  it("rejects misuse before touching anything", () => {
    const before = snapshot()
    expect(clean("--all", "--apply").status).toBe(2)
    expect(clean("--plan", "Bad_Id", "--apply").status).toBe(2)
    expect(clean("--plan", "demo", "--force").status).toBe(2)
    expect(snapshot()).toEqual(before)
  })
})

// The lock is what makes deletion safe: a check-then-delete without holding
// it would race a `jimmy run` starting in between. Every removal inside a
// plan directory, other than the lock files themselves and the final empty
// directory, must happen while this process owns the lock.
describe("jimmy clean holds the plan lock while it deletes", () => {
  it("removes nothing in a plan directory without owning its lock", async () => {
    marker("demo", join(repo, "gone.yaml"))
    writeFileSync(join(root("demo"), "lock"), String(deadPid()))
    const violations: Array<string> = []
    const removed: Array<string> = []
    const guarded = Layer.effect(
      FileSystem.FileSystem,
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const remove: FileSystem.FileSystem["remove"] = (path, options) =>
          Effect.suspend(() => {
            const inside = path.startsWith(`${root("demo")}/`)
            if (inside && !/^lock(\.\d+)?$/.test(basename(path))) {
              removed.push(path)
              const lock = join(root("demo"), "lock")
              if (!existsSync(lock) || readFileSync(lock, "utf8") !== String(process.pid)) violations.push(path)
            }
            return fs.remove(path, options)
          })
        return { ...fs, remove }
      })
    ).pipe(Layer.provide(NodeServices.layer))
    const previous = process.env.XDG_STATE_HOME
    process.env.XDG_STATE_HOME = dir
    try {
      await Effect.runPromise(
        cleanPlans({ plan: "demo", all: true, force: true, apply: true }).pipe(Effect.provide(guarded), Effect.provide(NodeServices.layer))
      )
    } finally {
      if (previous === undefined) delete process.env.XDG_STATE_HOME
      else process.env.XDG_STATE_HOME = previous
    }
    expect(removed.length).toBeGreaterThan(0)
    expect(violations).toEqual([])
    expect(existsSync(root("demo"))).toBe(false)
  })
})
