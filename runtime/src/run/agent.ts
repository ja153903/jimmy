import { Duration, Effect, Result, Schema, SchemaIssue } from "effect"
import { Contract, Finding, ScenarioEvidence } from "../gate/schema.ts"
import { runToExit } from "../process.ts"
import type { AgentRole, ModelTokens } from "./ledger.ts"

// Launching one `claude -p` run and decoding what it returns. Every agent runs
// under Claude Code's sandbox: writes only inside its own clone, no network
// except the domains the operator allowed, no reads of credentials or of the
// runtime's own records, and no GitHub token in its environment. The tool
// denials below are a second layer, not the guarantee.

const Text = Schema.NonEmptyString

export const ContractOutput = Contract

export const VerdictOutput = Schema.Struct({
  verdict: Schema.Literals(["pass", "issues"]),
  findings: Schema.Array(Schema.Struct({ summary: Text }))
})
export type VerdictOutput = typeof VerdictOutput.Type

// scenarios[].evidence indexes the unit's verify list, which the runtime runs.
// blocked reports a problem outside the code (the sandbox, a missing file or
// credential) that another fix round cannot solve.
export const ImplementationOutput = Schema.Struct({
  contract: Schema.optionalKey(Contract),
  scenarios: Schema.Array(ScenarioEvidence),
  gaps: Schema.Array(Schema.String),
  findings: Schema.Array(Finding),
  blocked: Schema.optionalKey(Schema.Struct({ reason: Text }))
})
export type ImplementationOutput = typeof ImplementationOutput.Type

// Every agent may also return problems: something in the task or its
// environment that looks broken but did not stop it. The runtime strips them
// before the role's own decode and records them for the operator.
const Problems = Schema.Struct({ problems: Schema.optionalKey(Schema.Array(Text)) })

export type OutputSchema = Schema.Struct<Schema.Struct.Fields>

const withProblems = (schema: OutputSchema) => Schema.Struct({ ...schema.fields, ...Problems.fields })

export type AgentEnvironment = {
  readonly claude: string
  readonly pluginDir: string
  readonly allowDomains: ReadonlyArray<string>
  readonly budgetUsd: number
  // Wall-clock limits: an agent run, and each verify command.
  readonly agentTimeout: Duration.Duration
  readonly checkTimeout: Duration.Duration
  // Absolute paths no agent or verify command may read.
  readonly deniedReads: ReadonlyArray<string>
  readonly env: Readonly<Record<string, string>>
}

// What one claude run consumed, from its final JSON. Costs are list price
// (claude's costBasis), not the bill; tokens are the measurement.
export type Usage = {
  readonly models: ReadonlyArray<ModelTokens>
  readonly turns: number
  readonly durationMs: number
}

export type AgentRun = {
  // The run's structured output without problems, or why there is none.
  readonly output: Result.Result<unknown, string>
  readonly problems: ReadonlyArray<string>
  // Undefined when claude printed no usage, as when it was stopped.
  readonly usage: Usage | undefined
}

export type Launch = {
  readonly role: AgentRole
  readonly session: string
  readonly cwd: string
  // A plugin agent, or undefined for Claude Code's own default agent.
  readonly agent: string | undefined
  readonly model: string | undefined
  readonly readOnly: boolean
  readonly prompt: string
  readonly schema: OutputSchema
  // This launch's spend cap: the per-run cap or the run budget's share left.
  readonly budgetUsd: number
}

const TOKEN_VARIABLES = ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN"]

export const agentEnvironment = (source: Readonly<Record<string, string | undefined>>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(source).flatMap(([key, value]) => (value === undefined || TOKEN_VARIABLES.includes(key) ? [] : [[key, value]]))
  )

// Path rules take //<absolute path>.
export const agentSettings = (environment: AgentEnvironment) => ({
  permissions: {
    blockWritesOutsideWorkingDirectories: true,
    denyInsteadOfPrompting: true,
    deny: environment.deniedReads.flatMap((path) => [`Read(/${path})`, `Read(/${path}/**)`])
  },
  sandbox: {
    enabled: true,
    autoAllowBashIfSandboxed: true,
    allowUnsandboxedCommands: false,
    network: { allowedDomains: environment.allowDomains },
    filesystem: { denyRead: environment.deniedReads }
  }
})

// claude validates --json-schema in strict mode, which rejects prefixItems.
// Effect emits it beside minItems for non-empty arrays, and minItems alone
// still requires at least one item of the items type.
const withoutPrefixItems = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withoutPrefixItems)
  if (typeof value !== "object" || value === null) return value
  return Object.fromEntries(Object.entries(value).flatMap(([key, child]) => (key === "prefixItems" ? [] : [[key, withoutPrefixItems(child)]])))
}

export const outputSchema = (schema: Schema.Top): string => JSON.stringify(withoutPrefixItems(Schema.toJsonSchemaDocument(schema).schema))

const NEVER = ["Bash(git push:*)", "Bash(gh:*)"]
const EDITS = ["Edit", "Write", "NotebookEdit"]

