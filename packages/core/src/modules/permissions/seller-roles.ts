import { PermissionMap, PermissionRight, RoleGrant, SellerRole } from "@mercurjs/types"

const grant = (right: PermissionRight, ...keys: string[]): PermissionMap =>
  Object.fromEntries(keys.map((key) => [key, right]))

/**
 * Products, offers, stock, prices and shipping: the catalogue half of running a
 * store. Shared by Inventory Management and the assisted operator.
 */
const CATALOGUE: PermissionMap = {
  ...grant(
    "manage",
    "products",
    "product_tags",
    "product_types",
    "product_categories",
    "product_collections",
    "product_attributes",
    "offers",
    "inventory_items",
    "reservations",
    "stock_locations",
    "price_lists",
    "shipping_options",
    "fulfillment_sets"
  ),
  ...grant("edit", "product_changes", "price_preferences"),
  ...grant(
    "view",
    "members",
    "store",
    "shipping_profiles",
    "regions",
    "sales_channels"
  ),
}

// Every seat keeps its own read state of the store's feed.
const FEED: PermissionMap = { notifications: "edit" }

/**
 * The built-in seller roles. The ids are stored in `seller_member.role_id` and
 * `member_invite.role_id`, so they never change.
 */
export const DEFAULT_SELLER_ROLES: Record<string, RoleGrant> = {
  [SellerRole.SELLER_ADMINISTRATION]: "*",
  [SellerRole.INVENTORY_MANAGEMENT]: { ...CATALOGUE, ...FEED },
  [SellerRole.ORDER_MANAGEMENT]: {
    ...grant(
      "manage",
      "orders",
      "orders.edits",
      "orders.returns",
      "return_reasons",
      "refund_reasons"
    ),
    ...grant(
      "view",
      "members",
      "customers",
      "customer_groups",
      "products",
      "offers",
      "inventory_items",
      "stock_locations",
      "shipping_options",
      "shipping_profiles",
      "payments",
      "store",
      "regions",
      "product_categories",
      "product_collections",
      "product_tags",
      "product_types"
    ),
    ...FEED,
  },
  /**
   * The bank details, both halves: reading them stopped being part of being a
   * member, and changing them reaches exactly one route,
   * `POST /vendor/sellers/:id/payment-details`. A store can put its finances
   * in someone's hands without making them a full Seller Administration; no
   * other seat below has either half.
   */
  [SellerRole.ACCOUNTING]: {
    ...grant("edit", "seller_payment_details", "payout_accounts"),
    ...grant(
      "view",
      "members",
      "payouts",
      "commission_lines",
      "commission_rates",
      "payments",
      "orders",
      "orders.returns",
      "store",
      "regions"
    ),
    ...FEED,
  },
  [SellerRole.SUPPORT]: {
    ...grant("manage", "reviews"),
    ...grant(
      "view",
      "members",
      "orders",
      "orders.returns",
      "return_reasons",
      "customers",
      "customer_groups",
      "products",
      "offers",
      "store",
      "shipping_options",
      "payments",
      "regions"
    ),
    ...FEED,
  },
  /**
   * Assisted onboarding: an internal operator filling a store in for the
   * producer who owns it. The store profile and the catalogue are the job; the
   * bank details, the team and publishing belong to the producer alone, so the
   * map is explicit rather than "*".
   */
  [SellerRole.ASSISTED_OPERATOR]: { ...CATALOGUE, store: "edit", ...FEED },
}
