import type { BigNumberInput } from "@medusajs/framework/types"
import {
  MathBN,
  MedusaError,
  OrderChangeStatus,
  OrderStatus,
} from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  when,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import {
  acquireLockStep,
  addOrderTransactionStep,
  releaseLockStep,
  useQueryGraphStep,
} from "@medusajs/medusa/core-flows"

import { resolveOrderPaymentCollections } from "../utils/split-order-payment-group"
import { refundPaymentWorkflow } from "./payment-hooks"

/**
 * The refund of an order.
 */
export type RefundOrderPaymentWorkflowInput = {
  /**
   * The ID of the order the refund is for.
   */
  order_id: string
  /**
   * The ID of the payment to refund: the order's own, or the cart payment
   * the cart's orders share.
   */
  payment_id: string
  /**
   * The amount to refund. Defaults to what the order was paid and has not
   * been refunded.
   */
  amount?: BigNumberInput
  /**
   * The ID of the user or seller that refunded.
   */
  created_by?: string
  /**
   * The note to attach to the refund.
   */
  note?: string
  /**
   * The ID of the refund reason to attach to the refund.
   */
  refund_reason_id?: string
  /**
   * Passed to the payment provider, so a retried refund is not sent twice.
   */
  idempotency_key?: string
}

type OrderToRefund = {
  id: string
  status: string
  currency_code: string
  summary?: Record<string, BigNumberInput | undefined> | null
  payment_collections?: { payments?: { id: string }[] | null }[]
  cart?: {
    payment_collection?: {
      metadata?: Record<string, unknown> | null
      payments?: { id: string }[] | null
    } | null
  } | null
}

type PaymentToRefund = {
  id: string
  currency_code: string
  payment_collection?: { order?: { id: string } | null } | null
  refunds?: { id: string; amount: BigNumberInput; raw_amount?: BigNumberInput }[] | null
}

const ORDER_FIELDS = [
  "id",
  "status",
  "currency_code",
  "summary",
  "payment_collections.payments.id",
  "cart.payment_collection.metadata",
  "cart.payment_collection.payments.id",
]

const PAYMENT_FIELDS = [
  "id",
  "currency_code",
  "payment_collection.order.id",
  "refunds.id",
  "refunds.amount",
  "refunds.raw_amount",
]

const LOCK_TIMEOUT_SECONDS = 30
const LOCK_TTL_SECONDS = 120

export const validateOrderRefundStepId = "validate-order-refund"
/**
 * This step checks that the payment pays the order and returns the amount to
 * refund: the one asked for, or what the order was paid and has not been
 * refunded. It refuses more than that, since a payment shared by a cart's
 * orders holds the other orders' money too.
 */
