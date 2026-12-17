import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"
import { ProductChangeDTO, ProductChangeStatus } from "@mercurjs/types"

import { cancelProductChangeWorkflow } from "../../../../../workflows/product-edit/workflows/cancel-product-change"
import { VendorCancelProductChangeType } from "../../validators"

export const POST = async (
  req: AuthenticatedMedusaRequest<VendorCancelProductChangeType>,
  res: MedusaResponse<{ product_change: ProductChangeDTO }>
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const sellerId = req.seller_context!.seller_id
  const productId = req.params.id

  const { data: changes } = await query.graph({
    entity: "product_change",
    fields: ["id"],
    filters: {
      product_id: productId,
      created_by: sellerId,
      status: ProductChangeStatus.PENDING,
    },
    pagination: { order: { created_at: "ASC" } },
  })

  if (!changes.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `No pending product change to cancel for product ${productId}`
    )
  }

  // Two first saves at the same moment can each open a request; withdrawing
  // leaves none of them pending.
  for (const change of changes) {
    await cancelProductChangeWorkflow(req.scope).run({
      input: {
        id: change.id,
        canceled_by: sellerId,
        additional_data: req.validatedBody.additional_data,
      },
    })
  }

  const {
    data: [product_change],
  } = await query.graph({
    entity: "product_change",
    fields: ["*", "actions.*"],
    filters: { id: changes[0].id },
  })

  res.json({ product_change })
}
