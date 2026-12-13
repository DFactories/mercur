import type {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaResponse,
} from "@medusajs/framework/http"
import { describe, expect, it, vi } from "vitest"

import { dropPaymentDetails } from "./hide-seller-payment-details"

type Middleware = (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) => unknown

/** RBAC is off in these requests, so no role check drops anything. */
const run = async (
  middleware: Middleware,
  fields: string[],
  seller_context?: { seller_id: string }
) => {
  const req = {
    queryConfig: { fields: [...fields] },
    auth_context: { actor_id: "mem_1", app_metadata: {} },
    seller_context,
    scope: { resolve: () => ({ isFeatureEnabled: () => false }) },
  }
  const next = vi.fn() as unknown as MedusaNextFunction

  await middleware(
    req as unknown as AuthenticatedMedusaRequest,
    {} as MedusaResponse,
    next
  )

  return req.queryConfig.fields
}

const OWN_STORE = [
  "*payment_details",
  "payment_details.iban",
  "seller.payment_details.*",
  "+seller.payment_details.iban",
]

const OTHER_STORES = [
  "member.sellers.payment_details.iban",
  "*member.sellers.payment_details",
  "members.sellers.payment_details.iban",
  "products.sellers.payment_details.iban",
  "seller.members.sellers.payment_details.*",
  "payment_details.seller.members.sellers.payment_details.iban",
]

/**
 * The store list spans every store the member sits on, and a seller role
 * belongs to one of them, so no role may judge its bank details (R2-36).
 */
describe("dropPaymentDetails", () => {
  it("drops all bank details, the caller's own store's included", async () => {
    const fields = await run(dropPaymentDetails, [
      "id",
      "seller.id",
      ...OWN_STORE,
      ...OTHER_STORES,
    ])

    expect(fields).toEqual(["id", "seller.id"])
  })
})
