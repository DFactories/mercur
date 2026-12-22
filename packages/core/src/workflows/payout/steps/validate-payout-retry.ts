import { MedusaError } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { PayoutStatus } from "@mercurjs/types"

import {
  LegacyPayoutMetadata,
  PayoutOrder,
  UnattributedPayout,
  retryCoveredByUnattributedPayout,
} from "../utils/payout-amounts"

export type ValidatePayoutRetryStepInput = {
  payout: {
    id: string
    status: PayoutStatus
    order_id?: string | null
    account_id?: string | null
    seller?: { id: string } | null
    metadata?: Record<string, unknown> | null
  }
  /** For a pending payout of an order: that order and the pre-upgrade payouts that name no order. */
  held_back?: {
    order?: Pick<PayoutOrder, "created_at" | "seller"> | null
    unattributed_payouts: UnattributedPayout[]
  } | null
}

export const RETRYABLE_PAYOUT_STATUSES = [PayoutStatus.FAILED, PayoutStatus.ON_HOLD, PayoutStatus.PENDING]

export const validatePayoutRetryStepId = "validate-payout-retry"

export const validatePayoutRetryStep = createStep(
  validatePayoutRetryStepId,
  async ({ payout, held_back }: ValidatePayoutRetryStepInput) => {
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

    // createOrderPayoutsWorkflow holds such an order back; sending its
    // pending payout from here would go around that.
    if (held_back && retryCoveredByUnattributedPayout(payout, held_back.order, held_back.unattributed_payouts)) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Payout ${payout.id} cannot be retried: a payout made before the upgrade that names no order may have settled its order. Name that payout's order first`
      )
    }

    return new StepResponse(void 0)
  }
)
