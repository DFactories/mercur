import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"

import { loadProductAxisState } from "../../product-attribute/utils/load-product-axis-state"
import {
  refuseSecondPlaceholderVariant,
  refuseTakenCombinations,
} from "./normalize-variant-options"

export const validateVariantCombinationsStepId =
  "pc-validate-variant-combinations"

/**
 * Checked again on confirm, against the live product: another request or the
 * operator may have taken a variant's place or values since this one was
 * filed, and Medusa refuses that only after the product update. Refused
 * before anything is written. Adds come before updates, the order the
 * workflow writes them in.
 */
export const validateVariantCombinationsStep = createStep(
  validateVariantCombinationsStepId,
  async (
    input: {
      creates: Array<Record<string, unknown> & { product_id: string }>
      updates: Array<Record<string, unknown> & { id: string }>
      deletes: string[]
    },
    { container },
  ) => {
    const removed = new Set<unknown>(input.deletes)
    const optionUpdates = input.updates.filter((u) => u.options !== undefined)

    const productOf = new Map<string, string>()
    if (optionUpdates.length) {
      const { data } = await container
        .resolve(ContainerRegistrationKeys.QUERY)
        .graph({
          entity: "variant",
          fields: ["id", "product_id"],
          filters: { id: optionUpdates.map((u) => u.id) },
        })
      for (const v of data as { id: string; product_id: string }[]) {
        productOf.set(v.id, v.product_id)
      }
    }

    const productIds = new Set([
      ...input.creates.map((c) => c.product_id),
      ...productOf.values(),
    ])
    for (const productId of productIds) {
      const state = await loadProductAxisState(container, productId)
      const adds = input.creates
        .filter((c) => c.product_id === productId)
        .map((c) => ({ title: c.title, options: c.options }))
      await refuseSecondPlaceholderVariant(
        container,
        productId,
        { removed, adds },
        state,
      )
      await refuseTakenCombinations(
        container,
        productId,
        {
          removed,
          held: [],
          candidates: [
            ...adds,
            ...optionUpdates
              .filter((u) => productOf.get(u.id) === productId)
              .map((u) => ({ variant_id: u.id, options: u.options })),
          ],
        },
        state,
      )
    }
    return new StepResponse(void 0)
  },
)
