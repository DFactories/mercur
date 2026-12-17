<<<<<<< HEAD
import { requirePermission } from "../../utils"
import { MiddlewareRoute } from "@medusajs/framework/http"
=======
import {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaResponse,
  MiddlewareRoute,
  wrapWithPoliciesCheck,
} from "@medusajs/framework/http"
>>>>>>> origin/dfactories/2.3.1
import {
  validateAndTransformBody,
  validateAndTransformQuery,
} from "@medusajs/framework"
import { PolicyOperation } from "@medusajs/framework/utils"

import { createLinkBody } from "@medusajs/medusa/api/utils/validators"

import {
  applyDigitInsensitiveSearch,
  applyOfferedProductsFilter,
  applyPendingChangeFilter,
} from "../../utils"
import { rbacEnabled } from "../../utils/hide-seller-payment-details"
import { resolveOfferedRemovals } from "../../../workflows/product-edit/steps/check-offered-removals"
import { getSellerProductIds } from "../../vendor/products/helpers"
import {
  adminProductQueryConfig,
  adminProductVariantQueryConfig,
} from "./query-config"
import {
  AdminBatchProductAttributes,
  AdminBatchProductVariants,
  AdminBatchProductVariantsType,
  AdminBatchProducts,
  AdminCreateProduct,
  AdminCreateProductVariant,
  AdminGetProductParams,
  AdminGetProductsParams,
  AdminGetProductVariantParams,
  AdminGetProductVariantsParams,
  AdminConfirmProduct,
  AdminRejectProduct,
  AdminRequestProductChanges,
  AdminUpdateProduct,
  AdminUpdateProductVariant,
} from "./validators"
import { withOriginalMiddlewares } from "../../../utils/disable-medusa-middlewares"

