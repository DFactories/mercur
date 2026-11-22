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

  // The index engine and the caching module are upstream's defaults. A project
  // that wants exact, uncached reads says so with the two flags, and then
  // neither module is registered: the list helpers fall back to query.graph
  // and every `cache` option is a no-op.
  it("lets a project turn the index engine and caching off", () => {
    const resolves = (config: ReturnType<typeof withMercur>) =>
      Object.values(config.modules ?? {})
        .filter((m) => typeof m === "object" && !("disable" in m && m.disable))
        .map((m) => (m as { resolve?: unknown }).resolve)

    const byDefault = withMercur()
    expect(byDefault.featureFlags?.index_engine).toBe(true)
    expect(byDefault.featureFlags?.caching).toBe(true)
    expect(resolves(byDefault)).toEqual(
      expect.arrayContaining(["@medusajs/medusa/index-module", "@medusajs/medusa/caching"])
    )

    const off = withMercur({
      featureFlags: { index_engine: false, caching: false },
    })
    expect(off.featureFlags?.index_engine).toBe(false)
    expect(off.featureFlags?.caching).toBe(false)
    expect(resolves(off)).not.toContain("@medusajs/medusa/index-module")
    expect(resolves(off)).not.toContain("@medusajs/medusa/caching")
  })
})
