import { batchLinkProductsToCollectionWorkflow } from "@medusajs/core-flows"
import { HttpTypes } from "@medusajs/framework/types"
import { ProductChangeDTO } from "@mercurjs/types"
import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"

import { changeProductLinks } from "../../../products/link-changes"
import { refetchCollection } from "../../helpers"

export const POST = async (
  req: AuthenticatedMedusaRequest<
    HttpTypes.AdminBatchLink,
    HttpTypes.AdminCollectionParams
  >,
  res: MedusaResponse<
    HttpTypes.AdminCollectionResponse & { product_changes: ProductChangeDTO[] }
  >
) => {
  const id = req.params.id
  const { add = [], remove = [] } = req.validatedBody

  const product_changes = await changeProductLinks(
    req.scope,
    req.seller_context!.seller_id,
    "collection_id",
    id,
    { add, remove },
    (direct) =>
      batchLinkProductsToCollectionWorkflow(req.scope).run({
        input: { id, ...direct },
      })
  )

  const collection = await refetchCollection(
    req.params.id,
    req.scope,
    req.queryConfig.fields
  )

  res.status(200).json({
    collection,
    product_changes,
  })
}
