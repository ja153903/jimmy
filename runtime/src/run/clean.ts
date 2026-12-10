import { homedir } from "node:os"
import { Effect, FileSystem, Option, Path, Result, Schema } from "effect"
import { loadPlan } from "../plan/load.ts"
import { PlanId, type Plan, type Unit } from "../plan/schema.ts"
import { deleteRef, git, repositoryRoot } from "./git.ts"
import { readLedger, type LedgerEvent } from "./ledger.ts"
import { isAlive, ownerOf, withRunLock } from "./lock.ts"

// `jimmy clean`: reclaims what `jimmy run` leaves in its state directory.
// Scratch (clones/, review/, verify/) is live only during a tick, and ticks
// run only under the plan lock, so scratch is orphaned exactly when the lock
// can be taken; deleting happens while holding it. runs/ and the plan's
// refs/jimmy/<id>/ refs are what a stopped plan resumes from, so they go only
// with --all, and only once the plan cannot resume.

const SCRATCH: ReadonlyArray<string> = ["clones", "review", "verify"]
const MARKER = "plan.json"
const PENDING_LOCK = /^lock\.(\d+)$/

export const stateDirectory = (path: Path.Path) =>
  path.join(process.env.XDG_STATE_HOME ?? path.join(homedir(), ".local", "state"), "jimmy")

// Which plan file and repository a state directory belongs to, written by
// every run so a later purge can tell whether that plan can still resume.
const Marker = Schema.Struct({ planPath: Schema.String, repo: Schema.String })
type Marker = typeof Marker.Type
const decodeMarker = Schema.decodeUnknownResult(Marker)

export const writeMarker = (stateRoot: string, marker: Marker) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    yield* fs.writeFileString(path.join(stateRoot, MARKER), JSON.stringify(marker))
  })

const isPlanId = Schema.is(PlanId)

export type CleanOptions = {
  // undefined: every plan, scratch only.
  readonly plan: PlanId | undefined
  readonly all: boolean
  readonly force: boolean
  readonly apply: boolean
}

// name: relative to the plan's state directory.
export type Item = { readonly kind: "scratch"; readonly name: string } | { readonly kind: "stale-lock"; readonly name: string }

export type JimmyRef = { readonly name: string; readonly onRemote: boolean }

export type Refs =
  | { readonly kind: "found"; readonly repo: string; readonly refs: ReadonlyArray<JimmyRef> }
  | { readonly kind: "repo-missing"; readonly repo: string }

export type Purge =
  | { readonly kind: "not-asked" }
  | { readonly kind: "refused"; readonly reason: string }
  | { readonly kind: "allowed"; readonly reason: string; readonly refs: Refs }

export type PlanReport =
  | { readonly kind: "active"; readonly id: string; readonly pid: number }
  | {
      readonly kind: "inactive"
      readonly id: string
      readonly items: ReadonlyArray<Item>
      readonly purge: Purge
      // After an applied purge: entries still in the directory, which keep it.
      readonly kept: ReadonlyArray<string>
    }
  // --plan <id> --all with no state directory: refs found in the current repository, reported only.
  | { readonly kind: "no-state"; readonly id: string; readonly refs: Refs | undefined }

// A lock owner that is alive and is not this process.
const liveOwner = (text: string): number | undefined => {
  const owner = ownerOf(text)
  return owner !== undefined && owner !== process.pid && isAlive(owner) ? owner : undefined
}

const isStalePending = (name: string): boolean => {
  const pid = Number(PENDING_LOCK.exec(name)?.[1])
  return Number.isInteger(pid) && pid !== process.pid && !isAlive(pid)
}

const toItem = (name: string, lockText: string): ReadonlyArray<Item> => {
  if (SCRATCH.includes(name)) return [{ kind: "scratch", name }]
  // inspect has already returned for a live owner other than this process.
  if (name === "lock" && ownerOf(lockText) !== process.pid) return [{ kind: "stale-lock", name }]
  return isStalePending(name) ? [{ kind: "stale-lock", name }] : []
}

const readLock = (root: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    return yield* fs.readFileString(path.join(root, "lock")).pipe(Effect.orElseSucceed(() => ""))
  })

