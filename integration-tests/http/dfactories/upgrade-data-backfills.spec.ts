import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  IOrderModuleService,
  IPricingModuleService,
  IPromotionModuleService,
  IRegionModuleService,
  MedusaContainer,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { MercurModules, PayoutStatus } from "@mercurjs/types"
import { createOrRefreshSellerPayoutAccountWorkflow } from "@mercurjs/core/workflows"
import backfillSellerRegions from "@mercurjs/core/migration-scripts/backfill-seller-regions"
import backfillPayoutOrders from "@mercurjs/core/migration-scripts/backfill-payout-orders"
import backfillOfferLinks from "@mercurjs/core/migration-scripts/backfill-offer-links"
import scopeSellerPromotions from "@mercurjs/core/migration-scripts/scope-seller-promotions"

import { createSellerUser } from "../../helpers/create-seller-user"

jest.setTimeout(180000)

type SellerService = {
  createSellers: (
    data: { name: string; handle: string; currency_code: string }[]
  ) => Promise<{ id: string }[]>
}

type OfferService = {
  createOffers: (
    data: {
      seller_id: string
      variant_id: string
      product_id: string
      shipping_profile_id: string
      sku: string
      created_by: string
    }[]
  ) => Promise<{ id: string }[]>
  softDeleteOffers: (ids: string[]) => Promise<unknown>
}

type PgConnection = {
  raw: (
    sql: string,
    bindings: string[]
  ) => Promise<{ rows: { offer_id: string; target: string }[] }>
}

type PayoutService = {
  createPayouts: (data: Record<string, unknown>) => Promise<{ id: string }>
  listPayouts: (
    filters: { id: string[] },
    config: { select: string[] }
  ) => Promise<{ id: string; order_id: string | null; metadata: Record<string, unknown> | null }[]>
}

