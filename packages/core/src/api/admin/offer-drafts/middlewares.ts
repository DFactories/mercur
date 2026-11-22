import { MiddlewareRoute } from "@medusajs/framework/http"
import {
  validateAndTransformBody,
  validateAndTransformQuery,
} from "@medusajs/framework"

import { requirePermission } from "../../utils"
import {
  AdminCreateOfferDrafts,
  AdminGetOfferDraftsParams,
} from "./validators"

export const adminOfferDraftsMiddlewares: MiddlewareRoute[] = [
  {
    method: ["GET"],
    matcher: "/admin/offer-drafts",
    middlewares: [
      requirePermission("offer_drafts", "view"),
      validateAndTransformQuery(AdminGetOfferDraftsParams, {}),
    ],
  },
  {
    method: ["POST"],
    matcher: "/admin/offer-drafts",
    middlewares: [
      requirePermission("offer_drafts", "edit"),
      validateAndTransformBody(AdminCreateOfferDrafts),
    ],
  },
  {
    method: ["GET"],
    matcher: "/admin/offer-drafts/:id",
    middlewares: [requirePermission("offer_drafts", "view")],
  },
  {
    method: ["DELETE"],
    matcher: "/admin/offer-drafts/:id",
    middlewares: [requirePermission("offer_drafts", "manage")],
  },
]