<<<<<<< HEAD
const overrides: MiddlewareRoute[] = [
=======
// `?seller_id=` scopes the list to one store's products. Runs after
// applyOfferedProductsFilter, which takes seller_id itself when has_offer=true.
const applySellerProductsFilter = async (
  req: AuthenticatedMedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const sellerId = req.filterableFields.seller_id as string | string[] | undefined
  delete req.filterableFields.seller_id

  if (!sellerId) {
    return next()
  }

  const ids = await getSellerProductIds(req.scope, sellerId)
  const existingAnd = (req.filterableFields.$and as object[] | undefined) ?? []
  req.filterableFields.$and = [
    ...existingAnd,
    { id: ids.length ? ids : ["__none__"] },
  ]

  return next()
}

// The guard reads a POST batch as an update; its `delete` list removes products
// or variants, which needs product:delete.
const guardBatchDelete = (
  req: AuthenticatedMedusaRequest<{ delete?: string[] }>,
  res: MedusaResponse,
  next: MedusaNextFunction
) => {
  if (!req.validatedBody.delete?.length || !rbacEnabled(req)) {
    return next()
  }

  return wrapWithPoliciesCheck((_req, _res, done) => done(), {
    resource: "product",
    operation: PolicyOperation.delete,
  })(req, res, next)
}

// The single variant delete route refuses a variant another store sells; the
// batch's `delete` list must too.
const guardBatchVariantDelete = async (
  req: AuthenticatedMedusaRequest<AdminBatchProductVariantsType>,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const ids = req.validatedBody.delete ?? []

  if (ids.length) {
    await resolveOfferedRemovals(req.scope, {
      variants: ids.map((variant_id) => ({
        variant_id,
        requested_by: req.auth_context.actor_id,
      })),
      products: [],
    })
  }

  return next()
}

export const adminProductsMiddlewares: MiddlewareRoute[] = [
>>>>>>> origin/dfactories/2.3.1
  {
    method: ["GET"],
    matcher: "/admin/products",
    middlewares: [
      requirePermission("products", "view"),
      validateAndTransformQuery(
        AdminGetProductsParams,
        adminProductQueryConfig.list
      ),
      applyOfferedProductsFilter,
      applySellerProductsFilter,
      applyPendingChangeFilter,
      applyDigitInsensitiveSearch,
    ],
  },
  {
    method: ["POST"],
    matcher: "/admin/products",
    middlewares: [
      requirePermission("products", "edit"),
      validateAndTransformBody(AdminCreateProduct),
      validateAndTransformQuery(
        AdminGetProductParams,
        adminProductQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/admin/products/batch",
    middlewares: [
      requirePermission("products", "edit"),
      validateAndTransformBody(AdminBatchProducts),
      guardBatchDelete,
      validateAndTransformQuery(
        AdminGetProductsParams,
        adminProductQueryConfig.list
      ),
    ],
  },
  {
    method: ["GET"],
    matcher: "/admin/products/:id",
    middlewares: [
      requirePermission("products", "view"),
      validateAndTransformQuery(
        AdminGetProductParams,
        adminProductQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/admin/products/:id",
    middlewares: [
      requirePermission("products", "edit"),
      validateAndTransformBody(AdminUpdateProduct),
      validateAndTransformQuery(
        AdminGetProductParams,
        adminProductQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/admin/products/:id",
    middlewares: [
      requirePermission("products", "manage"),
    ],
  },
  {
    method: ["POST"],
    matcher: "/admin/products/:id/confirm",
    middlewares: [
      requirePermission("products.review", "edit"),
      validateAndTransformBody(AdminConfirmProduct),
      validateAndTransformQuery(
        AdminGetProductParams,
        adminProductQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/admin/products/:id/request-changes",
    middlewares: [
      requirePermission("products.review", "edit"),
      validateAndTransformBody(AdminRequestProductChanges),
      validateAndTransformQuery(
        AdminGetProductParams,
        adminProductQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/admin/products/:id/reject",
    middlewares: [
      requirePermission("products.review", "edit"),
      validateAndTransformBody(AdminRejectProduct),
      validateAndTransformQuery(
        AdminGetProductParams,
        adminProductQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["GET"],
    matcher: "/admin/products/:id/variants",
    middlewares: [
      requirePermission("products", "view"),
      validateAndTransformQuery(
        AdminGetProductVariantsParams,
        adminProductVariantQueryConfig.list
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/admin/products/:id/variants",
    middlewares: [
      requirePermission("products", "edit"),
      validateAndTransformBody(AdminCreateProductVariant),
      validateAndTransformQuery(
        AdminGetProductParams,
        adminProductQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["GET"],
    matcher: "/admin/products/:id/variants/:variant_id",
    middlewares: [
      requirePermission("products", "view"),
      validateAndTransformQuery(
        AdminGetProductVariantParams,
        adminProductVariantQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/admin/products/:id/variants/:variant_id",
    middlewares: [
      requirePermission("products", "edit"),
      validateAndTransformBody(AdminUpdateProductVariant),
      validateAndTransformQuery(
        AdminGetProductParams,
        adminProductQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/admin/products/:id/variants/:variant_id",
    middlewares: [
      requirePermission("products", "manage"),
      validateAndTransformQuery(
        AdminGetProductParams,
        adminProductQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/admin/products/:id/variants/batch",
    middlewares: [
      validateAndTransformBody(AdminBatchProductVariants),
      guardBatchDelete,
      guardBatchVariantDelete,
      validateAndTransformQuery(
        AdminGetProductVariantParams,
        adminProductVariantQueryConfig.retrieve
      ),
    ],
  },

  {
    method: ["POST"],
    matcher: "/admin/products/:id/attributes/batch",
    middlewares: [
      requirePermission("products", "edit"),
      validateAndTransformBody(AdminBatchProductAttributes),
      validateAndTransformQuery(
        AdminGetProductParams,
        adminProductQueryConfig.retrieve
      ),
    ],
  },

  {
    method: ["POST"],
    matcher: "/admin/products/:id/sellers",
    middlewares: [
      requirePermission("products", "edit"),
      validateAndTransformBody(createLinkBody())],
  },
]

export const adminProductsMiddlewares = withOriginalMiddlewares(
  "dist/api/admin/products/middlewares.js",
  overrides
)
