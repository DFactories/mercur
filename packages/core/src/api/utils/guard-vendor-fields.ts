import type {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { vendorStoreDisallowedFields } from "../vendor/stores/query-config"

/**
 * What a `fields` or `order` path may walk on a vendor route.
 *
 * Vendor routes hand the caller's `fields` to `query.graph`, and Medusa 2.18
 * enforces neither usual guard: a query config's `allowed` list applies only
 * behind the off-by-default `rbac_filter_fields` flag, and `req.disallowed`
 * (upstream #1649, and `restrictVendorFields` on the 2.4.1 line) is never
 * read. A path starting at the store's own record walked into every other
 * store through the records stores share: a product, a buyer or a category is
 * linked to each store that sells or serves it.
 *
 * The raw query is checked here, before any route's validator parses it, and
 * a path into another store, a buyer's cart or a shared price set is refused
 * with a 400. The panels never send one: `guard-vendor-fields.spec.ts` runs
 * every field list they send through `vendorFieldRefusal`.
 */

/** Another store, its team or an invite to it. */
const OTHER_STORES = new Set(["sellers", "seller_members", "token", "token_hash"])

const STORE_PRIVATE = new Set([
  "payment_details",
  "professional_details",
  "member_invites",
  "members",
])

/** What the store page reads of the caller's own store. */
const OWN_STORE_READABLE = new Set(["payment_details", "professional_details"])

/**
 * An offer's `line_items` are the cart lines of buyers' open carts (#1800), a
 * buyer's `orders` are its orders with every store, and an order group names
 * the cart and each store's order. A variant's `order_items` are every store's
 * sales of it, a product's `changes` every store's edit requests with the
 * operator's notes, a product's or a buyer's `reviews` every store's, a
 * fulfillment provider's `locations` every store's warehouses, and a role's
 * `users` the operator's accounts.
 */
const SHARED_RECORDS = new Set([
  "line_items",
  "orders",
  "order_group",
  "order_groups",
  "order_items",
  "changes",
  "reviews",
  "locations",
  "users",
])

/**
 * An attribute value's `variant_links` (2.5.0) are every variant that uses it,
 * other stores' drafts included. The catalogue's `translations` (Medusa 2.23)
 * are a feature the vendor panel does not have. No panel reads either.
 */
const NOT_ON_VENDOR_ROUTES = new Set(["variant_links", "translations"])

/**
 * Every link is also walkable through its pivot, `<alias>_link`, past the
 * names refused here: `line_item_link.line_item` is a buyer's cart line,
 * `seller_link.seller_id` every store of a shared buyer or product. The one
 * pivot the panels read, `inventory_item_link` (an offer's required quantity),
 * stays open under any parent: only an offer and a store carry it, each to its
 * own stock rows.
 */
const isPivot = (segment: string) =>
  segment.endsWith("_link") && segment !== "inventory_item_link"

/**
 * Below the root these are any store's: a store is another store, a shared
 * product's reviews name every store's orders and buyers (upstream #1828), and
 * the `fulfillments` of a shipping option or the `order_line_items` of an offer
 * reached that way are another store's deliveries and sales.
 */
const NESTED_PIVOTS = new Set([
  "seller",
  "order",
  "customer",
  "customers",
  "fulfillments",
  "order_line_items",
])

/**
 * A shipping option type, a sales channel, a refund reason, a payment provider
 * and a product's shipping profile are every store's, and so are the shipping
 * options, warehouses, refunds and payment collections they list. A store
 * reaches its own through its service zones, the root of its own reads and its
 * payments.
 */
const SERVICE_ZONE = new Set(["service_zone", "service_zones"])
const PAYMENT = new Set(["payment", "payments"])
const PAYMENT_ROOTED = /^\/vendor\/payments(\/[^/]+)?$/
const SALES_CHANNEL_ROOTED = /^\/vendor\/sales-channels(\/|$)/
const PAYMENT_PROVIDER_ROOTED = /^\/vendor\/payments\/payment-providers$/

/**
 * A category's, a collection's, a tag's or a type's products are every
 * store's, other stores' drafts included. The GET
 * reads of a category (keepAccessibleProducts) and of a collection
 * (wrapCollectionsWithProducts) keep the ones its product list shows; a tag, a type, a
 * shipping profile and the refetch after a category or collection POST do not.
 * A store's own seller record lists the products assigned to it, including an
 * unpublished one another store made, which its product routes hide.
 */
const PRODUCTS_UNTRIMMED =
  /^\/vendor\/(product-tags|product-types|shipping-profiles)(\/|$)|^\/vendor\/(collections|product-categories)\/[^/]+\/products$/

/**
 * An operator's variant axis attribute is one product option every product on
 * the axis shares (create-product-attributes, sharedOptions), so an option
 * value's `variants` and `product_options` are every store's on the axis,
 * drafts included. An option value is an option's `values`, a variant's
 * `options` and an attribute value's `product_option_value`.
 */
const OPTION_VALUE = new Set(["values", "options", "product_option_value"])
const ON_AN_OPTION_VALUE = new Set(["variants", "product_options"])

/**
 * Medusa 2.18 builds a query from a path's segments with `acc[segment] ??= {}`,
 * so `__proto__.x` or `constructor.prototype.x` writes onto Object.prototype
 * until the server restarts: every later query fails, and a written
 * `allowUnauthenticated` switches authenticate() off (medusajs/medusa#17712).
 */
const PROTOTYPE = new Set(["__proto__", "constructor", "prototype"])

/**
 * What a handler trims from its answer (keepOwnCustomerGroups,
 * keepAccessibleProducts, the collection reads, keepOwnOfferPrices,
 * hideSellerPaymentDetails, dropPaymentProviderData) or a route's `disallowed`
 * drops from its fields. The SQL `ORDER BY` still reads them, so a sort key
 * through them would order the store's rows by the records hidden from it. No
 * panel sorts by any of them, on any route.
 */
const UNSORTABLE = new Set([
  "groups",
  "products",
  "prices",
  "payment_details",
  "members",
  "data",
  "context",
])

/** A cart id unlocks the cart on the store API: `cart`, `cart_id`, `order_cart`... */
const CART = /(^|_)carts?(_|$)/

/** A variant's price set holds every store's offer and price-list prices for it. */
const VARIANT = new Set(["variant", "variants", "product_variant", "product_variants"])
const PRICE_SET = new Set(["price_set", "price_sets"])

/**
 * A product's `offers` are not the store's to walk: the product reads fill
 * `variants.offers` with the store's own, and nothing fills a product's.
 */
const PRODUCT = new Set(["product", "products"])
const PRODUCT_ROOTED = /^\/vendor\/products(\/[^/]+)?$/

const SELLER_ROOTED =
  /^\/vendor\/sellers\/[^/]+(\/(address|payment-details|professional-details))?$/
const MEMBER_ROOTED = /^\/vendor\/members\/me$/
// A buyer's customer groups are every store's that serves it; these handlers
// keep the store's own (keepOwnCustomerGroups), whose members are its customers.
const CUSTOMER_ROOTED = /^\/vendor\/customers(\/[^/]+(\/customer-groups)?)?$/
const VARIANT_ROOTED = /^\/vendor\/(product-variants|products\/[^/]+\/variants)(\/|$)/
// The order page asks for `items.variant.prices`; these handlers keep only the
// line's own offer prices (keepOwnOfferPrices).
const ORDER_READS = /^\/vendor\/orders(\/[^/]+)?$/

const segmentsOf = (path: string): string[] =>
  path
    .trim()
    .replace(/^[\s+\-*]+/, "")
    .replace(/(\.\*)+$/, "")
    .split(".")
    .map((segment) => segment.trim().replace(/^\*+/, "").toLowerCase())
    .filter((segment) => segment && segment !== "*")

const isRefused = (
  segments: string[],
  route: string,
  method: string,
  sort: boolean
): boolean =>
  segments.some((segment, i) => {
    const parent = segments[i - 1]

    if (sort && UNSORTABLE.has(segment)) {
      return true
    }
    // That route's static `disallowed` drops these itself and still answers 200.
    if (route === "/vendor/stores" && vendorStoreDisallowedFields.includes(segment)) {
      return false
    }
    if (
      PROTOTYPE.has(segment) ||
      CART.test(segment) ||
      OTHER_STORES.has(segment) ||
      SHARED_RECORDS.has(segment) ||
      NOT_ON_VENDOR_ROUTES.has(segment) ||
      isPivot(segment)
    ) {
      return true
    }
    if (ON_AN_OPTION_VALUE.has(segment) && OPTION_VALUE.has(parent)) {
      return true
    }
    if (segment === "offers") {
      return parent === undefined ? PRODUCT_ROOTED.test(route) : PRODUCT.has(parent)
    }
    if (segment === "groups") {
      return !(i === 0 && CUSTOMER_ROOTED.test(route))
    }
    if (segment === "products") {
      return i > 0 || PRODUCTS_UNTRIMMED.test(route) || SELLER_ROOTED.test(route)
    }
    if (segment === "shipping_options") {
      return !SERVICE_ZONE.has(parent)
    }
    if (segment === "stock_locations") {
      return i > 0 || SALES_CHANNEL_ROOTED.test(route)
    }
    if (segment === "payment_collections") {
      return i > 0 || PAYMENT_PROVIDER_ROOTED.test(route)
    }
    if (segment === "refunds") {
      return i > 0 ? !PAYMENT.has(parent) : !PAYMENT_ROOTED.test(route)
    }
    if (NESTED_PIVOTS.has(segment) && i > 0) {
      return !(
        segment === "customers" &&
        i === 1 &&
        parent === "groups" &&
        CUSTOMER_ROOTED.test(route)
      )
    }
    if (STORE_PRIVATE.has(segment)) {
      const own =
        OWN_STORE_READABLE.has(segment) &&
        ((i === 0 && SELLER_ROOTED.test(route)) ||
          (i === 1 && parent === "seller" && MEMBER_ROOTED.test(route)))
      return !own
    }
    if (segment === "prices" || PRICE_SET.has(segment)) {
      if (parent === undefined ? VARIANT_ROOTED.test(route) : VARIANT.has(parent)) {
        return !(
          segment === "prices" &&
          i === 2 &&
          segments[0] === "items" &&
          parent === "variant" &&
          method === "GET" &&
          ORDER_READS.test(route)
        )
      }
      return segment === "prices" && parent !== undefined && PRICE_SET.has(parent)
    }
    return false
  })

/**
 * The first of `paths` that `route` may not return, or, as `sort` keys, may
 * not order by. Express matches a route case-insensitively and with or without
 * a trailing slash, so `route` is compared the same way.
 */
export const vendorFieldRefusal = (
  route: string,
  method: string,
  paths: string[],
  sort = false
): string | undefined => {
  const at = route.toLowerCase().replace(/\/+$/, "")
  return paths.find((path) =>
    isRefused(segmentsOf(path), at, method.toUpperCase(), sort)
  )
}

/**
 * The query key, at any depth, with a `__proto__`, `constructor` or
 * `prototype` segment. Medusa 2.18's normalizeQuery assigns
 * `?__proto__.fields=` to `acc["__proto__"]`, and the route's validator then
 * reads `fields` and `order` through that prototype, past every check of
 * `req.query.fields` (medusajs/medusa#17712).
 */
const unsafeQueryKey = (query: unknown): string | undefined =>
  query && typeof query === "object"
    ? Object.entries(query).find(
        ([key, value]) =>
          key.split(/[.[\]]/).some((segment) => PROTOTYPE.has(segment)) ||
          unsafeQueryKey(value) !== undefined
      )?.[0]
    : undefined

const unsafeQueryKeyError = (key: string) =>
  new MedusaError(
    MedusaError.Types.INVALID_DATA,
    `Invalid query parameter key: ${key}`
  )

const requestedPaths = (value: unknown): string[] | undefined => {
  if (value === undefined) {
    return []
  }
  if (typeof value === "string") {
    return value.split(",")
  }
  if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
    return (value as string[]).flatMap((item) => item.split(","))
  }
  return undefined
}

