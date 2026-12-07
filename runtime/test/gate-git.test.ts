import { NodeServices } from "@effect/platform-node"
import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { changedPaths, observeReviewDiff, patchId, planFilesInRepo } from "../src/gate/observe.ts"

// Real git in temporary repositories: the ids and path lists the gate trusts.

const repo = () => {
  const dir = mkdtempSync(join(tmpdir(), "jimmy-gate-git-"))
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: dir, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } }).trim()
  const write = (path: string, text: string) => {
    mkdirSync(join(dir, path, ".."), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  const commit = (message: string) => {
    git("add", "-A")
    git("commit", "-qm", message)
    return git("rev-parse", "HEAD")
  }
  git("init", "-q", "-b", "main")
  git("config", "user.email", "test@example.com")
  git("config", "user.name", "test")
  write("src/p.py", "if x:\n    a()\nb()\n")
  write("README.md", "readme\n")
  const base = commit("base")
  return { dir, git, write, commit, base, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

const scoped = <A, E>(body: (r: ReturnType<typeof repo>) => Effect.Effect<A, E, NodeServices.NodeServices>) =>
  Effect.acquireUseRelease(
    Effect.sync(repo),
    body,
    (r) => Effect.sync(r.cleanup)
  ).pipe(Effect.provide(NodeServices.layer))

describe("git observation", () => {
  it.effect("keeps the patch id across a clean rebase", () =>
    scoped((r) =>
      Effect.gen(function* () {
        r.git("checkout", "-qb", "feature")
        r.write("src/p.py", "if x:\n    a()\n    c()\nb()\n")
        const head = r.commit("feature")
        const before = yield* patchId(r.dir, r.base, head)
        r.git("checkout", "-q", "main")
        r.write("README.md", "moved\n")
        r.commit("base moves")
        r.git("checkout", "-q", "feature")
        r.git("rebase", "-q", "main")
        const rebased = r.git("rev-parse", "HEAD")
        const newBase = r.git("merge-base", "main", "feature")
        expect(before).toMatch(/^[0-9a-f]{40}$/)
        expect(yield* patchId(r.dir, newBase, rebased)).toBe(before)
        expect(yield* observeReviewDiff(r.dir, `${r.base}..${head}`)).toEqual({ kind: "observed", patchId: before })
      })
    )
  )

  it.effect("tells a mode-only change apart", () =>
    scoped((r) =>
      Effect.gen(function* () {
        r.git("checkout", "-qb", "feature")
        r.write("src/p.py", "if x:\n    a()\nb()\nc()\n")
        const reviewed = r.commit("edit")
        r.git("update-index", "--chmod=+x", "src/p.py")
        r.git("commit", "-qm", "chmod")
        const chmodded = r.git("rev-parse", "HEAD")
        expect(yield* patchId(r.dir, r.base, chmodded)).not.toBe(yield* patchId(r.dir, r.base, reviewed))
      })
    )
  )

  it.effect("tells an indentation change apart", () =>
    scoped((r) =>
      Effect.gen(function* () {
        r.git("checkout", "-qb", "inside")
        r.write("src/p.py", "if x:\n    a()\n    c()\nb()\n")
        const inside = r.commit("inside")
        r.git("checkout", "-q", "main")
        r.git("checkout", "-qb", "outside")
        r.write("src/p.py", "if x:\n    a()\nc()\nb()\n")
        const outside = r.commit("outside")
        expect(yield* patchId(r.dir, r.base, inside)).not.toBe(yield* patchId(r.dir, r.base, outside))
      })
    )
  )

  it.effect("ignores rename config, textconv, and external diff drivers", () =>
    scoped((r) =>
      Effect.gen(function* () {
        r.git("checkout", "-qb", "feature")
        r.git("mv", "src/p.py", "src/q.py")
        r.write("src/q.py", "if x:\n    a()\nb()\nd()\n")
        const head = r.commit("rename and edit")
        const plain = yield* patchId(r.dir, r.base, head)
        const paths = yield* changedPaths(r.dir, r.base, head)
        r.git("config", "diff.renames", "true")
        r.git("config", "diff.hide.textconv", "true")
        r.git("config", "diff.external", "true")
        r.write(".git/info/attributes", "*.py diff=hide\n")
        expect(yield* patchId(r.dir, r.base, head)).toBe(plain)
        expect(yield* changedPaths(r.dir, r.base, head)).toEqual(paths)
        expect(paths).toEqual(["src/p.py", "src/q.py"])
      })
    )
  )

  it.effect("gives an empty diff the empty id and reports missing range commits", () =>
    scoped((r) =>
      Effect.gen(function* () {
        expect(yield* patchId(r.dir, r.base, r.base)).toBe("")
        expect(yield* observeReviewDiff(r.dir, `${r.base}..${"0".repeat(40)}`)).toEqual({
          kind: "unavailable",
          reason: expect.any(String)
        })
        expect(yield* observeReviewDiff(r.dir, "main..feature")).toEqual({ kind: "malformed" })
      })
    )
  )

  it.effect("finds the plan files that live in the repository", () =>
    scoped((r) =>
      Effect.gen(function* () {
        r.write("plans/demo/plan.yaml", "x")
        const outside = mkdtempSync(join(tmpdir(), "jimmy-gate-out-"))
        writeFileSync(join(outside, "spec.md"), "x")
        const found = yield* planFilesInRepo(r.dir, [
          join(r.dir, "plans/demo/plan.yaml"),
          join(r.dir, "plans/demo/missing.md"),
          join(outside, "spec.md")
        ])
        rmSync(outside, { recursive: true, force: true })
        expect(found).toEqual(["plans/demo/plan.yaml"])
        // A case-insensitive filesystem resolves a path typed in another case.
        const upper = join(r.dir, "PLANS/demo/plan.yaml")
        if (existsSync(upper)) expect(yield* planFilesInRepo(r.dir, [upper])).toEqual(["plans/demo/plan.yaml"])
      })
    )
  )
})
