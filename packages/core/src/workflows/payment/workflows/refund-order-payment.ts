import type { BigNumberInput } from "@medusajs/framework/types"
import {
  MathBN,
  MedusaError,
  OrderChangeStatus,
  OrderStatus,
<<<<<<< HEAD
=======
  PaymentEvents,
>>>>>>> origin/dfactories/2.3.1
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
<<<<<<< HEAD
=======
  createOrderCreditLinesWorkflow,
  emitEventStep,
  refundPaymentStep,
>>>>>>> origin/dfactories/2.3.1
  releaseLockStep,
  useQueryGraphStep,
} from "@medusajs/medusa/core-flows"

<<<<<<< HEAD
import { resolveOrderPaymentCollections } from "../utils/split-order-payment-group"
import { refundPaymentWorkflow } from "./payment-hooks"

=======
>>>>>>> origin/dfactories/2.3.1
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
<<<<<<< HEAD
   * The ID of the user or seller that refunded.
=======
   * The ID of the user that refunded.
>>>>>>> origin/dfactories/2.3.1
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
<<<<<<< HEAD
  /**
   * Passed to the payment provider, so a retried refund is not sent twice.
   */
  idempotency_key?: string
}

=======
}

type PaymentsOf = { payments?: { id: string }[] | null } | null

>>>>>>> origin/dfactories/2.3.1
type OrderToRefund = {
  id: string
  status: string
  currency_code: string
  summary?: Record<string, BigNumberInput | undefined> | null
<<<<<<< HEAD
  payment_collections?: { payments?: { id: string }[] | null }[]
  cart?: {
    payment_collection?: {
      metadata?: Record<string, unknown> | null
      payments?: { id: string }[] | null
    } | null
  } | null
=======
  payment_collections?: PaymentsOf[] | null
  cart?: { payment_collection?: PaymentsOf } | null
>>>>>>> origin/dfactories/2.3.1
}

type PaymentToRefund = {
  id: string
  currency_code: string
<<<<<<< HEAD
  payment_collection?: { order?: { id: string } | null } | null
=======
  payment_collection_id?: string | null
>>>>>>> origin/dfactories/2.3.1
  refunds?: { id: string; amount: BigNumberInput; raw_amount?: BigNumberInput }[] | null
}

const ORDER_FIELDS = [
  "id",
  "status",
  "currency_code",
  "summary",
  "payment_collections.payments.id",
<<<<<<< HEAD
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
=======
  "cart.payment_collection.payments.id",
]

const PAYMENT_FIELDS = ["id", "currency_code", "payment_collection_id", "refunds.id"]
>>>>>>> origin/dfactories/2.3.1

const LOCK_TIMEOUT_SECONDS = 30
const LOCK_TTL_SECONDS = 120

