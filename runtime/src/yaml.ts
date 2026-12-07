import { Result } from "effect"
import { parseDocument } from "yaml"

// YAML text to plain data. YAML 1.2 core keeps an unquoted timestamp a string
// and rejects duplicate keys; every syntax error is collected. toJS throws on
// alias expansion beyond yaml's limit, which is malformed input, not a crash.
export const parseYamlData = (text: string): Result.Result<unknown, ReadonlyArray<string>> => {
  const document = parseDocument(text, { version: "1.2", schema: "core", uniqueKeys: true, prettyErrors: false })
  if (document.errors.length > 0) return Result.fail(document.errors.map((error) => error.message))
  try {
    return Result.succeed(document.toJS())
  } catch (error) {
    return Result.fail([error instanceof Error ? error.message : String(error)])
  }
}
