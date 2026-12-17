import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
    IRegionModuleService,
    ISalesChannelModuleService,
    MedusaContainer,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { createSellerUser } from "../../helpers/create-seller-user"
import {
    generatePublishableKey,
    generateStoreHeaders,
} from "../../helpers/create-admin-user"
import { createVendorProduct } from "../../helpers/create-product"

jest.setTimeout(120000)

/**
 * The offers of a variant share its price set and are told apart by an
 * offer_id price rule. Every cart repricing named every offer of the cart, so
 * each line of a variant sold by two offers took the cheaper offer's price:
 * after an address change (a forced refresh) and after a quantity change.
 * Production has a variant sold by two stores (2026-11-23).
 */
medusaIntegrationTestRunner({
    testSuite: ({ getContainer, api }) => {
        describe("A variant sold by two offers in one cart", () => {
            let appContainer: MedusaContainer
            let storeHeaders: any
            let region: any
            let salesChannel: any

            beforeAll(async () => {
                appContainer = getContainer()
            })

            beforeEach(async () => {
                salesChannel = await appContainer
                    .resolve<ISalesChannelModuleService>(Modules.SALES_CHANNEL)
                    .createSalesChannels({ name: "Shared Variant Channel" })
                region = await appContainer
                    .resolve<IRegionModuleService>(Modules.REGION)
                    .createRegions({
                        name: "Shared Variant Region",
                        currency_code: "usd",
                        countries: ["us"],
                    })
                await appContainer.resolve(ContainerRegistrationKeys.LINK).create({
                    [Modules.REGION]: { region_id: region.id },
                    [Modules.PAYMENT]: { payment_provider_id: "pp_system_default" },
                })
                storeHeaders = generateStoreHeaders({
                    publishableKey: await generatePublishableKey(appContainer),
                })
            })

            const createOffer = async (
                seller: { headers: any },
                variantId: string,
                locationId: string,
                sku: string,
                amount: number
            ) => {
                const profile = (
                    await api.post(
                        `/vendor/shipping-profiles`,
                        { name: `${sku} Profile`, type: "default" },
                        seller.headers
                    )
                ).data.shipping_profile

                return (
                    await api.post(
                        `/vendor/offers`,
                        {
                            sku,
                            variant_id: variantId,
                            shipping_profile_id: profile.id,
                            inventory_items: [
                                {
                                    title: `${sku} Inv`,
                                    required_quantity: 1,
                                    stock_levels: [
                                        {
                                            location_id: locationId,
                                            stocked_quantity: 50,
                                        },
                                    ],
                                },
                            ],
                            prices: [{ amount, currency_code: "usd" }],
                        },
                        seller.headers
                    )
                ).data.offer
            }

            const setAddress = (cartId: string, postalCode: string) =>
                api.post(
                    `/store/carts/${cartId}`,
                    {
                        shipping_address: {
                            first_name: "Shared",
                            last_name: "Variant",
                            address_1: "1 Main St",
                            city: "New York",
                            country_code: "us",
                            postal_code: postalCode,
                        },
                    },
                    storeHeaders
                )

            it("keeps each line at its own offer's price through refreshes, quantity changes and rewritten metadata", async () => {
                const seller = await createSellerUser(appContainer, {
                    email: "shared-variant@test.com",
                    name: "Shared Variant",
                })
                const location = (
                    await api.post(
                        `/vendor/stock-locations`,
                        { name: "Shared Variant WH" },
                        seller.headers
                    )
                ).data.stock_location
                await api.post(
                    `/vendor/stock-locations/${location.id}/sales-channels`,
                    { add: [salesChannel.id] },
                    seller.headers
                )
                const product = await createVendorProduct(api, seller.headers, {
                    title: "Shared Variant Product",
                    sku: "SHARED-VARIANT-V",
                })
                await api.post(
                    `/vendor/sales-channels/${salesChannel.id}/products`,
                    { add: [product.id] },
                    seller.headers
                )
                const variantId = product.variants[0].id
                const dear = await createOffer(seller, variantId, location.id, "SHARED-DEAR", 8000)
                const cheap = await createOffer(seller, variantId, location.id, "SHARED-CHEAP", 2000)

                const cart = (
                    await api.post(
                        `/store/carts`,
                        {
                            region_id: region.id,
                            sales_channel_id: salesChannel.id,
                            currency_code: "usd",
                        },
                        storeHeaders
                    )
                ).data.cart
                for (const offerId of [dear.id, cheap.id]) {
                    await api.post(
                        `/store/carts/${cart.id}/line-items`,
                        { offer_id: offerId, quantity: 1 },
                        storeHeaders
                    )
                }

                const lines = async () =>
                    (await api.get(`/store/carts/${cart.id}`, storeHeaders)).data.cart
                        .items as any[]
                const priceByOffer = async () =>
                    Object.fromEntries(
                        (await lines()).map((item) => [
                            item.metadata?.offer_id,
                            Number(item.unit_price),
                        ])
                    )

                // A new address forces a refresh, which repriced every line in
                // one context naming both offers.
                await setAddress(cart.id, "10001")
                expect(await priceByOffer()).toEqual({
                    [cheap.id]: 2000,
                    [dear.id]: 8000,
                })

                // A quantity change reprices that line alone, through the
                // update's own hook, which named every offer of the cart.
                const dearLine = (await lines()).find(
                    (item) => item.metadata?.offer_id === dear.id
                )
                await api.post(
                    `/store/carts/${cart.id}/line-items/${dearLine.id}`,
                    { quantity: 2 },
                    storeHeaders
                )
                expect(await priceByOffer()).toEqual({
                    [cheap.id]: 2000,
                    [dear.id]: 8000,
                })

                // The refresh reads the line's offer from its metadata, which
                // the line update lets the buyer rewrite: naming the cheaper
                // offer priced the dearer line at 2000.
                await api.post(
                    `/store/carts/${cart.id}/line-items/${dearLine.id}`,
                    {
                        quantity: 2,
                        metadata: { offer_id: cheap.id, note: "kept" },
                    },
                    storeHeaders
                )
                await setAddress(cart.id, "10002")
                const after = (await lines()).find((item) => item.id === dearLine.id)
                expect({
                    unit_price: Number(after.unit_price),
                    metadata: after.metadata,
                }).toEqual({
                    unit_price: 8000,
                    metadata: { offer_id: dear.id, note: "kept" },
                })
            })
        })
    },
})
