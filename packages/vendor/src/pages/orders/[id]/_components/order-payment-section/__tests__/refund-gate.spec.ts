import { readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

/**
 * A store checkout's payment is the cart's, so canceling one of its orders
 * refunds nothing: the buyer's money comes back only through a refund made
 * after the cancel. The refund action was locked on every order that is not
 * "actionable", canceled ones included, so a producer had no way to make it.
 * Only an order awaiting action stays locked.
 */
const section = readFileSync(
  join(__dirname, "..", "order-payment-section.tsx"),
  "utf8"
)

describe("the refund action on a canceled order", () => {
  it("is locked only while the order awaits action", () => {
    expect(section).toMatch(
      /const canRefund =\s*!isOrderAwaitingAction\(order\) &&/
    )
    expect(section).not.toContain("isOrderActionable(order)")
  })
})
