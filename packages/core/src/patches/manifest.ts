export interface PatchEntry {
  /** Patch file under `patches/`, named `<package>@<generated-from-version>.patch`. */
  file: string
  package: string
  /**
   * Versions the patch is allowed to be attempted against. Applying is still
   * gated on the diff's own context matching — this range only produces a
   * clearer error than a failed hunk when a bump is known to be incompatible.
   */
  compatible: { from: string; to: string }
  /** Surfaced in boot logs and in the error raised when the patch stops applying. */
  reason: string
}

export const PATCHES: PatchEntry[] = [
  {
    file: "@medusajs+core-flows@2.18.0.patch",
    package: "@medusajs/core-flows",
    // Both targeted files are byte-identical in 2.17.2 and 2.18.0.
    compatible: { from: "2.17.0", to: "2.19.0" },
    reason:
      "refreshCartShippingMethodsWorkflow deletes any shipping method whose " +
      "profile is not required by a cart item, deriving that set from each " +
      "item's master product. In Mercur the profile belongs to the offer — the " +
      "product link is one-to-one and the first offerer wins it — so in a " +
      "multi-seller cart holding a co-sold product every other seller's method " +
      "is judged orphaned and checkout fails. The patch disables that cleanup. " +
      "See mercurjs/mercur#1442.",
  },
  {
    file: "@medusajs+core-flows@2.18.0-line-offer-price.patch",
    package: "@medusajs/core-flows",
    compatible: { from: "2.18.0", to: "2.19.0" },
    reason:
      "getVariantsAndItemsWithPrices builds every line's pricing context from one " +
      "base, and the cart refresh's setPricingContext hook puts every offer of the " +
      "cart in it. The offers of a variant share its price set and are told apart by " +
      "an offer_id rule, so on every refresh all lines of a variant sold by two " +
      "offers took the cheaper offer's price. Each line is priced with its own offer.",
  },
  {
    file: "@medusajs+core-flows@2.18.0-seller-promotion-scope.patch",
    package: "@medusajs/core-flows",
    // The targeted step is byte-identical from 2.18.0 through 2.22.3.
    compatible: { from: "2.18.0", to: "2.19.0" },
    reason:
      "prepareAdjustmentsFromPromotionActionsStep hands back every adjustment the " +
      "promotion module computes for the whole cart, and every cart refresh runs it " +
      "through updateCartPromotionsWorkflow. Without the seller scope applied in the " +
      "step itself, a seller's promotion lands on other sellers' line items and " +
      "shipping methods as soon as the cart is touched. See GHSA-w4vq-6jvh-cfpg.",
  },
]
