import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  ensureSellerMiddleware,
  resetSellerDefaultRolesMemo,
} from "./ensure-seller-middleware"

/**
 * An owner is never role-restricted.
 *
 * Ownership and role are assigned independently: both invite-acceptance paths
 * write `is_owner: owners.length === 0` alongside `role_id: invite.role_id`.
 * So the first person invited to a store with no owner yet becomes the owner
 * carrying whatever role the invite happened to name — and a store created by
 * an operator and handed over later is exactly that shape.
 *
 * Every other part of the codebase treats the owner as a bypass:
 * `validate-not-owner` refuses to change their role, `validate-remove-seller-
 * member` refuses to remove their seat, `memberCanPerform` opens with
 * `if (member.is_owner) return true`. Only the RBAC role list disagreed, which
 * meant an owner invited as anything but Seller Administration owned a store
 * whose policy-guarded settings they could not open — and could not fix,
 * because their role cannot be changed.
 *
 * It stayed survivable only because `POST /vendor/sellers/me` declared no
 * policy and the panel calls `/me`. Guarding that route without this would
 * have turned the inconsistency into a lockout.
 */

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
  let requestedFields: string[] = []

  const req = {
    get: () => "sel_1",
    session,
    auth_context,
    scope: {
      resolve: (key: string) => {
        if (key === "query") {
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
        }
        if (key === "rbac") {
          return rbac
        }
        throw new Error(`unexpected resolve(${key})`)
      },
    },
  }

  const next = vi.fn()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await ensureSellerMiddleware(req as any, {} as any, next)

  return {
    req,
    next,
    roles: req.auth_context.app_metadata.roles as string[] | undefined,
    requestedFields,
  }
}

describe("ensureSellerMiddleware", () => {
  beforeEach(() => {
    resetSellerDefaultRolesMemo()
  })

  it("reconciles the default roles once per process, not on every request", async () => {
    const rbac = stubRbac()
    const member = { role_id: "role_seller_inventory_management", is_owner: false }

    await invoke(member, rbac)
    await invoke(member, rbac)
    await invoke(member, rbac)

    expect(rbac.listRbacRoles).toHaveBeenCalledTimes(1)
    expect(rbac.listRbacPolicies).toHaveBeenCalledTimes(1)
    expect(rbac.listRbacRolePolicies).toHaveBeenCalledTimes(1)
  })

  it("retries the reconcile on the next request after a failure", async () => {
    const rbac = stubRbac()
    rbac.listRbacRoles.mockRejectedValueOnce(new Error("db down"))
    const member = { role_id: "role_seller_inventory_management", is_owner: false }

    await expect(invoke(member, rbac)).rejects.toThrow("db down")

    const { next, roles } = await invoke(member, rbac)

    expect(rbac.listRbacRoles).toHaveBeenCalledTimes(2)
    expect(next).toHaveBeenCalledWith()
    expect(roles).toEqual(["role_seller_inventory_management"])
  })

  it("gives an owner administration policies whatever their role says", async () => {
    // The regression: an owner invited as Inventory Management. Before the fix
    // this produced ["role_seller_inventory_management"], which is bound to no
    // policies at all — so every policy-guarded route refused the owner of the
    // store.
    const { next, roles, requestedFields } = await invoke({
      role_id: "role_seller_inventory_management",
      is_owner: true,
    })

    expect(next).toHaveBeenCalledWith()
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
      role_id: "role_seller_inventory_management",
      is_owner: false,
    })

    expect(roles).toEqual(["role_seller_inventory_management"])
  })

  it("refuses a member who does not belong to the seller", async () => {
    const req = {
      get: () => "sel_1",
      session: {},
      auth_context: { actor_id: "mem_other", app_metadata: {} },
      scope: {
        resolve: (key: string) =>
          key === "query"
            ? { graph: async () => ({ data: [] }) }
            : (() => {
                throw new Error(`unexpected resolve(${key})`)
              })(),
      },
    }
    const next = vi.fn()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await ensureSellerMiddleware(req as any, {} as any, next)

    expect(next.mock.calls[0][0]).toBeInstanceOf(Error)
  })
})
