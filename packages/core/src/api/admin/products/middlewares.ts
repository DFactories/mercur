import {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaResponse,
  MiddlewareRoute,
} from "@medusajs/framework/http"
import {
  validateAndTransformBody,
  validateAndTransformQuery,
} from "@medusajs/framework"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { createLinkBody } from "@medusajs/medusa/api/utils/validators"

import {
  requirePermission,
  applyDigitInsensitiveSearch,
  applyOfferedProductsFilter,
  applyPendingChangeFilter,
} from "../../utils"
import { resolveOfferedRemovals } from "../../../workflows/product-edit/steps/check-offered-removals"
import { refuseTakenCombinations } from "../../../workflows/product-edit/steps/normalize-variant-options"
import { getSellerProductIds } from "../../vendor/products/helpers"
import {
  adminProductQueryConfig,
  adminProductVariantQueryConfig,
} from "./query-config"
import {
  AdminBatchProductAttributes,
  AdminBatchProductVariants,
  AdminBatchProductVariantsType,
  AdminBatchVariantAttributes,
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
import { adminProductMedusaRoutesMiddlewares } from "./medusa-routes"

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

// The route's permission reads a POST batch as an edit; its `delete` list
// removes products or variants, which takes what a DELETE takes.
const guardBatchDelete = (
  req: AuthenticatedMedusaRequest<{ delete?: string[] }>,
  res: MedusaResponse,
  next: MedusaNextFunction
) => {
  if (!req.validatedBody.delete?.length) {
    return next()
  }

  return requirePermission("products", "manage")(req, res, next)
}

// Medusa writes each row under its variant's own product, past that product's
// checks; the single variant routes refuse a variant of another product too.
const guardBatchVariantsOnProduct = async (
  req: AuthenticatedMedusaRequest<AdminBatchProductVariantsType>,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const ids = [
    ...(req.validatedBody.update ?? []).map((row) => row.id),
    ...(req.validatedBody.delete ?? []),
  ]

  if (ids.length) {
    const { data } = await req.scope
      .resolve(ContainerRegistrationKeys.QUERY)
      .graph({
        entity: "product_variant",
        fields: ["id"],
        filters: { id: ids, product_id: req.params.id },
      })
    const found = new Set((data as { id: string }[]).map((v) => v.id))
    const missing = ids.find((id) => !found.has(id))
    if (missing) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `Variant with id ${missing} was not found on product ${req.params.id}`
      )
    }
  }

  return next()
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

// Medusa compares each `update` row with the variants as they were, never with
// the batch's other rows: two rows moving into one free combination both get it.
const guardBatchVariantCombinations = async (
  req: AuthenticatedMedusaRequest<AdminBatchProductVariantsType>,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const candidates = (req.validatedBody.update ?? []).flatMap((row) =>
    row.options ? [{ variant_id: row.id, options: row.options }] : []
  )

  if (candidates.length > 1) {
    await refuseTakenCombinations(req.scope, req.params.id, {
      removed: new Set(req.validatedBody.delete ?? []),
      held: [],
      candidates,
    })
  }

  return next()
}

const overrides: MiddlewareRoute[] = [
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
      requirePermission("products", "edit"),
      validateAndTransformBody(AdminBatchProductVariants),
      guardBatchDelete,
      guardBatchVariantsOnProduct,
      guardBatchVariantDelete,
      guardBatchVariantCombinations,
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
    matcher: "/admin/products/:id/variants/:variant_id/attributes/batch",
    middlewares: [
      requirePermission("products", "edit"),
      validateAndTransformBody(AdminBatchVariantAttributes),
      validateAndTransformQuery(
        AdminGetProductVariantParams,
        adminProductVariantQueryConfig.retrieve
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

// Medusa's own entries for the routes `medusa-routes.ts` closes must go too:
// kept, their validators answer before the closing handler does.
export const adminProductsMiddlewares = withOriginalMiddlewares(
  "dist/api/admin/products/middlewares.js",
  [...overrides, ...adminProductMedusaRoutesMiddlewares]
)
