#!/usr/bin/env node
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Effect } from "effect"
import { Argument, Command, Flag } from "effect/cli"
import { derivePlan } from "./plan/derive.ts"
import { loadPlan, readSpecFile } from "./plan/load.ts"
import { formatFailures, formatPass } from "./plan/report.ts"
import { validatePlan, type Mode } from "./plan/validate.ts"

// Exit codes: 0 pass, 1 rule failures, 2 anything else: the plan cannot be
// read or parsed, the command was misused, or the tool crashed. Callers treat
// any nonzero exit as hold.
const EXIT = { pass: 0, failures: 1, error: 2 } as const

const setExitCode = (code: number) => Effect.sync(() => {
  process.exitCode = code
})

const checkPlan = (planPath: string, mode: Mode) =>
  Effect.gen(function* () {
    const loaded = yield* loadPlan(planPath)
    const spec = yield* readSpecFile(loaded)
    const failures = validatePlan(loaded.plan, spec, mode)
    if (failures.length > 0) {
      yield* Console.log(formatFailures(failures))
      return yield* setExitCode(EXIT.failures)
    }
    yield* Console.log(formatPass(loaded.plan, mode, derivePlan(loaded.plan)))
    return yield* setExitCode(EXIT.pass)
  }).pipe(
    Effect.catchTags({
      PlanUnreadable: (error) =>
        Console.error(`cannot read ${error.path}: ${error.reason}`).pipe(Effect.andThen(setExitCode(EXIT.error))),
      PlanMalformed: (error) =>
        Console.error([`${error.path} is not a valid plan:`, ...error.issues].join("\n")).pipe(
          Effect.andThen(setExitCode(EXIT.error))
        )
    })
  )

const check = Command.make(
  "check",
  {
    plan: Argument.String("plan"),
    draft: Flag.Boolean("draft").pipe(Flag.withDefault(false)),
    stack: Flag.Boolean("stack").pipe(Flag.withDefault(false))
  },
  ({ plan, draft, stack }) => checkPlan(plan, { draft, stack })
)

const jimmy = Command.make("jimmy").pipe(
  Command.withSubcommands([Command.make("plan").pipe(Command.withSubcommands([check]))])
)

Command.run(jimmy, { version: "0.1.0" }).pipe(
  // The CLI framework has already printed the usage error.
  Effect.catch(() => setExitCode(EXIT.error)),
  Effect.catchDefect((defect) => Console.error(String(defect)).pipe(Effect.andThen(setExitCode(EXIT.error)))),
  Effect.provide(NodeServices.layer),
  NodeRuntime.runMain
)
