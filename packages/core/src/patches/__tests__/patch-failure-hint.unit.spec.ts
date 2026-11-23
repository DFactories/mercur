// The copy this project resolves, outside every patch's range.
jest.mock("../resolve-package-dirs", () => ({
    resolvePackageCopies: () => [
        { dir: "/nowhere", version: "1.0.0", primary: true },
    ],
}))

import { applyMercurPatches } from "../index"

// Patches are applied when @mercurjs/core is imported, before any config is
// read, so a patch that fails there can only be skipped through the process
// environment. The error used to send the operator to
// projectConfig.mercur.disabledPatches, which the same failing import never
// reaches: the next boot failed with the same advice.
describe("a patch that cannot be applied", () => {
    it("names the variable that skips it", () => {
        expect(() =>
            applyMercurPatches({ logger: { warn: () => {}, debug: () => {} } })
        ).toThrow(
            /skip it with MERCUR_DISABLED_PATCHES="@medusajs\+core-flows@2\.18\.0\.patch"/
        )
    })
})
