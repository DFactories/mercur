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
    completeSplitOrderCheckout,
    seedSellerOfferWithShipping,
} from "../../helpers/split-order-checkout"
import { DEFAULT_FIELDS as ORDER_DETAIL_FIELDS } from "../../../packages/vendor/src/pages/orders/[id]/constants"

jest.setTimeout(240000)

// packages/vendor/src/pages/orders/[id]/{allocate-items,fulfillment,returns/create}/index.tsx
const ALLOCATE_FIELDS =
    "currency_code,items.*,items.variant.*,items.variant.product.title,items.offer.*,items.offer.inventory_item_link.*,items.offer.inventory_item_link.required_quantity,items.offer.inventory_item_link.inventory_item.*,items.offer.inventory_item_link.inventory_item.location_levels.*,shipping_address.*"
const FULFILLMENT_FIELDS =
    "currency_code,items.*,items.variant.*,items.variant.product.shipping_profile.id,items.offer.shipping_profile_id,items.offer.inventory_item_link.*,items.offer.inventory_item_link.inventory_item.location_levels.*,shipping_address.*,shipping_methods.shipping_option_id,no_notification"
const RETURN_CREATE_FIELDS =
    "currency_code,total,items.*,items.variant.*,items.offer.*,items.offer.inventory_item_link.*,items.offer.inventory_item_link.required_quantity,items.offer.inventory_item_link.inventory_item.*,items.offer.inventory_item_link.inventory_item.location_levels.*"

const REQUIRED_QUANTITY = 3

/**
 * An offer's required quantity (how many units of an inventory item one sold
 * unit takes) is what a store allocates and fulfils an order line by. Since
 * 2.5.0 a vendor route drops, with a 200, every relation its query config
 * does not list, so a route that stops listing the offer's inventory link
 * answers without the quantity and nothing fails.
 */
medusaIntegrationTestRunner({
    testSuite: ({ getContainer, api }) => {
        describe("Vendor - an offer's required quantity is readable where a store works with stock", () => {
            let appContainer: MedusaContainer
            let store: Awaited<ReturnType<typeof seedSellerOfferWithShipping>>
            let otherStore: Awaited<ReturnType<typeof seedSellerOfferWithShipping>>
            let itemId: string
            let orderId: string

            beforeAll(async () => {
                appContainer = getContainer()
            })

            beforeEach(async () => {
                const customer = await createCustomerUser(appContainer, {
                    email: "required-quantity-buyer@test.com",
                })
                const storeHeaders = {
                    headers: {
                        ...generateStoreHeaders({
                            publishableKey: await generatePublishableKey(appContainer),
                        }).headers,
                        ...customer.headers.headers,
                    },
                }
                const salesChannel = await appContainer
                    .resolve<ISalesChannelModuleService>(Modules.SALES_CHANNEL)
                    .createSalesChannels({ name: "Required Quantity Channel" })
                const region = await appContainer
                    .resolve<IRegionModuleService>(Modules.REGION)
                    .createRegions({
                        name: "Required Quantity Region",
                        currency_code: "usd",
                        countries: ["us"],
                    })
                await appContainer.resolve(ContainerRegistrationKeys.LINK).create({
                    [Modules.REGION]: { region_id: region.id },
                    [Modules.PAYMENT]: { payment_provider_id: "pp_system_default" },
                })

                store = await seedSellerOfferWithShipping({
                    container: appContainer,
                    api,
                    salesChannelId: salesChannel.id,
                    email: "required-quantity-store@test.com",
                    name: "RequiredQuantity",
                    stocked: 30,
                    offerPrice: 1000,
                })
                otherStore = await seedSellerOfferWithShipping({
                    container: appContainer,
                    api,
                    salesChannelId: salesChannel.id,
                    email: "required-quantity-other@test.com",
                    name: "OtherStore",
                    stocked: 30,
                    offerPrice: 1000,
                })

                itemId = store.offer.inventory_items[0].id
                await api.post(
                    `/vendor/offers/${store.offer.id}/inventory-items/batch`,
                    {
                        update: [
                            {
                                inventory_item_id: itemId,
                                required_quantity: REQUIRED_QUANTITY,
                            },
                        ],
                    },
                    store.headers
                )

                const order = await completeSplitOrderCheckout({
                    container: appContainer,
                    api,
                    storeHeaders,
                    regionId: region.id,
                    salesChannelId: salesChannel.id,
                    email: customer.customer.email!,
                    offerId: store.offer.id,
                })
                orderId = order.id
            })

            const linksOf = (item: {
                offers?: { inventory_item_link?: { required_quantity: number }[] }[]
            }) =>
                (item.offers ?? []).flatMap((offer) =>
                    (offer.inventory_item_link ?? []).map((link) => link.required_quantity)
                )

            it("GET /vendor/inventory-items returns it through the item's offers, for the store's own items only", async () => {
                const res = await api.get(
                    `/vendor/inventory-items?fields=id,offers.inventory_item_link.required_quantity`,
                    store.headers
                )

                expect(res.status).toEqual(200)
                expect(res.data.inventory_items.map((item: { id: string }) => item.id)).toEqual([
                    itemId,
                ])
                expect(linksOf(res.data.inventory_items[0])).toEqual([REQUIRED_QUANTITY])

                const other = await api.get(
                    `/vendor/inventory-items?fields=id,offers.inventory_item_link.required_quantity`,
                    otherStore.headers
                )
                expect(other.data.inventory_items.flatMap(linksOf)).toEqual([1])
            })

            it("GET /vendor/inventory-items/:id returns it through the item's offers", async () => {
                const res = await api.get(
                    `/vendor/inventory-items/${itemId}?fields=id,offers.inventory_item_link.required_quantity`,
                    store.headers
                )

                expect(res.status).toEqual(200)
                expect(linksOf(res.data.inventory_item)).toEqual([REQUIRED_QUANTITY])
            })

            it("the link opens nothing past the required quantity", async () => {
                const res = await api.get(
                    `/vendor/inventory-items/${itemId}?fields=id,offers.inventory_item_link.required_quantity,offers.inventory_item_link.inventory_item.location_levels.stocked_quantity`,
                    store.headers
                )

                expect(res.status).toEqual(200)
                expect(res.data.inventory_item.offers[0].inventory_item_link).toEqual([
                    expect.not.objectContaining({ inventory_item: expect.anything() }),
                ])
            })

            it.each([
                ["order page", ORDER_DETAIL_FIELDS],
                ["allocate items form", ALLOCATE_FIELDS],
                ["fulfillment form", FULFILLMENT_FIELDS],
                ["return form", RETURN_CREATE_FIELDS],
            ])("GET /vendor/orders/:id returns it on each line for the panel's %s", async (_name, fields) => {
                const res = await api.get(
                    `/vendor/orders/${orderId}?fields=${encodeURIComponent(fields)}`,
                    store.headers
                )

                expect(res.status).toEqual(200)
                expect(
                    res.data.order.items.map(
                        (item: {
                            offer?: { inventory_item_link?: { required_quantity: number }[] }
                        }) => item.offer?.inventory_item_link?.[0]?.required_quantity
                    )
                ).toEqual([REQUIRED_QUANTITY])
            })
        })
    },
})
