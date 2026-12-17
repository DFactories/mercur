import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { MercurModules } from "@mercurjs/types"

import { createSellerUser } from "../../helpers/create-seller-user"
import { createVendorProduct } from "../../helpers/create-product"
import { createShippingProfile } from "../../helpers/create-shipping-profile"
import { adminHeaders, createAdminUser } from "../../helpers/create-admin-user"

/**
 * REGRESSION — a deleted offer's prices stayed live on the variant's price set
 * (supply-store pilot, 2026-12-13; six such prices in the 2026-12-10 data).
 *
 * The offer row was soft-deleted and nothing else: its prices, tagged with an
 * `offer_id` rule, stayed in the shared variant's price set, where every raw
 * `variants.prices` read (the search document among them) still listed them.
 * A product bulk delete from the admin list went further and left the offers
 * themselves live on a deleted product.
 */

jest.setTimeout(120000)

type Headers = { headers: Record<string, string> }
type Row = { id: string }

type OfferService = {
  listOffers: (
    filters: Record<string, unknown>,
    config: Record<string, unknown>
  ) => Promise<{ id: string; deleted_at: Date | null }[]>
}

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Deleting an offer takes its prices", () => {
      let container: MedusaContainer
      let sellerHeaders: Headers
      let otherSellerHeaders: Headers

      beforeEach(async () => {
        container = getContainer()
        await createAdminUser(dbConnection, adminHeaders, container)
        sellerHeaders = (
          await createSellerUser(container, {
            email: "offer-prices-a@test.com",
            name: "Offer Prices A",
          })
        ).headers
        otherSellerHeaders = (
          await createSellerUser(container, {
            email: "offer-prices-b@test.com",
            name: "Offer Prices B",
          })
        ).headers
      })

      const createOffer = async (headers: Headers, variantId: string, sku: string) => {
        const shippingProfile = await createShippingProfile(container, {
          name: `Standard ${sku}`,
        })
        const res = await api.post(
          `/vendor/offers`,
          {
            sku,
            variant_id: variantId,
            shipping_profile_id: shippingProfile.id,
            inventory_items: [{}],
            prices: [
              { amount: 1000, currency_code: "usd" },
              { amount: 900, currency_code: "usd", min_quantity: 10 },
            ],
          },
          headers
        )
        return res.data.offer.id as string
      }

      const priceIdsOf = async (offerId: string) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "offer",
          fields: ["id", "prices.id"],
          filters: { id: offerId },
        })
        const ids = ((data[0] as { prices?: Row[] | null })?.prices ?? []).map((p) => p.id)
        expect(ids).toHaveLength(2)
        return ids.sort()
      }

      const livePrices = async (ids: string[]) =>
        (await container.resolve(Modules.PRICING).listPrices({ id: ids }))
          .map((p: Row) => p.id)
          .sort()

      /** Two stores selling the same variant of one master product. */
      const sharedVariant = async (title: string) => {
        const product = await createVendorProduct(api, sellerHeaders, {
          title,
          variants: [{ title: "Default" }],
        })
        const variantId = product.variants[0].id as string
        const mine = await createOffer(sellerHeaders, variantId, `${title}-A`)
        const theirs = await createOffer(otherSellerHeaders, variantId, `${title}-B`)
        return {
          productId: product.id as string,
          mine,
          minePrices: await priceIdsOf(mine),
          theirPrices: await priceIdsOf(theirs),
        }
      }

      it("DELETE /admin/offers/:id leaves no live price of the offer, and keeps the other store's", async () => {
        const v = await sharedVariant("ADMIN-DEL")

        const res = await api.delete(`/admin/offers/${v.mine}`, adminHeaders)
        expect(res.status).toEqual(200)

        expect(await livePrices(v.minePrices)).toEqual([])
        expect(await livePrices(v.theirPrices)).toEqual(v.theirPrices)
      })

      it("DELETE /vendor/offers/:id leaves no live price of the offer, and keeps the other store's", async () => {
        const v = await sharedVariant("VENDOR-DEL")

        const res = await api.delete(`/vendor/offers/${v.mine}`, sellerHeaders)
        expect(res.status).toEqual(200)

        expect(await livePrices(v.minePrices)).toEqual([])
        expect(await livePrices(v.theirPrices)).toEqual(v.theirPrices)
      })

      it("deleting an offer takes the price-list price pinned to it", async () => {
        const v = await sharedVariant("PL-DEL")
        const { data: variants } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "offer",
          fields: ["variant_id"],
          filters: { id: v.mine },
        })
        const variantId = (variants[0] as { variant_id: string }).variant_id

        const list = await api.post(
          `/vendor/price-lists`,
          {
            title: "Markdown",
            description: "pinned to my offer",
            type: "override",
            status: "active",
            prices: [
              { variant_id: variantId, currency_code: "usd", amount: 500, rules: { offer_id: v.mine } },
            ],
          },
          sellerHeaders
        )
        expect(list.status).toEqual(201)
        const { data: pinned } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "price",
          fields: ["id"],
          filters: { price_list_id: list.data.price_list.id },
        })
        const pinnedIds = (pinned as Row[]).map((p) => p.id)
        expect(pinnedIds).toHaveLength(1)

        expect((await api.delete(`/vendor/offers/${v.mine}`, sellerHeaders)).status).toEqual(200)

        expect(await livePrices(pinnedIds)).toEqual([])
        expect(await livePrices(v.theirPrices)).toEqual(v.theirPrices)
      })

      it("a product bulk delete closes the product's offers with their prices", async () => {
        const v = await sharedVariant("BULK-DEL")

        const res = await api.post(
          `/admin/products/batch`,
          { delete: [v.productId] },
          adminHeaders
        )
        expect(res.status).toEqual(200)

        const offers = await container
          .resolve<OfferService>(MercurModules.OFFER)
          .listOffers({ product_id: v.productId }, { withDeleted: true })
        expect(offers).toHaveLength(2)
        expect(offers.filter((o) => !o.deleted_at)).toEqual([])
        expect(await livePrices([...v.minePrices, ...v.theirPrices])).toEqual([])
      })
    })
  },
})
