import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { createProductsWorkflow } from "@mercurjs/core/workflows"

import {
  adminHeaders,
  createAdminUser,
} from "../../helpers/create-admin-user"
import { createSellerUser } from "../../helpers/create-seller-user"
import { createShippingProfile } from "../../helpers/create-shipping-profile"

jest.setTimeout(60000)

/**
 * Prices belong to offers, not variants: an offer writes its price into the
 * variant's price set tagged with an `offer_id` rule, and the storefront
 * resolves through that rule. A price written straight onto the variant carries
 * no rule, so it matches every pricing context — a price belonging to no seller,
 * leaking into the catalogue. Variant create already refuses `prices`; update
 * used to accept them and hand them to Medusa's workflow, which really does
 * write them.
 */
medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Admin - variant prices are offer-owned", () => {
      let appContainer: MedusaContainer
      let productId: string
      let variantId: string

      beforeAll(() => {
        appContainer = getContainer()
      })

      beforeEach(async () => {
        await createAdminUser(dbConnection, adminHeaders, appContainer)

        const { result } = await createProductsWorkflow(appContainer).run({
          input: {
            products: [
              {
                title: "Priced Product",
                status: "published",
                variants: [{ title: "Default", options: {} }],
              },
            ],
            created_by: "admin_user",
          },
        })
        productId = (result as { id: string }[])[0].id

        // the create workflow does not populate variants on its result
        const created = (
          await api.get(`/admin/products/${productId}`, adminHeaders)
        ).data.product
        variantId = created.variants[0].id
      })

      const updateVariant = (body: Record<string, unknown>) =>
        api
          .post(
            `/admin/products/${productId}/variants/${variantId}`,
            body,
            adminHeaders
          )
          .catch((e) => e.response)

      it("rejects prices on variant update", async () => {
        const response = await updateVariant({
          title: "Renamed",
          prices: [{ currency_code: "irr", amount: 1000 }],
        })

        expect(response.status).toEqual(400)
      })

      it("rejects prices in a variants batch row and keeps the offer's price", async () => {
        const { headers } = await createSellerUser(appContainer, {
          email: "variant-batch-prices@test.com",
          name: "Variant Batch Prices",
        })
        const shippingProfile = await createShippingProfile(appContainer, {
          name: "Variant Batch Prices",
        })
        const created = await api.post(
          `/vendor/offers`,
          {
            sku: "VARIANT-BATCH-PRICES",
            variant_id: variantId,
            shipping_profile_id: shippingProfile.id,
            inventory_items: [{}],
            prices: [{ amount: 1000, currency_code: "usd" }],
          },
          headers
        )
        const offerPrices = async () => {
          const { data } = await appContainer
            .resolve(ContainerRegistrationKeys.QUERY)
            .graph({
              entity: "offer",
              fields: ["id", "prices.id", "prices.amount"],
              filters: { id: created.data.offer.id },
            })
          return (data[0] as { prices: { id: string; amount: number }[] }).prices
            .map(({ id, amount }) => ({ id, amount: Number(amount) }))
        }
        const before = await offerPrices()
        expect(before).toEqual([{ id: expect.any(String), amount: 1000 }])

        const response = await api
          .post(
            `/admin/products/${productId}/variants/batch`,
            {
              update: [
                { id: variantId, prices: [{ currency_code: "usd", amount: 1 }] },
              ],
            },
            adminHeaders
          )
          .catch(
            (e: {
              response: { status: number; data: { message: string } }
            }) => e.response
          )

        expect(response.status).toEqual(400)
        expect(response.data.message).toContain("prices")
        expect(await offerPrices()).toEqual(before)
      })

      it("still accepts an update that carries no prices", async () => {
        const response = await updateVariant({ title: "Renamed" })

        expect(response.status).toEqual(200)
      })

      it("rejects prices on variant create too", async () => {
        const response = await api
          .post(
            `/admin/products/${productId}/variants`,
            {
              title: "Second",
              options: {},
              prices: [{ currency_code: "irr", amount: 1000 }],
            },
            adminHeaders
          )
          .catch((e) => e.response)

        expect(response.status).toEqual(400)
      })
    })
  },
})
