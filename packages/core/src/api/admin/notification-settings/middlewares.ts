import { MiddlewareRoute } from "@medusajs/framework/http"
import { validateAndTransformBody } from "@medusajs/framework"

import { requirePermission } from "../../utils"
import { AdminUpdateNotificationSettings } from "./validators"

export const adminNotificationSettingsMiddlewares: MiddlewareRoute[] = [
  {
    method: ["GET"],
    matcher: "/admin/notification-settings",
    middlewares: [requirePermission("notification_settings", "view")],
  },
  {
    method: ["POST"],
    matcher: "/admin/notification-settings",
    middlewares: [
      requirePermission("notification_settings", "edit"),
      validateAndTransformBody(AdminUpdateNotificationSettings),
    ],
  },
]
