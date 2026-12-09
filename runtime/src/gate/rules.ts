import { parentBranch, reviewTier } from "../plan/derive.ts"
import { globMatches } from "../plan/glob.ts"
import type { Plan, Unit } from "../plan/schema.ts"
import { validatePlan, type SpecFile } from "../plan/validate.ts"
import type { AttestedCheck, Attestation, CiEntry, Sha } from "./schema.ts"

// The merge gate from docs/attestation.md as a pure function over what the
// runtime observed. Every rule runs, so one report lists every failure.

export type GateRule = 1 | 2 | 3 | 4 | 5 | 6 | "attestation"
export type GateFailure = { readonly rule: GateRule; readonly message: string }

export type CiState =
  | { readonly kind: "green" }
  | { readonly kind: "none" }
  | {
      readonly kind: "not-green"
      readonly failed: ReadonlyArray<string>
      readonly pending: ReadonlyArray<string>
      readonly missing: ReadonlyArray<string>
    }

// One word for the ledger and the reconciler: failed outranks missing, which
// outranks pending, because only a failure needs a fix.
export type CiSummary = "green" | "none" | "failed" | "missing" | "pending"

export const ciSummary = (ci: CiState): CiSummary => {
  switch (ci.kind) {
    case "green":
    case "none":
      return ci.kind
    case "not-green":
      return ci.failed.length > 0 ? "failed" : ci.missing.length > 0 ? "missing" : "pending"
    default: {
      const exhaustive: never = ci
      return exhaustive
    }
  }
}

// The review range's diff, observed by the runtime from git.
export type ReviewDiff =
  | { readonly kind: "observed"; readonly patchId: string }
  | { readonly kind: "malformed" }
  | { readonly kind: "unavailable"; readonly reason: string }

export type PullRequestState = {
  readonly state: string
  readonly isDraft: boolean
  readonly baseRefName: string
  readonly ci: CiState
}

export type Observed = {
  readonly head: Sha
  readonly base: Sha
  readonly patchId: string
  readonly changedPaths: ReadonlyArray<string>
  readonly reviewDiff: ReviewDiff
  // Repository paths of the plan file and its spec, when they live in the repo.
  readonly planFiles: ReadonlyArray<string>
}

// Stack mode: a unit's PR targets its dependency's branch, not the plan's base.
// ciOptional: the operator lets CI that is absent, unfinished, or missing a
// required check pass rule 1. CI that failed still holds.
export type GateMode = { readonly stack: boolean; readonly ciOptional: boolean }

export type GateInput = {
  readonly mode: GateMode
  readonly plan: Plan
  readonly spec: SpecFile
  readonly unit: Unit
  readonly attestation: Attestation
  readonly pullRequest: PullRequestState
  readonly observed: Observed
}

const GREEN_CONCLUSIONS = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"])

const ciName = (entry: CiEntry): string =>
  entry.__typename === "CheckRun" ? [entry.workflowName, entry.name].filter(Boolean).join(" / ") : entry.context

// Check runs and commit statuses are keyed apart, and a check run by its
// (workflow, name) pair, so neither a posted status nor a workflowless check
// run named "CI / test" stands in for the CI workflow's test job.
const ciKey = (entry: CiEntry): string =>
  entry.__typename === "CheckRun"
    ? JSON.stringify([entry.__typename, entry.workflowName ?? null, entry.name])
    : JSON.stringify([entry.__typename, entry.context])

// The "workflow / job" name a required check matches. Only a check run from a
// workflow has one.
const requiredName = (entry: CiEntry): string | undefined =>
  entry.__typename === "CheckRun" && entry.workflowName ? `${entry.workflowName} / ${entry.name}` : undefined

const isGreen = (entry: CiEntry): boolean =>
  entry.__typename === "CheckRun"
    ? entry.status === "COMPLETED" && GREEN_CONCLUSIONS.has(entry.conclusion ?? "")
    : entry.state === "SUCCESS"

const isFinished = (entry: CiEntry): boolean =>
  entry.__typename === "CheckRun" ? entry.status === "COMPLETED" : entry.state !== "PENDING" && entry.state !== "EXPECTED"

// A re-run reports again under the same name, and the latest run decides. A
// run that has not finished may have no start time yet, so any unfinished run
// makes the name pending rather than sorting behind an older success.
type NameState = "green" | "pending" | "failed"