// Units that are neither verified (a gated pass at the last pushed head) nor
// blocked. Blocked is a recorded block or, as the reconciler decides it, an
// unstarted unit whose dependency is blocked. Ledger only: a block the
// reconciler derives from the forge does not count, so such a plan is
// treated as resumable.
const unfinishedUnits = (plan: Plan, events: ReadonlyArray<LedgerEvent>): ReadonlyArray<string> => {
  const ownEvents = (unit: Unit) => events.filter((event) => event.unit === unit.id)
  // The plan passed validation when it ran, so the graph is acyclic and this recursion ends.
  const isBlocked = (unit: Unit): boolean => {
    const own = ownEvents(unit)
    if (own.some((event) => event.type === "blocked")) return true
    if (own.some((event) => event.type === "started")) return false
    return plan.units.some((dependency) => unit.depends_on.includes(dependency.id) && isBlocked(dependency))
  }
  const isVerified = (unit: Unit): boolean => {
    const own = ownEvents(unit)
    const pushed = own.filter((event) => event.type === "pushed").at(-1)
    return own.some((event) => event.type === "gated" && event.result === "pass" && pushed !== undefined && event.head === pushed.head)
  }
  return plan.units.filter((unit) => !isBlocked(unit) && !isVerified(unit)).map((unit) => unit.id)
}

type Resumability = { readonly kind: "finished"; readonly reason: string } | { readonly kind: "resumable"; readonly reason: string }

const resumability = (planPath: string, id: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    // Another branch or checkout may still hold the file and resume from this state.
    if (!(yield* fs.exists(planPath))) return { kind: "resumable", reason: `${planPath} is not there, and another branch or checkout may still run it` } satisfies Resumability
    const loaded = yield* loadPlan(planPath).pipe(Effect.result)
    if (Result.isFailure(loaded)) return { kind: "resumable", reason: `cannot tell whether ${planPath} still runs this plan: ${loaded.failure._tag}` } satisfies Resumability
    const { plan } = loaded.success
    if (plan.id !== id) return { kind: "finished", reason: `${planPath} now has id ${plan.id}` } satisfies Resumability
    const ledgerPath = path.join(loaded.success.planDir, "ledger.jsonl")
    const events = yield* readLedger(ledgerPath).pipe(Effect.result)
    if (Result.isFailure(events)) return { kind: "resumable", reason: `cannot read ${ledgerPath}: ${events.failure._tag}` } satisfies Resumability
    const unfinished = unfinishedUnits(plan, events.success)
    return unfinished.length === 0
      ? ({ kind: "finished", reason: "every unit is verified or blocked" } satisfies Resumability)
      : ({
          kind: "resumable",
          reason: `${planPath} still has id ${id} and ${unfinished.join(", ")} can still run`
        } satisfies Resumability)
  })

// Exactly the refs under refs/jimmy/<id>/; the trailing slash keeps
// refs/jimmy/<id>-2/ and every branch out.
const listRefs = (repo: string, id: string) =>
  Effect.gen(function* () {
    const lines = (yield* git(repo, ["for-each-ref", "--format=%(objectname) %(refname)", `refs/jimmy/${id}/`])).split("\n").filter((line) => line !== "")
    return yield* Effect.forEach(lines, (line) =>
      Effect.gen(function* () {
        const [sha = "", name = ""] = line.split(" ")
        const beyondRemotes = (yield* git(repo, ["rev-list", "-n", "1", sha, "--not", "--remotes"])).trim()
        return { name, onRemote: beyondRemotes === "" } satisfies JimmyRef
      })
    )
  })

const refsIn = (repo: string, id: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    if (!(yield* fs.exists(repo))) return { kind: "repo-missing", repo } satisfies Refs
    return { kind: "found", repo, refs: yield* listRefs(repo, id) } satisfies Refs
  })

const cwdRepo = repositoryRoot(process.cwd()).pipe(Effect.option)

