import { describe, expect, it, vi } from "vitest"

import { ensureSellerMiddleware } from "./ensure-seller-middleware"

/**
 * The seat this middleware loads is what the permission resolver decides from:
 * `role_id` is the seat's role and `is_owner` is the bypass (an owner is never
 * role-restricted; see `modules/permissions/service.spec.ts`).
 *
 * So both have to be SELECTED. `query.graph` returns exactly what it is asked
 * for: with `is_owner` left out the bypass reads `undefined`, takes the
 * non-owner branch, and locks an owner invited under a narrow role out of
 * their own store. That is how the bypass once shipped broken, behind a mock
 * that handed the field back regardless.
 */
const invoke = async (sellerMember: { role_id: string | null; is_owner: boolean }) => {
  let requestedFields: string[] = []

  const req = {
    get: () => "sel_1",
    session: {},
    auth_context: { actor_id: "mem_1", app_metadata: {} },
    scope: {
      resolve: (key: string) => {
        if (key !== "query") throw new Error(`unexpected resolve(${key})`)
        return {
          graph: async (q: { fields: string[] }) => {
            requestedFields = q.fields
            // Only fields the caller actually selected come back.
            const full: Record<string, unknown> = {
              id: "selmem_1",
              seller_id: "sel_1",
              member_id: "mem_1",
              ...sellerMember,
              seller: { currency_code: "irr" },
            }
            const row: Record<string, unknown> = {}
            for (const f of q.fields) {
              const key = f.endsWith(".*") ? f.slice(0, -2) : f
              if (key in full) row[key] = full[key]
            }
            return { data: [row] }
          },
        }
      },
    },
  } as any

  const next = vi.fn()
  await ensureSellerMiddleware(req, {} as any, next)

  return {
    req,
    next,
    requestedFields,
    seat: req.seller_context?.seller_member,
    claims: req.auth_context.app_metadata,
  }
}

describe("ensureSellerMiddleware", () => {
  it("hands on the seat's role and ownership, as selected", async () => {
    const { next, requestedFields, seat } = await invoke({
      role_id: "role_seller_inventory_management",
      is_owner: true,
    })

    expect(next).toHaveBeenCalledWith()
    expect(requestedFields).toEqual(expect.arrayContaining(["role_id", "is_owner"]))
    expect(seat).toMatchObject({
      role_id: "role_seller_inventory_management",
      is_owner: true,
    })
  })

  it("leaves the token's claims alone", async () => {
    // The role used to be written into `app_metadata.roles` for Medusa's RBAC
    // to read. Nothing reads it there any more.
    const { next, claims } = await invoke({
      role_id: "role_seller_support",
      is_owner: false,
    })

    expect(next).toHaveBeenCalledWith()
    expect(claims).toEqual({})
  })

  it("refuses a member who does not belong to the seller", async () => {
    const req = {
      get: () => "sel_1",
      session: {},
      auth_context: { actor_id: "mem_other", app_metadata: {} },
      scope: { resolve: () => ({ graph: async () => ({ data: [] }) }) },
    }
    const next = vi.fn()
    await ensureSellerMiddleware(req as any, {} as any, next)

    expect(next.mock.calls[0][0]).toBeInstanceOf(Error)
  })
})
