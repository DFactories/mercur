import type {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { describe, expect, it, vi } from "vitest"

import { CAMPAIGN_DETAIL_FIELDS } from "../../../../vendor/src/pages/campaigns/[id]/constants"
import { CUSTOMER_GROUP_DETAIL_FIELDS } from "../../../../vendor/src/pages/customer-groups/customer-group-detail/constants"
import { INVENTORY_DETAIL_FIELDS } from "../../../../vendor/src/pages/inventory/[id]/constants"
import {
  OFFER_DETAIL_FIELDS,
  OFFER_LIST_FIELDS,
  OFFER_PRODUCT_DETAIL_FIELDS,
  OFFER_PRODUCT_LIST_FIELDS,
  OFFER_VARIANT_DETAIL_FIELDS,
} from "../../../../vendor/src/pages/offers/common/constants"
import { DEFAULT_FIELDS as ORDER_DETAIL_FIELDS } from "../../../../vendor/src/pages/orders/[id]/constants"
import { PRODUCT_DETAIL_FIELDS } from "../../../../vendor/src/pages/products/common/constants"
import { LOC_CREATE_SHIPPING_OPTION_FIELDS } from "../../../../vendor/src/pages/settings/locations/[location_id]/fulfillment-set/[fset_id]/service-zone/[zone_id]/shipping-option/create/constants"
import { LOCATION_LIST_FIELDS } from "../../../../vendor/src/pages/settings/locations/constants"
import { REGION_DETAIL_FIELDS } from "../../../../vendor/src/pages/settings/regions/[id]/constants"
import {
  dropPaymentProviderData,
  guardPrototypePaths,
  guardStorePaths,
  guardVendorFields,
  vendorFieldRefusal,
} from "./guard-vendor-fields"
import { vendorMiddlewares } from "../vendor/middlewares"

/**
 * Every `fields` and `order` value the vendor panels send must pass the guard:
 * it answers a refused path with a 400, so a panel string it refuses is a page
 * that stops loading.
 *
 * Rows are `[route the request goes to, the value, where the panel sends it]`.
 * The import-free constant modules of `packages/vendor` are imported, so a
 * change there is checked here; the rest are copied from the source path in
 * the third column (`packages/vendor/src/...` unless it says otherwise), found
 * by walking every `fields` / `order` property and `useLinkQuery` base in
 * `packages/vendor/src` and `packages/dashboard-shared/src`.
 */
const PANEL_REQUESTS: [route: string, fields: string, source: string][] = [
  ["/vendor/orders/order_1", ORDER_DETAIL_FIELDS, "pages/orders/[id]/constants.ts"],
  ["/vendor/offers/offer_1", OFFER_DETAIL_FIELDS, "pages/offers/common/constants.ts"],
  ["/vendor/offers/offer_1", OFFER_VARIANT_DETAIL_FIELDS, "pages/offers/common/constants.ts"],
  ["/vendor/offers", OFFER_LIST_FIELDS, "pages/offers/common/constants.ts"],
  ["/vendor/products", OFFER_PRODUCT_LIST_FIELDS, "pages/offers/_components/use-offer-table-query.tsx"],
  ["/vendor/products/prod_1", OFFER_PRODUCT_DETAIL_FIELDS, "pages/offers/[id]/loader.ts"],
  ["/vendor/products/prod_1", PRODUCT_DETAIL_FIELDS, "pages/products/common/constants.ts"],
  ["/vendor/regions/reg_1", REGION_DETAIL_FIELDS, "pages/settings/regions/[id]/constants.ts"],
  ["/vendor/stock-locations", LOCATION_LIST_FIELDS, "pages/settings/locations/constants.ts"],
  ["/vendor/stock-locations/sloc_1", LOC_CREATE_SHIPPING_OPTION_FIELDS, "pages/settings/locations/.../shipping-option/create/constants.ts"],
  ["/vendor/customer-groups/cusgroup_1", CUSTOMER_GROUP_DETAIL_FIELDS, "pages/customer-groups/customer-group-detail/constants.ts"],
  ["/vendor/inventory-items/iitem_1", INVENTORY_DETAIL_FIELDS, "pages/inventory/[id]/constants.ts"],
  ["/vendor/campaigns/camp_1", CAMPAIGN_DETAIL_FIELDS, "pages/campaigns/[id]/constants.ts"],
  // inline field lists
  ["/vendor/notifications", "created_at", "components/layout/notifications/notifications.tsx:222"],
  ["/vendor/orders", "id,display_id,email", "components/search/use-search-results.tsx:99"],
  ["/vendor/products", "id,title,thumbnail,-type,-collection,-options,-tags,-images,-variants,-sales_channels", "components/search/use-search-results.tsx:112"],
  ["/vendor/product-categories", "id,name", "components/search/use-search-results.tsx:126"],
  ["/vendor/collections", "id,title", "components/search/use-search-results.tsx:138"],
  ["/vendor/customers", "id,email,first_name,last_name", "components/search/use-search-results.tsx:150"],
  ["/vendor/inventory-items", "id,title,sku", "components/search/use-search-results.tsx:162"],
  // read by no page of this repository; the route answered it before 2.5.0 and a host panel may still ask
  ["/vendor/inventory-items", "id,offers.inventory_item_link.required_quantity", "an offer's required quantity, as on /vendor/offers"],
  ["/vendor/inventory-items/iitem_1", "id,offers.inventory_item_link.required_quantity", "an offer's required quantity, as on /vendor/offers"],
  ["/vendor/promotions", "id,code,status", "components/search/use-search-results.tsx:174"],
  ["/vendor/campaigns", "id,name", "components/search/use-search-results.tsx:186"],
  ["/vendor/price-lists", "id,title", "components/search/use-search-results.tsx:198"],
  ["/vendor/product-types", "id,value", "components/search/use-search-results.tsx:210"],
  ["/vendor/product-tags", "id,value", "components/search/use-search-results.tsx:222"],
  ["/vendor/stock-locations", "id,name", "components/search/use-search-results.tsx:234"],
  ["/vendor/inventory-items/iitem_1/location-levels", "*stock_locations", "hooks/api/inventory.tsx:318"],
  ["/vendor/product-variants", "*options,*inventory_items,*inventory_items.inventory,*inventory_items.inventory.location_levels", "hooks/table/query/use-product-variants-table-query.tsx:60"],
  ["/vendor/promotions", "+status", "pages/campaigns/[id]/add-promotions/add-campaign-promotions-form.tsx:66"],
  ["/vendor/product-categories/pcat_1", "id,name,*parent_category", "pages/categories/[id]/_components/category-organize-section/category-organize-section.tsx:57"],
  ["/vendor/product-categories/pcat_1", "id,name,category_children", "pages/categories/[id]/_components/category-organize-section/category-organize-section.tsx:158"],
  ["/vendor/products", "*categories.id", "pages/categories/[id]/_components/category-product-section/category-product-section.tsx:35"],
  ["/vendor/product-categories/pcat_1", "name", "pages/categories/[id]/breadcrumb.tsx:14"],
  ["/vendor/product-categories", "id,name,parent_category_id,rank,*category_children", "pages/categories/[id]/organize/organize-category-form/organize-category-form.tsx:20"],
  ["/vendor/product-categories/pcat_1", "*products", "pages/categories/[id]/products/index.tsx:11"],
  ["/vendor/customers", "id,email,first_name,last_name,has_account,*groups", "pages/customer-groups/customer-group-add-customers/components/add-customers-form/add-customers-form.tsx:64"],
  ["/vendor/customer-groups", "id,name,created_at,updated_at,customers.id", "pages/customers/[id]/_components/customer-group-section/customer-group-section.tsx:74"],
  ["/vendor/orders", "id,status,display_id,created_at,updated_at,email,fulfillment_status,payment_status,total,currency_code,*customer,*items,*sales_channel", "pages/customers/[id]/_components/customer-order-section/customer-order-section.tsx:35"],
  ["/vendor/customer-groups", "id,name,customers.id", "pages/customers/[id]/add-customer-groups/add-customers-form/add-customer-groups-form.tsx:83"],
  ["/vendor/reservations", "+line_item.order_id", "pages/inventory/[id]/_components/reservations-table/reservation-list-table.tsx:29"],
  ["/vendor/inventory-items", "id,sku,title,*stock_locations,*location_levels,offers.product_variant.product.title", "pages/inventory/[id]/stock/index.tsx:17"],
  ["/vendor/offers", "id,sku,variant_id,created_at,updated_at", "pages/offers/[id]/offer-detail-page.tsx:31"],
  ["/vendor/products", "id,title,handle,status,thumbnail,*collection,categories.id,categories.name,variants.id", "pages/offers/create/create-offer-form/create-offer-catalogue.tsx:87"],
  ["/vendor/products", "id,title,thumbnail,variants.id,variants.title,variants.sku,variants.offers.id", "pages/offers/create/create-offer-form/create-offer-form.tsx:96"],
  ["/vendor/returns", "+received_at,*items", "pages/orders/[id]/_components/order-activity-section/hooks/use-activity-items.tsx:55"],
  ["/vendor/claims", "*additional_items", "pages/orders/[id]/_components/order-activity-section/hooks/use-activity-items.tsx:59"],
  ["/vendor/exchanges", "*additional_items", "pages/orders/[id]/_components/order-activity-section/hooks/use-activity-items.tsx:63"],
  ["/vendor/returns", "+received_at", "pages/orders/[id]/_components/order-summary-section/order-summary-section.tsx:91"],
  ["/vendor/returns", "*items,*items.reason", "pages/orders/[id]/_components/order-summary-section/order-summary-section.tsx:447"],
  ["/vendor/orders/order_1", "currency_code,items.*,items.variant.*,items.variant.product.title,items.offer.*,items.offer.inventory_item_link.*,items.offer.inventory_item_link.required_quantity,items.offer.inventory_item_link.inventory_item.*,items.offer.inventory_item_link.inventory_item.location_levels.*,shipping_address.*", "pages/orders/[id]/allocate-items/index.tsx:15"],
  ["/vendor/offers", "id,sku,variant_id,seller_id,prices.amount,prices.currency_code,product_variant.id,product_variant.title,product_variant.product.id,product_variant.product.title,product_variant.product.thumbnail,product_variant.manage_inventory,product_variant.inventory_quantity,product_variant.inventory_items.required_quantity,product_variant.inventory_items.inventory.location_levels.available_quantity", "pages/orders/[id]/claims/create/_components/add-claim-outbound-items-table/add-claim-outbound-items-table.tsx:120"],
  ["/vendor/shipping-options", "*prices,+service_zone.fulfillment_set.location.id", "pages/orders/[id]/claims/create/_components/claim-create-form/claim-create-form.tsx:214"],
  ["/vendor/return-reasons", "+label", "pages/orders/[id]/claims/create/_components/claim-create-form/claim-inbound-item.tsx:38"],
  ["/vendor/orders/order_1", "currency_code,total,items.*,items.variant.*", "pages/orders/[id]/exchanges/create/_components/exchange-create-form/exchange-create-form.tsx:86"],
  ["/vendor/orders/order_1", "currency_code,items.*,items.variant.*,items.variant.product.shipping_profile.id,items.offer.shipping_profile_id,items.offer.inventory_item_link.*,items.offer.inventory_item_link.inventory_item.location_levels.*,shipping_address.*,shipping_methods.shipping_option_id,no_notification", "pages/orders/[id]/fulfillment/index.tsx:17"],
  ["/vendor/shipping-options", "+service_zone.fulfillment_set.location.id,*rules", "pages/orders/[id]/fulfillment/order-create-fulfillment-form/order-create-fulfillment-form.tsx:108"],
  ["/vendor/orders/order_1", "+currency_code,*items", "pages/orders/[id]/returns/[return_id]/receive/index.tsx:35"],
  ["/vendor/returns/ret_1", "*items.item,*items.item.variant,*items.item.variant.product", "pages/orders/[id]/returns/[return_id]/receive/index.tsx:38"],
  ["/vendor/orders/order_1", "currency_code,total,items.*,items.variant.*,items.offer.*,items.offer.inventory_item_link.*,items.offer.inventory_item_link.required_quantity,items.offer.inventory_item_link.inventory_item.*,items.offer.inventory_item_link.inventory_item.location_levels.*", "pages/orders/[id]/returns/create/index.tsx:49"],
  ["/vendor/orders/order_1", "fulfillments.*,fulfillments.items.*,fulfillments.labels.*", "pages/orders/[id]/shipment/index.tsx:15"],
  ["/vendor/price-lists/plist_1", "id,+prices.price_rules.attribute,+prices.price_rules.value", "pages/price-lists/[id]/_components/price-list-product-section/price-list-product-section.tsx:86"],
  ["/vendor/offers", "id,variant_id,product_id,product.title,product.thumbnail,product.status,product.categories.id,product.categories.name,product.collection.id,product.collection.title", "pages/price-lists/[id]/_components/price-list-product-section/price-list-product-section.tsx:111"],
  ["/vendor/price-lists/plist_1", "id,title,+prices.amount,+prices.currency_code,+prices.price_set.variant.id,+prices.price_rules.attribute,+prices.price_rules.value", "pages/price-lists/[id]/products/[variant_id]/edit/price-list-prices-edit-form/use-price-list-edit-grid.tsx:31"],
  ["/vendor/offers", "id,product_id", "pages/price-lists/[id]/products/[variant_id]/edit/price-list-prices-edit-form/use-price-list-edit-grid.tsx:50"],
  ["/vendor/offers", "id,variant_id,product_id,sku,product.title,product.thumbnail", "pages/price-lists/[id]/products/[variant_id]/edit/price-list-prices-edit-form/use-price-list-edit-grid.tsx:68"],
  ["/vendor/products", "id,*variants", "pages/price-lists/[id]/products/[variant_id]/edit/price-list-prices-edit-form/use-price-list-edit-grid.tsx:97"],
  ["/vendor/regions", "id,name,currency_code", "pages/price-lists/common/hooks/use-price-list-currency-data.tsx:21"],
  ["/vendor/products/prod_1/variants/variant_1", "+options.id,+options.value,+options.option.id,+options.option.title,+thumbnail,+images.id,+images.url,+images.rank,+images.variants.id,+product.images.id,+product.images.url,+product.images.rank,+product.images.variants.id", "pages/product-variants/product-variant-detail/loader.ts:16"],
  ["/vendor/products/prod_1/variants/variant_1", "*options,*options.option", "pages/product-variants/product-variant-edit/loader.ts:13"],
  ["/vendor/products/prod_1/variants/variant_1", "+options.id,+options.value,+options.option.id,+options.option.title", "pages/product-variants/product-variant-edit/product-variant-edit.tsx:25"],
  ["/vendor/products/prod_1", "-variants", "pages/product-variants/product-variant-edit/product-variant-edit.tsx:41"],
  ["/vendor/products/prod_1/variants/variant_1", "id,title,sku,*images", "pages/products/[id]/_components/product-active-edit-section/product-active-edit-section.tsx:72"],
  ["/vendor/products/prod_1/variants", "title,sku,created_at,updated_at,*options,*options.option", "pages/products/[id]/_components/product-variant-section/product-variant-section.tsx:56"],
  ["/vendor/products/prod_1", "*categories", "pages/products/[id]/organization/index.tsx:15"],
  ["/vendor/products/prod_1", "*shipping_profile,-type,-collection,-options,-tags,-images,-variants,-sales_channels", "pages/products/[id]/shipping-profile/index.tsx:15"],
  ["/vendor/products/prod_1/variants", "id,title,*options,*options.option", "pages/products/[id]/variants/create/create-product-variant-form/create-product-variant-form.tsx:67"],
  ["/vendor/inventory-items/iitem_1", "*location_levels", "pages/reservations/[id]/_components/reservation-general-section/reservation-general-section.tsx:24"],
  ["/vendor/inventory-items", "id,sku,title,*location_levels,offers.product.title", "pages/reservations/create/reservation-create-from/reservation-create-from.tsx:85"],
  ["/vendor/sales-channels", "id", "pages/settings/locations/[location_id]/_components/locations-sales-channels-section.tsx:20"],
  ["/vendor/stock-locations/sloc_1", "name,*sales_channels,*address,fulfillment_sets.type,fulfillment_sets.name,*fulfillment_sets.service_zones.geo_zones,*fulfillment_sets.service_zones,*fulfillment_sets.service_zones.shipping_options,*fulfillment_sets.service_zones.shipping_options.rules,*fulfillment_sets.service_zones.shipping_options.shipping_profile,*fulfillment_sets.service_zones.shipping_options.type,*fulfillment_providers", "pages/settings/locations/[location_id]/breadcrumb.tsx:18"],
  ["/vendor/stock-locations/sloc_1", "*address", "pages/settings/locations/[location_id]/edit/index.tsx:15"],
  ["/vendor/stock-locations/sloc_1", "id,*fulfillment_providers", "pages/settings/locations/[location_id]/fulfillment-providers/index.tsx:11"],
  ["/vendor/stock-locations/sloc_1", "*fulfillment_sets.service_zones.geo_zones,fulfillment_sets.service_zones.name", "pages/settings/locations/[location_id]/fulfillment-set/[fset_id]/service-zone/[zone_id]/areas/index.tsx:12"],
  ["/vendor/stock-locations/sloc_1", "*fulfillment_sets.service_zones", "pages/settings/locations/[location_id]/fulfillment-set/[fset_id]/service-zone/[zone_id]/edit/index.tsx:15"],
  ["/vendor/shipping-options/so_1", "+service_zone.fulfillment_set.type", "pages/settings/locations/[location_id]/fulfillment-set/[fset_id]/service-zone/[zone_id]/shipping-option/[so_id]/edit/index.tsx:23"],
  ["/vendor/shipping-options/so_1", "*prices,*prices.price_rules", "pages/settings/locations/[location_id]/fulfillment-set/[fset_id]/service-zone/[zone_id]/shipping-option/[so_id]/pricing/index.tsx:24"],
  ["/vendor/stock-locations/sloc_1", "*fulfillment_sets", "pages/settings/locations/[location_id]/fulfillment-set/[fset_id]/service-zones/create/index.tsx:13"],
  ["/vendor/stock-locations/sloc_1", "id,*sales_channels", "pages/settings/locations/[location_id]/sales-channels/index.tsx:12"],
  ["/vendor/products", "*tags", "pages/settings/product-tags/[id]/_components/product-tag-product-section.tsx:31"],
  ["/vendor/products", "+type_id", "pages/settings/product-types/[id]/_components/product-type-product-section.tsx:28"],
  ["/vendor/regions/reg_1", "*payment_providers", "pages/settings/regions/[id]/countries/add/index.tsx:15"],
  ["/vendor/regions", "*payment_providers", "pages/settings/regions/_components/region-list-table.tsx:40"],
  ["/vendor/members/me", "+seller.*,+seller.address.*,+seller.payment_details.*,+seller.professional_details.*", "pages/settings/store/store-detail-page.tsx:32"],
  // `useLinkQuery` / `getLinkQuery` bases
  ["/vendor/products", "id,title,handle,status,*collection,categories.id,categories.name,variants.id,thumbnail,-type,-tags,-images,-variants", "hooks/table/query/use-product-table-query.tsx"],
  ["/vendor/orders", "id,status,created_at,email,display_id,custom_display_id,payment_status,fulfillment_status,total,currency_code,*customer,*payment_collections", "pages/orders/_components/order-list-table/order-list-data-table.tsx"],
  ["/vendor/customers/cus_1", "*groups, *groups.customers", "pages/customers/[id]/customer-detail-page.tsx"],
  ["/vendor/collections", "*products", "pages/collections/_components/collection-list-table/collection-list-data-table.tsx"],
  ["/vendor/product-categories/pcat_1", "+is_active,+is_internal", "pages/categories/[id]/category-detail-page.tsx"],
  ["/vendor/product-categories", "id,name,handle,is_active,is_internal,parent_category", "pages/categories/_components/category-list-table/category-list-data-table.tsx"],
  ["/vendor/product-categories", "id,name,category_children,handle,is_internal,is_active", "pages/categories/_components/category-list-table/category-list-data-table.tsx"],
  ["/vendor/inventory-items", "+offers.sku,+offers.product_variant.product.title", "pages/inventory/_components/inventory-list-data-table.tsx"],
  ["/vendor/price-lists/plist_1", "+prices.id", "pages/price-lists/[id]/price-list-detail-page.tsx"],
  ["/vendor/promotions/promo_1", "+status", "pages/promotions/[id]/promotion-detail-page.tsx"],
  ["/vendor/sellers/sel_1", "+address.*,+payment_details.*,+professional_details.*", "pages/settings/store/store-detail-page.tsx (SELLER_DETAIL_FIELDS)"],
  // @mercurjs/vendor 2.3.1-dfactories.31, the version the host pins: its order
  // page's refund drawer, removed in .32
  ["/vendor/orders/order_1", "+currency_code,*payment_collections.payments.refunds", "@mercurjs/vendor .31 dist (refund drawer)"],
  // The host's own vendor panel: dfactories-mp-rc apps/vendor/src
  ["/vendor/offers", "id,sku,product_id,variant_id,metadata,product.id,product.title,product.thumbnail,product_variant.id,product_variant.title,prices.id,prices.amount,prices.currency_code,prices.min_quantity,prices.max_quantity,prices.price_rules.attribute,prices.price_rules.value", "host apps/vendor/src/hooks/api/offer-pricing.tsx (OFFER_FIELDS)"],
  ["/vendor/stores", "id,supported_currencies.currency_code", "host apps/vendor/src/hooks/api/offer-pricing.tsx"],
  ["/vendor/price-lists", "id,title", "host apps/vendor/src/hooks/api/agent-commission.tsx"],
  ["/vendor/price-lists/plist_1/products", "id", "host apps/vendor/src/hooks/api/agent-commission.tsx"],
]

/** Default sort keys the panels send, and the relation sort keys their tables offer. */
const PANEL_ORDERS: [route: string, order: string, source: string][] = [
  ["/vendor/orders", "-display_id", "hooks/table/query/use-order-table-query.tsx"],
  ["/vendor/customers", "-created_at", "hooks/table/query/use-customer-table-query.tsx"],
  ["/vendor/products", "-created_at", "hooks/table/query/use-product-table-query.tsx"],
  ["/vendor/products", "title", "pages/offers/_components/use-offer-table-query.tsx"],
  ["/vendor/products/prod_1/variants", "variant_rank", "pages/products/[id]/_components/product-variant-section/product-variant-section.tsx"],
  ["/vendor/inventory-items", "title", "pages/inventory/_components/use-inventory-table-query.tsx"],
  ["/vendor/reservations", "inventory_item.title", "pages/reservations/_components/reservation-list-table/use-reservation-table-query.tsx"],
  ["/vendor/reservations", "-inventory_item.sku", "reservation table column sort"],
  ["/vendor/customers", "email", "pages/customer-groups/customer-group-detail/.../customer-group-customer-section.tsx"],
  ["/vendor/customer-groups", "name", "pages/customer-groups/customer-group-list/.../customer-group-list-table.tsx"],
  ["/vendor/campaigns", "-created_at", "hooks/table/query/use-campaign-table-query.tsx"],
  ["/vendor/tax-regions", "country_code", "pages/settings/tax-regions/_components/tax-region-list-view.tsx"],
  ["/vendor/offers", "id", "host apps/vendor/src/hooks/api/offer-pricing.tsx"],
  ["/vendor/requests/product-categories", "-created_at", "host apps/vendor/src/hooks/table/query/use-request-table-query.tsx"],
  ["/vendor/requests/product-collections", "-created_at", "host apps/vendor/src/hooks/table/query/use-request-table-query.tsx"],
  ["/vendor/requests/product-tags", "-created_at", "host apps/vendor/src/hooks/table/query/use-request-table-query.tsx"],
  ["/vendor/requests/product-types", "-created_at", "host apps/vendor/src/hooks/table/query/use-request-table-query.tsx"],
  ["/vendor/requests/product-types", "updated_at", "host apps/vendor/src/routes/requests/types/page.tsx (sort menu)"],
  ["/vendor/messages", "-last_message_at", "host apps/vendor/src/hooks/table/query/use-conversation-table-query.tsx"],
]

describe("the vendor panels' requests pass the field guard", () => {
  it("has the panels' requests to check", () => {
    expect(PANEL_REQUESTS.length).toBeGreaterThan(100)
    expect(PANEL_ORDERS.length).toBeGreaterThan(10)
  })

  it.each(PANEL_REQUESTS)("GET %s (row %#)", (route, fields, source) => {
    expect(vendorFieldRefusal(route, "GET", fields.split(",")), source).toBeUndefined()
  })

  it.each(PANEL_ORDERS)("GET %s order=%s", (route, order, source) => {
    expect(vendorFieldRefusal(route, "GET", [order], true), source).toBeUndefined()
  })
})

/**
 * Mercur 2.5.0 drops, silently, every relation a vendor route's query config
 * does not list (validateAndTransformVendorQuery). A panel field it drops is
 * a column or a form that stays empty.
 */
describe("the vendor panels' requests keep their fields through the route's allowlist", () => {
  const matches = (matcher: string, route: string) =>
    new RegExp(`^${matcher.replace(/:[^/]+/g, "[^/]+").replace(/\*/g, ".*")}$`).test(route)

  const validatorOf = (route: string) =>
    vendorMiddlewares
      .filter(
        (entry) =>
          typeof entry.matcher === "string" &&
          matches(entry.matcher, route) &&
          (!entry.method || [entry.method].flat().includes("GET"))
      )
      .flatMap((entry) => entry.middlewares ?? [])
      .find((middleware) => middleware.name === "validateVendorQuery")

  const relationOf = (field: string) => {
    const path = field.replace(/^[+\s]+/, "")
    if (path.startsWith("*")) {
      return path.slice(1)
    }
    if (path.endsWith(".*")) {
      return path.slice(0, -2)
    }
    return path
  }

  // The store route's own `allowed` list drops it on Medusa 2.20+, before the
  // allowlist; the host app reads it from elsewhere.
  const KNOWN = new Set(["/vendor/stores supported_currencies.currency_code"])

  it.each(PANEL_REQUESTS.filter(([route]) => validatorOf(route)))(
    "GET %s (row %#)",
    async (route, fields, source) => {
      const req = { query: { fields }, method: "GET", params: {}, allowed: [] } as unknown as MedusaRequest & {
        queryConfig: { fields: string[] }
      }
      const error = await new Promise((resolve) =>
        validatorOf(route)!(req, {} as MedusaResponse, resolve as MedusaNextFunction)
      )
      expect(error, source).toBeUndefined()

      const kept = new Set(req.queryConfig.fields.map(relationOf))
      const dropped = fields
        .split(",")
        .map((field) => field.trim())
        .filter((field) => field && !field.startsWith("-"))
        .filter((field) => !kept.has(relationOf(field)) && !KNOWN.has(`${route} ${field}`))
      expect(dropped, source).toEqual([])
    }
  )
})

describe("vendorFieldRefusal", () => {
  it.each([
    // R2-31 / R2-02: another store's bank and tax details, team and invites
    ["/vendor/products/prod_1", "sellers.payment_details.*"],
    ["/vendor/products/prod_1", "*sellers.members"],
    ["/vendor/products", "sellers.member_invites.token"],
    ["/vendor/customers/cus_1", "*sellers"],
    ["/vendor/product-categories", "products.sellers.professional_details.tax_id"],
    ["/vendor/sellers/me", "products.sellers.payment_details.*"],
    ["/vendor/sellers/me", "*members"],
    ["/vendor/sellers/me", "member_invites.token"],
    ["/vendor/sellers/me", "products.reviews.seller.payment_details.*"],
    // the products assigned to a store, another store's drafts included
    ["/vendor/sellers/me", "products.title"],
    ["/vendor/sellers/sel_1", "*products"],
    ["/vendor/sellers", "seller.payment_details.*"],
    ["/vendor/members/me", "member.seller_members.seller.*"],
    ["/vendor/members/me", "payment_details.*"],
    ["/vendor/orders/order_1", "items.offer.seller.email"],
    ["/vendor/orders/order_1", "payment_details.*"],
    // another store's orders and buyers, through what stores share
    ["/vendor/products/prod_1", "reviews.order.email"],
    ["/vendor/product-categories", "products.reviews.customer.phone"],
    ["/vendor/returns", "order.customer.email"],
    ["/vendor/orders/order_1", "customer.groups.name"],
    ["/vendor/customer-groups/cusgroup_1", "customers.groups.customers.email"],
    ["/vendor/products", "*groups"],
    // R2-02: the host links a store's province and city to every buyer and store there
    ["/vendor/sellers/me", "province.customers.phone"],
    ["/vendor/sellers/me", "city.sellers.email"],
    // the 2.18 parser turns `-x` into a selection of `x` once any field is unprefixed
    ["/vendor/products", "-sellers"],
    // `+` arrives as a space after URL decoding
    ["/vendor/products", " sellers.id"],
    ["/vendor/products", "SELLERS.id"],
    ["/vendor/products", "sellers.*"],
    // MHCH-1C: the shared price set of a variant
    ["/vendor/products/prod_1", "+variants.prices.*"],
    ["/vendor/products/prod_1", "*variants.price_set"],
    ["/vendor/products/prod_1/variants", "prices.*"],
    ["/vendor/product-variants", "*prices"],
    ["/vendor/product-variants/variant_1", "price_set.prices.*"],
    ["/vendor/product-categories", "products.variants.prices.*"],
    ["/vendor/offers/offer_1", "product_variant.prices.*"],
    ["/vendor/price-lists/plist_1", "prices.price_set.prices.*"],
    ["/vendor/inventory-items", "variants.prices.amount"],
    ["/vendor/returns", "order.items.variant.prices"],
    // the order reads trim only `items.variant.prices`
    ["/vendor/orders/order_1", "items.offer.product_variant.prices.amount"],
    ["/vendor/orders", "items.variant.product.variants.prices"],
    // Express matches routes case-insensitively and with a trailing slash
    ["/vendor/Products/prod_1/", "variants.prices"],
    ["/VENDOR/PRODUCT-VARIANTS/", "prices"],
    // R2-05: buyers' carts and every store's orders
    ["/vendor/offers/offer_1", "line_items.cart_id"],
    ["/vendor/offers", "+line_items.*"],
    ["/vendor/offers/offer_1", "line_item_link.line_item.*"],
    ["/vendor/inventory-items", "offers.line_item_link.line_item.quantity"],
    ["/vendor/orders/order_1", "+cart.id"],
    ["/vendor/orders/order_1", "order_group.*"],
    ["/vendor/orders", "order_group.orders.id"],
    ["/vendor/payments/pay_1", "payment_collection.cart.*"],
    ["/vendor/payments/pay_1", "payment_collection.cart_payment_collection.*"],
    ["/vendor/customers/cus_1", "orders.id"],
    ["/vendor/customers/cus_1", "*carts"],
    // the same records through a link's pivot, `<alias>_link`
    ["/vendor/customers/cus_1", "seller_link.seller_id"],
    ["/vendor/products/prod_1", "seller_link.seller_id"],
    ["/vendor/products/prod_1", "reviews.customer_link.customer_id"],
    ["/vendor/products/prod_1", "reviews.order_link.order_id"],
    ["/vendor/products/prod_1", "variants.price_set_link.price_set_id"],
    ["/vendor/orders/order_1", "order_group_link.order_group_id"],
    // MHCH-1C: a variant's order lines are every store's, and their offers name its prices and stock
    ["/vendor/products/prod_1", "variants.order_items.offer.prices.amount"],
    ["/vendor/orders/order_1", "items.variant.order_items.unit_price"],
    ["/vendor/product-variants", "order_items.unit_price"],
    ["/vendor/inventory-items", "offers.order_line_items.order_id"],
    // R2-31: what a shipping option type, a sales channel, a fulfillment provider, a refund
    // reason, a payment provider or a product's shipping profile lists is every store's
    ["/vendor/shipping-option-types", "shipping_options.fulfillments.delivery_address.*"],
    ["/vendor/shipping-option-types/sotype_1", "*shipping_options"],
    ["/vendor/shipping-options/so_1", "type.shipping_options.name"],
    ["/vendor/products/prod_1", "shipping_profile.shipping_options.name"],
    ["/vendor/sales-channels", "stock_locations.fulfillment_sets.service_zones.shipping_options.fulfillments.delivery_address.*"],
    ["/vendor/sales-channels/sc_1", "*stock_locations"],
    ["/vendor/products/prod_1", "sales_channels.stock_locations.name"],
    ["/vendor/orders/order_1", "sales_channel.stock_locations.address.*"],
    ["/vendor/stock-locations", "sales_channels.stock_locations.name"],
    ["/vendor/fulfillment-providers", "locations.address.*"],
    ["/vendor/stock-locations/sloc_1", "fulfillment_providers.locations.name"],
    ["/vendor/stock-locations/sloc_1", "fulfillment_sets.service_zones.shipping_options.fulfillments.delivery_address.*"],
    ["/vendor/refund-reasons", "refunds.payment.payment_collection_id"],
    ["/vendor/refund-reasons/refr_1", "*refunds"],
    ["/vendor/orders/order_1", "payment_collections.payments.refunds.refund_reason.refunds.note"],
    ["/vendor/payments/payment-providers", "payment_collections.amount"],
    ["/vendor/regions", "payment_providers.payment_collections.amount"],
    // every store's edit requests on a shared product, and every store's reviews
    ["/vendor/products/prod_1", "changes.internal_note"],
    ["/vendor/product-categories", "products.changes.actions.*"],
    ["/vendor/products/prod_1", "reviews.customer_note"],
    ["/vendor/customers/cus_1", "reviews.customer_note"],
    // the operator's accounts behind a seat's role
    ["/vendor/members/me", "rbac_role.users.email"],
    // a tag's, a type's or a profile's products, and any record's below the
    // root, are every store's, drafts and products restricted to others included
    ["/vendor/product-tags/ptag_1", "products.title"],
    ["/vendor/product-tags", "*products"],
    ["/vendor/product-types/ptyp_1", "products.status"],
    ["/vendor/shipping-profiles", "products.title"],
    ["/vendor/shipping-profiles/sp_1", "products_link.product.title"],
    ["/vendor/product-categories/pcat_1", "category_children.products.title"],
    ["/vendor/product-categories", "parent_category.products.title"],
    ["/vendor/products/prod_1", "categories.products.title"],
    ["/vendor/products/prod_1", "collection.products.title"],
    ["/vendor/products/prod_1", "tags.products.status"],
    ["/vendor/products/prod_1", "type.products.title"],
    ["/vendor/collections", "products.categories.products.title"],
    // a global shipping profile lists every store's shipping options
    ["/vendor/shipping-profiles", "shipping_options.fulfillments.delivery_address.*"],
    // MHCH-1C through an inventory item and a review; upstream's U-S6 and U-P2
    ["/vendor/inventory-items/iitem_1", "variants.product.variants.order_items.id"],
    ["/vendor/reviews", "order.items.variant.order_items.offer.prices.amount"],
    ["/vendor/sales-channels/sc_1", "stock_locations.fulfillment_sets.service_zones.shipping_options.fulfillments.delivery_address.*"],
    ["/vendor/products/prod_1", "changes.actions.details"],
    // only the two order reads trim a variant's prices
    ["/vendor/orders/order_1/changes", "items.variant.prices.amount"],
    // spellings upstream's advisory tries
    ["/Vendor/Sales-Channels/sc_1/", "Orders.Email"],
    ["/vendor/customers", "orders.total"],
    ["/vendor/customers", "-carts.created_at"],
    // a path through Object.prototype breaks every later query (Medusa 2.18)
    ["/vendor/products", "__proto__.polluted"],
    ["/vendor/products", "constructor.prototype.polluted"],
    ["/vendor/products", "variants.__proto__.polluted"],
    // an operator's variant axis is one option every product on it shares: an
    // option value's variants and products are every store's, drafts included
    ["/vendor/products/prod_1", "options.values.variants.title"],
    ["/vendor/products/prod_1", "options.values.variants.*"],
    ["/vendor/products/prod_1", "*options.values.variants"],
    ["/vendor/products/prod_1", "options.values.variants.inventory_items.inventory.location_levels.*"],
    ["/vendor/products/prod_1", "variants.options.option.values.variants.title"],
    ["/vendor/products/prod_1", "variants.options.variants.product_id"],
    ["/vendor/products/prod_1", "options.values.product_options.product.title"],
    ["/vendor/products/prod_1", "product_options.values.variants.title"],
    ["/vendor/products/prod_1/variants", "options.variants.title"],
    ["/vendor/product-variants", "options.option.values.variants.title"],
    ["/vendor/product-variants", "+options.variants.sku"],
    ["/vendor/offers/offer_1", "variant.options.option.values.variants.title"],
    ["/vendor/offers/offer_1", "product_variant.options.variants.title"],
    ["/vendor/orders/order_1", "items.variant.options.variants.title"],
    ["/vendor/product-attributes/pattr_1", "product_option.values.variants.title"],
    ["/vendor/product-attributes/pattr_1", "values.product_option_value.variants.title"],
    // every variant on an attribute value, and the catalogue's translations
    ["/vendor/product-attributes/pattr_1", "values.variant_links.variant_id"],
    ["/vendor/products/prod_1", "product_attribute_values.variant_links.*"],
    ["/vendor/products/prod_1", "translations.*"],
    ["/vendor/product-categories", "*translations"],
  ])("GET %s refuses %s", (route, path) => {
    expect(vendorFieldRefusal(route, "GET", ["id", path])).toEqual(path)
  })

  it.each([
    // the two refetches after a POST answer with the category's or collection's products
    ["/vendor/collections/pcol_1/products", "products.title"],
    ["/vendor/product-categories/pcat_1/products", "*products"],
    ["/vendor/sales-channels/sc_1/products", "orders.email"],
    ["/vendor/orders/order_1/complete", "items.variant.prices.amount"],
    ["/vendor/orders/order_1/cancel", "items.variant.prices.amount"],
    ["/vendor/orders/order_1/fulfillments/ful_1/shipments", "items.variant.prices.amount"],
    ["/vendor/orders/order_1/fulfillments/ful_1/mark-as-delivered", "items.variant.prices.amount"],
    ["/vendor/orders/order_1/fulfillments/ful_1/cancel", "items.variant.prices.amount"],
  ])("POST %s refuses %s", (route, path) => {
    expect(vendorFieldRefusal(route, "POST", ["id", path])).toEqual(path)
  })

  it.each([
    ["GET", "/vendor/sellers/me", "+payment_details.*"],
    ["GET", "/vendor/sellers/sel_1", "*professional_details"],
    ["POST", "/vendor/sellers/sel_1/payment-details", "payment_details.*"],
    ["GET", "/vendor/members/me", "+seller.payment_details.*"],
    ["GET", "/vendor/orders/order_1", "*items.variant.prices"],
    ["GET", "/vendor/orders", "items.variant.prices.amount"],
    ["GET", "/vendor/offers", "prices.amount"],
    ["GET", "/vendor/shipping-options/so_1", "*prices"],
    ["GET", "/vendor/price-lists/plist_1", "+prices.price_set.variant.id"],
    ["GET", "/vendor/products/prod_1", "variants.offers.prices.amount"],
    ["GET", "/vendor/reservations", "+line_item.order_id"],
    ["GET", "/vendor/offers/offer_1", "inventory_item_link.required_quantity"],
    // the customer routes keep only the store's own groups
    ["GET", "/vendor/customers", "groups.customers.email"],
    ["GET", "/vendor/customers/cus_1", " *groups.customers"],
    ["POST", "/vendor/customers/cus_1/customer-groups", "*groups"],
    ["GET", "/vendor/customer-groups/cusgroup_1", "customers.email"],
    ["GET", "/vendor/reviews", "customer.email"],
    ["GET", "/vendor/returns", "order.display_id"],
    // the store's own deliveries, sales and refunds, read from its own record
    ["GET", "/vendor/orders/order_1", "fulfillments.delivery_address.*"],
    ["GET", "/vendor/shipping-options/so_1", "fulfillments.id"],
    ["GET", "/vendor/offers/offer_1", "order_line_items.order_id"],
    ["GET", "/vendor/payments/pay_1", "refunds.amount"],
    // the category reads keep the products the store may reach
    // (keepAccessibleProducts), the collection reads re-read the store's own
    ["GET", "/vendor/product-categories", "products.title"],
    ["GET", "/vendor/product-categories/pcat_1", "products"],
    ["GET", "/vendor/collections/pcol_1", "*products"],
    // the route's own `disallowed` drops it and answers 200 (stores.spec.ts)
    ["GET", "/vendor/stores", "+members.*"],
  ])("%s %s allows %s", (method, route, path) => {
    expect(vendorFieldRefusal(route, method, [path])).toBeUndefined()
  })

  it("refuses a sort key through an option value's variants, and keeps a variant's own option values readable", () => {
    expect(
      vendorFieldRefusal("/vendor/products", "GET", ["options.values.variants.title"], true)
    ).toEqual("options.values.variants.title")
    expect(
      vendorFieldRefusal("/vendor/products/prod_1/variants/variant_1", "GET", [
        "options.value",
        "options.option.values.value",
        "images.variants.id",
        "product.images.variants.id",
        "product.variants.options.value",
      ])
    ).toBeUndefined()
  })

  it("refuses a variant's prices on an order route that does not filter them", () => {
    expect(
      vendorFieldRefusal("/vendor/orders/order_1/cancel", "POST", ["items.variant.prices"])
    ).toEqual("items.variant.prices")
  })

  // The handler trims these rows from the answer, not from the SQL `ORDER BY`:
  // a sort through them orders the store's rows by the rows it hides.
  it.each([
    ["/vendor/customers", "groups.name"],
    ["/vendor/customers", "groups.customers.email"],
    ["/vendor/customers/cus_1", "-groups.name"],
    ["/vendor/product-categories", "products.title"],
    ["/vendor/product-categories", "-products.title"],
    ["/vendor/collections", "products.title"],
    ["/vendor/orders", "items.variant.prices.amount"],
    ["/vendor/sellers/me", "payment_details.iban"],
    ["/vendor/stores", "members.email"],
    // dropPaymentProviderData trims these from the answer
    ["/vendor/orders", "payment_collections.payments.data"],
    ["/vendor/payments/pay_1", "payment_session.context"],
  ])("GET %s allows the field but refuses the sort key %s", (route, path) => {
    expect(vendorFieldRefusal(route, "GET", [path])).toBeUndefined()
    expect(vendorFieldRefusal(route, "GET", [path], true)).toEqual(path)
  })
})

describe("guardVendorFields", () => {
  const run = (query: Record<string, unknown>, path = "/vendor/products") => {
    const next = vi.fn()
    const json = vi.fn()
    const req = { query, baseUrl: path, method: "GET" } as never
    const res = { json } as { json: (body: unknown) => unknown }
    guardVendorFields(req, res as never, next)
    return { next, res, json }
  }

  it("refuses a field or sort key that walks into another store with a 400", () => {
    const fields = run({ fields: "id,sellers.payment_details.iban" }).next
    expect(fields.mock.calls[0][0]).toMatchObject({
      type: "invalid_data",
      message: "Field sellers.payment_details.iban is not available on this route",
    })

    const order = run({ order: "-sellers.payment_details.iban" }, "/vendor/customers").next
    expect(order.mock.calls[0][0]).toMatchObject({ type: "invalid_data" })
  })

  it("refuses fields that are not strings", () => {
    const { next } = run({ fields: { sellers: "payment_details" } })
    expect(next.mock.calls[0][0]).toMatchObject({ type: "invalid_data" })
  })

  it("checks every repeated fields parameter", () => {
    const { next } = run({ fields: ["id", "sellers.id"] })
    expect(next.mock.calls[0][0]).toMatchObject({ type: "invalid_data" })
  })

  it("lets a panel request through and drops provider data from its answer", () => {
    const { next, res, json } = run({ fields: "id,*items.variant.prices" }, "/vendor/orders/order_1")
    expect(next).toHaveBeenCalledWith()

    res.json({ order: { id: "order_1", payment_status: "authorized" } })
    expect(json).toHaveBeenCalledWith({ order: { id: "order_1", payment_status: "authorized" } })
  })

  // Medusa 2.18's normalizeQuery assigns `?__proto__.fields=` to
  // `acc["__proto__"]`, and the route's validator reads `fields` through it.
  it.each([
    [{ "__proto__.fields": "id,sellers.payment_details.*" }],
    [{ "__proto__.order": "sellers.payment_details.iban" }],
    [{ fields: "id", "__proto__.fields": "id,sellers.id" }],
    [{ "constructor.fields": "id" }],
    [{ "fields.__proto__": "id" }],
    [{ "prototype[fields]": "id" }],
    [{ created_at: { constructor: { prototype: "x" } } }],
  ])("refuses the query key in %o with a 400", (query) => {
    expect(run(query).next.mock.calls[0][0]).toMatchObject({ type: "invalid_data" })
  })

  it("lets ordinary query keys and values through", () => {
    const { next } = run({
      fields: "id,title",
      order: "-created_at",
      q: "constructor prototype",
      created_at: { $gt: "2026-01-01" },
      limit: "20",
    })
    expect(next).toHaveBeenCalledWith()
  })

  it("refuses a sort key through a category's products, which the handler trims", () => {
    const sort = run({ order: "products.title" }, "/vendor/product-categories").next
    expect(sort.mock.calls[0][0]).toMatchObject({
      type: "invalid_data",
      message: "Field products.title is not available on this route",
    })

    expect(run({ fields: "id,*products" }, "/vendor/product-categories").next).toHaveBeenCalledWith()
  })
})

describe("guardPrototypePaths", () => {
  const run = (query: Record<string, unknown>) => {
    const next = vi.fn()
    guardPrototypePaths({ query } as never, {} as never, next)
    return next
  }

  it.each([
    [{ fields: "id,__proto__.polluted" }],
    [{ fields: "+constructor.prototype.polluted" }],
    [{ fields: ["id", "*__proto__"] }],
    [{ order: "-__proto__.polluted" }],
    [{ "__proto__.fields": "id,__proto__.polluted" }],
    [{ "__proto__.fields": "__proto__.allowUnauthenticated.id" }],
    [{ "__proto__.order": "__proto__.polluted" }],
    [{ "constructor.prototype": "x" }],
  ])("refuses %o with a 400", (query) => {
    expect(run(query).mock.calls[0][0]).toMatchObject({ type: "invalid_data" })
  })

  it("lets every other field and sort key through", () => {
    const next = run({ fields: "id,*items.variant.prices,+metadata", order: "-created_at" })
    expect(next).toHaveBeenCalledWith()
  })

  it("lets ordinary query keys and values through", () => {
    const next = run({ q: "prototype", created_at: { $gt: "2026-01-01" }, "sales_channel_id[]": "sc_1" })
    expect(next).toHaveBeenCalledWith()
  })

  // admin/sellers/query-config.ts reads every store's bank details by default
  it("lets the operator read a store's bank details", () => {
    expect(run({ fields: "+payment_details.*,*payment_details", order: "payment_details.iban" })).toHaveBeenCalledWith()
  })
})

describe("guardStorePaths", () => {
  const run = (query: Record<string, unknown>) => {
    const next = vi.fn()
    guardStorePaths({ query } as never, {} as never, next)
    return next
  }

  it.each([
    [{ fields: "id,sellers.payment_details.*" }],
    [{ fields: "id,+sellers.payment_details.iban" }],
    [{ fields: "id, sellers.payment_details.iban" }],
    [{ fields: "*sellers.payment_details" }],
    [{ fields: "Sellers.PAYMENT_DETAILS.iban" }],
    [{ fields: "seller.*payment_details" }],
    [{ fields: ["id", "seller.payment_details.account_number"] }],
    [{ fields: "items.offer.seller.payment_details.iban" }],
    [{ order: "-sellers.payment_details.iban" }],
    [{ fields: "id,__proto__.polluted" }],
    [{ "__proto__.fields": "id,sellers.payment_details.*" }],
  ])("refuses %o with a 400", (query) => {
    expect(run(query).mock.calls[0][0]).toMatchObject({
      type: "invalid_data",
      message: expect.stringMatching(/is not available on this route|Invalid query parameter key/),
    })
  })

  // storefront 15107ae, src/lib/data
  it.each([
    // products.ts, the listing's offers and OFFER_QUERY_FIELDS
    [{ fields: "id,product_id,variant_id,metadata,seller.id,seller.name,seller.handle,seller.is_premium,seller.logo,in_stock,prices.amount,prices.currency_code,prices.min_quantity,prices.updated_at" }],
    [{ fields: "id,product_id,variant_id,seller.id,seller.name,seller.handle,seller.logo,product_variant.price_set.id,calculated_price,inventory_quantity,in_stock,prices.id,prices.amount,prices.currency_code,prices.min_quantity,prices.max_quantity,metadata,inventory_item_link.required_quantity,inventory_item_link.inventory_item.location_levels.location_id,inventory_item_link.inventory_item.location_levels.stocked_quantity" }],
    // categories.ts, collections.ts, landing.ts
    [{ fields: "id,handle,name,rank,metadata,parent_category_id,description,updated_at,*category_children,*media_images" }],
    [{ fields: "*products" }],
    [{ fields: "id,title,handle,thumbnail,created_at,updated_at,images.url", order: "-created_at" }],
    // order-fields.ts ORDER_DETAIL_FIELDS and ORDER_GROUP_PURCHASE_FIELDS
    [{ fields: "*payment_collections.payments,*items,*items.detail,*items.metadata,*items.variant,*items.product,+seller.id,+seller.name,+seller.handle,+seller.logo,+seller.email,+seller.phone,*order_group,*fulfillments,*fulfillments.labels" }],
    [{ fields: "id,orders.id,orders.display_id,orders.currency_code,orders.total,orders.shipping_total,orders.tax_total,orders.items.*,orders.items.tax_lines.*,orders.items.adjustments.*,orders.shipping_methods.*,orders.shipping_methods.tax_lines.*,orders.shipping_methods.adjustments.*,orders.seller.id,orders.seller.name,orders.payment_collections.status" }],
  ])("lets the storefront's %o through", (query) => {
    expect(run(query)).toHaveBeenCalledWith()
  })
})

describe("dropPaymentProviderData", () => {
  it("drops the provider data of every payment, session and account holder, and nothing else", () => {
    const session = { id: "ps_1", status: "authorized", data: { redirect_url: "x" }, context: { customer: {} } }
    const body = {
      order: {
        payment_status: "authorized",
        shipping_methods: [{ id: "sm_1", data: { kept: true } }],
        payment_collections: [
          {
            id: "pc_1",
            status: "authorized",
            amount: 100,
            payment_sessions: [session],
            payments: [
              {
                id: "pay_1",
                amount: 100,
                data: { cart_id: "cart_1" },
                payment_session: session,
                refunds: [{ id: "ref_1", amount: 10 }],
              },
            ],
          },
        ],
        customer: { account_holders: [{ id: "ah_1", data: { gateway: "x" } }] },
      },
    }

    dropPaymentProviderData(body)

    expect(body).toEqual({
      order: {
        payment_status: "authorized",
        shipping_methods: [{ id: "sm_1", data: { kept: true } }],
        payment_collections: [
          {
            id: "pc_1",
            status: "authorized",
            amount: 100,
            payment_sessions: [{ id: "ps_1", status: "authorized" }],
            payments: [
              {
                id: "pay_1",
                amount: 100,
                payment_session: { id: "ps_1", status: "authorized" },
                refunds: [{ id: "ref_1", amount: 10 }],
              },
            ],
          },
        ],
        customer: { account_holders: [{ id: "ah_1" }] },
      },
    })
  })

  it("drops it from the payment at the root of a payment route", () => {
    const body = { payment: { id: "pay_1", data: { cart_id: "cart_1" } } }
    dropPaymentProviderData(body)
    expect(body).toEqual({ payment: { id: "pay_1" } })
  })
})
