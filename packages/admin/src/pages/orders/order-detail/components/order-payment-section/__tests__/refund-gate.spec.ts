import { readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

/**
 * A store checkout's payment is the cart's, so canceling one of its orders
 * refunds nothing: the buyer's money comes back only through a refund made
 * after the cancel. The refund action was locked on every order that is not
 * "actionable", canceled ones included, so the operator had no way to make it.
 * Only an order awaiting action stays locked; capture keeps its lock.
 */
const section = readFileSync(
  join(__dirname, "..", "order-payment-section.tsx"),
  "utf8"
)

describe("the refund action on a canceled order", () => {
  it("is locked only while the order awaits action", () => {
    const refundAction = section.slice(
      section.indexOf('t("orders.payment.createRefund")'),
      section.indexOf("totalRefunded >= payment.amount")
    )
    expect(refundAction).toMatch(/disabled:\s*isOrderAwaitingAction\(order\) \|\|/)
    expect(refundAction).not.toContain("isOrderActionable")
  })
})
