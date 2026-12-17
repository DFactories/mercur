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
<<<<<<< HEAD
const invoke = async (sellerMember: { role_id: string | null; is_owner: boolean }) => {
=======

const stubRbac = () => ({
  listRbacRoles: vi.fn(async () => []),
  createRbacRoles: vi.fn(async (r: unknown[]) => r),
  listRbacPolicies: vi.fn(async () => []),
  listRbacRolePolicies: vi.fn(async () => []),
  createRbacRolePolicies: vi.fn(async () => []),
})

const invoke = async (
  sellerMember: {
    role_id: string | null
    is_owner: boolean
  },
  rbac: ReturnType<typeof stubRbac> = stubRbac(),
  auth_context: {
    actor_id: string
    app_metadata: Record<string, unknown>
  } = { actor_id: "mem_1", app_metadata: {} },
  session: Record<string, unknown> = {}
) => {
  // The selection the middleware asks for, captured so a test cannot pass by
  // asserting on a field the real query never requests. That is exactly how
  // the owner bypass shipped broken: the mock handed back `is_owner`, the real
  // `fields` list did not include it, and `query.graph` returns only what it
  // is asked for.
>>>>>>> origin/dfactories/2.3.1
  let requestedFields: string[] = []

  const req = {
    get: () => "sel_1",
<<<<<<< HEAD
    session: {},
    auth_context: { actor_id: "mem_1", app_metadata: {} },
=======
    session,
    auth_context,
>>>>>>> origin/dfactories/2.3.1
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
<<<<<<< HEAD
    expect(requestedFields).toEqual(expect.arrayContaining(["role_id", "is_owner"]))
    expect(seat).toMatchObject({
=======
    expect(roles).toEqual(["role_seller_administration"])
    // The field has to be SELECTED, not just present in a fixture.
    expect(requestedFields).toContain("is_owner")
  })

  it("gives an owner administration policies even with no role at all", async () => {
    // A seat with a null role gets an empty role list, which every route
    // policy refuses: Medusa 2.18's checkPermissions answers Forbidden before
    // hasPermission is asked. So an owner with no role would be locked out of
    // their own store, not let through.
    const { roles } = await invoke({ role_id: null, is_owner: true })

    expect(roles).toEqual(["role_seller_administration"])
  })

  it("writes [] for a non-owner seat with no role, whatever the request arrived with", async () => {
    // R2-36: on a panel session the request starts from the roles the
    // previous request left behind, so a role-less seat that wrote nothing
    // passed every policy with another store's role.
    const { roles } = await invoke(
      { role_id: null, is_owner: false },
      stubRbac(),
      {
        actor_id: "mem_1",
        app_metadata: { roles: ["role_seller_administration"] },
      }
    )

    expect(roles).toEqual([])
  })

  it("never writes the role onto the session's own auth context", async () => {
    // On a cookie session `authenticate` hands over `req.session.auth_context`
    // itself, and express-session saves whatever is written to it.
    const stored = {
      actor_id: "mem_1",
      app_metadata: {} as Record<string, unknown>,
    }
    const session = { auth_context: stored }

    const { req, roles } = await invoke(
      { role_id: "role_seller_inventory_management", is_owner: false },
      stubRbac(),
      stored,
      session
    )

    expect(roles).toEqual(["role_seller_inventory_management"])
    expect(stored.app_metadata.roles).toBeUndefined()
    expect(req.auth_context).not.toBe(stored)
    expect(req.auth_context.actor_id).toBe("mem_1")
  })

  it("leaves a non-owner on their own role", async () => {
    // The whole point of roles. Widening the owner bypass must not widen this.
    const { roles } = await invoke({
>>>>>>> origin/dfactories/2.3.1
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