export const agentArgs = (environment: AgentEnvironment, launch: Launch): ReadonlyArray<string> => [
  "-p",
  "--session-id", launch.session,
  "--output-format", "json",
  "--json-schema", outputSchema(withProblems(launch.schema)),
  "--max-budget-usd", launch.budgetUsd.toFixed(2),
  "--permission-mode", "auto",
  "--setting-sources", "",
  "--strict-mcp-config",
  "--plugin-dir", environment.pluginDir,
  "--settings", JSON.stringify(agentSettings(environment)),
  ...(launch.agent === undefined ? [] : ["--agent", launch.agent]),
  ...(launch.model === undefined ? [] : ["--model", launch.model]),
  "--disallowedTools", ...NEVER, ...(launch.readOnly ? EDITS : []),
  "--",
  launch.prompt
]

const Envelope = Schema.Struct({
  is_error: Schema.Boolean,
  subtype: Schema.String,
  structured_output: Schema.optionalKey(Schema.Unknown)
})
const decodeEnvelope = Schema.decodeUnknownResult(Envelope)

const Count = Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(0)))

// Decoded apart from the envelope, so a change in claude's usage report loses
// the measurement, never the run's result.
const UsageReport = Schema.Struct({
  num_turns: Count,
  duration_ms: Count,
  modelUsage: Schema.Record(
    Schema.String,
    Schema.Struct({
      inputTokens: Count,
      outputTokens: Count,
      cacheReadInputTokens: Count,
      cacheCreationInputTokens: Count,
      thinkingTokens: Schema.optionalKey(Count),
      costUSD: Schema.Number
    })
  )
})
const decodeUsageReport = Schema.decodeUnknownResult(UsageReport)

const toUsage = (json: unknown): Usage | undefined => {
  const report = decodeUsageReport(json)
  if (Result.isFailure(report)) return undefined
  const models = Object.entries(report.success.modelUsage).map(([model, used]) => ({
    model,
    input: used.inputTokens,
    output: used.outputTokens,
    cacheRead: used.cacheReadInputTokens,
    cacheWrite: used.cacheCreationInputTokens,
    thinking: used.thinkingTokens ?? 0,
    costUsd: used.costUSD
  }))
  return { models, turns: report.success.num_turns, durationMs: report.success.duration_ms }
}

const decodeProblems = Schema.decodeUnknownResult(Problems)

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

// Splits problems off the structured output; the rest goes to the role's decode.
const splitProblems = (output: unknown): { readonly output: Result.Result<unknown, string>; readonly problems: ReadonlyArray<string> } => {
  const problems = decodeProblems(output)
  if (Result.isFailure(problems)) {
    return { output: Result.fail(`problems does not match its schema: ${SchemaIssue.makeFormatterDefault()(problems.failure.issue)}`), problems: [] }
  }
  const rest = isRecord(output) ? Object.fromEntries(Object.entries(output).filter(([key]) => key !== "problems")) : output
  return { output: Result.succeed(rest), problems: problems.success.problems ?? [] }
}

const failed = (reason: string, usage: Usage | undefined = undefined): AgentRun => ({ output: Result.fail(reason), problems: [], usage })

const toAgentRun = (finished: { readonly exitCode: number; readonly stdout: Buffer; readonly stderr: string }): AgentRun => {
  const json = parseJson(new TextDecoder().decode(finished.stdout))
  if (Result.isFailure(json)) return failed(`claude exit ${finished.exitCode} without JSON output: ${finished.stderr.trim().slice(0, 300)}`)
  const usage = toUsage(json.success)
  const envelope = decodeEnvelope(json.success)
  if (Result.isFailure(envelope)) return failed(`claude printed an unexpected result: ${SchemaIssue.makeFormatterDefault()(envelope.failure.issue)}`, usage)
  const { is_error, subtype, structured_output } = envelope.success
  if (is_error || subtype !== "success") return failed(`claude ended with ${subtype}${is_error ? " (error)" : ""}`, usage)
  if (structured_output === undefined) return failed("claude returned no structured output", usage)
  return { ...splitProblems(structured_output), usage }
}

const parseJson = (text: string): Result.Result<unknown, string> => {
  try {
    return Result.succeed(JSON.parse(text))
  } catch (error) {
    return Result.fail(error instanceof Error ? error.message : String(error))
  }
}

// What the run returned, or why it returned nothing. Never fails: an agent
// that cannot be launched or answers badly is a ledger event, not a crash.
export const launchAgent = (environment: AgentEnvironment, launch: Launch) =>
  runToExit(environment.claude, agentArgs(environment, launch), { cwd: launch.cwd, env: environment.env }).pipe(
    Effect.map(toAgentRun),
    Effect.catchTag("ProcessFailed", (error) => Effect.succeed(failed(`claude could not run: ${error.reason}`))),
    // Interrupting the run kills the process.
    Effect.timeoutOrElse({
      duration: environment.agentTimeout,
      orElse: () => Effect.succeed(failed(`claude did not finish within ${Duration.format(environment.agentTimeout)}`))
    })
  )

export const decodeOutput = <S extends Schema.Top & { readonly DecodingServices: never }>(schema: S, output: unknown): Result.Result<S["Type"], string> => {
  const decoded = Schema.decodeUnknownResult(schema, { errors: "all", onExcessProperty: "error" })(output)
  return Result.isSuccess(decoded)
    ? Result.succeed(decoded.success)
    : Result.fail(`the output does not match its schema: ${SchemaIssue.makeFormatterDefault()(decoded.failure.issue)}`)
}
