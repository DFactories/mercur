import { PolicyResource } from "../../utils/policy-resources"
import { PolicyOperation } from "@medusajs/framework/utils"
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

import { ensureSellerCanOfferOnVariants } from "../products/helpers"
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
 * An offer may only be opened on a product the seller can reach — the same
 * rule `GET /vendor/products` lists by. See {@link ensureSellerCanOfferOnVariants}.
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
      validateAndTransformQuery(
        VendorGetOffersParams,
        vendorOfferQueryConfig.list
      ),
      applySellerOfferFilter,
      applySpellingInsensitiveSearch("offer"),
    ],
    policies: [
      {
        resource: PolicyResource.offer,
        operation: PolicyOperation.read,
      },
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/offers",
    middlewares: [
      validateAndTransformBody(VendorCreateOffer),
      ensureSellerCanOffer,
      validateAndTransformQuery(
        VendorGetOfferParams,
        vendorOfferQueryConfig.retrieve
      ),
    ],
    policies: [
      {
        resource: PolicyResource.offer,
        operation: PolicyOperation.create,
      },
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/offers/batch",
    // A row is ~0.5 KB of JSON, so a full batch outgrows the 100 KB default.
    bodyParser: { sizeLimit: VENDOR_OFFERS_BATCH_BODY_LIMIT },
    middlewares: [
      validateAndTransformBody(VendorCreateOffersBatch),
      ensureSellerCanOffer,
      validateAndTransformQuery(
        VendorGetOfferParams,
        vendorOfferQueryConfig.list
      ),
    ],
    policies: [
      {
        resource: PolicyResource.offer,
        operation: PolicyOperation.create,
      },
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/offers/:id",
    middlewares: [
      validateAndTransformQuery(
        VendorGetOfferParams,
        vendorOfferQueryConfig.retrieve
      ),
    ],
    policies: [
      {
        resource: PolicyResource.offer,
        operation: PolicyOperation.read,
      },
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/offers/:id",
    middlewares: [
      validateAndTransformBody(VendorUpdateOffer),
      validateAndTransformQuery(
        VendorGetOfferParams,
        vendorOfferQueryConfig.retrieve
      ),
    ],
    policies: [
      {
        resource: PolicyResource.offer,
        operation: PolicyOperation.update,
      },
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/offers/:id",
    middlewares: [],
    policies: [
      {
        resource: PolicyResource.offer,
        operation: PolicyOperation.delete,
      },
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/offers/:id/inventory-items/batch",
    middlewares: [
      validateAndTransformBody(VendorBatchOfferInventoryItems),
      validateAndTransformQuery(
        VendorGetOfferParams,
        vendorOfferQueryConfig.retrieve
      ),
    ],
    policies: [
      {
        resource: PolicyResource.offer,
        operation: PolicyOperation.update,
      },
    ],
  },
]
