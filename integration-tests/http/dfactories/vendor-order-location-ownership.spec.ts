import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
    IInventoryService,
    IOrderModuleService,
    IRegionModuleService,
    ISalesChannelModuleService,
    MedusaContainer,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { createCustomerUser } from "../../helpers/create-customer-user"
import {
    generatePublishableKey,
    generateStoreHeaders,
} from "../../helpers/create-admin-user"
import {
    completeSplitOrderGroupCheckout,
    seedSellerOfferWithShipping,
} from "../../helpers/split-order-checkout"

/**
 * A store's reservations, fulfilments and returns stand on its own warehouses
 * and its own order lines (the sweep of R2-32 / R2-42).
 *
 * The same unchecked ids as the inventory routes, on the routes that write
 * stock through an order: `location_id` on `POST /vendor/reservations` and
 * `/vendor/reservations/:id`, `POST /vendor/orders/:id/fulfillments`,
 * `POST /vendor/returns` and `/vendor/returns/:id`, and
 * `/vendor/claims/:id/inbound/items` and `/vendor/exchanges/:id/inbound/items`;
 * and `line_item_id` on `POST /vendor/reservations`, which hung a reservation
 * on another store's order line, where that store's fulfilment then consumes
 * it. A return, claim, exchange or order edit shipping method also takes no
 * other store's shipping option: Medusa books a return's fulfilment at the
 * warehouse of the option's service zone and sends the buyer to that
 * warehouse's address, and a fulfilment sent with an empty warehouse falls
 * back to the warehouse of the order's first shipping option, so an empty
 * warehouse is refused like a foreign one. Nor is a line added to an order
 * tied to another store's offer, whose stock every later confirmed edit would
 * reserve.
 *
 * Both stores sell in one checkout, so each has an order of its own. Every
 * refusal is sent by the intruder, on its own order, naming the owner's
 * warehouse or order line, and checks the rows before the response; the last
 * block shows the owner's own flows pass.
 */

jest.setTimeout(300000)

type Store = {
    headers: any
    sellerId: string
    offerId: string
    locationId: string
    shippingOptionId: string
    itemId: string
    orderId: string
    lineItemId: string
}

type Seed = { sellerId: string; headers: any; offer: { id: string } }

