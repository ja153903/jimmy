import { Effect, Result, Schema, SchemaIssue } from "effect"
import { ForgeMalformed } from "../gate/observe.ts"
import { Sha } from "../gate/schema.ts"
import { unitBranch } from "../plan/derive.ts"
import type { Plan, UnitId } from "../plan/schema.ts"
import { runText } from "../process.ts"
import type { LedgerEvent } from "./ledger.ts"
import type { ForgePullRequest } from "./reconcile.ts"

// The forge's view of each started unit's branch. `gh pr list --head` matches
// the branch name from any fork, so only PRs whose head repository belongs to
// the plan repository's owner count.

const ListedPullRequest = Schema.Struct({
  number: Schema.Int,
  headRefOid: Sha,
  state: Schema.String,
  isDraft: Schema.Boolean,
  baseRefName: Schema.String,
  headRepositoryOwner: Schema.Struct({ login: Schema.String })
})

const decodeListed = Schema.decodeUnknownResult(Schema.Array(ListedPullRequest), { errors: "all" })

const parseJson = (text: string): Result.Result<unknown, string> => {
  try {
    return Result.succeed(JSON.parse(text))
  } catch (error) {
    return Result.fail(error instanceof Error ? error.message : String(error))
  }
}

export const listBranchPullRequests = (repo: string, branch: string) =>
  Effect.gen(function* () {
    const text = yield* runText("gh", [
      "pr", "list", "-R", repo, "--head", branch, "--state", "all", "--limit", "100",
      "--json", "number,headRefOid,state,isDraft,baseRefName,headRepositoryOwner"
    ])
    const json = parseJson(text)
    if (Result.isFailure(json)) return yield* new ForgeMalformed({ reason: json.failure })
    const decoded = decodeListed(json.success)
    if (Result.isFailure(decoded)) {
      return yield* new ForgeMalformed({ reason: SchemaIssue.makeFormatterDefault()(decoded.failure.issue) })
    }
    const owner = (repo.split("/")[0] ?? "").toLowerCase()
    return decoded.success
      .filter((pr) => pr.headRepositoryOwner.login.toLowerCase() === owner)
      .map((pr): ForgePullRequest => ({
        number: pr.number,
        head: pr.headRefOid,
        state: pr.state,
        isDraft: pr.isDraft,
        baseRefName: pr.baseRefName
      }))
  })

export const observeForge = (plan: Plan, events: ReadonlyArray<LedgerEvent>) =>
  Effect.gen(function* () {
    const started = plan.units.filter((unit) => events.some((event) => event.type === "started" && event.unit === unit.id))
    const lists = yield* Effect.forEach(started, (unit) =>
      listBranchPullRequests(plan.target.repo, unitBranch(plan, unit.id)).pipe(Effect.map((prs) => [unit.id, prs] as const))
    )
    return new Map<UnitId, ReadonlyArray<ForgePullRequest>>(lists)
  })
