import { batchLinkProductsToCollectionWorkflow } from "@medusajs/core-flows"
import { HttpTypes } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { ProductChangeDTO } from "@mercurjs/types"
import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"

import { changeProductLinks } from "../../../products/link-changes"
import { refetchCollection } from "../../helpers"
import { ensureSellerCanChangeProducts } from "../../../products/helpers"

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

<<<<<<< HEAD
  await ensureSellerCanChangeProducts(req.scope, req.seller_context!.seller_id, [
    ...add,
    ...remove,
  ])

  const workflow = batchLinkProductsToCollectionWorkflow(req.scope)
  await workflow.run({
    input: {
      id,
      add,
      remove,
    },
  })
=======
  if (!(await refetchCollection(id, req.scope, ["id"]))) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Product collection with id ${id} was not found`
    )
  }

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
>>>>>>> origin/dfactories/2.3.1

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
