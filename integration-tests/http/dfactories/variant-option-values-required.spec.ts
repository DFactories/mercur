import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"

import { adminHeaders, createAdminUser } from "../../helpers/create-admin-user"
import { createSellerUser } from "../../helpers/create-seller-user"
import { createVendorProduct } from "../../helpers/create-product"

/**
 * REGRESSION — a variant added with no option value (supply store, 2026-12-21).
 *
 * Medusa checks a new variant's option values only when some are sent. A
 * store's "add variant" on a product with no variant axis sent none, so the
 * variant was made with no option at all; the next axis added to that product
 * gave it the same value as its sibling and every attribute save failed with
 * «Variant "undefined" has same combination of option values». The admin
 * variant create had the same hole.
 */

jest.setTimeout(120000)

type Headers = { headers: Record<string, string> }
type VariantRow = { id: string; title: string; options: { value: string }[] | null }

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("A new variant carries a value for every option of its product", () => {
      let container: MedusaContainer
      let sellerHeaders: Headers

      const variantsOf = async (productId: string) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "product_variant",
          fields: ["id", "title", "options.value"],
          filters: { product_id: productId },
        })
        return data as VariantRow[]
      }

      const statusOf = (call: () => Promise<{ status: number }>) =>
        call()
          .then((r) => r.status)
          .catch((e: { response?: { status: number } }) => e.response?.status)

      beforeEach(async () => {
        container = getContainer()
        await createAdminUser(dbConnection, adminHeaders, container)
        sellerHeaders = (
          await createSellerUser(container, {
            email: "variant-options@test.com",
            name: "Variant Options Store",
          })
        ).headers
      })

      it("refuses a store's second variant on a product with no variant axis", async () => {
        const product = await createVendorProduct(api, sellerHeaders, {
          title: "No axis",
          status: "draft",
        })

        expect(
          await statusOf(() =>
            api.post(`/vendor/products/${product.id}/variants`, { title: "Second" }, sellerHeaders)
          )
        ).toEqual(400)

        const variants = await variantsOf(product.id)
        expect(variants.map((v) => v.title)).toEqual(["Default"])
        expect(variants.every((v) => (v.options ?? []).length > 0)).toBe(true)
      })

      it("refuses an operator's variant that leaves an axis without a value", async () => {
        const { result } = await createProductsWorkflow(container).run({
          input: {
            products: [
              {
                title: "With axis",
                status: "published" as const,
                options: [{ title: "Size", values: ["A", "B"] }],
                variants: [
                  { title: "A", manage_inventory: false, options: { Size: "A" } },
                ],
              },
            ],
          },
        })
        const productId = result[0].id

        expect(
          await statusOf(() =>
            api.post(`/admin/products/${productId}/variants`, { title: "No size" }, adminHeaders)
          )
        ).toEqual(400)

        const variants = await variantsOf(productId)
        expect(variants.map((v) => v.title)).toEqual(["A"])

        const res = await api.post(
          `/admin/products/${productId}/variants`,
          { title: "B", options: { Size: "B" } },
          adminHeaders
        )
        expect(res.status).toEqual(200)
        expect((await variantsOf(productId)).every((v) => (v.options ?? []).length === 1)).toBe(true)
      })
    })
  },
})
