import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  IRegionModuleService,
  ISalesChannelModuleService,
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
  completeSplitOrderGroupCheckout,
  seedSellerOfferWithShipping,
} from "../../helpers/split-order-checkout"

jest.setTimeout(180000)

const DEFAULT_RATE = 5
const SELLER_RATE = 3

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Commission rate of one seller, at checkout", () => {
      let appContainer: MedusaContainer

      beforeAll(async () => {
        appContainer = getContainer()
      })

      it("charges the seller its own rate and the other seller the default", async () => {
        await createAdminUser(dbConnection, adminHeaders, appContainer)

        const commission = appContainer.resolve(MercurModules.COMMISSION)
        const [defaultRate] = await commission.listCommissionRates({
          is_default: true,
        })
        await commission.updateCommissionRates({
          id: defaultRate.id,
          type: "percentage",
          value: DEFAULT_RATE,
          is_enabled: true,
        })

        const customer = await createCustomerUser(appContainer, {
          email: "seller-rate-buyer@test.com",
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
          .createSalesChannels({ name: "Seller Rate Channel" })
        const region = await appContainer
          .resolve<IRegionModuleService>(Modules.REGION)
          .createRegions({
            name: "Seller Rate Region",
            currency_code: "usd",
            countries: ["us"],
          })
        await appContainer.resolve(ContainerRegistrationKeys.LINK).create({
          [Modules.REGION]: { region_id: region.id },
          [Modules.PAYMENT]: { payment_provider_id: "pp_system_default" },
        })

        const seed = (name: string) =>
          seedSellerOfferWithShipping({
            container: appContainer,
            api,
            salesChannelId: salesChannel.id,
            email: `${name.toLowerCase()}@test.com`,
            name,
            stocked: 10,
            offerPrice: 2000,
          })
        const ownRate = await seed("OwnRate")
        const defaultOnly = await seed("DefaultOnly")

        await api.post(
          `/admin/commission-rates`,
          {
            name: "One seller",
            code: "ONE_SELLER",
            type: "percentage",
            value: SELLER_RATE,
            is_enabled: true,
            rules: [{ reference: "seller", reference_id: ownRate.sellerId }],
          },
          adminHeaders
        )

        const orders = await completeSplitOrderGroupCheckout({
          container: appContainer,
          api,
          storeHeaders,
          regionId: region.id,
          salesChannelId: salesChannel.id,
          email: customer.customer.email!,
          offerIds: [ownRate.offer.id, defaultOnly.offer.id],
        })
        expect(orders).toHaveLength(2)

        const query = appContainer.resolve(ContainerRegistrationKeys.QUERY)
        const { data: placed } = await query.graph({
          entity: "order",
          filters: { id: orders.map((order) => order.id) },
          fields: ["id", "subtotal", "items.id", "items.offer.seller_id"],
        })

        const charged: Record<string, { code: string; rate: number }> = {}
        for (const item of placed.flatMap((order) => order.items ?? [])) {
          const [line] = await commission.listCommissionLines({
            item_id: item!.id,
          })
          charged[(item as { offer?: { seller_id: string } }).offer!.seller_id] =
            { code: line.code, rate: Number(line.rate) }
        }

        expect(charged).toEqual({
          [ownRate.sellerId]: { code: "ONE_SELLER", rate: SELLER_RATE },
          [defaultOnly.sellerId]: { code: "default", rate: DEFAULT_RATE },
        })
      })
    })
  },
})