const guardPaths =
  (names: Set<string>) =>
  (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
    const key = unsafeQueryKey(req.query)
    if (key !== undefined) {
      return next(unsafeQueryKeyError(key))
    }

    const refused = [
      ...(requestedPaths(req.query.fields) ?? []),
      ...(requestedPaths(req.query.order) ?? []),
    ].find((path) => segmentsOf(path).some((segment) => names.has(segment)))

    if (refused !== undefined) {
      return next(
        new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Field ${refused.trim()} is not available on this route`
        )
      )
    }
    return next()
  }

/** The admin routes get only the Object.prototype check. */
export const guardPrototypePaths = guardPaths(PROTOTYPE)

/**
 * The store routes also refuse a store's bank details, which a product's or
 * an offer's sellers reached with only a publishable key. The host's /store
 * allowlist (public-fields.ts, PUBLIC_SELLER) drops them as well.
 */
export const guardStorePaths = guardPaths(new Set([...PROTOTYPE, "payment_details"]))

const PAYMENT_RECORDS = new Set([
  "payment",
  "payments",
  "payment_session",
  "payment_sessions",
  "account_holder",
  "account_holders",
])

/**
 * Provider data and session context are the buyer's payment page: the cart id,
 * the redirect URL, the gateway's raw answers and the customer record. They
 * leave no vendor response, whichever field list or server default (the order
 * routes load the cart's sessions for the payment status) selected them.
 */
export const dropPaymentProviderData = (
  node: unknown,
  key?: string,
  seen = new WeakSet<object>()
): void => {
  if (Array.isArray(node)) {
    node.forEach((item) => dropPaymentProviderData(item, key, seen))
    return
  }
  if (!node || typeof node !== "object") {
    return
  }
  const record = node as Record<string, unknown>
  if (key && PAYMENT_RECORDS.has(key)) {
    delete record.data
    delete record.context
  }
  if (seen.has(record)) {
    return
  }
  seen.add(record)
  for (const [childKey, child] of Object.entries(record)) {
    dropPaymentProviderData(child, childKey, seen)
  }
}

export const guardVendorFields = (
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const key = unsafeQueryKey(req.query)
  if (key !== undefined) {
    return next(unsafeQueryKeyError(key))
  }

  const fields = requestedPaths(req.query.fields)
  const order = requestedPaths(req.query.order)

  if (!fields || !order) {
    return next(
      new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "fields and order must be comma-separated strings"
      )
    )
  }

  // A methodless middleware runs before the route is matched, so `req.route`
  // is unset; `baseUrl` is the path the `/vendor/*` matcher consumed.
  const refused =
    vendorFieldRefusal(req.baseUrl, req.method, fields) ??
    vendorFieldRefusal(req.baseUrl, req.method, order, true)
  if (refused !== undefined) {
    return next(
      new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Field ${refused.trim()} is not available on this route`
      )
    )
  }

  const json = res.json.bind(res)
  res.json = ((body: unknown) => {
    dropPaymentProviderData(body)
    return json(body)
  }) as typeof res.json

  return next()
}
