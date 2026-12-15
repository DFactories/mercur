/**
 * Held while actions are added to a request and while a request is confirmed,
 * so an edit can never land in a request after its actions were applied.
 */
export const productChangeLockKey = (changeId: string) =>
  `product-change:${changeId}`

/**
 * Held by a save from the moment it reads the product and the store's open
 * request until its change is staged, and by a confirm, decline or cancel, so a
 * save never diffs against a product or a request another is halfway through
 * changing. Always taken before {@link productChangeLockKey}.
 */
export const productEditLockKey = (productId: string) =>
  `product-edit:${productId}`
