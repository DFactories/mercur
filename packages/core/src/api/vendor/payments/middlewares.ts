<<<<<<< HEAD
import { MiddlewareRoute } from "@medusajs/framework/http"
=======
import { validateAndTransformVendorQuery } from "../../utils/vendor-query-fields"
import {
  applySellerLinkFilter,
  requirePermission,
  restrictVendorFields,
  VENDOR_SELLER_PRIVATE_FIELD_SEGMENTS,
} from "../../utils"
import {
  MiddlewareRoute,
} from "@medusajs/framework/http"
>>>>>>> origin/upstream/2.5.0-pin
import {
  validateAndTransformBody,
} from "@medusajs/framework"

import {
  vendorPaymentQueryConfig,
  vendorPaymentProviderQueryConfig,
} from "./query-config"
import {
  VendorCreatePaymentCapture,
  VendorGetPaymentParams,
  VendorGetPaymentProvidersParams,
  VendorGetPaymentsParams,
} from "./validators"
<<<<<<< HEAD
import { requirePermission } from "../../utils"
=======

// Order payments hang off the order's payment collection; cart-stage
// payments are only reachable through the cart and are not listed here.
// Provider data holds the buyer's payment-page tokens and secrets.
const restrictVendorPaymentFields = restrictVendorFields([
  ...VENDOR_SELLER_PRIVATE_FIELD_SEGMENTS,
  "data",
  "context",
])

const applySellerPaymentLinkFilter = applySellerLinkFilter([
  "payment_collection",
  "order",
  "seller",
])
>>>>>>> origin/upstream/2.5.0-pin

export const vendorPaymentsMiddlewares: MiddlewareRoute[] = [
  {
    method: ["GET"],
    matcher: "/vendor/payments",
    middlewares: [
      requirePermission("payments", "view"),
      restrictVendorPaymentFields,
      validateAndTransformVendorQuery(
        VendorGetPaymentsParams,
        vendorPaymentQueryConfig.list
      ),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/payments/payment-providers",
    middlewares: [
      requirePermission("payments", "view"),
      validateAndTransformVendorQuery(
        VendorGetPaymentProvidersParams,
        vendorPaymentProviderQueryConfig.list
      ),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/payments/:id",
    middlewares: [
      requirePermission("payments", "view"),
      restrictVendorPaymentFields,
      validateAndTransformVendorQuery(
        VendorGetPaymentParams,
        vendorPaymentQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/payments/:id/capture",
    middlewares: [
      requirePermission("payments", "edit"),
      restrictVendorPaymentFields,
      validateAndTransformBody(VendorCreatePaymentCapture),
      validateAndTransformVendorQuery(
        VendorGetPaymentParams,
        vendorPaymentQueryConfig.retrieve
      ),
    ],
  },
<<<<<<< HEAD
  // No refund route: refunds are the operator's alone (owner's decision 11,
  // 2026-11-23), made from the admin after a cancel or a dispute decision.
=======
  {
    method: ["POST"],
    matcher: "/vendor/payments/:id/refund",
    middlewares: [
      requirePermission("payments", "edit"),
      restrictVendorPaymentFields,
      validateAndTransformBody(VendorCreatePaymentRefund),
      validateAndTransformVendorQuery(
        VendorGetPaymentParams,
        vendorPaymentQueryConfig.retrieve
      ),
    ],
  },
>>>>>>> origin/upstream/2.5.0-pin
]
