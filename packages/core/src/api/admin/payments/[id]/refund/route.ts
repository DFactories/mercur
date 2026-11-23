import { refundPaymentWorkflow } from "@medusajs/core-flows"
import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { HttpTypes } from "@medusajs/framework/types"
import { refetchPayment } from "@medusajs/medusa/api/admin/payments/helpers"

import { refundOrderPaymentWorkflow } from "../../../../../workflows/payment"
import { AdminCreatePaymentRefundType } from "../../validators"

export const POST = async (
  req: AuthenticatedMedusaRequest<AdminCreatePaymentRefundType>,
  res: MedusaResponse<HttpTypes.AdminPaymentResponse>
) => {
  const { id } = req.params
  const { order_id, ...body } = req.validatedBody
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

  const payment = await refetchPayment(id, req.scope, req.queryConfig.fields)

  res.status(200).json({ payment })
}
