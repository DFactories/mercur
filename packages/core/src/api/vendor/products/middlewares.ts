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
import {
  validateAndTransformBody,
} from "@medusajs/framework"
<<<<<<< HEAD
import { ProductStatus } from "@mercurjs/types"

import {
  applyDigitInsensitiveSearch,
  applyOfferedProductsFilter,
  applyPendingChangeFilter,
} from "../../utils"
import {
  CREATOR_VISIBLE_STATUSES,
  ensureSellerCanAccessProduct,
  getSellerUnpublishedProductIds,
} from "./helpers"
=======
import { applyOfferedProductsFilter } from "../../utils"
import { isProductVisibleToSeller, sellerOwnsProduct } from "./helpers"
>>>>>>> origin/upstream/2.5.0-pin
import {
  vendorProductQueryConfig,
  vendorProductVariantQueryConfig,
} from "./query-config"
import {
  VendorAddProductVariant,
  VendorBatchProductAttributes,
  VendorBatchVariantAttributes,
  VendorCancelProductChange,
  VendorCreateProduct,
  VendorGetProductParams,
  VendorGetProductsParams,
  VendorGetProductVariantParams,
  VendorGetProductVariantsParams,
  VendorUpdateProduct,
  VendorUpdateProductVariant,
} from "./validators"
import {
  ContainerRegistrationKeys,
  FeatureFlag,
  MedusaError,
  promiseAll,
} from "@medusajs/framework/utils"
import { MercurFeatureFlags } from "@mercurjs/types"

const OWN_OFFER_PRICE_PATH =
  /^(\+?)\*?variants\.offers\.(.+\.)?(prices|price_set|price_sets)(\.|$)/

/**
 * The handler fills `variants.offers` with the store's own offers
 * (wrapProductVariantsWithOffers) when any requested field names it. A path
 * through `prices` would be dropped by the route's `disallowed` before the
 * handler saw it, so each such path is narrowed to the marker the handler
 * looks for; the wrapped offers carry their prices either way.
 */
const markOwnOfferFields = (
  req: AuthenticatedMedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const fields = req.query.fields
  if (typeof fields === "string") {
    req.query.fields = fields
      .split(",")
      .map((path) => {
        const match = OWN_OFFER_PRICE_PATH.exec(path.trim())
        return match ? `${match[1]}variants.offers.id` : path
      })
      .join(",")
  }
  return next()
}

const applySellerProductLinkFilter = async (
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
        // Attribution (or an operator's assignment) only covers unpublished
        // products; a published product is shared with every store
        // (upstream #1552).
        {
          id: ownProductIds,
          status: { $in: CREATOR_VISIBLE_STATUSES },
        },
        { status: ProductStatus.PUBLISHED },
      ],
    },
  ]

  return next()
}

/**
 * `mine=true`: the products this store registered — created by it, or created
 * for it by an operator — and the ones it sells, through an offer or an open
 * offer draft. The panel turns it on by default (decided 2026-10-07): every
 * store sees the whole shared catalogue, and its own work was lost in it.
 */
const applyMineProductsFilter = async (
  req: AuthenticatedMedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  req.filterableFields ??= {}
  const mine = req.filterableFields.mine
  delete req.filterableFields.mine

  if (mine !== true) {
    return next()
  }

  const sellerId = req.seller_context!.seller_id
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  const [registered, { data: offers }, { data: drafts }] = await promiseAll([
    getSellerUnpublishedProductIds(req.scope, sellerId),
    query.graph({
      entity: "offer",
      fields: ["variant_id"],
      filters: { seller_id: sellerId },
    }),
    query.graph({
      entity: "offer_draft",
      fields: ["product_id"],
      filters: { seller_id: sellerId, status: "open" },
    }),
  ])

  const variantIds = Array.from(
    new Set(
      (offers as { variant_id: string | null }[])
        .map((offer) => offer.variant_id)
        .filter((id): id is string => !!id)
    )
  )
  const productIds = Array.from(
    new Set([
      ...registered,
      ...(drafts as { product_id: string }[]).map((d) => d.product_id),
    ])
  )

  const existingAnd = (req.filterableFields.$and as object[] | undefined) ?? []
  req.filterableFields.$and = [
    ...existingAnd,
    {
      $or: [
        { id: productIds.length ? productIds : ["__none__"] },
        { variants: { id: variantIds.length ? variantIds : ["__none__"] } },
      ],
    },
  ]

  return next()
}

