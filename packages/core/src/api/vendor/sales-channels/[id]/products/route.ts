import { linkProductsToSalesChannelWorkflow } from "@medusajs/core-flows"
import { HttpTypes } from "@medusajs/framework/types"
import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { HttpTypes as VendorHttpTypes } from "@mercurjs/types"

<<<<<<< HEAD
import { ensureSellerCanChangeProducts } from "../../../products/helpers"
=======
import { resolveOfferedRemovals } from "../../../../../workflows/product-edit/steps/check-offered-removals"
import { ensureSellerOwnsProduct } from "../../../products/helpers"
>>>>>>> origin/dfactories/2.3.1
import { refetchSalesChannel } from "../../helpers"

export const POST = async (
  req: AuthenticatedMedusaRequest<HttpTypes.AdminBatchLink>,
  res: MedusaResponse<VendorHttpTypes.VendorSalesChannelResponse>
) => {
  const { id } = req.params
  const { add, remove } = req.validatedBody

<<<<<<< HEAD
  await ensureSellerCanChangeProducts(
    req.scope,
    req.seller_context!.seller_id,
    [...(add ?? []), ...(remove ?? [])]
  )
=======
  const sellerId = req.seller_context!.seller_id

  // A removal is a change too: unchecked, any store could take any product
  // off a channel.
  await ensureSellerOwnsProduct(req.scope, sellerId, [
    ...(add ?? []),
    ...(remove ?? []),
  ])
  // Nor may the maker take it off a channel another store sells it through.
  await resolveOfferedRemovals(req.scope, {
    variants: [],
    products: (remove ?? []).map((product_id) => ({
      product_id,
      requested_by: sellerId,
    })),
  })
>>>>>>> origin/dfactories/2.3.1

  await linkProductsToSalesChannelWorkflow(req.scope).run({
    input: {
      id,
      add,
      remove,
    },
  })

  const sales_channel = await refetchSalesChannel(
    id,
    req.scope,
    req.queryConfig.fields
  )

  res.status(200).json({ sales_channel })
}
