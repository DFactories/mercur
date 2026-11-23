import { readdirSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

const dir = fileURLToPath(new URL("../translations/", import.meta.url))

// JSON.parse keeps the last of two equal keys without a word, so the text is
// scanned: a string followed by ":" is a key of the innermost object.
const duplicateKeys = (text: string): string[] => {
  const duplicates: string[] = []
  const scopes: Set<string>[] = []
  let last = ""
  for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\]:]/g)) {
    if (token === "{" || token === "[") {
      scopes.push(new Set())
    } else if (token === "}" || token === "]") {
      scopes.pop()
    } else if (token === ":") {
      const scope = scopes[scopes.length - 1]
      if (scope.has(last)) {
        duplicates.push(JSON.parse(last))
      }
      scope.add(last)
    }
    last = token
  }
  return duplicates
}

/**
 * 27 locale files carried a second `commissions`, `views` and
 * `store.scheduledClosure` block; the first was dropped at load (its
 * translations lost) and every build warned 79 times.
 */
describe("admin translation files", () => {
  it.each(
    readdirSync(dir).filter((file) => file.endsWith(".json") && !file.startsWith("$"))
  )("%s names every key once", (file) => {
    expect(duplicateKeys(readFileSync(dir + file, "utf-8"))).toEqual([])
  })
})
