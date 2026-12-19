import { MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { PayoutStatus } from "@mercurjs/types"

import { LegacyPayoutMetadata } from "../utils/payout-amounts"

export type ValidatePayoutRetryStepInput = {
  payout: {
    id: string
    status: PayoutStatus
    order_id?: string | null
    metadata?: Record<string, unknown> | null
  }
}

export const RETRYABLE_PAYOUT_STATUSES = [PayoutStatus.FAILED, PayoutStatus.ON_HOLD, PayoutStatus.PENDING]

export const validatePayoutRetryStepId = "validate-payout-retry"

export const validatePayoutRetryStep = createStep(
  validatePayoutRetryStepId,
  async ({ payout }: ValidatePayoutRetryStepInput) => {
    if (!RETRYABLE_PAYOUT_STATUSES.includes(payout.status)) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Payout ${payout.id} is ${payout.status} and cannot be retried`
      )
    }

    // Its order is unknown, and that order may have been paid by another
    // payout; sending it again could pay the order twice.
    const legacy =
      payout.metadata?.[LegacyPayoutMetadata.UNATTRIBUTED] || payout.metadata?.[LegacyPayoutMetadata.DUPLICATE_OF]
    if (!payout.order_id && legacy) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Payout ${payout.id} was made before the upgrade and names no order, so it cannot be retried`
      )
    }

    return new StepResponse(void 0)
  }
)
