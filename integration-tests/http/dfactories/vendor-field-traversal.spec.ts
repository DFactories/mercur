import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
    IProductModuleService,
    IRegionModuleService,
    ISalesChannelModuleService,
    MedusaContainer,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { MercurModules } from "@mercurjs/types"

import { OFFER_PRODUCT_DETAIL_FIELDS } from "../../../packages/vendor/src/pages/offers/common/constants"
import { DEFAULT_FIELDS as PANEL_ORDER_FIELDS } from "../../../packages/vendor/src/pages/orders/[id]/constants"
import {
    adminHeaders,
    createAdminUser,
    generatePublishableKey,
    generateStoreHeaders,
} from "../../helpers/create-admin-user"
import { createCustomerUser } from "../../helpers/create-customer-user"
import { assignProductsToSeller } from "../../helpers/create-product"
import {
    completeSplitOrderGroupCheckout,
    seedSellerOfferWithShipping,
} from "../../helpers/split-order-checkout"

jest.setTimeout(240000)

const B_IBAN = "IR990000000000000000000099"
const A_IBAN = "IR110000000000000000000011"
// Store B's price on the variant both stores sell: nothing else in a body is this number.
const B_PRICE_ON_SHARED_VARIANT = 98765
// A buyer of store B alone, and a customer group of B's: neither is store A's.
const B_ONLY_EMAIL = "traversal-b-only@test.com"
const B_GROUP = "Traversal B regulars"

/**
 * What a store reads through `fields`, `order` and its own payments.
 *
 * Vendor routes hand the caller's `fields` straight to `query.graph`. On
 * Medusa 2.18 a query config's `allowed` list is inert (rbac_filter_fields is
 * off) and `req.disallowed` is never read, so nothing stopped a path that
 * starts at the store's own record from walking into another store:
 *
 *  - R2-31 / R2-02: a product, a buyer or a category is shared by every store
 *    that sells or serves it, so `sellers.payment_details` and
 *    `sellers.member_invites.token` reached other stores' bank details and
 *    invite tokens, from /vendor/sellers/me as well; a product's reviews and
 *    a buyer's customer groups name other stores' orders and buyers;
 *  - MHCH-1C: an offer's prices live on its variant's shared price set, so
 *    `variants.prices` read every store's prices of that variant;
 *  - R2-05 (#1800): an offer's `line_items` are buyers' cart lines, the order
 *    defaults returned the cart and its payment sessions' provider data;
 *  - MHCH-3: a store owning one order of a two-store checkout read and
 *    captured the payment that pays both.
 *
 * The store's own data must still come back: the store page reads its bank
 * details through these routes.
 */
