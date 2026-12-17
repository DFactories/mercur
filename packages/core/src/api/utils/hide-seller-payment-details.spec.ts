import type {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaResponse,
} from "@medusajs/framework/http"
import { buildOrder } from "@medusajs/framework/utils"
import { describe, expect, it, vi } from "vitest"

import {
  dropPaymentDetails,
  hideSellerPaymentDetails,
} from "./hide-seller-payment-details"
import { vendorMembersMiddlewares } from "../vendor/members/middlewares"
import { vendorSellersMiddlewares } from "../vendor/sellers/middlewares"

type Middleware = (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) => unknown

/** The caller's role may read bank details, so no role check drops anything. */
const run = async (
  middleware: Middleware,
  fields: string[],
  seller_context?: { seller_id: string }
) => {
  const req = {
    queryConfig: { fields: [...fields] },
    auth_context: { actor_id: "mem_1", app_metadata: {} },
    seller_context,
    permissions_enforced: true,
    permissions: { seller_payment_details: "view" },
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

/**
 * A sort reads a field as surely as selecting it. With their own store's IBAN
 * as the pivot, a member with no role on another store rebuilt that store's
 * IBAN from which row the store list put first, one guess per request
 * (R2-36, review r1). So a sort is judged by the same rule as the fields, and
 * a refused one is dropped whole: the list falls back to its default order.
 */
describe("a sort through bank details", () => {
  /** A list request as `validateAndTransformQuery` leaves it: one parsed sort under two parents. */
  const sortLeft = async (
    middleware: Middleware,
    order: string,
    {
      seller_context,
      mayRead = true,
      fields = ["id"],
    }: {
      seller_context?: { seller_id: string }
      /** Whether the caller's role may read bank details. */
      mayRead?: boolean
      fields?: string[]
    } = {}
  ) => {
    const parsed = buildOrder({
      [order.replace(/^-/, "")]: order.startsWith("-") ? "DESC" : "ASC",
    })
    const req = {
      queryConfig: { fields, pagination: { skip: 0, take: 50, order: parsed } },
      listConfig: { skip: 0, take: 50, order: parsed },
      auth_context: { actor_id: "mem_1", app_metadata: {} },
      seller_context,
      permissions_enforced: true,
      permissions: mayRead ? { seller_payment_details: "view" } : {},
    }

    await middleware(
      req as unknown as AuthenticatedMedusaRequest,
      {} as MedusaResponse,
      vi.fn() as unknown as MedusaNextFunction
    )

    const kept = req.queryConfig.pagination.order
    expect(req.listConfig.order).toBe(kept)
    return kept === undefined ? "dropped" : "kept"
  }

  const STORE = { seller_id: "sel_1" }

  it("drops every sort through bank details on the store list, the own store's included", async () => {
    const left: Record<string, string> = {}
    for (const order of [
      "seller.payment_details.iban",
      "-seller.payment_details.iban",
      "member.sellers.payment_details.iban",
      "seller.name",
      "seller.payment_details_note",
    ]) {
      left[order] = await sortLeft(dropPaymentDetails, order, { seller_context: STORE })
    }

    expect(left).toEqual({
      "seller.payment_details.iban": "dropped",
      "-seller.payment_details.iban": "dropped",
      "member.sellers.payment_details.iban": "dropped",
      "seller.name": "kept",
      "seller.payment_details_note": "kept",
    })
  })

  it("drops a sort through another store's bank details on a store's request", async () => {
    const left: Record<string, string> = {}
    for (const order of [
      "member.sellers.payment_details.iban",
      "-member.sellers.payment_details.iban",
      "seller.members.sellers.payment_details.iban",
      "products.sellers.payment_details.iban",
      "seller.payment_details.iban",
      "-created_at",
    ]) {
      left[order] = await sortLeft(hideSellerPaymentDetails, order, {
        seller_context: STORE,
      })
    }

    expect(left).toEqual({
      "member.sellers.payment_details.iban": "dropped",
      "-member.sellers.payment_details.iban": "dropped",
      "seller.members.sellers.payment_details.iban": "dropped",
      "products.sellers.payment_details.iban": "dropped",
      "seller.payment_details.iban": "kept",
      "-created_at": "kept",
    })
  })

  it("drops it even when the request selects no field", async () => {
    expect(
      await sortLeft(hideSellerPaymentDetails, "member.sellers.payment_details.iban", {
        seller_context: STORE,
        fields: [],
      })
    ).toBe("dropped")
  })

  it("drops a sort through the own store's bank details for a role that may not read them", async () => {
    expect(
      await sortLeft(hideSellerPaymentDetails, "seller.payment_details.iban", {
        seller_context: STORE,
        mayRead: false,
      })
    ).toBe("dropped")
    expect(
      await sortLeft(hideSellerPaymentDetails, "created_at", {
        seller_context: STORE,
        mayRead: false,
      })
    ).toBe("kept")
  })

  it("judges an operator's sort by the operator's role, as its fields", async () => {
    expect(await sortLeft(hideSellerPaymentDetails, "-payment_details.iban")).toBe("kept")
    expect(
      await sortLeft(hideSellerPaymentDetails, "-payment_details.iban", { mayRead: false })
    ).toBe("dropped")
  })
})

/**
 * `isOwnStorePaymentDetailField` goes by position: `payment_details` at the
 * root, or `seller.payment_details`. Those are the selected store's own only
 * on a route that answers from the selected store, one of its seats or one of
 * its invites. A route added to these lists must be one, or drop bank details
 * before the guard as the store list does (R2-36, review r1).
 */
describe("the vendor routes whose bank details the guard judges by position", () => {
  const ANSWERS_FROM_THE_SELECTED_STORE = [
    "DELETE /vendor/sellers/:id/professional-details",
    "GET /vendor/members/me",
    "GET /vendor/sellers/:id",
    "GET /vendor/sellers/:id/members",
    "GET /vendor/sellers/:id/members/invites",
    "GET /vendor/sellers/:id/members/me",
    "GET /vendor/sellers/me",
    "POST /vendor/members/me",
    "POST /vendor/sellers/:id",
    "POST /vendor/sellers/:id/address",
    "POST /vendor/sellers/:id/payment-details",
    "POST /vendor/sellers/:id/professional-details",
    "POST /vendor/sellers/me",
  ]

  it("answer from the selected store, or drop bank details before the guard", () => {
    const judgedByPosition = [...vendorSellersMiddlewares, ...vendorMembersMiddlewares]
      .filter(({ middlewares = [] }) => {
        const guard = middlewares.indexOf(hideSellerPaymentDetails)
        const drop = middlewares.indexOf(dropPaymentDetails)
        // `validateQuery` is what `validateAndTransformQuery` returns, and
        // `validateVendorQuery` what `validateAndTransformVendorQuery` does;
        // with no query config the guard has nothing to judge.
        const query = middlewares.findIndex(
          (mw) => mw.name === "validateQuery" || mw.name === "validateVendorQuery"
        )
        return guard >= 0 && query >= 0 && !(drop >= 0 && drop < guard)
      })
      .map(({ method, matcher }) => `${[method].flat().join(",")} ${matcher}`)
      .sort()

    expect(judgedByPosition).toEqual(ANSWERS_FROM_THE_SELECTED_STORE)
  })
})
