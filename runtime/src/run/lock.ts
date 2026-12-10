import { Data, Effect, FileSystem, Path } from "effect"

// One runtime process per plan. The lock file holds the owner's pid; a lock
// whose process is gone was left by a crash and is taken over.

export class RunLocked extends Data.TaggedError("RunLocked")<{ readonly path: string; readonly pid: number }> {}

// ponytail: pid liveness only. A reused pid keeps a stale lock until the operator deletes it, and two processes taking over one stale lock at the same instant can both win; use flock if that ever matters.
export const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM: the process exists but belongs to someone else.
    return error instanceof Error && "code" in error && error.code === "EPERM"
  }
}

export const ownerOf = (text: string): number | undefined => {
  const pid = Number.parseInt(text.trim(), 10)
  return Number.isInteger(pid) && pid > 0 ? pid : undefined
}

const acquire = (path: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    // link() is atomic and fails if the lock exists, so no reader ever sees
    // a lock file without its pid.
    const pending = `${path}.${process.pid}`
    const create = Effect.gen(function* () {
      yield* fs.writeFileString(pending, String(process.pid))
      return yield* fs.link(pending, path).pipe(
        Effect.as(true),
        Effect.catchTag("PlatformError", () => Effect.succeed(false))
      )
    }).pipe(Effect.ensuring(fs.remove(pending, { force: true }).pipe(Effect.ignore)))
    if (yield* create) return
    const owner = ownerOf(yield* fs.readFileString(path))
    if (owner !== undefined && isAlive(owner)) return yield* new RunLocked({ path, pid: owner })
    yield* fs.remove(path, { force: true })
    if (!(yield* create)) return yield* new RunLocked({ path, pid: ownerOf(yield* fs.readFileString(path)) ?? 0 })
  })

const release = (path: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    if (ownerOf(yield* fs.readFileString(path)) === process.pid) yield* fs.remove(path, { force: true })
  }).pipe(Effect.ignore)

export const withRunLock = <A, E, R>(stateRoot: string, effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const path = (yield* Path.Path).join(stateRoot, "lock")
    return yield* Effect.acquireUseRelease(acquire(path), () => effect, () => release(path))
  })
