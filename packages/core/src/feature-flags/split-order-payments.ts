import { FlagSettings } from "@medusajs/framework/feature-flags"

/**
 * Once a cart payment is captured, give every order of the cart a payment
 * collection of its own (see `workflows/payment/workflows/split-order-payments.ts`).
 *
 * On by default, as upstream ships it. A project that books a cart's capture on
 * its orders itself turns it off: with both at work an order's capture is
 * booked twice, and an order with a payment of its own is refunded at the
 * gateway when it is canceled.
 */
const SplitOrderPaymentsFeatureFlag: FlagSettings = {
  key: "split_order_payments",
  default_val: true,
  env_key: "MEDUSA_FF_SPLIT_ORDER_PAYMENTS",
  description: "Split a captured cart payment into a payment per order",
}

export default SplitOrderPaymentsFeatureFlag
