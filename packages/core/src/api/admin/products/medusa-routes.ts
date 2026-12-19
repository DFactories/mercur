import { validateAndTransformQuery } from "@medusajs/framework"
import {
  MedusaRequest,
  MedusaResponse,
  MiddlewareRoute,
} from "@medusajs/framework/http"
import { listOptionConfig } from "@medusajs/medusa/api/admin/products/query-config"
import { AdminGetProductOptionsParams } from "@medusajs/medusa/api/admin/products/validators"

/**
 * Medusa's admin product routes this package does not replace.
 *
 * `utils/disable-medusa-middlewares.ts` empties Medusa's admin product
 * middlewares, but a route file cannot be unregistered, so Medusa's handlers
 * for these kept answering with no validator in front of them: mostly a 500,
 * after which the inventory-item DELETE had already unlinked the item.
 * Each one is given its middleware back or closed. Every entry names its
 * method: without one the matcher is a prefix.
 */
const closed = (message: string) => (_req: MedusaRequest, res: MedusaResponse) => {
  res.status(404).json({ type: "not_found", message })
}

// Stock sits on each store's offer (`offer_inventory_item`) and master
// variants are created with `manage_inventory: false`.
const NO_VARIANT_INVENTORY = closed(
  "A product variant holds no inventory here: stock belongs to each store's offer"
)
// Medusa's handlers ignore `:id` and never check that the image and the
// variants share a product.
const NO_VARIANT_IMAGE_BATCH = closed(
  "Variant images are not set through this route here"
)
// Medusa's importer writes `variant_price_*` columns as variant prices with no
// offer, and its export lists them without their offers, sellers or attributes.
const NO_CSV_IMPORT = closed(
  "Medusa's product CSV import is not available here: prices belong to each store's offer"
)
const NO_CSV_EXPORT = closed(
  "Medusa's product CSV export is not available here: prices belong to each store's offer"
)

export const adminProductMedusaRoutesMiddlewares: MiddlewareRoute[] = [
  {
    method: ["GET"],
    matcher: "/admin/products/:id/options",
    middlewares: [
      validateAndTransformQuery(AdminGetProductOptionsParams, listOptionConfig),
    ],
  },
  {
    method: ["POST"],
    matcher: "/admin/products/:id/options/batch",
    middlewares: [
      closed(
        "A product's options follow its variant-axis attributes: change them through POST /admin/products/:id/attributes/batch"
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/admin/products/:id/images/:image_id/variants/batch",
    middlewares: [NO_VARIANT_IMAGE_BATCH],
  },
  {
    method: ["POST"],
    matcher: "/admin/products/:id/variants/:variant_id/images/batch",
    middlewares: [NO_VARIANT_IMAGE_BATCH],
  },
  {
    method: ["POST"],
    matcher: "/admin/products/:id/variants/:variant_id/inventory-items",
    middlewares: [NO_VARIANT_INVENTORY],
  },
  {
    method: ["POST", "DELETE"],
    matcher:
      "/admin/products/:id/variants/:variant_id/inventory-items/:inventory_item_id",
    middlewares: [NO_VARIANT_INVENTORY],
  },
  {
    method: ["POST"],
    matcher: "/admin/products/:id/variants/inventory-items/batch",
    middlewares: [NO_VARIANT_INVENTORY],
  },
  ...[
    "/admin/products/import",
    "/admin/products/import/:transaction_id/confirm",
    "/admin/products/imports",
    "/admin/products/imports/:transaction_id/confirm",
  ].map(
    (matcher): MiddlewareRoute => ({
      method: ["POST"],
      matcher,
      middlewares: [NO_CSV_IMPORT],
    })
  ),
  {
    method: ["POST"],
    matcher: "/admin/products/export",
    middlewares: [NO_CSV_EXPORT],
  },
]
