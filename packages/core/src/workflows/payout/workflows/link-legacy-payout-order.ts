import { MedusaError, Modules } from "@medusajs/framework/utils"
import { StepResponse, WorkflowResponse, createStep, createWorkflow, transform } from "@medusajs/framework/workflows-sdk"
import { createRemoteLinkStep, useQueryGraphStep } from "@medusajs/medusa/core-flows"
import { MercurModules, PayoutDTO } from "@mercurjs/types"

import { updatePayoutsStep } from "../steps"
import {
  LegacyPayoutMetadata,
  PayoutOrder,
  UNATTRIBUTED_PAYOUT_FIELDS,
  UNATTRIBUTED_PAYOUT_STATUSES,
  UnattributedPayout,
  coveredByUnattributedPayout,
} from "../utils/payout-amounts"

export type LinkLegacyPayoutOrderWorkflowInput = {
  payout_id: string
  order_id: string
}

type LegacyPayout = UnattributedPayout & { order_id?: string | null; status: string }
type OrderToName = Pick<PayoutOrder, "id" | "created_at" | "seller">

export const validateLegacyPayoutOrderStepId = "validate-legacy-payout-order"

export const validateLegacyPayoutOrderStep = createStep(
  validateLegacyPayoutOrderStepId,
  async ({ payout, order, existing }: { payout: LegacyPayout; order: OrderToName; existing: { id: string }[] }) => {
    if (payout.order_id) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Payout ${payout.id} already names order ${payout.order_id}`)
    }
    if (!payout.metadata?.[LegacyPayoutMetadata.UNATTRIBUTED]) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Payout ${payout.id} is not a pre-upgrade payout that names no order`
      )
    }
    if (!(UNATTRIBUTED_PAYOUT_STATUSES as string[]).includes(payout.status)) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Payout ${payout.id} is ${payout.status} and moved no money, so it settles no order`
      )
    }
    if (existing.length) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Order ${order.id} already has payout ${existing[0].id}`)
    }
    if (!coveredByUnattributedPayout(order, [payout])) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Payout ${payout.id} is not of the seller of order ${order.id}, or was made before the order was placed`
      )
    }

    return new StepResponse(void 0)
  }
)

export const linkLegacyPayoutOrderWorkflowId = "link-legacy-payout-order"

/**
 * Names the order of a payout made before the upgrade that backfill-payout-orders
 * could not tie to one. Until then createOrderPayoutsWorkflow skips the seller's
 * orders placed before that payout; run it again for them afterwards (its
 * `unattributed_order_ids` lists them).
 */
export const linkLegacyPayoutOrderWorkflow = createWorkflow(
  linkLegacyPayoutOrderWorkflowId,
  function (input: LinkLegacyPayoutOrderWorkflowInput) {
    const { data: payout } = useQueryGraphStep({
      entity: "payout",
      fields: [...UNATTRIBUTED_PAYOUT_FIELDS, "order_id"],
      filters: { id: input.payout_id },
      options: { isList: false, throwIfKeyNotFound: true },
    }).config({ name: "legacy-payout-query" })

    const { data: order } = useQueryGraphStep({
      entity: "order",
      fields: ["id", "created_at", "seller.id", "seller.payout_account.id"],
      filters: { id: input.order_id },
      options: { isList: false, throwIfKeyNotFound: true },
    }).config({ name: "legacy-payout-order-query" })

    const { data: existing } = useQueryGraphStep({
      entity: "payout",
      fields: ["id"],
      filters: { order_id: input.order_id },
    }).config({ name: "order-payout-query" })

    validateLegacyPayoutOrderStep(
      transform({ payout, order, existing }, ({ payout, order, existing }) => ({
        payout: payout as unknown as LegacyPayout,
        order: order as unknown as OrderToName,
        existing: existing as unknown as { id: string }[],
      }))
    )

    createRemoteLinkStep([
      {
        [Modules.ORDER]: { order_id: input.order_id },
        [MercurModules.PAYOUT]: { payout_id: input.payout_id },
      },
    ])

    const updated = updatePayoutsStep(
      transform({ input, payout }, ({ input, payout }) => [
        {
          id: input.payout_id,
          order_id: input.order_id,
          metadata: {
            ...((payout as unknown as LegacyPayout).metadata ?? {}),
            order_named_after_upgrade: true,
          },
        },
      ])
    )

    return new WorkflowResponse(transform({ updated }, ({ updated }) => updated[0] as PayoutDTO))
  }
)
