import { PermissionRequirement } from "@mercurjs/types"
import { describe, expect, it } from "vitest"

import { getPermission } from "../../../permissions"
import { REQUIRED_PERMISSION } from "../../utils/permissions-middleware"
import { vendorSellersMiddlewares } from "./middlewares"

/**
 * Bank details must not share a permission with the store profile.
 *
 * `POST /vendor/sellers/:id/payment-details` asked for the same right as the
 * store's name, handle, description and postal code. Any role allowed to fill
 * in a profile was therefore also allowed to change where the money goes, and
 * no role could ever be granted one without the other.
 */
const requirementsOf = (method: string, matcher: string): PermissionRequirement[] => {
  const routes = vendorSellersMiddlewares.filter(
    (route) =>
      route.matcher === matcher && [route.method].flat().includes(method as never)
  )
  expect(routes, `no ${method} ${matcher} entry found`).not.toHaveLength(0)

  return routes
    .flatMap((route) => route.middlewares ?? [])
    .map(
      (middleware) =>
        (middleware as unknown as Record<symbol, PermissionRequirement | undefined>)[
          REQUIRED_PERMISSION
        ]
    )
    .filter((requirement): requirement is PermissionRequirement => !!requirement)
}

describe("vendor seller payout routes", () => {
  it("guards payment-details with its own key", () => {
    const required = requirementsOf("POST", "/vendor/sellers/:id/payment-details")

    expect(required).toEqual([{ key: "seller_payment_details", right: "edit" }])
    // The regression: falling back to the profile's permission.
    expect(required.map((r) => r.key)).not.toContain("store")
  })

  it("still guards the profile itself with the store's edit right", () => {
    // The split must not have moved the profile onto the payout key, which
    // would invert the bug rather than fix it.
    const required = requirementsOf("POST", "/vendor/sellers/:id")

    expect(required).toContainEqual({ key: "store", right: "edit" })
    expect(required.map((r) => r.key)).not.toContain("seller_payment_details")
  })

  it("declares the key so the requirement actually binds", () => {
    // A key nobody defined resolves to no right for any role, and the panel
    // could not offer it in a role.
    const definition = getPermission("seller_payment_details")

    expect(definition?.surface).toContain("vendor")
    expect(definition?.rights).toContain("edit")
  })
})
