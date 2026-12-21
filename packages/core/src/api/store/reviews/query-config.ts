import { buildAllowedFields } from "@medusajs/medusa/api/store/utils/allowed-fields"

export const storeReviewFields = [
  "id",
  "display_id",
  "reference",
  "rating",
  "customer_note",
  "seller_note",
  "status",
  "customer.first_name",
  "customer.last_name",
  "created_at",
  "updated_at",
]

export const allowedStoreReviewExtraFields = [
  // The reviews are the caller's own, and the storefront tells a reviewed
  // order from an unreviewed one by this column.
  "order_id",
  "reference_id",
  "customer_id",
  "customer.id",
  "product.id",
  "product.title",
  "product.handle",
  "product.thumbnail",
  "seller.id",
  "seller.name",
  "seller.handle",
  "seller.logo",
]

const allowed = buildAllowedFields(storeReviewFields, allowedStoreReviewExtraFields)

export const storeReviewQueryConfig = {
  list: {
    defaults: storeReviewFields,
    allowed,
    isList: true,
  },
  retrieve: {
    defaults: storeReviewFields,
    allowed,
    isList: false,
  },
}

export const storePublicReviewFields = [
  "id",
  "display_id",
  "rating",
  "customer_note",
  "seller_note",
  "customer.first_name",
  "created_at",
  "updated_at",
]

// Served without authentication, so requested fields are capped at the public
// set: `*customer` or `+customer.email` would otherwise expose the reviewer's
// contact details. The family name stays out as well: a guest reads who
// reviewed by first name only.
export const storePublicReviewQueryConfig = {
  list: {
    defaults: storePublicReviewFields,
    allowed: storePublicReviewFields,
    defaultLimit: 50,
    isList: true,
  },
}
