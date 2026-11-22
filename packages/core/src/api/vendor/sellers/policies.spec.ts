import { describe, expect, it } from "vitest"

import { PermissionRequirement } from "@mercurjs/types"

import { getPermission } from "../../../permissions"
import { REQUIRED_PERMISSION } from "../../utils/permissions-middleware"
import { vendorSellersMiddlewares } from "./middlewares"

/**
 * Every write to a seller account must declare a permission.
 *
 * A route is guarded by a `requirePermission` middleware on its entry. The
 * weakness of a declarative guard is that omitting it fails OPEN and looks
 * like nothing. That is exactly what happened once: `POST /vendor/sellers/:id`
 * was guarded and `POST /vendor/sellers/me` declared nothing, while both take
 * `VendorUpdateSeller` and both run `updateSellersWorkflow` against the
 * caller's own store. Any member of any role could make the identical change
 * by choosing the other URL — including editing `closed_from` / `closed_to`,
 * which hides the whole catalogue from the storefront.
 *
 * So this asserts the class, not the instance: a new write route under
 * `/vendor/sellers` that forgets its permission fails here rather than in
 * production. (`api/__tests__/route-permissions.unit.spec.ts` asserts the same
 * across the whole vendor API, from the route files.)
 */

/**
 * Routes that create the seller context rather than act inside one.
 *
 * `POST /vendor/sellers` is registration — there is no seller to hold a role
 * in yet — and `/vendor/sellers/select` only chooses which existing membership
 * the session points at, which `ensureSellerMiddleware` already verifies.
 * Both sit above the `/vendor/*` chain in `api/vendor/middlewares.ts` for the
 * same reason.
 */
const BOOTSTRAP_MATCHERS = ["/vendor/sellers", "/vendor/sellers/select"]

const requirementsOf = (route: (typeof vendorSellersMiddlewares)[number]) =>
  (route.middlewares ?? [])
    .map(
      (middleware) =>
        (middleware as unknown as Record<symbol, PermissionRequirement | undefined>)[
          REQUIRED_PERMISSION
        ]
    )
    .filter((requirement): requirement is PermissionRequirement => !!requirement)
    .map(({ key, right }) => `${key}:${right}`)

const writeRoutes = vendorSellersMiddlewares.filter((route) => {
  const methods = (route.method ?? []) as string[]
  const mutates = methods.some((m) => m !== "GET")
  return mutates && !BOOTSTRAP_MATCHERS.includes(route.matcher as string)
})

const permissionsFor = (matcher: string) =>
  writeRoutes
    .filter(
      (r) => r.matcher === matcher && ((r.method ?? []) as string[]).includes("POST")
    )
    .flatMap(requirementsOf)
    .sort()

describe("vendor seller write routes", () => {
  it("has write routes to check", () => {
    // An empty filter would make every assertion below vacuous — the failure
    // mode where a suite stays green while covering nothing.
    expect(writeRoutes.length).toBeGreaterThan(5)
  })

  it.each(
    writeRoutes.map((route) => ({
      name: `${(route.method as string[]).join("/")} ${route.matcher}`,
      route,
    }))
  )("$name declares a permission", ({ route }) => {
    expect(requirementsOf(route)).not.toHaveLength(0)
  })

  it("guards /vendor/sellers/me exactly like its /vendor/sellers/:id twin", () => {
    // The regression itself: same body, same workflow, same seller — so the
    // same permission, or the guarded one is merely the route nobody calls.
    const byId = permissionsFor("/vendor/sellers/:id")

    expect(byId).toEqual(["store:edit"])
    expect(permissionsFor("/vendor/sellers/me")).toEqual(byId)
  })

  it("guards the bank details with their own permission, not the profile's", () => {
    // Sharing `store:edit` made "can type a postal code" and "can change where
    // the money goes" the same grant, so no role could hold one without the
    // other. That is what kept the assisted-onboarding operator from existing.
    expect(permissionsFor("/vendor/sellers/:id/payment-details")).toEqual([
      "seller_payment_details:edit",
    ])
  })

  it("defines that permission, on both surfaces", () => {
    // A requirement on a key nobody defined is refused for every role, the
    // owner included: the resolver only grants what the catalog holds.
    const definition = getPermission("seller_payment_details")

    expect(definition?.surface).toEqual(["admin", "vendor"])
    expect(definition?.rights).toEqual(["view", "edit"])
  })
})
