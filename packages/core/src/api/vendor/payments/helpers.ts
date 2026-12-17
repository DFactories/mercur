import { MedusaContainer } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"

export const refetchPayment = async (
  scope: MedusaContainer,
  paymentId: string,
  fields: string[]
) => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const {
    data: [payment],
  } = await query.graph({
    entity: "payment",
    filters: { id: paymentId },
    fields,
  })

  return payment
}

/**
 * The payment collections whose payments validateSellerPayment lets the store
 * read: an order's own collection, or the collection of a cart whose every
 * order is the store's.
 */
export const getSellerPaymentCollectionIds = async (
  scope: MedusaContainer,
  sellerId: string
): Promise<string[]> => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  // shortcut: reads every order id of the store; page through order_seller
  // once a store holds tens of thousands of orders.
  const { data: ownOrders } = await query.graph({
    entity: "order_seller",
    filters: { seller_id: sellerId },
    fields: ["order_id"],
  })
  const ownOrderIds = new Set(
    (ownOrders as { order_id: string }[]).map((link) => link.order_id)
  )
  if (!ownOrderIds.size) {
    return []
  }

  const { data: orderCollections } = await query.graph({
    entity: "order_payment_collection",
    filters: { order_id: [...ownOrderIds] },
    fields: ["payment_collection_id"],
  })
  const collectionIds = new Set(
    (orderCollections as { payment_collection_id: string }[]).map(
      (link) => link.payment_collection_id
    )
  )

  const { data: ownCarts } = await query.graph({
    entity: "order_cart",
    filters: { order_id: [...ownOrderIds] },
    fields: ["cart_id"],
  })
  const cartIds = [
    ...new Set((ownCarts as { cart_id: string }[]).map((link) => link.cart_id)),
  ]

  if (cartIds.length) {
    const { data: cartOrders } = await query.graph({
      entity: "order_cart",
      filters: { cart_id: cartIds },
      fields: ["cart_id", "order_id"],
    })
    const shared = new Set(
      (cartOrders as { cart_id: string; order_id: string }[])
        .filter((link) => !ownOrderIds.has(link.order_id))
        .map((link) => link.cart_id)
    )
    const ownCartIds = cartIds.filter((id) => !shared.has(id))

    if (ownCartIds.length) {
      const { data: cartCollections } = await query.graph({
        entity: "cart_payment_collection",
        filters: { cart_id: ownCartIds },
        fields: ["payment_collection_id"],
      })
      for (const link of cartCollections as { payment_collection_id: string }[]) {
        collectionIds.add(link.payment_collection_id)
      }
    }
  }

  return [...collectionIds]
}

export const validateSellerPayment = async (
  scope: MedusaContainer,
  sellerId: string,
  paymentId: string
) => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  // A payment is either an order's own, or the cart payment its orders share,
  // which is reachable only through the cart.
  const {
    data: [payment],
  } = await query.graph({
    entity: "payment",
    filters: { id: paymentId },
    fields: [
      "id",
      "payment_collection.order.id",
      "payment_collection.cart.id",
    ],
  })

  const paymentCollection = (
    payment as
      | {
          payment_collection?: {
            order?: { id?: string } | null
            cart?: { id?: string } | null
          } | null
        }
      | undefined
  )?.payment_collection

  let orderIds: string[] = []

  if (paymentCollection?.order?.id) {
    orderIds = [paymentCollection.order.id]
  } else if (paymentCollection?.cart?.id) {
    const { data: orderCartLinks } = await query.graph({
      entity: "order_cart",
      filters: { cart_id: paymentCollection.cart.id },
      fields: ["order_id"],
    })

    orderIds = orderCartLinks
      .map((link) => (link as { order_id?: string }).order_id)
      .filter((id): id is string => Boolean(id))
  }

  if (!orderIds.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Payment with id: ${paymentId} was not found`
    )
  }

  const { data: orderSellers } = await query.graph({
    entity: "order_seller",
    filters: { order_id: orderIds },
    fields: ["order_id", "seller_id"],
  })

  const ownOrderIds = new Set(
    (orderSellers as { order_id: string; seller_id: string }[])
      .filter((link) => link.seller_id === sellerId)
      .map((link) => link.order_id)
  )

  if (!ownOrderIds.size) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Payment with id: ${paymentId} was not found`
    )
  }

  // A cart payment shared with other sellers' orders carries the whole
  // purchase, so only the marketplace operator may read or move it.
<<<<<<< HEAD
  if (orderIds.some((id) => !ownOrderIds.has(id))) {
=======
  if (sellerIds.some((id) => id !== sellerId)) {
>>>>>>> origin/upstream/2.5.0-pin
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Payment with id: ${paymentId} is shared with other sellers' orders and can only be managed by the marketplace operator`
    )
  }
}
