import { Schema } from "effect"
import { CheckKind, ScenarioId, UnitId } from "../plan/schema.ts"

// The attestation block from docs/attestation.md and the slice of
// `gh pr view --json` the gate reads, both decoded at the boundary.

export const Sha = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/)),
  Schema.brand("Sha")
)
export type Sha = typeof Sha.Type

// Runtime-authored values an agent may have written. The gate never reads them.
const RuntimeText = Schema.optionalKey(Schema.NullOr(Schema.String))

const NonEmptyText = Schema.NonEmptyString

const AttestedCheck = Schema.Struct({
  kind: CheckKind,
  run: NonEmptyText,
  cwd: NonEmptyText,
  exit: Schema.Int,
  result: NonEmptyText,
  // Compared as text with the observed head, so a short or stale value is a
  // rule 2 failure rather than a malformed block.
  tree: NonEmptyText
})
export type AttestedCheck = typeof AttestedCheck.Type

export const ScenarioEvidence = Schema.Struct({
  id: ScenarioId,
  status: Schema.Literals(["covered", "gap"]),
  evidence: Schema.Array(Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(0))))
})

// A deferred finding cannot exist without its follow-up link.
export const Finding = Schema.Union([
  Schema.Struct({ summary: NonEmptyText, disposition: Schema.Literals(["fixed", "disproved", "open"]) }),
  Schema.Struct({ summary: NonEmptyText, disposition: Schema.Literal("deferred"), follow_up: NonEmptyText })
])

export const Contract = Schema.Struct({
  interpretation: NonEmptyText,
  keep: Schema.NonEmptyArray(NonEmptyText),
  reject: Schema.NonEmptyArray(NonEmptyText)
})
export type Contract = typeof Contract.Type

export const Attestation = Schema.Struct({
  version: Schema.Literal(1),
  plan: Schema.String.pipe(Schema.check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*@[1-9][0-9]*$/))),
  unit: UnitId,
  head: RuntimeText,
  base: RuntimeText,
  patch_id: RuntimeText,
  contract: Contract,
  checks: Schema.Array(AttestedCheck),
  scenarios: Schema.Array(ScenarioEvidence),
  challenge: Schema.Struct({
    status: Schema.Literals(["pass", "issues", "not_required", "missing"]),
    run: RuntimeText
  }),
  review: Schema.Struct({
    tier: Schema.Literals(["fast", "deep"]),
    run: RuntimeText,
    range: Schema.String,
    mode: Schema.Literals(["static", "executed"]),
    verdict: Schema.Literals(["pass", "issues", "missing"]),
    findings: Schema.Array(Finding)
  }),
  gaps: Schema.Array(Schema.String)
})
export type Attestation = typeof Attestation.Type

export const decodeAttestation = Schema.decodeUnknownResult(Attestation, {
  errors: "all",
  onExcessProperty: "error"
})

// Status values stay strings: anything the gate does not recognize as green
// is not green.
const CheckRun = Schema.Struct({
  __typename: Schema.Literal("CheckRun"),
  name: Schema.String,
  workflowName: Schema.optionalKey(Schema.NullOr(Schema.String)),
  status: Schema.String,
  conclusion: Schema.NullOr(Schema.String),
  startedAt: Schema.optionalKey(Schema.NullOr(Schema.String))
})

const StatusContext = Schema.Struct({
  __typename: Schema.Literal("StatusContext"),
  context: Schema.String,
  state: Schema.String,
  startedAt: Schema.optionalKey(Schema.NullOr(Schema.String))
})

export const CiEntry = Schema.Union([CheckRun, StatusContext])
export type CiEntry = typeof CiEntry.Type

export const PULL_REQUEST_FIELDS = "state,isDraft,headRefOid,baseRefName,baseRefOid,body,statusCheckRollup"

export const PullRequest = Schema.Struct({
  state: Schema.String,
  isDraft: Schema.Boolean,
  headRefOid: Sha,
  baseRefName: Schema.String,
  baseRefOid: Sha,
  body: Schema.String,
  statusCheckRollup: Schema.Array(CiEntry)
})
export type PullRequest = typeof PullRequest.Type

// gh adds fields over time; extra keys are ignored here, unlike in the block.
export const decodePullRequest = Schema.decodeUnknownResult(PullRequest, { errors: "all" })
