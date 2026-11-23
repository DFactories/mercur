import { expect, test } from "vitest"

import en from "../en.json"
import fa from "../fa.json"

// An array counts as one key, as in validate-translations.spec.ts.
const keyPaths = (obj: object, prefix = ""): string[] =>
  Object.entries(obj).flatMap(([key, value]) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? keyPaths(value, `${prefix}${key}.`)
      : [`${prefix}${key}`]
  )

// Three upstream merges added 386 keys with no Persian while every spec stayed
// green; the Persian panel shows such a key in English.
test("every key of en.json is in fa.json", () => {
  const faKeys = new Set(keyPaths(fa))
  expect(keyPaths(en).filter((key) => !faKeys.has(key))).toEqual([])
})
