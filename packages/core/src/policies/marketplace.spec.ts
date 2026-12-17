import { describe, expect, it } from "vitest"

import { getPermission } from "../permissions"
import { marketplacePermissions } from "../permissions/definitions/marketplace"
import { adminMembersMiddlewares } from "../api/admin/members/middlewares"
import { REQUIRED_PERMISSION } from "../api/utils/permissions-middleware"

/**
 * These keys exist so the fork's own routes have something real to require.
 *
 * A requirement naming a key nobody defined does not fail loudly: it resolves
 * to no right, so every role is REFUSED that route while the panel shows it as
 * configured. Asserting the registration here is what makes a
 * `requirePermission` in `api/**\/middlewares.ts` safe to write.
 */
describe("marketplace permissions", () => {
  it("registers every marketplace key with all of its rights", () => {
    const missing = marketplacePermissions.flatMap((definition) =>
      definition.rights
        .filter((right) => !getPermission(definition.key)?.rights.includes(right))
        .map((right) => `${definition.key}:${right}`)
    )

    expect(marketplacePermissions.length).toBeGreaterThan(0)
    expect(missing).toEqual([])
  })

  it("does not invent a `member` key for /admin/members", () => {
    // /admin/members lists the store team, which the catalog calls `members`.
    // A `member` key would bind to nothing: the failure this file prevents.
    const required = adminMembersMiddlewares
      .flatMap((route) => route.middlewares ?? [])
      .map(
        (middleware) =>
          (middleware as unknown as Record<symbol, { key: string } | undefined>)[
            REQUIRED_PERMISSION
          ]?.key
      )
      .filter((key): key is string => !!key)

    expect(getPermission("member")).toBeUndefined()
    expect(getPermission("members")).toBeDefined()
    expect(required.length).toBeGreaterThan(0)
    expect(new Set(required)).toEqual(new Set(["members"]))
  })

  it("does not redefine a key the core catalog already owns", () => {
    // `orders`, `products`, `product_collections` and friends are defined with
    // the routes they guard. Defining them again here would silently replace
    // them, last definition wins.
    const keys = marketplacePermissions.map((definition) => definition.key)
    for (const key of ["orders", "products", "product_collections", "customers"]) {
      expect(keys).not.toContain(key)
    }
  })
})
