import { AuthenticatedMedusaRequest, MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ProductCollectionDTO } from "@medusajs/types"

import { getProductIdsAccessibleToSeller } from "../products/helpers"

export const refetchCollection = async (
  id: string,
  scope: MedusaContainer,
  fields: string[]
) => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const {
    data: [collection],
  } = await query.graph({
    entity: "product_collection",
    fields,
    filters: { id },
  })

  return collection
}

/**
 * A collection lists every store's products, other stores' drafts included. A
 * store keeps the ones GET /vendor/products lists to it, as a category does;
 * `product_seller` alone misses every product the store made itself.
 */
export const wrapCollectionsWithProducts = async (collections: ProductCollectionDTO[], req: AuthenticatedMedusaRequest) => {
  if (!collections.length) {
    return
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data: products } = await query.graph({
    entity: "product",
    filters: {
      collection_id: collections.map((collection) => collection.id),
    },
    fields: ["*"],
  })

  const accessible = await getProductIdsAccessibleToSeller(
    req.scope,
    req.seller_context!.seller_id,
    products.map((product) => product.id)
  )

  collections.forEach(collection => {
    collection.products = products.filter(
      (product) => product.collection_id === collection.id && accessible.has(product.id)
    )
  })
}