const readMarker = (root: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const text = yield* fs.readFileString(path.join(root, MARKER)).pipe(Effect.option)
    if (Option.isNone(text)) return undefined
    const json = yield* Effect.try({ try: (): unknown => JSON.parse(text.value), catch: () => undefined }).pipe(Effect.orElseSucceed(() => undefined))
    const marker = decodeMarker(json)
    return Result.isSuccess(marker) ? marker.success : undefined
  })

const decidePurge = (root: string, id: string, force: boolean) =>
  Effect.gen(function* () {
    const marker = yield* readMarker(root)
    if (marker === undefined) {
      if (!force) return { kind: "refused", reason: "no record of which plan made this state; pass --force to purge it anyway" } satisfies Purge
      const repo = yield* cwdRepo
      if (Option.isNone(repo)) return { kind: "refused", reason: "--force takes refs from the current repository; run it from a checkout" } satisfies Purge
      return { kind: "allowed", reason: "--force", refs: yield* refsIn(repo.value, id) } satisfies Purge
    }
    const state = yield* resumability(marker.planPath, id)
    switch (state.kind) {
      case "resumable":
        return force
          ? ({ kind: "allowed", reason: `--force, though ${state.reason}`, refs: yield* refsIn(marker.repo, id) } satisfies Purge)
          : ({ kind: "refused", reason: `${state.reason}; give the plan a new id first, or pass --force to purge it anyway` } satisfies Purge)
      case "finished":
        return { kind: "allowed", reason: state.reason, refs: yield* refsIn(marker.repo, id) } satisfies Purge
      default: {
        const exhaustive: never = state
        return exhaustive
      }
    }
  })

// Read-only. Inside the lock this process's own lock file is not stale.
const inspect = (root: string, id: string, options: CleanOptions) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const lockText = yield* readLock(root)
    const owner = liveOwner(lockText)
    if (owner !== undefined) return { kind: "active", id, pid: owner } satisfies PlanReport
    const names = [...(yield* fs.readDirectory(root))].sort()
    const items = names.flatMap((name) => toItem(name, lockText))
    const purge: Purge = options.all ? yield* decidePurge(root, id, options.force) : { kind: "not-asked" }
    return { kind: "inactive", id, items, purge, kept: [] } satisfies PlanReport
  })

// Runs under the plan lock. The lock file itself was taken over by acquiring.
const remove = (root: string, report: Extract<PlanReport, { kind: "inactive" }>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    if (report.purge.kind === "refused") return
    for (const item of report.items) yield* fs.remove(path.join(root, item.name), { recursive: true, force: true })
    if (report.purge.kind !== "allowed") return
    yield* fs.remove(path.join(root, "runs"), { recursive: true, force: true })
    yield* fs.remove(path.join(root, MARKER), { force: true })
    const refs = report.purge.refs
    if (refs.kind === "found") for (const ref of refs.refs) yield* deleteRef(refs.repo, ref.name)
  })

// After the lock is released: the directory goes only if nothing else is in it.
const removeDirectory = (root: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const removed = yield* fs.remove(root).pipe(Effect.result)
    return Result.isSuccess(removed) ? [] : [...(yield* fs.readDirectory(root).pipe(Effect.orElseSucceed((): ReadonlyArray<string> => [])))].sort()
  })

const applyPlan = (root: string, id: string, options: CleanOptions) =>
  Effect.gen(function* () {
    const before = yield* inspect(root, id, { ...options, all: false })
    if (before.kind !== "inactive") return before
    const staleLock = before.items.filter((item) => item.kind === "stale-lock" && item.name === "lock")
    const during = yield* withRunLock(
      root,
      Effect.gen(function* () {
        const report = yield* inspect(root, id, options)
        if (report.kind === "inactive") yield* remove(root, report)
        return report
      })
    ).pipe(Effect.catchTag("RunLocked", (locked) => Effect.succeed({ kind: "active", id, pid: locked.pid } satisfies PlanReport)))
    if (during.kind !== "inactive") return during
    const kept = during.purge.kind === "allowed" ? yield* removeDirectory(root) : []
    return { ...during, items: [...staleLock, ...during.items], kept } satisfies PlanReport
  })

