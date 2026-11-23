import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
    IRegionModuleService,
    ISalesChannelModuleService,
    MedusaContainer,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createCustomerUser } from "../../../helpers/create-customer-user"
import {
    generatePublishableKey,
    generateStoreHeaders,
} from "../../../helpers/create-admin-user"
import {
    completeSplitOrderCheckout,
    seedSellerOfferWithShipping,
} from "../../../helpers/split-order-checkout"

jest.setTimeout(120000)

/**
 * Issue #1419 — the storefront reads the same split orders through the stock
 * `/store/orders(/:id)` routes, which also missed the #1387 fix and reported
 * `not_paid` for a fully authorized checkout.
 */
medusaIntegrationTestRunner({
    testSuite: ({ getContainer, api }) => {
        describe("Store - Order payment status (cart payment collection)", () => {
            let appContainer: MedusaContainer
            let sellerSeed: any
            let storeHeaders: any
            let customerEmail: string
            let region: any
            let salesChannel: any

            beforeAll(async () => {
                appContainer = getContainer()
            })

            beforeEach(async () => {
                const customerResult = await createCustomerUser(appContainer, {
                    email: "storepaymentbuyer@test.com",
                    first_name: "Payment",
                    last_name: "Buyer",
                })
                customerEmail = customerResult.customer.email!
                const apiKey = await generatePublishableKey(appContainer)
                const baseStoreHeaders = generateStoreHeaders({
                    publishableKey: apiKey,
                })
                storeHeaders = {
                    headers: {
                        ...baseStoreHeaders.headers,
                        ...customerResult.headers.headers,
                    },
                }

                const salesChannelModule =
                    appContainer.resolve<ISalesChannelModuleService>(
                        Modules.SALES_CHANNEL
                    )
                salesChannel = await salesChannelModule.createSalesChannels({
                    name: "Store Payment Channel",
                })

                const regionModule = appContainer.resolve<IRegionModuleService>(
                    Modules.REGION
                )
                region = await regionModule.createRegions({
                    name: "Store Payment Region",
                    currency_code: "usd",
                    countries: ["us"],
                })

                const link = appContainer.resolve(ContainerRegistrationKeys.LINK)
                await link.create({
                    [Modules.REGION]: { region_id: region.id },
                    [Modules.PAYMENT]: {
                        payment_provider_id: "pp_system_default",
                    },
                })

                sellerSeed = await seedSellerOfferWithShipping({
                    container: appContainer,
                    api,
                    salesChannelId: salesChannel.id,
                    email: "store-payment-seller@test.com",
                    name: "StorePaymentS1",
                    stocked: 20,
                    offerPrice: 2500,
                })
            })

            const checkout = () =>
                completeSplitOrderCheckout({
                    container: appContainer,
                    api,
                    storeHeaders,
                    regionId: region.id,
                    salesChannelId: salesChannel.id,
                    offerId: sellerSeed.offer.id,
                    email: customerEmail,
                })

            it("GET /store/orders/:id surfaces the cart payment collection and an authorized payment_status", async () => {
                const order = await checkout()

                const { data } = await api.get(
                    `/store/orders/${order.id}`,
                    storeHeaders
                )

                expect(data.order.payment_collections).toHaveLength(1)
                expect(data.order.payment_collections[0].amount).toBeGreaterThan(
                    0
                )
                expect(["authorized", "captured"]).toContain(
                    data.order.payment_status
                )
                expect(data.order.cart).toBeUndefined()
            })

            it("GET /store/orders list surfaces payment_collections and payment_status", async () => {
                const order = await checkout()

                const { data } = await api.get(`/store/orders`, storeHeaders)

                const listed = data.orders.find((o: any) => o.id === order.id)
                expect(listed).toBeDefined()
                expect(listed.payment_collections).toHaveLength(1)
                expect(["authorized", "captured"]).toContain(
                    listed.payment_status
                )
                expect(listed.cart).toBeUndefined()
            })

            // The storefront reads what it placed from the complete answer,
            // which read each order's own (empty) collections only.
            it("POST /store/carts/:id/complete answers each order with the payment collection GET /store/orders/:id shows", async () => {
                const order = await checkout()
                const {
                    data: [orderCart],
                } = await appContainer
                    .resolve(ContainerRegistrationKeys.QUERY)
                    .graph({
                        entity: "order_cart",
                        fields: ["cart_id"],
                        filters: { order_id: order.id },
                    })

                // A placed cart completed again answers with its order group,
                // through the same code as the first time.
                const { data: completed } = await api.post(
                    `/store/carts/${orderCart.cart_id}/complete`,
                    {},
                    storeHeaders
                )
                const { data: retrieved } = await api.get(
                    `/store/orders/${order.id}`,
                    storeHeaders
                )

                const answered = completed.order_group.orders.find(
                    (o: any) => o.id === order.id
                )
                const summary = (collections: any[]) =>
                    collections.map((c: any) => [c.id, c.status])

                expect(answered.payment_collections).toHaveLength(1)
                expect(summary(answered.payment_collections)).toEqual(
                    summary(retrieved.order.payment_collections)
                )
                expect(answered.payment_status).toEqual("authorized")
                expect(answered.payment_status).toEqual(
                    retrieved.order.payment_status
                )
                expect(answered.cart).toBeUndefined()
            })
        })
    },
})
