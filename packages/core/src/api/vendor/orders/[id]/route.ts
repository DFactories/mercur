import { getOrderDetailWorkflow } from "@medusajs/core-flows"
import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework"
import { HttpTypes } from "@mercurjs/types"

import {
<<<<<<< HEAD
  keepOwnOfferPrices,
  normalizeOrderPaymentCollections,
=======
  normalizeVendorOrderPayments,
>>>>>>> origin/upstream/2.5.0-pin
  validateSellerOrder,
  withVendorOrderPaymentFields,
} from "../helpers"

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<HttpTypes.VendorOrderResponse>
) => {
  const sellerId = req.seller_context!.seller_id

  await validateSellerOrder(req.scope, sellerId, req.params.id)

  const workflow = getOrderDetailWorkflow(req.scope)
  const { result } = await workflow.run({
    input: {
      fields: withVendorOrderPaymentFields(req.queryConfig.fields),
      order_id: req.params.id,
    },
  })

<<<<<<< HEAD
  normalizeOrderPaymentCollections(result as never)
  keepOwnOfferPrices(result)
=======
  normalizeVendorOrderPayments(result as never)
>>>>>>> origin/upstream/2.5.0-pin

  res.json({ order: result as HttpTypes.VendorOrderResponse["order"] })
}
