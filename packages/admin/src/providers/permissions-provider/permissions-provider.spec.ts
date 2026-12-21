import type { PermissionMap } from "@mercurjs/dashboard-sdk"
import { PermissionsProvider, usePermissions } from "@mercurjs/dashboard-shared"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { isNavItemVisible, registerNavPermissions } from "../../lib/nav-permissions"

// Vite's virtual module, which dashboard-shared reads and only a panel build has.
vi.mock("virtual:mercur/config", () => ({ default: {} }))

/**
 * The sidebar filter, end to end.
 *
 * `nav-permissions.spec.ts` proves a path maps to a permission, and the server
 * specs prove the route refuses. Neither shows the two composed: that a given
 * operator, holding a given permission map, is shown a specific sidebar.
 *
 * The protected route hands the map `/admin/users/me` returns to
 * `PermissionsProvider`, and the main layout filters its routes with
 * `isNavItemVisible` and the provider's `hasPermission`. Both are the real
 * ones here: a copy of the provider's rule would stay green when the rule
 * changes.
 */
type NavItem = { to: string; items?: { to: string }[] }

const visible = (
  nav: NavItem[],
  permissions: PermissionMap | null,
  isLoading = false
) => {
  let shown: NavItem[] = []
  const Sidebar = () => {
    const { hasPermission } = usePermissions()
    shown = nav.filter((item) => isNavItemVisible(item, hasPermission))
    return null
  }

  renderToStaticMarkup(
    createElement(PermissionsProvider, { permissions, isLoading }, createElement(Sidebar))
  )

  return shown
}

/** A realistic slice of the sidebar: parents, children, and a settings page. */
const SIDEBAR = [
  { to: "/orders" },
  { to: "/products", items: [{ to: "/offers" }, { to: "/collections" }] },
  { to: "/customers", items: [{ to: "/customer-groups" }] },
  { to: "/payouts" },
  { to: "/settings/users" },
  { to: "/settings/profile" },
]

const render = (permissions: PermissionMap | null, isLoading = false) =>
  visible(SIDEBAR, permissions, isLoading).map((item) => item.to)

describe("what the sidebar actually shows", () => {
  it("shows a super admin everything", () => {
    const everything: PermissionMap = {
      orders: "manage",
      products: "manage",
      offers: "manage",
      product_collections: "manage",
      customers: "manage",
      customer_groups: "manage",
      payouts: "manage",
      users: "manage",
    }

    expect(render(everything)).toEqual(SIDEBAR.map((i) => i.to))
  })

  it("shows an onboarding operator almost nothing", () => {
    // Find or create a store, take a seat on it. None of the sidebar above is
    // its work, and its own account page is.
    expect(render({ sellers: "edit", notifications: "view" })).toEqual([
      "/settings/profile",
    ])
  })

  it("keeps a parent alive for the sake of one child", () => {
    // Granting collections alone must not hide Products and take Collections
    // with it.
    expect(render({ product_collections: "view" })).toEqual([
      "/products",
      "/settings/profile",
    ])
  })

  it("does not let /customers leak /customer-groups", () => {
    // Longest match: these are neighbouring prefixes, and reading customers
    // must not imply the group list.
    expect(render({ customers: "view" })).toEqual([
      "/customers",
      "/settings/profile",
    ])
  })

  it("never hides the operator's own account, even with no permissions at all", () => {
    expect(render({})).toEqual(["/settings/profile"])
  })

  it("shows everything while the permission map is still loading", () => {
    // No flash of an empty panel while a host loads the map on its own.
    expect(render(null, true)).toEqual(SIDEBAR.map((i) => i.to))
  })

  it("shows everything when the API returned no permission map", () => {
    // A missing map must cost a readable 403, not a panel that looks like the
    // operator was demoted. The routes still refuse them.
    expect(render(null)).toEqual(SIDEBAR.map((i) => i.to))
  })

  it("filters a marketplace's own screens once they are registered", () => {
    registerNavPermissions({ "/payout-requests": "payout_requests:view" })
    const nav = [{ to: "/payout-requests" }]

    expect(visible(nav, { orders: "view" })).toEqual([])
    expect(visible(nav, { payout_requests: "view" })).toEqual(nav)
  })
})
