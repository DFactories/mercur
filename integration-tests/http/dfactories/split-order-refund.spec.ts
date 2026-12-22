import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
    IRegionModuleService,
    ISalesChannelModuleService,
    MedusaContainer,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { createCustomerUser } from "../../helpers/create-customer-user"
import {
    adminHeaders,
    createAdminUser,
    generatePublishableKey,
    generateStoreHeaders,
} from "../../helpers/create-admin-user"
import { createRestrictedAdmin } from "../../helpers/create-restricted-admin"
import {
    completeSplitOrderGroupCheckout,
    seedSellerOfferWithShipping,
} from "../../helpers/split-order-checkout"

jest.setTimeout(180000)

// Offer price + 500 shipping.
const SELLER_A_TOTAL = 3000
const SELLER_B_TOTAL = 4500

/**
 * With `split_order_payments` off the orders of a cart keep sharing its one
 * payment, which is linked to the cart and to no order, and the project books
 * the capture on each order itself. Medusa's refund found the order only
 * through the order↔payment_collection link, so no order of such a cart could
 * be refunded: «LinkOrderPaymentCollection payment_collection_id not found»,
 * from the seller's refund and the operator's alike.
 *
 * Refunds are the operator's (owner's decision, 2026-11-23): a store gets no
 * refund at all.
 */