medusaIntegrationTestRunner({
    testSuite: ({ getContainer, api, utils }) => {
        describe("Vendor - order flows stand on the store's own warehouses", () => {
            let appContainer: MedusaContainer
            let owner: Store
            let intruder: Store

            const inventory = () =>
                appContainer.resolve<IInventoryService>(Modules.INVENTORY)

            const query = () =>
                appContainer.resolve(ContainerRegistrationKeys.QUERY)

            const send = (path: string, body: unknown, headers: any) =>
                api.post(path, body, headers).catch((e: any) => e.response)

            const expectRefused = (response: any, message: string) => {
                expect(response.status).toEqual(404)
                expect(response.data.message).toEqual(message)
            }

            const locationNotFound = (locationId: string) =>
                `Stock location with id: ${locationId} was not found`
            const shippingOptionNotFound = (shippingOptionId: string) =>
                `Shipping option with id: ${shippingOptionId} was not found`

            const shippingAddsOn = async (orderId: string) => {
                const changes = await appContainer
                    .resolve<IOrderModuleService>(Modules.ORDER)
                    .listOrderChanges(
                        { order_id: orderId },
                        { relations: ["actions"] }
                    )
                return changes
                    .flatMap((change) => change.actions ?? [])
                    .filter((action) => action.action === "SHIPPING_ADD")
            }

            const describeStore = async (
                seed: Seed,
                orderIds: string[]
            ): Promise<Store> => {
                const {
                    data: [offer],
                } = await query().graph({
                    entity: "offer",
                    fields: ["id", "inventory_items.id"],
                    filters: { id: seed.offer.id },
                })
                const {
                    data: [location],
                } = await query().graph({
                    entity: "stock_location_seller",
                    fields: ["stock_location_id"],
                    filters: { seller_id: seed.sellerId },
                })
                const {
                    data: [shippingOption],
                } = await query().graph({
                    entity: "shipping_option_seller",
                    fields: ["shipping_option_id"],
                    filters: { seller_id: seed.sellerId },
                })
                const {
                    data: [orderLink],
                } = await query().graph({
                    entity: "order_seller",
                    fields: ["order_id"],
                    filters: { seller_id: seed.sellerId, order_id: orderIds },
                })
                const {
                    data: [order],
                } = await query().graph({
                    entity: "order",
                    fields: ["id", "items.id"],
                    filters: { id: (orderLink as { order_id: string }).order_id },
                })

                return {
                    headers: seed.headers,
                    sellerId: seed.sellerId,
                    offerId: seed.offer.id,
                    locationId: (location as { stock_location_id: string })
                        .stock_location_id,
                    shippingOptionId: (
                        shippingOption as { shipping_option_id: string }
                    ).shipping_option_id,
                    itemId: (offer as { inventory_items: { id: string }[] })
                        .inventory_items[0].id,
                    orderId: order.id,
                    lineItemId: (order as { items: { id: string }[] }).items[0].id,
                }
            }

            const returnsOf = async (orderId: string) => {
                const { data } = await query().graph({
                    entity: "return",
                    fields: ["id", "location_id"],
                    filters: { order_id: orderId },
                })
                return data as { id: string; location_id: string | null }[]
            }

            const fulfilmentsOf = async (orderId: string) => {
                const {
                    data: [order],
                } = await query().graph({
                    entity: "order",
                    fields: ["id", "fulfillments.id", "fulfillments.location_id"],
                    filters: { id: orderId },
                })
                return (
                    (order as { fulfillments?: { id: string; location_id: string }[] })
                        .fulfillments ?? []
                )
            }

            const stockedAt = async (itemId: string, locationId: string) => {
                const [level] = await inventory().listInventoryLevels({
                    inventory_item_id: itemId,
                    location_id: locationId,
                })
                return level ? Number(level.stocked_quantity) : undefined
            }

            const fulfil = (store: Store) =>
                send(
                    `/vendor/orders/${store.orderId}/fulfillments`,
                    {
                        items: [{ id: store.lineItemId, quantity: 1 }],
                        requires_shipping: true,
                        location_id: store.locationId,
                    },
                    store.headers
                )

            // Every fixture is built here: the runner snapshots the database
            // after this hook and restores it before each test.
            beforeAll(async () => {
                appContainer = getContainer()

                const customer = await createCustomerUser(appContainer, {
                    email: "location-buyer@test.com",
                    first_name: "Location",
                    last_name: "Buyer",
                })
                const apiKey = await generatePublishableKey(appContainer)
                const storeHeaders = {
                    headers: {
                        ...generateStoreHeaders({ publishableKey: apiKey }).headers,
                        ...customer.headers.headers,
                    },
                }

                const salesChannel = await appContainer
                    .resolve<ISalesChannelModuleService>(Modules.SALES_CHANNEL)
                    .createSalesChannels({ name: "Location Ownership Channel" })
                const region = await appContainer
                    .resolve<IRegionModuleService>(Modules.REGION)
                    .createRegions({
                        name: "Location Ownership Region",
                        currency_code: "usd",
                        countries: ["us"],
                    })
                await appContainer.resolve(ContainerRegistrationKeys.LINK).create({
                    [Modules.REGION]: { region_id: region.id },
                    [Modules.PAYMENT]: { payment_provider_id: "pp_system_default" },
                })

                const ownerSeed = await seedSellerOfferWithShipping({
                    container: appContainer,
                    api,
                    salesChannelId: salesChannel.id,
                    email: "location-owner@test.com",
                    name: "LocationOwner",
                    stocked: 20,
                    offerPrice: 2500,
                })
                const intruderSeed = await seedSellerOfferWithShipping({
                    container: appContainer,
                    api,
                    salesChannelId: salesChannel.id,
                    email: "location-intruder@test.com",
                    name: "LocationIntruder",
                    stocked: 20,
                    offerPrice: 3000,
                })

                const orderIds = (
                    await completeSplitOrderGroupCheckout({
                        container: appContainer,
                        api,
                        storeHeaders,
                        regionId: region.id,
                        salesChannelId: salesChannel.id,
                        email: customer.customer.email!,
                        offerIds: [ownerSeed.offer.id, intruderSeed.offer.id],
                    })
                ).map((order) => order.id)

                owner = await describeStore(ownerSeed, orderIds)
                intruder = await describeStore(intruderSeed, orderIds)

                // A level the intruder's item already has at the owner's
                // warehouse, as the open inventory routes let any store plant
                // one. Reserving or fulfilling there needs it.
                await inventory().createInventoryLevels([
                    {
                        inventory_item_id: intruder.itemId,
                        location_id: owner.locationId,
                        stocked_quantity: 5,
                    },
                ])

                await utils.waitWorkflowExecutions()
            })

            describe("reservations", () => {
                it("POST /vendor/reservations refuses another store's warehouse", async () => {
                    const response = await send(
                        `/vendor/reservations`,
                        {
                            inventory_item_id: intruder.itemId,
                            location_id: owner.locationId,
                            quantity: 1,
                        },
                        intruder.headers
                    )

                    expect(
                        await inventory().listReservationItems({
                            inventory_item_id: intruder.itemId,
                            location_id: owner.locationId,
                        })
                    ).toHaveLength(0)
                    expectRefused(response, locationNotFound(owner.locationId))
                })

                it("POST /vendor/reservations refuses another store's order line", async () => {
                    const response = await send(
                        `/vendor/reservations`,
                        {
                            inventory_item_id: intruder.itemId,
                            location_id: intruder.locationId,
                            quantity: 1,
                            line_item_id: owner.lineItemId,
                        },
                        intruder.headers
                    )

                    const onOwnerLine = await inventory().listReservationItems({
                        line_item_id: owner.lineItemId,
                    })
                    expect(onOwnerLine.map((r) => r.inventory_item_id)).toEqual([
                        owner.itemId,
                    ])
                    expectRefused(
                        response,
                        `Line item with id: ${owner.lineItemId} was not found`
                    )
                })

                it("POST /vendor/reservations/:id refuses to move a reservation to another store's warehouse", async () => {
                    const [reservation] = await inventory().listReservationItems({
                        line_item_id: intruder.lineItemId,
                    })

                    const response = await send(
                        `/vendor/reservations/${reservation.id}`,
                        { location_id: owner.locationId },
                        intruder.headers
                    )

                    const [after] = await inventory().listReservationItems({
                        id: reservation.id,
                    })
                    expect(after.location_id).toEqual(intruder.locationId)
                    expectRefused(response, locationNotFound(owner.locationId))
                })
            })

            describe("fulfilments", () => {
                it("POST /vendor/orders/:id/fulfillments refuses another store's warehouse", async () => {
                    const response = await send(
                        `/vendor/orders/${intruder.orderId}/fulfillments`,
                        {
                            items: [{ id: intruder.lineItemId, quantity: 1 }],
                            requires_shipping: true,
                            location_id: owner.locationId,
                        },
                        intruder.headers
                    )

                    expect(await fulfilmentsOf(intruder.orderId)).toHaveLength(0)
                    expect(await stockedAt(intruder.itemId, owner.locationId)).toEqual(
                        5
                    )
                    expectRefused(response, locationNotFound(owner.locationId))
                })

                // An empty warehouse passes the body schema, and the workflow
                // then takes the warehouse of the order's first shipping option.
                // The order's method stands on the owner's option here, as the
                // open order-edit route let any store add one (and the
                // operator's still can); with no reservation left to consume,
                // nothing else pins the fulfilment to a warehouse.
                it("POST /vendor/orders/:id/fulfillments refuses an empty warehouse", async () => {
                    const {
                        data: [order],
                    } = await query().graph({
                        entity: "order",
                        fields: ["id", "shipping_methods.id"],
                        filters: { id: intruder.orderId },
                    })
                    await appContainer
                        .resolve<IOrderModuleService>(Modules.ORDER)
                        .updateOrderShippingMethods({
                            id: (order as { shipping_methods: { id: string }[] })
                                .shipping_methods[0].id,
                            shipping_option_id: owner.shippingOptionId,
                        })
                    for (const reservation of await inventory().listReservationItems({
                        line_item_id: intruder.lineItemId,
                    })) {
                        const deleted = await api.delete(
                            `/vendor/reservations/${reservation.id}`,
                            intruder.headers
                        )
                        expect(deleted.status).toEqual(200)
                    }

                    const response = await send(
                        `/vendor/orders/${intruder.orderId}/fulfillments`,
                        {
                            items: [{ id: intruder.lineItemId, quantity: 1 }],
                            requires_shipping: true,
                            location_id: "",
                        },
                        intruder.headers
                    )

                    const fulfilments = await fulfilmentsOf(intruder.orderId)
                    expect(
                        fulfilments.filter((f) => f.location_id === owner.locationId)
                    ).toHaveLength(0)
                    expect(fulfilments).toHaveLength(0)
                    expectRefused(response, locationNotFound(""))
                })
            })

            describe("order edits", () => {
                it("POST /vendor/order-edits/:id/shipping-method refuses another store's shipping option", async () => {
                    const begun = await send(
                        `/vendor/order-edits`,
                        { order_id: intruder.orderId },
                        intruder.headers
                    )
                    expect(begun.status).toEqual(200)

                    const response = await send(
                        `/vendor/order-edits/${intruder.orderId}/shipping-method`,
                        { shipping_option_id: owner.shippingOptionId },
                        intruder.headers
                    )

                    expect(await shippingAddsOn(intruder.orderId)).toHaveLength(0)
                    expectRefused(
                        response,
                        shippingOptionNotFound(owner.shippingOptionId)
                    )
                })
            })

            describe("returns, claims and exchanges", () => {
                it("POST /vendor/returns refuses another store's warehouse", async () => {
                    const response = await send(
                        `/vendor/returns`,
                        { order_id: intruder.orderId, location_id: owner.locationId },
                        intruder.headers
                    )

                    expect(await returnsOf(intruder.orderId)).toHaveLength(0)
                    expectRefused(response, locationNotFound(owner.locationId))
                })

                it("POST /vendor/returns/:id refuses another store's warehouse", async () => {
                    const begun = await send(
                        `/vendor/returns`,
                        {
                            order_id: intruder.orderId,
                            location_id: intruder.locationId,
                        },
                        intruder.headers
                    )
                    expect(begun.status).toEqual(200)

                    const response = await send(
                        `/vendor/returns/${begun.data.return.id}`,
                        { location_id: owner.locationId },
                        intruder.headers
                    )

                    expect(await returnsOf(intruder.orderId)).toEqual([
                        expect.objectContaining({ location_id: intruder.locationId }),
                    ])
                    expectRefused(response, locationNotFound(owner.locationId))
                })

                it("POST /vendor/claims/:id/inbound/items refuses another store's warehouse", async () => {
                    expect((await fulfil(intruder)).status).toEqual(200)
                    const claim = await send(
                        `/vendor/claims`,
                        { type: "refund", order_id: intruder.orderId },
                        intruder.headers
                    )
                    expect(claim.status).toEqual(200)

                    const response = await send(
                        `/vendor/claims/${claim.data.claim.id}/inbound/items`,
                        {
                            location_id: owner.locationId,
                            items: [{ id: intruder.lineItemId, quantity: 1 }],
                        },
                        intruder.headers
                    )

                    expect(await returnsOf(intruder.orderId)).toHaveLength(0)
                    expectRefused(response, locationNotFound(owner.locationId))
                })

                it("POST /vendor/exchanges/:id/inbound/items refuses another store's warehouse", async () => {
                    expect((await fulfil(intruder)).status).toEqual(200)
                    const exchange = await send(
                        `/vendor/exchanges`,
                        { order_id: intruder.orderId },
                        intruder.headers
                    )
                    expect(exchange.status).toEqual(200)

                    const response = await send(
                        `/vendor/exchanges/${exchange.data.exchange.id}/inbound/items`,
                        {
                            location_id: owner.locationId,
                            items: [{ id: intruder.lineItemId, quantity: 1 }],
                        },
                        intruder.headers
                    )

                    expect(await returnsOf(intruder.orderId)).toHaveLength(0)
                    expectRefused(response, locationNotFound(owner.locationId))
                })

                it("POST /vendor/returns/:id/shipping-method refuses another store's shipping option", async () => {
                    const begun = await send(
                        `/vendor/returns`,
                        {
                            order_id: intruder.orderId,
                            location_id: intruder.locationId,
                        },
                        intruder.headers
                    )
                    expect(begun.status).toEqual(200)

                    const response = await send(
                        `/vendor/returns/${begun.data.return.id}/shipping-method`,
                        { shipping_option_id: owner.shippingOptionId },
                        intruder.headers
                    )

                    expect(await shippingAddsOn(intruder.orderId)).toHaveLength(0)
                    expectRefused(
                        response,
                        shippingOptionNotFound(owner.shippingOptionId)
                    )
                })

                it("POST /vendor/claims/:id/inbound and /outbound/shipping-method refuse another store's shipping option", async () => {
                    expect((await fulfil(intruder)).status).toEqual(200)
                    const claim = await send(
                        `/vendor/claims`,
                        { type: "refund", order_id: intruder.orderId },
                        intruder.headers
                    )
                    expect(claim.status).toEqual(200)
                    const claimId = claim.data.claim.id
                    const inboundItems = await send(
                        `/vendor/claims/${claimId}/inbound/items`,
                        {
                            location_id: intruder.locationId,
                            items: [{ id: intruder.lineItemId, quantity: 1 }],
                        },
                        intruder.headers
                    )
                    expect(inboundItems.status).toEqual(200)

                    const inbound = await send(
                        `/vendor/claims/${claimId}/inbound/shipping-method`,
                        { shipping_option_id: owner.shippingOptionId },
                        intruder.headers
                    )
                    const outbound = await send(
                        `/vendor/claims/${claimId}/outbound/shipping-method`,
                        { shipping_option_id: owner.shippingOptionId },
                        intruder.headers
                    )

                    expect(await shippingAddsOn(intruder.orderId)).toHaveLength(0)
                    expectRefused(
                        inbound,
                        shippingOptionNotFound(owner.shippingOptionId)
                    )
                    expectRefused(
                        outbound,
                        shippingOptionNotFound(owner.shippingOptionId)
                    )
                })

                it("POST /vendor/exchanges/:id/inbound and /outbound/shipping-method refuse another store's shipping option", async () => {
                    expect((await fulfil(intruder)).status).toEqual(200)
                    const exchange = await send(
                        `/vendor/exchanges`,
                        { order_id: intruder.orderId },
                        intruder.headers
                    )
                    expect(exchange.status).toEqual(200)
                    const exchangeId = exchange.data.exchange.id
                    const inboundItems = await send(
                        `/vendor/exchanges/${exchangeId}/inbound/items`,
                        {
                            location_id: intruder.locationId,
                            items: [{ id: intruder.lineItemId, quantity: 1 }],
                        },
                        intruder.headers
                    )
                    expect(inboundItems.status).toEqual(200)

                    const inbound = await send(
                        `/vendor/exchanges/${exchangeId}/inbound/shipping-method`,
                        { shipping_option_id: owner.shippingOptionId },
                        intruder.headers
                    )
                    const outbound = await send(
                        `/vendor/exchanges/${exchangeId}/outbound/shipping-method`,
                        { shipping_option_id: owner.shippingOptionId },
                        intruder.headers
                    )

                    expect(await shippingAddsOn(intruder.orderId)).toHaveLength(0)
                    expectRefused(
                        inbound,
                        shippingOptionNotFound(owner.shippingOptionId)
                    )
                    expectRefused(
                        outbound,
                        shippingOptionNotFound(owner.shippingOptionId)
                    )
                })
            })

            describe("lines added to an order", () => {
                // An added line carries its offer in metadata.offer_id until the
                // confirm subscriber links it; a variant line kept the request's
                // own metadata, and every later confirmed edit reserves stock for
                // each line through its offer.
                it("POST /vendor/order-edits/:id/items cannot tie a line to another store's offer through its metadata", async () => {
                    const {
                        data: [ownOffer],
                    } = await query().graph({
                        entity: "offer",
                        fields: ["id", "variant_id"],
                        filters: { id: intruder.offerId },
                    })

                    const confirmEdit = async (items: unknown[]) => {
                        await send(
                            `/vendor/order-edits`,
                            { order_id: intruder.orderId },
                            intruder.headers
                        )
                        const added = await send(
                            `/vendor/order-edits/${intruder.orderId}/items`,
                            { items },
                            intruder.headers
                        )
                        expect(added.status).toEqual(200)
                        await send(
                            `/vendor/order-edits/${intruder.orderId}/request`,
                            {},
                            intruder.headers
                        )
                        const confirmed = await send(
                            `/vendor/order-edits/${intruder.orderId}/confirm`,
                            {},
                            intruder.headers
                        )
                        expect(confirmed.status).toEqual(200)
                    }

                    const linesOf = async () => {
                        const {
                            data: [order],
                        } = await query().graph({
                            entity: "order",
                            fields: ["id", "items.id", "items.offer.id"],
                            filters: { id: intruder.orderId },
                        })
                        return (
                            order as {
                                items: { id: string; offer?: { id?: string } | null }[]
                            }
                        ).items
                    }

                    const addedOwnLines = (
                        lines: Awaited<ReturnType<typeof linesOf>>
                    ) =>
                        lines.filter(
                            (line) =>
                                line.id !== intruder.lineItemId &&
                                line.offer?.id === intruder.offerId
                        )

                    await confirmEdit([
                        { offer_id: intruder.offerId, quantity: 1 },
                        {
                            variant_id: (ownOffer as { variant_id: string }).variant_id,
                            quantity: 1,
                            unit_price: 1000,
                            metadata: { offer_id: owner.offerId },
                        },
                    ])

                    // A variant line is priced and linked by the store's own offer
                    // for that variant, whatever its metadata names, so both
                    // lines end on the store's own offer. The subscriber links
                    // both in one pass.
                    let lines = await linesOf()
                    for (
                        let attempt = 0;
                        attempt < 40 && addedOwnLines(lines).length < 2;
                        attempt++
                    ) {
                        await new Promise((resolve) => setTimeout(resolve, 250))
                        lines = await linesOf()
                    }
                    expect(addedOwnLines(lines)).toHaveLength(2)
                    expect(
                        lines.filter((line) => line.offer?.id === owner.offerId)
                    ).toHaveLength(0)

                    await confirmEdit([{ offer_id: intruder.offerId, quantity: 1 }])

                    const ownerReservations = await inventory().listReservationItems({
                        inventory_item_id: owner.itemId,
                    })
                    expect(ownerReservations.map((r) => r.line_item_id)).toEqual([
                        owner.lineItemId,
                    ])
                    expect(
                        (await linesOf()).filter(
                            (line) => line.offer?.id === owner.offerId
                        )
                    ).toHaveLength(0)
                })
            })

            describe("the store's own flows", () => {
                it("reserves its own item at its own warehouse for its own order line, and updates it", async () => {
                    const created = await send(
                        `/vendor/reservations`,
                        {
                            inventory_item_id: owner.itemId,
                            location_id: owner.locationId,
                            quantity: 1,
                            line_item_id: owner.lineItemId,
                        },
                        owner.headers
                    )
                    expect(created.status).toEqual(200)

                    const updated = await send(
                        `/vendor/reservations/${created.data.reservation.id}`,
                        { location_id: owner.locationId, quantity: 2 },
                        owner.headers
                    )
                    expect(updated.status).toEqual(200)
                    expect(Number(updated.data.reservation.quantity)).toEqual(2)
                })

                it("fulfils its own order from its own warehouse", async () => {
                    const response = await fulfil(owner)

                    expect(response.status).toEqual(200)
                    expect(await fulfilmentsOf(owner.orderId)).toEqual([
                        expect.objectContaining({ location_id: owner.locationId }),
                    ])
                })

                it("adds its own shipping option to an order edit", async () => {
                    const begun = await send(
                        `/vendor/order-edits`,
                        { order_id: owner.orderId },
                        owner.headers
                    )
                    expect(begun.status).toEqual(200)

                    const response = await send(
                        `/vendor/order-edits/${owner.orderId}/shipping-method`,
                        { shipping_option_id: owner.shippingOptionId },
                        owner.headers
                    )

                    expect(response.status).toEqual(200)
                    expect(await shippingAddsOn(owner.orderId)).toHaveLength(1)
                })

                it("opens and moves a return at its own warehouse, on its own shipping option", async () => {
                    const begun = await send(
                        `/vendor/returns`,
                        { order_id: owner.orderId, location_id: owner.locationId },
                        owner.headers
                    )
                    expect(begun.status).toEqual(200)

                    const updated = await send(
                        `/vendor/returns/${begun.data.return.id}`,
                        { location_id: owner.locationId },
                        owner.headers
                    )
                    expect(updated.status).toEqual(200)

                    const shipping = await send(
                        `/vendor/returns/${begun.data.return.id}/shipping-method`,
                        { shipping_option_id: owner.shippingOptionId },
                        owner.headers
                    )
                    expect(shipping.status).toEqual(200)
                    expect(await shippingAddsOn(owner.orderId)).toHaveLength(1)
                })

                it("takes claim items back at its own warehouse, on its own shipping option", async () => {
                    expect((await fulfil(owner)).status).toEqual(200)

                    const claim = await send(
                        `/vendor/claims`,
                        { type: "refund", order_id: owner.orderId },
                        owner.headers
                    )
                    const claimItems = await send(
                        `/vendor/claims/${claim.data.claim.id}/inbound/items`,
                        {
                            location_id: owner.locationId,
                            items: [{ id: owner.lineItemId, quantity: 1 }],
                        },
                        owner.headers
                    )
                    expect(claimItems.status).toEqual(200)
                    expect(await returnsOf(owner.orderId)).toEqual([
                        expect.objectContaining({ location_id: owner.locationId }),
                    ])

                    for (const leg of ["inbound", "outbound"]) {
                        const shipping = await send(
                            `/vendor/claims/${claim.data.claim.id}/${leg}/shipping-method`,
                            { shipping_option_id: owner.shippingOptionId },
                            owner.headers
                        )
                        expect(shipping.status).toEqual(200)
                    }
                    expect(await shippingAddsOn(owner.orderId)).toHaveLength(2)
                })

                it("takes exchange items back at its own warehouse, on its own shipping option", async () => {
                    expect((await fulfil(owner)).status).toEqual(200)

                    const exchange = await send(
                        `/vendor/exchanges`,
                        { order_id: owner.orderId },
                        owner.headers
                    )
                    const exchangeItems = await send(
                        `/vendor/exchanges/${exchange.data.exchange.id}/inbound/items`,
                        {
                            location_id: owner.locationId,
                            items: [{ id: owner.lineItemId, quantity: 1 }],
                        },
                        owner.headers
                    )
                    expect(exchangeItems.status).toEqual(200)
                    expect(await returnsOf(owner.orderId)).toEqual([
                        expect.objectContaining({ location_id: owner.locationId }),
                    ])

                    for (const leg of ["inbound", "outbound"]) {
                        const shipping = await send(
                            `/vendor/exchanges/${exchange.data.exchange.id}/${leg}/shipping-method`,
                            { shipping_option_id: owner.shippingOptionId },
                            owner.headers
                        )
                        expect(shipping.status).toEqual(200)
                    }
                    expect(await shippingAddsOn(owner.orderId)).toHaveLength(2)
                })
            })
        })
    },
})
