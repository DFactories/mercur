import { readdirSync } from "fs"
import { createRequire } from "module"
import { dirname, join } from "path"
import { describe, expect, it } from "vitest"

import { OVERRIDES } from "../../../utils/disable-medusa-middlewares"
import { matchCoreRoutePermission } from "../core-route-permissions"

// Disabling a Medusa admin middleware file drops whatever Medusa declared on
// that group, so every admin group in OVERRIDES must be guarded again by the
// core route map.
const disabledAdminPrefixes = OVERRIDES.map((file) =>
  file.match(/^dist\/api\/admin\/([^/]+)\/middlewares\.js$/)
)
  .filter((match): match is RegExpMatchArray => !!match)
  .map((match) => `/admin/${match[1]}`)

const medusaAdminGroups = (): string[] => {
  const root = join(
    dirname(createRequire(__filename).resolve("@medusajs/medusa/package.json")),
    "dist",
    "api",
    "admin"
  )
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .filter((entry) =>
      (readdirSync(join(root, entry.name), { recursive: true }) as string[]).some(
        (file) => /(^|[\\/])route\.js$/.test(file)
      )
    )
    .map((entry) => `/admin/${entry.name}`)
}

describe("core admin prefixes", () => {
  it("finds the disabled admin groups (guards the test itself)", () => {
    expect(disabledAdminPrefixes.length).toBeGreaterThan(10)
  })

  it("guards every admin group whose Medusa middlewares are disabled", () => {
    expect(
      disabledAdminPrefixes.filter(
        (prefix) =>
          !matchCoreRoutePermission(prefix, "GET") ||
          !matchCoreRoutePermission(`${prefix}/sample_id`, "POST") ||
          !matchCoreRoutePermission(`${prefix}/sample_id`, "DELETE")
      )
    ).toEqual([])
  })

  it("leaves no Medusa admin group to Medusa's own policies", () => {
    // Medusa's route policies only bind under its RBAC, which this fork keeps
    // off, so a group the map does not know would be guarded by nothing but
    // "holds any permission at all".
    const groups = medusaAdminGroups()

    expect(groups.length).toBeGreaterThan(disabledAdminPrefixes.length)
    expect(
      groups.filter(
        (prefix) => matchCoreRoutePermission(prefix, "POST") === undefined
      )
    ).toEqual([])
  })
})
