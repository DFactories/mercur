import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

const read = (path: string) =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf-8")

/**
 * Refunds are the operator's (owner's decision, 2026-11-23): a cancel or a
 * dispute decision corrects the store's settlement, and the operator refunds
 * after it from the admin. The store's refund route refuses every seat, so the
 * order page must not lead a producer to a refund form that can only fail.
 */
describe("a store's order page", () => {
  it("offers no refund", () => {
    expect(read("../../../get-route-map.tsx")).not.toMatch(
      /pages\/orders\/\[id\]\/refund/
    )
    for (const section of [
      "./_components/order-payment-section/order-payment-section.tsx",
      "./_components/order-summary-section/order-summary-section.tsx",
    ]) {
      expect(read(section)).not.toMatch(/\/refund\b/)
    }
  })
})
