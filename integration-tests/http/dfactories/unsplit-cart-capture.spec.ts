import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
    IRegionModuleService,
    ISalesChannelModuleService,
    MedusaContainer,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
    IPayoutModuleService,
    MercurModules,
    PayoutStatus,
    PayoutStatusReason,
} from "@mercurjs/types"
import {
    createOrderPayoutsWorkflow,
    createPayoutAccountWorkflow,
    splitCapturedCartPaymentWorkflow,
} from "@mercurjs/core/workflows"

import { createCustomerUser } from "../../helpers/create-customer-user"
import {
    adminHeaders,
    createAdminUser,
    generatePublishableKey,
    generateStoreHeaders,
} from "../../helpers/create-admin-user"
import { eventually } from "../../helpers/eventually"
import {
    prepareSplitOrderGroupCart,
    seedSellerOfferWithShipping,
} from "../../helpers/split-order-checkout"

jest.setTimeout(240000)

// Offer price + 500 shipping.
const TOTALS = [3000, 4500]

// Captures when it authorizes, as a gateway that verifies a paid transaction does.
const CAPTURES_AT_CHECKOUT = "pp_external_external"
const CAPTURED_BY_THE_OPERATOR = "pp_system_default"

/**
 * With `split_order_payments` off the project owns the money of a cart's
 * orders: it books the cart's capture on each order and settles the stores
 * itself. Core has to stay out of both. A capture core booked as well would
 * show the order paid twice and double what can be refunded on it; a payout
 * core sent would settle the store a second time.
 */
