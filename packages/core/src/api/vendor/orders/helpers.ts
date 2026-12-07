import { MedusaContainer } from "@medusajs/framework"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"

export {
  normalizeOrderPaymentCollections,
  withCartPaymentCollectionFields,
} from "../../utils/split-order-payment-status"

type PriceRows = { id?: string }[] | null

type OrderLinePrices = {
  variant?: { prices?: PriceRows } | null
  offer?: { prices?: PriceRows } | null
}

/**
 * A variant's prices are every store's: its price set holds each store's offer
 * and price-list prices for it. The order page reads `items.variant.prices`,
 * so a line keeps only the prices of its own offer.
 */
export const keepOwnOfferPrices = (order: { items?: unknown[] | null }) => {
  for (const item of (order.items ?? []) as OrderLinePrices[]) {
    const variant = item?.variant
    if (!variant?.prices) {
      continue
    }
    const own = new Set(item.offer?.prices?.map((price) => price.id))
    variant.prices = variant.prices.filter(
      (price) => !!price.id && own.has(price.id)
    )
  }
}

export const validateSellerOrder = async (
  scope: MedusaContainer,
  sellerId: string,
  orderIdOrIds: string | string[]
) => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const orderIds = Array.isArray(orderIdOrIds) ? orderIdOrIds : [orderIdOrIds]

  const { data: sellerOrders } = await query.graph({
    entity: "order_seller",
    filters: {
      seller_id: sellerId,
      order_id: orderIds,
    },
    fields: ["seller_id", "order_id"],
  })

  const foundOrderIds = new Set(sellerOrders.map((so) => so.order_id))
  const missingOrderIds = orderIds.filter((id) => !foundOrderIds.has(id))

  if (missingOrderIds.length > 0) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Order with id: ${missingOrderIds.join(", ")} was not found`
    )
  }
}
