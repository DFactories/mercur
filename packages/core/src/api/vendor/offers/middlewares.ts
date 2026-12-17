import { validateAndTransformVendorQuery } from "../../utils/vendor-query-fields"
import {
  requirePermission,
  restrictVendorFields,
  VENDOR_SELLER_PRIVATE_FIELD_SEGMENTS,
} from "../../utils"
import {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaResponse,
  MiddlewareRoute,
} from "@medusajs/framework/http"
import {
  validateAndTransformBody,
} from "@medusajs/framework"

import { ensureSellerCanOfferOnVariants } from "../products/helpers"
import { validateSellerOrGlobalShippingProfile } from "../shipping-profiles/helpers"
import { vendorOfferQueryConfig } from "./query-config"
import {
  VendorBatchOfferInventoryItems,
  VendorCreateOffer,
  VendorCreateOffersBatch,
  VendorGetOfferParams,
  VendorGetOffersParams,
  VendorUpdateOffer,
} from "./validators"
import { applySpellingInsensitiveSearch } from "../../utils/digit-insensitive-search"

/** Room for `VENDOR_OFFERS_BATCH_MAX` rows of ~0.5 KB each, with headroom. */
const VENDOR_OFFERS_BATCH_BODY_LIMIT = "2mb"

/**
 * An offer may only be opened on a product the seller can reach — any
 * published product, or an unpublished one of its own; the same rule
 * `GET /vendor/products` lists by. See {@link ensureSellerCanOfferOnVariants}.
 * Runs after body validation, so the variant ids it reads are well-formed.
 */
const ensureSellerCanOffer = async (
  req: AuthenticatedMedusaRequest<
    { variant_id?: string; offers?: { variant_id: string }[] }
  >,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const body = req.validatedBody
  const variantIds = body.offers
    ? body.offers.map((offer) => offer.variant_id)
    : [body.variant_id as string]

  await ensureSellerCanOfferOnVariants(
    req.scope,
    req.seller_context!.seller_id,
    variantIds
  )

  return next()
}

/**
 * An offer ships under the seller's own shipping profile or a global one, the
 * rule the shipping-option routes apply. Kept out of the route handlers so a
 * project that overrides a handler still runs it.
 */
const ensureSellerShippingProfiles = async (
  req: AuthenticatedMedusaRequest<
    { shipping_profile_id?: string; offers?: { shipping_profile_id: string }[] }
  >,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const body = req.validatedBody
  const ids = new Set(
    body.offers
      ? body.offers.map((offer) => offer.shipping_profile_id)
      : [body.shipping_profile_id]
  )

  // One at a time, so a batch of made-up ids stops at the first.
  for (const id of ids) {
    if (id) {
      await validateSellerOrGlobalShippingProfile(
        req.scope,
        req.seller_context!.seller_id,
        id
      )
    }
  }

  return next()
}

// `line_items` are the cart line items that reference the offer: buyers' open
// carts, not the seller's orders.
const restrictVendorOfferFields = restrictVendorFields([
  ...VENDOR_SELLER_PRIVATE_FIELD_SEGMENTS,
  "line_items",
])

const applySellerOfferFilter = (
  req: AuthenticatedMedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  req.filterableFields.seller_id = req.seller_context!.seller_id
  next()
}

export const vendorOffersMiddlewares: MiddlewareRoute[] = [
  {
    method: ["GET"],
    matcher: "/vendor/offers",
    middlewares: [
      requirePermission("offers", "view"),
      restrictVendorOfferFields,
      validateAndTransformVendorQuery(
        VendorGetOffersParams,
        vendorOfferQueryConfig.list
      ),
      applySellerOfferFilter,
      applySpellingInsensitiveSearch("offer"),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/offers",
    middlewares: [
      requirePermission("offers", "edit"),
      validateAndTransformBody(VendorCreateOffer),
<<<<<<< HEAD
      ensureSellerCanOffer,
      ensureSellerShippingProfiles,
      validateAndTransformQuery(
=======
      restrictVendorOfferFields,
      validateAndTransformVendorQuery(
>>>>>>> origin/upstream/2.5.0-pin
        VendorGetOfferParams,
        vendorOfferQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/offers/batch",
    // A row is ~0.5 KB of JSON, so a full batch outgrows the 100 KB default.
    bodyParser: { sizeLimit: VENDOR_OFFERS_BATCH_BODY_LIMIT },
    middlewares: [
      requirePermission("offers", "edit"),
      validateAndTransformBody(VendorCreateOffersBatch),
<<<<<<< HEAD
      ensureSellerCanOffer,
      ensureSellerShippingProfiles,
      validateAndTransformQuery(
=======
      restrictVendorOfferFields,
      validateAndTransformVendorQuery(
>>>>>>> origin/upstream/2.5.0-pin
        VendorGetOfferParams,
        vendorOfferQueryConfig.list
      ),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/offers/:id",
    middlewares: [
      requirePermission("offers", "view"),
      restrictVendorOfferFields,
      validateAndTransformVendorQuery(
        VendorGetOfferParams,
        vendorOfferQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/offers/:id",
    middlewares: [
      requirePermission("offers", "edit"),
      validateAndTransformBody(VendorUpdateOffer),
<<<<<<< HEAD
      ensureSellerShippingProfiles,
      validateAndTransformQuery(
=======
      restrictVendorOfferFields,
      validateAndTransformVendorQuery(
>>>>>>> origin/upstream/2.5.0-pin
        VendorGetOfferParams,
        vendorOfferQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/offers/:id",
    middlewares: [
      requirePermission("offers", "manage"),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/offers/:id/inventory-items/batch",
    middlewares: [
      requirePermission("offers", "edit"),
      validateAndTransformBody(VendorBatchOfferInventoryItems),
      restrictVendorOfferFields,
      validateAndTransformVendorQuery(
        VendorGetOfferParams,
        vendorOfferQueryConfig.retrieve
      ),
    ],
  },
]
