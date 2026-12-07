import { Data, Effect, Option, Path, Result, Schema, SchemaIssue } from "effect"
import { realpathSync } from "node:fs"
import { run, runText } from "../process.ts"
import { isReviewRange, type ReviewDiff } from "./rules.ts"
import { decodePullRequest, PULL_REQUEST_FIELDS, Sha, type PullRequest } from "./schema.ts"

// The edge: what the runtime observes for itself from the forge and from git.
// Diffs use plumbing with renames, text conversion, and external drivers off,
// so user config and worktree attributes cannot change an id or a path list.

export class ForgeMalformed extends Data.TaggedError("ForgeMalformed")<{ readonly reason: string }> {}

export class CommitsUnavailable extends Data.TaggedError("CommitsUnavailable")<{ readonly reason: string }> {}

// Repository hooks, fsmonitor, and background maintenance never run.
const CONFIG = [
  "-c", "diff.external=", "-c", "core.quotePath=false", "-c", "core.hooksPath=/dev/null",
  "-c", "core.fsmonitor=false", "-c", "gc.auto=0", "-c", "maintenance.auto=false"
]

const git = (cwd: string, args: ReadonlyArray<string>, stdin?: Uint8Array) =>
  run("git", [...CONFIG, ...args], stdin === undefined ? { cwd } : { cwd, stdin })

const gitText = (cwd: string, args: ReadonlyArray<string>) =>
  git(cwd, args).pipe(Effect.map((bytes) => new TextDecoder().decode(bytes)))

const parseJson = (text: string): Result.Result<unknown, string> => {
  try {
    return Result.succeed(JSON.parse(text))
  } catch (error) {
    return Result.fail(error instanceof Error ? error.message : String(error))
  }
}

export const viewPullRequest = (repo: string, number: number) =>
  Effect.gen(function* () {
    const text = yield* runText("gh", ["pr", "view", String(number), "-R", repo, "--json", PULL_REQUEST_FIELDS])
    const json = parseJson(text)
    if (Result.isFailure(json)) return yield* new ForgeMalformed({ reason: json.failure })
    const decoded = decodePullRequest(json.success)
    if (Result.isFailure(decoded)) {
      return yield* new ForgeMalformed({ reason: SchemaIssue.makeFormatterDefault()(decoded.failure.issue) })
    }
    return decoded.success
  })

const hasCommit = (cwd: string, sha: string) =>
  git(cwd, ["cat-file", "-e", `${sha}^{commit}`]).pipe(
    Effect.as(true),
    Effect.catchTag("ProcessFailed", () => Effect.succeed(false))
  )

const allPresent = (cwd: string, shas: ReadonlyArray<string>) =>
  Effect.forEach(shas, (sha) => hasCommit(cwd, sha)).pipe(Effect.map((present) => present.every(Boolean)))

// Fetches the PR head and base branch from origin only when a commit is missing.
export const ensurePullRequestCommits = (cwd: string, number: number, pullRequest: PullRequest) =>
  Effect.gen(function* () {
    const shas = [pullRequest.headRefOid, pullRequest.baseRefOid]
    if (yield* allPresent(cwd, shas)) return
    yield* git(cwd, ["fetch", "--no-tags", "--quiet", "--no-write-fetch-head", "--no-auto-maintenance", "origin", `refs/pull/${number}/head`, `refs/heads/${pullRequest.baseRefName}`]).pipe(
      Effect.catchTag("ProcessFailed", (error) => Effect.fail(new CommitsUnavailable({ reason: error.reason })))
    )
    if (!(yield* allPresent(cwd, shas))) {
      return yield* new CommitsUnavailable({ reason: `head ${pullRequest.headRefOid} or base ${pullRequest.baseRefOid} is not in the local repository after fetching origin` })
    }
  })

// Before 2.40, git patch-id ignored file mode changes, so a chmod added after
// review would keep the reviewed patch id.
const MINIMUM_GIT: readonly [number, number] = [2, 40]

export const requireGitVersion = (cwd: string) =>
  Effect.gen(function* () {
    const text = (yield* gitText(cwd, ["--version"])).trim()
    const [major = 0, minor = 0] = (/(\d+)\.(\d+)/.exec(text) ?? []).slice(1).map(Number)
    if (major > MINIMUM_GIT[0] || (major === MINIMUM_GIT[0] && minor >= MINIMUM_GIT[1])) return
    return yield* new CommitsUnavailable({ reason: `${text} is older than git ${MINIMUM_GIT.join(".")}` })
  })

const decodeSha = Schema.decodeUnknownResult(Sha)

export const mergeBase = (cwd: string, a: Sha, b: Sha) =>
  Effect.gen(function* () {
    const text = (yield* gitText(cwd, ["merge-base", a, b])).trim()
    const sha = decodeSha(text)
    if (Result.isFailure(sha)) return yield* new CommitsUnavailable({ reason: `merge-base printed ${text}` })
    return sha.success
  })

const DIFF = ["diff-tree", "-r", "-p", "--binary", "--full-index", "--no-renames", "--no-textconv", "--no-ext-diff"]

// --verbatim keeps whitespace, so an indentation change is a different diff.
// An empty diff has the empty id.
export const patchId = (cwd: string, from: string, to: string) =>
  Effect.gen(function* () {
    const diff = yield* git(cwd, [...DIFF, from, to])
    if (diff.length === 0) return ""
    const text = new TextDecoder().decode(yield* git(cwd, ["patch-id", "--verbatim"], diff))
    return text.split(" ")[0] ?? ""
  })

// A rename lists both its old and new path.
export const changedPaths = (cwd: string, from: string, to: string) =>
  git(cwd, ["diff-tree", "-r", "-z", "--name-only", "--no-renames", "--no-ext-diff", from, to]).pipe(
    Effect.map((bytes) => new TextDecoder().decode(bytes).split("\0").filter((path) => path !== ""))
  )

export const observeReviewDiff = (cwd: string, range: string) =>
  Effect.gen(function* () {
    if (!isReviewRange(range)) return { kind: "malformed" } satisfies ReviewDiff
    const [from = "", to = ""] = range.split("..")
    if (!(yield* allPresent(cwd, [from, to]))) {
      return { kind: "unavailable", reason: "its commits are not in the local repository" } satisfies ReviewDiff
    }
    return { kind: "observed", patchId: yield* patchId(cwd, from, to) } satisfies ReviewDiff
  })

// The native realpath returns the on-disk case, as git does, so a path typed
// in another case on a case-insensitive filesystem still compares equal.
const nativeRealPath = (file: string): Option.Option<string> => {
  try {
    return Option.some(realpathSync.native(file))
  } catch {
    return Option.none()
  }
}

// Repository-relative paths of the plan file and its spec, for those inside
// the repository. Paths are resolved through symlinks on both sides.
export const planFilesInRepo = (cwd: string, files: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const shown = (yield* gitText(cwd, ["rev-parse", "--show-toplevel"])).trim()
    const top = Option.getOrElse(nativeRealPath(shown), () => shown)
    return files.map(nativeRealPath).flatMap((file) => {
      if (Option.isNone(file)) return []
      const relative = path.relative(top, file.value)
      return relative === "" || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) ? [] : [relative.split(path.sep).join("/")]
    })
  })
