import fs from "fs"
import path from "path"
import { describe, expect, test } from "vitest"

import en from "../en.json"
import fa from "../fa.json"

/**
 * An operator and a producer who talk about one payout, one role or one
 * editor button should read the same Persian for it. Where both panels show
 * the same English under the same key, in the areas the 2.4 and 2.5 merges
 * brought to both, the Persian is the same too. The vendor panel's text is
 * the reference, as when the payout messages were first brought in line.
 */
const SHARED_AREAS = ["payouts", "permissions", "richTextEditor"]

const adminDir = path.join(__dirname, "../../../../../admin/src/i18n/translations")
const adminOf = (file: string) =>
  JSON.parse(fs.readFileSync(path.join(adminDir, file), "utf8")) as Record<string, unknown>

const strings = (value: unknown, prefix = ""): [string, string][] =>
  typeof value === "string"
    ? [[prefix, value]]
    : value && typeof value === "object"
      ? Object.entries(value).flatMap(([key, child]) =>
          strings(child, prefix ? `${prefix}.${key}` : key)
        )
      : []

describe("the two panels read the same Persian for the same English", () => {
  test.each(SHARED_AREAS)("%s", (area) => {
    const adminEn = new Map(strings(adminOf("en.json")[area], area))
    const adminFa = new Map(strings(adminOf("fa.json")[area], area))
    const vendorFa = new Map(strings((fa as Record<string, unknown>)[area], area))

    const shared = strings((en as Record<string, unknown>)[area], area).filter(
      ([key, text]) => adminEn.get(key) === text && adminFa.has(key) && vendorFa.has(key)
    )
    expect(shared.length).toBeGreaterThan(0)

    expect(
      shared
        .filter(([key]) => adminFa.get(key) !== vendorFa.get(key))
        .map(([key]) => `${key}: admin «${adminFa.get(key)}», vendor «${vendorFa.get(key)}»`)
    ).toEqual([])
  })
})
