#!/usr/bin/env node
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Effect, Path } from "effect"
import { Argument, Command, Flag } from "effect/cli"
import { formatGate } from "./gate/report.ts"
import { runGate } from "./gate/run.ts"
import { readLedger } from "./run/ledger.ts"
import { observeForge } from "./run/observe.ts"
import { reconcile } from "./run/reconcile.ts"
import { formatRun } from "./run/report.ts"
import { derivePlan } from "./plan/derive.ts"
import { loadPlan, readSpecFile } from "./plan/load.ts"
import { formatFailures, formatPass } from "./plan/report.ts"
import { validatePlan, type Mode } from "./plan/validate.ts"

// Exit codes: 0 pass, 1 rule failures, 2 anything else: the plan cannot be
// read or parsed, gh or git failed, the command was misused, or the tool
// crashed. Callers treat any nonzero exit as hold.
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

const reportError = (message: string) => Console.error(message).pipe(Effect.andThen(setExitCode(EXIT.error)))

const gatePullRequest = (number: number, planPath: string, stack: boolean) =>
  Effect.gen(function* () {
    const result = yield* runGate(number, planPath, { stack })
    yield* Console.log(formatGate(number, result))
    return yield* setExitCode(result.kind === "passed" ? EXIT.pass : EXIT.failures)
  }).pipe(
    Effect.catchTags({
      PlanUnreadable: (error) => reportError(`cannot read ${error.path}: ${error.reason}`),
      PlanMalformed: (error) => reportError([`${error.path} is not a valid plan:`, ...error.issues].join("\n")),
      ProcessFailed: (error) => reportError(`${error.command} failed: ${error.reason}`),
      ForgeMalformed: (error) => reportError(`gh returned an unexpected pull request: ${error.reason}`),
      CommitsUnavailable: (error) => reportError(`cannot observe the PR's commits: ${error.reason}`)
    })
  )

const gate = Command.make(
  "gate",
  { pr: Argument.Int("pr"), plan: Flag.String("plan"), stack: Flag.Boolean("stack").pipe(Flag.withDefault(false)) },
  ({ pr, plan, stack }) => gatePullRequest(pr, plan, stack)
)

// Stack mode only: every unit has at most one dependency.
const runPlan = (planPath: string, dryRun: boolean) =>
  Effect.gen(function* () {
    if (!dryRun) return yield* reportError("jimmy run executes actions from milestone 3b; use --dry-run")
    const path = yield* Path.Path
    const loaded = yield* loadPlan(planPath)
    const { plan } = loaded
    const failures = validatePlan(plan, yield* readSpecFile(loaded), { draft: false, stack: true })
    if (failures.length > 0) {
      yield* Console.log(formatFailures(failures))
      return yield* setExitCode(EXIT.failures)
    }
    const events = yield* readLedger(path.join(loaded.planDir, "ledger.jsonl"))
    const pullRequests = yield* observeForge(plan, events)
    yield* Console.log(formatRun(`${plan.id}@${plan.revision}`, reconcile({ plan, events, pullRequests }), dryRun))
    return yield* setExitCode(EXIT.pass)
  }).pipe(
    Effect.catchTags({
      PlanUnreadable: (error) => reportError(`cannot read ${error.path}: ${error.reason}`),
      PlanMalformed: (error) => reportError([`${error.path} is not a valid plan:`, ...error.issues].join("\n")),
      LedgerUnreadable: (error) => reportError(`cannot read ${error.path}: ${error.reason}`),
      LedgerMalformed: (error) => reportError([`${error.path} is not a valid ledger:`, ...error.issues].join("\n")),
      ProcessFailed: (error) => reportError(`${error.command} failed: ${error.reason}`),
      ForgeMalformed: (error) => reportError(`gh returned unexpected pull requests: ${error.reason}`)
    })
  )

const run = Command.make(
  "run",
  { plan: Argument.String("plan"), dryRun: Flag.Boolean("dry-run").pipe(Flag.withDefault(false)) },
  ({ plan, dryRun }) => runPlan(plan, dryRun)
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
  Command.withSubcommands([Command.make("plan").pipe(Command.withSubcommands([check])), gate, run])
)

Command.run(jimmy, { version: "0.1.0" }).pipe(
  // The CLI framework has already printed the usage error.
  Effect.catch(() => setExitCode(EXIT.error)),
  Effect.catchDefect((defect) => Console.error(String(defect)).pipe(Effect.andThen(setExitCode(EXIT.error)))),
  Effect.provide(NodeServices.layer),
  NodeRuntime.runMain
)
