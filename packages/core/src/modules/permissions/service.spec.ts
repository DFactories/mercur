import { describe, expect, it } from "vitest"

import { PermissionActor, SellerRole } from "@mercurjs/types"

import { getPermissionCatalog, satisfiesRight } from "../../permissions"
import { DEFAULT_SELLER_ROLES } from "./seller-roles"
import PermissionsModuleService from "./service"

/**
 * Who may do what, from the roles they hold.
 *
 * The rules this pins were spread over Medusa's RBAC before: an owner is never
 * role-restricted, a seat or an admin with no role holds nothing (refused, not
 * promoted), and bank details are held by Seller Administration and
 * Accounting alone.
 */
const catalog = getPermissionCatalog()

const resolve = (
  actor: Partial<PermissionActor>,
  options?: ConstructorParameters<typeof PermissionsModuleService>[1]
) =>
  new PermissionsModuleService({}, options).resolvePermissions(
    { actor_type: "member", actor_id: "actor_1", surface: "vendor", ...actor },
    catalog
  )

const vendorKeys = catalog
  .filter((definition) => definition.surface.includes("vendor"))
  .map((definition) => definition.key)

describe("vendor surface", () => {
  it("gives an owner everything, whatever their role says", async () => {
    // The regression this rule exists for: the first person invited to a store
    // with no owner becomes the owner under whatever role the invite named.
    for (const roles of [[SellerRole.SUPPORT], [], undefined]) {
      const map = await resolve({ is_owner: true, roles })

      expect(Object.keys(map).sort()).toEqual([...vendorKeys].sort())
      expect(map.seller_payment_details).toBe("edit")
      expect(map.products).toBe("manage")
    }
  })

  it("gives Seller Administration everything on the vendor surface", async () => {
    const map = await resolve({ roles: [SellerRole.SELLER_ADMINISTRATION] })

    expect(Object.keys(map).sort()).toEqual([...vendorKeys].sort())
    // Not the admin surface's keys.
    expect(map.sellers).toBeUndefined()
  })

  it.each(
    Object.entries(DEFAULT_SELLER_ROLES).filter(([, grant]) => grant !== "*")
  )("gives %s exactly its map", async (roleId, grant) => {
    expect(await resolve({ roles: [roleId] })).toEqual(grant)
  })

  it("names only permissions and rights the vendor surface has", () => {
    const rights = new Map(catalog.map((d) => [d.key, d]))
    for (const [roleId, grant] of Object.entries(DEFAULT_SELLER_ROLES)) {
      if (grant === "*") continue
      for (const [key, right] of Object.entries(grant)) {
        const definition = rights.get(key)
        expect(definition, `${roleId}: unknown key ${key}`).toBeDefined()
        expect(definition!.surface, `${roleId}: ${key}`).toContain("vendor")
        expect(definition!.rights, `${roleId}: ${key}:${right}`).toContain(right)
      }
    }
  })

  it("gives a seat with no role, or a role nobody defined, nothing", async () => {
    expect(await resolve({ roles: [] })).toEqual({})
    expect(await resolve({})).toEqual({})
    expect(await resolve({ roles: ["role_seller_made_up"] })).toEqual({})
  })

  it("keeps the bank details with Administration and Accounting", () => {
    const holders = Object.entries(DEFAULT_SELLER_ROLES)
      .filter(
        ([, grant]) => grant === "*" || "seller_payment_details" in grant
      )
      .map(([roleId]) => roleId)

    expect(holders.sort()).toEqual(
      [SellerRole.SELLER_ADMINISTRATION, SellerRole.ACCOUNTING].sort()
    )
  })

  // Cost price, realized profit and the sales partner's commission are read
  // behind `offers: edit`, the right that changes a price: the seats that price
  // goods see them, Orders, Support and Accounting do not.
  it("leaves offer pricing to the seats that change prices", async () => {
    const pricers: string[] = []
    for (const roleId of Object.keys(DEFAULT_SELLER_ROLES)) {
      const map = await resolve({ roles: [roleId] })
      if (satisfiesRight(map.offers, "edit")) pricers.push(roleId)
    }

    expect(pricers.sort()).toEqual(
      [
        SellerRole.SELLER_ADMINISTRATION,
        SellerRole.INVENTORY_MANAGEMENT,
        SellerRole.ASSISTED_OPERATOR,
      ].sort()
    )
    expect(
      satisfiesRight((await resolve({ is_owner: true, roles: [SellerRole.SUPPORT] })).offers, "edit")
    ).toBe(true)
  })

  it("lets the assisted operator fill the store in, and no more", () => {
    // Filling the profile in is the job; the bank details, the team and
    // publishing belong to the producer. `"*"` here would make the role
    // Administration under another name.
    const grant = DEFAULT_SELLER_ROLES[SellerRole.ASSISTED_OPERATOR]

    expect(grant).not.toBe("*")
    expect(grant).toMatchObject({ store: "edit", members: "view" })
    expect(grant).not.toHaveProperty("seller_payment_details")
    expect(grant).not.toHaveProperty("members.invites")
  })
})

describe("admin surface", () => {
  const admin = (roles?: string[], options?: Parameters<typeof resolve>[1]) =>
    resolve({ actor_type: "user", surface: "admin", roles }, options)

  it("gives an admin with no role nothing", async () => {
    // Refused, never promoted to super admin.
    expect(await admin([])).toEqual({})
    expect(await admin(undefined)).toEqual({})
    expect(await admin(["role_made_up"])).toEqual({})
  })

  it("gives the super admin everything on the admin surface", async () => {
    const map = await admin(["role_super_admin"])

    expect(Object.keys(map).sort()).toEqual(
      catalog
        .filter((definition) => definition.surface.includes("admin"))
        .map((definition) => definition.key)
        .sort()
    )
    expect(map.sellers).toBe("manage")
    expect(map.payout_accounts).toBeUndefined()
  })

  it("unions two roles to the higher right per permission", async () => {
    const map = await admin(["role_reader", "role_catalogue"], {
      admin_roles: {
        role_reader: { products: "view", orders: "view" },
        role_catalogue: { products: "manage" },
      },
    })

    expect(map).toEqual({ products: "manage", orders: "view" })
  })

  it("caps a right at what the permission defines and skips unknown keys", async () => {
    const map = await admin(["role_odd"], {
      admin_roles: { role_odd: { order_groups: "manage", made_up: "view" } },
    })

    expect(map).toEqual({ order_groups: "view" })
  })

  it("is not owner-bypassed", async () => {
    expect(await resolve({ surface: "admin", is_owner: true })).toEqual({})
  })
})
