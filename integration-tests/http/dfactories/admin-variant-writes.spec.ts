import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"

import { adminHeaders, createAdminUser } from "../../helpers/create-admin-user"

/**
 * REGRESSION — variants written by an operator (supply-store catalogue fix,
 * 2026-12-21).
 *
 * Stock belongs to each store's offer, so every master variant must keep
 * `manage_inventory: false`; product create and the vendor's variant add pin
 * it. The admin variant create and the admin variant batch's `create` left
 * Medusa's default `true` (the panel's "create variant" form uses the first).
 * And a product update carrying `variants` replaced the whole list: every
 * variant left out was hard-deleted, offered or not, leaving its offers on a
 * variant that no longer exists.
 */

jest.setTimeout(120000)

type Variant = { id: string; sku: string | null; manage_inventory: boolean }

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Admin - variant writes", () => {
      let container: MedusaContainer
      let productId: string

      const variantsOf = async (id: string) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "product_variant",
          fields: ["id", "sku", "manage_inventory"],
          filters: { product_id: id },
        })
        return (data as Variant[]).sort((a, b) => (a.sku ?? "").localeCompare(b.sku ?? ""))
      }

      const statusOf = (call: () => Promise<{ status: number }>) =>
        call()
          .then((r) => r.status)
          .catch((e: { response?: { status: number } }) => e.response?.status)

      beforeEach(async () => {
        container = getContainer()
        await createAdminUser(dbConnection, adminHeaders, container)
        const { result } = await createProductsWorkflow(container).run({
          input: {
            products: [
              {
                title: "Variant writes",
                status: "published" as const,
                options: [{ title: "Size", values: ["A", "B", "C"] }],
                variants: [
                  { title: "A", sku: "VW-A", manage_inventory: false, options: { Size: "A" } },
                ],
              },
            ],
          },
        })
        productId = result[0].id
      })

      it("creates a variant that tracks no stock of its own", async () => {
        const res = await api.post(
          `/admin/products/${productId}/variants`,
          { title: "B", sku: "VW-B", options: { Size: "B" } },
          adminHeaders
        )
        expect(res.status).toEqual(200)

        expect((await variantsOf(productId)).find((v) => v.sku === "VW-B")).toMatchObject({
          manage_inventory: false,
        })
      })

      it("creates no variant through the variant batch", async () => {
        expect(
          await statusOf(() =>
            api.post(
              `/admin/products/${productId}/variants/batch`,
              { create: [{ title: "C", sku: "VW-C", options: { Size: "C" } }] },
              adminHeaders
            )
          )
        ).toEqual(400)

        expect((await variantsOf(productId)).map((v) => v.sku)).toEqual(["VW-A"])
      })

      const optionValuesOf = async (variantId: string) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "product_variant",
          fields: ["options.value"],
          filters: { id: variantId },
        })
        return ((data[0] as { options?: { value: string }[] }).options ?? []).map((o) => o.value)
      }

      // Medusa reads `{}` as an options change with nothing to count, and
      // replaces the variant's option rows with none.
      it("refuses an empty options map on a variant update and keeps its values", async () => {
        const [variant] = await variantsOf(productId)

        expect(
          await statusOf(() =>
            api.post(`/admin/products/${productId}/variants/${variant.id}`, { options: {} }, adminHeaders)
          )
        ).toEqual(400)
        expect(await optionValuesOf(variant.id)).toEqual(["A"])

        const res = await api.post(
          `/admin/products/${productId}/variants/${variant.id}`,
          { options: { Size: "B" } },
          adminHeaders
        )
        expect(res.status).toEqual(200)
        expect(await optionValuesOf(variant.id)).toEqual(["B"])
      })

      it("refuses an empty options map in the variant batch's update and keeps its values", async () => {
        const [variant] = await variantsOf(productId)

        expect(
          await statusOf(() =>
            api.post(
              `/admin/products/${productId}/variants/batch`,
              { update: [{ id: variant.id, options: {} }] },
              adminHeaders
            )
          )
        ).toEqual(400)
        expect(await optionValuesOf(variant.id)).toEqual(["A"])
      })

      // Medusa compares each row with the variants as they were, never with
      // the batch's other rows.
      it("refuses two variant batch rows that move into one free combination", async () => {
        await api.post(
          `/admin/products/${productId}/variants`,
          { title: "B", sku: "VW-B", options: { Size: "B" } },
          adminHeaders
        )
        const [a, b] = await variantsOf(productId)

        const refused = await api
          .post(
            `/admin/products/${productId}/variants/batch`,
            {
              update: [
                { id: a.id, options: { Size: "C" } },
                { id: b.id, options: { Size: "C" } },
              ],
            },
            adminHeaders
          )
          .catch((e: { response: { status: number; data: { message: string } } }) => e.response)
        expect(refused.status).toEqual(400)
        expect(refused.data.message).toEqual("Variant (A) with provided options already exists.")
        expect(await optionValuesOf(a.id)).toEqual(["A"])
        expect(await optionValuesOf(b.id)).toEqual(["B"])

        const res = await api.post(
          `/admin/products/${productId}/variants/batch`,
          { update: [{ id: a.id, options: { Size: "C" } }] },
          adminHeaders
        )
        expect(res.status).toEqual(200)
        expect(await optionValuesOf(a.id)).toEqual(["C"])
      })

      // Medusa writes each row under its variant's own product, past that
      // product's checks.
      it("refuses variant batch rows for another product's variants", async () => {
        const { result } = await createProductsWorkflow(container).run({
          input: {
            products: [
              {
                title: "Other product",
                status: "published" as const,
                options: [{ title: "Color", values: ["Red", "Blue", "Green"] }],
                variants: [
                  { title: "Red", sku: "VW-RED", manage_inventory: false, options: { Color: "Red" } },
                  { title: "Blue", sku: "VW-BLUE", manage_inventory: false, options: { Color: "Blue" } },
                ],
              },
            ],
          },
        })
        const [blue, red] = await variantsOf(result[0].id)

        expect(
          await statusOf(() =>
            api.post(
              `/admin/products/${productId}/variants/batch`,
              { update: [{ id: red.id, options: { Color: "Green" } }] },
              adminHeaders
            )
          )
        ).toEqual(404)
        expect(
          await statusOf(() =>
            api.post(`/admin/products/${productId}/variants/batch`, { delete: [blue.id] }, adminHeaders)
          )
        ).toEqual(404)

        expect(await optionValuesOf(red.id)).toEqual(["Red"])
        expect((await variantsOf(result[0].id)).map((v) => v.sku)).toEqual(["VW-BLUE", "VW-RED"])
      })

      it("refuses a product update that carries variants and keeps the variants", async () => {
        const before = await variantsOf(productId)

        expect(
          await statusOf(() =>
            api.post(`/admin/products/${productId}`, { variants: [] }, adminHeaders)
          )
        ).toEqual(400)
        expect(
          await statusOf(() =>
            api.post(
              `/admin/products/${productId}`,
              { variants: [{ title: "C", sku: "VW-C", options: { Size: "C" } }] },
              adminHeaders
            )
          )
        ).toEqual(400)
        expect(
          await statusOf(() =>
            api.post(
              `/admin/products/batch`,
              { update: [{ id: productId, variants: [] }] },
              adminHeaders
            )
          )
        ).toEqual(400)

        expect(await variantsOf(productId)).toEqual(before)
      })
    })
  },
})
