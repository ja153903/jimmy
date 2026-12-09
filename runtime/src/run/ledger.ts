import { createHash } from "node:crypto"
import { Data, Effect, FileSystem, Result, Schema, SchemaIssue } from "effect"
import { Sha } from "../gate/schema.ts"
import { UnitId, type Unit } from "../plan/schema.ts"
import { isRfc3339 } from "../plan/validate.ts"

// The run ledger: append-only JSON lines beside the plan, one event per
// line. It is the runtime's memory between ticks. A line that does not decode
// stops the run; it is never skipped, because a skipped event could be the
// one that blocks a unit.

export class LedgerMalformed extends Data.TaggedError("LedgerMalformed")<{
  readonly path: string
  readonly issues: ReadonlyArray<string>
}> {}

export class LedgerUnreadable extends Data.TaggedError("LedgerUnreadable")<{
  readonly path: string
  readonly reason: string
}> {}

export const AgentRole = Schema.Literals(["implementer", "challenger", "reviewer"])
export type AgentRole = typeof AgentRole.Type

const Text = Schema.NonEmptyString
const Finding = Schema.Struct({ summary: Text })
const Timestamp = Schema.String.pipe(Schema.check(Schema.makeFilter(isRfc3339, { expected: "an RFC 3339 time" })))
const PullRequestNumber = Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(1)))

// What an agent run was launched to do; only that action's outcome ends it.
export const DispatchedAction = Schema.Literals(["write-contract", "revise-contract", "implement", "fix", "challenge", "review"])
export type DispatchedAction = typeof DispatchedAction.Type

const Count = Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(0)))

// One model's share of an agent run. costUsd is claude's list-price figure.
export const ModelTokens = Schema.Struct({
  model: Text,
  input: Count,
  output: Count,
  cacheRead: Count,
  cacheWrite: Count,
  thinking: Count,
  costUsd: Schema.Number.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(0)))
})
export type ModelTokens = typeof ModelTokens.Type

const event = <const Type extends string, const Fields extends Schema.Struct.Fields>(type: Type, fields: Fields) =>
  Schema.Struct({
    type: Schema.Literal(type),
    unit: UnitId,
    revision: Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(1))),
    at: Timestamp,
    ...fields
  })

export const LedgerEvent = Schema.Union([
  // fingerprint: the unit's definition when it started; see unitFingerprint.
  // planDigest: sha256 of plan.yaml's bytes when the unit started.
  event("started", { branch: Text, parent: Text, fingerprint: Text, planDigest: Text }),
  // Appended before an agent launches, so a crash leaves a trace to recover.
  event("dispatched", { role: AgentRole, action: DispatchedAction, session: Text }),
  // What a run consumed, appended when claude exits and before its outcome.
  // A run with none (stopped, or crashed with the runtime) counts at its cap.
  event("usage", { role: AgentRole, action: DispatchedAction, session: Text, models: Schema.Array(ModelTokens), turns: Count, durationMs: Count }),
  // Problems an agent reported in the task or its environment, for the operator.
  event("problems", { role: AgentRole, session: Text, problems: Schema.Array(Text) }),
  event("contract", { session: Text }),
  event("challenge", { run: Text, verdict: Schema.Literals(["pass", "issues"]), findings: Schema.Array(Finding) }),
  event("implemented", { session: Text, head: Sha }),
  event("agent-failed", { role: AgentRole, session: Text, reason: Text }),
  // A run that died with an earlier runtime process. It ends the run but is
  // not the agent's failure, so it never counts toward blocking the unit.
  event("abandoned", { role: AgentRole, session: Text }),
  // The runtime's own run of the unit's verify commands at head, in the
  // sandbox. "error" means the sandbox or checkout failed, not a test.
  event("checked", { head: Sha, outcome: Schema.Literals(["passed", "failed", "error"]), failures: Schema.Array(Text) }),
  event("pushed", { head: Sha }),
  event("pr", { number: PullRequestNumber }),
  event("review", {
    run: Text,
    tier: Schema.Literals(["fast", "deep"]),
    mode: Schema.Literals(["static", "executed"]),
    range: Text,
    head: Sha,
    verdict: Schema.Literals(["pass", "issues", "missing"]),
    findings: Schema.Array(Finding)
  }),
  // digest: sha256 of the block text exactly as the gate extracts it.
  event("attested", { head: Sha, digest: Text }),
  event("gated", {
    head: Sha,
    result: Schema.Literals(["pass", "hold"]),
    ci: Schema.Literals(["green", "none", "failed", "missing", "pending"]),
    failures: Schema.Array(Schema.Struct({ rule: Text, message: Text }))
  }),
  event("blocked", { reason: Text })
])
export type LedgerEvent = typeof LedgerEvent.Type

const decodeEvent = Schema.decodeUnknownResult(LedgerEvent, { errors: "all", onExcessProperty: "error" })

const parseLine = (line: string): Result.Result<unknown, string> => {
  try {
    return Result.succeed(JSON.parse(line))
  } catch (error) {
    return Result.fail(error instanceof Error ? error.message : String(error))
  }
}

export const parseLedger = (text: string): Result.Result<ReadonlyArray<LedgerEvent>, ReadonlyArray<string>> => {
  const events: Array<LedgerEvent> = []
  const issues: Array<string> = []
  text.split("\n").forEach((line, index) => {
    if (line.trim() === "") return
    const json = parseLine(line)
    if (Result.isFailure(json)) return issues.push(`line ${index + 1}: ${json.failure}`)
    const decoded = decodeEvent(json.success)
    if (Result.isFailure(decoded)) {
      return issues.push(`line ${index + 1}: ${SchemaIssue.makeFormatterDefault()(decoded.failure.issue)}`)
    }
    events.push(decoded.success)
  })
  return issues.length > 0 ? Result.fail(issues) : Result.succeed(events)
}

// A missing ledger is an empty one: nothing has started.
export const readLedger = (path: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    if (!(yield* fs.exists(path).pipe(Effect.mapError((error) => new LedgerUnreadable({ path, reason: error.message }))))) {
      return []
    }
    const text = yield* fs.readFileString(path).pipe(Effect.mapError((error) => new LedgerUnreadable({ path, reason: error.message })))
    const parsed = parseLedger(text)
    if (Result.isFailure(parsed)) return yield* new LedgerMalformed({ path, issues: parsed.failure })
    return parsed.success
  })

// The fields whose change invalidates a unit's evidence (docs/plan.md
// Revisions), plus its dependencies and kind, hashed in a fixed key order.
export const unitFingerprint = (unit: Unit): string =>
  createHash("sha256")
    .update(
      JSON.stringify([unit.kind, unit.depends_on, unit.writes, unit.covers, unit.risk, unit.interaction, unit.verify.map((check) => [check.kind, check.run, check.cwd])])
    )
    .digest("hex")

export class LedgerUnwritable extends Data.TaggedError("LedgerUnwritable")<{
  readonly path: string
  readonly reason: string
}> {}

const encodeEvent = Schema.encodeSync(LedgerEvent)

// One line per event, always through the schema, appended with O_APPEND.
export const appendEvent = (path: string, event: LedgerEvent) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    yield* fs.writeFileString(path, `${JSON.stringify(encodeEvent(event))}\n`, { flag: "a" })
  }).pipe(Effect.mapError((error) => new LedgerUnwritable({ path, reason: error.message })))
