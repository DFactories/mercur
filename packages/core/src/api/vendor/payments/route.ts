import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { HttpTypes } from "@mercurjs/types"

import { getSellerPaymentCollectionIds } from "./helpers"

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<HttpTypes.VendorPaymentListResponse>
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { skip, take = 0 } = req.queryConfig.pagination

  const collectionIds = await getSellerPaymentCollectionIds(
    req.scope,
    req.seller_context!.seller_id
  )
  if (!collectionIds.length) {
    return res.json({ payments: [], count: 0, offset: skip, limit: take })
  }

  const { data: payments, metadata } = await query.graph({
    entity: "payment",
    fields: req.queryConfig.fields,
    filters: { ...req.filterableFields, payment_collection_id: collectionIds },
    pagination: req.queryConfig.pagination,
  })

  res.json({
    payments,
    count: metadata?.count ?? 0,
    offset: metadata?.skip ?? 0,
    limit: metadata?.take ?? 0,
  })
}
