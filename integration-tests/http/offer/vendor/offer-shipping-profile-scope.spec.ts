import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { createSellerUser } from "../../../helpers/create-seller-user"
import { createVendorProduct } from "../../../helpers/create-product"
import { createShippingProfile } from "../../../helpers/create-shipping-profile"

jest.setTimeout(50000)

medusaIntegrationTestRunner({
    testSuite: ({ getContainer, api }) => {
        describe("Vendor offers: the shipping profile is the store's own or a global one", () => {
            let appContainer: MedusaContainer
            let headers: any
            let variantId: string
            let ownProfileId: string
            let foreignProfileId: string
            let globalProfileId: string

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
                const otherHeaders = (
                    await createSellerUser(appContainer, {
                        email: "scope-b@test.com",
                        name: "Scope B",
                    })
                ).headers

                const product = await createVendorProduct(api, headers, {
                    title: "Scope product",
                })
                variantId = product.variants[0].id

                ownProfileId = (
                    await api.post(
                        `/vendor/shipping-profiles`,
                        { name: "Scope own", type: "default" },
                        headers
                    )
                ).data.shipping_profile.id
                foreignProfileId = (
                    await api.post(
                        `/vendor/shipping-profiles`,
                        { name: "Scope foreign", type: "default" },
                        otherHeaders
                    )
                ).data.shipping_profile.id
                globalProfileId = (
                    await createShippingProfile(appContainer, { name: "Scope global" })
                ).id
            })

            it("refuses another store's profile on create with the shipping-option route's answer", async () => {
                const shippingOption = await createShippingOption(foreignProfileId)
                expect(shippingOption.status).toEqual(404)
                expect(shippingOption.data).toEqual(notFound(foreignProfileId))

                const create = await post(`/vendor/offers`, offer("SCOPE-FOREIGN", foreignProfileId))

                expect(create.status).toEqual(404)
                expect(create.data).toEqual(shippingOption.data)
                expect(await offerSkus()).toEqual([])
            })

            it("refuses a batch with one row on another store's profile and creates none of it", async () => {
                const batch = await post(`/vendor/offers/batch`, {
                    offers: [
                        offer("SCOPE-BATCH-OWN", ownProfileId),
                        offer("SCOPE-BATCH-FOREIGN", foreignProfileId),
                    ],
                })

                expect(batch.status).toEqual(404)
                expect(batch.data).toEqual(notFound(foreignProfileId))
                expect(await offerSkus()).toEqual([])
            })

            it("refuses an update to another store's profile and keeps the stored one", async () => {
                const created = await post(`/vendor/offers`, offer("SCOPE-KEPT", ownProfileId))
                expect(created.status).toEqual(201)
                const offerId = created.data.offer.id

                const update = await post(`/vendor/offers/${offerId}`, {
                    shipping_profile_id: foreignProfileId,
                })

                expect(update.status).toEqual(404)
                expect(update.data).toEqual(notFound(foreignProfileId))
                const stored = await api.get(`/vendor/offers/${offerId}`, headers)
                expect(stored.data.offer.shipping_profile_id).toEqual(ownProfileId)
            })

            it("refuses a profile id that does not exist", async () => {
                const create = await post(`/vendor/offers`, offer("SCOPE-MADE-UP", "sp_made_up"))

                expect(create.status).toEqual(404)
                expect(create.data).toEqual(notFound("sp_made_up"))
                expect(await offerSkus()).toEqual([])
            })

            it("accepts the store's own profile and a global one on create, batch create and update", async () => {
                const own = await post(`/vendor/offers`, offer("SCOPE-OWN", ownProfileId))
                expect(own.status).toEqual(201)
                expect(own.data.offer.shipping_profile_id).toEqual(ownProfileId)

                const global = await post(`/vendor/offers`, offer("SCOPE-GLOBAL", globalProfileId))
                expect(global.status).toEqual(201)
                expect(global.data.offer.shipping_profile_id).toEqual(globalProfileId)

                const batch = await post(`/vendor/offers/batch`, {
                    offers: [
                        offer("SCOPE-BATCH-OWN", ownProfileId),
                        offer("SCOPE-BATCH-GLOBAL", globalProfileId),
                    ],
                })
                expect(batch.status).toEqual(201)
                expect(
                    batch.data.offers
                        .map((o: { shipping_profile_id: string }) => o.shipping_profile_id)
                        .sort()
                ).toEqual([ownProfileId, globalProfileId].sort())

                const toGlobal = await post(`/vendor/offers/${own.data.offer.id}`, {
                    shipping_profile_id: globalProfileId,
                })
                expect(toGlobal.status).toEqual(200)
                expect(toGlobal.data.offer.shipping_profile_id).toEqual(globalProfileId)

                const toOwn = await post(`/vendor/offers/${global.data.offer.id}`, {
                    shipping_profile_id: ownProfileId,
                })
                expect(toOwn.status).toEqual(200)
                expect(toOwn.data.offer.shipping_profile_id).toEqual(ownProfileId)
            })
        })
    },
})
