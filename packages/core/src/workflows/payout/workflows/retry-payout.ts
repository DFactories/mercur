import { WorkflowResponse, createWorkflow, transform, when } from "@medusajs/framework/workflows-sdk"
import { useQueryGraphStep } from "@medusajs/medusa/core-flows"
import { PayoutStatus } from "@mercurjs/types"

import { validatePayoutRetryStep } from "../steps"
import {
  PayoutOrder,
  UNATTRIBUTED_PAYOUT_FIELDS,
  UNATTRIBUTED_PAYOUT_STATUSES,
  UnattributedPayout,
} from "../utils/payout-amounts"
import { createOrderPayoutsWorkflow } from "./create-order-payouts"
import { processPayoutWorkflow } from "./process-payout"

export type RetryPayoutWorkflowInput = {
  id: string
}

export const retryPayoutWorkflowId = "retry-payout"

/**
 * Retries a failed, held or pending payout. A failed or held order payout is
 * re-decided from its order, so one on hold only goes out once the order is
 * ready. A pending payout, and any payout without an order, is sent as is,
 * except a pre-upgrade payout that names no order, and a pending payout of
 * an order such a payout may have settled.
 */
export const retryPayoutWorkflow = createWorkflow(retryPayoutWorkflowId, function (input: RetryPayoutWorkflowInput) {
  const { data: payout } = useQueryGraphStep({
    entity: "payout",
    fields: ["id", "status", "order_id", "account_id", "seller.id", "metadata"],
    filters: { id: input.id },
    options: { isList: false, throwIfKeyNotFound: true },
  }).config({ name: "retry-payout-query" })

  const heldBack = when(
    "pending-order-payout",
    { payout },
    ({ payout }) => !!payout.order_id && payout.status === PayoutStatus.PENDING
  ).then(() => {
    const { data: orders } = useQueryGraphStep({
      entity: "order",
      fields: ["id", "created_at", "seller.id", "seller.payout_account.id"],
      filters: transform({ payout }, ({ payout }) => ({ id: payout.order_id as string })),
    }).config({ name: "retry-payout-order-query" })

    const { data: unattributed } = useQueryGraphStep({
      entity: "payout",
      fields: UNATTRIBUTED_PAYOUT_FIELDS,
      filters: { order_id: null, status: UNATTRIBUTED_PAYOUT_STATUSES },
    }).config({ name: "retry-unattributed-payouts-query" })

    return transform({ orders, unattributed }, ({ orders, unattributed }) => ({
      order: (orders as unknown as Pick<PayoutOrder, "created_at" | "seller">[])[0],
      unattributed_payouts: unattributed as unknown as UnattributedPayout[],
    }))
  })

  validatePayoutRetryStep({ payout, held_back: heldBack })

  when(
    "redecide-order-payout",
    { payout },
    ({ payout }) => !!payout.order_id && payout.status !== PayoutStatus.PENDING
  ).then(() => {
    createOrderPayoutsWorkflow.runAsStep({
      input: transform({ payout }, ({ payout }) => ({ order_ids: [payout.order_id as string] })),
    })
  })

  when(
    "send-payout",
    { payout },
    ({ payout }) => !payout.order_id || payout.status === PayoutStatus.PENDING
  ).then(() => {
    processPayoutWorkflow.runAsStep({
      input: transform({ payout }, ({ payout }) => ({ payout_ids: [payout.id] })),
    })
  })

  return new WorkflowResponse(payout)
})
