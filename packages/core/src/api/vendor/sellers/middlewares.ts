import { validateAndTransformVendorQuery } from "../../utils/vendor-query-fields"
import {
  requirePermission,
  restrictVendorFields,
  VENDOR_CROSS_SELLER_FIELD_SEGMENTS,
} from "../../utils"
import {
  ensureSellerIdParamMiddleware,
  ensureSellerMemberParamMiddleware,
} from "../../utils/ensure-seller-scope-middleware"
import {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
  validateAndTransformBody,
} from "@medusajs/framework"
import {
  ContainerRegistrationKeys,
  FlagRouter,
  MedusaError,
} from "@medusajs/framework/utils"
import { MiddlewareRoute } from "@medusajs/medusa"
import { MercurFeatureFlags } from "@mercurjs/types"

import {
  dropPaymentDetails,
  withHiddenPaymentDetails,
} from "../../utils/hide-seller-payment-details"

import * as QueryConfig from "./query-config"
import {
  VendorCreateSellerAccount,
  VendorGetSellerHandleAvailabilityParams,
  VendorGetSellerParams,
  VendorGetSellersParams,
  VendorInviteMember,
  VendorSelectSeller,
  VendorUpdateMemberRole,
  VendorUpdateSeller,
  VendorUpsertSellerAddress,
  VendorUpsertSellerPaymentDetails,
  VendorUpsertSellerProfessionalDetails,
} from "./validators"

<<<<<<< HEAD
export const vendorSellersMiddlewares: MiddlewareRoute[] =
  withHiddenPaymentDetails([
=======
const ensureSellerRegistrationEnabled = (
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const featureFlagRouter = req.scope.resolve<FlagRouter>(
    ContainerRegistrationKeys.FEATURE_FLAG_ROUTER
  )

  if (!featureFlagRouter.isFeatureEnabled(MercurFeatureFlags.SELLER_REGISTRATION)) {
    return next(
      new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "Seller registration is disabled"
      )
    )
  }

  next()
}

export const vendorSellersMiddlewares: MiddlewareRoute[] = [
>>>>>>> origin/upstream/2.5.0-pin
  {
    method: ["POST"],
    matcher: "/vendor/sellers/select",
    middlewares: [
      validateAndTransformBody(VendorSelectSeller),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/sellers/handle-availability",
    middlewares: [
<<<<<<< HEAD
      validateAndTransformQuery(VendorGetSellerHandleAvailabilityParams, {}),
      // Reached before a store is selected, so no store's role can judge it.
      dropPaymentDetails,
=======
      validateAndTransformVendorQuery(VendorGetSellerHandleAvailabilityParams, {}),
>>>>>>> origin/upstream/2.5.0-pin
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/sellers/me",
    middlewares: [
<<<<<<< HEAD
      // Upstream takes payment and professional details off this route
      // because it has no permission gate there. In this fork every route of
      // this file hides the bank details from a member who does not hold
      // `seller_payment_details` (withHiddenPaymentDetails), and the panel's
      // store page reads them here, so they stay.
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformQuery(
=======
      restrictVendorFields([
        ...VENDOR_CROSS_SELLER_FIELD_SEGMENTS,
        "payment_details",
        "professional_details",
      ]),
      validateAndTransformVendorQuery(
>>>>>>> origin/upstream/2.5.0-pin
        VendorGetSellerParams,
        QueryConfig.retrieveVendorSellerQueryConfig
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/sellers/me",
    middlewares: [
      requirePermission("store", "edit"),
      validateAndTransformBody(VendorUpdateSeller),
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformVendorQuery(
        VendorGetSellerParams,
        QueryConfig.retrieveVendorSellerQueryConfig
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/sellers/me/phone/*",
    // Verifying the store's phone changes the store profile.
    middlewares: [requirePermission("store", "edit")],
  },
  {
    method: ["POST"],
    matcher: "/vendor/sellers",
    middlewares: [
      ensureSellerRegistrationEnabled,
      validateAndTransformBody(VendorCreateSellerAccount),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/sellers",
    middlewares: [
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformVendorQuery(
        VendorGetSellersParams,
        QueryConfig.listVendorSellersQueryConfig
      ),
      // Every store the member sits on; the panel never asks it for them.
      dropPaymentDetails,
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/sellers/:id",
    middlewares: [
      requirePermission("store", "view"),
      ensureSellerIdParamMiddleware,
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformVendorQuery(
        VendorGetSellerParams,
        QueryConfig.retrieveVendorSellerQueryConfig
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/sellers/:id",
    middlewares: [
      requirePermission("store", "edit"),
      ensureSellerIdParamMiddleware,
      validateAndTransformBody(VendorUpdateSeller),
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformVendorQuery(
        VendorGetSellerParams,
        QueryConfig.retrieveVendorSellerQueryConfig
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/sellers/:id/address",
    middlewares: [
      requirePermission("store", "edit"),
      ensureSellerIdParamMiddleware,
      validateAndTransformBody(VendorUpsertSellerAddress),
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformVendorQuery(
        VendorGetSellerParams,
        QueryConfig.retrieveVendorSellerQueryConfig
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/sellers/:id/payment-details",
    middlewares: [
      // Its own permission, NOT `store:edit`: sharing it with the store
      // profile meant anyone allowed to type a postal code was also allowed
      // to change the IBAN.
      requirePermission("seller_payment_details", "edit"),
      ensureSellerIdParamMiddleware,
      validateAndTransformBody(VendorUpsertSellerPaymentDetails),
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformVendorQuery(
        VendorGetSellerParams,
        QueryConfig.retrieveVendorSellerQueryConfig
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/sellers/:id/professional-details",
    middlewares: [
      requirePermission("store", "edit"),
      ensureSellerIdParamMiddleware,
      validateAndTransformBody(VendorUpsertSellerProfessionalDetails),
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformVendorQuery(
        VendorGetSellerParams,
        QueryConfig.retrieveVendorSellerQueryConfig
      ),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/sellers/:id/professional-details",
    middlewares: [
      requirePermission("store", "edit"),
      ensureSellerIdParamMiddleware,
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformVendorQuery(
        VendorGetSellerParams,
        QueryConfig.retrieveVendorSellerQueryConfig
      ),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/sellers/:id/members/me",
    middlewares: [
      requirePermission("store", "view"),
      ensureSellerIdParamMiddleware,
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformVendorQuery(
        VendorGetSellerParams,
        QueryConfig.retrieveVendorMemberQueryConfig
      ),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/sellers/:id/members/invites",
    middlewares: [
      requirePermission("members", "view"),
      ensureSellerIdParamMiddleware,
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformVendorQuery(
        VendorGetSellersParams,
        QueryConfig.listVendorMemberInvitesQueryConfig
      ),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/sellers/:id/members",
    middlewares: [
      requirePermission("members", "view"),
      ensureSellerIdParamMiddleware,
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformVendorQuery(
        VendorGetSellersParams,
        QueryConfig.listVendorMembersQueryConfig
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/sellers/:id/members",
    middlewares: [
      requirePermission("members", "edit"),
      ensureSellerIdParamMiddleware,
      validateAndTransformBody(VendorInviteMember),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/sellers/:id/members/:member_id",
    middlewares: [
      requirePermission("members", "edit"),
      ensureSellerIdParamMiddleware,
      ensureSellerMemberParamMiddleware,
      validateAndTransformBody(VendorUpdateMemberRole),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/sellers/:id/members/:member_id",
    middlewares: [
      requirePermission("members", "manage"),
      ensureSellerIdParamMiddleware,
      ensureSellerMemberParamMiddleware,
    ],
  },
  ])