medusaIntegrationTestRunner({
  testSuite: ({ getContainer }) => {
    describe("upgrade data backfills", () => {
      let container: MedusaContainer

      beforeAll(() => {
        container = getContainer()
      })

      it("links each seller without a region to the live regions of the currencies it uses", async () => {
        const regionModule: IRegionModuleService = container.resolve(
          Modules.REGION
        )
        const sellerModule = container.resolve<SellerService>(
          MercurModules.SELLER
        )
        const link = container.resolve(ContainerRegistrationKeys.LINK)
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const tag = `t${Date.now()}`

        const [euroA, euroB, euroGone, dollar] = await regionModule.createRegions([
          { name: `Euro A ${tag}`, currency_code: "eur" },
          { name: `Euro B ${tag}`, currency_code: "eur" },
          { name: `Euro Gone ${tag}`, currency_code: "eur" },
          { name: `Dollar ${tag}`, currency_code: "usd" },
        ])
        await regionModule.softDeleteRegions([euroGone.id])

        const [unlinked, chosen, orphan, priced] = await sellerModule.createSellers([
          { name: `Unlinked ${tag}`, handle: `unlinked-${tag}`, currency_code: "EUR" },
          { name: `Chosen ${tag}`, handle: `chosen-${tag}`, currency_code: "usd" },
          { name: `Orphan ${tag}`, handle: `orphan-${tag}`, currency_code: "jpy" },
          { name: `Priced ${tag}`, handle: `priced-${tag}`, currency_code: "jpy" },
        ])

        // A store whose own currency has no region but whose offer sells in
        // euro keeps that price editable.
        const [offer] = await container
          .resolve<OfferService>(MercurModules.OFFER)
          .createOffers([
            {
              seller_id: priced.id,
              variant_id: `variant_${tag}`,
              product_id: `prod_${tag}`,
              shipping_profile_id: `sp_${tag}`,
              sku: `PRICED-${tag}`,
              created_by: `mem_${tag}`,
            },
          ])
        const pricingModule: IPricingModuleService = container.resolve(
          Modules.PRICING
        )
        const [priceSet] = await pricingModule.createPriceSets([
          { prices: [{ amount: 10, currency_code: "EUR" }] },
        ])
        const [price] = await pricingModule.listPrices({
          price_set_id: [priceSet.id],
        })
        await link.create({
          [MercurModules.OFFER]: { offer_id: offer.id },
          [Modules.PRICING]: { price_id: price.id },
        })

        await link.create({
          [Modules.REGION]: { region_id: euroA.id },
          [MercurModules.SELLER]: { seller_id: chosen.id },
        })

        await backfillSellerRegions({ container, args: [] })

        const { data: links } = await query.graph({
          entity: "region_seller",
          fields: ["region_id", "seller_id"],
          filters: { seller_id: [unlinked.id, chosen.id, orphan.id, priced.id] },
        })
        const regionsOf = (sellerId: string) =>
          links
            .filter((l) => l.seller_id === sellerId)
            .map((l) => l.region_id)
            .sort()

        expect(regionsOf(unlinked.id)).toEqual([euroA.id, euroB.id].sort())
        expect(regionsOf(chosen.id)).toEqual([euroA.id])
        expect(regionsOf(orphan.id)).toEqual([])
        expect(regionsOf(priced.id)).toEqual([euroA.id, euroB.id].sort())
        expect(regionsOf(unlinked.id)).not.toContain(dollar.id)
      })

      it("gives each order's order_id to its most settled payout", async () => {
        const orderModule: IOrderModuleService = container.resolve(Modules.ORDER)
        const payoutService = container.resolve<PayoutService>(
          MercurModules.PAYOUT
        )
        const link = container.resolve(ContainerRegistrationKeys.LINK)
        const { seller } = await createSellerUser(container, {
          email: `backfill-payouts-${Date.now()}@test.com`,
          name: "Backfill Payouts Seller",
        })
        const {
          result: { account_id },
        } = await createOrRefreshSellerPayoutAccountWorkflow(container).run({
          input: { seller_id: seller.id },
        })

        const [transferOrder, linkedOrder, retriedOrder] =
          await orderModule.createOrders([
            { currency_code: "usd", email: "a@test.com" },
            { currency_code: "usd", email: "b@test.com" },
            { currency_code: "usd", email: "c@test.com" },
          ])

        const create = (input: Record<string, unknown>) =>
          payoutService.createPayouts({
            account_id,
            amount: 100,
            currency_code: "usd",
            ...input,
          })

        // The payout migration hands the order to the oldest transfer, here a
        // failed attempt whose retry was paid.
        const failedTransfer = await create({
          order_id: transferOrder.id,
          status: PayoutStatus.FAILED,
          data: { transfer_group: transferOrder.id },
        })
        const paidTransfer = await create({
          status: PayoutStatus.PAID,
          data: { transfer_group: transferOrder.id },
        })

        const abortedLinked = await create({ status: PayoutStatus.ABORTED, data: {} })
        const pendingLinked = await create({ status: PayoutStatus.PENDING, data: {} })
        for (const payout of [abortedLinked, pendingLinked]) {
          await link.create({
            [Modules.ORDER]: { order_id: linkedOrder.id },
            [MercurModules.PAYOUT]: { payout_id: payout.id },
          })
        }

        const failedEcho = await create({
          status: PayoutStatus.FAILED,
          data: { order_id: retriedOrder.id },
        })
        const unknownOrder = await create({
          status: PayoutStatus.PAID,
          data: { transfer_group: "order_not_in_this_marketplace" },
        })
        const bare = await create({ status: PayoutStatus.PAID, data: {} })

        await backfillPayoutOrders({ container, args: [] })

        const payouts = await payoutService.listPayouts(
          {
            id: [
              failedTransfer.id,
              paidTransfer.id,
              abortedLinked.id,
              pendingLinked.id,
              failedEcho.id,
              unknownOrder.id,
              bare.id,
            ],
          },
          { select: ["id", "order_id", "metadata"] }
        )
        const orderOf = (id: string) =>
          payouts.find((payout) => payout.id === id)?.order_id ?? null
        const tagsOf = (id: string) =>
          payouts.find((payout) => payout.id === id)?.metadata ?? null

        expect(orderOf(paidTransfer.id)).toEqual(transferOrder.id)
        expect(orderOf(failedTransfer.id)).toBeNull()
        expect(orderOf(pendingLinked.id)).toEqual(linkedOrder.id)
        expect(orderOf(abortedLinked.id)).toBeNull()
        expect(orderOf(failedEcho.id)).toEqual(retriedOrder.id)
        expect(orderOf(unknownOrder.id)).toBeNull()
        expect(orderOf(bare.id)).toBeNull()

        expect(tagsOf(failedTransfer.id)).toEqual({ duplicate_of_order_id: transferOrder.id })
        expect(tagsOf(abortedLinked.id)).toEqual({ duplicate_of_order_id: linkedOrder.id })
        expect(tagsOf(unknownOrder.id)).toEqual({ unattributed_at_upgrade: true })
        expect(tagsOf(bare.id)).toEqual({ unattributed_at_upgrade: true })
        expect(tagsOf(paidTransfer.id)).toBeNull()
      })

      it("gives each live offer made before the link tables its seller and product rows, once", async () => {
        const offerModule = container.resolve<OfferService>(MercurModules.OFFER)
        const knex = container.resolve<PgConnection>(
          ContainerRegistrationKeys.PG_CONNECTION
        )
        const tag = `t${Date.now()}`
        const [seller] = await container
          .resolve<SellerService>(MercurModules.SELLER)
          .createSellers([
            { name: `Linked ${tag}`, handle: `linked-${tag}`, currency_code: "usd" },
          ])
        const offer = (sku: string) => ({
          seller_id: seller.id,
          variant_id: `variant_${tag}`,
          product_id: `prod_${tag}`,
          shipping_profile_id: `sp_${tag}`,
          sku: `${sku}-${tag}`,
          created_by: `mem_${tag}`,
        })
        const [live, gone] = await offerModule.createOffers([
          offer("LIVE"),
          offer("GONE"),
        ])
        await offerModule.softDeleteOffers([gone.id])

        await backfillOfferLinks({ container, args: [] })
        await backfillOfferLinks({ container, args: [] })

        const rowsOf = async (table: string, column: string) =>
          (
            await knex.raw(
              `select offer_id, "${column}" as target from "${table}" where offer_id in (?, ?)`,
              [live.id, gone.id]
            )
          ).rows

        expect(await rowsOf("offer_seller", "seller_id")).toEqual([
          { offer_id: live.id, target: seller.id },
        ])
        expect(await rowsOf("offer_product", "product_id")).toEqual([
          { offer_id: live.id, target: `prod_${tag}` },
        ])
      })

      it("gives a store's promotion made before seller rules the rule of its target, once, and leaves the platform's alone", async () => {
        const promotionModule: IPromotionModuleService = container.resolve(
          Modules.PROMOTION
        )
        const link = container.resolve(ContainerRegistrationKeys.LINK)
        const tag = `t${Date.now()}`
        const [seller] = await container
          .resolve<SellerService>(MercurModules.SELLER)
          .createSellers([
            { name: `Scoped ${tag}`, handle: `scoped-${tag}`, currency_code: "usd" },
          ])
        const promotion = (
          code: string,
          target_type: "items" | "shipping_methods"
        ) => ({
          code: `${code}-${tag}`.toUpperCase(),
          type: "standard" as const,
          status: "active" as const,
          application_method: {
            type: "percentage" as const,
            target_type,
            allocation: "across" as const,
            value: 10,
          },
        })
        const created = await promotionModule.createPromotions([
          promotion("items", "items"),
          promotion("shipping", "shipping_methods"),
          promotion("platform", "items"),
        ])
        const [onItems, onShipping, platform] = ["items", "shipping", "platform"].map(
          (code) => created.find((p) => p.code?.startsWith(code.toUpperCase()))!
        )
        for (const { id } of [onItems, onShipping]) {
          await link.create({
            [Modules.PROMOTION]: { promotion_id: id },
            [MercurModules.SELLER]: { seller_id: seller.id },
          })
        }

        await scopeSellerPromotions({ container, args: [] })
        await scopeSellerPromotions({ container, args: [] })

        const promotions = await promotionModule.listPromotions(
          { id: [onItems.id, onShipping.id, platform.id] },
          {
            relations: [
              "application_method.target_rules",
              "application_method.target_rules.values",
            ],
          }
        )
        const rulesOf = (id: string) =>
          (
            promotions.find((p) => p.id === id)?.application_method
              ?.target_rules ?? []
          ).map((rule) => ({
            attribute: rule.attribute,
            operator: rule.operator,
            values: (rule.values ?? []).map((value) => value.value),
          }))

        expect(rulesOf(onItems.id)).toEqual([
          {
            attribute: "items.offer.seller_id",
            operator: "eq",
            values: [seller.id],
          },
        ])
        expect(rulesOf(onShipping.id)).toEqual([
          {
            attribute: "shipping_methods.metadata.seller_id",
            operator: "eq",
            values: [seller.id],
          },
        ])
        expect(rulesOf(platform.id)).toEqual([])
      })
    })
  },
})
