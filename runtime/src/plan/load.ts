import { createHash } from "node:crypto"
import { Data, Effect, FileSystem, Path, Result, SchemaIssue } from "effect"
import { parseYamlData } from "../yaml.ts"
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

export const parsePlanText = (text: string): Result.Result<Plan, ReadonlyArray<string>> => {
  const data = parseYamlData(text)
  if (Result.isFailure(data)) return Result.fail(data.failure)
  const decoded = decodePlan(data.success)
  return Result.isSuccess(decoded)
    ? Result.succeed(decoded.success)
    : Result.fail([SchemaIssue.makeFormatterDefault()(decoded.failure.issue)])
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
