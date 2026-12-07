import { Result } from "effect"
import { describe, expect, it } from "vitest"
import { blockDigest } from "../src/run/attest.ts"

describe("blockDigest (C5)", () => {
  const body = 'P1: Root\n\n```jimmy-attestation\n{\n  "version": 1\n}\n```\n'

  it("hashes the block as the gate extracts it, whatever the line endings", () => {
    const lf = blockDigest(body)
    const crlf = blockDigest(body.replaceAll("\n", "\r\n"))
    expect(Result.isSuccess(lf) && Result.isSuccess(crlf) && lf.success === crlf.success).toBe(true)
  })

  it("changes when the block changes and refuses a body without exactly one block", () => {
    const edited = blockDigest(body.replace('"version": 1', '"version": 2'))
    expect(Result.getOrThrow(edited)).not.toBe(Result.getOrThrow(blockDigest(body)))
    expect(Result.isFailure(blockDigest("no block"))).toBe(true)
    expect(Result.isFailure(blockDigest(body + body))).toBe(true)
  })
})