export const validateOrderRefundStep = createStep(
  validateOrderRefundStepId,
  async ({
    order,
    payment_id,
    amount,
    has_open_change,
  }: {
    order: OrderToRefund
    payment_id: string
    amount?: BigNumberInput
    has_open_change: boolean
  }) => {
    const payments = (
      resolveOrderPaymentCollections(order) as OrderToRefund["payment_collections"]
    )?.flatMap((collection) => collection?.payments ?? [])

    if (!payments?.some((payment) => payment.id === payment_id)) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `Payment ${payment_id} does not pay order ${order.id}`
      )
    }

    // Medusa writes the refund's credit line, an order change, after the money
    // has moved, and an order with another change open refuses it only then.
    // A canceled order takes no credit line (the payment-hooks patch).
    if (has_open_change && order.status !== OrderStatus.CANCELED) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Order ${order.id} has a change in progress: confirm or cancel it before refunding`
      )
    }

    const summary = order.summary ?? {}
    const refundable = MathBN.sub(
      summary.raw_paid_total ?? summary.paid_total ?? 0,
      summary.raw_refunded_total ?? summary.refunded_total ?? 0
    )

    if (!MathBN.gt(refundable, 0)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Order ${order.id} has no payment left to refund`
      )
    }

    if (amount !== undefined && MathBN.gt(amount, refundable)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Cannot refund more than order ${order.id} was paid: ${MathBN.convert(
          refundable
        ).toString()} is left to refund`
      )
    }

    // A string, not a BigNumber: the exported step's declared type cannot
    // name bignumber.js (TS2742 in the declaration build).
    return new StepResponse(MathBN.convert(amount ?? refundable).toString())
  }
)

export const refundOrderPaymentWorkflowId = "refund-order-payment"
/**
 * This workflow refunds an order from its payment, or from the payment of the
 * cart it was placed from, which pays all of the cart's orders while
 * `split_order_payments` is off. The refund is capped at what the order was
 * paid and has not been refunded, and booked on that order alone.
 *
 * @example
 * const { result } = await refundOrderPaymentWorkflow(container)
 * .run({
 *   input: {
 *     order_id: "order_123",
 *     payment_id: "pay_123",
 *     amount: 1000,
 *   }
 * })
 *
 * @summary
 *
 * Refund an order's share of a payment.
 */
export const refundOrderPaymentWorkflow = createWorkflow(
  refundOrderPaymentWorkflowId,
  (input: RefundOrderPaymentWorkflowInput) => {
    // Per payment: the cap and the refunds booked below are read before the
    // refund and must not interleave with another refund of the same payment.
    const lockKey = transform(
      { input },
      ({ input }) => `refund-order-payment:${input.payment_id}`
    )

    acquireLockStep({
      key: lockKey,
      timeout: LOCK_TIMEOUT_SECONDS,
      ttl: LOCK_TTL_SECONDS,
      executeOnSubWorkflow: true,
    })

    const { data: orders } = useQueryGraphStep({
      entity: "order",
      fields: ORDER_FIELDS,
      filters: { id: input.order_id },
      options: { throwIfKeyNotFound: true },
    }).config({ name: "get-order" })

    const { data: paymentsBefore } = useQueryGraphStep({
      entity: "payment",
      fields: PAYMENT_FIELDS,
      filters: { id: input.payment_id },
      options: { throwIfKeyNotFound: true },
    }).config({ name: "get-payment-before-refund" })

    // The same statuses Medusa refuses a second change on.
    const { data: openChanges } = useQueryGraphStep({
      entity: "order_change",
      fields: ["id"],
      filters: {
        order_id: input.order_id,
        status: [OrderChangeStatus.PENDING, OrderChangeStatus.REQUESTED],
      },
    }).config({ name: "get-open-order-changes" })

    const amount = validateOrderRefundStep({
      order: transform({ orders }, ({ orders }) => orders[0] as OrderToRefund),
      payment_id: input.payment_id,
      amount: input.amount,
      has_open_change: transform(
        { openChanges },
        ({ openChanges }) => openChanges.length > 0
      ),
    })

    const refundInput = transform({ input, amount }, ({ input, amount }) => ({
      payment_id: input.payment_id,
      order_id: input.order_id,
      amount,
      created_by: input.created_by,
      note: input.note,
      refund_reason_id: input.refund_reason_id,
      idempotency_key: input.idempotency_key,
    }))

    const payment = refundPaymentWorkflow.runAsStep({ input: refundInput })

    // Medusa books the refund on an order linked to the payment's collection.
    // A cart's collection is linked to no order, so the refund is booked here.
    when(
      "book-refund-on-order",
      { paymentsBefore },
      ({ paymentsBefore }) =>
        !(paymentsBefore[0] as PaymentToRefund).payment_collection?.order?.id
    ).then(() => {
      const { data: paymentsAfter } = useQueryGraphStep({
        entity: "payment",
        fields: PAYMENT_FIELDS,
        filters: { id: input.payment_id },
      }).config({ name: "get-payment-after-refund" })

      const transactions = transform(
        { input, paymentsBefore, paymentsAfter },
        ({ input, paymentsBefore, paymentsAfter }) => {
          const before = new Set(
            ((paymentsBefore[0] as PaymentToRefund).refunds ?? []).map(
              (refund) => refund.id
            )
          )
          const after = paymentsAfter[0] as PaymentToRefund

          return (after.refunds ?? [])
            .filter((refund) => !before.has(refund.id))
            .map((refund) => ({
              order_id: input.order_id,
              amount: MathBN.mult(refund.raw_amount ?? refund.amount, -1),
              currency_code: after.currency_code,
              reference: "refund",
              reference_id: refund.id,
            }))
        }
      )

      addOrderTransactionStep(transactions).config({
        name: "add-refund-order-transaction",
      })
    })

    releaseLockStep({ key: lockKey, executeOnSubWorkflow: true })

    return new WorkflowResponse(payment)
  }
)