medusaIntegrationTestRunner({
    env: { MEDUSA_FF_SPLIT_ORDER_PAYMENTS: "false" },
    testSuite: ({ getContainer, api, dbConnection }) => {
        describe("Refunding an order of a cart whose payment is not split", () => {
            let appContainer: MedusaContainer
            let sellerA: any
            let sellerB: any
            let storeHeaders: any
            let customerEmail: string
            let region: any
            let salesChannel: any

            beforeAll(async () => {
                appContainer = getContainer()
            })

            beforeEach(async () => {
                await createAdminUser(dbConnection, adminHeaders, appContainer)

                const customerResult = await createCustomerUser(appContainer, {
                    email: "split-refund-buyer@test.com",
                    first_name: "Split",
                    last_name: "Buyer",
                })
                customerEmail = customerResult.customer.email!
                const apiKey = await generatePublishableKey(appContainer)
                storeHeaders = {
                    headers: {
                        ...generateStoreHeaders({ publishableKey: apiKey })
                            .headers,
                        ...customerResult.headers.headers,
                    },
                }

                salesChannel = await appContainer
                    .resolve<ISalesChannelModuleService>(Modules.SALES_CHANNEL)
                    .createSalesChannels({ name: "Split Refund Channel" })
                region = await appContainer
                    .resolve<IRegionModuleService>(Modules.REGION)
                    .createRegions({
                        name: "Split Refund Region",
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
                    email: "split-refund-a@test.com",
                    name: "SplitRefundA",
                    stocked: 20,
                    offerPrice: 2500,
                })
                sellerB = await seedSellerOfferWithShipping({
                    container: appContainer,
                    api,
                    salesChannelId: salesChannel.id,
                    email: "split-refund-b@test.com",
                    name: "SplitRefundB",
                    stocked: 20,
                    offerPrice: 4000,
                })
            })

            const query = () =>
                appContainer.resolve(ContainerRegistrationKeys.QUERY)

            const getOrder = async (orderId: string) => {
                const {
                    data: [order],
                } = await query().graph({
                    entity: "order",
                    filters: { id: orderId },
                    fields: [
                        "id",
                        "currency_code",
                        "summary",
                        "transactions.reference",
                        "transactions.amount",
                        "credit_lines.amount",
                        "payment_collections.id",
                        "cart.payment_collection.payments.id",
                        "cart.payment_collection.payments.captures.id",
                        "cart.payment_collection.payments.refunds.amount",
                    ],
                })
                return order as any
            }

            const cartPayment = async (orderId: string) =>
                (await getOrder(orderId)).cart.payment_collection.payments[0]

            const refundsOf = (order: any) =>
                order.transactions
                    .filter((t: any) => t.reference === "refund")
                    .map((t: any) => Number(t.amount))

            const checkout = async (offerIds: string[]) => {
                const orders = await completeSplitOrderGroupCheckout({
                    container: appContainer,
                    api,
                    storeHeaders,
                    regionId: region.id,
                    salesChannelId: salesChannel.id,
                    offerIds,
                    email: customerEmail,
                })
                const { data: links } = await query().graph({
                    entity: "order_seller",
                    filters: { order_id: orders.map((o) => o.id) },
                    fields: ["order_id", "seller_id"],
                })
                const orderOf = (seller: any) =>
                    links.find((l: any) => l.seller_id === seller.sellerId)
                        ?.order_id as string

                // Captured, then booked on every order for what it owes, the
                // way a project with the split off does it.
                const payment = await cartPayment(orders[0].id)
                await api.post(
                    `/admin/payments/${payment.id}/capture`,
                    {},
                    adminHeaders
                )
                const captureId = (await cartPayment(orders[0].id)).captures[0].id
                for (const { id } of orders) {
                    const order = await getOrder(id)
                    expect(order.payment_collections).toEqual([])
                    await appContainer.resolve(Modules.ORDER).addOrderTransactions({
                        order_id: id,
                        amount: Number(order.summary.pending_difference),
                        currency_code: order.currency_code,
                        reference: "capture",
                        reference_id: captureId,
                    })
                }

                return { paymentId: payment.id as string, orderOf }
            }

            const refund = (
                paymentId: string,
                body: Record<string, unknown>,
                headers: any
            ) =>
                api
                    .post(`/admin/payments/${paymentId}/refund`, body, headers)
                    .catch((e: any) => e.response)

            // Refunds are the operator's alone (owner's decision 11, 2026-11-23):
            // no seat of a store, its owner included, has a refund route.
            it("gives a store no refund of its own order, not even its owner", async () => {
                const { paymentId, orderOf } = await checkout([sellerA.offer.id])

                const refused = await api
                    .post(
                        `/vendor/payments/${paymentId}/refund`,
                        { amount: 1000 },
                        sellerA.headers
                    )
                    .catch((e: any) => e.response)

                expect(refused.status).toEqual(404)
                expect(refundsOf(await getOrder(orderOf(sellerA)))).toEqual([])
                expect((await cartPayment(orderOf(sellerA))).refunds).toEqual([])
            })

            it("refunds the order of a one-seller cart, booked once on it", async () => {
                const { paymentId, orderOf } = await checkout([sellerA.offer.id])
                const orderA = orderOf(sellerA)

                expect(
                    (await refund(paymentId, { amount: 1000, order_id: orderA }, adminHeaders))
                        .status
                ).toEqual(200)
                // No amount: what the order was paid and has not been refunded.
                expect(
                    (await refund(paymentId, { order_id: orderA }, adminHeaders)).status
                ).toEqual(200)

                const a = await getOrder(orderA)
                expect(refundsOf(a)).toEqual([-1000, -2000])
                expect(Number(a.summary.refunded_total)).toEqual(SELLER_A_TOTAL)
                expect(Number(a.summary.pending_difference)).toEqual(0)
                // Medusa's refund writes a credit line for what it paid back.
                expect(
                    a.credit_lines
                        .map((c: any) => Number(c.amount))
                        .sort((x: number, y: number) => x - y)
                ).toEqual([1000, 2000])

                const again = await refund(
                    paymentId,
                    { amount: 1, order_id: orderA },
                    adminHeaders
                )
                expect(again.status).toEqual(400)
                expect(again.data.message).toEqual(
                    `Order ${orderA} has no payment left to refund`
                )
            })

            it("lets an operator refund the order the order page names", async () => {
                const { paymentId, orderOf } = await checkout([sellerA.offer.id])

                const response = await refund(
                    paymentId,
                    { amount: 1200, order_id: orderOf(sellerA) },
                    adminHeaders
                )

                expect(response.status).toEqual(200)
                expect(refundsOf(await getOrder(orderOf(sellerA)))).toEqual([-1200])
            })

            it("refunds each order of a two-seller cart on its own, up to what it was paid", async () => {
                const { paymentId, orderOf } = await checkout([
                    sellerA.offer.id,
                    sellerB.offer.id,
                ])
                const orderA = orderOf(sellerA)
                const orderB = orderOf(sellerB)

                // The payment holds both orders' money; A's refund is A's share.
                const tooMuch = await refund(
                    paymentId,
                    { amount: SELLER_A_TOTAL + 1, order_id: orderA },
                    adminHeaders
                )
                expect(tooMuch.status).toEqual(400)
                expect(tooMuch.data.message).toEqual(
                    `Cannot refund more than order ${orderA} was paid: ${SELLER_A_TOTAL} is left to refund`
                )

                expect(
                    (await refund(paymentId, { order_id: orderA }, adminHeaders)).status
                ).toEqual(200)
                expect(
                    (await refund(paymentId, { amount: 1500, order_id: orderB }, adminHeaders))
                        .status
                ).toEqual(200)
                expect(
                    (await refund(paymentId, { amount: 500, order_id: orderB }, adminHeaders))
                        .status
                ).toEqual(200)

                expect(refundsOf(await getOrder(orderA))).toEqual([-SELLER_A_TOTAL])
                expect(refundsOf(await getOrder(orderB))).toEqual([-1500, -500])
                expect(
                    (await cartPayment(orderA)).refunds
                        .map((r: any) => Number(r.amount))
                        .sort((x: number, y: number) => x - y)
                ).toEqual([500, 1500, SELLER_A_TOTAL])
                expect(SELLER_B_TOTAL - 2000).toBeGreaterThan(0)
            })

            it("shows each store what its own order was paid and refunded, and no debt", async () => {
                const { paymentId, orderOf } = await checkout([
                    sellerA.offer.id,
                    sellerB.offer.id,
                ])
                const shown = async (seller: any) => {
                    const { order } = (
                        await api.get(
                            `/vendor/orders/${orderOf(seller)}`,
                            seller.headers
                        )
                    ).data
                    const { orders } = (
                        await api.get(`/vendor/orders`, seller.headers)
                    ).data
                    const read = (o: any) => {
                        const [collection] = o.payment_collections
                        const [payment] = collection.payments
                        return {
                            total: o.total,
                            captured: collection.captured_amount,
                            refunded: collection.refunded_amount,
                            payment: payment.amount,
                            refunds: payment.refunds.map((r: any) => r.amount),
                            transactions: o.transactions,
                        }
                    }
                    expect(read(orders[0])).toEqual(read(order))
                    return read(order)
                }

                await refund(
                    paymentId,
                    { order_id: orderOf(sellerA) },
                    adminHeaders
                )
                await refund(
                    paymentId,
                    { amount: 1500, order_id: orderOf(sellerB) },
                    adminHeaders
                )

                expect(await shown(sellerA)).toEqual({
                    total: 0,
                    captured: SELLER_A_TOTAL,
                    refunded: SELLER_A_TOTAL,
                    payment: SELLER_A_TOTAL,
                    refunds: [SELLER_A_TOTAL],
                    transactions: undefined,
                })
                expect(await shown(sellerB)).toEqual({
                    total: SELLER_B_TOTAL - 1500,
                    captured: SELLER_B_TOTAL,
                    refunded: 1500,
                    payment: SELLER_B_TOTAL,
                    refunds: [1500],
                    transactions: undefined,
                })
            })

            it("refuses a refund of the cart's payment that names no order, or an order it does not pay", async () => {
                const { paymentId, orderOf } = await checkout([
                    sellerA.offer.id,
                    sellerB.offer.id,
                ])
                const other = await checkout([sellerB.offer.id])

                const unnamed = await refund(paymentId, { amount: 100 }, adminHeaders)
                expect(unnamed.status).toEqual(404)
                expect(unnamed.data.message).toEqual(
                    `Payment ${paymentId} is not linked to an order: name the order the refund is for`
                )

                const foreign = await refund(
                    paymentId,
                    { amount: 100, order_id: other.orderOf(sellerB) },
                    adminHeaders
                )
                expect(foreign.status).toEqual(404)
                expect(foreign.data.message).toEqual(
                    `Payment ${paymentId} does not pay order ${other.orderOf(sellerB)}`
                )

                const order = await getOrder(orderOf(sellerA))
                expect(order.cart.payment_collection.payments[0].refunds).toEqual([])
            })

            // The cancel of such an order refunds nothing, so the refund comes
            // after it. Medusa's refund wrote a credit line, an order change,
            // after the money had moved, and a canceled order refuses one: the
            // buyer was paid back, the answer was 400 and nothing was booked, so
            // every retry paid back again, the other seller's share included.
            it("refunds an order canceled after its capture once, on that order alone", async () => {
                const one = await checkout([sellerA.offer.id])
                const a1 = one.orderOf(sellerA)
                expect(
                    (await api.post(`/vendor/orders/${a1}/cancel`, {}, sellerA.headers)).status
                ).toEqual(200)
                const canceled = (await getOrder(a1)).credit_lines
                expect(
                    (await refund(one.paymentId, { order_id: a1 }, adminHeaders)).status
                ).toEqual(200)
                expect(refundsOf(await getOrder(a1))).toEqual([-SELLER_A_TOTAL])
                // A canceled order takes no change: the refund adds no credit
                // line to what the cancel left.
                expect((await getOrder(a1)).credit_lines).toEqual(canceled)
                expect(
                    (await cartPayment(a1)).refunds.map((r: any) => Number(r.amount))
                ).toEqual([SELLER_A_TOTAL])

                const two = await checkout([sellerA.offer.id, sellerB.offer.id])
                const a2 = two.orderOf(sellerA)
                const b2 = two.orderOf(sellerB)
                expect(
                    (await api.post(`/admin/orders/${a2}/cancel`, {}, adminHeaders)).status
                ).toEqual(200)
                expect(
                    (await refund(two.paymentId, { order_id: a2 }, adminHeaders)).status
                ).toEqual(200)
                const again = await refund(
                    two.paymentId,
                    { amount: 1, order_id: a2 },
                    adminHeaders
                )
                expect(again.status).toEqual(400)
                expect(again.data.message).toEqual(
                    `Order ${a2} has no payment left to refund`
                )
                expect(refundsOf(await getOrder(a2))).toEqual([-SELLER_A_TOTAL])
                expect(refundsOf(await getOrder(b2))).toEqual([])
                expect(
                    (await cartPayment(a2)).refunds.map((r: any) => Number(r.amount))
                ).toEqual([SELLER_A_TOTAL])
            })

            // The same credit line is refused by an order with another change
            // open, again only after the money had moved.
            it("refuses to refund an order with a change in progress before any money moves", async () => {
                const { paymentId, orderOf } = await checkout([sellerA.offer.id])
                const orderA = orderOf(sellerA)
                expect(
                    (await api.post(`/admin/order-edits`, { order_id: orderA }, adminHeaders))
                        .status
                ).toEqual(200)

                const response = await refund(
                    paymentId,
                    { amount: 500, order_id: orderA },
                    adminHeaders
                )
                expect(response.status).toEqual(400)
                expect(response.data.message).toEqual(
                    `Order ${orderA} has a change in progress: confirm or cancel it before refunding`
                )
                expect((await cartPayment(orderA)).refunds).toEqual([])
            })

            // The refund's body validator is the fork's; the permission layer's
            // guard on the route must come with it.
            it("still refuses an operator whose role holds no refund right", async () => {
                const { paymentId, orderOf } = await checkout([sellerA.offer.id])
                const reader = await createRestrictedAdmin(
                    appContainer,
                    "no-refund-admin@test.com",
                    { orders: "view", payments: "view", "orders.refunds": "view" }
                )

                const response = await refund(
                    paymentId,
                    { amount: 100, order_id: orderOf(sellerA) },
                    reader
                )
                expect(response.status).toEqual(403)
                expect((await cartPayment(orderOf(sellerA))).refunds).toEqual([])
            })
        })
    },
})
