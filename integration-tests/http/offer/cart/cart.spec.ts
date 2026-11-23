import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
    IRegionModuleService,
    ISalesChannelModuleService,
    MedusaContainer,
} from "@medusajs/framework/types"
import {
    ContainerRegistrationKeys,
    Modules,
} from "@medusajs/framework/utils"
import { createSellerUser } from "../../../helpers/create-seller-user"
import { createShippingProfile } from "../../../helpers/create-shipping-profile"
import {
    generatePublishableKey,
    generateStoreHeaders,
} from "../../../helpers/create-admin-user"
import { createVendorProduct } from "../../../helpers/create-product"
import { approveSeller } from "../../../helpers/split-order-checkout"
import { MercurModules, SellerStatus } from "@mercurjs/types"

jest.setTimeout(120000)

medusaIntegrationTestRunner({
    testSuite: ({ getContainer, api }) => {
        describe("Store - Cart with Offers", () => {
            let appContainer: MedusaContainer
            let storeHeaders: any
            let region: any
            let salesChannel: any

            type SellerSeed = Awaited<ReturnType<typeof seedSellerOffer>>

            let seedCounter = 0
            const seedSellerOffer = async (opts: {
                email: string
                name: string
                stocked: number
                offerPrice: number
                offerSku?: string
                required_quantity?: number
            }) => {
                const tag = `s${++seedCounter}${Date.now()}`
                const result = await createSellerUser(appContainer, {
                    email: opts.email,
                    name: opts.name,
                })
                await approveSeller(appContainer, result.seller.id)
                const headers = result.headers

                const stockLocation = (
                    await api.post(
                        `/vendor/stock-locations`,
                        { name: `${opts.name} WH ${tag}` },
                        headers
                    )
                ).data.stock_location

                await api.post(
                    `/vendor/stock-locations/${stockLocation.id}/sales-channels`,
                    { add: [salesChannel.id] },
                    headers
                )

                const product = await createVendorProduct(api, headers, {
                    title: `${opts.name} Product ${tag}`,
                    sku: `${opts.email}-V-SKU-${tag}`,
                })

                await api.post(
                    `/vendor/sales-channels/${salesChannel.id}/products`,
                    { add: [product.id] },
                    headers
                )

                const shippingProfile = await createShippingProfile(appContainer, {
                    name: `${opts.name} Profile`,
                })

                const offer = (
                    await api.post(
                        `/vendor/offers`,
                        {
                            sku: opts.offerSku ?? `${opts.name.replace(/\s/g, "")}-OFFER`,
                            variant_id: product.variants[0].id,
                            shipping_profile_id: shippingProfile.id,
                            inventory_items: [
                                {
                                    title: `${opts.name} Inv ${tag}`,
                                    required_quantity:
                                        opts.required_quantity ?? 1,
                                    stock_levels: [
                                        {
                                            location_id: stockLocation.id,
                                            stocked_quantity: opts.stocked,
                                        },
                                    ],
                                },
                            ],
                            prices: [
                                {
                                    amount: opts.offerPrice,
                                    currency_code: "usd",
                                },
                            ],
                        },
                        headers
                    )
                ).data.offer

                return {
                    headers,
                    sellerId: result.seller.id,
                    product,
                    variant: product.variants[0],
                    inventoryItemId: offer.inventory_items[0].id as string,
                    stockLocation,
                    offer,
                }
            }

            const createCart = async () => {
                const r = await api.post(
                    `/store/carts`,
                    {
                        region_id: region.id,
                        sales_channel_id: salesChannel.id,
                        currency_code: "usd",
                    },
                    storeHeaders
                )
                return r.data.cart
            }

            beforeAll(async () => {
                appContainer = getContainer()
            })

            beforeEach(async () => {
                const salesChannelModule =
                    appContainer.resolve<ISalesChannelModuleService>(
                        Modules.SALES_CHANNEL
                    )
                salesChannel = await salesChannelModule.createSalesChannels({
                    name: "Default Store",
                })

                const regionModule = appContainer.resolve<IRegionModuleService>(
                    Modules.REGION
                )
                region = await regionModule.createRegions({
                    name: "Test Region",
                    currency_code: "usd",
                    countries: ["us"],
                })

                const link = appContainer.resolve(
                    ContainerRegistrationKeys.LINK
                )
                await link.create({
                    [Modules.REGION]: { region_id: region.id },
                    [Modules.PAYMENT]: {
                        payment_provider_id: "pp_system_default",
                    },
                })

                const apiKey = await generatePublishableKey(appContainer)
                storeHeaders = generateStoreHeaders({ publishableKey: apiKey })
            })

            describe("POST /store/carts/:id/line-items", () => {
                it("creates the cart in the region currency when currency_code is empty", async () => {
                const response = await api.post(
                    `/store/carts`,
                    {
                        region_id: region.id,
                        sales_channel_id: salesChannel.id,
                        currency_code: "",
                    },
                    storeHeaders
                )

                expect(response.status).toEqual(200)
                expect(response.data.cart.currency_code).toEqual(
                    region.currency_code
                )
            })

            it("should reject add-to-cart when offer_id is missing", async () => {
                    await seedSellerOffer({
                        email: "missing-offer@test.com",
                        name: "Missing Offer",
                        stocked: 10,
                        offerPrice: 2500,
                    })

                    const cart = await createCart()

                    const response = await api
                        .post(
                            `/store/carts/${cart.id}/line-items`,
                            {
                                quantity: 1,
                            },
                            storeHeaders
                        )
                        .catch((e) => e.response)

                    expect(response.status).toEqual(400)
                })

                it("should resolve offer price as unit_price on the cart line via setPricingContext", async () => {
                    const seed: SellerSeed = await seedSellerOffer({
                        email: "snapshot@test.com",
                        name: "Snapshot",
                        stocked: 10,
                        offerPrice: 4200,
                    })

                    const cart = await createCart()

                    const addResp = await api.post(
                        `/store/carts/${cart.id}/line-items`,
                        {
                            offer_id: seed.offer.id,
                            quantity: 2,
                        },
                        storeHeaders
                    )

                    expect(addResp.status).toEqual(200)
                    expect(addResp.data.cart.items).toHaveLength(1)
                    const line = addResp.data.cart.items[0]
                    expect(line.variant_id).toEqual(seed.variant.id)
                    expect(line.unit_price).toEqual(4200)
                    // SPEC-007: Mercur no longer writes a custom unit_price.
                    // The price comes from Medusa's native calculated-price
                    // column, with the shared PriceSet's row resolution
                    // narrowed via the `offer_id` PriceRule that
                    // setPricingContext stamps into the pricing context.
                    expect(line.quantity).toEqual(2)
                })

                it.each([
                    { unit_price: 1 },
                    { unit_price: 0 },
                    { compare_at_unit_price: 1 },
                ])("should reject a client-supplied price %p", async (price) => {
                    const seed: SellerSeed = await seedSellerOffer({
                        email: `client-price-${Object.values(price)[0]}-${Object.keys(price)[0]}@test.com`,
                        name: "Client Price",
                        stocked: 10,
                        offerPrice: 5700,
                    })

                    const cart = await createCart()

                    const response = await api
                        .post(
                            `/store/carts/${cart.id}/line-items`,
                            { offer_id: seed.offer.id, quantity: 1, ...price },
                            storeHeaders
                        )
                        .catch((e) => e.response)

                    expect(response.status).toEqual(400)

                    const { data } = await api.get(
                        `/store/carts/${cart.id}`,
                        storeHeaders
                    )
                    expect(data.cart.items).toHaveLength(0)
                })

                // Upstream refuses a second offer on a variant already in the
                // cart, because there both lines would take the cheaper price.
                // In this fork two offers of one variant in one basket is the
                // ordinary case, and each line is charged its own offer's price.
                it("should accept a second offer on a variant already in the cart, each at its own price", async () => {
                    const result = await createSellerUser(appContainer, {
                        email: "siblings@test.com",
                        name: "Siblings",
                    })
                    await approveSeller(appContainer, result.seller.id)
                    const headers = result.headers

                    const stockLocation = (
                        await api.post(
                            `/vendor/stock-locations`,
                            { name: "Siblings WH" },
                            headers
                        )
                    ).data.stock_location
                    await api.post(
                        `/vendor/stock-locations/${stockLocation.id}/sales-channels`,
                        { add: [salesChannel.id] },
                        headers
                    )
                    const siblingsTag = `siblings${++seedCounter}${Date.now()}`
                    const product = await createVendorProduct(api, headers, {
                        title: `Siblings Product ${siblingsTag}`,
                        sku: `SIBLINGS-V-${siblingsTag}`,
                    })
                    await api.post(
                        `/vendor/sales-channels/${salesChannel.id}/products`,
                        { add: [product.id] },
                        headers
                    )
                    const shippingProfile = await createShippingProfile(appContainer, {
                        name: "Siblings Profile",
                    })

                    const offerSingle = (
                        await api.post(
                            `/vendor/offers`,
                            {
                                sku: "PACK-SINGLE",
                                variant_id: product.variants[0].id,
                                shipping_profile_id: shippingProfile.id,
                                inventory_items: [
                                    {
                                        title: "Siblings Inv Single",
                                        required_quantity: 1,
                                        stock_levels: [
                                            {
                                                location_id: stockLocation.id,
                                                stocked_quantity: 50,
                                            },
                                        ],
                                    },
                                ],
                                prices: [
                                    { amount: 2000, currency_code: "usd" },
                                ],
                            },
                            headers
                        )
                    ).data.offer
                    const offerBundle = (
                        await api.post(
                            `/vendor/offers`,
                            {
                                sku: "PACK-BUNDLE",
                                variant_id: product.variants[0].id,
                                shipping_profile_id: shippingProfile.id,
                                inventory_items: [
                                    {
                                        title: "Siblings Inv Bundle",
                                        required_quantity: 5,
                                        stock_levels: [
                                            {
                                                location_id: stockLocation.id,
                                                stocked_quantity: 50,
                                            },
                                        ],
                                    },
                                ],
                                prices: [
                                    { amount: 8000, currency_code: "usd" },
                                ],
                            },
                            headers
                        )
                    ).data.offer

                    const cart = await createCart()

                    await api.post(
                        `/store/carts/${cart.id}/line-items`,
                        {
                            offer_id: offerSingle.id,
                            quantity: 1,
                        },
                        storeHeaders
                    )
                    const addBundle = await api
                        .post(
                            `/store/carts/${cart.id}/line-items`,
                            {
                                offer_id: offerBundle.id,
                                quantity: 1,
                            },
                            storeHeaders
                        )
                        .catch((e) => e.response)

                    expect(addBundle.status).toEqual(200)

                    const { data } = await api.get(
                        `/store/carts/${cart.id}`,
                        storeHeaders
                    )
                    const charged = Object.fromEntries(
                        data.cart.items.map((item: any) => [
                            item.metadata?.offer_id,
                            Number(item.unit_price),
                        ])
                    )
                    expect(charged).toEqual({
                        [offerSingle.id]: 2000,
                        [offerBundle.id]: 8000,
                    })

                    // Adding the first offer again grows its own line only.
                    const addSingleAgain = await api.post(
                        `/store/carts/${cart.id}/line-items`,
                        { offer_id: offerSingle.id, quantity: 1 },
                        storeHeaders
                    )
                    expect(addSingleAgain.status).toEqual(200)
                    expect(addSingleAgain.data.cart.items).toHaveLength(2)
                    expect(
                        addSingleAgain.data.cart.items.find(
                            (item: any) => item.metadata?.offer_id === offerSingle.id
                        ).quantity
                    ).toEqual(2)
                })

                // Every refresh reprices the whole cart in one context naming
                // every offer in it, so a variant's lines all took one offer's
                // price, whichever was added first.
                it("should keep each line of a shared variant at its own offer's price when the cart is refreshed", async () => {
                    const seed: SellerSeed = await seedSellerOffer({
                        email: "shared-refresh@test.com",
                        name: "Shared Refresh",
                        stocked: 50,
                        offerPrice: 2000,
                    })
                    const shippingProfile = await createShippingProfile(appContainer, {
                        name: "Shared Refresh Dear Profile",
                    })
                    const dear = (
                        await api.post(
                            `/vendor/offers`,
                            {
                                sku: "SHARED-REFRESH-DEAR",
                                variant_id: seed.variant.id,
                                shipping_profile_id: shippingProfile.id,
                                inventory_items: [
                                    {
                                        title: "Shared Refresh Dear Inv",
                                        required_quantity: 1,
                                        stock_levels: [
                                            {
                                                location_id: seed.stockLocation.id,
                                                stocked_quantity: 50,
                                            },
                                        ],
                                    },
                                ],
                                prices: [{ amount: 8000, currency_code: "usd" }],
                            },
                            seed.headers
                        )
                    ).data.offer

                    const cart = await createCart()
                    for (const offerId of [dear.id, seed.offer.id]) {
                        await api.post(
                            `/store/carts/${cart.id}/line-items`,
                            { offer_id: offerId, quantity: 1 },
                            storeHeaders
                        )
                    }
                    await api.post(
                        `/store/carts/${cart.id}`,
                        {
                            shipping_address: {
                                first_name: "Shared",
                                last_name: "Refresh",
                                address_1: "1 Main St",
                                city: "New York",
                                country_code: "us",
                                postal_code: "10001",
                            },
                        },
                        storeHeaders
                    )

                    const { data } = await api.get(
                        `/store/carts/${cart.id}`,
                        storeHeaders
                    )
                    expect(
                        Object.fromEntries(
                            data.cart.items.map((item: any) => [
                                item.metadata?.offer_id,
                                Number(item.unit_price),
                            ])
                        )
                    ).toEqual({ [seed.offer.id]: 2000, [dear.id]: 8000 })

                    const dearLine = data.cart.items.find(
                        (item: any) => item.metadata?.offer_id === dear.id
                    )
                    const readDear = async () =>
                        (
                            await api.get(`/store/carts/${cart.id}`, storeHeaders)
                        ).data.cart.items.find((item: any) => item.id === dearLine.id)

                    // A quantity change reprices that line alone, and named
                    // every offer of the cart: the dearer line took 2000, and
                    // the refresh after it does not reprice.
                    await api.post(
                        `/store/carts/${cart.id}/line-items/${dearLine.id}`,
                        { quantity: 2 },
                        storeHeaders
                    )
                    expect(Number((await readDear()).unit_price)).toEqual(8000)

                    // A repricing refresh (a new postal code) reads the line's
                    // offer from its metadata, which the line update lets the
                    // buyer rewrite: naming the cheaper offer priced it at 2000.
                    await api.post(
                        `/store/carts/${cart.id}/line-items/${dearLine.id}`,
                        { quantity: 2, metadata: { offer_id: seed.offer.id, note: "kept" } },
                        storeHeaders
                    )
                    await api.post(
                        `/store/carts/${cart.id}`,
                        {
                            shipping_address: {
                                first_name: "Shared",
                                last_name: "Refresh",
                                address_1: "1 Main St",
                                city: "New York",
                                country_code: "us",
                                postal_code: "10002",
                            },
                        },
                        storeHeaders
                    )
                    const after = await readDear()
                    expect({
                        unit_price: Number(after.unit_price),
                        metadata: after.metadata,
                    }).toEqual({
                        unit_price: 8000,
                        metadata: { offer_id: dear.id, note: "kept" },
                    })
                })

                it("should reject an offer whose seller is closed or suspended but not one pending approval", async () => {
                    const sellerModule = appContainer.resolve(MercurModules.SELLER)
                    const seed: SellerSeed = await seedSellerOffer({
                        email: "closed-seller@test.com",
                        name: "Closed Seller",
                        stocked: 10,
                        offerPrice: 1500,
                    })
                    const cart = await createCart()
                    const addOffer = () =>
                        api
                            .post(
                                `/store/carts/${cart.id}/line-items`,
                                { offer_id: seed.offer.id, quantity: 1 },
                                storeHeaders
                            )
                            .catch((e) => e.response)

                    const dayMs = 24 * 60 * 60 * 1000
                    await sellerModule.updateSellers({
                        id: seed.sellerId,
                        closed_from: new Date(Date.now() - dayMs),
                        closed_to: new Date(Date.now() + dayMs),
                    })
                    const closed = await addOffer()
                    expect(closed.status).toEqual(400)
                    expect(closed.data.message).toContain("not accepting orders")

                    await sellerModule.updateSellers({
                        id: seed.sellerId,
                        closed_from: null,
                        closed_to: null,
                        status: SellerStatus.SUSPENDED,
                    })
                    expect((await addOffer()).status).toEqual(400)

                    await sellerModule.updateSellers({
                        id: seed.sellerId,
                        status: SellerStatus.PENDING_APPROVAL,
                    })
                    expect((await addOffer()).status).toEqual(200)

                    await sellerModule.updateSellers({
                        id: seed.sellerId,
                        status: SellerStatus.OPEN,
                    })
                    const reopened = await addOffer()
                    expect(reopened.status).toEqual(200)
                    expect(reopened.data.cart.items).toHaveLength(1)
                })

                it("should materialize a cart.LineItem ↔ Offer link row keyed by line_item_id", async () => {
                    const seed: SellerSeed = await seedSellerOffer({
                        email: "link@test.com",
                        name: "Link",
                        stocked: 10,
                        offerPrice: 3000,
                    })

                    const cart = await createCart()

                    const addResp = await api.post(
                        `/store/carts/${cart.id}/line-items`,
                        {
                            offer_id: seed.offer.id,
                            quantity: 1,
                        },
                        storeHeaders
                    )
                    const line = addResp.data.cart.items[0]

                    const query = appContainer.resolve(
                        ContainerRegistrationKeys.QUERY
                    )
                    const { data: linkedOffers } = await query.graph({
                        entity: "line_item",
                        fields: ["id", "offer.id", "offer.sku"],
                        filters: { id: line.id },
                    })

                    expect(linkedOffers).toHaveLength(1)
                    expect((linkedOffers[0] as any).offer).toEqual(
                        expect.objectContaining({
                            id: seed.offer.id,
                        })
                    )
                })

                it("should return each line's offer and seller on GET /store/carts/:id when requested", async () => {
                    const first: SellerSeed = await seedSellerOffer({
                        email: "cart-seller-a@test.com",
                        name: "Cart Seller A",
                        stocked: 10,
                        offerPrice: 3000,
                    })
                    const second: SellerSeed = await seedSellerOffer({
                        email: "cart-seller-b@test.com",
                        name: "Cart Seller B",
                        stocked: 10,
                        offerPrice: 3200,
                    })

                    const cart = await createCart()

                    for (const seed of [first, second]) {
                        await api.post(
                            `/store/carts/${cart.id}/line-items`,
                            { offer_id: seed.offer.id, quantity: 1 },
                            storeHeaders
                        )
                    }

                    const response = await api.get(
                        `/store/carts/${cart.id}?fields=*items,*items.offer,*items.offer.seller`,
                        storeHeaders
                    )

                    expect(response.status).toEqual(200)

                    const sellerByOffer = Object.fromEntries(
                        response.data.cart.items.map((item: any) => [
                            item.offer?.id,
                            item.offer?.seller?.id,
                        ])
                    )

                    expect(sellerByOffer).toEqual({
                        [first.offer.id]: first.sellerId,
                        [second.offer.id]: second.sellerId,
                    })
                })

                // SPEC-007: decorateLineItemWithOfferStep is removed.
                // Offer SKU is now read on demand from
                // `cart.items[*].offer.sku` via Query.
                it.skip("should decorate the cart line with offer sku (overrides variant_sku)", async () => {
                    const seed: SellerSeed = await seedSellerOffer({
                        email: "decorate@test.com",
                        name: "Decorate",
                        stocked: 10,
                        offerPrice: 3500,
                        offerSku: "DECORATE-OFFER-SKU",
                    })

                    const cart = await createCart()

                    const addResp = await api.post(
                        `/store/carts/${cart.id}/line-items`,
                        {
                            offer_id: seed.offer.id,
                            quantity: 1,
                        },
                        storeHeaders
                    )

                    const line = addResp.data.cart.items[0]
                    expect(line.variant_sku).toEqual("DECORATE-OFFER-SKU")
                })

                it("should reject add-to-cart with a non-existent offer_id", async () => {
                    await seedSellerOffer({
                        email: "missing-offer-id@test.com",
                        name: "Missing Offer ID",
                        stocked: 10,
                        offerPrice: 2500,
                    })
                    const cart = await createCart()

                    const response = await api
                        .post(
                            `/store/carts/${cart.id}/line-items`,
                            {
                                offer_id: "offer_does_not_exist",
                                quantity: 1,
                            },
                            storeHeaders
                        )
                        .catch((e) => e.response)

                    expect(response.status).toBeGreaterThanOrEqual(400)
                    expect(response.status).toBeLessThan(500)
                })
            })

            describe("POST /store/carts/:id/line-items/:line_id (qty update stock hook)", () => {
                it("should allow qty-up within stock and preserve unit_price", async () => {
                    const seed: SellerSeed = await seedSellerOffer({
                        email: "qtyok@test.com",
                        name: "QtyOk",
                        stocked: 10,
                        offerPrice: 2500,
                    })

                    const cart = await createCart()

                    const addResp = await api.post(
                        `/store/carts/${cart.id}/line-items`,
                        { offer_id: seed.offer.id, quantity: 1 },
                        storeHeaders
                    )
                    const line = addResp.data.cart.items[0]

                    const update = await api.post(
                        `/store/carts/${cart.id}/line-items/${line.id}`,
                        { quantity: 5 },
                        storeHeaders
                    )

                    expect(update.status).toEqual(200)
                    const updatedLine = update.data.cart.items.find(
                        (i: any) => i.id === line.id
                    )
                    expect(updatedLine.quantity).toEqual(5)
                    expect(updatedLine.unit_price).toEqual(2500)
                })

                it("should reject qty-up over stock with INSUFFICIENT_INVENTORY", async () => {
                    const seed: SellerSeed = await seedSellerOffer({
                        email: "qtyover@test.com",
                        name: "QtyOver",
                        stocked: 3,
                        offerPrice: 2500,
                    })

                    const cart = await createCart()

                    const addResp = await api.post(
                        `/store/carts/${cart.id}/line-items`,
                        { offer_id: seed.offer.id, quantity: 1 },
                        storeHeaders
                    )
                    const line = addResp.data.cart.items[0]

                    const response = await api
                        .post(
                            `/store/carts/${cart.id}/line-items/${line.id}`,
                            { quantity: 10 },
                            storeHeaders
                        )
                        .catch((e) => e.response)

                    expect(response.status).toBeGreaterThanOrEqual(400)
                    expect(response.status).toBeLessThan(500)
                    expect(JSON.stringify(response.data)).toMatch(
                        /INSUFFICIENT_INVENTORY|stock/i
                    )
                })

                it("should multiply required_quantity when validating qty-up", async () => {
                    // required_quantity: 5, stocked: 5 → max sellable qty = 1.
                    const seed: SellerSeed = await seedSellerOffer({
                        email: "multiplier@test.com",
                        name: "Multiplier",
                        stocked: 5,
                        offerPrice: 2500,
                        required_quantity: 5,
                    })

                    const cart = await createCart()

                    const addResp = await api.post(
                        `/store/carts/${cart.id}/line-items`,
                        { offer_id: seed.offer.id, quantity: 1 },
                        storeHeaders
                    )
                    const line = addResp.data.cart.items[0]

                    const response = await api
                        .post(
                            `/store/carts/${cart.id}/line-items/${line.id}`,
                            { quantity: 2 },
                            storeHeaders
                        )
                        .catch((e) => e.response)

                    expect(response.status).toBeGreaterThanOrEqual(400)
                    expect(response.status).toBeLessThan(500)
                })

                it("should remove the line when qty=0 without running the stock check", async () => {
                    const seed: SellerSeed = await seedSellerOffer({
                        email: "qty-zero@test.com",
                        name: "QtyZero",
                        stocked: 2,
                        offerPrice: 2500,
                    })

                    const cart = await createCart()

                    const addResp = await api.post(
                        `/store/carts/${cart.id}/line-items`,
                        { offer_id: seed.offer.id, quantity: 1 },
                        storeHeaders
                    )
                    const line = addResp.data.cart.items[0]

                    const update = await api.post(
                        `/store/carts/${cart.id}/line-items/${line.id}`,
                        { quantity: 0 },
                        storeHeaders
                    )

                    expect(update.status).toEqual(200)
                    expect(update.data.cart.items).toHaveLength(0)
                })
            })
        })
    },
})