const cleanOne = (root: string, id: string, options: CleanOptions) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    if (!(yield* fs.exists(root))) {
      if (!options.all) return { kind: "no-state", id, refs: undefined } satisfies PlanReport
      const repo = yield* cwdRepo
      return { kind: "no-state", id, refs: Option.isNone(repo) ? undefined : yield* refsIn(repo.value, id) } satisfies PlanReport
    }
    return options.apply ? yield* applyPlan(root, id, options) : yield* inspect(root, id, options)
  })

// Plan directories directly under the state directory; anything that is not
// a directory named like a plan id is not jimmy's and is left alone.
const planIds = (dir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    if (!(yield* fs.exists(dir))) return []
    const entries = yield* fs.readDirectoryEntries(dir)
    return entries.filter((entry) => entry.type === "Directory" && isPlanId(entry.name)).map((entry) => entry.name).sort()
  })

export const cleanPlans = (options: CleanOptions) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const dir = stateDirectory(path)
    const ids = options.plan === undefined ? yield* planIds(dir) : [options.plan]
    return yield* Effect.forEach(ids, (id) => cleanOne(path.join(dir, id), id, options))
  })

// --all refused, or --plan <id> --apply on a plan a live run holds.
export const cleanFailed = (options: CleanOptions, reports: ReadonlyArray<PlanReport>): boolean =>
  reports.some((report) => {
    switch (report.kind) {
      case "active":
        return options.plan !== undefined && options.apply
      case "inactive":
        return report.purge.kind === "refused"
      case "no-state":
        return false
      default: {
        const exhaustive: never = report
        return exhaustive
      }
    }
  })

const describeItem = (item: Item): string => {
  switch (item.kind) {
    case "scratch":
      return `${item.name}/`
    case "stale-lock":
      return `stale ${item.name}`
    default: {
      const exhaustive: never = item
      return exhaustive
    }
  }
}

const describeRefs = (refs: Refs | undefined): ReadonlyArray<string> => {
  if (refs === undefined) return []
  switch (refs.kind) {
    case "repo-missing":
      return [`  ${refs.repo} is gone, so no refs were checked`]
    case "found":
      return refs.refs.map((ref) => `  ${ref.name}${ref.onRemote ? "" : " (not on any remote-tracking ref)"}`)
    default: {
      const exhaustive: never = refs
      return exhaustive
    }
  }
}

const describePlan = (report: PlanReport, apply: boolean): ReadonlyArray<string> => {
  const verb = apply ? "removed" : "would remove"
  switch (report.kind) {
    case "active":
      return [`${report.id}: skipped; jimmy run (pid ${report.pid}) holds its lock`]
    case "no-state": {
      const refs = describeRefs(report.refs)
      return refs.length === 0
        ? [`${report.id}: no state directory`]
        : [`${report.id}: no state directory; these refs remain and were not removed:`, ...refs]
    }
    case "inactive": {
      const scratch = report.items.length === 0 ? [] : [`${report.id}: ${verb} ${report.items.map(describeItem).join(", ")}`]
      switch (report.purge.kind) {
        case "not-asked":
          return scratch.length === 0 ? [`${report.id}: nothing to remove`] : scratch
        case "refused":
          return [`${report.id}: --all refused, nothing removed: ${report.purge.reason}`]
        case "allowed":
          return [
            ...scratch,
            `${report.id}: ${verb} runs/ and these refs (${report.purge.reason}):`,
            ...describeRefs(report.purge.refs),
            ...(report.kept.length === 0 ? [] : [`${report.id}: kept the directory; it still holds: ${report.kept.join(", ")}`])
          ]
        default: {
          const exhaustive: never = report.purge
          return exhaustive
        }
      }
    }
    default: {
      const exhaustive: never = report
      return exhaustive
    }
  }
}

export const formatClean = (reports: ReadonlyArray<PlanReport>, apply: boolean): string => {
  if (reports.length === 0) return "No jimmy run state to clean."
  const lines = reports.flatMap((report) => describePlan(report, apply))
  const pending = !apply && lines.some((line) => line.includes("would remove"))
  return pending ? [...lines, "Nothing was removed. Run again with --apply to remove these."].join("\n") : lines.join("\n")
}
