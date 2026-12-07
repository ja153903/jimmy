import { createRequire } from "node:module"
import { Duration, Effect, FileSystem, Path } from "effect"
import type { Sha } from "../gate/schema.ts"
import type { Unit } from "../plan/schema.ts"
import { runToExit } from "../process.ts"
import type { AgentEnvironment } from "./agent.ts"
import { seedClone } from "./git.ts"

// The runtime's own run of a unit's verify commands at a committed head, in a
// fresh clone, inside Anthropic's sandbox runtime (srt): writes only inside
// the verify directory, the operator's allowed domains only, and the same
// denied reads as agents. These results are the attested checks, so an agent
// cannot claim a check it did not pass at that head.

export type CheckOutcome = { readonly outcome: "passed" | "failed" | "error"; readonly failures: ReadonlyArray<string> }

const SRT_CLI = (() => {
  const require = createRequire(import.meta.url)
  return require.resolve("@anthropic-ai/sandbox-runtime/package.json").replace(/package\.json$/, "dist/cli.js")
})()

export const srtSettings = (environment: AgentEnvironment, writable: string) => ({
  filesystem: { denyRead: environment.deniedReads, allowWrite: [writable], denyWrite: [] },
  network: { allowedDomains: environment.allowDomains, deniedDomains: [] }
})

const error = (reason: string): CheckOutcome => ({ outcome: "error", failures: [reason] })

export const runVerify = (input: {
  readonly environment: AgentEnvironment
  readonly repo: string
  readonly dir: string
  readonly unit: Unit
  readonly head: Sha
}) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const { environment, dir, unit } = input
    const checkout = path.join(dir, "repo")
    const tmp = path.join(dir, "tmp")
    const settingsFile = `${dir}.srt.json`
    const seeded = yield* seedClone(input.repo, checkout, input.head, undefined).pipe(Effect.result)
    if (seeded._tag === "Failure") return error(`could not check out ${input.head}: ${seeded.failure.message}`)
    yield* fs.makeDirectory(tmp, { recursive: true })
    yield* fs.writeFileString(settingsFile, JSON.stringify(srtSettings(environment, dir)))
    // srt keeps the system temp directory for its own sockets; the command
    // gets one inside the writable verify directory.
    const sandboxed = (command: string, cwd: string) =>
      runToExit(process.execPath, [SRT_CLI, "--settings", settingsFile, "--", "env", `TMPDIR=${tmp}`, "sh", "-c", command], {
        cwd,
        env: environment.env
      }).pipe(Effect.result)

    // A sandbox that cannot run `true` is an infrastructure problem, not a
    // failing test, and must not send the unit back to its implementer.
    const probe = yield* sandboxed("true", checkout)
    if (probe._tag === "Failure") return error(`the sandbox could not start: ${probe.failure.reason}`)
    if (probe.success.exitCode !== 0) return error(`the sandbox could not start: exit ${probe.success.exitCode}: ${probe.success.stderr.trim().slice(0, 300)}`)

    const failures: Array<string> = []
    // A missing directory or a hung command comes from the agent's commit, so
    // it is a failed check that goes back to the implementer.
    for (const [index, check] of unit.verify.entries()) {
      const label = `check ${index} (${check.run})`
      const cwd = path.join(checkout, check.cwd)
      if (!(yield* fs.exists(cwd))) {
        failures.push(`${label}: its cwd ${check.cwd} does not exist at ${input.head}`)
        continue
      }
      const finished = yield* sandboxed(check.run, cwd).pipe(Effect.timeoutOption(environment.checkTimeout))
      if (finished._tag === "None") {
        failures.push(`${label} did not finish within ${Duration.format(environment.checkTimeout)}`)
        continue
      }
      if (finished.value._tag === "Failure") return error(`${label} could not start: ${finished.value.failure.reason}`)
      if (finished.value.success.exitCode !== 0) failures.push(`${label} exit ${finished.value.success.exitCode}`)
    }
    return failures.length === 0 ? ({ outcome: "passed", failures: [] } satisfies CheckOutcome) : ({ outcome: "failed", failures } satisfies CheckOutcome)
  }).pipe(
    Effect.catch((cause) => Effect.succeed(error(`verify could not run: ${cause.message}`))),
    Effect.ensuring(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        yield* fs.remove(input.dir, { recursive: true, force: true }).pipe(Effect.ignore)
        yield* fs.remove(`${input.dir}.srt.json`, { force: true }).pipe(Effect.ignore)
      })
    )
  )
