import { join } from "path"

// Medusa's telemetry, not Mercur's (../config.ts). Jest hands every spec
// integration-tests/no-telemetry.js in its place: the real module rewrites
// ~/.config/medusa from each spec file and can post queued events to Medusa.
describe("Medusa's telemetry under test", () => {
  it("is the stand-in", () => {
    expect(require.resolve("@medusajs/telemetry")).toBe(
      join(__dirname, "../../../../../../integration-tests/no-telemetry.js")
    )
  })
})
