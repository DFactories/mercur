import { MedusaError } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"

export const validateProductImagesStepId = "pc-validate-product-images"

type ValidateProductImagesStepInput = {
  /** Image ids an edit names. */
  image_ids: string[]
  /** The edited product's own images. */
  images: Array<{ id: string } | null | undefined>
}

/**
 * Every image an edit names must be one of the product's own. Medusa links any
 * image to a variant without checking it, so a store could name another
 * product's image under its own variant and take it off that product's
 * variants; and a product's images keep any id sent with them, so an unknown
 * one became the new image's id and a taken one failed only at the confirm.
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
