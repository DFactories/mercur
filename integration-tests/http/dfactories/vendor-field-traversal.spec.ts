import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaModule } from "@medusajs/framework/modules-sdk"
import {
    IFulfillmentModuleService,
    IPaymentModuleService,
    IProductModuleService,
    IRegionModuleService,
    ISalesChannelModuleService,
    MedusaContainer,
} from "@medusajs/framework/types"
import {
    ContainerRegistrationKeys,
    GraphQLUtils,
    Modules,
} from "@medusajs/framework/utils"
import { vendorFieldRefusal } from "@mercurjs/core/api/utils/guard-vendor-fields"
import { MercurModules, SellerRole } from "@mercurjs/types"

import { OFFER_PRODUCT_DETAIL_FIELDS } from "../../../packages/vendor/src/pages/offers/common/constants"
import { DEFAULT_FIELDS as PANEL_ORDER_FIELDS } from "../../../packages/vendor/src/pages/orders/[id]/constants"
import { PRODUCT_DETAIL_FIELDS } from "../../../packages/vendor/src/pages/products/common/constants"
import { LOCATION_LIST_FIELDS } from "../../../packages/vendor/src/pages/settings/locations/constants"
import {
    adminHeaders,
    createAdminUser,
    generatePublishableKey,
    generateStoreHeaders,
} from "../../helpers/create-admin-user"
import { createCustomerUser } from "../../helpers/create-customer-user"
import { assignProductsToSeller, createVendorProduct } from "../../helpers/create-product"
import {
    completeSplitOrderGroupCheckout,
    seedSellerOfferWithShipping,
} from "../../helpers/split-order-checkout"

jest.setTimeout(240000)

const B_IBAN = "IR990000000000000000000099"
const A_IBAN = "IR110000000000000000000011"
// Store B's price on the variant both stores sell: nothing else in a body is this number.
const B_PRICE_ON_SHARED_VARIANT = 98765
// A buyer of store B alone, and a customer group of B's: neither is store A's.
const B_ONLY_EMAIL = "traversal-b-only@test.com"
const B_GROUP = "Traversal B regulars"
// What the operator and buyers wrote on store B's refund, edit request and reviews.
const B_REFUND_NOTE = "traversal-b-refund-note"
const B_CHANGE_NOTE = "traversal-b-change-note"
const B_PRODUCT_REVIEW = "traversal-b-product-review"
const B_STORE_REVIEW = "traversal-b-store-review"
// Store B's draft: only B may see it, so its title must reach no other store.
const B_DRAFT_TITLE = "Traversal B draft"
// Store B's draft on the operator's variant axis that store A's product uses too.
const B_AXIS_DRAFT_TITLE = "Traversal B axis draft"
const B_AXIS_VARIANT_TITLE = "Traversal B axis variant"

type Reach = "own" | "buyer" | "shared"

/**
 * Records that are no one store's: the catalogue and the marketplace's
 * settings. A buyer's records are every store's that serves the buyer, the
 * operator's accounts and keys are no store's, and every other record is one
 * store's.
 */
const SHARED = new Set(
    `Product ProductVariant ProductOption ProductOptionValue ProductImage ProductVariantProductImage
     ProductCategory ProductCollection ProductTag ProductType ProductAttribute ProductAttributeValue
     MediaImage PriceSet PricePreference SalesChannel Region Country Currency Store StoreCurrency
     StoreLocale Locale ShippingOptionType ShippingOptionTypeDelivery RefundReason ReturnReason
     PaymentProvider FulfillmentProvider TaxRegion TaxRate TaxRateRule TaxProvider RbacRole
     RbacRoleParent RbacRolePolicy RbacPolicy`.split(/\s+/)
)
const BUYER = new Set(
    `Customer CustomerAddress AccountHolder Cart LineItem LineItemAdjustment LineItemTaxLine
     ShippingMethod ShippingMethodAdjustment ShippingMethodTaxLine Address CreditLine`.split(/\s+/)
)
const OPERATOR = new Set(["User", "Invite", "AuthIdentity", "ProviderIdentity", "ApiKey"])

/** Far records the panels read, and what the walk takes them for past that step. */
const ACCEPTED: Record<string, Reach> = {
    // its name and type, on the product's shipping-profile page
    "Product.shipping_profile": "shared",
    // the customer routes keep the store's own groups (keepOwnCustomerGroups)
    "Customer.groups": "own",
    // no variant manages inventory on this line (create-products pins
    // manage_inventory false); the product-variant table still asks for it
    "LinkProductVariantInventoryItem.inventory": "own",
    "ProductVariant.inventory": "own",
    // publishable keys are public, and their `token` is refused
    "SalesChannel.publishable_api_keys": "shared",
    // a variant's price set has no shipping option; an option's is read from the option
    "PriceSet.shipping_option": "own",
    // a store reads its own profiles and the operator's global ones, which have
    // no seller (validateSellerOrGlobalShippingProfile)
    "ShippingProfile.seller": "own",
}

/** Each vendor read, the record at its root, and whose that record is. */
const ROOTS: [route: string, entity: string, reach: Reach][] = [
    ["/vendor/campaigns/x", "Campaign", "own"],
    ["/vendor/claims/x", "OrderClaim", "own"],
    ["/vendor/collections/x", "ProductCollection", "shared"],
    ["/vendor/customer-groups/x", "CustomerGroup", "own"],
    ["/vendor/customers", "Customer", "buyer"],
    ["/vendor/customers/x", "Customer", "buyer"],
    ["/vendor/exchanges/x", "OrderExchange", "own"],
    ["/vendor/fulfillment-providers", "FulfillmentProvider", "shared"],
    ["/vendor/fulfillment-sets/x/service-zones/z", "ServiceZone", "own"],
    ["/vendor/inventory-items/x", "InventoryItem", "own"],
    ["/vendor/inventory-items/x/location-levels", "InventoryLevel", "own"],
    ["/vendor/members/me", "SellerMember", "own"],
    ["/vendor/offers/x", "Offer", "own"],
    ["/vendor/order-edits/x", "OrderChange", "own"],
    ["/vendor/orders", "Order", "own"],
    ["/vendor/orders/x", "Order", "own"],
    ["/vendor/orders/x/changes", "OrderChange", "own"],
    ["/vendor/payments", "Payment", "own"],
    ["/vendor/payments/x", "Payment", "own"],
    ["/vendor/payments/payment-providers", "PaymentProvider", "shared"],
    ["/vendor/payout-accounts/x", "PayoutAccount", "own"],
    ["/vendor/payouts/x", "Payout", "own"],
    ["/vendor/price-lists/x", "PriceList", "own"],
    ["/vendor/price-lists/x/prices", "Price", "own"],
    ["/vendor/product-attributes/x", "ProductAttribute", "shared"],
    ["/vendor/product-categories/x", "ProductCategory", "shared"],
    ["/vendor/product-tags/x", "ProductTag", "shared"],
    ["/vendor/product-types/x", "ProductType", "shared"],
    ["/vendor/product-variants", "ProductVariant", "shared"],
    ["/vendor/products/x", "Product", "shared"],
    ["/vendor/products/x/variants/v", "ProductVariant", "shared"],
    ["/vendor/promotions/x", "Promotion", "own"],
    ["/vendor/refund-reasons/x", "RefundReason", "shared"],
    ["/vendor/regions/x", "Region", "shared"],
    ["/vendor/reservations/x", "ReservationItem", "own"],
    ["/vendor/return-reasons/x", "ReturnReason", "shared"],
    ["/vendor/returns/x", "Return", "own"],
    ["/vendor/reviews/x", "Review", "own"],
    ["/vendor/sales-channels/x", "SalesChannel", "shared"],
    ["/vendor/sellers/me", "Seller", "own"],
    ["/vendor/sellers/x/members", "SellerMember", "own"],
    ["/vendor/sellers/x/members/invites", "MemberInvite", "own"],
    ["/vendor/shipping-option-types/x", "ShippingOptionType", "shared"],
    ["/vendor/shipping-options/x", "ShippingOption", "own"],
    // the store's own, and the operator's global profiles every store may pick
    ["/vendor/shipping-profiles/x", "ShippingProfile", "shared"],
    ["/vendor/stock-locations/x", "StockLocation", "own"],
    ["/vendor/stores", "Store", "shared"],
]

/** Every relation `query.graph` can walk, by entity, from the modules and links the app loaded. */
const relationGraph = () => {
    const { schema } = GraphQLUtils.cleanGraphQLSchema(
        "scalar DateTime\nscalar JSON\ndirective @enumValue(value: String) on ENUM_VALUE\n" +
            MedusaModule.getAllJoinerConfigs()
                .map((config) => config.schema ?? "")
                .join("\n")
    )
    const types = GraphQLUtils.makeExecutableSchema({
        typeDefs: GraphQLUtils.mergeTypeDefs(schema),
    }).getTypeMap()
    const graph: Record<string, Record<string, string>> = {}
    for (const type of Object.values(types)) {
        if (!GraphQLUtils.isObjectType(type) || type.name.startsWith("__")) {
            continue
        }
        graph[type.name] = {}
        for (const field of Object.values(type.getFields())) {
            const target = GraphQLUtils.getNamedType(field.type)
            if (GraphQLUtils.isObjectType(target)) {
                graph[type.name][field.name] = target.name
            }
        }
    }
    return graph
}

/**
 * Each step the guard lets a vendor read take, up to `depth` relations from a
 * route's root, out of a shared record (or a buyer's) into one store's, a
 * buyer's or the operator's.
 */
const crossings = (graph: Record<string, Record<string, string>>, depth: number) => {
    const found = new Map<string, string>()
    for (const [route, entity, reach] of ROOTS) {
        const stack: [string, string[], Reach][] = [[entity, [], reach]]
        while (stack.length) {
            const [from, path, at] = stack.pop()!
            if (path.length === depth) {
                continue
            }
            for (const [field, to] of Object.entries(graph[from] ?? {})) {
                const next = [...path, field]
                if (vendorFieldRefusal(route, "GET", [`${next.join(".")}.id`]) !== undefined) {
                    continue
                }
                const step = `${from}.${field}`
                const accepted = ACCEPTED[step]
                if (accepted) {
                    stack.push([to, next, accepted])
                    continue
                }
                // A link's pivot row belongs to whatever it hangs off.
                const kind = to.startsWith("Link")
                    ? at
                    : OPERATOR.has(to)
                      ? "operator"
                      : SHARED.has(to)
                        ? "shared"
                        : BUYER.has(to)
                          ? "buyer"
                          : "own"
                const crosses =
                    kind === "operator" ||
                    (kind === "own" && at !== "own") ||
                    (kind === "buyer" && at === "shared")
                if (crosses) {
                    if (!found.has(step)) {
                        found.set(step, `${route}?fields=${next.join(".")}`)
                    }
                    continue
                }
                stack.push([to, next, kind as Reach])
            }
        }
    }
    return [...found].map(([step, example]) => `${step}: ${example}`)
}

/** One product's records: reached from what many products share, they are any store's, drafts included. */
const OF_ONE_PRODUCT = new Set(["Product", "ProductVariant", "ProductImage", "ProductProductOption"])