const nameState = (entries: ReadonlyArray<CiEntry>): NameState => {
  if (!entries.every(isFinished)) return "pending"
  const latest = entries.reduce((newest, entry) => ((entry.startedAt ?? "") >= (newest.startedAt ?? "") ? entry : newest))
  return isGreen(latest) ? "green" : "failed"
}

// A required check is satisfied only by a workflow's check run.
export const ciState = (entries: ReadonlyArray<CiEntry>, required: ReadonlyArray<string>): CiState => {
  const byName = new Map<string, Array<CiEntry>>()
  for (const entry of entries) byName.set(ciKey(entry), [...(byName.get(ciKey(entry)) ?? []), entry])
  const reported = new Set(entries.map(requiredName))
  const missing = required.filter((name) => !reported.has(name))
  if (byName.size === 0 && missing.length === 0) return { kind: "none" }
  const groups = [...byName.values()]
  const named = (state: NameState) =>
    groups.filter((group) => nameState(group) === state).flatMap((group) => group.slice(0, 1).map(ciName))
  const failed = named("failed")
  const pending = named("pending")
  return failed.length === 0 && pending.length === 0 && missing.length === 0
    ? { kind: "green" }
    : { kind: "not-green", failed, pending, missing }
}

const fail = (rule: GateRule, message: string): GateFailure => ({ rule, message })

const checkLiveHead = (pullRequest: PullRequestState, ciOptional: boolean): ReadonlyArray<GateFailure> => {
  const ci = pullRequest.ci
  const unfinished = [
    ...(ci.kind === "none" ? [fail(1, "no CI reported at head")] : []),
    ...(ci.kind === "not-green" && ci.pending.length > 0 ? [fail(1, `CI has not finished at head: ${ci.pending.join(", ")}`)] : []),
    ...(ci.kind === "not-green" ? ci.missing.map((name) => fail(1, `required check ${name} did not report at head`)) : [])
  ]
  return [
    ...(pullRequest.state === "OPEN" ? [] : [fail(1, `the PR is ${pullRequest.state.toLowerCase()}, not open`)]),
    ...(pullRequest.isDraft ? [fail(1, "the PR is a draft")] : []),
    ...(ci.kind === "not-green" && ci.failed.length > 0 ? [fail(1, `CI failed at head: ${ci.failed.join(", ")}`)] : []),
    ...(ciOptional ? [] : unfinished)
  ]
}

const isCleanAt = (head: Sha) => (check: AttestedCheck): boolean => check.exit === 0 && check.tree === head

const checkCleanEvidence = ({ attestation, observed }: GateInput): ReadonlyArray<GateFailure> =>
  attestation.checks.flatMap((check, index) => [
    ...(check.exit === 0 ? [] : [fail(2, `check ${index} (${check.run}) exited ${check.exit}`)]),
    ...(check.tree === observed.head ? [] : [fail(2, `check ${index} (${check.run}) ran on ${check.tree}, not head ${observed.head}`)])
  ])

const checkCoverage = ({ unit, attestation }: GateInput): ReadonlyArray<GateFailure> =>
  unit.covers.flatMap((id) => {
    const entries = attestation.scenarios.filter((entry) => entry.id === id)
    if (entries.length === 0) return [fail(3, `scenario ${id} has no entry`)]
    return entries.flatMap((entry) => {
      if (entry.status === "gap") return [fail(3, `scenario ${id} is a gap; a human decides`)]
      if (entry.evidence.length === 0) return [fail(3, `scenario ${id} is covered with no evidence`)]
      return entry.evidence
        .filter((index) => index >= attestation.checks.length)
        .map((index) => fail(3, `scenario ${id} cites check ${index}, which does not exist`))
    })
  })

const checkLiveProof = ({ unit, attestation, observed }: GateInput): ReadonlyArray<GateFailure> =>
  unit.interaction && !attestation.checks.some((check) => check.kind === "live" && isCleanAt(observed.head)(check))
    ? [fail(4, `${unit.id} has interaction: true but no passing live check at head`)]
    : []

const RANGE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})\.\.(?:[0-9a-f]{40}|[0-9a-f]{64})$/

export const isReviewRange = (range: string): boolean => RANGE.test(range)

