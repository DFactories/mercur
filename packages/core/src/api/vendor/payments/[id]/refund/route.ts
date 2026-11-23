import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { HttpTypes } from "@mercurjs/types"

import { refundOrderPaymentWorkflow } from "../../../../../workflows/payment"
import { refetchPayment, validateSellerPayment } from "../../helpers"
import { VendorCreatePaymentRefundType } from "../../validators"

export const POST = async (
  req: AuthenticatedMedusaRequest<VendorCreatePaymentRefundType>,
  res: MedusaResponse<HttpTypes.VendorPaymentResponse>
) => {
  const sellerId = req.seller_context!.seller_id
  const { id } = req.params

  // A cart's payment can pay other sellers' orders too: only the seller's own
  // order is refunded, up to what that order was paid.
  const [orderId] = await validateSellerPayment(req.scope, sellerId, id)

  await refundOrderPaymentWorkflow(req.scope).run({
    input: {
      order_id: orderId,
      payment_id: id,
      created_by: sellerId,
      ...req.validatedBody,
    },
  })

  const payment = await refetchPayment(req.scope, id, req.queryConfig.fields)

  res.status(200).json({ payment })
}