const PRODUCT_STEPS = new Set([
    // The category read keeps the products the store may reach
    // (keepAccessibleProducts) and the collection read swaps in the store's own
    // (wrapCollectionsWithProducts); the guard refuses them below the root.
    "ProductCategory.products",
    "ProductCollection.products",
    // A price set is one variant's, and the walk reaches one only through the
    // store's own prices: a variant's own price set is refused.
    "PriceSet.variant",
])

/**
 * Each step the guard lets a vendor read take, up to `depth` relations from a
 * route's root, out of a record many products share (a category, an option
 * value, an attribute value...) into one product's records.
 */
const productCrossings = (graph: Record<string, Record<string, string>>, depth: number) => {
    const found = new Map<string, string>()
    const kindOf = (entity: string) =>
        OF_ONE_PRODUCT.has(entity) ? "product" : SHARED.has(entity) ? "shared" : "other"
    for (const [route, entity, reach] of ROOTS) {
        const start = OF_ONE_PRODUCT.has(entity) ? "product" : reach === "shared" ? "shared" : "other"
        const stack: [string, string[], string][] = [[entity, [], start]]
        while (stack.length) {
            const [from, path, at] = stack.pop()!
            if (path.length === depth) {
                continue
            }
            for (const [field, to] of Object.entries(graph[from] ?? {})) {
                const next = [...path, field]
                if (vendorFieldRefusal(route, "GET", [`${next.join(".")}.id`]) !== undefined) {
                    continue
                }
                const step = `${from}.${field}`
                if (OF_ONE_PRODUCT.has(to) && at === "shared" && !PRODUCT_STEPS.has(step)) {
                    if (!found.has(step)) {
                        found.set(step, `${route}?fields=${next.join(".")}`)
                    }
                    continue
                }
                // A link's pivot row belongs to whatever it hangs off.
                stack.push([to, next, to.startsWith("Link") ? at : kindOf(to)])
            }
        }
    }
    return [...found].map(([step, example]) => `${step}: ${example}`)
}

/**
 * What a store reads through `fields`, `order` and its own payments.
 *
 * Vendor routes hand the caller's `fields` straight to `query.graph`. On
 * Medusa 2.18 a query config's `allowed` list is inert (rbac_filter_fields is
 * off) and `req.disallowed` is never read, so nothing stopped a path that
 * starts at the store's own record from walking into another store:
 *
 *  - R2-31 / R2-02: a product, a buyer or a category is shared by every store
 *    that sells or serves it, so `sellers.payment_details` and
 *    `sellers.member_invites.token` reached other stores' bank details and
 *    invite tokens, from /vendor/sellers/me as well; a product's reviews and
 *    a buyer's customer groups name other stores' orders and buyers; a
 *    shipping option type, a sales channel, a fulfillment provider and a
 *    product's shipping profile list every store's shipping options,
 *    warehouses and deliveries to buyers' addresses;
 *  - MHCH-1C: an offer's prices live on its variant's shared price set, so
 *    `variants.prices` read every store's prices of that variant, and a
 *    variant's `order_items` are every store's sales of it;
 *  - R2-05 (#1800): an offer's `line_items` are buyers' cart lines, the order
 *    defaults returned the cart and its payment sessions' provider data;
 *  - MHCH-3: a store owning one order of a two-store checkout read and
 *    captured the payment that pays both, and a refund reason lists every
 *    store's refunds.
 *
 * The last test walks every relation the app's schema has from each vendor
 * read, so a link added later that opens such a path fails here.
 *
 * The store's own data must still come back: the store page reads its bank
 * details through these routes.
 */
