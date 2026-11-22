jest.mock("../patches", () => ({
  assertPatchesDisabled: jest.fn(),
  disabledPatchesFromEnv: jest.fn(() => []),
  ensureMercurPatches: jest.fn(),
}))
jest.mock("../utils/disable-medusa-middlewares", () => ({
  disableMedusaMiddlewares: jest.fn(),
}))

import fs from "fs"
import path from "path"

import { withMercur } from "../with-mercur"

const rbacModules = (config: ReturnType<typeof withMercur>) =>
  Object.values(config.modules ?? {}).filter(
    (m) =>
      typeof m === "object" &&
      m?.resolve === "@medusajs/medusa/rbac" &&
      !("disable" in m && m.disable)
  )

describe("withMercur", () => {
  it("never enables Medusa's rbac flag or module", () => {
    const config = withMercur()

    expect(config.featureFlags?.rbac).toBeFalsy()
    expect(rbacModules(config)).toHaveLength(0)
  })

  // What replaced "rbac on by default": the resolver is a module of the plugin
  // withMercur always registers, so a project that configures nothing still
  // runs with every guard closed.
  it("always registers the plugin that carries the permission resolver", () => {
    const config = withMercur()

    expect(
      (config.plugins ?? []).some(
        (plugin) =>
          (typeof plugin === "string" ? plugin : plugin.resolve) ===
          "@mercurjs/core"
      )
    ).toBe(true)
    expect(
      fs.existsSync(path.join(__dirname, "../modules/permissions/index.ts"))
    ).toBe(true)
  })
})
