import { Effect, Path, Result } from "effect"
import { mergeMode, type MergeMode } from "../plan/derive.ts"
import { loadPlan, readSpecFile } from "../plan/load.ts"
import { readAttestation } from "./extract.ts"
import {
  changedPaths,
  ensurePullRequestCommits,
  mergeBase,
  observeReviewDiff,
  patchId,
  planFilesInRepo,
  requireGitVersion,
  viewPullRequest
} from "./observe.ts"
import { checkGate, checkUnusableAttestation, ciState, type GateFailure, type GateMode, type PullRequestState } from "./rules.ts"
import type { Sha } from "./schema.ts"

export type GateResult =
  | { readonly kind: "held"; readonly failures: ReadonlyArray<GateFailure>; readonly requiredChecks: number; readonly ciOptional: boolean }
  | {
      readonly kind: "passed"
      readonly requiredChecks: number
      readonly ciOptional: boolean
      readonly revision: string
      readonly unit: string
      readonly head: Sha
      readonly base: Sha
      readonly patchId: string
      readonly merge: MergeMode
    }


// Reads the plan, the PR, and git in the current directory, then applies the
// gate. Observation happens here; every decision is in rules.ts.
export const runGate = (number: number, planPath: string, mode: GateMode, directory = ".") =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const cwd = path.resolve(directory)
    const loaded = yield* loadPlan(planPath)
    const { plan } = loaded
    const requiredChecks = plan.target.required_checks.length
    const { ciOptional } = mode
    const held = (failures: ReadonlyArray<GateFailure>): GateResult => ({ kind: "held", failures, requiredChecks, ciOptional })
    const spec = yield* readSpecFile(loaded)
    const pr = yield* viewPullRequest(plan.target.repo, number)
    const pullRequest: PullRequestState = {
      state: pr.state,
      isDraft: pr.isDraft,
      baseRefName: pr.baseRefName,
      ci: ciState(pr.statusCheckRollup, plan.target.required_checks)
    }

    const attestation = readAttestation(pr.body)
    if (Result.isFailure(attestation)) return held(checkUnusableAttestation(pullRequest, attestation.failure))
    const unit = plan.units.find((candidate) => candidate.id === attestation.success.unit)
    if (unit === undefined) {
      return held(checkUnusableAttestation(pullRequest, [`unit ${attestation.success.unit} is not in the plan`]))
    }

    yield* requireGitVersion(cwd)
    yield* ensurePullRequestCommits(cwd, number, pr)
    const head = pr.headRefOid
    const base = yield* mergeBase(cwd, pr.baseRefOid, head)
    const observed = {
      head,
      base,
      patchId: yield* patchId(cwd, base, head),
      changedPaths: yield* changedPaths(cwd, base, head),
      reviewDiff: yield* observeReviewDiff(cwd, attestation.success.review.range),
      planFiles: yield* planFilesInRepo(cwd, [path.resolve(planPath), path.join(loaded.planDir, plan.spec.path)])
    }
    const failures = checkGate({ mode, plan, spec, unit, attestation: attestation.success, pullRequest, observed })
    if (failures.length > 0) return held(failures)
    return {
      kind: "passed",
      requiredChecks,
      ciOptional,
      revision: `${plan.id}@${plan.revision}`,
      unit: unit.id,
      head,
      base,
      patchId: observed.patchId,
      merge: mergeMode(unit)
    } satisfies GateResult
  })
