import type { MedusaContainer } from "@medusajs/framework/types"

import { getProductIdsAccessibleToSeller } from "../products/helpers"

/** Asking for a category's products also asks for their ids, which keepAccessibleProducts needs. */
export const withProductIds = (fields: string[]) =>
  fields.some((field) => field.split(".")[0] === "products") &&
  !fields.includes("products.id")
    ? [...fields, "products.id"]
    : fields

/**
 * A category lists every store's products, drafts and products restricted to
 * other stores included. A store keeps the ones GET /vendor/products lists to
 * it, so the panel's category page still preselects the store's own.
 */
export const keepAccessibleProducts = async (
  scope: MedusaContainer,
  sellerId: string,
  categories: { products?: { id?: string }[] | null }[]
) => {
  const productIds = categories.flatMap((category) =>
    Array.isArray(category.products)
      ? category.products.flatMap((product) => (product?.id ? [product.id] : []))
      : []
  )
  const accessible = await getProductIdsAccessibleToSeller(
    scope,
    sellerId,
    productIds
  )

  for (const category of categories) {
    if (category.products !== undefined) {
      category.products = Array.isArray(category.products)
        ? category.products.filter(
            (product) => !!product?.id && accessible.has(product.id)
          )
        : []
    }
  }
}
