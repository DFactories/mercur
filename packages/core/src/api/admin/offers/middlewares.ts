import { requirePermission } from "../../utils"
import { MiddlewareRoute } from "@medusajs/framework/http"
import {
  validateAndTransformBody,
  validateAndTransformQuery,
} from "@medusajs/framework"
import { PolicyOperation } from "@medusajs/framework/utils"

import {
  applyGroupedOfferProductFilter,
  applyOfferDraftVisibility,
} from "../../utils"
import { adminOfferQueryConfig } from "./query-config"
import {
  AdminCreateOffersBatch,
  AdminGetOfferParams,
  AdminGetOfferStatisticsParams,
  AdminGetOffersParams,
} from "./validators"
import { applySpellingInsensitiveSearch } from "../../utils/digit-insensitive-search"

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
      validateAndTransformQuery(
        AdminGetOffersParams,
        adminOfferQueryConfig.list
      ),
    ],
    // The guard reads a POST below /admin/offers as an update; this one only
    // creates.
    policies: [{ resource: "offer", operation: PolicyOperation.create }],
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