medusaIntegrationTestRunner({
    env: { MEDUSA_FF_SPLIT_ORDER_PAYMENTS: "false" },
    testSuite: ({ getContainer, api, dbConnection }) => {
        describe("The orders of a cart whose payment is not split", () => {
            let appContainer: MedusaContainer
            let storeHeaders: any
            let customerEmail: string
            let region: any
            let salesChannel: any
            let offerIds: string[]

            beforeAll(async () => {
                appContainer = getContainer()
            })

            beforeEach(async () => {
                await createAdminUser(dbConnection, adminHeaders, appContainer)

                const customer = await createCustomerUser(appContainer, {
                    email: "unsplit-buyer@test.com",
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
                    .createSalesChannels({ name: "Unsplit Channel" })
                region = await appContainer
                    .resolve<IRegionModuleService>(Modules.REGION)
                    .createRegions({
                        name: "Unsplit Region",
                        currency_code: "usd",
                        countries: ["us"],
                    })
                await appContainer.resolve(ContainerRegistrationKeys.LINK).create(
                    [CAPTURES_AT_CHECKOUT, CAPTURED_BY_THE_OPERATOR].map((providerId) => ({
                        [Modules.REGION]: { region_id: region.id },
                        [Modules.PAYMENT]: { payment_provider_id: providerId },
                    }))
                )

                offerIds = []
                for (const [index, offerPrice] of [2500, 4000].entries()) {
                    const store = await seedSellerOfferWithShipping({
                        container: appContainer,
                        api,
                        salesChannelId: salesChannel.id,
                        email: `unsplit-store-${index}@test.com`,
                        name: `Unsplit${index}`,
                        stocked: 20,
                        offerPrice,
                    })
                    await createPayoutAccountWorkflow(appContainer).run({
                        input: { seller_id: store.sellerId, data: {}, context: {} },
                    })
                    offerIds.push(store.offer.id)
                }
            })

            const query = () => appContainer.resolve(ContainerRegistrationKeys.QUERY)

            const ordersOf = async (cartId: string) => {
                const { data } = await query().graph({
                    entity: "order",
                    filters: { cart: { id: cartId } },
                    fields: [
                        "id",
                        "total",
                        "currency_code",
                        "summary",
                        "transactions.reference",
                        "transactions.amount",
                        "payment_collections.id",
                    ],
                })
                return (data as any[]).sort((a, b) => Number(a.total) - Number(b.total))
            }

            const cartPayment = async (cartId: string) => {
                const {
                    data: [link],
                } = await query().graph({
                    entity: "cart_payment_collection",
                    filters: { cart_id: cartId },
                    fields: [
                        "payment_collection.payments.id",
                        "payment_collection.payments.captured_at",
                        "payment_collection.payments.captures.id",
                        "payment_collection.payments.captures.amount",
                    ],
                })
                return (link as any).payment_collection.payments[0]
            }

            /** Checks out both stores' offers in one cart; resolves once its payment is captured. */
            const checkoutAndCapture = async (providerId: string) => {
                const cartId = await prepareSplitOrderGroupCart({
                    container: appContainer,
                    api,
                    storeHeaders,
                    regionId: region.id,
                    salesChannelId: salesChannel.id,
                    offerIds,
                    email: customerEmail,
                    skipPayment: true,
                })
                const collection = (
                    await api.post(`/store/payment-collections`, { cart_id: cartId }, storeHeaders)
                ).data.payment_collection
                await api.post(
                    `/store/payment-collections/${collection.id}/payment-sessions`,
                    { provider_id: providerId },
                    storeHeaders
                )
                await api.post(`/store/carts/${cartId}/complete`, {}, storeHeaders)

                if (providerId === CAPTURED_BY_THE_OPERATOR) {
                    const payment = await cartPayment(cartId)
                    await api.post(`/admin/payments/${payment.id}/capture`, {}, adminHeaders)
                }
                const payment = await eventually(async () => {
                    const current = await cartPayment(cartId)
                    expect(current.captured_at).toBeTruthy()
                    return current
                })
                // What the `payment.captured` subscriber runs; here it has ended before the checks.
                await splitCapturedCartPaymentWorkflow(appContainer).run({
                    input: { cart_id: cartId },
                })

                return { cartId, captureId: payment.captures[0].id as string }
            }

            const payOut = (orderIds: string[]) =>
                createOrderPayoutsWorkflow(appContainer).run({
                    input: { order_ids: orderIds, required_fulfillment_status: "not_fulfilled" },
                })

            const bookCapture = async (order: any, captureId: string) =>
                appContainer.resolve(Modules.ORDER).addOrderTransactions({
                    order_id: order.id,
                    amount: Number(order.total),
                    currency_code: order.currency_code,
                    reference: "capture",
                    reference_id: captureId,
                })

            it.each([
                ["at checkout", CAPTURES_AT_CHECKOUT],
                ["later, by the operator", CAPTURED_BY_THE_OPERATOR],
            ])("get no capture booked by core when the payment is captured %s", async (_when, providerId) => {
                const { cartId, captureId } = await checkoutAndCapture(providerId)

                const orders = await ordersOf(cartId)
                expect(orders.map((order) => Number(order.total))).toEqual(TOTALS)
                for (const order of orders) {
                    expect(order.payment_collections).toEqual([])
                    expect(order.transactions).toEqual([])
                    expect(Number(order.summary.paid_total)).toEqual(0)
                }

                // The project's own booking is then the only one: each order is paid once.
                for (const order of orders) {
                    await bookCapture(order, captureId)
                }
                await splitCapturedCartPaymentWorkflow(appContainer).run({
                    input: { cart_id: cartId },
                })
                for (const order of await ordersOf(cartId)) {
                    expect(order.transactions.map((t: any) => [t.reference, Number(t.amount)])).toEqual([
                        ["capture", Number(order.total)],
                    ])
                    expect(Number(order.summary.paid_total)).toEqual(Number(order.total))
                    expect(Number(order.summary.pending_difference)).toEqual(0)
                }
            })

            it("are never paid out by core, before or after the project books the capture", async () => {
                const { cartId, captureId } = await checkoutAndCapture(CAPTURES_AT_CHECKOUT)
                const orders = await ordersOf(cartId)
                const orderIds = orders.map((order) => order.id)

                const payouts = async () =>
                    (
                        await appContainer
                            .resolve<IPayoutModuleService>(MercurModules.PAYOUT)
                            .listPayouts({ order_id: orderIds })
                    ).map((payout) => [payout.status, payout.status_reason, Number(payout.amount)])
                const onHold = orders.map(() => [
                    PayoutStatus.ON_HOLD,
                    PayoutStatusReason.PAYMENT_NOT_READY,
                    0,
                ])

                expect((await payOut(orderIds)).result.payouts).toEqual([])
                expect(await payouts()).toEqual(onHold)

                for (const order of orders) {
                    await bookCapture(order, captureId)
                }
                expect((await payOut(orderIds)).result.payouts).toEqual([])
                expect(await payouts()).toEqual(onHold)
            })
        })
    },
})
