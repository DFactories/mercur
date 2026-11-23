import { createRequire } from "node:module"
import { describe, expect, it } from "vitest"

// Medusa's telemetry, not Mercur's (config.ts): what every Vitest worker gets
// (vitest.config.mts). Jest's twin is __tests__/medusa-telemetry.unit.spec.ts.
describe("Medusa's telemetry under Vitest", () => {
  it("is the stand-in", () => {
    expect(createRequire(import.meta.url).resolve("@medusajs/telemetry")).toMatch(
      /[\\/]integration-tests[\\/]no-telemetry\.js$/
    )
  })
})
