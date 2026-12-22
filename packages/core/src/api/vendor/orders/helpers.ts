import { MedusaContainer } from "@medusajs/framework"
import { BigNumberInput } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  MathBN,
  MedusaError,
  deduplicate,
} from "@medusajs/framework/utils"

import {
  normalizeOrderPaymentCollections,
  withCartPaymentCollectionFields,
} from "../../utils/split-order-payment-status"
import {
  allocateProportionally,
  getCurrencyDecimalDigits,
} from "../../../workflows/payment/utils/split-order-payment"

type AmountRecord = Record<string, unknown>

type VendorOrderPaymentCollection = AmountRecord & {
  id?: string
  payments?: (AmountRecord & {
    captures?: AmountRecord[] | null
    refunds?: AmountRecord[] | null
  })[] | null
  payment_sessions?: AmountRecord[] | null
}

type VendorOrder = Parameters<typeof normalizeOrderPaymentCollections>[0] & {
  total?: BigNumberInput
  currency_code?: string
  transactions?:
    | {
        reference?: string | null
        reference_id?: string | null
        amount: BigNumberInput
      }[]
    | null
}

const COLLECTION_AMOUNT_FIELDS = [
  "amount",
  "authorized_amount",
  "captured_amount",
]

// The order's own payments, or its total before it is paid, size the seller's
// share of a cart payment it still shares with the other sellers' orders,
// whatever `fields` the caller sent.
export const withVendorOrderPaymentFields = (fields: string[]): string[] =>
  withCartPaymentCollectionFields(
    deduplicate([
      ...fields,
      "total",
      "currency_code",
      "transactions.reference",
      "transactions.reference_id",
      "transactions.amount",
    ])
  )

const scaleAmounts = (
  record: AmountRecord,
  keys: string[],
  toShare: (amount: BigNumberInput) => number
) => {
  for (const key of keys) {
    const value = record[key]
    delete record[`raw_${key}`]

    if (value !== undefined && value !== null) {
      record[key] = toShare(value as BigNumberInput)
    }
  }
}

// Until its capture is split, an order is paid through the cart's payment
// collection, which carries every seller's share of the purchase. A seller
// sees that collection scaled down to its own order. A return, a refund or an
// edit lowers the order total but not what the buyer paid for the order.
const scopeSharedCollectionToOrder = (
  collection: VendorOrderPaymentCollection,
  order: VendorOrder
) => {
  const collectionAmount = MathBN.convert(
    (collection.raw_amount ?? collection.amount ?? 0) as BigNumberInput
  )
  const booked = (reference: string) =>
    (order.transactions ?? []).filter((t) => t.reference === reference)
  const paid = booked("capture").reduce(
    (sum, { amount }) => MathBN.add(sum, amount),
    MathBN.convert(0)
  )
  const share = MathBN.min(
    MathBN.gt(paid, 0) ? paid : MathBN.max(order.total ?? 0, 0),
    collectionAmount
  )
  const weights = [share, MathBN.sub(collectionAmount, share)]
  const decimalDigits = getCurrencyDecimalDigits(order.currency_code)

  const toShare = (amount: BigNumberInput) =>
    MathBN.convert(
      allocateProportionally({ amount, weights, decimalDigits })[0]
    ).toNumber()

  scaleAmounts(collection, COLLECTION_AMOUNT_FIELDS, toShare)

  // Each refund is booked on the one order it pays back.
  const refunds = new Map(
    booked("refund").map(({ reference_id, amount }) => [
      reference_id,
      MathBN.abs(amount),
    ])
  )
  scaleAmounts(collection, ["refunded_amount"], () =>
    MathBN.sum(...refunds.values()).toNumber()
  )

  for (const payment of collection.payments ?? []) {
    scaleAmounts(payment, ["amount"], toShare)
    payment.captures?.forEach((capture) =>
      scaleAmounts(capture, ["amount"], toShare)
    )
    payment.refunds = payment.refunds?.filter((refund) => {
      const amount = refunds.get(refund.id as string)
      if (amount) scaleAmounts(refund, ["amount"], () => amount.toNumber())
      return !!amount
    })
  }

  collection.payment_sessions?.forEach((session) =>
    scaleAmounts(session, ["amount"], toShare)
  )
}

// Provider data holds the buyer's payment-page tokens and secrets.
export const normalizeVendorOrderPayments = <T extends VendorOrder>(
  order: T
): T => {
  const sharedCollectionId = order.cart?.payment_collection
    ? (order.cart.payment_collection as { id?: string }).id
    : undefined

  normalizeOrderPaymentCollections(order)

  for (const collection of (order.payment_collections ??
    []) as VendorOrderPaymentCollection[]) {
    if (sharedCollectionId && collection.id === sharedCollectionId) {
      scopeSharedCollectionToOrder(collection, order)
    }

    collection.payments?.forEach((payment) => delete payment.data)
    collection.payment_sessions?.forEach((session) => {
      delete session.data
      delete session.context
    })
  }

  delete order.transactions

  return order
}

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
