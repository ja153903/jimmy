import { Result, SchemaIssue } from "effect"
import { parseYamlData } from "../yaml.ts"
import { decodeAttestation, type Attestation } from "./schema.ts"

const INFO = "jimmy-attestation"

type Fence = { readonly marker: string; readonly attestation: boolean; readonly lines: Array<string> }

const OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/

// Fenced blocks whose info string is exactly jimmy-attestation. A fence nested
// inside another fence is content, so a quoted example is never counted.
// An unclosed attestation fence is reported, never read.
export const attestationBlocks = (body: string): Result.Result<ReadonlyArray<string>, string> => {
  const blocks: Array<string> = []
  let open: Fence | undefined
  for (const line of body.split(/\r?\n/)) {
    if (open === undefined) {
      const match = OPEN.exec(line)
      const marker = match?.[1]
      if (marker === undefined) continue
      const info = (match?.[2] ?? "").trim()
      if (marker.startsWith("`") && info.includes("`")) continue
      open = { marker, attestation: info === INFO, lines: [] }
      continue
    }
    const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line)?.[1]
    if (close !== undefined && close[0] === open.marker[0] && close.length >= open.marker.length) {
      if (open.attestation) blocks.push(open.lines.join("\n"))
      open = undefined
      continue
    }
    open.lines.push(line)
  }
  if (open?.attestation === true) return Result.fail(`the ${INFO} block is not closed`)
  return Result.succeed(blocks)
}

export const readAttestation = (body: string): Result.Result<Attestation, ReadonlyArray<string>> => {
  const blocks = attestationBlocks(body)
  if (Result.isFailure(blocks)) return Result.fail([blocks.failure])
  const [block, ...rest] = blocks.success
  if (block === undefined) return Result.fail([`the PR body has no ${INFO} block`])
  if (rest.length > 0) return Result.fail([`the PR body has ${blocks.success.length} ${INFO} blocks; it needs exactly one`])
  const data = parseYamlData(block)
  if (Result.isFailure(data)) return Result.fail(data.failure)
  const decoded = decodeAttestation(data.success)
  return Result.isSuccess(decoded)
    ? Result.succeed(decoded.success)
    : Result.fail([SchemaIssue.makeFormatterDefault()(decoded.failure.issue)])
}
