import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"

export const validateRequestedVariantsStepId = "pc-validate-requested-variants"

export const REQUEST_EDITS_MISSING_VARIANT_MESSAGE =
  "apiErrors.product.requestEditsMissingVariant"

type ValidateRequestedVariantsStepInput = {
  /** The variants the request updates, removes or links images to. */
  variant_ids: string[]
}

/**
 * The operator, or another store's confirmed request, can remove a variant a
 * pending request still edits. Its update then fails after the product
 * update, whose compensation does not bring images, tags or categories back,
 * and an image link lands on the removed variant. Such a confirm is refused
 * before anything is written.
 */
export const validateRequestedVariantsStep = createStep(
  validateRequestedVariantsStepId,
  async ({ variant_ids }: ValidateRequestedVariantsStepInput, { container }) => {
    if (!variant_ids.length) {
      return new StepResponse(void 0)
    }

    const { data } = await container
      .resolve(ContainerRegistrationKeys.QUERY)
      .graph({
        entity: "variant",
        fields: ["id"],
        filters: { id: variant_ids },
      })
    const live = new Set((data as { id: string }[]).map(({ id }) => id))

    if (variant_ids.some((id) => !live.has(id))) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        REQUEST_EDITS_MISSING_VARIANT_MESSAGE,
      )
    }

    return new StepResponse(void 0)
  },
)