// Equal verbatim patch ids mean the reviewed diff is this diff: the range ends
// at head, or at an earlier head that a clean rebase moved.
const checkReviewedDiff = ({ attestation, observed }: GateInput): ReadonlyArray<GateFailure> => {
  const diff = observed.reviewDiff
  switch (diff.kind) {
    case "malformed":
      return [fail(5, `review.range ${attestation.review.range} is not <full sha>..<full sha>`)]
    case "unavailable":
      return [fail(5, `cannot verify review.range ${attestation.review.range}: ${diff.reason}`)]
    case "observed":
      if (observed.patchId === "") return [fail(5, "the PR has no changes to review")]
      return diff.patchId === observed.patchId
        ? []
        : [fail(5, `review.range ${attestation.review.range} is not the diff at head; review again`)]
    default: {
      const exhaustive: never = diff
      return exhaustive
    }
  }
}

const checkReview = (input: GateInput): ReadonlyArray<GateFailure> => {
  const { unit, attestation } = input
  const { review, challenge } = attestation
  const deep = reviewTier(unit) === "deep"
  return [
    ...(review.verdict === "pass" ? [] : [fail(5, `review verdict is ${review.verdict}`)]),
    ...checkReviewedDiff(input),
    ...review.findings
      .filter((finding) => finding.disposition === "open")
      .map((finding) => fail(5, `finding is open: ${finding.summary}`)),
    ...(deep && review.tier !== "deep" ? [fail(5, `${unit.id} has risk, so it needs a deep review, not ${review.tier}`)] : []),
    ...(deep && challenge.status !== "pass" ? [fail(5, `${unit.id} has risk, so it needs challenge pass, not ${challenge.status}`)] : [])
  ]
}

// A path another unit also writes can carry that unit's stricter rules. The
// block names its own unit, so the gate holds when a changed path belongs to
// a unit with risk or interaction the named unit lacks.
const stricterOwners = (plan: Plan, unit: Unit, path: string): ReadonlyArray<Unit> =>
  plan.units.filter(
    (other) =>
      other.id !== unit.id &&
      other.writes.some((glob) => globMatches(glob, path)) &&
      (other.risk.some((risk) => !unit.risk.includes(risk)) || (other.interaction && !unit.interaction))
  )

const checkPlanMatch = ({ mode, plan, spec, unit, attestation, pullRequest, observed }: GateInput): ReadonlyArray<GateFailure> => {
  const revision = `${plan.id}@${plan.revision}`
  const planFailures = validatePlan(plan, spec, { draft: false, stack: mode.stack })
  const base = mode.stack ? parentBranch(plan, unit) : plan.target.base
  return [
    ...(attestation.plan === revision ? [] : [fail(6, `attestation names ${attestation.plan}, but the plan is ${revision}`)]),
    ...planFailures.map((failure) => fail(6, `plan check fails: ${failure.message}`)),
    ...(pullRequest.baseRefName === base ? [] : [fail(6, `the PR targets ${pullRequest.baseRefName}, but it should target ${base}`)]),
    ...observed.changedPaths.flatMap((path) => [
      ...(unit.writes.some((glob) => globMatches(glob, path)) ? [] : [fail(6, `${path} is outside ${unit.id}'s writes`)]),
      ...(observed.planFiles.includes(path) ? [fail(6, `the PR changes ${path}, the plan or its spec`)] : []),
      ...stricterOwners(plan, unit, path).map((other) =>
        fail(6, `${path} is also in ${other.id}'s writes, and ${other.id} needs stricter review than ${unit.id}`)
      )
    ])
  ]
}

export const checkGate = (input: GateInput): ReadonlyArray<GateFailure> => [
  ...checkLiveHead(input.pullRequest, input.mode.ciOptional),
  ...checkCleanEvidence(input),
  ...checkCoverage(input),
  ...checkLiveProof(input),
  ...checkReview(input),
  ...checkPlanMatch(input)
]

// When the block cannot be used, only the PR-level rule still means anything.
export const checkUnusableAttestation = (
  pullRequest: PullRequestState,
  problems: ReadonlyArray<string>
): ReadonlyArray<GateFailure> => [
  ...problems.map((problem) => fail("attestation", problem)),
  // The attestation already holds the PR, so CI strictness changes nothing.
  ...checkLiveHead(pullRequest, false)
]
