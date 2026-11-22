import { requirePermission } from "../../utils"
import {
  restrictVendorFields,
  VENDOR_CATALOG_FIELD_SEGMENTS,
} from "../../utils/restrict-vendor-fields"
import {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaResponse,
  MiddlewareRoute,
} from "@medusajs/framework/http"
import { validateAndTransformQuery } from "@medusajs/framework"
import { ProductStatus } from "@mercurjs/types"

import {
  CREATOR_VISIBLE_STATUSES,
  getProductIdsRestrictedFromSeller,
  getSellerUnpublishedProductIds,
} from "../products/helpers"
import { vendorProductVariantsQueryConfig } from "./query-config"
import { VendorGetProductVariantsParams } from "./validators"

const applySellerProductVariantFilter = async (
  req: AuthenticatedMedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const sellerId = req.seller_context!.seller_id

  const [ownProductIds, restrictedFromSellerIds] = await Promise.all([
    getSellerUnpublishedProductIds(req.scope, sellerId),
    getProductIdsRestrictedFromSeller(req.scope, sellerId),
  ])

  req.filterableFields ??= {}
  const existingAnd = (req.filterableFields.$and as object[] | undefined) ?? []
  req.filterableFields.$and = [
    ...existingAnd,
    {
      $or: [
        // Same rule as `/vendor/products`: attribution (or an operator's
        // assignment) only covers unpublished products (upstream #1552).
        {
          product_id: ownProductIds,
          product: { status: { $in: CREATOR_VISIBLE_STATUSES } },
        },
        {
          product: { status: ProductStatus.PUBLISHED },
          product_id: { $nin: restrictedFromSellerIds },
        },
      ],
    },
  ]

  return next()
}

export const vendorProductVariantsMiddlewares: MiddlewareRoute[] = [
  {
    method: ["GET"],
    matcher: "/vendor/product-variants",
    middlewares: [
      requirePermission("products", "view"),
      restrictVendorFields(VENDOR_CATALOG_FIELD_SEGMENTS),
      validateAndTransformQuery(
        VendorGetProductVariantsParams,
        vendorProductVariantsQueryConfig.list
      ),
      applySellerProductVariantFilter,
    ],
  },
]
