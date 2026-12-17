import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createCartCreditLinesWorkflow } from "@medusajs/medusa/core-flows"
import { MercurModules, SellerStatus } from "@mercurjs/types"

import { createVendorProduct } from "./create-product"
import { createSellerUser } from "./create-seller-user"
import { createShippingProfile } from "./create-shipping-profile"

let prerequisiteCounter = 0

export const approveSeller = async (
    container: MedusaContainer,
    sellerId: string
) => {
    const sellerModule: any = container.resolve(MercurModules.SELLER)
    await sellerModule.updateSellers({
        id: sellerId,
        status: SellerStatus.OPEN,
    })
}

export const seedSellerOfferWithShipping = async (opts: {
    container: MedusaContainer
    api: any
    salesChannelId: string
    email: string
    name: string
    stocked: number
    offerPrice: number
    currencyCode?: string
    /** A product with these variants and one offer on each, instead of one. */
    variantTitles?: string[]
}) => {
    const { container, api, salesChannelId } = opts
    const currencyCode = opts.currencyCode ?? "usd"

    const result = await createSellerUser(container, {
        email: opts.email,
        name: opts.name,
    })
    await approveSeller(container, (result.seller as any).id)
    const headers = result.headers
    const tag = `_${opts.name}_${Date.now()}_${++prerequisiteCounter}`

    const stockLocation = (
        await api.post(`/vendor/stock-locations`, { name: `Warehouse${tag}` }, headers)
    ).data.stock_location

    await api.post(
        `/vendor/stock-locations/${stockLocation.id}/fulfillment-sets`,
        { name: `FS${tag}`, type: "shipping" },
        headers
    )
    const fulfillmentSet = (
        await api.get(
            `/vendor/stock-locations/${stockLocation.id}?fields=*fulfillment_sets`,
            headers
        )
    ).data.stock_location.fulfillment_sets[0]
    const serviceZone = (
        await api.post(
            `/vendor/fulfillment-sets/${fulfillmentSet.id}/service-zones`,
            {
                name: `SZ${tag}`,
                geo_zones: [{ type: "country", country_code: "us" }],
            },
            headers
        )
    ).data.fulfillment_set.service_zones.find((z: any) => z.name === `SZ${tag}`)
    const shippingProfile = await createShippingProfile(container, {
        name: `SP${tag}`,
    })

    await api.post(
        `/vendor/stock-locations/${stockLocation.id}/fulfillment-providers`,
        { add: ["manual_manual"] },
        headers
    )
    await api.post(
        `/vendor/stock-locations/${stockLocation.id}/sales-channels`,
        { add: [salesChannelId] },
        headers
    )
    await api.post(
        `/vendor/shipping-options`,
        {
            name: `Ship${tag}`,
            service_zone_id: serviceZone.id,
            shipping_profile_id: shippingProfile.id,
            provider_id: "manual_manual",
            price_type: "flat",
            type: {
                label: "Standard",
                description: "Standard",
                code: "standard",
            },
            prices: [{ currency_code: currencyCode, amount: 500 }],
            rules: [
                {
                    attribute: "enabled_in_store",
                    value: "true",
                    operator: "eq",
                },
            ],
        },
        headers
    )

    const product = await createVendorProduct(api, headers, {
        title: `Prod${tag}`,
        sku: `V${tag}`,
        ...(opts.variantTitles && {
            attributes: [
                {
                    title: "Edition",
                    type: "multi_select" as const,
                    values: opts.variantTitles,
                    is_variant_axis: true,
                },
            ],
            variants: opts.variantTitles.map((title) => ({
                title,
                sku: `V${tag}_${title}`,
                options: { Edition: title },
            })),
        }),
    })

    await api.post(
        `/vendor/sales-channels/${salesChannelId}/products`,
        { add: [product.id] },
        headers
    )

    const offers: any[] = []
    for (const [index, variant] of (opts.variantTitles
        ? product.variants
        : [product.variants[0]]
    ).entries()) {
        const suffix = index ? `${tag}_${index}` : tag
        const { data } = await api.post(
            `/vendor/offers`,
            {
                sku: `OF${suffix}`,
                variant_id: variant.id,
                shipping_profile_id: shippingProfile.id,
                inventory_items: [
                    {
                        title: `Inv${suffix}`,
                        required_quantity: 1,
                        stock_levels: [
                            {
                                location_id: stockLocation.id,
                                stocked_quantity: opts.stocked,
                            },
                        ],
                    },
                ],
                prices: [{ amount: opts.offerPrice, currency_code: currencyCode }],
            },
            headers
        )
        offers.push(data.offer)
    }

    return {
        sellerId: result.seller.id,
        headers,
        offer: offers[0],
        offers,
        stockLocationId: stockLocation.id as string,
    }
}

