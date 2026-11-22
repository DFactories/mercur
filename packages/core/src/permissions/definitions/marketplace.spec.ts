import { describe, expect, it } from "vitest"

import { getPermission, validatePermissionCatalog } from ".."

// A requirement on a key nobody defined is refused for every role, so the
// fork's own keys have to be in the catalog the routes and role maps name.
describe("this fork's permissions", () => {
  it.each([
    ["offer_drafts", ["admin"]],
    ["shipping_templates", ["admin"]],
    ["notification_settings", ["admin"]],
    ["seller_payment_details", ["admin", "vendor"]],
    // Upstream's key, widened: a member reads the store's feed too.
    ["notifications", ["admin", "vendor"]],
  ])("defines %s for %j", (key, surface) => {
    expect(getPermission(key)?.surface).toEqual(surface)
  })

  it("leaves the catalog valid", () => {
    expect(() => validatePermissionCatalog()).not.toThrow()
  })
})
