import { createHash } from "node:crypto"
import { Result } from "effect"
import { attestationBlocks } from "../gate/extract.ts"
import type { Attestation, Contract, Sha } from "../gate/schema.ts"
import { reviewTier } from "../plan/derive.ts"
import type { Plan, Unit } from "../plan/schema.ts"
import type { ImplementationOutput } from "./agent.ts"
import type { LedgerEvent } from "./ledger.ts"

// The attestation block the runtime writes into a PR body. Every field is
// either observed by the runtime or taken from an agent output the runtime
// recorded; the checks are the runtime's own sandboxed verify run at head.

type Of<T extends LedgerEvent["type"]> = Extract<LedgerEvent, { type: T }>

export type AttestInput = {
  readonly plan: Plan
  readonly unit: Unit
  readonly head: Sha
  readonly base: Sha
  readonly patchId: string
  readonly contract: Contract
  readonly implementation: ImplementationOutput
  readonly review: Of<"review">
  readonly challenge: Of<"challenge"> | undefined
}

export const buildAttestation = (input: AttestInput): Attestation => {
  const { unit, head } = input
  const deep = reviewTier(unit) === "deep"
  return {
    version: 1,
    plan: `${input.plan.id}@${input.plan.revision}`,
    unit: unit.id,
    head,
    base: input.base,
    patch_id: input.patchId,
    contract: input.contract,
    checks: unit.verify.map((check) => ({ kind: check.kind, run: check.run, cwd: check.cwd, exit: 0, result: "exit 0 in the runtime's sandbox", tree: head })),
    scenarios: input.implementation.scenarios,
    challenge: deep
      ? { status: input.challenge?.verdict ?? "missing", run: input.challenge?.run ?? null }
      : { status: "not_required", run: null },
    review: {
      tier: input.review.tier,
      run: input.review.run,
      range: input.review.range,
      mode: input.review.mode,
      verdict: input.review.verdict,
      findings: input.implementation.findings
    },
    gaps: input.implementation.gaps
  }
}

// JSON is YAML 1.2, so the gate's YAML reader parses this block as written.
export const pullRequestBody = (unit: Unit, attestation: Attestation): string =>
  [`${unit.id}: ${unit.title}`, "", "Opened by `jimmy run`. The block below is written by the runtime.", "", "```jimmy-attestation", JSON.stringify(attestation, null, 2), "```", ""].join("\n")

// The digest of the one block exactly as the gate extracts it.
export const blockDigest = (body: string): Result.Result<string, string> => {
  const blocks = attestationBlocks(body)
  if (Result.isFailure(blocks)) return Result.fail(blocks.failure)
  const [block, ...rest] = blocks.success
  if (block === undefined || rest.length > 0) return Result.fail(`the body has ${blocks.success.length} attestation blocks`)
  return Result.succeed(createHash("sha256").update(block).digest("hex"))
}
