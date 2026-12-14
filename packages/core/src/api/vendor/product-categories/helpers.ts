import type { MedusaContainer } from "@medusajs/framework/types"

import { getProductIdsAccessibleToSeller } from "../products/helpers"

/** Asking for a category's products also asks for their ids, which keepAccessibleProducts needs. */
export const withProductIds = (fields: string[]) =>
  fields.some((field) => field.split(".")[0] === "products") &&
  !fields.includes("products.id")
    ? [...fields, "products.id"]
    : fields

type CategoryNode = {
  products?: { id?: string }[] | null
  category_children?: CategoryNode[] | null
  parent_category?: CategoryNode | null
}

/**
 * Every category an answer holds. With a tree flag, Medusa 2.18's tree
 * builder (buildProductCategoriesWithTree) loads each subcategory and parent
 * with the listed categories' relations, `products` included, and hangs the
 * same node objects under `category_children` and `parent_category`.
 */
const categoryNodes = (categories: CategoryNode[]) => {
  const nodes = new Set<CategoryNode>()
  const visit = (node: CategoryNode | null | undefined) => {
    if (!node || typeof node !== "object" || nodes.has(node)) {
      return
    }
    nodes.add(node)
    if (Array.isArray(node.category_children)) {
      node.category_children.forEach(visit)
    }
    visit(node.parent_category)
  }
  categories.forEach(visit)
  return [...nodes]
}

/**
 * A category lists every store's products, drafts and products restricted to
 * other stores included. A store keeps the ones GET /vendor/products lists to
 * it, on every category of the answer, so the panel's category page still
 * preselects the store's own.
 */
export const keepAccessibleProducts = async (
  scope: MedusaContainer,
  sellerId: string,
  listed: CategoryNode[]
) => {
  const categories = categoryNodes(listed)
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