medusaIntegrationTestRunner({
    testSuite: ({ getContainer, api, dbConnection }) => {
        describe("Vendor - a store's queries stay on its own data", () => {
            let appContainer: MedusaContainer
            let sellerA: any
            let sellerB: any
            let productId: string
            let customerId: string
            let orderA: string
            let orderB: string
            let cartId: string
            let sharedPaymentId: string
            let soloPaymentId: string
            let inviteToken: string
            let priceListId: string
            let bOnlyPaymentId: string
            let bOnlyCustomerId: string
            let bOnlyOrderId: string

            const query = () =>
                appContainer.resolve(ContainerRegistrationKeys.QUERY)

            const cartOf = async (orderId: string) => {
                const {
                    data: [order],
                } = await query().graph({
                    entity: "order",
                    filters: { id: orderId },
                    fields: ["id", "cart.id", "cart.payment_collection.payments.id"],
                })
                return (order as any).cart
            }

            const capturesOf = async (paymentId: string) => {
                const {
                    data: [payment],
                } = await query().graph({
                    entity: "payment",
                    filters: { id: paymentId },
                    fields: ["id", "captures.id"],
                })
                return (payment as any).captures
            }

            beforeAll(async () => {
                appContainer = getContainer()
                await createAdminUser(dbConnection, adminHeaders, appContainer)

                const buyer = await createCustomerUser(appContainer, {
                    email: "traversal-buyer@test.com",
                    first_name: "Traversal",
                    last_name: "Buyer",
                })
                customerId = buyer.customer.id
                const apiKey = await generatePublishableKey(appContainer)
                const storeHeaders = {
                    headers: {
                        ...generateStoreHeaders({ publishableKey: apiKey }).headers,
                        ...buyer.headers.headers,
                    },
                }

                const salesChannel = await appContainer
                    .resolve<ISalesChannelModuleService>(Modules.SALES_CHANNEL)
                    .createSalesChannels({ name: "Traversal Channel" })
                const region = await appContainer
                    .resolve<IRegionModuleService>(Modules.REGION)
                    .createRegions({
                        name: "Traversal Region",
                        currency_code: "usd",
                        countries: ["us"],
                    })
                await appContainer.resolve(ContainerRegistrationKeys.LINK).create({
                    [Modules.REGION]: { region_id: region.id },
                    [Modules.PAYMENT]: { payment_provider_id: "pp_system_default" },
                })

                sellerA = await seedSellerOfferWithShipping({
                    container: appContainer,
                    api,
                    salesChannelId: salesChannel.id,
                    email: "traversal-a@test.com",
                    name: "TraversalA",
                    stocked: 20,
                    offerPrice: 2500,
                })
                sellerB = await seedSellerOfferWithShipping({
                    container: appContainer,
                    api,
                    salesChannelId: salesChannel.id,
                    email: "traversal-b@test.com",
                    name: "TraversalB",
                    stocked: 20,
                    offerPrice: 4000,
                })

                // Store A's product is sold by both stores, and B prices its variant too.
                productId = sellerA.offer.product_id
                await assignProductsToSeller(appContainer, sellerA.sellerId, [productId])
                await assignProductsToSeller(appContainer, sellerB.sellerId, [productId])
                await api.post(
                    `/vendor/offers`,
                    {
                        sku: "TRAVERSAL-B-ON-A",
                        variant_id: sellerA.offer.variant_id,
                        shipping_profile_id: sellerB.offer.shipping_profile_id,
                        inventory_items: [{ title: "Traversal B stock", required_quantity: 1 }],
                        prices: [{ amount: B_PRICE_ON_SHARED_VARIANT, currency_code: "usd" }],
                    },
                    sellerB.headers
                )
                priceListId = (
                    await api.post(
                        `/vendor/price-lists`,
                        {
                            title: "Traversal sale",
                            description: "traversal",
                            type: "override",
                            status: "active",
                            prices: [
                                {
                                    variant_id: sellerA.offer.variant_id,
                                    currency_code: "usd",
                                    amount: 2222,
                                },
                            ],
                        },
                        sellerA.headers
                    )
                ).data.price_list.id

                await api.post(
                    `/vendor/sellers/${sellerB.sellerId}/payment-details`,
                    { holder_name: "Store B", iban: B_IBAN, account_number: "B-ACCOUNT" },
                    sellerB.headers
                )
                await api.post(
                    `/vendor/sellers/${sellerA.sellerId}/payment-details`,
                    { holder_name: "Store A", iban: A_IBAN },
                    sellerA.headers
                )
                const invite = await appContainer
                    .resolve<any>(MercurModules.SELLER)
                    .createMemberInvites({
                        seller_id: sellerB.sellerId,
                        phone: "+989120000099",
                        role_id: "role_traversal",
                    })
                inviteToken = invite.token

                const productModule = appContainer.resolve<IProductModuleService>(
                    Modules.PRODUCT
                )
                const category = await productModule.createProductCategories({
                    name: "Traversal Shared",
                    handle: "traversal-shared",
                    is_active: true,
                })
                await productModule.updateProducts(productId, {
                    category_ids: [category.id],
                })

                // One cart, both stores: the buyer becomes a customer of both, and
                // one payment pays both orders.
                const checkout = {
                    container: appContainer,
                    api,
                    storeHeaders,
                    regionId: region.id,
                    salesChannelId: salesChannel.id,
                    email: buyer.customer.email!,
                }
                const orders = await completeSplitOrderGroupCheckout({
                    ...checkout,
                    offerIds: [sellerA.offer.id, sellerB.offer.id],
                })
                const { data: links } = await query().graph({
                    entity: "order_seller",
                    filters: { order_id: orders.map((o) => o.id) },
                    fields: ["order_id", "seller_id"],
                })
                const orderOf = (seller: any) =>
                    (links as any[]).find((l) => l.seller_id === seller.sellerId)
                        .order_id as string
                orderA = orderOf(sellerA)
                orderB = orderOf(sellerB)
                const sharedCart = await cartOf(orderA)
                cartId = sharedCart.id
                sharedPaymentId = sharedCart.payment_collection.payments[0].id

                // A cart of store A alone: its payment is A's own.
                const [solo] = await completeSplitOrderGroupCheckout({
                    ...checkout,
                    offerIds: [sellerA.offer.id],
                })
                soloPaymentId = (await cartOf(solo.id)).payment_collection.payments[0].id

                // A buyer of B alone reviews the product both stores sell, so the
                // review names B's order and buyer; B also groups that buyer with
                // the shared one.
                const bOnly = await createCustomerUser(appContainer, {
                    email: B_ONLY_EMAIL,
                    first_name: "Traversal",
                    last_name: "BOnly",
                })
                const [bOnlyOrder] = await completeSplitOrderGroupCheckout({
                    ...checkout,
                    storeHeaders: {
                        headers: {
                            ...generateStoreHeaders({ publishableKey: apiKey }).headers,
                            ...bOnly.headers.headers,
                        },
                    },
                    email: B_ONLY_EMAIL,
                    offerIds: [sellerB.offer.id],
                })
                bOnlyPaymentId = (await cartOf(bOnlyOrder.id)).payment_collection.payments[0].id
                bOnlyCustomerId = bOnly.customer.id
                bOnlyOrderId = bOnlyOrder.id
                const review = await appContainer
                    .resolve<{
                        createReviews: (data: Record<string, unknown>) => Promise<{ id: string }>
                    }>(MercurModules.REVIEW)
                    .createReviews({ reference: "product", rating: 1, status: "published" })
                await appContainer.resolve(ContainerRegistrationKeys.LINK).create([
                    {
                        [Modules.PRODUCT]: { product_id: productId },
                        [MercurModules.REVIEW]: { review_id: review.id },
                    },
                    {
                        [Modules.ORDER]: { order_id: bOnlyOrder.id },
                        [MercurModules.REVIEW]: { review_id: review.id },
                    },
                    {
                        [Modules.CUSTOMER]: { customer_id: bOnly.customer.id },
                        [MercurModules.REVIEW]: { review_id: review.id },
                    },
                ])
                const group = (
                    await api.post(`/vendor/customer-groups`, { name: B_GROUP }, sellerB.headers)
                ).data.customer_group
                await api.post(
                    `/vendor/customer-groups/${group.id}/customers`,
                    { add: [customerId, bOnly.customer.id] },
                    sellerB.headers
                )
            })

            const get = (url: string, headers: any) =>
                api.get(url, headers).catch((e: any) => e.response)
            const post = (url: string, body: any, headers: any) =>
                api.post(url, body, headers).catch((e: any) => e.response)

            const text = (res: any) => JSON.stringify(res.data)

            const amountsIn = (node: any): number[] =>
                Array.isArray(node)
                    ? node.flatMap(amountsIn)
                    : node && typeof node === "object"
                      ? Object.entries(node).flatMap(([key, value]) =>
                            key === "amount" ? [Number(value)] : amountsIn(value)
                        )
                      : []

            describe("R2-31 / R2-02: another store's bank details and invite tokens", () => {
                it.each([
                    [
                        "a shared product",
                        () =>
                            `/vendor/products/${productId}?fields=id,sellers.id,sellers.payment_details.*,sellers.member_invites.token`,
                    ],
                    [
                        "a shared buyer",
                        () =>
                            `/vendor/customers/${customerId}?fields=id,sellers.id,sellers.payment_details.*,sellers.member_invites.token`,
                    ],
                    [
                        "a category",
                        () =>
                            `/vendor/product-categories?fields=id,products.id,products.sellers.payment_details.*,products.sellers.member_invites.token`,
                    ],
                    [
                        "the store's own record (/vendor/sellers/me)",
                        () =>
                            `/vendor/sellers/me?fields=id,products.id,products.sellers.payment_details.*,products.sellers.member_invites.token`,
                    ],
                    [
                        "a differently cased path",
                        () =>
                            `/vendor/Sellers/Me/?fields=id,products.id,products.sellers.payment_details.*`,
                    ],
                ])("are not reachable through %s", async (_name, url) => {
                    const res = await get(url(), sellerA.headers)

                    expect(text(res)).not.toContain(B_IBAN)
                    expect(text(res)).not.toContain(inviteToken)
                    expect(res.status).toEqual(400)
                })

                it("refuses a sort key that walks into another store", async () => {
                    const res = await get(
                        `/vendor/customers?order=sellers.payment_details.iban`,
                        sellerA.headers
                    )

                    expect(res.status).toEqual(400)
                })

                it("still returns the store's own bank details to its owner, as the store page asks", async () => {
                    const own = await get(
                        `/vendor/sellers/me?fields=+payment_details.*,+professional_details.*`,
                        sellerA.headers
                    )
                    expect(own.status).toEqual(200)
                    expect(own.data.seller.payment_details.iban).toEqual(A_IBAN)

                    const me = await get(
                        `/vendor/members/me?fields=+seller.*,+seller.address.*,+seller.payment_details.*,+seller.professional_details.*`,
                        sellerA.headers
                    )
                    expect(me.status).toEqual(200)
                    expect(me.data.seller_member.seller.payment_details.iban).toEqual(A_IBAN)

                    const byId = await get(
                        `/vendor/sellers/${sellerA.sellerId}?fields=+address.*,+payment_details.*,+professional_details.*`,
                        sellerA.headers
                    )
                    expect(byId.status).toEqual(200)
                    expect(byId.data.seller.payment_details.iban).toEqual(A_IBAN)
                })
            })

            describe("R2-31: another store's buyers and orders, through what stores share", () => {
                const leaks = (res: { data: unknown }) =>
                    [B_ONLY_EMAIL, B_GROUP, B_IBAN, inviteToken].filter((secret) =>
                        text(res).includes(secret)
                    )

                it.each([
                    [
                        "a shared product's reviews",
                        () =>
                            `/vendor/products/${productId}?fields=id,reviews.id,reviews.order.email,reviews.customer.email`,
                    ],
                    [
                        "a category's products' reviews",
                        () =>
                            `/vendor/product-categories?fields=id,products.reviews.order.email,products.reviews.customer.email`,
                    ],
                    [
                        "the buyer of the store's own order",
                        () =>
                            `/vendor/orders/${orderA}?fields=id,customer.groups.name,customer.groups.customers.email`,
                    ],
                ])("are refused through %s", async (_name, url) => {
                    const res = await get(url(), sellerA.headers)

                    expect(leaks(res)).toEqual([])
                    expect(res.status).toEqual(400)
                })

                // A link is also walkable through its pivot, `<alias>_link`, whose rows
                // name the records at both ends.
                it.each([
                    [
                        "a shared buyer's stores",
                        () => `/vendor/customers/${customerId}?fields=id,seller_link.seller_id`,
                        () => [sellerB.sellerId as string],
                    ],
                    [
                        "a shared product's stores",
                        () => `/vendor/products/${productId}?fields=id,seller_link.seller_id`,
                        () => [sellerB.sellerId as string],
                    ],
                    [
                        "a shared product's reviews",
                        () =>
                            `/vendor/products/${productId}?fields=id,reviews.customer_link.customer_id,reviews.order_link.order_id`,
                        () => [bOnlyCustomerId, bOnlyOrderId],
                    ],
                ])("are refused through the link pivot of %s", async (_name, url, foreignIds) => {
                    const res = await get(url(), sellerA.headers)

                    expect(foreignIds().filter((id) => text(res).includes(id))).toEqual([])
                    expect(res.status).toEqual(400)
                })

                it.each([
                    ["/vendor/products", () => `/vendor/products`],
                    ["/vendor/products/:id", () => `/vendor/products/${productId}`],
                    ["/vendor/products/:id/variants", () => `/vendor/products/${productId}/variants`],
                    ["/vendor/product-variants", () => `/vendor/product-variants`],
                    ["/vendor/product-categories", () => `/vendor/product-categories`],
                    ["/vendor/offers", () => `/vendor/offers`],
                    ["/vendor/customers", () => `/vendor/customers`],
                    ["/vendor/customers/:id", () => `/vendor/customers/${customerId}`],
                    ["/vendor/sellers/me", () => `/vendor/sellers/me`],
                ])("a plain read of %s returns nothing of another store's", async (_name, url) => {
                    const res = await get(url(), sellerA.headers)

                    expect(res.status).toEqual(200)
                    expect(leaks(res)).toEqual([])
                    expect(amountsIn(res.data)).not.toContain(B_PRICE_ON_SHARED_VARIANT)
                })

                it("the customer routes answer a buyer's groups with the store's own groups only", async () => {
                    const list = await get(
                        `/vendor/customers?fields=id,groups.name,groups.customers.email`,
                        sellerA.headers
                    )
                    expect(list.status).toEqual(200)
                    expect(leaks(list)).toEqual([])

                    const groupChange = await post(
                        `/vendor/customers/${customerId}/customer-groups`,
                        { add: [], remove: [] },
                        sellerA.headers
                    )
                    expect(groupChange.status).toEqual(200)
                    expect(leaks(groupChange)).toEqual([])

                    // pages/customers/[id]/customer-detail-page.tsx
                    const page = await get(
                        `/vendor/customers/${customerId}?fields=*groups, *groups.customers`,
                        sellerA.headers
                    )
                    expect(page.status).toEqual(200)
                    expect(page.data.customer.id).toEqual(customerId)
                    expect(leaks(page)).toEqual([])
                })

                it("a store's payment list shows neither the shared payment nor another store's", async () => {
                    const res = await get(`/vendor/payments`, sellerA.headers)

                    expect(text(res)).not.toContain(sharedPaymentId)
                    expect(text(res)).not.toContain(bOnlyPaymentId)
                })
            })

            describe("MHCH-1C: another store's prices on a shared variant", () => {
                it.each([
                    ["a product", () => `/vendor/products/${productId}?fields=id,+variants.prices.*`],
                    ["a differently cased path", () => `/vendor/Products/${productId}/?fields=id,+variants.prices.*`],
                    ["a product's variants", () => `/vendor/products/${productId}/variants?fields=id,prices.*`],
                    ["a category", () => `/vendor/product-categories?fields=id,products.variants.prices.*`],
                    ["an offer's variant", () => `/vendor/offers/${sellerA.offer.id}?fields=id,product_variant.prices.*`],
                    ["a price list's price set", () => `/vendor/price-lists/${priceListId}?fields=id,prices.price_set.prices.*`],
                    // The order reads keep only `items.variant.prices`, filtered to the line's offer.
                    ["an order line's offer variant", () => `/vendor/orders/${orderA}?fields=id,items.offer.product_variant.prices.amount`],
                    ["an order line's product", () => `/vendor/orders/${orderA}?fields=id,items.variant.product.variants.prices.amount`],
                    ["a variant's price-set link", () => `/vendor/products/${productId}?fields=id,variants.price_set_link.price_set.prices.amount`],
                ])("are not reachable through %s", async (_name, url) => {
                    const res = await get(url(), sellerA.headers)

                    expect(amountsIn(res.data)).not.toContain(B_PRICE_ON_SHARED_VARIANT)
                    expect(res.status).toEqual(400)
                })

                // `variants.offers` is no relation: the product routes fill it with the
                // store's own offers, and elsewhere it resolves to nothing.
                it.each([
                    ["a product", () => `/vendor/products/${productId}?fields=id,variants.id,variants.offers.prices.amount`, true],
                    ["the product list", () => `/vendor/products?fields=id,variants.id,variants.offers.prices.amount`, true],
                    ["the variant list", () => `/vendor/product-variants?fields=id,offers.prices.amount`, false],
                    ["a category", () => `/vendor/product-categories?fields=id,products.variants.offers.prices.amount`, false],
                ])("a variant's offers through %s are only the store's own", async (_name, url, ownShown) => {
                    const res = await get(url(), sellerA.headers)

                    expect(res.status).toEqual(200)
                    expect(amountsIn(res.data)).not.toContain(B_PRICE_ON_SHARED_VARIANT)
                    expect(amountsIn(res.data).includes(2500)).toBe(ownShown)
                })

                it("the offer page and the price list editor still load the store's own prices", async () => {
                    const offerPage = await get(
                        `/vendor/products/${productId}?fields=${OFFER_PRODUCT_DETAIL_FIELDS}`,
                        sellerA.headers
                    )
                    expect(offerPage.status).toEqual(200)
                    expect(amountsIn(offerPage.data)).toContain(2500)
                    expect(amountsIn(offerPage.data)).not.toContain(B_PRICE_ON_SHARED_VARIANT)

                    // use-price-list-edit-grid.tsx
                    const editor = await get(
                        `/vendor/price-lists/${priceListId}?fields=id,title,+prices.amount,+prices.currency_code,+prices.price_set.variant.id,+prices.price_rules.attribute,+prices.price_rules.value`,
                        sellerA.headers
                    )
                    expect(editor.status).toEqual(200)
                    expect(amountsIn(editor.data)).toEqual([2222])
                })

                it("the order page still loads, with only the store's own prices on its lines", async () => {
                    const res = await get(
                        `/vendor/orders/${orderA}?fields=${PANEL_ORDER_FIELDS}`,
                        sellerA.headers
                    )

                    expect(res.status).toEqual(200)
                    const prices = res.data.order.items.flatMap(
                        (item: any) => item.variant?.prices ?? []
                    )
                    expect(prices.map((p: any) => Number(p.amount))).not.toContain(
                        B_PRICE_ON_SHARED_VARIANT
                    )
                    expect(prices.map((p: any) => Number(p.amount))).toContain(2500)
                    expect(res.data.order.payment_status).toEqual("authorized")
                })
            })

            describe("R2-05: buyers' carts and payment provider data", () => {
                it("an offer's line items, which are buyers' cart lines, are refused", async () => {
                    const res = await get(
                        `/vendor/offers/${sellerA.offer.id}?fields=id,+line_items.cart_id,+line_items.cart.email`,
                        sellerA.headers
                    )

                    expect(text(res)).not.toContain(cartId)
                    expect(res.status).toEqual(400)
                })

                // A link is also walkable through its pivot, under `<alias>_link`.
                it.each([
                    ["an offer", () => `/vendor/offers/${sellerA.offer.id}?fields=id,line_item_link.line_item.*`],
                    ["an order line's offer", () => `/vendor/orders/${orderA}?fields=id,items.offer.line_item_link.line_item.*`],
                    ["an inventory item's offers", () => `/vendor/inventory-items?fields=id,offers.line_item_link.line_item.*`],
                ])("buyers' cart lines are refused through the link pivot of %s", async (_name, url) => {
                    const res = await get(url(), sellerA.headers)

                    expect(text(res)).not.toContain(cartId)
                    expect(res.status).toEqual(400)
                })

                it("the order group, which names the cart and every store's order, is refused", async () => {
                    const res = await get(
                        `/vendor/orders/${orderA}?fields=+order_group.*,+order_group.orders.id`,
                        sellerA.headers
                    )

                    expect(text(res)).not.toContain(cartId)
                    expect(text(res)).not.toContain(orderB)
                    expect(res.status).toEqual(400)
                })

                it("a buyer's orders with other stores are refused", async () => {
                    const res = await get(
                        `/vendor/customers/${customerId}?fields=id,orders.id`,
                        sellerA.headers
                    )

                    expect(text(res)).not.toContain(orderB)
                    expect(res.status).toEqual(400)
                })

                it("the order page shows the payment status but no payment provider data", async () => {
                    const res = await get(`/vendor/orders/${orderA}`, sellerA.headers)

                    expect(res.status).toEqual(200)
                    const [collection] = res.data.order.payment_collections
                    for (const session of collection.payment_sessions ?? []) {
                        expect(session).not.toHaveProperty("data")
                        expect(session).not.toHaveProperty("context")
                    }
                    for (const payment of collection.payments ?? []) {
                        expect(payment).not.toHaveProperty("data")
                    }
                    expect(collection.status).toBeDefined()
                    expect(res.data.order.payment_status).toEqual("authorized")
                    expect(res.data.order).not.toHaveProperty("cart")
                })

                it("an order action answers without the buyer's cart", async () => {
                    const res = await post(
                        `/vendor/orders/${orderA}/complete`,
                        {},
                        sellerA.headers
                    )

                    expect(text(res)).not.toContain(cartId)
                    expect(res.status).toEqual(200)
                    expect(res.data.order).not.toHaveProperty("cart")
                })

                it("a payment's provider data is not returned", async () => {
                    const res = await get(
                        `/vendor/payments/${soloPaymentId}?fields=+data,+payment_session.*,+payment_collection.payment_sessions.*`,
                        sellerA.headers
                    )

                    expect(res.status).toEqual(200)
                    expect(res.data.payment).not.toHaveProperty("data")
                    expect(res.data.payment.payment_session).not.toHaveProperty("data")
                    expect(res.data.payment.payment_session).not.toHaveProperty("context")
                    for (const session of res.data.payment.payment_collection.payment_sessions) {
                        expect(session).not.toHaveProperty("data")
                        expect(session).not.toHaveProperty("context")
                    }
                })
            })

            describe("MHCH-3: the payment of a two-store checkout", () => {
                it("is not shown to one of its stores", async () => {
                    const res = await get(`/vendor/payments/${sharedPaymentId}`, sellerA.headers)

                    expect(res.status).toEqual(400)
                    expect(res.data.message).toEqual(
                        `Payment with id: ${sharedPaymentId} is shared with other sellers' orders and can only be managed by the marketplace operator`
                    )
                })

                it("is not captured by one of its stores", async () => {
                    const res = await post(
                        `/vendor/payments/${sharedPaymentId}/capture`,
                        {},
                        sellerA.headers
                    )

                    expect(await capturesOf(sharedPaymentId)).toEqual([])
                    expect(res.status).toEqual(400)
                })

                it("a store still reads and captures a payment of its own orders alone", async () => {
                    expect((await get(`/vendor/payments/${soloPaymentId}`, sellerA.headers)).status).toEqual(200)
                    expect((await get(`/vendor/payments/${soloPaymentId}`, sellerB.headers)).status).toEqual(404)

                    const res = await post(
                        `/vendor/payments/${soloPaymentId}/capture`,
                        {},
                        sellerA.headers
                    )
                    expect(res.status).toEqual(200)
                    expect(await capturesOf(soloPaymentId)).toHaveLength(1)
                })
            })
        })
    },
})
