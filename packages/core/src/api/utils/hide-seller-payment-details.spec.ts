import type {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaResponse,
} from "@medusajs/framework/http"
import { describe, expect, it, vi } from "vitest"

import {
  dropPaymentDetails,
  hideSellerPaymentDetails,
} from "./hide-seller-payment-details"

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

/**
 * A seller role belongs to the store a request selected, so it can only
 * judge that store's own bank details. A path that reaches `payment_details`
 * any other way can end at another store: `member.sellers` is every store the
 * caller sits on, and a teammate's `member.sellers` is stores the caller holds
 * no seat on at all (R2-36).
 */
describe("hideSellerPaymentDetails", () => {
  it("leaves the selected store's own bank details to its role", async () => {
    const fields = await run(hideSellerPaymentDetails, ["id", ...OWN_STORE], {
      seller_id: "sel_1",
    })

    expect(fields).toEqual(["id", ...OWN_STORE])
  })

  it("drops every other path to bank details on a store's request", async () => {
    const fields = await run(
      hideSellerPaymentDetails,
      ["id", ...OTHER_STORES, "member.sellers.name"],
      { seller_id: "sel_1" }
    )

    expect(fields).toEqual(["id", "member.sellers.name"])
  })

  it("leaves an operator's request to the operator's role", async () => {
    const fields = await run(hideSellerPaymentDetails, ["id", ...OTHER_STORES])

    expect(fields).toEqual(["id", ...OTHER_STORES])
  })
})
