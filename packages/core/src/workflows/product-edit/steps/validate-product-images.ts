import { MedusaError } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"

export const validateProductImagesStepId = "pc-validate-product-images"

type ValidateProductImagesStepInput = {
  /** Image ids a variant edit adds or takes off. */
  image_ids: string[]
  /** The edited product's own images. */
  images: Array<{ id: string } | null | undefined>
}

/**
 * Every image a variant edit adds or takes off must be one of the product's
 * own. Medusa links any image to a variant without checking it, so a store
 * could name another product's image under its own variant and take it off
 * that product's variants.
 */
export const validateProductImagesStep = createStep(
  validateProductImagesStepId,
  async ({ image_ids, images }: ValidateProductImagesStepInput) => {
    const found = new Set((images ?? []).map((image) => image?.id).filter(Boolean))
    const missing = image_ids.find((id) => !found.has(id))

    if (missing) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `Image with id ${missing} was not found`,
      )
    }

    return new StepResponse(void 0)
  },
)
