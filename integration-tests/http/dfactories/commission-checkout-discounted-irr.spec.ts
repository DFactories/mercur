import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  IRegionModuleService,
  ISalesChannelModuleService,
  IStoreModuleService,
  MedusaContainer,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { MercurModules } from "@mercurjs/types"

import { createCustomerUser } from "../../helpers/create-customer-user"
import {
  adminHeaders,
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../helpers/create-admin-user"
import {
  completeSplitOrderCheckout,
  seedSellerOfferWithShipping,
} from "../../helpers/split-order-checkout"

jest.setTimeout(180000)

const RATE = 10

type PricedLine = {
  id: string
  subtotal: number
  adjustments?: { amount: number }[]
}

// The formula production (2.3.1, c9e772425) charges: the rate on what the
// seller keeps, i.e. the line less the discount the marketplace bears (all of
// it for a promotion with no promotion_cost record), rounded to a whole Rial.
const commissionIn231 = (line: PricedLine) => {
  const discount = (line.adjustments ?? []).reduce(
    (sum, adjustment) => sum + Number(adjustment.amount),
    0
  )
  const base = Math.max(0, Number(line.subtotal) - discount)
  return Math.round((base * RATE) / 100)
}

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Commission lines of a discounted IRR checkout", () => {
      let appContainer: MedusaContainer

      beforeAll(async () => {
        appContainer = getContainer()
      })

      /** Checks out one offer under an automatic marketplace promotion. */
      const checkoutWithPromotion = async (promotion: {
        code: string
        application_method: Record<string, unknown>
      }) => {
        await createAdminUser(dbConnection, adminHeaders, appContainer)

        const commission = appContainer.resolve(MercurModules.COMMISSION)
        const [defaultRate] = await commission.listCommissionRates({
          is_default: true,
        })
        await commission.updateCommissionRates({
          id: defaultRate.id,
          type: "percentage",
          value: RATE,
          include_tax: false,
          include_shipping: true,
        })

        const customer = await createCustomerUser(appContainer, {
          email: "irr-commission-buyer@test.com",
        })
        const apiKey = await generatePublishableKey(appContainer)
        const storeHeaders = {
          headers: {
            ...generateStoreHeaders({ publishableKey: apiKey }).headers,
            ...customer.headers.headers,
          },
        }

        const salesChannel = await appContainer
          .resolve<ISalesChannelModuleService>(Modules.SALES_CHANNEL)
          .createSalesChannels({ name: "IRR Commission Channel" })
        const region = await appContainer
          .resolve<IRegionModuleService>(Modules.REGION)
          .createRegions({
            name: "IRR Commission Region",
            currency_code: "irr",
            countries: ["us"],
          })
        await appContainer.resolve(ContainerRegistrationKeys.LINK).create({
          [Modules.REGION]: { region_id: region.id },
          [Modules.PAYMENT]: { payment_provider_id: "pp_system_default" },
        })
        // A new seller is linked to the store's default region, which is what
        // lets it price in that region's currency.
        const storeModule = appContainer.resolve<IStoreModuleService>(
          Modules.STORE
        )
        const [store] = await storeModule.listStores()
        await storeModule.updateStores(store.id, {
          default_region_id: region.id,
        })

        await api.post(
          `/admin/promotions`,
          {
            ...promotion,
            type: "standard",
            status: "active",
            is_automatic: true,
          },
          adminHeaders
        )

        const seller = await seedSellerOfferWithShipping({
          container: appContainer,
          api,
          salesChannelId: salesChannel.id,
          email: "irr-commission-seller@test.com",
          name: "IrrCommission",
          stocked: 10,
          offerPrice: 123457,
          currencyCode: "irr",
        })

        const { id: orderId } = await completeSplitOrderCheckout({
          container: appContainer,
          api,
          storeHeaders,
          regionId: region.id,
          salesChannelId: salesChannel.id,
          email: customer.customer.email!,
          offerId: seller.offer.id,
          currencyCode: "irr",
        })

        const query = appContainer.resolve(ContainerRegistrationKeys.QUERY)
        const {
          data: [order],
        } = await query.graph({
          entity: "order",
          filters: { id: orderId },
          fields: [
            "id",
            "currency_code",
            "subtotal",
            "items.*",
            "items.subtotal",
            "items.adjustments.*",
            "shipping_methods.*",
            "shipping_methods.subtotal",
            "shipping_methods.adjustments.*",
          ],
        })
        expect(order.currency_code).toEqual("irr")

        const [item] = order.items as PricedLine[]
        const [shippingMethod] = order.shipping_methods as PricedLine[]

        const [itemLine] = await commission.listCommissionLines({
          item_id: item.id,
        })
        const [shippingLine] = await commission.listCommissionLines({
          shipping_method_id: shippingMethod.id,
        })

        return { item, shippingMethod, itemLine, shippingLine }
      }

      it("charges the rate on what the seller keeps, to a whole Rial", async () => {
        const { item, shippingMethod, itemLine, shippingLine } =
          await checkoutWithPromotion({
            code: "IRR10",
            application_method: {
              type: "percentage",
              target_type: "order",
              allocation: "across",
              value: 10,
            },
          })
        expect(item.adjustments?.length).toBeGreaterThan(0)

        expect(Number(itemLine.amount)).toEqual(commissionIn231(item))
        expect(Number(shippingLine.amount)).toEqual(
          commissionIn231(shippingMethod)
        )
        // (123457 - 12345.7) * 10% = 11111.13; 500 * 10% = 50.
        expect(Number(itemLine.amount)).toEqual(11111)
        expect(Number(shippingLine.amount)).toEqual(50)
      })

      it("charges the freight on what the seller keeps of it, to a whole Rial", async () => {
        const { shippingMethod, itemLine, shippingLine } =
          await checkoutWithPromotion({
            code: "IRRSHIP7",
            application_method: {
              type: "percentage",
              target_type: "shipping_methods",
              allocation: "each",
              value: 7,
              max_quantity: 1,
            },
          })
        expect(
          (shippingMethod.adjustments ?? []).map(({ amount }) => Number(amount))
        ).toEqual([35])

        // (500 - 35) * 10% = 46.5, rounded to 47; 123457 * 10% = 12345.7.
        expect(Number(shippingLine.amount)).toEqual(47)
        expect(Number(itemLine.amount)).toEqual(12346)
      })
    })
  },
})
