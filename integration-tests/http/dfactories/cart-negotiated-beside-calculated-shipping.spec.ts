import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
    IFulfillmentModuleService,
    IRegionModuleService,
    ISalesChannelModuleService,
    MedusaContainer,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createCustomerUser } from "../../helpers/create-customer-user"
import {
    generatePublishableKey,
    generateStoreHeaders,
} from "../../helpers/create-admin-user"
import { seedSellerOfferWithShipping } from "../../helpers/split-order-checkout"

/**
 * A producer's negotiated carriage is a flat option at 0: the freight is
 * settled with the buyer by inquiry. Mercur 2.5.0 (#1909) prices calculated
 * options through their provider in the seller shipping flow; the negotiated
 * carriage beside one must still list, and be chosen, at 0, without the
 * provider.
 */
jest.setTimeout(120000)

type RequestConfig = { headers: Record<string, string> }

type ProviderService = {
    canCalculate: (...args: unknown[]) => Promise<boolean>
    calculatePrice: (...args: unknown[]) => Promise<{
        calculated_amount: number
        is_calculated_price_tax_inclusive: boolean
    }>
}

type ListedShippingOption = {
    id: string
    price_type: string
    amount?: number
}

const CALCULATED_AMOUNT = 1234

medusaIntegrationTestRunner({
    testSuite: ({ getContainer, api }) => {
        describe("Store - a negotiated carriage beside a calculated one", () => {
            let appContainer: MedusaContainer
            let storeHeaders: RequestConfig
            let customerEmail: string
            let regionId: string
            let salesChannelId: string
            let calculatePriceSpy: jest.SpyInstance

            beforeAll(async () => {
                appContainer = getContainer()
            })

            beforeEach(async () => {
                const fulfillmentModule = appContainer.resolve<IFulfillmentModuleService>(
                    Modules.FULFILLMENT
                )
                const providerService = (
                    fulfillmentModule as unknown as {
                        fulfillmentProviderService_: ProviderService
                    }
                ).fulfillmentProviderService_

                jest.spyOn(providerService, "canCalculate").mockResolvedValue(true)
                calculatePriceSpy = jest
                    .spyOn(providerService, "calculatePrice")
                    .mockResolvedValue({
                        calculated_amount: CALCULATED_AMOUNT,
                        is_calculated_price_tax_inclusive: false,
                    })

                const customerResult = await createCustomerUser(appContainer, {
                    email: "negotiated-buyer@test.com",
                    first_name: "Calculated",
                    last_name: "Buyer",
                })
                customerEmail = customerResult.customer.email!
                const apiKey = await generatePublishableKey(appContainer)
                storeHeaders = {
                    headers: {
                        ...generateStoreHeaders({ publishableKey: apiKey }).headers,
                        ...customerResult.headers.headers,
                    },
                }

                const salesChannel = await appContainer
                    .resolve<ISalesChannelModuleService>(Modules.SALES_CHANNEL)
                    .createSalesChannels({ name: "Negotiated Channel" })
                salesChannelId = salesChannel.id

                const region = await appContainer
                    .resolve<IRegionModuleService>(Modules.REGION)
                    .createRegions({
                        name: "Negotiated Region",
                        currency_code: "usd",
                        countries: ["us"],
                    })
                regionId = region.id

                await appContainer.resolve(ContainerRegistrationKeys.LINK).create({
                    [Modules.REGION]: { region_id: region.id },
                    [Modules.PAYMENT]: { payment_provider_id: "pp_system_default" },
                })
            })

            afterEach(() => {
                jest.restoreAllMocks()
            })

            it("lists and adds the negotiated carriage at 0 beside a calculated option", async () => {
                const seed = await seedSellerOfferWithShipping({
                    container: appContainer,
                    api,
                    salesChannelId,
                    email: "negotiated-seller@test.com",
                    name: "NegotiatedS1",
                    stocked: 20,
                    offerPrice: 2500,
                })

                const flatOption = (
                    await api.get(
                        `/vendor/shipping-options?fields=id,service_zone_id,shipping_profile_id`,
                        seed.headers
                    )
                ).data.shipping_options[0]

                const optionOn = async (body: Record<string, unknown>) =>
                    (
                        await api.post(
                            `/vendor/shipping-options`,
                            {
                                service_zone_id: flatOption.service_zone_id,
                                shipping_profile_id: flatOption.shipping_profile_id,
                                provider_id: "manual_manual",
                                rules: [
                                    {
                                        attribute: "enabled_in_store",
                                        value: "true",
                                        operator: "eq",
                                    },
                                ],
                                ...body,
                            },
                            seed.headers
                        )
                    ).data.shipping_option

                const negotiated = await optionOn({
                    name: "Negotiated freight",
                    price_type: "flat",
                    type: { label: "Negotiated", description: "Settled by inquiry", code: "negotiated" },
                    prices: [{ currency_code: "usd", amount: 0 }],
                })
                const calculated = await optionOn({
                    name: "Calculated delivery",
                    price_type: "calculated",
                    type: { label: "Distance", description: "Distance based", code: "distance" },
                    prices: [],
                })

                const cart = (
                    await api.post(
                        `/store/carts`,
                        {
                            region_id: regionId,
                            sales_channel_id: salesChannelId,
                            currency_code: "usd",
                        },
                        storeHeaders
                    )
                ).data.cart
                await api.post(
                    `/store/carts/${cart.id}/line-items`,
                    { offer_id: seed.offer.id, quantity: 1 },
                    storeHeaders
                )
                const address = {
                    first_name: "Buyer",
                    last_name: "Test",
                    address_1: "123 Main St",
                    city: "New York",
                    country_code: "us",
                    postal_code: "10001",
                }
                await api.post(
                    `/store/carts/${cart.id}`,
                    { email: customerEmail, shipping_address: address, billing_address: address },
                    storeHeaders
                )

                const listed = (
                    (
                        await api.get(`/store/shipping-options?cart_id=${cart.id}`, storeHeaders)
                    ).data.shipping_options as Record<string, ListedShippingOption[]>
                )[seed.sellerId]
                const amountOf = (id: string) =>
                    listed.find((option) => option.id === id)?.amount
                expect(amountOf(negotiated.id)).toEqual(0)
                expect(amountOf(calculated.id)).toEqual(CALCULATED_AMOUNT)
                expect(amountOf(flatOption.id)).toEqual(500)

                const viaProvider = await api.post(
                    `/store/carts/${cart.id}/shipping-methods`,
                    { option_id: calculated.id },
                    storeHeaders
                )
                expect(viaProvider.data.cart.shipping_methods).toEqual([
                    expect.objectContaining({ shipping_option_id: calculated.id, amount: CALCULATED_AMOUNT }),
                ])

                // The producer's carriage is replaced, not stacked, and the
                // provider is not asked for a flat price.
                calculatePriceSpy.mockClear()
                const chosen = await api.post(
                    `/store/carts/${cart.id}/shipping-methods`,
                    { option_id: negotiated.id },
                    storeHeaders
                )
                expect(chosen.status).toEqual(200)
                expect(chosen.data.cart.shipping_methods).toEqual([
                    expect.objectContaining({ shipping_option_id: negotiated.id, amount: 0 }),
                ])
                expect(calculatePriceSpy).not.toHaveBeenCalled()
            })
        })
    },
})
