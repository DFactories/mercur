import { MiddlewareRoute } from "@medusajs/framework/http"
import {
  validateAndTransformBody,
  validateAndTransformQuery,
} from "@medusajs/framework"
import { retrieveTransformQueryConfig } from "@medusajs/medusa/api/admin/payments/query-config"
import { AdminGetPaymentParams } from "@medusajs/medusa/api/admin/payments/validators"

<<<<<<< HEAD
import { withOriginalMiddlewares } from "../../../utils/disable-medusa-middlewares"
import { AdminCreatePaymentRefund } from "./validators"

export const adminPaymentsMiddlewares = withOriginalMiddlewares(
  "dist/api/admin/payments/middlewares.js",
  [
    {
      method: ["POST"],
      matcher: "/admin/payments/:id/refund",
      middlewares: [
        validateAndTransformBody(AdminCreatePaymentRefund),
        validateAndTransformQuery(
          AdminGetPaymentParams,
          retrieveTransformQueryConfig
        ),
      ],
    },
  ]
=======
import { ORIGINAL_MIDDLEWARES } from "../../../utils/disable-medusa-middlewares"
import { AdminCreatePaymentRefund } from "./validators"

const REFUND_MATCHER = "/admin/payments/:id/refund"

// Medusa's own payment middlewares, their policies included. Only the refund's
// body validator is the fork's, so the order page can name the order.
export const adminPaymentsMiddlewares: MiddlewareRoute[] = (
  (ORIGINAL_MIDDLEWARES["dist/api/admin/payments/middlewares.js"] ??
    []) as MiddlewareRoute[]
).map((route) =>
  route.matcher === REFUND_MATCHER
    ? {
        ...route,
        middlewares: [
          validateAndTransformBody(AdminCreatePaymentRefund),
          validateAndTransformQuery(
            AdminGetPaymentParams,
            retrieveTransformQueryConfig
          ),
        ],
      }
    : route
>>>>>>> origin/dfactories/2.3.1
)
