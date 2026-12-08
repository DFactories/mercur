import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
    ICartModuleService,
    IPromotionModuleService,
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

jest.setTimeout(240000)

const ADDRESS = {
    first_name: "Scope",
    last_name: "Buyer",
    address_1: "123 Main St",
    city: "New York",
    country_code: "us",
    postal_code: "10001",
}

/**
 * GHSA-w4vq-6jvh-cfpg. A store's promotion kept to the store's own lines only
 * where the store's promo-code route applied it. Every other cart change (a
 * new line, a quantity, an address, a shipping method) reruns Medusa's
 * promotion refresh, which spread it over every store's lines, and an
 * automatic promotion only ever went through that refresh. The split checkout
 * copied each line's adjustments into its store's order, so another store's
 * order was discounted and its payout cut.
 *
 * Store A sells at 2000, store B at 3000, each with a 500 shipping option.
 */
medusaIntegrationTestRunner({
    testSuite: ({ getContainer, api }) => {
        describe("A store's promotion in a cart shared with another store", () => {
            let appContainer: MedusaContainer
            let storeHeaders: any
            let customerEmail: string
            let region: any
            let salesChannel: any
            let storeA: any
            let storeB: any

            beforeAll(async () => {
                appContainer = getContainer()
            })

            beforeEach(async () => {
                const customer = await createCustomerUser(appContainer, {
                    email: "promo-scope-buyer@test.com",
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
                    .createSalesChannels({ name: "Promo Scope Channel" })
                region = await appContainer
                    .resolve<IRegionModuleService>(Modules.REGION)
                    .createRegions({
                        name: "Promo Scope Region",
                        currency_code: "usd",
                        countries: ["us"],
                    })
                await appContainer.resolve(ContainerRegistrationKeys.LINK).create({
                    [Modules.REGION]: { region_id: region.id },
                    [Modules.PAYMENT]: { payment_provider_id: "pp_system_default" },
                })
                const seed = (name: string, offerPrice: number) =>
                    seedSellerOfferWithShipping({
                        container: appContainer,
                        api,
                        salesChannelId: salesChannel.id,
                        email: `${name.toLowerCase()}@test.com`,
                        name,
                        stocked: 20,
                        offerPrice,
                    })
                storeA = await seed("PromoScopeA", 2000)
                storeB = await seed("PromoScopeB", 3000)
            })

            // No target rules: the promotion module computes it for every line
            // or shipping method of the cart, whichever store sells it.
            const createPromotion = async (
                code: string,
                targetType: "items" | "shipping_methods",
                value: number,
                isAutomatic: boolean
            ) =>
                (
                    await api.post(
                        `/vendor/promotions`,
                        {
                            code,
                            type: "standard",
                            status: "active",
                            is_automatic: isAutomatic,
                            application_method: {
                                type: "percentage",
                                target_type: targetType,
                                allocation: "each",
                                value,
                                max_quantity: 1,
                            },
                        },
                        storeA.headers
                    )
                ).data.promotion

            const createCart = async () =>
                (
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

            const addLine = (cartId: string, offerId: string) =>
                api.post(
                    `/store/carts/${cartId}/line-items`,
                    { offer_id: offerId, quantity: 1 },
                    storeHeaders
                )

            const getCart = async (cartId: string) =>
                (await api.get(`/store/carts/${cartId}`, storeHeaders)).data.cart

            const lineOf = (cart: any, store: any) =>
                cart.items.find((item: any) => item.metadata?.offer_id === store.offer.id)

            const sumOf = (adjustments?: any[]) =>
                (adjustments ?? []).reduce((acc, a) => acc + Number(a.amount), 0)

            const itemDiscounts = async (cartId: string) => {
                const cart = await getCart(cartId)
                return {
                    storeA: sumOf(lineOf(cart, storeA)?.adjustments),
                    storeB: sumOf(lineOf(cart, storeB)?.adjustments),
                    cart: Number(cart.discount_total),
                }
            }

            // Sets the buyer's address and both stores' carriage, each a cart
            // refresh, and reads what each line and method is discounted by.
            const shipToBoth = async (cartId: string) => {
                await api.post(
                    `/store/carts/${cartId}`,
                    {
                        email: customerEmail,
                        shipping_address: ADDRESS,
                        billing_address: ADDRESS,
                    },
                    storeHeaders
                )
                const options = (
                    await api.get(`/store/shipping-options?cart_id=${cartId}`, storeHeaders)
                ).data.shipping_options as Record<string, any[]>
                for (const store of [storeA, storeB]) {
                    await api.post(
                        `/store/carts/${cartId}/shipping-methods`,
                        { option_id: options[store.sellerId][0].id },
                        storeHeaders
                    )
                }

                const cart = await getCart(cartId)
                const methodOf = (store: any) =>
                    cart.shipping_methods.find(
                        (method: any) =>
                            method.shipping_option_id === options[store.sellerId][0].id
                    )
                return {
                    priced: {
                        lineA: sumOf(lineOf(cart, storeA).adjustments),
                        lineB: sumOf(lineOf(cart, storeB).adjustments),
                        shippingA: sumOf(methodOf(storeA).adjustments),
                        shippingB: sumOf(methodOf(storeB).adjustments),
                    },
                    lineB: lineOf(cart, storeB),
                    methodB: methodOf(storeB),
                }
            }

            // Pays and completes the cart; reads the promotions each store's
            // order is discounted by.
            const placeOrders = async (cartId: string) => {
                const paymentCollection = (
                    await api.post(
                        `/store/payment-collections`,
                        { cart_id: cartId },
                        storeHeaders
                    )
                ).data.payment_collection
                await api.post(
                    `/store/payment-collections/${paymentCollection.id}/payment-sessions`,
                    { provider_id: "pp_system_default" },
                    storeHeaders
                )
                const completed = await api.post(
                    `/store/carts/${cartId}/complete`,
                    {},
                    storeHeaders
                )
                expect(completed.data.type).toEqual("order_group")

                const query = appContainer.resolve(ContainerRegistrationKeys.QUERY)
                const { data: groups } = await query.graph({
                    entity: "order_group",
                    filters: { id: completed.data.order_group.id },
                    fields: ["orders.id"],
                })
                const { data: orders } = await query.graph({
                    entity: "order",
                    filters: { id: (groups[0] as any).orders.map((o: any) => o.id) },
                    fields: [
                        "seller.id",
                        "items.adjustments.promotion_id",
                        "shipping_methods.adjustments.promotion_id",
                    ],
                })
                return (store: any) => {
                    const order = orders.find((o: any) => o.seller?.id === store.sellerId) as any
                    return {
                        items: order.items.flatMap((item: any) =>
                            (item.adjustments ?? []).map((a: any) => a.promotion_id)
                        ),
                        shipping: order.shipping_methods.flatMap((method: any) =>
                            (method.adjustments ?? []).map((a: any) => a.promotion_id)
                        ),
                    }
                }
            }

            it("keeps store A's automatic promotion off store B's line through every cart change", async () => {
                await createPromotion("SCOPEAUTO", "items", 10, true)
                const cart = await createCart()

                // The refresh that adds a line runs before the line's offer link
                // exists; the store's own line is still discounted right away.
                await addLine(cart.id, storeA.offer.id)
                expect(await itemDiscounts(cart.id)).toEqual({ storeA: 200, storeB: 0, cart: 200 })

                await addLine(cart.id, storeB.offer.id)
                expect(await itemDiscounts(cart.id)).toEqual({ storeA: 200, storeB: 0, cart: 200 })

                const lineB = lineOf(await getCart(cart.id), storeB)
                await api.post(
                    `/store/carts/${cart.id}/line-items/${lineB.id}`,
                    { quantity: 2 },
                    storeHeaders
                )
                expect(await itemDiscounts(cart.id)).toEqual({ storeA: 200, storeB: 0, cart: 200 })

                await api.post(
                    `/store/carts/${cart.id}`,
                    { shipping_address: ADDRESS },
                    storeHeaders
                )
                expect(await itemDiscounts(cart.id)).toEqual({ storeA: 200, storeB: 0, cart: 200 })
            })

            it("keeps the scope of a code store A applied after a later cart change", async () => {
                await createPromotion("SCOPECODE", "items", 10, false)
                const cart = await createCart()
                await addLine(cart.id, storeA.offer.id)
                await addLine(cart.id, storeB.offer.id)

                await api.post(
                    `/store/carts/${cart.id}/promotions`,
                    { promo_codes: ["SCOPECODE"] },
                    storeHeaders
                )
                expect(await itemDiscounts(cart.id)).toEqual({ storeA: 200, storeB: 0, cart: 200 })

                const lineB = lineOf(await getCart(cart.id), storeB)
                await api.post(
                    `/store/carts/${cart.id}/line-items/${lineB.id}`,
                    { quantity: 2 },
                    storeHeaders
                )
                expect(await itemDiscounts(cart.id)).toEqual({ storeA: 200, storeB: 0, cart: 200 })

                await api.post(
                    `/store/carts/${cart.id}`,
                    { shipping_address: ADDRESS },
                    storeHeaders
                )
                expect(await itemDiscounts(cart.id)).toEqual({ storeA: 200, storeB: 0, cart: 200 })
            })

            it("gives each store's split order its own store's adjustments only", async () => {
                const itemPromotion = await createPromotion("SCOPEITEM", "items", 10, true)
                const shippingPromotion = await createPromotion(
                    "SCOPESHIP",
                    "shipping_methods",
                    50,
                    true
                )
                const cart = await createCart()
                await addLine(cart.id, storeA.offer.id)
                await addLine(cart.id, storeB.offer.id)
                const { priced, lineB, methodB } = await shipToBoth(cart.id)
                expect(priced).toEqual({ lineA: 200, lineB: 0, shippingA: 250, shippingB: 0 })

                // A cart priced before this fix still carries store A's
                // adjustments on store B's line and shipping, and nothing
                // reprices it on the way to payment.
                const cartModule = appContainer.resolve<ICartModuleService>(Modules.CART)
                await cartModule.addLineItemAdjustments(cart.id, [
                    {
                        item_id: lineB.id,
                        code: itemPromotion.code,
                        amount: 300,
                        promotion_id: itemPromotion.id,
                    },
                ])
                await cartModule.addShippingMethodAdjustments(cart.id, [
                    {
                        shipping_method_id: methodB.id,
                        code: shippingPromotion.code,
                        amount: 250,
                        promotion_id: shippingPromotion.id,
                    },
                ])

                const promotionsOf = await placeOrders(cart.id)
                expect(promotionsOf(storeA)).toEqual({
                    items: [itemPromotion.id],
                    shipping: [shippingPromotion.id],
                })
                expect(promotionsOf(storeB)).toEqual({ items: [], shipping: [] })
            })

            it("still lets a platform promotion discount every store's line and order", async () => {
                const platform = await appContainer
                    .resolve<IPromotionModuleService>(Modules.PROMOTION)
                    .createPromotions({
                        code: "SCOPEPLATFORM",
                        type: "standard",
                        status: "active",
                        is_automatic: true,
                        application_method: {
                            type: "percentage",
                            target_type: "items",
                            allocation: "each",
                            value: 10,
                            max_quantity: 1,
                        },
                    })
                const cart = await createCart()
                await addLine(cart.id, storeA.offer.id)
                await addLine(cart.id, storeB.offer.id)
                const { priced } = await shipToBoth(cart.id)
                expect(priced).toEqual({ lineA: 200, lineB: 300, shippingA: 0, shippingB: 0 })

                const promotionsOf = await placeOrders(cart.id)
                expect(promotionsOf(storeA)).toEqual({ items: [platform.id], shipping: [] })
                expect(promotionsOf(storeB)).toEqual({ items: [platform.id], shipping: [] })
            })
        })
    },
})
