<<<<<<< HEAD
import { requirePermission } from "../../utils"
import { validateAndTransformQuery } from "@medusajs/framework"
import { MiddlewareRoute } from "@medusajs/framework/http"
import { listPriceListQueryConfig } from "@medusajs/medusa/api/admin/price-lists/query-config"
import { AdminGetPriceListsParams } from "@medusajs/medusa/api/admin/price-lists/validators"
=======
import {
  validateAndTransformBody,
  validateAndTransformQuery,
} from "@medusajs/framework"
import { MiddlewareRoute, MiddlewareVerb } from "@medusajs/framework/http"
import {
  listPriceListPriceQueryConfig,
  listPriceListQueryConfig,
  retrivePriceListQueryConfig,
} from "@medusajs/medusa/api/admin/price-lists/query-config"
import {
  AdminGetPriceListPriceParams,
  AdminGetPriceListsParams,
} from "@medusajs/medusa/api/admin/price-lists/validators"
import { createBatchBody } from "@medusajs/medusa/api/utils/validators"
>>>>>>> origin/dfactories/2.3.1
import { z } from "zod"

import { ORIGINAL_MIDDLEWARES } from "../../../utils/disable-medusa-middlewares"
import {
  AdminCreatePriceList,
  AdminCreatePriceListPrice,
  AdminUpdatePriceListPrice,
} from "./validators"

const LIST_MATCHER = "/admin/price-lists"
const PRICES_BATCH_MATCHER = "/admin/price-lists/:id/prices/batch"

const capturedBase = (ORIGINAL_MIDDLEWARES[
  "dist/api/admin/price-lists/middlewares.js"
] ?? []) as MiddlewareRoute[]

const routeHas = (route: MiddlewareRoute, method: MiddlewareVerb) => {
  const methods = Array.isArray(route.method)
    ? route.method
    : route.method
    ? [route.method]
    : []
  return methods.includes(method)
}

const baseWithoutOverrides = capturedBase.filter((route) => {
  if (route.matcher === LIST_MATCHER && routeHas(route, "GET")) {
    return false
  }
  return true
})

// Medusa's two price writes keep their policies and body limit; only the body
// validator is the fork's, so a list price must be above zero.
const withPositivePrices = (route: MiddlewareRoute): MiddlewareRoute => {
  if (!routeHas(route, "POST")) {
    return route
  }
  if (route.matcher === LIST_MATCHER) {
    return {
      ...route,
      middlewares: [
        validateAndTransformBody(AdminCreatePriceList),
        validateAndTransformQuery(
          AdminGetPriceListsParams,
          retrivePriceListQueryConfig
        ),
      ],
    }
  }
  if (route.matcher === PRICES_BATCH_MATCHER) {
    return {
      ...route,
      middlewares: [
        validateAndTransformBody(
          createBatchBody(AdminCreatePriceListPrice, AdminUpdatePriceListPrice)
        ),
        validateAndTransformQuery(
          AdminGetPriceListPriceParams,
          listPriceListPriceQueryConfig
        ),
      ],
    }
  }
  return route
}

const dateOperators = z
  .object({
    $gt: z.string(),
    $gte: z.string(),
    $lt: z.string(),
    $lte: z.string(),
  })
  .partial()

// The native list validator only exposes `status`. Add the marketplace list
// filters used by the admin Price Lists table (`type`, `created_at`,
// `updated_at`) — all native `price_list` columns, so the default handler
// applies them as filters once they pass validation; no link resolution needed.
const AdminGetPriceListsWithFilters = AdminGetPriceListsParams.merge(
  z.object({
    type: z
      .union([
        z.enum(["sale", "override"]),
        z.array(z.enum(["sale", "override"])),
      ])
      .optional(),
    created_at: dateOperators.optional(),
    updated_at: dateOperators.optional(),
  })
)

export const adminPriceListsMiddlewares: MiddlewareRoute[] = [
  ...baseWithoutOverrides.map(withPositivePrices),
  {
    method: ["GET"],
    matcher: LIST_MATCHER,
    middlewares: [
      requirePermission("price_lists", "view"),
      validateAndTransformQuery(
        AdminGetPriceListsWithFilters,
        listPriceListQueryConfig
      ),
    ],
  },
]