export const validateOrderRefundStepId = "validate-order-refund"
/**
 * This step checks that the payment pays the order and returns the amount to
 * refund: the one asked for, or what the order was paid and has not been
 * refunded. It refuses more than that, since a payment shared by a cart's
<<<<<<< HEAD
 * orders holds the other orders' money too.
=======
 * orders holds the other orders' money too, and it refuses an order with a
 * change open, which would refuse the refund's credit line only after the
 * money had moved.
>>>>>>> origin/dfactories/2.3.1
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
<<<<<<< HEAD
    const payments = (
      resolveOrderPaymentCollections(order) as OrderToRefund["payment_collections"]
    )?.flatMap((collection) => collection?.payments ?? [])

    if (!payments?.some((payment) => payment.id === payment_id)) {
=======
    // A store checkout's orders share the cart's payment and are linked to no
    // payment collection of their own; an order placed before keeps its link.
    const payments = [
      ...(order.payment_collections ?? []),
      order.cart?.payment_collection,
    ].flatMap((collection) => collection?.payments ?? [])

    if (!payments.some((payment) => payment.id === payment_id)) {
>>>>>>> origin/dfactories/2.3.1
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `Payment ${payment_id} does not pay order ${order.id}`
      )
    }

<<<<<<< HEAD
    // Medusa writes the refund's credit line, an order change, after the money
    // has moved, and an order with another change open refuses it only then.
    // A canceled order takes no credit line (the payment-hooks patch).
=======
    // A canceled order takes no credit line (see the workflow).
>>>>>>> origin/dfactories/2.3.1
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
<<<<<<< HEAD
 * cart it was placed from, which pays all of the cart's orders while
 * `split_order_payments` is off. The refund is capped at what the order was
 * paid and has not been refunded, and booked on that order alone.
=======
 * cart it was placed from, which pays all of the cart's orders. Medusa's
 * refundPaymentWorkflow finds its order only through the order↔payment
 * collection link, which such a payment never has, so it could refund no
 * order of a store checkout. The refund is capped at what the order was paid
 * and has not been refunded, and booked on that order alone.
 *
 * Medusa's own steps, in its own order: the money moves first, then the
 * refund is booked on the order and a credit line written. Everything that
 * could refuse the credit line is checked before the money moves.
>>>>>>> origin/dfactories/2.3.1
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

<<<<<<< HEAD
    const amount = validateOrderRefundStep({
      order: transform({ orders }, ({ orders }) => orders[0] as OrderToRefund),
=======
    const order = transform({ orders }, ({ orders }) => orders[0] as OrderToRefund)

    const amount = validateOrderRefundStep({
      order,
>>>>>>> origin/dfactories/2.3.1
      payment_id: input.payment_id,
      amount: input.amount,
      has_open_change: transform(
        { openChanges },
        ({ openChanges }) => openChanges.length > 0
      ),
    })

<<<<<<< HEAD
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

=======
    const refundReason = when(
      "fetch-refund-reason",
      { input },
      ({ input }) => !!input.refund_reason_id
    ).then(() => {
      const { data } = useQueryGraphStep({
        entity: "refund_reason",
        fields: ["id", "label", "code"],
        filters: { id: input.refund_reason_id },
        options: { throwIfKeyNotFound: true },
      }).config({ name: "get-refund-reason" })

      return transform({ data }, ({ data }) => data[0])
    })

    const payment = refundPaymentStep(
      transform({ input, amount }, ({ input, amount }) => ({
        payment_id: input.payment_id,
        amount,
        created_by: input.created_by,
        note: input.note,
        refund_reason_id: input.refund_reason_id,
      }))
    )

    // Only the refunds this run created: the payment of a cart also carries
    // the other orders' refunds.
    const transactions = transform(
      { input, paymentsBefore, payment },
      ({ input, paymentsBefore, payment }) => {
        const before = new Set(
          ((paymentsBefore[0] as PaymentToRefund).refunds ?? []).map(
            (refund) => refund.id
          )
        )

        return ((payment as PaymentToRefund).refunds ?? [])
          .filter((refund) => !before.has(refund.id))
          .map((refund) => ({
            order_id: input.order_id,
            amount: MathBN.mult(refund.raw_amount ?? refund.amount, -1),
            currency_code: (payment as PaymentToRefund).currency_code,
            reference: "refund",
            reference_id: refund.id,
          }))
      }
    )

    addOrderTransactionStep(transactions).config({
      name: "add-refund-order-transaction",
    })

    // Medusa's own amount: the part of the refund the order does not already
    // owe the customer. A canceled order takes no credit line, which is an
    // order change: Medusa wrote it after the money had moved and a canceled
    // order refused it, so the refund answered 400 with nothing booked.
    const creditLineAmount = transform({ order, amount }, ({ order, amount }) => {
      if (order.status === OrderStatus.CANCELED) {
        return 0
      }
      const pendingDifference =
        order.summary?.raw_pending_difference ??
        order.summary?.pending_difference ??
        0
      if (MathBN.lt(pendingDifference, 0)) {
        const amountOwed = MathBN.mult(pendingDifference, -1)
        return MathBN.gt(amount, amountOwed) ? MathBN.sub(amount, amountOwed) : 0
      }
      return amount
    })

    // Medusa's refund credit line workflow is not exported in 2.18.0; the
    // exported one writes the same CREDIT_LINE_ADD change with the references
    // Medusa's would.
    when(
      "create-refund-credit-line",
      { creditLineAmount },
      ({ creditLineAmount }) => MathBN.gt(creditLineAmount, 0)
    ).then(() => {
      createOrderCreditLinesWorkflow.runAsStep({
        input: transform(
          { input, creditLineAmount, refundReason, paymentsBefore },
          ({ input, creditLineAmount, refundReason, paymentsBefore }) => ({
            id: input.order_id,
            credit_lines: [
              {
                amount: creditLineAmount,
                reference: refundReason?.label ?? "payment_collection",
                reference_id:
                  refundReason?.code ??
                  (paymentsBefore[0] as PaymentToRefund).payment_collection_id,
              },
            ],
          })
        ),
      })
    })

    emitEventStep({
      eventName: PaymentEvents.REFUNDED,
      data: { id: input.payment_id },
    })

>>>>>>> origin/dfactories/2.3.1
    releaseLockStep({ key: lockKey, executeOnSubWorkflow: true })

    return new WorkflowResponse(payment)
  }
)
