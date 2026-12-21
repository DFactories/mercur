import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"

import { refuseSecondPlaceholderVariant } from "./normalize-variant-options"

export const validatePlaceholderVariantsStepId = "pc-validate-placeholder-variants"

/**
 * Counted again on confirm, against the live product: another request
 * confirmed since this one was filed may have taken the placeholder's place.
 * Refused before anything is written.
 */
export const validatePlaceholderVariantsStep = createStep(
  validatePlaceholderVariantsStepId,
  async (
    input: {
      creates: Array<Record<string, unknown> & { product_id: string }>
      deletes: string[]
    },
    { container },
  ) => {
    const removed = new Set<unknown>(input.deletes)
    for (const productId of new Set(input.creates.map((c) => c.product_id))) {
      await refuseSecondPlaceholderVariant(container, productId, {
        removed,
        adds: input.creates.filter((c) => c.product_id === productId),
      })
    }
    return new StepResponse(void 0)
  },
)
