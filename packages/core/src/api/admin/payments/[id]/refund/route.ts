<<<<<<< HEAD
import { refundPaymentWorkflow } from "@medusajs/core-flows"
=======
>>>>>>> origin/dfactories/2.3.1
import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { HttpTypes } from "@medusajs/framework/types"
<<<<<<< HEAD
=======
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"
>>>>>>> origin/dfactories/2.3.1
import { refetchPayment } from "@medusajs/medusa/api/admin/payments/helpers"

import { refundOrderPaymentWorkflow } from "../../../../../workflows/payment"
import { AdminCreatePaymentRefundType } from "../../validators"

export const POST = async (
  req: AuthenticatedMedusaRequest<AdminCreatePaymentRefundType>,
  res: MedusaResponse<HttpTypes.AdminPaymentResponse>
) => {
  const { id } = req.params
  const { order_id, ...body } = req.validatedBody
<<<<<<< HEAD
  const input = {
    payment_id: id,
    created_by: req.auth_context.actor_id,
    ...body,
  }

  // The order page names its order: a cart's payment is shared by the cart's
  // orders, so only that order is refunded, up to what it was paid.
  if (order_id) {
    await refundOrderPaymentWorkflow(req.scope).run({
      input: { ...input, order_id },
    })
  } else {
    await refundPaymentWorkflow(req.scope).run({ input })
  }
=======

  // The order page names its order: a cart's payment is shared by the cart's
  // orders and linked to none of them. A payment linked to an order refunds
  // that one.
  let orderId = order_id
  if (!orderId) {
    const { data } = await req.scope
      .resolve(ContainerRegistrationKeys.QUERY)
      .graph({
        entity: "payment",
        fields: ["payment_collection.order.id"],
        filters: { id },
      })
    orderId = (
      data[0] as
        | { payment_collection?: { order?: { id?: string } | null } | null }
        | undefined
    )?.payment_collection?.order?.id
  }
  if (!orderId) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Payment ${id} is not linked to an order: name the order the refund is for`
    )
  }

  await refundOrderPaymentWorkflow(req.scope).run({
    input: {
      ...body,
      order_id: orderId,
      payment_id: id,
      created_by: req.auth_context.actor_id,
    },
  })
>>>>>>> origin/dfactories/2.3.1

  const payment = await refetchPayment(id, req.scope, req.queryConfig.fields)

  res.status(200).json({ payment })
}
