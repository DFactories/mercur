import { readFileSync } from "fs"
import { join } from "path"
import { describe, expect, it } from "vitest"

import { firstReachablePath, routeAccess } from "./nav-permissions"

/**
 * A restricted operator never reaches a screen they may not open, and never
 * lands on one.
 *
 * The bug both halves close: the sidebar hid `/orders` from an onboarding
 * operator and sign-in redirected them straight to it anyway. The order list
 * throws on its 403, and React Router renders "An unexpected error occurred
 * while rendering this page" — so a correctly configured account looked broken
 * on its very first screen.
 */

/** What the shared provider's `hasPermission` answers for a grant list. */
const holds = (permissions: string[]) => {
  const granted = new Set(permissions)
  return (permission: string) => granted.has(permission)
}

const OPERATOR = ["sellers:view", "store:view"]

describe("opening a route", () => {
  const access = (
    pathname: string,
    permissions: string[],
    state?: { isLoading?: boolean }
  ) =>
    routeAccess({
      pathname,
      hasPermission: holds(permissions),
      isLoading: state?.isLoading ?? false,
    })

  it("refuses the screen the operator was being redirected onto", () => {
    expect(access("/orders", OPERATOR)).toBe("deny")
  })

  it("allows the screens the operator's role is for", () => {
    expect(access("/stores", OPERATOR)).toBe("allow")
    expect(access("/stores/sel_01ABC", OPERATOR)).toBe("allow")
  })

  it("never refuses a path with no mapped permission", () => {
    expect(access("/settings/profile", [])).toBe("allow")
    expect(access("/", [])).toBe("allow")
    expect(access("/some-screen-nobody-mapped", [])).toBe("allow")
  })

  it("waits rather than guessing while the permission list loads", () => {
    expect(access("/orders", [], { isLoading: true })).toBe("pending")
  })

  it("asks for every permission a path lists", () => {
    // An offer is always shown with its master product.
    expect(access("/offers", ["offers:view"])).toBe("deny")
    expect(access("/offers", ["offers:view", "products:view"])).toBe("allow")
  })

  it("admits a super admin everywhere", () => {
    const everything = ["orders:view", "sellers:view", "users:view"]
    expect(access("/orders", everything)).toBe("allow")
    expect(access("/settings/users", everything)).toBe("allow")
  })
})

describe("where an operator lands", () => {
  const SIDEBAR = [
    { to: "/orders" },
    { to: "/products", items: [{ to: "/offers" }, { to: "/collections" }] },
    { to: "/stores", items: [{ to: "/reviews" }] },
    { to: "/payouts" },
  ]

  it("sends the onboarding operator to Stores, not to Orders", () => {
    expect(firstReachablePath(SIDEBAR, holds(OPERATOR))).toBe("/stores")
  })

  it("sends a super admin to the first entry, as before", () => {
    expect(
      firstReachablePath(
        SIDEBAR,
        holds(["orders:view", "products:view", "sellers:view", "payouts:view"])
      )
    ).toBe("/orders")
  })

  it("falls through to a permitted CHILD when the parent is refused", () => {
    expect(
      firstReachablePath(SIDEBAR, holds(["product_collections:view"]))
    ).toBe("/collections")
  })

  it("answers null when nothing in the sidebar is reachable", () => {
    expect(firstReachablePath(SIDEBAR, holds([]))).toBeNull()
  })
})

describe("the redirects that used to point at /orders", () => {
  const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8")

  it("login sends an unauthenticated visitor to the home router", () => {
    const source = read("pages/login/login.tsx")
    expect(source).toContain('location.state?.from?.pathname || "/"')
    expect(source).not.toContain('|| "/orders"')
  })

  it("leaving settings goes to the landing route too", () => {
    const source = read("components/layout/settings-layout/settings-layout.tsx")
    expect(source).not.toContain('"/orders"')
  })

  it("home no longer hard-codes a destination", () => {
    const home = read("pages/home/home.tsx")
    expect(home).toContain("useLandingRoute")
    expect(home).not.toContain('navigate("/orders"')

    // The landing route is the first entry the operator can open, a permitted
    // child included.
    const sidebar = read("components/layout/main-layout/main-layout.tsx")
    expect(sidebar).toMatch(/useLandingRoute = [\s\S]*?firstReachablePath\(/)
  })

  it("both layouts wrap their children in the guard", () => {
    const source = readFileSync(join(__dirname, "../get-route-map.tsx"), "utf8")
    expect(source).toContain("RoutePermissionGuard")
    expect(source.match(/children: guarded\(mergeRoutes\(/g)).toHaveLength(2)
  })
})
