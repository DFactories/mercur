import { describe, expect, it } from "vitest"

import { OVERRIDES } from "../../utils/disable-medusa-middlewares"
import { matchCoreRoutePermission } from "./core-route-permissions"

// Disabling a Medusa admin middleware file drops whatever Medusa declared on
// that group, so every group in OVERRIDES must be one this package's own route
// map guards. Until 2.3.1-dfactories.34 those groups were open to any signed-in
// admin whatever their role.
const disabledAdminPrefixes = OVERRIDES.map((file) =>
  file.match(/^dist\/api\/admin\/([^/]+)\/middlewares\.js$/)
)
  .filter((match): match is RegExpMatchArray => !!match)
  .map((match) => `/admin/${match[1]}`)

describe("core admin prefixes", () => {
  it("finds the disabled admin groups (guards the test itself)", () => {
    expect(disabledAdminPrefixes.length).toBeGreaterThan(10)
  })

  it("maps every admin group whose Medusa middlewares are disabled to a permission", () => {
    expect(
      disabledAdminPrefixes.filter(
        (prefix) =>
          !matchCoreRoutePermission(prefix, "GET") ||
          !matchCoreRoutePermission(`${prefix}/sample_id`, "POST")
      )
    ).toEqual([])
  })
})
