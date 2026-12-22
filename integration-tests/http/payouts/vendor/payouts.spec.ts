import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  IRegionModuleService,
  ISalesChannelModuleService,
  MedusaContainer,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { WorkflowResponse, createStep, createWorkflow } from "@medusajs/framework/workflows-sdk"
import {
  CommissionRateType,
  MercurModules,
  PayoutStatus,
  PayoutStatusReason,
} from "@mercurjs/types"
import { createSellerUser } from "../../../helpers/create-seller-user"
import { createShippingProfile } from "../../../helpers/create-shipping-profile"
import {
  adminHeaders,
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../helpers/create-admin-user"
import { createVendorProduct } from "../../../helpers/create-product"
import {
  createOrderPayoutsWorkflow,
  createPayoutAccountWorkflow,
  linkLegacyPayoutOrderWorkflow,
  createPayoutReversalsWorkflow,
} from "@mercurjs/core/workflows"

jest.setTimeout(120000)

const failAfterNamingStep = createStep("test-fail-after-naming", async () => {
  throw new Error("fails after the payout named its order")
})

const nameThenFailWorkflow = createWorkflow(
  "test-name-legacy-payout-then-fail",
  function (input: { payout_id: string; order_id: string }) {
    const named = linkLegacyPayoutOrderWorkflow.runAsStep({ input })
    failAfterNamingStep()

    return new WorkflowResponse(named)
  }
)

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Vendor - Payouts", () => {
      let appContainer: MedusaContainer
      let commissionService: any
      let payoutService: any
      let query: any
      let seller: any
      let sellerHeaders: any
      let storeHeaders: any
      let region: any
      let salesChannel: any
      let product: any
      let offer: any
      let shippingOption: any

      beforeAll(async () => {
        appContainer = getContainer()
        commissionService = appContainer.resolve(MercurModules.COMMISSION)
        payoutService = appContainer.resolve(MercurModules.PAYOUT)
        query = appContainer.resolve(ContainerRegistrationKeys.QUERY)
      })

      beforeEach(async () => {
        await createAdminUser(dbConnection, adminHeaders, appContainer)

        // Create seller
        const sellerResult = await createSellerUser(appContainer, {
          email: "payout-seller@test.com",
          name: "Payout Test Seller",
        })
        seller = sellerResult.seller
        sellerHeaders = sellerResult.headers

        // Create payout account for seller
        await createPayoutAccountWorkflow(appContainer).run({
          input: {
            seller_id: seller.id,
            data: {},
            context: {},
          },
        })

        const apiKey = await generatePublishableKey(appContainer)
        storeHeaders = generateStoreHeaders({ publishableKey: apiKey })

        // Create sales channel
        const salesChannelModule = appContainer.resolve<ISalesChannelModuleService>(Modules.SALES_CHANNEL)
        salesChannel = await salesChannelModule.createSalesChannels({
          name: "Payout Test Store",
        })

        // Create region
        const regionModule = appContainer.resolve<IRegionModuleService>(Modules.REGION)
        region = await regionModule.createRegions({
          name: "Payout Test Region",
          currency_code: "usd",
          countries: ["us"],
        })

        // Link payment provider to region
        const link = appContainer.resolve(ContainerRegistrationKeys.LINK)
        await link.create({
          [Modules.REGION]: { region_id: region.id },
          [Modules.PAYMENT]: { payment_provider_id: "pp_system_default" },
        })

        // Create product with variant. Pricing + inventory live on the offer
        // (see SPEC-002); the product is linked to the sales channel separately.
        product = await createVendorProduct(api, sellerHeaders, {
          title: "Payout Test Product",
          sku: "PAYOUT-TEST-S",
        })
        await api.post(
          `/vendor/sales-channels/${salesChannel.id}/products`,
          { add: [product.id] },
          sellerHeaders
        )

        // Create shipping prerequisites and option
        const shippingPrerequisites = await createShippingPrerequisites(sellerHeaders)
        const shippingOptionResponse = await api.post(
          `/vendor/shipping-options`,
          {
            name: "Payout Test Shipping",
            service_zone_id: shippingPrerequisites.serviceZone.id,
            shipping_profile_id: shippingPrerequisites.shippingProfile.id,
            provider_id: "manual_manual",
            price_type: "flat",
            type: {
              label: "Standard",
              description: "Standard shipping",
              code: "standard",
            },
            prices: [{ currency_code: "usd", amount: 1000 }], // $10
            rules: [
              {
                attribute: "enabled_in_store",
                value: "true",
                operator: "eq",
              },
            ],
          },
          sellerHeaders
        )
        shippingOption = shippingOptionResponse.data.shipping_option

        // Create a store offer for the product (store add-to-cart resolves the
        // variant + price from the offer).
        offer = (
          await api.post(
            `/vendor/offers`,
            {
              sku: "PAYOUT-OFFER-S",
              variant_id: product.variants[0].id,
              shipping_profile_id: shippingPrerequisites.shippingProfile.id,
              inventory_items: [
                {
                  title: "Payout Offer Inventory",
                  required_quantity: 1,
                  stock_levels: [
                    {
                      location_id: shippingPrerequisites.stockLocation.id,
                      stocked_quantity: 100,
                    },
                  ],
                },
              ],
              prices: [{ currency_code: "usd", amount: 10000 }], // $100
            },
            sellerHeaders
          )
        ).data.offer

        const [defaultRate] = await commissionService.listCommissionRates({
          is_default: true,
        })
        await commissionService.updateCommissionRates({
          id: defaultRate.id,
          type: CommissionRateType.PERCENTAGE,
          value: 10,
          is_enabled: true,
        })
      })

      let prerequisiteCounter = 0

      const createShippingPrerequisites = async (headers: any) => {
        const uniqueSuffix = `_payout_${Date.now()}_${++prerequisiteCounter}`

        const locationResponse = await api.post(
          `/vendor/stock-locations`,
          { name: `Payout Warehouse${uniqueSuffix}` },
          headers
        )
        const stockLocation = locationResponse.data.stock_location

        await api.post(
          `/vendor/stock-locations/${stockLocation.id}/fulfillment-sets`,
          {
            name: `Payout Fulfillment Set${uniqueSuffix}`,
            type: "shipping",
          },
          headers
        )

        const updatedLocation = await api.get(
          `/vendor/stock-locations/${stockLocation.id}?fields=*fulfillment_sets`,
          headers
        )
        const fulfillmentSet = updatedLocation.data.stock_location.fulfillment_sets[0]

        const serviceZoneResponse = await api.post(
          `/vendor/fulfillment-sets/${fulfillmentSet.id}/service-zones`,
          {
            name: `Payout Service Zone${uniqueSuffix}`,
            geo_zones: [{ type: "country", country_code: "us" }],
          },
          headers
        )
        const serviceZone = serviceZoneResponse.data.fulfillment_set.service_zones.find(
          (z: any) => z.name === `Payout Service Zone${uniqueSuffix}`
        )

        const shippingProfile = await createShippingProfile(appContainer, {
            name: `Payout Shipping Profile${uniqueSuffix}`,
        })

        await api.post(
          `/vendor/stock-locations/${stockLocation.id}/fulfillment-providers`,
          { add: ["manual_manual"] },
          headers
        )

        await api.post(
          `/vendor/stock-locations/${stockLocation.id}/sales-channels`,
          { add: [salesChannel.id] },
          headers
        )

        return {
          stockLocation,
          fulfillmentSet,
          serviceZone,
          shippingProfile,
        }
      }

      const createCart = async () => {
        const response = await api.post(
          `/store/carts`,
          {
            region_id: region.id,
            sales_channel_id: salesChannel.id,
            currency_code: "usd",
          },
          storeHeaders
        )
        return response.data.cart
      }

      const addItemToCart = async (cartId: string, offerId: string, quantity: number) => {
        const response = await api.post(
          `/store/carts/${cartId}/line-items`,
          { offer_id: offerId, quantity },
          storeHeaders
        )
        return response.data.cart
      }

      const updateCartWithAddress = async (cartId: string) => {
        const response = await api.post(
          `/store/carts/${cartId}`,
          {
            email: "payout-test@test.com",
            shipping_address: {
              first_name: "John",
              last_name: "Doe",
              address_1: "123 Main St",
              city: "New York",
              country_code: "us",
              postal_code: "10001",
            },
          },
          storeHeaders
        )
        return response.data.cart
      }

      const addShippingMethodToCart = async (cartId: string, optionId: string) => {
        const response = await api.post(
          `/store/carts/${cartId}/shipping-methods`,
          { option_id: optionId },
          storeHeaders
        )
        return response.data.cart
      }

      const completeCart = async (cartId: string) => {
        // Create payment collection
        const paymentCollectionResponse = await api.post(
          `/store/payment-collections`,
          { cart_id: cartId },
          storeHeaders
        )
        const paymentCollection = paymentCollectionResponse.data.payment_collection

        // Initialize payment session
        await api.post(
          `/store/payment-collections/${paymentCollection.id}/payment-sessions`,
          { provider_id: "pp_system_default" },
          storeHeaders
        )

        // Complete cart
        const completeResponse = await api.post(
          `/store/carts/${cartId}/complete`,
          {},
          storeHeaders
        )

        return completeResponse.data
      }

      describe("Payout Flow", () => {
        const getOrder = async (orderId: string) => {
          const {
            data: [order],
          } = await query.graph({
            entity: "order",
            fields: [
              "id",
              "total",
              "currency_code",
              "items.id",
              "payment_collections.payments.id",
              "payment_collections.payments.captured_at",
              "cart.payment_collection.payments.id",
            ],
            filters: { id: orderId },
          })
          return order
        }

        const commissionOf = async (order: any) => {
          const { data: lines } = await query.graph({
            entity: "commission_line",
            fields: ["amount"],
            filters: { item_id: order.items.map((item: any) => item.id) },
          })
          return lines.reduce((acc: number, line: any) => acc + Number(line.amount), 0)
        }

        // The cart payment is split onto the orders by a subscriber, after
        // the capture request returns.
        const eventually = async (assertion: () => Promise<void>) => {
          const deadline = Date.now() + 15000
          for (;;) {
            try {
              return await assertion()
            } catch (error) {
              if (Date.now() > deadline) {
                throw error
              }
              await new Promise((r) => setTimeout(r, 250))
            }
          }
        }

        const placeOrder = async (quantity: number) => {
          const cart = await createCart()
          await addItemToCart(cart.id, offer.id, quantity)
          await updateCartWithAddress(cart.id)
          await addShippingMethodToCart(cart.id, shippingOption.id)

          const completeResult = await completeCart(cart.id)
          expect(completeResult.type).toEqual("order_group")

          const {
            data: [orderGroup],
          } = await query.graph({
            entity: "order_group",
            fields: ["orders.id"],
            filters: { id: completeResult.order_group.id },
          })
          return getOrder(orderGroup.orders[0].id)
        }

        const capture = async (order: any) => {
          await api.post(
            `/admin/payments/${order.cart.payment_collection.payments[0].id}/capture`,
            {},
            adminHeaders
          )
          await eventually(async () => {
            const current = await getOrder(order.id)
            expect(current.payment_collections[0]?.payments[0]?.captured_at).toBeTruthy()
          })
          return getOrder(order.id)
        }

        const payOut = (orderIds: string[]) =>
          createOrderPayoutsWorkflow(appContainer).run({
            input: { order_ids: orderIds, required_fulfillment_status: "not_fulfilled" },
          })

        it("pays the seller the order total minus commission and exposes it via /vendor/payouts", async () => {
          const order = await capture(await placeOrder(1))
          const commission = await commissionOf(order)
          expect(commission).toEqual(1000)

          const { result } = await payOut([order.id])
          expect(result.payouts).toHaveLength(1)

          const payout = result.payouts[0]
          expect(payout.order_id).toEqual(order.id)
          expect(payout.status).toEqual(PayoutStatus.PAID)
          expect(Number(payout.amount)).toEqual(Number(order.total) - commission)
          expect(payout.data.provider.id).toBeTruthy()

          const payoutsResponse = await api.get(`/vendor/payouts`, sellerHeaders)
          expect(payoutsResponse.status).toEqual(200)
          const listed = payoutsResponse.data.payouts.find((p: any) => p.id === payout.id)
          expect(listed).toBeDefined()
          expect(listed.order_id).toEqual(order.id)
          expect(Number(listed.amount)).toEqual(Number(payout.amount))
        })

        it("holds the payout until the payment is captured, then pays the same row", async () => {
          const order = await placeOrder(1)

          await payOut([order.id])
          const [held] = await payoutService.listPayouts({ order_id: order.id })
          expect(held.status).toEqual(PayoutStatus.ON_HOLD)
          expect(held.status_reason).toEqual(PayoutStatusReason.PAYMENT_NOT_READY)
          expect(held.data.status_detail).toContain("is not ready yet")

          await capture(order)
          await payOut([order.id])

          const payouts = await payoutService.listPayouts({ order_id: order.id })
          expect(payouts).toHaveLength(1)
          expect(payouts[0].id).toEqual(held.id)
          expect(payouts[0].status).toEqual(PayoutStatus.PAID)
        })

        it("holds the payout until the order reaches the required fulfillment status", async () => {
          const order = await capture(await placeOrder(1))

          await createOrderPayoutsWorkflow(appContainer).run({
            input: { order_ids: [order.id] },
          })

          const [held] = await payoutService.listPayouts({ order_id: order.id })
          expect(held.status).toEqual(PayoutStatus.ON_HOLD)
          expect(held.status_reason).toEqual(PayoutStatusReason.ORDER_NOT_READY)
          expect(held.data.status_detail).toEqual("Order is not ready yet, status is not_fulfilled")
        })

        it("does not pay an order out twice", async () => {
          const order = await capture(await placeOrder(1))

          await payOut([order.id])
          const { result } = await payOut([order.id])

          expect(result.payouts).toHaveLength(0)
          expect(await payoutService.listPayouts({ order_id: order.id })).toHaveLength(1)
        })

        // The 2.3 line's system provider stored no order on a payout, so the
        // upgrade cannot tell which order such a paid payout settled.
        describe("a pre-upgrade payout that names no order", () => {
          const name = (
            orderId: string,
            payoutId: string,
            force?: boolean,
            by?: { named_by?: string; reason?: string }
          ) =>
            linkLegacyPayoutOrderWorkflow(appContainer)
              .run({ input: { payout_id: payoutId, order_id: orderId, force, ...by } })
              .then(
                () => "named",
                (error: Error) => error.message
              )

          // What the 2.3 line paid for an order: its total minus its commission.
          const paidOnOldLine = async (order: any) => Number(order.total) - (await commissionOf(order))

          const legacyPayout = async (currencyCode: string, amount = 1) => {
            const {
              data: [withAccount],
            } = await query.graph({
              entity: "seller",
              fields: ["payout_account.id"],
              filters: { id: seller.id },
            })
            const legacy = await payoutService.createPayouts({
              account_id: withAccount.payout_account.id,
              amount,
              currency_code: currencyCode,
              status: PayoutStatus.PAID,
              data: {},
              metadata: { unattributed_at_upgrade: true },
            })
            await appContainer.resolve(ContainerRegistrationKeys.LINK).create({
              [MercurModules.PAYOUT]: { payout_id: legacy.id },
              [MercurModules.SELLER]: { seller_id: seller.id },
            })
            return legacy
          }

          it("holds back the seller's orders placed before it", async () => {
            const before = await capture(await placeOrder(1))
            await legacyPayout(before.currency_code)
            const after = await capture(await placeOrder(1))

            const { result } = await payOut([before.id, after.id])

            expect(result.counts).toEqual({ unattributed_payout: 1, [PayoutStatus.PENDING]: 1 })
            expect(result.unattributed_order_ids).toEqual([before.id])
            expect(result.payouts.map((payout: any) => payout.order_id)).toEqual([after.id])
            expect(await payoutService.listPayouts({ order_id: before.id })).toHaveLength(0)
          })

          it("does not send a pending payout on retry while its order is held back", async () => {
            const order = await capture(await placeOrder(1))
            const other = await capture(await placeOrder(1))
            const {
              data: [withAccount],
            } = await query.graph({
              entity: "seller",
              fields: ["payout_account.id"],
              filters: { id: seller.id },
            })
            // A payout of the old line that the upgrade tied to its order and left pending.
            const pending = await payoutService.createPayouts({
              account_id: withAccount.payout_account.id,
              order_id: order.id,
              amount: await paidOnOldLine(order),
              currency_code: order.currency_code,
              status: PayoutStatus.PENDING,
              data: {},
            })
            const legacy = await legacyPayout(order.currency_code, await paidOnOldLine(other))

            const retry = () =>
              api.post(`/admin/payouts/${pending.id}/retry`, {}, adminHeaders).catch((e: any) => e.response)

            const refused = await retry()
            expect(refused.status).toEqual(400)
            expect(refused.data.message).toContain("names no order")
            expect((await payoutService.retrievePayout(pending.id)).status).toEqual(PayoutStatus.PENDING)

            expect(await name(other.id, legacy.id)).toEqual("named")

            const sent = await retry()
            expect(sent.status).toEqual(200)
            expect(sent.data.payout.status).toEqual(PayoutStatus.PAID)
          })

          it("does not send a pending payout on retry when its order is gone or names no store", async () => {
            const other = await capture(await placeOrder(1))
            const legacy = await legacyPayout(other.currency_code, await paidOnOldLine(other))
            const storeless = await appContainer.resolve(Modules.ORDER).createOrders({
              currency_code: other.currency_code,
              email: "buyer@test.com",
              items: [{ title: "Item", quantity: 1, unit_price: 10 }],
            })

            for (const orderId of [storeless.id, "order_gone"]) {
              const pending = await payoutService.createPayouts({
                account_id: legacy.account_id,
                order_id: orderId,
                amount: 10,
                currency_code: other.currency_code,
                status: PayoutStatus.PENDING,
                data: {},
              })

              const refused = await api
                .post(`/admin/payouts/${pending.id}/retry`, {}, adminHeaders)
                .catch((e: any) => e.response)
              expect(refused.status).toEqual(400)
              expect(refused.data.message).toContain("names no order")
              expect((await payoutService.retrievePayout(pending.id)).status).toEqual(PayoutStatus.PENDING)
            }
          })

          it("releases the other orders once it names its order", async () => {
            const unpaid = await capture(await placeOrder(1))
            const settled = await capture(await placeOrder(1))
            const legacy = await legacyPayout(unpaid.currency_code, await paidOnOldLine(settled))

            const held = await payOut([unpaid.id, settled.id])
            expect(held.result.unattributed_order_ids).toEqual([unpaid.id, settled.id])

            const { result: named } = await linkLegacyPayoutOrderWorkflow(appContainer).run({
              input: { payout_id: legacy.id, order_id: settled.id },
            })
            expect(named.order_id).toEqual(settled.id)

            const { result } = await payOut([unpaid.id, settled.id])
            expect(result.unattributed_order_ids).toEqual([])
            expect(result.payouts.map((payout: any) => payout.order_id)).toEqual([unpaid.id])
            expect(await payoutService.listPayouts({ order_id: settled.id })).toHaveLength(1)
          })

          it("names only an order of its seller that has no payout and was placed before it", async () => {
            const order = await capture(await placeOrder(1))
            const legacy = await legacyPayout(order.currency_code, await paidOnOldLine(order))
            const later = await capture(await placeOrder(1))

            expect(await name(later.id, legacy.id)).toContain("was made before the order was placed")

            const aborted = await payoutService.createPayouts({
              account_id: legacy.account_id,
              amount: 1,
              currency_code: order.currency_code,
              status: PayoutStatus.ABORTED,
              data: {},
              metadata: { unattributed_at_upgrade: true },
            })
            expect(await name(order.id, aborted.id)).toContain("moved no money")

            const paidOut = await payOut([later.id])
            expect(await name(later.id, paidOut.result.payouts[0].id)).toContain("already names order")
            expect(await name(later.id, legacy.id)).toContain("already has payout")
            expect(await name(order.id, legacy.id)).toEqual("named")
          })

          it("names an order only in its currency and, unless forced, for the amount it paid", async () => {
            const small = await capture(await placeOrder(1))
            const large = await capture(await placeOrder(2))
            const legacy = await legacyPayout(small.currency_code, await paidOnOldLine(small))

            expect(await name(large.id, legacy.id)).toContain("pass force and a reason to name it anyway")
            expect(await payoutService.retrievePayout(legacy.id)).toEqual(expect.objectContaining({ order_id: null }))

            const otherCurrency = await legacyPayout("eur", await paidOnOldLine(large))
            expect(await name(large.id, otherCurrency.id, true)).toContain("is in eur")

            expect(await name(small.id, legacy.id)).toEqual("named")
            expect((await payoutService.retrievePayout(legacy.id)).metadata).not.toHaveProperty("order_named_with_force")

            const odd = await legacyPayout(large.currency_code, 1)
            expect(await name(large.id, odd.id, true)).toContain("needs a reason")
            expect(await name(large.id, odd.id, true, { reason: "  " })).toContain("needs a reason")
            expect(await payoutService.retrievePayout(odd.id)).toEqual(expect.objectContaining({ order_id: null }))

            expect(await name(large.id, odd.id, true, { reason: "paid in two parts" })).toEqual("named")
            expect((await payoutService.retrievePayout(odd.id)).metadata).toEqual(
              expect.objectContaining({
                order_named_with_force: true,
                expected_amount: (await paidOnOldLine(large)).toFixed(2),
                order_named_reason: "paid in two parts",
              })
            )
          })

          it("keeps when, by whom and why its order was named", async () => {
            const order = await capture(await placeOrder(1))
            const legacy = await legacyPayout(order.currency_code, await paidOnOldLine(order))
            const startedAt = Date.now()

            expect(
              await name(order.id, legacy.id, false, { named_by: "operator@test.com", reason: "bank statement" })
            ).toEqual("named")

            const { metadata } = await payoutService.retrievePayout(legacy.id)
            expect(metadata).toEqual({
              unattributed_at_upgrade: true,
              order_named_after_upgrade: true,
              order_named_at: expect.any(String),
              order_named_by: "operator@test.com",
              order_named_reason: "bank statement",
            })
            expect(Date.parse(metadata.order_named_at)).toBeGreaterThanOrEqual(startedAt - 1000)
            expect(Date.parse(metadata.order_named_at)).toBeLessThanOrEqual(Date.now() + 1000)
          })

          it("leaves the payout naming no order when a parent workflow rolls back", async () => {
            const order = await capture(await placeOrder(1))
            const legacy = await legacyPayout(order.currency_code, await paidOnOldLine(order))

            const failure = await nameThenFailWorkflow(appContainer)
              .run({ input: { payout_id: legacy.id, order_id: order.id } })
              .then(
                () => "ran",
                (error: Error) => error.message
              )
            expect(failure).toContain("fails after the payout named its order")

            const after = await payoutService.retrievePayout(legacy.id)
            expect(after.order_id).toBeNull()
            expect(after.status).toEqual(PayoutStatus.PAID)
            expect(after.metadata).toEqual({ unattributed_at_upgrade: true })
            const { data: links } = await query.graph({
              entity: "order_payout",
              fields: ["order_id"],
              filters: { payout_id: legacy.id },
            })
            expect(links).toHaveLength(0)

            expect(await name(order.id, legacy.id)).toEqual("named")
          })

          it("refuses a payout already linked to another order", async () => {
            const order = await capture(await placeOrder(1))
            const other = await capture(await placeOrder(1))
            const legacy = await legacyPayout(order.currency_code, await paidOnOldLine(order))
            await appContainer.resolve(ContainerRegistrationKeys.LINK).create({
              [Modules.ORDER]: { order_id: other.id },
              [MercurModules.PAYOUT]: { payout_id: legacy.id },
            })

            expect(await name(order.id, legacy.id)).toContain(`is linked to order ${other.id}`)
          })

          it("names one order when two runs race for the same payout", async () => {
            const first = await capture(await placeOrder(1))
            const second = await capture(await placeOrder(1))
            const legacy = await legacyPayout(first.currency_code, await paidOnOldLine(first))

            const outcomes = await Promise.all([name(first.id, legacy.id), name(second.id, legacy.id)])

            expect(outcomes.filter((outcome) => outcome === "named")).toHaveLength(1)
            expect(outcomes.find((outcome) => outcome !== "named")).toContain("already names order")
            const { data: links } = await query.graph({
              entity: "order_payout",
              fields: ["order_id"],
              filters: { payout_id: legacy.id },
            })
            expect(links).toHaveLength(1)
          })
        })

        it("reverses the refunded share net of its commission", async () => {
          const order = await capture(await placeOrder(1))
          const commission = await commissionOf(order)
          const { result } = await payOut([order.id])
          const payout = result.payouts[0]

          await api.post(
            `/admin/payments/${order.payment_collections[0].payments[0].id}/refund`,
            { amount: 5500 },
            adminHeaders
          )

          const reversals = await createPayoutReversalsWorkflow(appContainer).run({
            input: { order_ids: [order.id] },
          })
          expect(reversals.result.reversals).toHaveLength(1)

          const reversal = reversals.result.reversals[0]
          expect(reversal.payout_id).toEqual(payout.id)
          expect(reversal.status).toEqual(PayoutStatus.PAID)
          expect(reversal.refund_id).toBeTruthy()
          expect(Number(reversal.amount)).toEqual(5500 - (commission * 5500) / Number(order.total))

          const again = await createPayoutReversalsWorkflow(appContainer).run({
            input: { order_ids: [order.id] },
          })
          expect(again.result.reversals).toHaveLength(0)

          const detail = await api.get(`/vendor/payouts/${payout.id}`, sellerHeaders)
          expect(detail.data.payout.reversals).toHaveLength(1)
        })

        it("should not expose a payout to another seller", async () => {
          const order = await capture(await placeOrder(1))
          const payout = (await payOut([order.id])).result.payouts[0]

          const other = await createSellerUser(appContainer, {
            email: "other-payout-seller@test.com",
            name: "Other Payout Seller",
          })

          const asOther = await api.get(`/vendor/payouts`, other.headers)
          expect(asOther.status).toEqual(200)
          expect(asOther.data.payouts.map((p: any) => p.id)).not.toContain(payout.id)
          expect(asOther.data.count).toEqual(0)

          const asOwner = await api.get(`/vendor/payouts`, sellerHeaders)
          expect(asOwner.data.payouts.map((p: any) => p.id)).toContain(payout.id)
          expect(asOwner.data.count).toEqual(1)
        })

        it("creates nothing for an order that does not exist", async () => {
          const { result } = await payOut(["order_does_not_exist"])
          expect(result.payouts).toHaveLength(0)
          expect(await payoutService.listPayouts({ order_id: "order_does_not_exist" })).toHaveLength(0)
        })

        it("should create separate payouts for multiple orders", async () => {
          const order1 = await capture(await placeOrder(2))
          const order2 = await capture(await placeOrder(1))

          const { result } = await payOut([order1.id, order2.id])
          const payout1 = result.payouts.find((p: any) => p.order_id === order1.id)
          const payout2 = result.payouts.find((p: any) => p.order_id === order2.id)

          expect(payout1.id).not.toEqual(payout2.id)
          expect(Number(payout1.amount)).toBeGreaterThan(Number(payout2.amount))

          const payoutsResponse = await api.get(`/vendor/payouts`, sellerHeaders)
          const ids = payoutsResponse.data.payouts.map((p: any) => p.id)
          expect(ids).toContain(payout1.id)
          expect(ids).toContain(payout2.id)
        })
      })
    })
  },
})
