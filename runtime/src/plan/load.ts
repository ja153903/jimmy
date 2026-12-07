import { createHash } from "node:crypto"
import { Data, Effect, FileSystem, Path, Result, SchemaIssue } from "effect"
import { parseDocument } from "yaml"
import { decodePlan, type Plan } from "./schema.ts"
import { specPathError, type SpecFile } from "./validate.ts"

// The edge: read plan.yaml and its spec. A missing or unreadable spec is data
// for rule 1, never a load failure, so it is reported with every other rule.

export class PlanUnreadable extends Data.TaggedError("PlanUnreadable")<{
  readonly path: string
  readonly reason: string
}> {}

export class PlanMalformed extends Data.TaggedError("PlanMalformed")<{
  readonly path: string
  readonly issues: ReadonlyArray<string>
}> {}

export type LoadedPlan = { readonly plan: Plan; readonly planDir: string }

// YAML 1.2 core schema keeps an unquoted timestamp a string and rejects
// duplicate keys; every syntax error is collected.
export const parsePlanText = (text: string): Result.Result<Plan, ReadonlyArray<string>> => {
  const document = parseDocument(text, { version: "1.2", schema: "core", uniqueKeys: true, prettyErrors: false })
  if (document.errors.length > 0) return Result.fail(document.errors.map((error) => error.message))
  const json = toPlainData(document)
  if (Result.isFailure(json)) return Result.fail(json.failure)
  const decoded = decodePlan(json.success)
  return Result.isSuccess(decoded)
    ? Result.succeed(decoded.success)
    : Result.fail([SchemaIssue.makeFormatterDefault()(decoded.failure.issue)])
}

// toJS throws on alias expansion beyond yaml's limit; that is malformed input.
const toPlainData = (document: ReturnType<typeof parseDocument>): Result.Result<unknown, ReadonlyArray<string>> => {
  try {
    return Result.succeed(document.toJS())
  } catch (error) {
    return Result.fail([error instanceof Error ? error.message : String(error)])
  }
}

export const sha256Hex = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex")

export const loadPlan = (planPath: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const text = yield* fs
      .readFileString(planPath)
      .pipe(Effect.mapError((error) => new PlanUnreadable({ path: planPath, reason: error.message })))
    const parsed = parsePlanText(text)
    if (Result.isFailure(parsed)) return yield* new PlanMalformed({ path: planPath, issues: parsed.failure })
    return { plan: parsed.success, planDir: path.dirname(path.resolve(planPath)) } satisfies LoadedPlan
  })

// Hashes raw bytes, so a line-ending or BOM change counts as an edit. Reading
// follows symlinks, so a linked spec hashes its target.
export const readSpecFile = ({ plan, planDir }: LoadedPlan) =>
  Effect.gen(function* () {
    if (specPathError(plan.spec.path) !== undefined) {
      return { kind: "unreadable", reason: "spec.path is not inside the plan's folder" } satisfies SpecFile
    }
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    return yield* fs.readFile(path.join(planDir, plan.spec.path)).pipe(
      Effect.map((bytes): SpecFile => ({ kind: "read", sha256: sha256Hex(bytes) })),
      Effect.catch((error) => Effect.succeed<SpecFile>({ kind: "unreadable", reason: error.message }))
    )
  })
