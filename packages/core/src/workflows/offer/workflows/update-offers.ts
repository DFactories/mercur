import {
  createHook,
  createWorkflow,
  transform,
  when,
  WorkflowResponse,
  type Hook,
  type ReturnWorkflow,
} from "@medusajs/framework/workflows-sdk"
import { AdditionalData } from "@medusajs/framework/types"
import { emitEventStep } from "@medusajs/medusa/core-flows"
import { UpdateOfferDTO, OfferDTO } from "@mercurjs/types"

import { updateOffersStep, validateOfferConditionsStep } from "../steps"
import { upsertOfferPricesWorkflow } from "./upsert-offer-prices"
import { OfferWorkflowEvents } from "../../events"

export type UpdateOffersWorkflowInput = {
  offers: UpdateOfferDTO[]
} & AdditionalData

export type UpdateOffersWorkflowHooks = [
  Hook<"validate", { input: UpdateOffersWorkflowInput }, unknown>,
  Hook<
    "offersUpdated",
    {
      offers: OfferDTO[]
      additional_data: Record<string, unknown> | undefined
    },
    unknown
  >,
]

export const updateOffersWorkflowId = "update-offers"

export const updateOffersWorkflow: ReturnWorkflow<
  UpdateOffersWorkflowInput,
  OfferDTO[],
  UpdateOffersWorkflowHooks
> = createWorkflow(
  updateOffersWorkflowId,
  function (input: UpdateOffersWorkflowInput) {
    const validate = createHook("validate", { input })

    const conditionIds = transform(input, ({ offers }) =>
      offers
        .map((o) => o.condition_id)
        .filter((id): id is string => !!id),
    )

    validateOfferConditionsStep({ condition_ids: conditionIds })

    const rowUpdates = transform(input, ({ offers }) =>
      offers.map((o) => ({
        id: o.id,
        sku: o.sku,
        shipping_profile_id: o.shipping_profile_id,
        manage_inventory: o.manage_inventory,
        allow_backorder: o.allow_backorder,
        leadtime_to_ship: o.leadtime_to_ship,
        condition_id: o.condition_id,
        metadata: o.metadata,
      })),
    )

    const offerPrices = transform({ input }, ({ input }) => ({
      offers: input.offers
        .filter((o) => Array.isArray(o.prices))
        .map((o) => ({ id: o.id, prices: o.prices ?? [] })),
    }))

    // Prices before the row update, not after it as upstream orders them: the
    // price workflow is what proves every offer resolves and every price row is
    // ownable. With the row update first, a request that was always going to
    // fail (a deleted offer, a variant with no PriceSet, a price row belonging
    // to another offer) had its sku/shipping/metadata half written before the
    // refusal.
    when({ offerPrices }, ({ offerPrices }) => offerPrices.offers.length > 0).then(
      () => {
        upsertOfferPricesWorkflow.runAsStep({ input: offerPrices })
      },
    )

    const offers = updateOffersStep(rowUpdates)

    const eventData = transform({ offers }, ({ offers }) =>
      offers.map((o) => ({ id: o.id, product_id: o.product_id })),
    )

    emitEventStep({
      eventName: OfferWorkflowEvents.UPDATED,
      data: eventData,
    })

    const offersUpdated = createHook("offersUpdated", {
      offers,
      additional_data: input.additional_data,
    })

    return new WorkflowResponse(offers, {
      hooks: [validate, offersUpdated],
    })
  },
)
