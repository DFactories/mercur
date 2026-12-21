import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { PERMISSIONS_MODULE, PermissionMap, SellerRole } from "@mercurjs/types"
import { describe, expect, it, vi } from "vitest"

import { DEFAULT_SELLER_ROLES } from "../../modules/permissions/seller-roles"
import PermissionsModuleService from "../../modules/permissions/service"
import { getPermissionCatalog } from "../../permissions"
import { ensureSellerMiddleware } from "./ensure-seller-middleware"
import { resolvePermissionsMiddleware } from "./permissions-middleware"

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

/**
 * A seat row, through the two middlewares `/vendor/*` mounts one after the
 * other and the resolver the fork registers, to the rights a route guard
 * reads. Nothing between the query and the map is mocked: each half has its
 * own spec, and a field one half stops handing on fails neither of them.
 */
type Seat = { role_id: string | null; is_owner: boolean }
type AuthContext = {
  actor_id: string
  actor_type: string
  app_metadata: Record<string, unknown>
}

const member = (app_metadata: Record<string, unknown> = {}): AuthContext => ({
  actor_id: "mem_1",
  actor_type: "member",
  app_metadata,
})

const rightsOf = async (
  seat: Seat,
  authContext: AuthContext = member(),
  session: Record<string, unknown> = {}
) => {
  const req = {
    get: () => "sel_1",
    session,
    auth_context: authContext,
    scope: {
      resolve: (key: string) => {
        if (key === ContainerRegistrationKeys.QUERY) {
          return {
            graph: async (q: { fields: string[] }) => {
              const full: Record<string, unknown> = {
                id: "selmem_1",
                seller_id: "sel_1",
                member_id: "mem_1",
                ...seat,
                seller: { currency_code: "irr" },
              }
              const row: Record<string, unknown> = {}
              for (const f of q.fields) {
                const field = f.endsWith(".*") ? f.slice(0, -2) : f
                if (field in full) row[field] = full[field]
              }
              return { data: [row] }
            },
          }
        }
        if (key === ContainerRegistrationKeys.CONFIG_MODULE) {
          return { modules: { [PERMISSIONS_MODULE]: {} } }
        }
        if (key === PERMISSIONS_MODULE) {
          return new PermissionsModuleService({})
        }
        throw new Error(`unexpected resolve(${key})`)
      },
    },
  } as unknown as AuthenticatedMedusaRequest
  const res = {} as unknown as MedusaResponse

  const next = vi.fn()
  await ensureSellerMiddleware(req, res, next)
  await resolvePermissionsMiddleware("vendor")(req, res, next)
  expect(next.mock.calls).toEqual([[], []])

  return req.permissions as PermissionMap
}

const everyVendorRight = getPermissionCatalog()
  .filter((definition) => definition.surface.includes("vendor"))
  .map((definition) => definition.key)
  .sort()

describe("a seat's rights, from the request to the route guard", () => {
  it("gives an owner every right, whatever role the seat carries", async () => {
    // An owner invited as Inventory Management: that role holds no bank
    // details, and the owner of the store has to.
    const rights = await rightsOf({
      role_id: SellerRole.INVENTORY_MANAGEMENT,
      is_owner: true,
    })

    expect(Object.keys(rights).sort()).toEqual(everyVendorRight)
    expect(rights.seller_payment_details).toBe("edit")
  })

  it("gives an owner every right with no role at all", async () => {
    const rights = await rightsOf({ role_id: null, is_owner: true })

    expect(Object.keys(rights).sort()).toEqual(everyVendorRight)
  })

  it("gives a seat with no role nothing, whatever the request arrived with", async () => {
    // R2-36: a token or a session from before the permission layer can still
    // carry the role of the member's other store.
    const rights = await rightsOf(
      { role_id: null, is_owner: false },
      member({ roles: [SellerRole.SELLER_ADMINISTRATION] })
    )

    expect(rights).toEqual({})
  })

  it("holds a seat that is not the owner's to its own role", async () => {
    const rights = await rightsOf(
      { role_id: SellerRole.INVENTORY_MANAGEMENT, is_owner: false },
      member({ roles: [SellerRole.SELLER_ADMINISTRATION] })
    )

    expect(rights).toEqual(DEFAULT_SELLER_ROLES[SellerRole.INVENTORY_MANAGEMENT])
  })

  it("writes nothing onto the session's own auth context", async () => {
    // On a cookie session `authenticate` hands over `req.session.auth_context`
    // itself, and express-session saves whatever is written to it.
    const stored = member()
    const session = { auth_context: stored }

    const rights = await rightsOf(
      { role_id: SellerRole.SUPPORT, is_owner: false },
      stored,
      session
    )

    expect(rights).toEqual(DEFAULT_SELLER_ROLES[SellerRole.SUPPORT])
    expect(session).toEqual({ auth_context: member() })
  })
})
