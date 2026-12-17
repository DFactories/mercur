import {
  MedusaRequest,
  MiddlewareRoute,
  authenticate,
} from "@medusajs/framework"

import { vendorCampaignsMiddlewares } from "./campaigns/middlewares"
import { vendorClaimsMiddlewares } from "./claims/middlewares"
import { vendorCollectionsMiddlewares } from "./collections/middlewares"
import { vendorMembersMiddlewares } from "./members/middlewares"
import { vendorCurrenciesMiddlewares } from "./currencies/middlewares"
import { vendorCustomersMiddlewares } from "./customers/middlewares"
import { vendorCustomerGroupsMiddlewares } from "./customer-groups/middlewares"
import { vendorExchangesMiddlewares } from "./exchanges/middlewares"
import { vendorFulfillmentProvidersMiddlewares } from "./fulfillment-providers/middlewares"
import { vendorFulfillmentSetsMiddlewares } from "./fulfillment-sets/middlewares"
import { vendorInventoryItemsMiddlewares } from "./inventory-items/middlewares"
import { vendorOffersMiddlewares } from "./offers/middlewares"
import { vendorOfferConditionsMiddlewares } from "./offer-conditions/middlewares"
import { vendorOrderEditsMiddlewares } from "./order-edits/middlewares"
import { vendorOrdersMiddlewares } from "./orders/middlewares"
import { vendorPaymentsMiddlewares } from "./payments/middlewares"
import { vendorPayoutsMiddlewares } from "./payouts/middlewares"
import { vendorPayoutAccountsMiddlewares } from "./payout-accounts/middlewares"
import { vendorPriceListsMiddlewares } from "./price-lists/middlewares"
import { vendorPricePreferencesMiddlewares } from "./price-preferences/middlewares"
import { vendorProductCategoriesMiddlewares } from "./product-categories/middlewares"
import { vendorProductsMiddlewares } from "./products/middlewares"
import { vendorProductTypesMiddlewares } from "./product-types/middlewares"
import { vendorProductVariantsMiddlewares } from "./product-variants/middlewares"
import { vendorPromotionsMiddlewares } from "./promotions/middlewares"
import { vendorRegionsMiddlewares } from "./regions/middlewares"
import { vendorRefundReasonsMiddlewares } from "./refund-reasons/middlewares"
import { vendorReservationsMiddlewares } from "./reservations/middlewares"
import { vendorReturnReasonsMiddlewares } from "./return-reasons/middlewares"
import { vendorReturnsMiddlewares } from "./returns/middlewares"
import { vendorReviewsMiddlewares } from "./reviews/middlewares"
import { vendorSalesChannelsMiddlewares } from "./sales-channels/middlewares"
import { vendorSellersMiddlewares } from "./sellers/middlewares"
import { vendorShippingOptionsMiddlewares } from "./shipping-options/middlewares"
import { vendorShippingOptionTypesMiddlewares } from "./shipping-option-types/middlewares"
import { vendorShippingProfilesMiddlewares } from "./shipping-profiles/middlewares"
import { vendorStockLocationsMiddlewares } from "./stock-locations/middlewares"
import { vendorStoresMiddlewares } from "./stores/middlewares"
import { vendorUploadsMiddlewares } from "./uploads/middlewares"
<<<<<<< HEAD
import {
  ensureSellerMiddleware,
  requirePermission,
  resolvePermissionsMiddleware,
  resolvePluginUnauthenticatedRoutes,
  restrictVendorFields,
  scanUnauthenticatedRoutes,
  unlessBaseUrl,
  vendorCorsMiddleware,
  VENDOR_SELLER_PRIVATE_FIELD_SEGMENTS,
} from "../utils"
=======
import { ensureSellerMiddleware, scanUnauthenticatedRoutes, unlessBaseUrl, vendorCorsMiddleware } from "../utils"
import { guardVendorFields } from "../utils/guard-vendor-fields"
>>>>>>> origin/dfactories/2.3.1
import { vendorProductAttributesMiddlewares } from "./product-attributes/middlewares"
import { vendorProductTagsMiddlewares } from "./product-tags/middlewares"

// Case-insensitive and slash-tolerant because Express routes a path that way:
// `GET /VENDOR/SELLERS` reached the store list through the seat check, and
// the selected store's role then judged every store in it (R2-36).
const unauthenticatedRoutes = [
  /^\/vendor\/sellers\/?$/i,
  /^\/vendor\/sellers\/select\/?$/i,
  /^\/vendor\/feature-flags\/?$/i,
  /^\/vendor\/members\/invites\/accept\/?$/i,
  /^\/vendor\/auth\/phone\/request-otp\/?$/i,
  /^\/vendor\/auth\/phone\/verify-otp\/?$/i,
  ...scanUnauthenticatedRoutes(process.cwd()),
]

