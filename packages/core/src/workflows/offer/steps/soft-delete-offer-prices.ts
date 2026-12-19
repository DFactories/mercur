import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

/**
 * Every price pinned to the offers by their `offer_id` rule: the offers' own
 * rows in the variants' shared price sets, and any price-list row pinned to
 * them. The variant's price set outlives an offer, so these stayed live.
 */
export const findOfferPriceIds = async (
  container: MedusaContainer,
  offerIds: string[],
): Promise<string[]> => {
  if (!offerIds.length) {
    return []
  }
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "price",
    fields: ["id"],
    filters: { price_rules: { attribute: "offer_id", value: offerIds } },
  })
  return (data as { id: string }[]).map((p) => p.id)
}

export const softDeleteOfferPricesStepId = "soft-delete-offer-prices"

export const softDeleteOfferPricesStep = createStep(
  softDeleteOfferPricesStepId,
  async (offerIds: string[], { container }) => {
    const ids = await findOfferPriceIds(container, offerIds ?? [])
    if (ids.length) {
      await container.resolve(Modules.PRICING).softDeletePrices(ids)
    }
    return new StepResponse(void 0, ids)
  },
  async (ids, { container }) => {
    if (!ids?.length) {
      return
    }
    await container.resolve(Modules.PRICING).restorePrices(ids)
  },
)
