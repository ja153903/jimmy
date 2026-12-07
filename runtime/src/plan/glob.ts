// The `writes` glob dialect from docs/plan.md: literal path segments plus `*`
// within a segment and `**` as a whole segment. Rule 4 and the merge gate
// share these functions so they can never disagree about what a glob covers.

const FORBIDDEN = /[?[\]{}()!+@\\]/

export const globSyntaxError = (glob: string): string | undefined => {
  if (glob.length === 0) return "is empty"
  if (glob.startsWith("/")) return "is absolute"
  if (glob.endsWith("/")) return "ends with /"
  if (FORBIDDEN.test(glob)) return "uses syntax outside the plan dialect (only * and ** are allowed)"
  const segments = glob.split("/")
  if (segments.some((segment) => segment === "")) return "contains an empty segment (//)"
  if (segments.some((segment) => segment === "." || segment === "..")) return "contains . or .. segments"
  if (segments.some((segment) => segment.includes("**") && segment !== "**")) return "uses ** inside a segment"
  return undefined
}

const isLiteral = (segment: string): boolean => !segment.includes("*")

// Case-insensitive, normalization-insensitive filesystems (macOS by default)
// treat src/A.ts and src/a.ts as one file, so literals compare folded. Lower
// then upper maps final sigma and sigma together; over-folding only reports
// more overlap.
const foldSegment = (segment: string): string => segment.normalize("NFC").toLowerCase().toUpperCase()

// Conservative: answers false only when no path can match both globs.
// Globs must already pass `globSyntaxError`.
export const globsMayOverlap = (a: string, b: string): boolean =>
  segmentsMayOverlap(a.split("/"), b.split("/"))

const segmentsMayOverlap = (a: ReadonlyArray<string>, b: ReadonlyArray<string>): boolean => {
  const [headA, ...restA] = a
  const [headB, ...restB] = b
  if (headA === undefined && headB === undefined) return true
  if (headA === "**" || headB === "**") return true
  if (headA === undefined || headB === undefined) return false
  if (isLiteral(headA) && isLiteral(headB) && foldSegment(headA) !== foldSegment(headB)) return false
  return segmentsMayOverlap(restA, restB)
}

const segmentPattern = (segment: string): RegExp =>
  new RegExp(`^${segment.split("*").map(escapeRegExp).join("[^/]*")}$`)

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

// Memoized on (glob position, path position), so repeated ** stays polynomial.
export const globMatches = (glob: string, path: string): boolean => {
  const globSegments = collapseDoubleStars(glob.split("/"))
  const pathSegments = path.split("/")
  const memo = new Map<string, boolean>()
  const matchFrom = (g: number, p: number): boolean => {
    const key = `${g}:${p}`
    const cached = memo.get(key)
    if (cached !== undefined) return cached
    const result = matchStep(g, p)
    memo.set(key, result)
    return result
  }
  const matchStep = (g: number, p: number): boolean => {
    const head = globSegments[g]
    if (head === undefined) return p === pathSegments.length
    if (head === "**") return matchFrom(g + 1, p) || (p < pathSegments.length && matchFrom(g, p + 1))
    const segment = pathSegments[p]
    return segment !== undefined && segmentPattern(head).test(segment) && matchFrom(g + 1, p + 1)
  }
  return matchFrom(0, 0)
}

const collapseDoubleStars = (segments: ReadonlyArray<string>): ReadonlyArray<string> =>
  segments.filter((segment, index) => !(segment === "**" && segments[index - 1] === "**"))