/** See {@link ensureSellerCanAccessProduct}. */
const ensureSellerCanAccess = async (
  req: AuthenticatedMedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  await ensureSellerCanAccessProduct(
    req.scope,
    req.seller_context!.seller_id,
    req.params.id
  )

  return next()
}

/** Every write to the product itself. See {@link ensureSellerCanAccessProduct}. */
const ensureSellerCanChange = async (
  req: AuthenticatedMedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  await ensureSellerCanAccessProduct(
    req.scope,
    req.seller_context!.seller_id,
    req.params.id,
    { toChange: true }
  )

  return next()
}

// Sellers share one catalog, so a seller that neither created nor is assigned
// to a product may only propose edits for operator review. Without the review
// queue those edits would apply directly, and a delete is never theirs to ask.
const ensureSellerCanChangeProduct = async (
  req: AuthenticatedMedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const productId = req.params.id

  const canPropose =
    req.method !== "DELETE" &&
    FeatureFlag.isFeatureEnabled(MercurFeatureFlags.PRODUCT_REQUEST)

  if (
    !canPropose &&
    !(await sellerOwnsProduct(
      req.scope,
      req.seller_context!.seller_id,
      productId
    ))
  ) {
    return next(
      new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `Product with id ${productId} was not found`
      )
    )
  }

  return next()
}

