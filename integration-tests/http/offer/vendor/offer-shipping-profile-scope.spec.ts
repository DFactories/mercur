import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { createSellerUser } from "../../../helpers/create-seller-user"
import { createVendorProduct } from "../../../helpers/create-product"
import { createShippingProfile } from "../../../helpers/create-shipping-profile"

jest.setTimeout(50000)

medusaIntegrationTestRunner({
    testSuite: ({ getContainer, api }) => {
        describe("Vendor offers: the shipping profile is one the operator keeps", () => {
            let appContainer: MedusaContainer
            let headers: any
            let variantId: string
            let firstProfileId: string
            let removedProfileId: string
            let secondProfileId: string

            const post = (url: string, body: any) =>
                api.post(url, body, headers).catch((e: any) => e.response)

            const offer = (sku: string, shipping_profile_id: string) => ({
                sku,
                variant_id: variantId,
                shipping_profile_id,
                inventory_items: [{ required_quantity: 1 }],
                prices: [{ amount: 2000, currency_code: "usd" }],
            })

            const notFound = (shippingProfileId: string) => ({
                type: "not_found",
                message: `Shipping profile with id: ${shippingProfileId} was not found`,
            })

            const offerSkus = async () =>
                (await api.get(`/vendor/offers`, headers)).data.offers.map(
                    (o: { sku: string }) => o.sku
                )

            const createShippingOption = async (shippingProfileId: string) => {
                const location = (
                    await api.post(`/vendor/stock-locations`, { name: "Scope warehouse" }, headers)
                ).data.stock_location
                await api.post(
                    `/vendor/stock-locations/${location.id}/fulfillment-sets`,
                    { name: "Scope set", type: "shipping" },
                    headers
                )
                const fulfillmentSet = (
                    await api.get(
                        `/vendor/stock-locations/${location.id}?fields=*fulfillment_sets`,
                        headers
                    )
                ).data.stock_location.fulfillment_sets[0]
                const zone = (
                    await api.post(
                        `/vendor/fulfillment-sets/${fulfillmentSet.id}/service-zones`,
                        { name: "Scope zone", geo_zones: [{ type: "country", country_code: "us" }] },
                        headers
                    )
                ).data.fulfillment_set.service_zones[0]

                return post(`/vendor/shipping-options`, {
                    name: "Scope option",
                    service_zone_id: zone.id,
                    shipping_profile_id: shippingProfileId,
                    provider_id: "manual_manual",
                    price_type: "flat",
                    type: { label: "Standard", description: "Standard", code: "standard" },
                    prices: [{ currency_code: "usd", amount: 500 }],
                })
            }

            beforeAll(() => {
                appContainer = getContainer()
            })

            beforeEach(async () => {
                headers = (
                    await createSellerUser(appContainer, {
                        email: "scope-a@test.com",
                        name: "Scope A",
                    })
                ).headers
                const product = await createVendorProduct(api, headers, {
                    title: "Scope product",
                })
                variantId = product.variants[0].id

                firstProfileId = (
                    await createShippingProfile(appContainer, { name: "Scope first" })
                ).id
                secondProfileId = (
                    await createShippingProfile(appContainer, { name: "Scope second" })
                ).id
                removedProfileId = (
                    await createShippingProfile(appContainer, { name: "Scope removed" })
                ).id
                await appContainer
                    .resolve(Modules.FULFILLMENT)
                    .softDeleteShippingProfiles([removedProfileId])
            })

            it("refuses a profile the operator removed on create with the shipping-option route's answer", async () => {
                const shippingOption = await createShippingOption(removedProfileId)
                expect(shippingOption.status).toEqual(404)
                expect(shippingOption.data).toEqual(notFound(removedProfileId))

                const create = await post(`/vendor/offers`, offer("SCOPE-REMOVED", removedProfileId))

                expect(create.status).toEqual(404)
                expect(create.data).toEqual(shippingOption.data)
                expect(await offerSkus()).toEqual([])
            })

            it("refuses a batch with one row on a removed profile and creates none of it", async () => {
                const batch = await post(`/vendor/offers/batch`, {
                    offers: [
                        offer("SCOPE-BATCH-FIRST", firstProfileId),
                        offer("SCOPE-BATCH-REMOVED", removedProfileId),
                    ],
                })

                expect(batch.status).toEqual(404)
                expect(batch.data).toEqual(notFound(removedProfileId))
                expect(await offerSkus()).toEqual([])
            })

            it("refuses an update to a removed profile and keeps the stored one", async () => {
                const created = await post(`/vendor/offers`, offer("SCOPE-KEPT", firstProfileId))
                expect(created.status).toEqual(201)
                const offerId = created.data.offer.id

                const update = await post(`/vendor/offers/${offerId}`, {
                    shipping_profile_id: removedProfileId,
                })

                expect(update.status).toEqual(404)
                expect(update.data).toEqual(notFound(removedProfileId))
                const stored = await api.get(`/vendor/offers/${offerId}`, headers)
                expect(stored.data.offer.shipping_profile_id).toEqual(firstProfileId)
            })

            it("refuses a profile id that does not exist", async () => {
                const create = await post(`/vendor/offers`, offer("SCOPE-MADE-UP", "sp_made_up"))

                expect(create.status).toEqual(404)
                expect(create.data).toEqual(notFound("sp_made_up"))
                expect(await offerSkus()).toEqual([])
            })

            it("accepts any profile the operator keeps on create, batch create and update", async () => {
                const first = await post(`/vendor/offers`, offer("SCOPE-FIRST", firstProfileId))
                expect(first.status).toEqual(201)
                expect(first.data.offer.shipping_profile_id).toEqual(firstProfileId)

                const second = await post(`/vendor/offers`, offer("SCOPE-SECOND", secondProfileId))
                expect(second.status).toEqual(201)
                expect(second.data.offer.shipping_profile_id).toEqual(secondProfileId)

                const batch = await post(`/vendor/offers/batch`, {
                    offers: [
                        offer("SCOPE-BATCH-FIRST", firstProfileId),
                        offer("SCOPE-BATCH-SECOND", secondProfileId),
                    ],
                })
                expect(batch.status).toEqual(201)
                expect(
                    batch.data.offers
                        .map((o: { shipping_profile_id: string }) => o.shipping_profile_id)
                        .sort()
                ).toEqual([firstProfileId, secondProfileId].sort())

                const toSecond = await post(`/vendor/offers/${first.data.offer.id}`, {
                    shipping_profile_id: secondProfileId,
                })
                expect(toSecond.status).toEqual(200)
                expect(toSecond.data.offer.shipping_profile_id).toEqual(secondProfileId)

                const toFirst = await post(`/vendor/offers/${second.data.offer.id}`, {
                    shipping_profile_id: firstProfileId,
                })
                expect(toFirst.status).toEqual(200)
                expect(toFirst.data.offer.shipping_profile_id).toEqual(firstProfileId)
            })
        })
    },
})
