import {
  AuthenticatedMedusaRequest,
  maybeApplyLinkFilter,
  MedusaNextFunction,
  MedusaResponse,
  MiddlewareRoute,
} from "@medusajs/framework/http"
import { validateAndTransformQuery } from "@medusajs/framework"

import { requirePermission, resolvePermissionsMiddleware } from "../utils"
import { enforceCoreRoutePermissions } from "./core-route-permissions"
import { adminOrderGroupsMiddlewares } from "./order-groups/middlewares"
import { adminOrderGroupQueryConfig } from "./order-groups/query-config"
import { AdminGetOrderGroupParams } from "./order-groups/validators"
import { adminOrdersMiddlewares } from "./orders/middlewares"
import { adminPaymentsMiddlewares } from "./payments/middlewares"
import { adminCustomerGroupsMiddlewares } from "./customer-groups/middlewares"
import { adminCustomersMiddlewares } from "./customers/middlewares"
import { adminOffersMiddlewares } from "./offers/middlewares"
import { adminOfferDraftsMiddlewares } from "./offer-drafts/middlewares"
import { adminOfferConditionsMiddlewares } from "./offer-conditions/middlewares"
import { adminPayoutsMiddlewares } from "./payouts/middlewares"
import { adminPayoutAccountsMiddlewares } from "./payout-accounts/middlewares"
import { adminSellersMiddlewares } from "./sellers/middlewares"
import { adminRegionsMiddlewares } from "./regions/middlewares"
import { adminMembersMiddlewares } from "./members/middlewares"
import { adminCommissionRatesMiddlewares } from "./commission-rates/middlewares"
import { adminNotificationSettingsMiddlewares } from "./notification-settings/middlewares"

import { adminProductsMiddlewares } from "./products/middlewares"
import { adminPromotionsMiddlewares } from "./promotions/middlewares"
import { adminCampaignsMiddlewares } from "./campaigns/middlewares"
import { adminPriceListsMiddlewares } from "./price-lists/middlewares"
import { adminCollectionsMiddlewares } from "./collections/middlewares"
import { adminProductCategoriesMiddlewares } from "./product-categories/middlewares"
import { adminProductAttributesMiddlewares } from "./product-attributes/middlewares"
import { adminProductChangesMiddlewares } from "./product-changes/middlewares"
import { adminStockLocationsMiddlewares } from "./stock-locations/middlewares"
import { adminReservationsMiddlewares } from "./reservations/middlewares"
import { adminInventoryItemsMiddlewares } from "./inventory-items/middlewares"
import { adminShippingOptionsMiddlewares } from "./shipping-options/middlewares"
import { adminShippingProfilesMiddlewares } from "./shipping-profiles/middlewares"
import { adminReviewsMiddlewares } from "./reviews/middlewares"
import { adminUsersMiddlewares } from "./users/middlewares"

// Admins can scope the platform-wide products/orders lists to one seller via
// ?seller_id=... (used by the operator panel's per-store drill-down).
const maybeApplySellerProductFilter = (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) => {
  if (!req.query.seller_id) {
    return next()
  }

  req.filterableFields.seller_id = req.query.seller_id

  return maybeApplyLinkFilter({
    entryPoint: "product_seller",
    resourceId: "product_id",
    filterableField: "seller_id",
  })(req, res, next)
}

const maybeApplySellerOrderFilter = (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) => {
  if (!req.query.seller_id) {
    return next()
  }

  req.filterableFields.seller_id = req.query.seller_id

  return maybeApplyLinkFilter({
    entryPoint: "order_seller",
    resourceId: "order_id",
    filterableField: "seller_id",
  })(req, res, next)
}

export const adminMiddlewares: MiddlewareRoute[] = [
  {
    matcher: "/admin/*",
    middlewares: [
      resolvePermissionsMiddleware("admin"),
      enforceCoreRoutePermissions,
    ],
  },
  // Fork routes with no middleware group of their own.
  {
    method: ["GET"],
    matcher: "/admin/notification-read-state",
    middlewares: [requirePermission("notifications", "view")],
  },
  {
    method: ["POST"],
    matcher: "/admin/notification-read-state",
    middlewares: [requirePermission("notifications", "edit")],
  },
  {
    method: ["GET"],
    matcher: "/admin/shipping-templates",
    middlewares: [requirePermission("shipping_templates", "view")],
  },
  {
    method: ["GET"],
    matcher: "/admin/shipping-templates/:id",
    middlewares: [requirePermission("shipping_templates", "view")],
  },
  {
    method: ["POST"],
    matcher: "/admin/shipping-templates/:id",
    middlewares: [requirePermission("shipping_templates", "edit")],
  },
  ...adminOrderGroupsMiddlewares,
  {
    method: ["GET"],
    matcher: "/admin/orders/:id/order-group",
    middlewares: [
      validateAndTransformQuery(
        AdminGetOrderGroupParams,
        adminOrderGroupQueryConfig.retrieve
      ),
    ],
  },
  ...adminOrdersMiddlewares,
  ...adminPaymentsMiddlewares,
  ...adminCustomerGroupsMiddlewares,
  ...adminCustomersMiddlewares,
  ...adminOffersMiddlewares,
  ...adminOfferDraftsMiddlewares,
  ...adminOfferConditionsMiddlewares,
  ...adminPayoutsMiddlewares,
  ...adminPayoutAccountsMiddlewares,
  ...adminSellersMiddlewares,
  ...adminRegionsMiddlewares,
  ...adminMembersMiddlewares,
  ...adminCommissionRatesMiddlewares,
  ...adminNotificationSettingsMiddlewares,
  {
    method: ["GET"],
    matcher: "/admin/products",
    middlewares: [
      maybeApplySellerProductFilter,
    ],
  },
  {
    method: ["GET"],
    matcher: "/admin/orders",
    middlewares: [
      maybeApplySellerOrderFilter,
    ],
  },
  ...adminProductsMiddlewares,
  ...adminPromotionsMiddlewares,
  ...adminCampaignsMiddlewares,
  ...adminPriceListsMiddlewares,
  ...adminCollectionsMiddlewares,
  ...adminProductCategoriesMiddlewares,
  ...adminProductAttributesMiddlewares,
  ...adminProductChangesMiddlewares,
  ...adminStockLocationsMiddlewares,
  ...adminReservationsMiddlewares,
  ...adminInventoryItemsMiddlewares,
  ...adminShippingOptionsMiddlewares,
  ...adminShippingProfilesMiddlewares,
  ...adminReviewsMiddlewares,
  ...adminUsersMiddlewares,
]
