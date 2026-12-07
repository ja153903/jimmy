import { describe, expect, it } from "vitest"
import { globMatches, globSyntaxError, globsMayOverlap } from "../src/plan/glob.ts"

describe("globSyntaxError", () => {
  it.each(["src/a.ts", "src/**", "src/*.ts", "**/x.ts", "a/b-c_d.e"])("accepts %s", (glob) => {
    expect(globSyntaxError(glob)).toBeUndefined()
  })

  it.each([
    ["src/{a,b}/x.ts", "outside the plan dialect"],
    ["src/[ab].ts", "outside the plan dialect"],
    ["src/?.ts", "outside the plan dialect"],
    ["!src/a.ts", "outside the plan dialect"],
    ["src/@(a|b).ts", "outside the plan dialect"],
    ["./src/a.ts", ". or .."],
    ["src/../a.ts", ". or .."],
    ["src//a.ts", "empty segment"],
    ["src/sync/", "ends with /"],
    ["/src/a.ts", "absolute"],
    ["src/a**.ts", "** inside a segment"],
    ["", "empty"]
  ])("rejects %s", (glob, reason) => {
    expect(globSyntaxError(glob)).toContain(reason)
  })
})

describe("globsMayOverlap", () => {
  it.each([
    ["src/a.ts", "src/a.ts"],
    ["src/**", "src/sync/types.ts"],
    ["**", "anything/at/all"],
    ["src/*/x.ts", "src/a/x.ts"],
    ["src/*.ts", "src/*.md"],
    ["src/sync", "src/sync/**"],
    ["src/A.ts", "src/a.ts"],
    ["src/caf\u00e9.ts", "src/cafe\u0301.ts"],
    ["src/\u0391\u03a3", "src/\u03b1\u03c3"]
  ])("treats %s and %s as possibly overlapping", (a, b) => {
    expect(globsMayOverlap(a, b)).toBe(true)
    expect(globsMayOverlap(b, a)).toBe(true)
  })

  it.each([
    ["src/a.ts", "src/b.ts"],
    ["src/sync/**", "src/ui/**"],
    ["src/sync", "src/sync/types.ts"],
    ["src/*/x.ts", "src/a/b/x.ts"]
  ])("proves %s and %s disjoint", (a, b) => {
    expect(globsMayOverlap(a, b)).toBe(false)
    expect(globsMayOverlap(b, a)).toBe(false)
  })

  it("never calls disjoint two globs that match one path", () => {
    const globs = ["src/**", "src/*", "src/a/*", "src/a/x.ts", "**/x.ts", "src/*/x.ts", "src/b/**", "lib/**", "src/a"]
    const paths = ["src/a/x.ts", "src/b/y.ts", "src/a", "lib/x.ts", "src/x.ts"]
    for (const a of globs) {
      for (const b of globs) {
        const shared = paths.some((path) => globMatches(a, path) && globMatches(b, path))
        if (shared) expect(globsMayOverlap(a, b), `${a} vs ${b}`).toBe(true)
      }
    }
  })
})

describe("globMatches", () => {
  it.each([
    ["src/**", "src/a/b/c.ts", true],
    ["src/**", "lib/a.ts", false],
    ["src/*.ts", "src/a.ts", true],
    ["src/*.ts", "src/a/b.ts", false],
    ["**/x.ts", "x.ts", true],
    ["**/x.ts", "a/b/x.ts", true],
    ["src/a.ts", "src/a.ts", true],
    ["src/sync", "src/sync/types.ts", false],
    ["src/a.b", "src/aXb", false]
  ])("%s against %s is %s", (glob, path, expected) => {
    expect(globMatches(glob, path)).toBe(expected)
  })

  it("stays fast with many ** segments", () => {
    const glob = [...Array.from({ length: 10 }, () => "**"), "z"].join("/")
    const path = Array.from({ length: 24 }, (_, index) => `s${index}`).join("/")
    const started = performance.now()
    expect(globMatches(glob, path)).toBe(false)
    expect(globMatches("a/**/b/**/c", "a/x/b/y/z/c")).toBe(true)
    expect(performance.now() - started).toBeLessThan(200)
  })
})
