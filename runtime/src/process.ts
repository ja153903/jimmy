import { Data, Effect, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

// Runs a program and returns its raw stdout. A nonzero exit is a failure: the
// spawner's own string helper ignores exit codes, which a gate cannot afford.
// stdout stays bytes so binary-safe diffs reach git patch-id unchanged.

export class ProcessFailed extends Data.TaggedError("ProcessFailed")<{
  readonly command: string
  readonly reason: string
}> {}

export type RunOptions = {
  readonly cwd?: string
  readonly stdin?: Uint8Array
  // Replaces the inherited environment when set, so a variable can be removed.
  readonly env?: Readonly<Record<string, string>>
}

export type Finished = { readonly exitCode: number; readonly stdout: Buffer; readonly stderr: string }

// Runs a program to completion whatever its exit code. Fails only when it
// cannot be spawned.
export const runToExit = (command: string, args: ReadonlyArray<string>, options: RunOptions = {}) => {
  const label = [command, ...args].join(" ")
  return Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const handle = yield* spawner.spawn(
      ChildProcess.make(command, args, {
        cwd: options.cwd,
        // Never wait on a credential prompt.
        env: { ...options.env, GIT_TERMINAL_PROMPT: "0", GH_PROMPT_DISABLED: "1" },
        extendEnv: options.env === undefined,
        stdin: options.stdin === undefined ? "ignore" : { stream: Stream.make(options.stdin) }
      })
    )
    const [stdout, stderr, exitCode] = yield* Effect.all(
      [Stream.runCollect(handle.stdout), Stream.mkString(Stream.decodeText(handle.stderr)), handle.exitCode],
      { concurrency: "unbounded" }
    )
    return { exitCode: Number(exitCode), stdout: Buffer.concat(stdout), stderr } satisfies Finished
  }).pipe(
    Effect.scoped,
    Effect.catchTag("PlatformError", (error) => Effect.fail(new ProcessFailed({ command: label, reason: error.message })))
  )
}

export const run = (command: string, args: ReadonlyArray<string>, options: RunOptions = {}) =>
  runToExit(command, args, options).pipe(
    Effect.flatMap((finished) =>
      finished.exitCode === 0
        ? Effect.succeed(finished.stdout)
        : Effect.fail(
            new ProcessFailed({ command: [command, ...args].join(" "), reason: `exit ${finished.exitCode}: ${finished.stderr.trim()}` })
          )
    )
  )

export const runText = (command: string, args: ReadonlyArray<string>, options: RunOptions = {}) =>
  run(command, args, options).pipe(Effect.map((bytes) => new TextDecoder().decode(bytes)))
