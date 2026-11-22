import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  IPermissionResolver,
  PERMISSIONS_MODULE,
  PermissionMap,
} from "@mercurjs/types"

import {
  requirePermission,
  resolvePermissionsMiddleware,
} from "../permissions-middleware"

const makeReq = (resolver?: IPermissionResolver) =>
  ({
    auth_context: { actor_id: "mem_1", actor_type: "member" },
    seller_context: { seller_id: "sel_1", seller_member: { id: "selmem_1" } },
    scope: {
      resolve: (key: string) =>
        key === PERMISSIONS_MODULE
          ? resolver
          : { modules: resolver ? { [PERMISSIONS_MODULE]: {} } : {} },
    },
  }) as unknown as AuthenticatedMedusaRequest

const makeRes = () => {
  const res = { statusCode: 200, body: undefined as unknown }
  const api = {
    status(code: number) {
      res.statusCode = code
      return api
    },
    json(body: unknown) {
      res.body = body
      return api
    },
  }
  return { res, api: api as unknown as MedusaResponse }
}

const run = async (req: AuthenticatedMedusaRequest, key: string, right: "view" | "edit") => {
  const next = jest.fn()
  await resolvePermissionsMiddleware("vendor")(req, makeRes().api, next)
  const { res, api } = makeRes()
  const allowed = jest.fn()
  requirePermission(key, right)(req, api, allowed)
  return { res, allowed }
}

describe("permissions middleware", () => {
  // Upstream allows everything here. This fork ships a resolver, so its
  // absence refuses.
  it("refuses everything when the permissions module is not configured", async () => {
    const req = makeReq()
    const { allowed, res } = await run(req, "payouts", "edit")

    expect(allowed).not.toHaveBeenCalled()
    expect(res.statusCode).toBe(403)
    expect(req.permissions).toEqual({})
  })

  it("hands the resolver the seat's role and whether it owns the store", async () => {
    const resolvePermissions = jest.fn(async (): Promise<PermissionMap> => ({}))
    const req = makeReq({ resolvePermissions })
    req.seller_context!.seller_member = {
      id: "selmem_1",
      role_id: "role_seller_support",
      is_owner: true,
    } as never
    await run(req, "orders", "view")

    expect(resolvePermissions).toHaveBeenCalledWith(
      expect.objectContaining({ roles: ["role_seller_support"], is_owner: true }),
      expect.any(Array)
    )
  })

  it("passes the seller context to the resolver", async () => {
    const resolvePermissions = jest.fn(async (): Promise<PermissionMap> => ({}))
    await run(makeReq({ resolvePermissions }), "orders", "view")

    expect(resolvePermissions).toHaveBeenCalledWith(
      expect.objectContaining({
        actor_id: "mem_1",
        surface: "vendor",
        seller_id: "sel_1",
        seller_member_id: "selmem_1",
      }),
      expect.any(Array)
    )
  })

  it("enforces the resolved rights", async () => {
    const resolver = {
      resolvePermissions: async (): Promise<PermissionMap> => ({ orders: "edit" }),
    }

    expect((await run(makeReq(resolver), "orders", "view")).allowed).toHaveBeenCalled()

    const denied = await run(makeReq(resolver), "payouts", "view")
    expect(denied.allowed).not.toHaveBeenCalled()
    expect(denied.res.statusCode).toBe(403)
    expect(denied.res.body).toEqual(
      expect.objectContaining({
        code: "MISSING_PERMISSION",
        permission: "payouts",
        right: "view",
      })
    )
  })
})

describe("an admin's roles", () => {
  type Stored = { id: string; app_metadata: Record<string, unknown> | null }

  // The roles handed to the resolver for a token carrying `claim`, with
  // `stored` as the auth identity row the token names (none = no such row).
  const rolesFor = async (
    claim: Record<string, unknown> | undefined,
    stored?: Stored,
    authIdentityId = "authid_1"
  ) => {
    const resolvePermissions = jest.fn(async (): Promise<PermissionMap> => ({}))
    const graph = jest.fn(async () => ({ data: stored ? [stored] : [] }))
    const req = {
      auth_context: {
        actor_id: "user_1",
        actor_type: "user",
        auth_identity_id: authIdentityId,
        app_metadata: claim,
      },
      scope: {
        resolve: (key: string) =>
          key === PERMISSIONS_MODULE
            ? { resolvePermissions }
            : key === ContainerRegistrationKeys.QUERY
              ? { graph }
              : { modules: { [PERMISSIONS_MODULE]: {} } },
      },
    } as unknown as AuthenticatedMedusaRequest

    const next = jest.fn()
    await resolvePermissionsMiddleware("admin")(req, makeRes().api, next)
    expect(next).toHaveBeenCalledWith()

    return (resolvePermissions.mock.calls[0] as unknown[])[0] as {
      roles: string[]
    }
  }

  // Medusa's login copies the identity's app_metadata into the token, so the
  // claim is what was stored at login, not what is stored now.
  it("takes a role away at once, whatever the token still claims", async () => {
    const actor = await rolesFor(
      { user_id: "user_1", roles: ["role_super_admin"] },
      { id: "authid_1", app_metadata: { user_id: "user_1" } }
    )

    expect(actor.roles).toEqual([])
  })

  it("reads the stored roles when the token claims none", async () => {
    const actor = await rolesFor(
      { user_id: "user_1" },
      {
        id: "authid_1",
        app_metadata: { user_id: "user_1", roles: ["role_operator"] },
      }
    )

    expect(actor.roles).toEqual(["role_operator"])
  })

  it("prefers the stored roles over a different claim", async () => {
    const actor = await rolesFor(
      { roles: ["role_super_admin"] },
      {
        id: "authid_1",
        app_metadata: { user_id: "user_1", roles: ["role_operator"] },
      }
    )

    expect(actor.roles).toEqual(["role_operator"])
  })

  // Medusa keeps a removed user's identity when it carries anything besides
  // the user id, and clears `user_id` on it.
  it("gives nothing to a token whose identity is no longer that user's", async () => {
    const claim = { user_id: "user_1", roles: ["role_super_admin"] }

    for (const userId of [null, "user_2"]) {
      const actor = await rolesFor(claim, {
        id: "authid_1",
        app_metadata: { user_id: userId, roles: ["role_super_admin"] },
      })
      expect(actor.roles).toEqual([])
    }
  })

  // A removed admin's identity can be deleted outright; the token outlives it.
  it("gives nothing to a token that names no stored identity, whatever it claims", async () => {
    expect((await rolesFor({ roles: ["role_x"] })).roles).toEqual([])
    expect((await rolesFor({ roles: ["role_x"] }, undefined, "")).roles).toEqual([])
    expect((await rolesFor(undefined)).roles).toEqual([])
  })
})