// Marketplace-level routes: authenticated, but reachable before the member
// belongs to a seller (onboarding). They authenticate through their own
// matcher with `allowUnregistered: true`, so the catch-all must skip them.
<<<<<<< HEAD
const sellerlessRoutes = [
  ...unauthenticatedRoutes,
  /^\/vendor\/stores$/,
  /^\/vendor\/sellers\/handle-availability$/,
]

const resolveSellerlessRoutes = async (req: MedusaRequest) => [
  ...sellerlessRoutes,
  ...(await resolvePluginUnauthenticatedRoutes(req)),
]
=======
export const sellerlessRoutes = [...unauthenticatedRoutes, /^\/vendor\/stores\/?$/i]
>>>>>>> origin/dfactories/2.3.1

export const vendorMiddlewares: MiddlewareRoute[] = [
  {
    matcher: "/vendor/sellers",
    method: ["POST", "GET"],
    middlewares: [
      authenticate("member", ["session", "bearer"], {
        allowUnregistered: true,
      }),
    ],
  },
  {
    matcher: "/vendor/stores",
    method: ["GET"],
    middlewares: [
      authenticate("member", ["session", "bearer"], {
        allowUnregistered: true,
      }),
    ],
  },
  {
    matcher: "/vendor/sellers/handle-availability",
    method: ["GET"],
    middlewares: [
      authenticate("member", ["session", "bearer"], {
        allowUnregistered: true,
      }),
    ],
  },
  {
    matcher: "/vendor/sellers/select",
    method: ["POST"],
    middlewares: [
      authenticate("member", ["session", "bearer"], {
        allowUnregistered: false,
      }),
    ],
  },
  {
    matcher: "/vendor/*",
    middlewares: [
      vendorCorsMiddleware,
      restrictVendorFields(VENDOR_SELLER_PRIVATE_FIELD_SEGMENTS),
      unlessBaseUrl(
        resolveSellerlessRoutes,
        authenticate("member", ["session", "bearer"], {
          allowUnregistered: false,
        })
      ),
      unlessBaseUrl(
        resolveSellerlessRoutes,
        ensureSellerMiddleware
      ),
<<<<<<< HEAD
      unlessBaseUrl(
        resolveSellerlessRoutes,
        resolvePermissionsMiddleware("vendor")
      ),
=======
      // Methodless, so it runs before every vendor route's own validator.
      guardVendorFields,
>>>>>>> origin/dfactories/2.3.1
    ],
  },
  // Each member's own read state of the store's feed; the route has no
  // middleware group of its own.
  {
    method: ["GET"],
    matcher: "/vendor/notification-read-state",
    middlewares: [requirePermission("notifications", "view")],
  },
  {
    method: ["POST"],
    matcher: "/vendor/notification-read-state",
    middlewares: [requirePermission("notifications", "edit")],
  },
  ...vendorMembersMiddlewares,
  ...vendorCampaignsMiddlewares,
  ...vendorClaimsMiddlewares,
  ...vendorCollectionsMiddlewares,
  ...vendorCurrenciesMiddlewares,
  ...vendorCustomersMiddlewares,
  ...vendorCustomerGroupsMiddlewares,
  ...vendorExchangesMiddlewares,
  ...vendorFulfillmentProvidersMiddlewares,
  ...vendorFulfillmentSetsMiddlewares,
  ...vendorInventoryItemsMiddlewares,
  ...vendorOffersMiddlewares,
  ...vendorOfferConditionsMiddlewares,
  ...vendorOrderEditsMiddlewares,
  ...vendorOrdersMiddlewares,
  ...vendorPaymentsMiddlewares,
  ...vendorPayoutsMiddlewares,
  ...vendorPayoutAccountsMiddlewares,
  ...vendorPriceListsMiddlewares,
  ...vendorPricePreferencesMiddlewares,
  ...vendorProductCategoriesMiddlewares,
  ...vendorProductAttributesMiddlewares,
  ...vendorProductsMiddlewares,
  ...vendorProductTypesMiddlewares,
  ...vendorProductVariantsMiddlewares,
  ...vendorPromotionsMiddlewares,
  ...vendorRegionsMiddlewares,
  ...vendorRefundReasonsMiddlewares,
  ...vendorReservationsMiddlewares,
  ...vendorReturnReasonsMiddlewares,
  ...vendorReturnsMiddlewares,
  ...vendorReviewsMiddlewares,
  ...vendorSalesChannelsMiddlewares,
  ...vendorSellersMiddlewares,
  ...vendorShippingOptionsMiddlewares,
  ...vendorShippingOptionTypesMiddlewares,
  ...vendorShippingProfilesMiddlewares,
  ...vendorStockLocationsMiddlewares,
  ...vendorStoresMiddlewares,
  ...vendorUploadsMiddlewares,
  ...vendorProductTagsMiddlewares,
]