const ensureVariantBelongsToProduct = async (
  req: AuthenticatedMedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  const {
    data: [variant],
  } = await query.graph({
    entity: "variant",
    fields: ["id"],
    filters: { id: req.params.variant_id, product_id: req.params.id },
  })

  if (!variant) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Variant with id ${req.params.variant_id} was not found`
    )
  }

  return next()
}

export const vendorProductsMiddlewares: MiddlewareRoute[] = [
  {
    method: ["GET"],
    matcher: "/vendor/products/:id/preview",
    middlewares: [
      requirePermission("products", "view"),
      ensureSellerCanAccess,
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/products",
    middlewares: [
      requirePermission("products", "view"),
      markOwnOfferFields,
      restrictVendorFields(VENDOR_CATALOG_FIELD_SEGMENTS),
      validateAndTransformVendorQuery(
        VendorGetProductsParams,
        vendorProductQueryConfig.list
      ),
      applySellerProductLinkFilter,
      applyMineProductsFilter,
      applyOfferedProductsFilter,
      applyPendingChangeFilter,
      applyDigitInsensitiveSearch,
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/products",
    middlewares: [
      requirePermission("products", "edit"),
      validateAndTransformBody(VendorCreateProduct),
      validateAndTransformVendorQuery(
        VendorGetProductParams,
        vendorProductQueryConfig.retrieve
      ),
    ],
  },

  {
    method: ["GET"],
    matcher: "/vendor/products/:id",
    middlewares: [
      requirePermission("products", "view"),
      ensureSellerCanAccess,
      markOwnOfferFields,
      restrictVendorFields(VENDOR_CATALOG_FIELD_SEGMENTS),
      validateAndTransformVendorQuery(
        VendorGetProductParams,
        vendorProductQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/products/:id",
    middlewares: [
      requirePermission("products", "edit"),
<<<<<<< HEAD
      ensureSellerCanAccess,
      ensureSellerCanChange,
=======
      ensureProductVisibleToSeller,
      ensureSellerCanChangeProduct,
>>>>>>> origin/upstream/2.5.0-pin
      validateAndTransformBody(VendorUpdateProduct),
      validateAndTransformVendorQuery(
        VendorGetProductParams,
        vendorProductQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/products/:id",
    middlewares: [
      requirePermission("products", "manage"),
<<<<<<< HEAD
      ensureSellerCanAccess,
      ensureSellerCanChange,
=======
      ensureProductVisibleToSeller,
      ensureSellerCanChangeProduct,
>>>>>>> origin/upstream/2.5.0-pin
    ],
  },

  {
    method: ["POST"],
    matcher: "/vendor/products/:id/cancel",
    // The route cancels only the store's own request, which the store may
    // withdraw even after the operator assigns the product to another store.
    middlewares: [
      requirePermission("products", "edit"),
      validateAndTransformBody(VendorCancelProductChange),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/products/:id/submit",
    middlewares: [
      requirePermission("products", "edit"),
      ensureSellerCanAccess,
      ensureSellerCanChange,
      validateAndTransformQuery(
        VendorGetProductParams,
        vendorProductQueryConfig.retrieve
      ),
    ],
  },

  {
    method: ["GET"],
    matcher: "/vendor/products/:id/variants",
    middlewares: [
      requirePermission("products", "view"),
      ensureSellerCanAccess,
      restrictVendorFields(VENDOR_CATALOG_FIELD_SEGMENTS),
      validateAndTransformVendorQuery(
        VendorGetProductVariantsParams,
        vendorProductVariantQueryConfig.list
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/products/:id/variants",
    middlewares: [
      requirePermission("products", "edit"),
<<<<<<< HEAD
      ensureSellerCanAccess,
      ensureSellerCanChange,
=======
      ensureProductVisibleToSeller,
      ensureSellerCanChangeProduct,
>>>>>>> origin/upstream/2.5.0-pin
      validateAndTransformBody(VendorAddProductVariant),
      validateAndTransformVendorQuery(
        VendorGetProductParams,
        vendorProductQueryConfig.retrieve
      ),
    ],
  },

  {
    method: ["GET"],
    matcher: "/vendor/products/:id/variants/:variant_id",
    middlewares: [
      requirePermission("products", "view"),
      ensureSellerCanAccess,
      restrictVendorFields(VENDOR_CATALOG_FIELD_SEGMENTS),
      validateAndTransformVendorQuery(
        VendorGetProductVariantParams,
        vendorProductVariantQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/products/:id/variants/:variant_id",
    middlewares: [
      requirePermission("products", "edit"),
<<<<<<< HEAD
      ensureSellerCanAccess,
      ensureSellerCanChange,
=======
      ensureProductVisibleToSeller,
      ensureSellerCanChangeProduct,
>>>>>>> origin/upstream/2.5.0-pin
      ensureVariantBelongsToProduct,
      validateAndTransformBody(VendorUpdateProductVariant),
      validateAndTransformVendorQuery(
        VendorGetProductParams,
        vendorProductQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/products/:id/variants/:variant_id",
    middlewares: [
      requirePermission("products", "manage"),
<<<<<<< HEAD
      ensureSellerCanAccess,
      ensureSellerCanChange,
      ensureVariantBelongsToProduct,
    ],
=======
      ensureProductVisibleToSeller,
      ensureSellerCanChangeProduct,
      ensureVariantBelongsToProduct],
>>>>>>> origin/upstream/2.5.0-pin
  },

  {
    method: ["POST"],
    matcher: "/vendor/products/:id/variants/:variant_id/attributes/batch",
    middlewares: [
      requirePermission("products", "edit"),
      ensureProductVisibleToSeller,
      ensureSellerCanChangeProduct,
      ensureVariantBelongsToProduct,
      validateAndTransformBody(VendorBatchVariantAttributes),
    ],
  },

  {
    method: ["POST"],
    matcher: "/vendor/products/:id/attributes/batch",
    middlewares: [
      requirePermission("products", "edit"),
<<<<<<< HEAD
      ensureSellerCanAccess,
      ensureSellerCanChange,
=======
      ensureProductVisibleToSeller,
      ensureSellerCanChangeProduct,
>>>>>>> origin/upstream/2.5.0-pin
      validateAndTransformBody(VendorBatchProductAttributes),
      validateAndTransformVendorQuery(
        VendorGetProductParams,
        vendorProductQueryConfig.retrieve
      ),
    ],
  },
]
