import { validateAndTransformVendorQuery } from "../../utils/vendor-query-fields"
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
import { ProductStatus } from "@mercurjs/types"

import {
  CREATOR_VISIBLE_STATUSES,
  getSellerUnpublishedProductIds,
} from "../products/helpers"
import { vendorProductVariantsQueryConfig } from "./query-config"
import { VendorGetProductVariantsParams } from "./validators"

const applySellerProductVariantFilter = async (
  req: AuthenticatedMedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const ownProductIds = await getSellerUnpublishedProductIds(
    req.scope,
    req.seller_context!.seller_id
  )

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
        { product: { status: ProductStatus.PUBLISHED } },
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
      validateAndTransformVendorQuery(
        VendorGetProductVariantsParams,
        vendorProductVariantsQueryConfig.list
      ),
      applySellerProductVariantFilter,
    ],
  },
]
