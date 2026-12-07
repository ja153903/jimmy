import { Effect, FileSystem, Result, Schema } from "effect"
import { CommitsUnavailable } from "../gate/observe.ts"
import { Sha } from "../gate/schema.ts"
import { run, runText, runToExit } from "../process.ts"

// The runtime's own git. Repository hooks, fsmonitor, and background
// maintenance never run, so nothing in a repository's config executes code.
// Agent clones are made by fetching over file://, a real transport, so a clone
// never shares object files with the main repository.

export const HARDENED = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "gc.auto=0", "-c", "maintenance.auto=false"]

export const git = (cwd: string, args: ReadonlyArray<string>) => runText("git", ["-C", cwd, ...HARDENED, ...args])

const FETCH = ["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--no-auto-maintenance"]

export const fetch = (cwd: string, source: string, refspecs: ReadonlyArray<string>) => git(cwd, [...FETCH, source, ...refspecs])

const decodeSha = Schema.decodeUnknownResult(Sha)

export const revParse = (cwd: string, ref: string) =>
  Effect.gen(function* () {
    const text = (yield* git(cwd, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`])).trim()
    const sha = decodeSha(text)
    if (Result.isFailure(sha)) return yield* new CommitsUnavailable({ reason: `${ref} resolved to ${text}` })
    return sha.success
  })

export const updateRef = (cwd: string, ref: string, sha: Sha) => git(cwd, ["update-ref", ref, sha]).pipe(Effect.asVoid)

export const deleteRef = (cwd: string, ref: string) => git(cwd, ["update-ref", "-d", ref]).pipe(Effect.asVoid)

// exit 0: ancestor; 1: not; anything else is an error.
export const isAncestor = (cwd: string, ancestor: Sha, descendant: Sha) =>
  Effect.gen(function* () {
    const finished = yield* runToExit("git", ["-C", cwd, ...HARDENED, "merge-base", "--is-ancestor", ancestor, descendant])
    if (finished.exitCode === 0 || finished.exitCode === 1) return finished.exitCode === 0
    return yield* new CommitsUnavailable({ reason: `merge-base --is-ancestor exit ${finished.exitCode}: ${finished.stderr.trim()}` })
  })

// A new repository at dir holding sha and its history, checked out on branch
// (or detached). The sha must be reachable from a ref in repo.
export const seedClone = (repo: string, dir: string, sha: Sha, branch: string | undefined) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    yield* fs.makeDirectory(dir, { recursive: true })
    yield* run("git", ["init", "--quiet", dir])
    yield* fetch(dir, `file://${repo}`, [sha])
    yield* git(dir, branch === undefined ? ["checkout", "--quiet", "--detach", sha] : ["checkout", "--quiet", "-b", branch, sha])
  })

export const repositoryRoot = (cwd: string) =>
  git(cwd, ["rev-parse", "--show-toplevel"]).pipe(Effect.map((text) => text.trim()))
