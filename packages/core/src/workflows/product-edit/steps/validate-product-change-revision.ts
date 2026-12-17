import { MedusaError } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"

export const validateProductChangeRevisionStepId =
  "pc-validate-product-change-revision"

export const REQUEST_CHANGED_SINCE_REVIEW_MESSAGE =
  "apiErrors.product.requestChangedSinceReview"

type ValidateProductChangeRevisionStepInput = {
  changes: { id: string; actions?: { id: string }[] | null }[]
  revisions?: Record<string, number>
}

/**
 * A store can add to its open request while the operator reviews it. The
 * operator's confirm or decline carries the number of actions the request held
 * when it was shown, and is refused once the request holds another number, so
 * nothing is applied or declined unseen. Actions are only ever added to an open
 * request; a save that fails takes back its own.
 */
export const validateProductChangeRevisionStep = createStep(
  validateProductChangeRevisionStepId,
  async ({ changes, revisions }: ValidateProductChangeRevisionStepInput) => {
    for (const change of changes) {
      const seen = revisions?.[change.id]
      if (seen !== undefined && seen !== (change.actions?.length ?? 0)) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          REQUEST_CHANGED_SINCE_REVIEW_MESSAGE,
        )
      }
    }
    return new StepResponse(void 0)
  },
)
