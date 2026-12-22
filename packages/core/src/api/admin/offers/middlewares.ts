import { requirePermission } from "../../utils"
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
import { SellerStatus } from "@mercurjs/types"

import {
  applyGroupedOfferProductFilter,
  applyOfferDraftVisibility,
} from "../../utils"
import { validateSellerOrGlobalShippingProfile } from "../../vendor/shipping-profiles/helpers"
import { adminOfferQueryConfig } from "./query-config"
import {
  AdminCreateOffersBatch,
  AdminCreateOffersBatchType,
  AdminGetOfferParams,
  AdminGetOfferStatisticsParams,
  AdminGetOffersParams,
} from "./validators"
import { applySpellingInsensitiveSearch } from "../../utils/digit-insensitive-search"

const ensureSellerCanTakeOffers = async (
  req: AuthenticatedMedusaRequest<AdminCreateOffersBatchType>,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const { seller_id } = req.validatedBody
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const {
    data: [seller],
  } = await query.graph({
    entity: "seller",
    fields: ["id", "status"],
    filters: { id: seller_id },
  })
  if (!seller) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Seller with id: ${seller_id} was not found`
    )
  }
  if (
    seller.status === SellerStatus.SUSPENDED ||
    seller.status === SellerStatus.TERMINATED
  ) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Cannot create offers for a ${seller.status} seller`
    )
  }
  return next()
}

// The vendor offer routes' rule: the operator still keeps the profile.
const ensureShippingProfiles = async (
  req: AuthenticatedMedusaRequest<AdminCreateOffersBatchType>,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const { seller_id, offers } = req.validatedBody
  for (const id of new Set(offers.map((offer) => offer.shipping_profile_id))) {
    await validateSellerOrGlobalShippingProfile(req.scope, seller_id, id)
  }
  return next()
}

export const adminOffersMiddlewares: MiddlewareRoute[] = [
  {
    method: ["DELETE"],
    matcher: "/admin/offers/:id",
    middlewares: [requirePermission("offers", "manage")],
  },
  {
    method: ["GET"],
    matcher: "/admin/offers",
    middlewares: [
      requirePermission("offers", "view"),
      validateAndTransformQuery(
        AdminGetOffersParams,
        adminOfferQueryConfig.list
      ),
      applyGroupedOfferProductFilter,
      applySpellingInsensitiveSearch("offer"),
      applyOfferDraftVisibility,
    ],
  },
  {
    method: ["POST"],
    matcher: "/admin/offers/batch",
    middlewares: [
      requirePermission("offers", "edit"),
      validateAndTransformBody(AdminCreateOffersBatch),
      ensureSellerCanTakeOffers,
      ensureShippingProfiles,
      validateAndTransformQuery(
        AdminGetOffersParams,
        adminOfferQueryConfig.list
      ),
    ],
  },
  {
    method: ["GET"],
    matcher: "/admin/offers/statistics",
    middlewares: [
      requirePermission("offers", "view"),
      validateAndTransformQuery(AdminGetOfferStatisticsParams, {}),
    ],
  },
  {
    method: ["GET"],
    matcher: "/admin/offers/:id",
    middlewares: [
      requirePermission("offers", "view"),
      validateAndTransformQuery(
        AdminGetOfferParams,
        adminOfferQueryConfig.retrieve
      ),
    ],
  },
]
