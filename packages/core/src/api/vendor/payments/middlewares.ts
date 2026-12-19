import { validateAndTransformVendorQuery } from "../../utils/vendor-query-fields"
import {
  requirePermission,
  restrictVendorFields,
  VENDOR_SELLER_PRIVATE_FIELD_SEGMENTS,
} from "../../utils"
import { MiddlewareRoute } from "@medusajs/framework/http"
import { validateAndTransformBody } from "@medusajs/framework"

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

// Provider data holds the buyer's payment-page tokens and secrets.
const restrictVendorPaymentFields = restrictVendorFields([
  ...VENDOR_SELLER_PRIVATE_FIELD_SEGMENTS,
  "data",
  "context",
])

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
  // No refund route: refunds are the operator's alone (owner's decision 11,
  // 2026-11-23), made from the admin after a cancel or a dispute decision.
]