type SplitOrderCheckoutOptions = {
    container: MedusaContainer
    api: any
    storeHeaders: any
    regionId: string
    salesChannelId: string
    /**
     * Must be the authenticated customer's own email. Medusa's
     * findOrCreateCustomerStep treats a customer without `has_account` as a
     * guest, so a different email on the cart moves it to a freshly created
     * guest customer — and the resulting orders stop belonging to the buyer.
     */
    email: string
    currencyCode?: string
}

export const completeSplitOrderCheckout = async (
    opts: SplitOrderCheckoutOptions & { offerId: string }
) => {
    const [order] = await completeSplitOrderGroupCheckout({
        ...opts,
        offerIds: [opts.offerId],
    })

    return order
}

<<<<<<< HEAD
/** Checks out one cart holding every given offer; resolves to its split orders. */
export const completeSplitOrderGroupCheckout = async (
    opts: SplitOrderCheckoutOptions & {
        offerIds: string[]
        creditLines?: {
            amount: number
            reference: string
            reference_id: string
        }[]
        /** A cart fully covered by credit lines completes without a payment. */
        skipPayment?: boolean
        /** Per offer, in `offerIds` order; 1 each when omitted. */
        quantities?: number[]
    }
): Promise<{ id: string }[]> => {
=======
type SplitOrderGroupCheckoutOptions = SplitOrderCheckoutOptions & {
    offerIds: string[]
    creditLines?: {
        amount: number
        reference: string
        reference_id: string
    }[]
    /** A cart fully covered by credit lines completes without a payment. */
    skipPayment?: boolean
}

/** Builds a cart holding every given offer, ready to complete; resolves to its id. */
export const prepareSplitOrderGroupCart = async (
    opts: SplitOrderGroupCheckoutOptions
): Promise<string> => {
>>>>>>> origin/upstream/2.5.0-pin
    const { container, api, storeHeaders } = opts

    const cart = (
        await api.post(
            `/store/carts`,
            {
                region_id: opts.regionId,
                sales_channel_id: opts.salesChannelId,
                currency_code: opts.currencyCode ?? "usd",
            },
            storeHeaders
        )
    ).data.cart

    for (const [index, offerId] of opts.offerIds.entries()) {
        await api.post(
            `/store/carts/${cart.id}/line-items`,
            { offer_id: offerId, quantity: opts.quantities?.[index] ?? 1 },
            storeHeaders
        )
    }

    const address = {
        first_name: "Buyer",
        last_name: "Test",
        address_1: "123 Main St",
        city: "New York",
        country_code: "us",
        postal_code: "10001",
    }

    await api.post(
        `/store/carts/${cart.id}`,
        {
            email: opts.email,
            shipping_address: address,
            billing_address: address,
        },
        storeHeaders
    )

    const shippingOptionsResp = await api.get(
        `/store/shipping-options?cart_id=${cart.id}`,
        storeHeaders
    )
    const allOptions = Object.values(
        shippingOptionsResp.data.shipping_options as Record<string, any[]>
    ).flat()
    for (const opt of allOptions) {
        await api.post(
            `/store/carts/${cart.id}/shipping-methods`,
            { option_id: opt.id },
            storeHeaders
        )
    }

    if (opts.creditLines?.length) {
        await createCartCreditLinesWorkflow(container).run({
            input: opts.creditLines.map((creditLine) => ({
                ...creditLine,
                cart_id: cart.id,
                metadata: null,
            })),
        })
    }

    if (!opts.skipPayment) {
        const paymentCollection = (
            await api.post(
                `/store/payment-collections`,
                { cart_id: cart.id },
                storeHeaders
            )
        ).data.payment_collection
        await api.post(
            `/store/payment-collections/${paymentCollection.id}/payment-sessions`,
            { provider_id: "pp_system_default" },
            storeHeaders
        )
    }

    return cart.id
}

/** Checks out one cart holding every given offer; resolves to its split orders. */
export const completeSplitOrderGroupCheckout = async (
    opts: SplitOrderGroupCheckoutOptions
): Promise<{ id: string }[]> => {
    const { container, api, storeHeaders } = opts
    const cartId = await prepareSplitOrderGroupCart(opts)

    const completeResp = await api.post(
        `/store/carts/${cartId}/complete`,
        {},
        storeHeaders
    )
    const orderGroupId = completeResp.data.order_group.id
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: orderGroup } = await query.graph({
        entity: "order_group",
        filters: { id: orderGroupId },
        fields: ["id", "orders.id"],
    })

    return (orderGroup[0] as any).orders
}
