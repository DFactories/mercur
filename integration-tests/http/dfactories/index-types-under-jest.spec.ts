import { mkdtempSync, readFileSync, rmSync } from "fs"
import { tmpdir } from "os"
import { join } from "path"

import {
  gqlSchemaToTypes,
  makeExecutableSchema,
} from "@medusajs/framework/utils"

/**
 * The index engine writes its entry-point types with this at every boot. Under
 * this repo's Jest it threw "(0 , auto_bind_1.default) is not a function": the
 * ESM-only auto-bind require()d by @graphql-codegen's CJS build, which Jest 30.4
 * hands the bare module namespace (see esm-interop-transformer.js).
 */
describe("index engine types under Jest", () => {
  it("are generated from a schema", async () => {
    const outputDir = mkdtempSync(join(tmpdir(), "index-types-"))
    try {
      await gqlSchemaToTypes({
        schema: makeExecutableSchema({
          typeDefs: "type Product { id: ID! }\ntype Query { product: Product }",
        }),
        outputDir,
        filename: "entry-points",
        interfaceName: "EntryPoints",
        joinerConfigs: [],
      })

      expect(
        readFileSync(join(outputDir, "entry-points.d.ts"), "utf8")
      ).toContain("export type Product = {")
    } finally {
      rmSync(outputDir, { recursive: true, force: true })
    }
  })
})
