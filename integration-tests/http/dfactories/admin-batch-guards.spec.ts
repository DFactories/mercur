import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import { PermissionRight } from "@mercurjs/types"

import { adminHeaders, createAdminUser } from "../../helpers/create-admin-user"
import { createRestrictedAdmin } from "../../helpers/create-restricted-admin"
import { createSellerUser } from "../../helpers/create-seller-user"

/**
 * REGRESSION — a batch route is an update by its URL, whatever its body does.
 *
 * A POST below `/admin/<resource>` asks for `edit`. The product batch's
 * `delete` list removed products for an admin who may only edit them, and the
 * offer batch, which only creates, was open to an admin who may only read
 * offers (found in the supply-store pilot, 2026-12-13). The variant batch's
 * `delete` list asks for `manage` the same way.
 */

jest.setTimeout(120000)

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Admin - batch routes ask for what their body does", () => {
      let appContainer: MedusaContainer
      let productIds: string[]
      let sellerId: string

      const restrictedAdmin = (
        email: string,
        grant: Record<string, PermissionRight>
      ) => createRestrictedAdmin(appContainer, email, grant)

      const statusOf = (call: () => Promise<{ status: number }>) =>
        call()
          .then((r) => r.status)
          .catch((e: { response?: { status: number } }) => e.response?.status)

      beforeEach(async () => {
        appContainer = getContainer()
        await createAdminUser(dbConnection, adminHeaders, appContainer)
        const { seller } = await createSellerUser(appContainer, {
          email: "batch-guard@test.com",
          name: "Batch Guard Store",
        })
        sellerId = (seller as { id: string }).id

        const { result } = await createProductsWorkflow(appContainer).run({
          input: {
            products: ["First", "Second"].map((title) => ({
              title,
              status: "published" as const,
              options: [{ title: "Size", values: ["One"] }],
              variants: [{ title: "One", options: { Size: "One" } }],
            })),
          },
        })
        productIds = result.map((p) => p.id)
      })

      it("needs the products manage right to delete through the product batch", async () => {
        const editor = await restrictedAdmin("product-editor@test.com", {
          products: "edit",
        })

        expect(
          await statusOf(() =>
            api.post(`/admin/products/batch`, { delete: [productIds[0]] }, editor)
          )
        ).toEqual(403)
        expect(
          await statusOf(() => api.get(`/admin/products/${productIds[0]}`, adminHeaders))
        ).toEqual(200)

        expect(
          await statusOf(() =>
            api.post(
              `/admin/products/batch`,
              { update: [{ id: productIds[1], subtitle: "edited" }] },
              editor
            )
          )
        ).toEqual(200)

        const remover = await restrictedAdmin("product-remover@test.com", {
          products: "manage",
        })
        expect(
          await statusOf(() =>
            api.post(`/admin/products/batch`, { delete: [productIds[0]] }, remover)
          )
        ).toEqual(200)
        expect(
          await statusOf(() => api.get(`/admin/products/${productIds[0]}`, adminHeaders))
        ).toEqual(404)
      })

      it("needs the products manage right to delete through the variant batch", async () => {
        const query = appContainer.resolve(ContainerRegistrationKeys.QUERY)
        const liveVariantIds = async () =>
          (
            (
              await query.graph({
                entity: "variant",
                fields: ["id"],
                filters: { product_id: productIds[0] },
              })
            ).data as { id: string }[]
          ).map((v) => v.id)
        const [variantId] = await liveVariantIds()
        const batchDelete = (headers: { headers: Record<string, string> }) =>
          statusOf(() =>
            api.post(
              `/admin/products/${productIds[0]}/variants/batch`,
              { delete: [variantId] },
              headers
            )
          )

        const editor = await restrictedAdmin("variant-editor@test.com", {
          products: "edit",
        })
        expect(await batchDelete(editor)).toEqual(403)
        expect(await liveVariantIds()).toEqual([variantId])

        const remover = await restrictedAdmin("variant-remover@test.com", {
          products: "manage",
        })
        expect(await batchDelete(remover)).toEqual(200)
        expect(await liveVariantIds()).toEqual([])
      })

      it("needs the offers edit right to create through the offer batch", async () => {
        const body = {
          seller_id: sellerId,
          offers: [
            {
              sku: "BATCH-GUARD-1",
              variant_id: "variant_missing",
              shipping_profile_id: "sp_missing",
              prices: [{ currency_code: "usd", amount: 10 }],
              inventory_items: [{ required_quantity: 1 }],
            },
          ],
        }

        const reader = await restrictedAdmin("offer-reader@test.com", {
          offers: "view",
        })
        expect(
          await statusOf(() => api.post(`/admin/offers/batch`, body, reader))
        ).toEqual(403)

        const creator = await restrictedAdmin("offer-creator@test.com", {
          offers: "edit",
        })
        expect(
          await statusOf(() => api.post(`/admin/offers/batch`, body, creator))
        ).not.toEqual(403)
      })
    })
  },
})
