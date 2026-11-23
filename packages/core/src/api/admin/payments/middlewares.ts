import { MiddlewareRoute } from "@medusajs/framework/http"
import {
  validateAndTransformBody,
  validateAndTransformQuery,
} from "@medusajs/framework"
import { retrieveTransformQueryConfig } from "@medusajs/medusa/api/admin/payments/query-config"
import { AdminGetPaymentParams } from "@medusajs/medusa/api/admin/payments/validators"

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
)
