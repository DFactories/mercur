import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { HttpTypes } from "@mercurjs/types"

import { getSellerShippingProfileGoodsCount } from "../../../utils"
import { refetchShippingProfile } from "../helpers"

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<HttpTypes.VendorShippingProfileResponse>
) => {
  const shippingProfile = await refetchShippingProfile(
    req.scope,
    req.params.id,
    req.queryConfig.fields
  )

  if (!shippingProfile) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Shipping profile with id: ${req.params.id} was not found`
    )
  }

  // Seller-scoped, so it cannot be a stored column: the same profile carries a
  // different number of goods for every vendor that reads it.
  const seller_product_count = await getSellerShippingProfileGoodsCount(
    req.scope,
    req.seller_context!.seller_id,
    req.params.id
  )

  res.status(200).json({
    shipping_profile: { ...shippingProfile, seller_product_count },
  })
}