medusaIntegrationTestRunner({
    testSuite: ({ getContainer, api, dbConnection }) => {
        describe("Vendor - a store's queries stay on its own data", () => {
            let appContainer: MedusaContainer
            let sellerA: any
            let sellerB: any
            let productId: string
            let customerId: string
            let orderA: string
            let orderB: string
            let cartId: string
            let sharedPaymentId: string
            let soloPaymentId: string
            let inviteToken: string
            let priceListId: string
            let bOnlyPaymentId: string
            let bOnlyCollectionId: string
            let bOnlyCustomerId: string
            let bOnlyOrderId: string
            let bLocationId: string
            let bSharedOfferId: string
            let bSharedLineId: string
            let bFulfillmentId: string
            let bChangeId: string
            let salesChannelId: string
            let regionId: string
            let aLocationId: string
            let aOptionId: string
            let sharedCategoryId: string
            let childCategoryId: string
            let tagId: string
            let typeId: string
            let collectionId: string
            let bDraftId: string
            let aRefundedOrderId: string
            let axisAttributeId: string
            let aAxisProductId: string
            let aAxisVariantId: string
            let bAxisDraftId: string
            let bAxisVariantId: string

            const query = () =>
                appContainer.resolve(ContainerRegistrationKeys.QUERY)

            const cartOf = async (orderId: string) => {
                const {
                    data: [order],
                } = await query().graph({
                    entity: "order",
                    filters: { id: orderId },
                    fields: [
                        "id",
                        "cart.id",
                        "cart.payment_collection.id",
                        "cart.payment_collection.payments.id",
                    ],
                })
                return (order as any).cart
            }

            const capturesOf = async (paymentId: string) => {
                const {
                    data: [payment],
                } = await query().graph({
                    entity: "payment",
                    filters: { id: paymentId },
                    fields: ["id", "captures.id"],
                })
                return (payment as any).captures
            }

            beforeAll(async () => {
                appContainer = getContainer()
                await createAdminUser(dbConnection, adminHeaders, appContainer)

                const buyer = await createCustomerUser(appContainer, {
                    email: "traversal-buyer@test.com",
                    first_name: "Traversal",
                    last_name: "Buyer",
                })
                customerId = buyer.customer.id
                const apiKey = await generatePublishableKey(appContainer)
                const storeHeaders = {
                    headers: {
                        ...generateStoreHeaders({ publishableKey: apiKey }).headers,
                        ...buyer.headers.headers,
                    },
                }

                const salesChannel = await appContainer
                    .resolve<ISalesChannelModuleService>(Modules.SALES_CHANNEL)
                    .createSalesChannels({ name: "Traversal Channel" })
                salesChannelId = salesChannel.id
                const region = await appContainer
                    .resolve<IRegionModuleService>(Modules.REGION)
                    .createRegions({
                        name: "Traversal Region",
                        currency_code: "usd",
                        countries: ["us"],
                    })
                regionId = region.id
                await appContainer.resolve(ContainerRegistrationKeys.LINK).create({
                    [Modules.REGION]: { region_id: region.id },
                    [Modules.PAYMENT]: { payment_provider_id: "pp_system_default" },
                })

                sellerA = await seedSellerOfferWithShipping({
                    container: appContainer,
                    api,
                    salesChannelId: salesChannel.id,
                    email: "traversal-a@test.com",
                    name: "TraversalA",
                    stocked: 20,
                    offerPrice: 2500,
                })
                sellerB = await seedSellerOfferWithShipping({
                    container: appContainer,
                    api,
                    salesChannelId: salesChannel.id,
                    email: "traversal-b@test.com",
                    name: "TraversalB",
                    stocked: 20,
                    offerPrice: 4000,
                })

                // Store A's product is sold by both stores, and B prices and stocks its variant too.
                productId = sellerA.offer.product_id
                await assignProductsToSeller(appContainer, sellerA.sellerId, [productId])
                await assignProductsToSeller(appContainer, sellerB.sellerId, [productId])
                bLocationId = (
                    await api.get(`/vendor/stock-locations?fields=id`, sellerB.headers)
                ).data.stock_locations[0].id
                aLocationId = (
                    await api.get(`/vendor/stock-locations?fields=id`, sellerA.headers)
                ).data.stock_locations[0].id
                bSharedOfferId = (
                    await api.post(
                        `/vendor/offers`,
                        {
                            sku: "TRAVERSAL-B-ON-A",
                            variant_id: sellerA.offer.variant_id,
                            shipping_profile_id: sellerB.offer.shipping_profile_id,
                            inventory_items: [
                                {
                                    title: "Traversal B stock",
                                    required_quantity: 1,
                                    stock_levels: [{ location_id: bLocationId, stocked_quantity: 19 }],
                                },
                            ],
                            prices: [{ amount: B_PRICE_ON_SHARED_VARIANT, currency_code: "usd" }],
                        },
                        sellerB.headers
                    )
                ).data.offer.id
                priceListId = (
                    await api.post(
                        `/vendor/price-lists`,
                        {
                            title: "Traversal sale",
                            description: "traversal",
                            type: "override",
                            status: "active",
                            prices: [
                                {
                                    variant_id: sellerA.offer.variant_id,
                                    currency_code: "usd",
                                    amount: 2222,
                                },
                            ],
                        },
                        sellerA.headers
                    )
                ).data.price_list.id

                await api.post(
                    `/vendor/sellers/${sellerB.sellerId}/payment-details`,
                    { holder_name: "Store B", iban: B_IBAN, account_number: "B-ACCOUNT" },
                    sellerB.headers
                )
                await api.post(
                    `/vendor/sellers/${sellerA.sellerId}/payment-details`,
                    { holder_name: "Store A", iban: A_IBAN },
                    sellerA.headers
                )
                const invite = await appContainer
                    .resolve<any>(MercurModules.SELLER)
                    .createMemberInvites({
                        seller_id: sellerB.sellerId,
                        phone: "+989120000099",
                        role_id: SellerRole.SUPPORT,
                    })
                inviteToken = invite.token

                const productModule = appContainer.resolve<IProductModuleService>(
                    Modules.PRODUCT
                )
                const category = await productModule.createProductCategories({
                    name: "Traversal Shared",
                    handle: "traversal-shared",
                    is_active: true,
                })
                sharedCategoryId = category.id
                childCategoryId = (
                    await productModule.createProductCategories({
                        name: "Traversal Child",
                        handle: "traversal-child",
                        is_active: true,
                        parent_category_id: category.id,
                    })
                ).id
                tagId = (await productModule.createProductTags({ value: "traversal-shared-tag" })).id
                typeId = (await productModule.createProductTypes({ value: "traversal-shared-type" })).id
                collectionId = (
                    await productModule.createProductCollections({
                        title: "Traversal Shared Collection",
                        handle: "traversal-shared-collection",
                    })
                ).id
                const organized = { tag_ids: [tagId], type_id: typeId, collection_id: collectionId }
                await productModule.updateProducts(productId, {
                    category_ids: [category.id],
                    ...organized,
                })

                // Store B's draft sits in that category, a subcategory of it, and the
                // same tag, type and collection as the product both stores sell.
                bDraftId = (
                    await createVendorProduct(api, sellerB.headers, {
                        title: B_DRAFT_TITLE,
                        status: "draft",
                        sku: "TRAVERSAL-B-DRAFT",
                    })
                ).id
                await productModule.updateProducts(bDraftId, {
                    category_ids: [category.id, childCategoryId],
                    ...organized,
                })

                // An operator's variant axis is one product option that every product on
                // it shares (create-product-attributes, sharedOptions). Store A's own
                // product and store B's draft both use it.
                const axis = (
                    await api.post(
                        `/admin/product-attributes`,
                        {
                            name: "Traversal Axis",
                            type: "multi_select",
                            is_variant_axis: true,
                            values: [{ name: "Red" }],
                        },
                        adminHeaders
                    )
                ).data.product_attribute
                axisAttributeId = axis.id
                const onAxis = (headers: unknown, title: string, variantTitle: string) =>
                    createVendorProduct(api, headers, {
                        title,
                        status: "draft",
                        attributes: [{ id: axis.id, value_ids: [axis.values[0].id] }],
                        variants: [{ title: variantTitle, options: { "Traversal Axis": "Red" } }],
                    })
                const aAxis = await onAxis(sellerA.headers, "Traversal A axis", "Traversal A axis variant")
                aAxisProductId = aAxis.id
                aAxisVariantId = aAxis.variants[0].id
                const bAxis = await onAxis(sellerB.headers, B_AXIS_DRAFT_TITLE, B_AXIS_VARIANT_TITLE)
                bAxisDraftId = bAxis.id
                bAxisVariantId = bAxis.variants[0].id

                // One cart, both stores: the buyer becomes a customer of both, and
                // one payment pays both orders.
                const checkout = {
                    container: appContainer,
                    api,
                    storeHeaders,
                    regionId: region.id,
                    salesChannelId: salesChannel.id,
                    email: buyer.customer.email!,
                }
                const orders = await completeSplitOrderGroupCheckout({
                    ...checkout,
                    offerIds: [sellerA.offer.id, sellerB.offer.id],
                })
                const { data: links } = await query().graph({
                    entity: "order_seller",
                    filters: { order_id: orders.map((o) => o.id) },
                    fields: ["order_id", "seller_id"],
                })
                const orderOf = (seller: any) =>
                    (links as any[]).find((l) => l.seller_id === seller.sellerId)
                        .order_id as string
                orderA = orderOf(sellerA)
                orderB = orderOf(sellerB)
                const sharedCart = await cartOf(orderA)
                cartId = sharedCart.id
                sharedPaymentId = sharedCart.payment_collection.payments[0].id

                // A cart of store A alone: its payment is A's own.
                const [solo] = await completeSplitOrderGroupCheckout({
                    ...checkout,
                    offerIds: [sellerA.offer.id],
                })
                soloPaymentId = (await cartOf(solo.id)).payment_collection.payments[0].id

                // A buyer of B alone, who also buys the variant both stores sell from
                // B, reviews the product, so the review names B's order and buyer; B
                // also groups that buyer with the shared one.
                const bOnly = await createCustomerUser(appContainer, {
                    email: B_ONLY_EMAIL,
                    first_name: "Traversal",
                    last_name: "BOnly",
                })
                const [bOnlyOrder] = await completeSplitOrderGroupCheckout({
                    ...checkout,
                    storeHeaders: {
                        headers: {
                            ...generateStoreHeaders({ publishableKey: apiKey }).headers,
                            ...bOnly.headers.headers,
                        },
                    },
                    email: B_ONLY_EMAIL,
                    offerIds: [sellerB.offer.id, bSharedOfferId],
                })
                const bOnlyCollection = (await cartOf(bOnlyOrder.id)).payment_collection
                bOnlyPaymentId = bOnlyCollection.payments[0].id
                bOnlyCollectionId = bOnlyCollection.id
                bOnlyCustomerId = bOnly.customer.id
                bOnlyOrderId = bOnlyOrder.id
                const reviews = appContainer.resolve<{
                    createReviews: (data: Record<string, unknown>) => Promise<{ id: string }>
                }>(MercurModules.REVIEW)
                const review = await reviews.createReviews({
                    reference: "product",
                    rating: 1,
                    status: "published",
                    customer_note: B_PRODUCT_REVIEW,
                })
                await appContainer.resolve(ContainerRegistrationKeys.LINK).create([
                    {
                        [Modules.PRODUCT]: { product_id: productId },
                        [MercurModules.REVIEW]: { review_id: review.id },
                    },
                    {
                        [Modules.ORDER]: { order_id: bOnlyOrder.id },
                        [MercurModules.REVIEW]: { review_id: review.id },
                    },
                    {
                        [Modules.CUSTOMER]: { customer_id: bOnly.customer.id },
                        [MercurModules.REVIEW]: { review_id: review.id },
                    },
                ])
                const group = (
                    await api.post(`/vendor/customer-groups`, { name: B_GROUP }, sellerB.headers)
                ).data.customer_group
                await api.post(
                    `/vendor/customer-groups/${group.id}/customers`,
                    { add: [customerId, bOnly.customer.id] },
                    sellerB.headers
                )

                // B ships that order (one of each line), and the operator refunds part
                // of its payment with a reason.
                const {
                    data: [bOrder],
                } = await query().graph({
                    entity: "order",
                    filters: { id: bOnlyOrderId },
                    fields: ["id", "items.id", "items.variant_id"],
                })
                const bItems = (bOrder as { items: { id: string; variant_id: string }[] }).items
                bSharedLineId = bItems.find(
                    (item) => item.variant_id === sellerA.offer.variant_id
                )!.id
                bFulfillmentId = (
                    await api.post(
                        `/vendor/orders/${bOnlyOrderId}/fulfillments`,
                        {
                            items: bItems.map((item) => ({ id: item.id, quantity: 1 })),
                            requires_shipping: true,
                            location_id: bLocationId,
                        },
                        sellerB.headers
                    )
                ).data.fulfillment.id
                const payments = appContainer.resolve<IPaymentModuleService>(Modules.PAYMENT)
                const refundReason = await payments.createRefundReasons({
                    label: "Traversal damaged",
                    code: "traversal_damaged",
                })
                await payments.capturePayment({ payment_id: bOnlyPaymentId })
                await payments.refundPayment({
                    payment_id: bOnlyPaymentId,
                    amount: 100,
                    refund_reason_id: refundReason.id,
                    note: B_REFUND_NOTE,
                })

                // Store A's own order, refunded with the same reason.
                const [aRefunded] = await completeSplitOrderGroupCheckout({
                    ...checkout,
                    offerIds: [sellerA.offer.id],
                })
                aRefundedOrderId = aRefunded.id
                const aRefundedPaymentId = (await cartOf(aRefunded.id)).payment_collection
                    .payments[0].id
                await payments.capturePayment({ payment_id: aRefundedPaymentId })
                await payments.refundPayment({
                    payment_id: aRefundedPaymentId,
                    amount: 100,
                    refund_reason_id: refundReason.id,
                    note: "traversal-a-refund-note",
                })

                // B asks to edit the product both stores sell, and the operator notes
                // it; the shared buyer reviews store B.
                bChangeId = (
                    await appContainer
                        .resolve<{
                            createProductChanges: (
                                data: Record<string, unknown>
                            ) => Promise<{ id: string }>
                        }>(MercurModules.PRODUCT_EDIT)
                        .createProductChanges({
                            product_id: productId,
                            created_by: sellerB.sellerId,
                            internal_note: B_CHANGE_NOTE,
                        })
                ).id
                const storeReview = await reviews.createReviews({
                    reference: "seller",
                    rating: 2,
                    status: "pending",
                    customer_note: B_STORE_REVIEW,
                })
                await appContainer.resolve(ContainerRegistrationKeys.LINK).create([
                    {
                        [MercurModules.SELLER]: { seller_id: sellerB.sellerId },
                        [MercurModules.REVIEW]: { review_id: storeReview.id },
                    },
                    {
                        [Modules.CUSTOMER]: { customer_id: customerId },
                        [MercurModules.REVIEW]: { review_id: storeReview.id },
                    },
                ])

                // A buyer reviews store A's order of the variant both stores sell.
                const aReview = await reviews.createReviews({
                    reference: "seller",
                    rating: 5,
                    status: "published",
                    customer_note: "traversal-a-review",
                })
                await appContainer.resolve(ContainerRegistrationKeys.LINK).create([
                    {
                        [MercurModules.SELLER]: { seller_id: sellerA.sellerId },
                        [MercurModules.REVIEW]: { review_id: aReview.id },
                    },
                    {
                        [Modules.ORDER]: { order_id: orderA },
                        [MercurModules.REVIEW]: { review_id: aReview.id },
                    },
                ])

                // B's shipping option moves to a profile the operator keeps for every
                // store, and to A's option type, as operator-curated types are shared.
                const { data: options } = await query().graph({
                    entity: "shipping_option",
                    fields: ["id", "name", "type.id"],
                })
                const optionOf = (store: string) =>
                    (options as { id: string; name: string; type: { id: string } }[]).find(
                        (option) => option.name.startsWith(`Ship_${store}_`)
                    )!
                aOptionId = optionOf("TraversalA").id
                const fulfillmentModule = appContainer.resolve<IFulfillmentModuleService>(
                    Modules.FULFILLMENT
                )
                const operatorProfile = await fulfillmentModule.createShippingProfiles({
                    name: "Traversal operator profile",
                    type: "default",
                })
                await fulfillmentModule.updateShippingOptions(optionOf("TraversalB").id, {
                    shipping_profile_id: operatorProfile.id,
                    type_id: optionOf("TraversalA").type.id,
                })

                // No 2.18 flow links a payment collection to its providers; the row
                // stands for one, so the path is not proven safe by an empty pivot.
                await dbConnection.raw(
                    `insert into payment_collection_payment_providers (payment_collection_id, payment_provider_id) values (?, ?)`,
                    [bOnlyCollectionId, "pp_system_default"]
                )
            })

            const get = (url: string, headers: any) =>
                api.get(url, headers).catch((e: any) => e.response)
            const post = (url: string, body: any, headers: any) =>
                api.post(url, body, headers).catch((e: any) => e.response)

            const text = (res: any) => JSON.stringify(res.data)

            const amountsIn = (node: any): number[] =>
                Array.isArray(node)
                    ? node.flatMap(amountsIn)
                    : node && typeof node === "object"
                      ? Object.entries(node).flatMap(([key, value]) =>
                            key === "amount" ? [Number(value)] : amountsIn(value)
                        )
                      : []

            describe("R2-31 / R2-02: another store's bank details and invite tokens", () => {
                it.each([
                    [
                        "a shared product",
                        () =>
                            `/vendor/products/${productId}?fields=id,sellers.id,sellers.payment_details.*,sellers.member_invites.token`,
                    ],
                    [
                        "a shared buyer",
                        () =>
                            `/vendor/customers/${customerId}?fields=id,sellers.id,sellers.payment_details.*,sellers.member_invites.token`,
                    ],
                    [
                        "a category",
                        () =>
                            `/vendor/product-categories?fields=id,products.id,products.sellers.payment_details.*,products.sellers.member_invites.token`,
                    ],
                    [
                        "the store's own record (/vendor/sellers/me)",
                        () =>
                            `/vendor/sellers/me?fields=id,products.id,products.sellers.payment_details.*,products.sellers.member_invites.token`,
                    ],
                    [
                        "a differently cased path",
                        () =>
                            `/vendor/Sellers/Me/?fields=id,products.id,products.sellers.payment_details.*`,
                    ],
                ])("are not reachable through %s", async (_name, url) => {
                    const res = await get(url(), sellerA.headers)

                    expect(text(res)).not.toContain(B_IBAN)
                    expect(text(res)).not.toContain(inviteToken)
                    expect(res.status).toEqual(400)
                })

                it("refuses a sort key that walks into another store", async () => {
                    const res = await get(
                        `/vendor/customers?order=sellers.payment_details.iban`,
                        sellerA.headers
                    )

                    expect(res.status).toEqual(400)
                })

                it("still returns the store's own bank details to its owner, as the store page asks", async () => {
                    const own = await get(
                        `/vendor/sellers/me?fields=+payment_details.*,+professional_details.*`,
                        sellerA.headers
                    )
                    expect(own.status).toEqual(200)
                    expect(own.data.seller.payment_details.iban).toEqual(A_IBAN)

                    const me = await get(
                        `/vendor/members/me?fields=+seller.*,+seller.address.*,+seller.payment_details.*,+seller.professional_details.*`,
                        sellerA.headers
                    )
                    expect(me.status).toEqual(200)
                    expect(me.data.seller_member.seller.payment_details.iban).toEqual(A_IBAN)

                    const byId = await get(
                        `/vendor/sellers/${sellerA.sellerId}?fields=+address.*,+payment_details.*,+professional_details.*`,
                        sellerA.headers
                    )
                    expect(byId.status).toEqual(200)
                    expect(byId.data.seller.payment_details.iban).toEqual(A_IBAN)
                })
            })

            describe("R2-31: another store's buyers and orders, through what stores share", () => {
                const leaks = (res: { data: unknown }) =>
                    [B_ONLY_EMAIL, B_GROUP, B_IBAN, inviteToken].filter((secret) =>
                        text(res).includes(secret)
                    )

                it.each([
                    [
                        "a shared product's reviews",
                        () =>
                            `/vendor/products/${productId}?fields=id,reviews.id,reviews.order.email,reviews.customer.email`,
                    ],
                    [
                        "a category's products' reviews",
                        () =>
                            `/vendor/product-categories?fields=id,products.reviews.order.email,products.reviews.customer.email`,
                    ],
                    [
                        "the buyer of the store's own order",
                        () =>
                            `/vendor/orders/${orderA}?fields=id,customer.groups.name,customer.groups.customers.email`,
                    ],
                ])("are refused through %s", async (_name, url) => {
                    const res = await get(url(), sellerA.headers)

                    expect(leaks(res)).toEqual([])
                    expect(res.status).toEqual(400)
                })

                // A link is also walkable through its pivot, `<alias>_link`, whose rows
                // name the records at both ends.
                it.each([
                    [
                        "a shared buyer's stores",
                        () => `/vendor/customers/${customerId}?fields=id,seller_link.seller_id`,
                        () => [sellerB.sellerId as string],
                    ],
                    [
                        "a shared product's stores",
                        () => `/vendor/products/${productId}?fields=id,seller_link.seller_id`,
                        () => [sellerB.sellerId as string],
                    ],
                    [
                        "a shared product's reviews",
                        () =>
                            `/vendor/products/${productId}?fields=id,reviews.customer_link.customer_id,reviews.order_link.order_id`,
                        () => [bOnlyCustomerId, bOnlyOrderId],
                    ],
                ])("are refused through the link pivot of %s", async (_name, url, foreignIds) => {
                    const res = await get(url(), sellerA.headers)

                    expect(foreignIds().filter((id) => text(res).includes(id))).toEqual([])
                    expect(res.status).toEqual(400)
                })

                it.each([
                    ["/vendor/products", () => `/vendor/products`],
                    ["/vendor/products/:id", () => `/vendor/products/${productId}`],
                    ["/vendor/products/:id/variants", () => `/vendor/products/${productId}/variants`],
                    ["/vendor/product-variants", () => `/vendor/product-variants`],
                    ["/vendor/product-categories", () => `/vendor/product-categories`],
                    ["/vendor/offers", () => `/vendor/offers`],
                    ["/vendor/customers", () => `/vendor/customers`],
                    ["/vendor/customers/:id", () => `/vendor/customers/${customerId}`],
                    ["/vendor/sellers/me", () => `/vendor/sellers/me`],
                ])("a plain read of %s returns nothing of another store's", async (_name, url) => {
                    const res = await get(url(), sellerA.headers)

                    expect(res.status).toEqual(200)
                    expect(leaks(res)).toEqual([])
                    expect(amountsIn(res.data)).not.toContain(B_PRICE_ON_SHARED_VARIANT)
                })

                it("the customer routes answer a buyer's groups with the store's own groups only", async () => {
                    const list = await get(
                        `/vendor/customers?fields=id,groups.name,groups.customers.email`,
                        sellerA.headers
                    )
                    expect(list.status).toEqual(200)
                    expect(leaks(list)).toEqual([])

                    const groupChange = await post(
                        `/vendor/customers/${customerId}/customer-groups`,
                        { add: [], remove: [] },
                        sellerA.headers
                    )
                    expect(groupChange.status).toEqual(200)
                    expect(leaks(groupChange)).toEqual([])

                    // pages/customers/[id]/customer-detail-page.tsx
                    const page = await get(
                        `/vendor/customers/${customerId}?fields=*groups, *groups.customers`,
                        sellerA.headers
                    )
                    expect(page.status).toEqual(200)
                    expect(page.data.customer.id).toEqual(customerId)
                    expect(leaks(page)).toEqual([])
                })

                // GET /vendor/payments/:id's rule: a payment is the store's when every
                // order of the cart it pays is the store's.
                it("a store's payment list holds only the payments of carts whose every order is the store's", async () => {
                    const paymentIds = (res: { data: { payments: { id: string }[] } }) =>
                        res.data.payments.map((payment) => payment.id)

                    const res = await get(`/vendor/payments?limit=100`, sellerA.headers)
                    expect(text(res)).not.toContain(sharedPaymentId)
                    expect(text(res)).not.toContain(bOnlyPaymentId)
                    expect(res.status).toEqual(200)
                    expect(paymentIds(res)).toContain(soloPaymentId)
                    expect(res.data.count).toEqual(res.data.payments.length)

                    const asked = await get(`/vendor/payments?id=${bOnlyPaymentId}`, sellerA.headers)
                    expect(asked.status).toEqual(200)
                    expect({ payments: asked.data.payments, count: asked.data.count }).toEqual({
                        payments: [],
                        count: 0,
                    })

                    const other = await get(`/vendor/payments?limit=100`, sellerB.headers)
                    expect(other.status).toEqual(200)
                    expect(paymentIds(other)).toContain(bOnlyPaymentId)
                    expect(paymentIds(other)).not.toContain(sharedPaymentId)
                    expect(paymentIds(other)).not.toContain(soloPaymentId)
                })
            })

            describe("MHCH-1C: another store's prices on a shared variant", () => {
                it.each([
                    ["a product", () => `/vendor/products/${productId}?fields=id,+variants.prices.*`],
                    ["a differently cased path", () => `/vendor/Products/${productId}/?fields=id,+variants.prices.*`],
                    ["a product's variants", () => `/vendor/products/${productId}/variants?fields=id,prices.*`],
                    ["a category", () => `/vendor/product-categories?fields=id,products.variants.prices.*`],
                    ["an offer's variant", () => `/vendor/offers/${sellerA.offer.id}?fields=id,product_variant.prices.*`],
                    ["a price list's price set", () => `/vendor/price-lists/${priceListId}?fields=id,prices.price_set.prices.*`],
                    // The order reads keep only `items.variant.prices`, filtered to the line's offer.
                    ["an order line's offer variant", () => `/vendor/orders/${orderA}?fields=id,items.offer.product_variant.prices.amount`],
                    ["an order line's product", () => `/vendor/orders/${orderA}?fields=id,items.variant.product.variants.prices.amount`],
                    ["a variant's price-set link", () => `/vendor/products/${productId}?fields=id,variants.price_set_link.price_set.prices.amount`],
                ])("are not reachable through %s", async (_name, url) => {
                    const res = await get(url(), sellerA.headers)

                    expect(amountsIn(res.data)).not.toContain(B_PRICE_ON_SHARED_VARIANT)
                    expect(res.status).toEqual(400)
                })

                // `variants.offers` is no relation: the product routes fill it with the
                // store's own offers, and elsewhere it resolves to nothing.
                it.each([
                    ["a product", () => `/vendor/products/${productId}?fields=id,variants.id,variants.offers.prices.amount`, true],
                    ["the product list", () => `/vendor/products?fields=id,variants.id,variants.offers.prices.amount`, true],
                    ["the variant list", () => `/vendor/product-variants?fields=id,offers.prices.amount`, false],
                    ["a category", () => `/vendor/product-categories?fields=id,products.variants.offers.prices.amount`, false],
                ])("a variant's offers through %s are only the store's own", async (_name, url, ownShown) => {
                    const res = await get(url(), sellerA.headers)

                    expect(res.status).toEqual(200)
                    expect(amountsIn(res.data)).not.toContain(B_PRICE_ON_SHARED_VARIANT)
                    expect(amountsIn(res.data).includes(2500)).toBe(ownShown)
                })

                it("the offer page and the price list editor still load the store's own prices", async () => {
                    const offerPage = await get(
                        `/vendor/products/${productId}?fields=${OFFER_PRODUCT_DETAIL_FIELDS}`,
                        sellerA.headers
                    )
                    expect(offerPage.status).toEqual(200)
                    expect(amountsIn(offerPage.data)).toContain(2500)
                    expect(amountsIn(offerPage.data)).not.toContain(B_PRICE_ON_SHARED_VARIANT)

                    // use-price-list-edit-grid.tsx
                    const editor = await get(
                        `/vendor/price-lists/${priceListId}?fields=id,title,+prices.amount,+prices.currency_code,+prices.price_set.variant.id,+prices.price_rules.attribute,+prices.price_rules.value`,
                        sellerA.headers
                    )
                    expect(editor.status).toEqual(200)
                    expect(amountsIn(editor.data)).toEqual([2222])
                })

                // Since 2.5.0 the order page reads a line's prices from its offer.
                it("the order page still loads, with only the store's own prices on its lines", async () => {
                    const res = await get(
                        `/vendor/orders/${orderA}?fields=${PANEL_ORDER_FIELDS}`,
                        sellerA.headers
                    )

                    expect(res.status).toEqual(200)
                    expect(amountsIn(res.data)).not.toContain(B_PRICE_ON_SHARED_VARIANT)
                    const prices = res.data.order.items.flatMap(
                        (item: any) => [...(item.offer?.prices ?? []), ...(item.variant?.prices ?? [])]
                    )
                    expect(prices.map((p: any) => Number(p.amount))).not.toContain(
                        B_PRICE_ON_SHARED_VARIANT
                    )
                    expect(prices.map((p: any) => Number(p.amount))).toContain(2500)
                    expect(res.data.order.payment_status).toEqual("authorized")
                })
            })

            describe("R2-05: buyers' carts and payment provider data", () => {
                it("an offer's line items, which are buyers' cart lines, are refused", async () => {
                    const res = await get(
                        `/vendor/offers/${sellerA.offer.id}?fields=id,+line_items.cart_id,+line_items.cart.email`,
                        sellerA.headers
                    )

                    expect(text(res)).not.toContain(cartId)
                    expect(res.status).toEqual(400)
                })

                // A link is also walkable through its pivot, under `<alias>_link`.
                it.each([
                    ["an offer", () => `/vendor/offers/${sellerA.offer.id}?fields=id,line_item_link.line_item.*`],
                    ["an order line's offer", () => `/vendor/orders/${orderA}?fields=id,items.offer.line_item_link.line_item.*`],
                    ["an inventory item's offers", () => `/vendor/inventory-items?fields=id,offers.line_item_link.line_item.*`],
                ])("buyers' cart lines are refused through the link pivot of %s", async (_name, url) => {
                    const res = await get(url(), sellerA.headers)

                    expect(text(res)).not.toContain(cartId)
                    expect(res.status).toEqual(400)
                })

                it("the order group, which names the cart and every store's order, is refused", async () => {
                    const res = await get(
                        `/vendor/orders/${orderA}?fields=+order_group.*,+order_group.orders.id`,
                        sellerA.headers
                    )

                    expect(text(res)).not.toContain(cartId)
                    expect(text(res)).not.toContain(orderB)
                    expect(res.status).toEqual(400)
                })

                it("a buyer's orders with other stores are refused", async () => {
                    const res = await get(
                        `/vendor/customers/${customerId}?fields=id,orders.id`,
                        sellerA.headers
                    )

                    expect(text(res)).not.toContain(orderB)
                    expect(res.status).toEqual(400)
                })

                it("the order page shows the payment status but no payment provider data", async () => {
                    const res = await get(`/vendor/orders/${orderA}`, sellerA.headers)

                    expect(res.status).toEqual(200)
                    const [collection] = res.data.order.payment_collections
                    for (const session of collection.payment_sessions ?? []) {
                        expect(session).not.toHaveProperty("data")
                        expect(session).not.toHaveProperty("context")
                    }
                    for (const payment of collection.payments ?? []) {
                        expect(payment).not.toHaveProperty("data")
                    }
                    expect(collection.status).toBeDefined()
                    expect(res.data.order.payment_status).toEqual("authorized")
                    expect(res.data.order).not.toHaveProperty("cart")
                })

                it("an order action answers without the buyer's cart", async () => {
                    const res = await post(
                        `/vendor/orders/${orderA}/complete`,
                        {},
                        sellerA.headers
                    )

                    expect(text(res)).not.toContain(cartId)
                    expect(res.status).toEqual(200)
                    expect(res.data.order).not.toHaveProperty("cart")
                })

                it("a payment's provider data is not returned", async () => {
                    const res = await get(
                        `/vendor/payments/${soloPaymentId}?fields=+data,+payment_session.*,+payment_collection.payment_sessions.*`,
                        sellerA.headers
                    )

                    // 2.5.0's allowlist may drop the sessions; what comes back has no provider data.
                    expect(res.status).toEqual(200)
                    expect(res.data.payment).not.toHaveProperty("data")
                    const sessions = [
                        res.data.payment.payment_session,
                        ...(res.data.payment.payment_collection?.payment_sessions ?? []),
                    ].filter(Boolean)
                    for (const session of sessions) {
                        expect(session).not.toHaveProperty("data")
                        expect(session).not.toHaveProperty("context")
                    }
                })
            })

            describe("MHCH-3: the payment of a two-store checkout", () => {
                it("is not shown to one of its stores", async () => {
                    const res = await get(`/vendor/payments/${sharedPaymentId}`, sellerA.headers)

                    expect(res.status).toEqual(400)
                    expect(res.data.message).toEqual(
                        `Payment with id: ${sharedPaymentId} is shared with other sellers' orders and can only be managed by the marketplace operator`
                    )
                })

                it("is not captured by one of its stores", async () => {
                    const res = await post(
                        `/vendor/payments/${sharedPaymentId}/capture`,
                        {},
                        sellerA.headers
                    )

                    expect(await capturesOf(sharedPaymentId)).toEqual([])
                    expect(res.status).toEqual(400)
                })

                it("a store still reads and captures a payment of its own orders alone", async () => {
                    expect((await get(`/vendor/payments/${soloPaymentId}`, sellerA.headers)).status).toEqual(200)
                    expect((await get(`/vendor/payments/${soloPaymentId}`, sellerB.headers)).status).toEqual(404)

                    const res = await post(
                        `/vendor/payments/${soloPaymentId}/capture`,
                        {},
                        sellerA.headers
                    )
                    expect(res.status).toEqual(200)
                    expect(await capturesOf(soloPaymentId)).toHaveLength(1)
                })
            })

            describe("what every store shares lists every store's records", () => {
                const seen = (res: { data: unknown }, secrets: string[]) =>
                    secrets.filter((secret) => text(res).includes(secret))

                // MHCH-1C: B sold the variant both stores sell; its line and its offer
                // name B's price, seller and stock.
                it.each([
                    [
                        "a shared product's variants",
                        () =>
                            `/vendor/products/${productId}?fields=id,variants.id,variants.order_items.id,variants.order_items.offer.prices.amount,variants.order_items.offer.seller_id`,
                    ],
                    [
                        "the variant of the store's own order line",
                        () =>
                            `/vendor/orders/${orderA}?fields=id,items.variant.order_items.id,items.variant.order_items.offer.prices.amount`,
                    ],
                    [
                        "the variant list",
                        () =>
                            `/vendor/product-variants?fields=id,order_items.id,order_items.unit_price,order_items.offer.prices.amount`,
                    ],
                    [
                        "a shared product's variants, down to the offer's stock",
                        () =>
                            `/vendor/products/${productId}?fields=id,variants.order_items.id,variants.order_items.offer.inventory_items.location_levels.stocked_quantity`,
                    ],
                    [
                        "the order behind the store's own review",
                        () =>
                            `/vendor/reviews?fields=id,order.items.variant.order_items.id,order.items.variant.order_items.offer.prices.amount`,
                    ],
                    [
                        "the variant of the store's own stock's offers",
                        () =>
                            `/vendor/inventory-items?fields=id,offers.product_variant.order_items.id,offers.product_variant.order_items.offer.prices.amount`,
                    ],
                    [
                        "the store's own stock's variants",
                        () => `/vendor/inventory-items?fields=id,variants.product.variants.order_items.id`,
                    ],
                ])("another store's order lines are refused through %s", async (_name, url) => {
                    const res = await get(url(), sellerA.headers)

                    expect(seen(res, [bSharedLineId, sellerB.sellerId])).toEqual([])
                    expect(amountsIn(res.data)).not.toContain(B_PRICE_ON_SHARED_VARIANT)
                    expect(res.status).toEqual(400)
                })

                // R2-31: B's shipping option, its warehouse and the delivery it made to
                // its buyer's address.
                it.each([
                    [
                        "the shipping option types",
                        () =>
                            `/vendor/shipping-option-types?fields=id,shipping_options.id,shipping_options.name,shipping_options.fulfillments.id,shipping_options.fulfillments.delivery_address.*`,
                    ],
                    [
                        "the shipping option types' prices and warehouses",
                        () =>
                            `/vendor/shipping-option-types?fields=id,shipping_options.prices.amount,shipping_options.service_zone.fulfillment_set.location.name`,
                    ],
                    [
                        "the sales channels",
                        () =>
                            `/vendor/sales-channels?fields=id,stock_locations.name,stock_locations.fulfillment_sets.service_zones.shipping_options.fulfillments.id`,
                    ],
                    [
                        "a shared product's sales channels",
                        () =>
                            `/vendor/products/${productId}?fields=id,sales_channels.stock_locations.name,sales_channels.stock_locations.fulfillment_sets.service_zones.shipping_options.fulfillments.delivery_address.*`,
                    ],
                    [
                        "the sales channel of the store's own order",
                        () =>
                            `/vendor/orders/${orderA}?fields=id,sales_channel.stock_locations.fulfillment_sets.service_zones.shipping_options.fulfillments.id`,
                    ],
                    [
                        "the sales channels of the store's own warehouse",
                        () => `/vendor/stock-locations?fields=id,sales_channels.stock_locations.name`,
                    ],
                    [
                        "the fulfillment providers",
                        () => `/vendor/fulfillment-providers?fields=id,locations.name`,
                    ],
                    [
                        "a sales channel",
                        () =>
                            `/vendor/sales-channels/${salesChannelId}?fields=id,stock_locations.name,stock_locations.fulfillment_sets.service_zones.shipping_options.fulfillments.id,stock_locations.fulfillment_sets.service_zones.shipping_options.fulfillments.delivery_address.*`,
                    ],
                    [
                        "the fulfillment providers of the store's own warehouse",
                        () => `/vendor/stock-locations/${aLocationId}?fields=id,fulfillment_providers.locations.name`,
                    ],
                    [
                        "the type of the store's own shipping option",
                        () =>
                            `/vendor/shipping-options/${aOptionId}?fields=id,type.shipping_options.name,type.shipping_options.fulfillments.id`,
                    ],
                    [
                        "the shipping profiles every store may pick",
                        () =>
                            `/vendor/shipping-profiles?fields=id,shipping_options.name,shipping_options.fulfillments.id,shipping_options.fulfillments.delivery_address.*`,
                    ],
                ])("another store's shipping, warehouses and deliveries are refused through %s", async (_name, url) => {
                    const res = await get(url(), sellerA.headers)

                    expect(seen(res, [bFulfillmentId, "Ship_TraversalB", "Warehouse_TraversalB"])).toEqual([])
                    expect(res.status).toEqual(400)
                })

                it("a product's shipping profile does not list the options of the store whose profile it is", async () => {
                    // The product is A's, so it carries A's shipping profile.
                    const res = await get(
                        `/vendor/products/${productId}?fields=id,shipping_profile.shipping_options.name`,
                        sellerB.headers
                    )

                    expect(text(res)).not.toContain("Ship_TraversalA")
                    expect(res.status).toEqual(400)
                })

                // MHCH-3: the operator refunded B's payment with a reason.
                it("another store's refunds are refused through the refund reasons", async () => {
                    const res = await get(
                        `/vendor/refund-reasons?fields=id,refunds.id,refunds.amount,refunds.note,refunds.payment.id,refunds.payment.payment_collection_id`,
                        sellerA.headers
                    )

                    expect(seen(res, [B_REFUND_NOTE, bOnlyPaymentId, bOnlyCollectionId])).toEqual([])
                    expect(res.status).toEqual(400)
                })

                it("another store's refunds are refused through the reason of the store's own refund", async () => {
                    const res = await get(
                        `/vendor/orders/${aRefundedOrderId}?fields=id,payment_collections.payments.refunds.refund_reason.refunds.note`,
                        sellerA.headers
                    )

                    expect(seen(res, [B_REFUND_NOTE])).toEqual([])
                    expect(res.status).toEqual(400)
                })

                it.each([
                    [
                        "the payment providers",
                        () => `/vendor/payments/payment-providers?fields=id,payment_collections.id`,
                    ],
                    [
                        "a region's payment providers",
                        () => `/vendor/regions?fields=id,payment_providers.payment_collections.id`,
                    ],
                ])("every store's payment collections are refused through %s", async (_name, url) => {
                    const res = await get(url(), sellerA.headers)

                    expect(seen(res, [bOnlyCollectionId])).toEqual([])
                    expect(res.status).toEqual(400)
                })

                // R2-31: B's edit request on the product both stores sell, a review
                // of B's product by B's buyer and the shared buyer's review of B.
                it.each([
                    [
                        "a shared product's edit requests",
                        () =>
                            `/vendor/products/${productId}?fields=id,changes.id,changes.internal_note,changes.created_by`,
                        () => [bChangeId, B_CHANGE_NOTE],
                    ],
                    [
                        "a shared product's reviews",
                        () => `/vendor/products/${productId}?fields=id,reviews.id,reviews.customer_note`,
                        () => [B_PRODUCT_REVIEW],
                    ],
                    [
                        "a shared buyer's reviews",
                        () => `/vendor/customers/${customerId}?fields=id,reviews.id,reviews.customer_note`,
                        () => [B_STORE_REVIEW],
                    ],
                ])("another store's records are refused through %s", async (_name, url, secrets) => {
                    const res = await get(url(), sellerA.headers)

                    expect(seen(res, secrets())).toEqual([])
                    expect(res.status).toEqual(400)
                })

                it("the operator's accounts are refused through a seat's role", async () => {
                    const res = await get(
                        `/vendor/members/me?fields=id,rbac_role.users.email`,
                        sellerA.headers
                    )

                    expect(text(res)).not.toContain("admin@medusa.js")
                    expect(res.status).toEqual(400)
                })

                // The guard reads only the request: a route's own defaults must not go there.
                it.each([
                    ["/vendor/products/:id", () => `/vendor/products/${productId}`],
                    ["/vendor/product-variants", () => `/vendor/product-variants`],
                    ["/vendor/shipping-option-types", () => `/vendor/shipping-option-types`],
                    ["/vendor/sales-channels", () => `/vendor/sales-channels`],
                    ["/vendor/refund-reasons", () => `/vendor/refund-reasons`],
                    ["/vendor/fulfillment-providers", () => `/vendor/fulfillment-providers`],
                    ["/vendor/payments/payment-providers", () => `/vendor/payments/payment-providers`],
                    ["/vendor/regions", () => `/vendor/regions`],
                    ["/vendor/shipping-profiles", () => `/vendor/shipping-profiles`],
                    ["/vendor/customers/:id", () => `/vendor/customers/${customerId}`],
                ])("a plain read of %s names none of another store's sales, deliveries, refunds or reviews", async (_name, url) => {
                    const res = await get(url(), sellerA.headers)

                    expect(res.status).toEqual(200)
                    expect(
                        seen(res, [
                            bSharedLineId,
                            bFulfillmentId,
                            "Ship_TraversalB",
                            "Warehouse_TraversalB",
                            B_REFUND_NOTE,
                            bOnlyPaymentId,
                            B_CHANGE_NOTE,
                            B_PRODUCT_REVIEW,
                            B_STORE_REVIEW,
                        ])
                    ).toEqual([])
                    expect(amountsIn(res.data)).not.toContain(B_PRICE_ON_SHARED_VARIANT)
                })

                it("a store still reads its own deliveries, warehouses and refunds", async () => {
                    const order = await get(
                        `/vendor/orders/${bOnlyOrderId}?fields=${PANEL_ORDER_FIELDS}`,
                        sellerB.headers
                    )
                    expect(order.status).toEqual(200)
                    expect(order.data.order.fulfillments.map((f: { id: string }) => f.id)).toEqual([
                        bFulfillmentId,
                    ])

                    // pages/settings/locations/constants.ts
                    const locations = await get(
                        `/vendor/stock-locations?fields=${LOCATION_LIST_FIELDS}`,
                        sellerB.headers
                    )
                    expect(locations.status).toEqual(200)
                    expect(text(locations)).toContain("Ship_TraversalB")
                    expect(text(locations)).not.toContain("Ship_TraversalA")

                    const payment = await get(
                        `/vendor/payments/${bOnlyPaymentId}?fields=id,refunds.amount,refunds.note,refunds.refund_reason.label`,
                        sellerB.headers
                    )
                    expect(payment.status).toEqual(200)
                    expect(payment.data.payment.refunds.map((r: { note: string }) => r.note)).toEqual([
                        B_REFUND_NOTE,
                    ])
                })

                it("no path a vendor read can walk steps from what stores share into a store's, a buyer's or the operator's records", () => {
                    const graph = relationGraph()

                    expect(graph.ProductVariant?.order_items).toEqual("OrderLineItem")
                    expect(graph.ShippingOptionType?.shipping_options).toEqual("ShippingOption")
                    expect(crossings(graph, 5)).toEqual([])
                })

                // The walk above takes a product for what stores share; a draft is one store's.
                it("no path a vendor read can walk steps from what products share into another product's records", () => {
                    const graph = relationGraph()
                    // The product module's joiner schema (@medusajs/product dist/schema)
                    // lacks the option pivot the 2.16 models added, which query.graph
                    // still resolves.
                    graph.Product.product_options = "ProductProductOption"
                    graph.ProductOptionValue.product_options = "ProductProductOption"
                    graph.ProductProductOption = {
                        product: "Product",
                        product_option: "ProductOption",
                        values: "ProductOptionValue",
                    }

                    // an operator's variant axis is one option, and its values list every product's variants
                    expect(graph.ProductOption?.products).toEqual("Product")
                    expect(graph.ProductOptionValue?.variants).toEqual("ProductVariant")
                    expect(productCrossings(graph, 5)).toEqual([])
                })

                // A product is shared, but a draft is one store's: the walk above cannot see that.
                it("a shared record's products are refused at its root, except where the handler keeps the store's", () => {
                    const graph = relationGraph()
                    // keepAccessibleProducts and wrapCollectionsWithProducts
                    const trimmed = ["/vendor/product-categories/x", "/vendor/collections/x"]
                    const listing = ROOTS.filter(
                        ([, entity, reach]) => reach !== "own" && graph[entity]?.products === "Product"
                    ).map(([route]) => route)

                    expect(listing).toEqual(
                        expect.arrayContaining([...trimmed, "/vendor/product-tags/x", "/vendor/product-types/x"])
                    )
                    expect(
                        listing.filter(
                            (route) =>
                                !trimmed.includes(route) &&
                                vendorFieldRefusal(route, "GET", ["products.id"]) === undefined
                        )
                    ).toEqual([])
                })
            })

            describe("a category, a tag, a type or a collection lists every store's products", () => {
                const draftShown = (res: { data: unknown }) =>
                    [B_DRAFT_TITLE, bDraftId].filter((secret) => text(res).includes(secret))

                it.each([
                    [
                        "a category's subcategories",
                        () => `/vendor/product-categories/${sharedCategoryId}?fields=id,category_children.products.title`,
                    ],
                    ["the categories' parents", () => `/vendor/product-categories?fields=id,parent_category.products.title`],
                    ["a tag", () => `/vendor/product-tags/${tagId}?fields=id,products.title,products.status`],
                    ["the tags", () => `/vendor/product-tags?fields=id,products.title`],
                    ["a type", () => `/vendor/product-types/${typeId}?fields=id,products.title,products.status`],
                    ["a product's categories", () => `/vendor/products/${productId}?fields=id,categories.products.title`],
                    ["a product's collection", () => `/vendor/products/${productId}?fields=id,collection.products.title`],
                    ["a product's tags", () => `/vendor/products/${productId}?fields=id,tags.products.status`],
                    ["a product's type", () => `/vendor/products/${productId}?fields=id,type.products.title`],
                ])("another store's draft is refused through %s", async (_name, url) => {
                    const res = await get(url(), sellerA.headers)

                    expect(draftShown(res)).toEqual([])
                    expect(res.status).toEqual(400)
                })

                it.each([
                    ["a collection", () => `/vendor/collections/${collectionId}/products`],
                    ["a category", () => `/vendor/product-categories/${sharedCategoryId}/products`],
                ])("the answer to a change of %s's products does not list another store's draft", async (_name, url) => {
                    const res = await post(
                        `${url()}?fields=id,products.title,products.status`,
                        { add: [], remove: [] },
                        sellerA.headers
                    )

                    expect(draftShown(res)).toEqual([])
                    expect(res.status).toEqual(400)
                })

                // The guard reads only the request: these routes' defaults must list no products.
                it.each([
                    ["/vendor/product-categories", () => `/vendor/product-categories`],
                    ["/vendor/product-categories/:id", () => `/vendor/product-categories/${sharedCategoryId}`],
                    ["/vendor/product-tags", () => `/vendor/product-tags`],
                    ["/vendor/product-tags/:id", () => `/vendor/product-tags/${tagId}`],
                    ["/vendor/product-types", () => `/vendor/product-types`],
                    ["/vendor/product-types/:id", () => `/vendor/product-types/${typeId}`],
                    ["/vendor/collections", () => `/vendor/collections`],
                    ["/vendor/collections/:id", () => `/vendor/collections/${collectionId}`],
                ])("a plain read of %s lists no other store's draft", async (_name, url) => {
                    const res = await get(url(), sellerA.headers)

                    expect(res.status).toEqual(200)
                    expect(draftShown(res)).toEqual([])
                })

                it.each([
                    ["a collection", () => `/vendor/collections/${collectionId}/products`],
                    ["a category", () => `/vendor/product-categories/${sharedCategoryId}/products`],
                ])("the plain answer to a change of %s's products lists no other store's draft", async (_name, url) => {
                    const res = await post(url(), { add: [], remove: [] }, sellerA.headers)

                    expect(res.status).toEqual(200)
                    expect(draftShown(res)).toEqual([])
                })

                it.each([
                    // pages/categories/[id]/products/index.tsx
                    ["the category page's own request", () => `/vendor/product-categories/${sharedCategoryId}?fields=*products`],
                    ["a product's title", () => `/vendor/product-categories/${sharedCategoryId}?fields=id,products.title`],
                    ["the bare relation name", () => `/vendor/product-categories/${sharedCategoryId}?fields=id,name,products`],
                    ["the category list", () => `/vendor/product-categories?fields=id,products.id,products.title`],
                ])("a category lists only the products the store may reach, through %s", async (_name, url) => {
                    const res = await get(url(), sellerA.headers)

                    expect(res.status).toEqual(200)
                    expect(draftShown(res)).toEqual([])
                })

                it("the category page still lists each store's own products", async () => {
                    const productsOf = async (headers: unknown) => {
                        const res = await get(
                            `/vendor/product-categories/${sharedCategoryId}?fields=*products`,
                            headers
                        )
                        expect(res.status).toEqual(200)
                        return res.data.product_category.products.map((p: { id: string }) => p.id).sort()
                    }

                    expect(await productsOf(sellerA.headers)).toEqual([productId])
                    expect(await productsOf(sellerB.headers)).toEqual([productId, bDraftId].sort())
                })

                // Medusa 2.18's tree builder (@medusajs/product dist/repositories/
                // product-category.js, buildProductCategoriesWithTree) loads every
                // subcategory and parent with the listed categories' relations,
                // `products` included, and nests them under `category_children` and
                // `parent_category`.
                it.each([
                    ["the subcategories", () => `/vendor/product-categories?include_descendants_tree=true&fields=%2Bproducts.title`],
                    // the panel's own tree request (category-list-data-table.tsx) and *products
                    [
                        "the panel's tree",
                        () =>
                            `/vendor/product-categories?include_descendants_tree=true&parent_category_id=null&fields=id,name,category_children,handle,is_internal,is_active,*products&limit=20&offset=0`,
                    ],
                    [
                        "every category's subcategories",
                        () =>
                            `/vendor/product-categories?include_descendants_tree=true&fields=id,name,category_children,handle,is_internal,is_active,*products`,
                    ],
                    [
                        "the subcategories asked for by name",
                        () => `/vendor/product-categories?include_descendants_tree=true&fields=id,*category_children,products.title`,
                    ],
                    [
                        "the parents",
                        () =>
                            `/vendor/product-categories?include_ancestors_tree=true&id=${childCategoryId}&fields=id,name,parent_category,*products`,
                    ],
                    [
                        "the parents asked for by name",
                        () =>
                            `/vendor/product-categories?include_ancestors_tree=true&id=${childCategoryId}&fields=id,*parent_category,products.title`,
                    ],
                    ["the search's parents", () => `/vendor/product-categories?include_ancestors_tree=true&q=Traversal&fields=%2Bproducts.title`],
                    // GET /vendor/product-categories/:id reads no tree flag today
                    [
                        "a category's subcategories",
                        () =>
                            `/vendor/product-categories/${sharedCategoryId}?include_descendants_tree=true&fields=%2Bproducts.title`,
                    ],
                    [
                        "a category's parents",
                        () =>
                            `/vendor/product-categories/${childCategoryId}?include_ancestors_tree=true&fields=id,name,parent_category,*products`,
                    ],
                ])("a category tree lists only the products the store may reach, through %s", async (_name, url) => {
                    const res = await get(url(), sellerA.headers)

                    expect(draftShown(res)).toEqual([])
                    expect(res.status).toEqual(200)
                })

                it("a category tree still lists each store's own products, and the panel's tree requests still load", async () => {
                    type Node = { id: string; products?: { id: string }[]; category_children?: Node[] }
                    const treeOf = async (headers: unknown) => {
                        const res = await get(
                            `/vendor/product-categories?include_descendants_tree=true&parent_category_id=null&fields=id,name,category_children,*products&limit=200`,
                            headers
                        )
                        expect(res.status).toEqual(200)
                        const shared = (res.data.product_categories as Node[]).find(
                            (category) => category.id === sharedCategoryId
                        )!
                        const child = shared.category_children!.find((category) => category.id === childCategoryId)!
                        const ids = (node: Node) => (node.products ?? []).map((product) => product.id).sort()
                        return { shared: ids(shared), child: ids(child) }
                    }

                    expect(await treeOf(sellerA.headers)).toEqual({ shared: [productId], child: [] })
                    expect(await treeOf(sellerB.headers)).toEqual({
                        shared: [productId, bDraftId].sort(),
                        child: [bDraftId],
                    })

                    for (const url of [
                        // pages/categories/_components/category-list-table/category-list-data-table.tsx
                        `/vendor/product-categories?include_descendants_tree=true&parent_category_id=null&fields=id,name,category_children,handle,is_internal,is_active&limit=20&offset=0`,
                        `/vendor/product-categories?include_ancestors_tree=true&q=Traversal&fields=id,name,handle,is_active,is_internal,parent_category&limit=20&offset=0`,
                        // pages/categories/[id]/organize/organize-category-form/organize-category-form.tsx
                        `/vendor/product-categories?fields=id,name,parent_category_id,rank,*category_children&parent_category_id=null&include_descendants_tree=true&limit=9999`,
                        // pages/products/common/components/category-combobox
                        `/vendor/product-categories?parent_category_id=null&include_descendants_tree=true`,
                    ]) {
                        const res = await get(url, sellerA.headers)
                        expect([url, res.status]).toEqual([url, 200])
                        expect(draftShown(res)).toEqual([])
                    }
                })

                it("a collection lists only the store's own products", async () => {
                    for (const url of [
                        `/vendor/collections/${collectionId}?fields=id,*products`,
                        `/vendor/collections?fields=id,*products`,
                    ]) {
                        const res = await get(url, sellerA.headers)

                        expect(res.status).toEqual(200)
                        expect(draftShown(res)).toEqual([])
                        expect(text(res)).toContain(productId)
                    }
                })

                it("an order list that asks for a variant's prices without the line's offer gets none", async () => {
                    const res = await get(
                        `/vendor/orders?fields=id,items.id,items.variant.prices.amount`,
                        sellerA.headers
                    )

                    expect(res.status).toEqual(200)
                    const lines = res.data.orders.flatMap(
                        (order: { items?: { variant?: { prices?: unknown[] } }[] }) => order.items ?? []
                    )
                    expect(lines.length).toBeGreaterThan(0)
                    expect(lines.flatMap((line: { variant?: { prices?: unknown[] } }) => line.variant?.prices ?? [])).toEqual([])
                    expect(amountsIn(res.data)).not.toContain(B_PRICE_ON_SHARED_VARIANT)
                })
            })

            // An operator's variant axis attribute is one product option that every
            // product on the axis shares, so its values' variants are every store's.
            describe("an operator's variant axis lists every store's variants on it", () => {
                const axisDraftShown = (res: { data: unknown }) =>
                    [B_AXIS_DRAFT_TITLE, B_AXIS_VARIANT_TITLE, bAxisDraftId, bAxisVariantId].filter((secret) =>
                        text(res).includes(secret)
                    )

                it.each([
                    // review r3 (H2), live on core .44, and the five chains it named
                    [
                        "an option's values",
                        () =>
                            `/vendor/products/${aAxisProductId}?fields=id,options.values.variants.product_id,options.values.variants.title`,
                    ],
                    ["an option's values, every field", () => `/vendor/products/${aAxisProductId}?fields=id,options.values.variants.*`],
                    [
                        "an option's values, down to their stock",
                        () =>
                            `/vendor/products/${aAxisProductId}?fields=id,options.values.variants.inventory_items.inventory.location_levels.*`,
                    ],
                    [
                        "a variant's option",
                        () => `/vendor/products/${aAxisProductId}?fields=id,variants.options.option.values.variants.title`,
                    ],
                    ["the variant list's option", () => `/vendor/product-variants?fields=id,options.option.values.variants.title`],
                    [
                        "an offer's variant",
                        () => `/vendor/offers/${sellerA.offer.id}?fields=id,variant.options.option.values.variants.title`,
                    ],
                    // a variant's `options` are its option values
                    [
                        "a variant's option values",
                        () =>
                            `/vendor/products/${aAxisProductId}?fields=id,variants.options.variants.title,variants.options.variants.product_id`,
                    ],
                    ["the variant list's option values", () => `/vendor/product-variants?fields=id,options.variants.title,options.variants.product_id`],
                    ["a product's variants' option values", () => `/vendor/products/${aAxisProductId}/variants?fields=id,options.variants.title`],
                    [
                        "the offer's variant's option values",
                        () => `/vendor/offers/${sellerA.offer.id}?fields=id,product_variant.options.variants.title`,
                    ],
                    // an option value also lists the product of every product on it
                    [
                        "the products on an option value",
                        () =>
                            `/vendor/products/${aAxisProductId}?fields=id,options.values.product_options.product_id,options.values.product_options.product.title`,
                    ],
                    [
                        "a product's own option values",
                        () => `/vendor/products/${aAxisProductId}?fields=id,product_options.values.variants.title`,
                    ],
                    // the attribute mirrors its option and each value's option value
                    ["an attribute's option", () => `/vendor/product-attributes/${axisAttributeId}?fields=id,product_option.values.variants.title`],
                    [
                        "an attribute value's option value",
                        () => `/vendor/product-attributes/${axisAttributeId}?fields=id,values.product_option_value.variants.title`,
                    ],
                    ["a sort key", () => `/vendor/products?fields=id&order=options.values.variants.title`],
                ])("another store's draft is refused through %s", async (_name, url) => {
                    const res = await get(url(), sellerA.headers)

                    expect(axisDraftShown(res)).toEqual([])
                    expect(res.status).toEqual(400)
                })

                it("the panels' product and variant pages still load on a product on the axis", async () => {
                    for (const url of [
                        // pages/products/common/constants.ts
                        `/vendor/products/${aAxisProductId}?fields=${encodeURIComponent(PRODUCT_DETAIL_FIELDS)}`,
                        // pages/product-variants/product-variant-detail/loader.ts
                        `/vendor/products/${aAxisProductId}/variants/${aAxisVariantId}?fields=${encodeURIComponent(
                            "+options.id,+options.value,+options.option.id,+options.option.title,+thumbnail,+images.id,+images.url,+images.rank,+images.variants.id,+product.images.id,+product.images.url,+product.images.rank,+product.images.variants.id"
                        )}`,
                        // pages/products/[id]/_components/product-variant-section/product-variant-section.tsx
                        `/vendor/products/${aAxisProductId}/variants?fields=title,sku,created_at,updated_at,*options,*options.option&order=variant_rank`,
                        // hooks/table/query/use-product-variants-table-query.tsx
                        `/vendor/product-variants?fields=*options,*inventory_items,*inventory_items.inventory,*inventory_items.inventory.location_levels`,
                    ]) {
                        const res = await get(url, sellerA.headers)
                        expect([url, res.status]).toEqual([url, 200])
                        expect(axisDraftShown(res)).toEqual([])
                    }
                })
            })

            // The host keeps a store's bank details out of the store API with its own
            // allowlist (public-fields.ts, PUBLIC_SELLER); the fork must not rely on it.
            describe("a storefront request that names a store's bank details", () => {
                const storeHeaders = async () =>
                    generateStoreHeaders({ publishableKey: await generatePublishableKey(appContainer) })

                it.each([
                    ["a product's stores", () => `/store/products?fields=id,sellers.id,sellers.payment_details.*`],
                    ["a marked field", () => `/store/products?fields=id,%2Bsellers.payment_details.iban`],
                    ["a starred relation", () => `/store/products?fields=id,*sellers.payment_details`],
                    ["a product", () => `/store/products/${productId}?fields=id,sellers.payment_details.iban`],
                    ["an offer's store", () => `/store/offers?fields=id,seller.payment_details.*`],
                    ["a sort key", () => `/store/products?order=sellers.payment_details.iban`],
                ])("is refused through %s", async (_name, url) => {
                    const res = await get(url(), await storeHeaders())

                    expect(text(res)).not.toContain(B_IBAN)
                    expect(text(res)).not.toContain(A_IBAN)
                    expect(res.status).toEqual(400)
                })

                it("the storefront's own requests still answer, and a starred store carries no bank details", async () => {
                    // stock is counted in the one sales channel of the key (store/offers/helpers.ts)
                    const key = await generatePublishableKey(appContainer)
                    await appContainer.resolve(ContainerRegistrationKeys.LINK).create({
                        [Modules.API_KEY]: { publishable_key_id: key.id },
                        [Modules.SALES_CHANNEL]: { sales_channel_id: salesChannelId },
                    })
                    const headers = generateStoreHeaders({ publishableKey: key })
                    // storefront 15107ae, src/lib/data/products.ts OFFER_QUERY_FIELDS
                    const offerFields =
                        "id,product_id,variant_id,seller.id,seller.name,seller.handle,seller.logo," +
                        "product_variant.price_set.id,calculated_price,inventory_quantity,in_stock," +
                        "prices.id,prices.amount,prices.currency_code,prices.min_quantity,prices.max_quantity," +
                        "metadata,inventory_item_link.required_quantity," +
                        "inventory_item_link.inventory_item.location_levels.location_id," +
                        "inventory_item_link.inventory_item.location_levels.stocked_quantity"
                    for (const url of [
                        `/store/offers?product_id=${productId}&region_id=${regionId}&limit=100&fields=${offerFields}`,
                        // src/lib/data/quotes.ts
                        `/store/offers?id=${sellerA.offer.id}&limit=1&fields=id,product_id,seller.id,seller.name,metadata`,
                        // src/lib/data/categories.ts
                        `/store/product-categories?fields=id,handle,name,rank,metadata,parent_category_id,description,updated_at,*category_children,*media_images&include_descendants_tree=true&include_ancestors_tree=true&limit=100`,
                        `/store/product-categories?fields=*category_children&include_descendants_tree=true`,
                        `/store/products?limit=100&fields=id,handle,created_at,updated_at,categories.id`,
                        `/store/products/${productId}`,
                        `/store/products?fields=id,handle,title,*sellers`,
                        `/store/offers?fields=id,*seller`,
                    ]) {
                        const res = await get(url, headers)
                        expect([url, res.status]).toEqual([url, 200])
                        expect(text(res)).not.toContain(B_IBAN)
                        expect(text(res)).not.toContain(A_IBAN)
                    }
                })
            })

            // Medusa 2.18's normalizeQuery turns the key `__proto__.fields` into the
            // prototype of the query the route reads `fields` and `order` from, so a
            // guard of `req.query.fields` never sees the list (medusajs/medusa#17712).
            describe("a field list or sort key spelled as a query key", () => {
                const secrets = () => [
                    B_IBAN,
                    inviteToken,
                    sellerB.sellerId,
                    bSharedLineId,
                    B_REFUND_NOTE,
                    bOnlyPaymentId,
                    bOnlyCollectionId,
                    "Ship_TraversalB",
                    "Warehouse_TraversalB",
                    bFulfillmentId,
                    B_DRAFT_TITLE,
                    bDraftId,
                    orderB,
                    cartId,
                ]

                it.each([
                    ["a shared product's stores", "GET", () => `/vendor/products/${productId}?__proto__.fields=id,sellers.id,sellers.payment_details.*,sellers.member_invites.token`],
                    ["the store's own record", "GET", () => `/vendor/sellers/me?__proto__.fields=id,products.id,products.sellers.payment_details.*,products.sellers.member_invites.token`],
                    ["a shared variant's sales", "GET", () => `/vendor/products/${productId}?__proto__.fields=id,variants.order_items.id,variants.order_items.offer.prices.amount,variants.order_items.offer.seller_id`],
                    ["the variant list's sales", "GET", () => `/vendor/product-variants?__proto__.fields=id,order_items.id,order_items.unit_price`],
                    ["the refund reasons' refunds", "GET", () => `/vendor/refund-reasons?__proto__.fields=id,refunds.id,refunds.note,refunds.payment.id,refunds.payment.payment_collection_id`],
                    ["the shipping option types' deliveries", "GET", () => `/vendor/shipping-option-types?__proto__.fields=id,shipping_options.id,shipping_options.name,shipping_options.fulfillments.id,shipping_options.fulfillments.delivery_address.*`],
                    ["the sales channels' warehouses", "GET", () => `/vendor/sales-channels?__proto__.fields=id,stock_locations.id,stock_locations.name,stock_locations.fulfillment_sets.service_zones.shipping_options.fulfillments.delivery_address.*`],
                    ["a tag's products", "GET", () => `/vendor/product-tags/${tagId}?__proto__.fields=id,products.id,products.title,products.status`],
                    ["the payment providers' collections", "GET", () => `/vendor/payments/payment-providers?__proto__.fields=id,payment_collections.id`],
                    ["the buyer of the store's own order", "GET", () => `/vendor/orders/${orderA}?__proto__.fields=id,customer.orders.id,items.variant.order_items.id`],
                    ["a shared buyer", "GET", () => `/vendor/customers/${customerId}?__proto__.fields=id,sellers.id,sellers.payment_details.*,orders.id`],
                    ["an offer's cart lines", "GET", () => `/vendor/offers/${sellerA.offer.id}?__proto__.fields=id,line_items.id,line_items.cart_id,line_item_link.line_item.cart_id`],
                    ["an order's cart", "GET", () => `/vendor/orders/${orderA}?__proto__.fields=id,cart.id,order_group.cart_id`],
                    ["a shared variant's prices", "GET", () => `/vendor/products/${productId}?__proto__.fields=id,variants.prices.amount`],
                    ["the answer to a change of a category's products", "POST", () => `/vendor/product-categories/${sharedCategoryId}/products?__proto__.fields=id,products.id,products.title,products.status`],
                    ["a sort key", "GET", () => `/vendor/customers?__proto__.order=sellers.payment_details.iban`],
                    ["an encoded key", "GET", () => `/vendor/products/${productId}?%5F%5Fproto%5F%5F.fields=id,sellers.payment_details.*`],
                    ["an encoded dot", "GET", () => `/vendor/products/${productId}?__proto__%2Efields=id,sellers.payment_details.*`],
                    ["a key beside the store's own fields", "GET", () => `/vendor/products/${productId}?fields=id&__proto__.fields=id,sellers.payment_details.*`],
                ])("is refused through %s", async (_name, method, url) => {
                    const res =
                        method === "POST"
                            ? await post(url(), { add: [], remove: [] }, sellerA.headers)
                            : await get(url(), sellerA.headers)

                    expect(secrets().filter((secret) => text(res).includes(secret))).toEqual([])
                    expect(amountsIn(res.data)).not.toContain(B_PRICE_ON_SHARED_VARIANT)
                    expect(res.status).toEqual(400)
                })
            })

            // The handlers trim these from their answer, not from the SQL `ORDER BY`:
            // as a sort key each would order the store's rows by the rows it hides.
            describe("a sort key through what a handler trims from its answer", () => {
                it.each([
                    ["a buyer's customer groups", () => `/vendor/customers?fields=id,email&order=groups.name`],
                    ["the members of a buyer's customer groups", () => `/vendor/customers?fields=id&order=groups.customers.email`],
                    ["a category's products", () => `/vendor/product-categories?fields=id,name&order=products.title&limit=50`],
                    ["a category's products, descending", () => `/vendor/product-categories?fields=id,name&order=-products.title&limit=50`],
                    ["a collection's products", () => `/vendor/collections?fields=id,title&order=products.title`],
                    ["an order line's variant prices", () => `/vendor/orders?fields=id&order=items.variant.prices.amount`],
                ])("is refused through %s", async (_name, url) => {
                    const res = await get(url(), sellerA.headers)

                    expect(res.status).toEqual(400)
                })

                it("the panels' own sort keys still sort", async () => {
                    for (const url of [
                        `/vendor/customers?order=-created_at`,
                        `/vendor/customers?order=email`,
                        `/vendor/orders?fields=id,display_id&order=-display_id`,
                    ]) {
                        expect((await get(url, sellerA.headers)).status).toEqual(200)
                    }
                })
            })

            describe("a buyer's customer groups asked for without their own fields", () => {
                it.each([
                    ["the customer list", () => `/vendor/customers?fields=id,groups.customers.email`],
                    ["a shared buyer", () => `/vendor/customers/${customerId}?fields=id,groups.customers.email`],
                ])("answer %s with none of another store's groups", async (_name, url) => {
                    const res = await get(url(), sellerA.headers)

                    expect(res.status).toEqual(200)
                    expect(text(res)).not.toContain(B_ONLY_EMAIL)
                })
            })

            describe("a field path through Object.prototype", () => {
                // Medusa 2.18 builds a query from a path's segments with
                // `acc[segment] ??= {}`, so `__proto__.x` lands on Object.prototype
                // and every later query of every user fails until a restart.
                it.each([
                    ["a vendor read", "/vendor/products?fields=id,__proto__.polluted"],
                    ["a vendor read, through the constructor", "/vendor/products?fields=id,constructor.prototype.polluted"],
                    ["a store read", "/store/products?fields=id,__proto__.polluted"],
                    ["an admin read", "/admin/products?fields=id,__proto__.polluted"],
                    // the same field list spelled as the query key `__proto__.fields`
                    ["a vendor read spelled as a query key", "/vendor/products?__proto__.fields=id,__proto__.polluted"],
                    ["a store read spelled as a query key", "/store/products?__proto__.fields=id,__proto__.polluted"],
                    ["a store read spelled as an encoded query key", "/store/products?%5F%5Fproto%5F%5F.fields=id,__proto__.polluted"],
                    ["a store read through the constructor, spelled as a query key", "/store/products?__proto__.fields=id,constructor.prototype.polluted"],
                    ["a store sort key spelled as a query key", "/store/products?__proto__.order=__proto__.polluted"],
                    ["an admin read spelled as a query key", "/admin/products?__proto__.fields=id,__proto__.polluted"],
                ])("is refused on %s, and the server keeps answering", async (_, url) => {
                    const headers = url.startsWith("/vendor")
                        ? sellerA.headers
                        : url.startsWith("/admin")
                          ? adminHeaders
                          : generateStoreHeaders({
                                publishableKey: await generatePublishableKey(appContainer),
                            })
                    const before = new Set(Object.getOwnPropertyNames(Object.prototype))
                    const added = () =>
                        Object.getOwnPropertyNames(Object.prototype).filter((key) => !before.has(key))
                    const proto = Object.prototype as unknown as Record<string, unknown>

                    // The app shares this process: a red run must not break the tests after it.
                    const { res, polluted, next } = await (async () => {
                        const res = await get(url, headers)
                        const polluted = added()
                        const next = await get(`/vendor/products?fields=id&limit=1`, sellerA.headers)
                        return { res, polluted, next }
                    })().finally(() => added().forEach((key) => delete proto[key]))

                    expect(polluted).toEqual([])
                    expect(res.status).toEqual(400)
                    expect(next.status).toEqual(200)
                })

                // The host's MQH vector: 2.18's authenticate() reads `allowUnauthenticated`
                // from a plain object, so the flag on Object.prototype lets anyone in.
                it.each([
                    ["its field list", (cart: string) => `/store/carts/${cart}?fields=__proto__.allowUnauthenticated.id`],
                    ["its field list spelled as a query key", (cart: string) => `/store/carts/${cart}?__proto__.fields=__proto__.allowUnauthenticated.id`],
                ])("a cart read through %s is refused, and requests without credentials are still refused", async (_, url) => {
                    const headers = generateStoreHeaders({
                        publishableKey: await generatePublishableKey(appContainer),
                    })
                    const before = new Set(Object.getOwnPropertyNames(Object.prototype))
                    const added = () =>
                        Object.getOwnPropertyNames(Object.prototype).filter((key) => !before.has(key))
                    const proto = Object.prototype as unknown as Record<string, unknown>

                    const { res, polluted, anonymous } = await (async () => {
                        const res = await get(url(cartId), headers)
                        const polluted = added()
                        const anonymous = [
                            (await get(`/admin/users`, {})).status,
                            (await get(`/vendor/products?fields=id&limit=1`, {})).status,
                        ]
                        return { res, polluted, anonymous }
                    })().finally(() => added().forEach((key) => delete proto[key]))

                    expect({ polluted, status: res.status, anonymous }).toEqual({
                        polluted: [],
                        status: 400,
                        anonymous: [401, 401],
                    })
                })
            })
        })
    },
})
