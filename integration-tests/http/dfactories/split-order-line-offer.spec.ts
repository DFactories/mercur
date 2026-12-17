import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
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
import {
    completeSplitOrderGroupCheckout,
    seedSellerOfferWithShipping,
} from "../../helpers/split-order-checkout"

jest.setTimeout(240000)

// order.items come back in no defined order, so one checkout can pair every
// line with the right offer by chance.
const CHECKOUTS = 6
const QUANTITIES = [1, 2, 3]

/**
 * The split checkout paired a store order's lines with their offers by
 * position, but createOrders hands order.items back in no defined order. In
 * an order of two or more offers a line could be linked to another line's
 * offer and its stock reserved on that offer's inventory item: a wrong offer
 * on the line, or "Not enough stock" at checkout. Upstream #1814.
 */
medusaIntegrationTestRunner({
    testSuite: ({ getContainer, api }) => {
        describe("A store order of several offers from one checkout", () => {
            let appContainer: MedusaContainer
            let storeHeaders: any
            let customerEmail: string
            let region: any
            let salesChannel: any

            beforeAll(async () => {
                appContainer = getContainer()
            })

            beforeEach(async () => {
                const customer = await createCustomerUser(appContainer, {
                    email: "line-offer-buyer@test.com",
                })
                customerEmail = customer.customer.email!
                storeHeaders = {
                    headers: {
                        ...generateStoreHeaders({
                            publishableKey: await generatePublishableKey(appContainer),
                        }).headers,
                        ...customer.headers.headers,
                    },
                }
                salesChannel = await appContainer
                    .resolve<ISalesChannelModuleService>(Modules.SALES_CHANNEL)
                    .createSalesChannels({ name: "Line Offer Channel" })
                region = await appContainer
                    .resolve<IRegionModuleService>(Modules.REGION)
                    .createRegions({
                        name: "Line Offer Region",
                        currency_code: "usd",
                        countries: ["us"],
                    })
                await appContainer.resolve(ContainerRegistrationKeys.LINK).create({
                    [Modules.REGION]: { region_id: region.id },
                    [Modules.PAYMENT]: { payment_provider_id: "pp_system_default" },
                })
            })

            it("links every line to its own offer and reserves that offer's stock", async () => {
                const store = await seedSellerOfferWithShipping({
                    container: appContainer,
                    api,
                    salesChannelId: salesChannel.id,
                    email: "line-offer-store@test.com",
                    name: "LineOffer",
                    stocked: 50,
                    offerPrice: 2500,
                    variantTitles: ["Small", "Medium", "Large"],
                })
                const query = appContainer.resolve(ContainerRegistrationKeys.QUERY)
                const expected = store.offers
                    .map((offer) => ({ variant_id: offer.variant_id, offer_id: offer.id }))
                    .sort((a, b) => a.variant_id.localeCompare(b.variant_id))

                for (let i = 0; i < CHECKOUTS; i++) {
                    const orders = await completeSplitOrderGroupCheckout({
                        container: appContainer,
                        api,
                        storeHeaders,
                        regionId: region.id,
                        salesChannelId: salesChannel.id,
                        email: customerEmail,
                        offerIds: store.offers.map((offer) => offer.id),
                        quantities: QUANTITIES,
                    })
                    expect(orders).toHaveLength(1)

                    const {
                        data: [order],
                    } = await query.graph({
                        entity: "order",
                        filters: { id: orders[0].id },
                        fields: ["items.variant_id", "items.offer.id"],
                    })
                    const lines = (order as any).items
                        .map((item: any) => ({
                            variant_id: item.variant_id,
                            offer_id: item.offer?.id,
                        }))
                        .sort((a: any, b: any) => a.variant_id.localeCompare(b.variant_id))
                    expect(lines).toEqual(expected)
                }

                const { data: levels } = await query.graph({
                    entity: "inventory_level",
                    filters: {
                        inventory_item_id: store.offers.map(
                            (offer) => offer.inventory_items[0].id
                        ),
                        location_id: store.stockLocationId,
                    },
                    fields: ["inventory_item_id", "reserved_quantity"],
                })
                const reservedByItem = Object.fromEntries(
                    levels.map((level: any) => [
                        level.inventory_item_id,
                        Number(level.reserved_quantity),
                    ])
                )
                expect(reservedByItem).toEqual(
                    Object.fromEntries(
                        store.offers.map((offer, index) => [
                            offer.inventory_items[0].id,
                            QUANTITIES[index] * CHECKOUTS,
                        ])
                    )
                )
            })
        })
    },
})
