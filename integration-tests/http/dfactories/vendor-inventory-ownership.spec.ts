import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { IInventoryService, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { MercurModules } from "@mercurjs/types"
import { createSellerUser } from "../../helpers/create-seller-user"
import { createVendorProduct } from "../../helpers/create-product"

/**
 * A store writes stock only on its own inventory items, at its own
 * warehouses (R2-32 / GHSA-rcjg-5cvg-wwvj, R2-42 / GHSA-mhch-gq7f-v5p7 #4).
 *
 * These vendor routes took inventory item, stock location and inventory level
 * ids from the request and handed them to Medusa's workflows without asking
 * whose they were, so any store could:
 *
 *   - zero, inflate or delete another store's stock
 *     (`/vendor/inventory-items/location-levels/batch`, and the delete ids of
 *     `/vendor/inventory-items/:id/location-levels/batch`);
 *   - stock its own items at another store's warehouse (the same two batch
 *     routes, the single level create and update routes,
 *     `POST /vendor/inventory-items` with `location_levels`, and
 *     `stock_levels` on `POST /vendor/offers` and `/vendor/offers/batch`);
 *   - link another store's inventory item to its own offer, so its sales
 *     reserve and decrement the other store's stock
 *     (`/vendor/offers/:id/inventory-items/batch`).
 *
 * None of the ids is a secret: the public store offer API lists them. Every
 * refusal below is sent by the intruder with the owner's ids; each checks the
 * rows first, so a regression names what was written. The last block proves
 * each store's own writes still pass.
 */

jest.setTimeout(240000)

type Ground = {
    headers: any
    sellerId: string
    locationId: string
    variantId: string
    shippingProfileId: string
    offerId: string
    /** The offer's inventory item, stocked 10 at `locationId`. */
    itemId: string
    levelId: string
    /** An inventory item of the same store with no level anywhere. */
    spareItemId: string
}

medusaIntegrationTestRunner({
    testSuite: ({ getContainer, api }) => {
        describe("Vendor - stock is written only on the store's own items and warehouses", () => {
            let appContainer: MedusaContainer
            let owner: Ground
            let intruder: Ground

            let tagCounter = 0

            const inventory = () =>
                appContainer.resolve<IInventoryService>(Modules.INVENTORY)

            const levelsOf = (itemId: string, locationId?: string) =>
                inventory().listInventoryLevels({
                    inventory_item_id: itemId,
                    ...(locationId ? { location_id: locationId } : {}),
                })

            const stockedAt = async (itemId: string, locationId: string) => {
                const [level] = await levelsOf(itemId, locationId)
                return level ? Number(level.stocked_quantity) : undefined
            }

            const linkedItemIds = async (offerId: string) => {
                const query = appContainer.resolve(ContainerRegistrationKeys.QUERY)
                const { data } = await query.graph({
                    entity: "offer",
                    fields: ["id", "inventory_items.id"],
                    filters: { id: offerId },
                })
                return (
                    (data[0] as { inventory_items?: { id: string }[] })
                        ?.inventory_items ?? []
                ).map((item) => item.id)
            }

            const weightOf = async (offerId: string, itemId: string) => {
                const query = appContainer.resolve(ContainerRegistrationKeys.QUERY)
                const { data } = await query.graph({
                    entity: "offer",
                    fields: [
                        "inventory_item_link.inventory_item_id",
                        "inventory_item_link.required_quantity",
                    ],
                    filters: { id: offerId },
                })
                return (
                    data[0] as {
                        inventory_item_link?: {
                            inventory_item_id: string
                            required_quantity: number
                        }[]
                    }
                )?.inventory_item_link?.find(
                    (link) => link.inventory_item_id === itemId
                )?.required_quantity
            }

            const offersWithSku = async (sellerId: string, sku: string) => {
                const query = appContainer.resolve(ContainerRegistrationKeys.QUERY)
                const { data } = await query.graph({
                    entity: "offer",
                    fields: ["id"],
                    filters: { seller_id: sellerId, sku },
                })
                return data
            }

            const itemCountOf = async (sellerId: string) => {
                const query = appContainer.resolve(ContainerRegistrationKeys.QUERY)
                const { data } = await query.graph({
                    entity: "inventory_item_seller",
                    fields: ["inventory_item_id"],
                    filters: { seller_id: sellerId },
                })
                return data.length
            }

            const createGround = async (
                headers: any,
                sellerId: string
            ): Promise<Ground> => {
                const tag = `${Date.now()}_${++tagCounter}`

                const location = (
                    await api.post(
                        `/vendor/stock-locations`,
                        { name: `Warehouse ${tag}` },
                        headers
                    )
                ).data.stock_location

                const product = await createVendorProduct(api, headers, {
                    title: `Product ${tag}`,
                    sku: `VAR-${tag}`,
                })

                const profile = (
                    await api.post(
                        `/vendor/shipping-profiles`,
                        { name: `Profile ${tag}`, type: "default" },
                        headers
                    )
                ).data.shipping_profile

                const offer = (
                    await api.post(
                        `/vendor/offers`,
                        {
                            sku: `OFFER-${tag}`,
                            variant_id: product.variants[0].id,
                            shipping_profile_id: profile.id,
                            inventory_items: [
                                {
                                    stock_levels: [
                                        {
                                            location_id: location.id,
                                            stocked_quantity: 10,
                                        },
                                    ],
                                },
                            ],
                            prices: [{ amount: 1000, currency_code: "usd" }],
                        },
                        headers
                    )
                ).data.offer

                const itemId = offer.inventory_items[0].id as string
                const [level] = await levelsOf(itemId, location.id)

                const spareItemId = (
                    await api.post(
                        `/vendor/inventory-items`,
                        { title: `Spare ${tag}` },
                        headers
                    )
                ).data.inventory_item.id as string

                return {
                    headers,
                    sellerId,
                    locationId: location.id,
                    variantId: product.variants[0].id,
                    shippingProfileId: profile.id,
                    offerId: offer.id,
                    itemId,
                    levelId: level.id,
                    spareItemId,
                }
            }

            const offerBody = (
                ground: Ground,
                sku: string,
                locationId: string
            ) => ({
                sku,
                variant_id: ground.variantId,
                shipping_profile_id: ground.shippingProfileId,
                inventory_items: [
                    {
                        stock_levels: [
                            { location_id: locationId, stocked_quantity: 5 },
                        ],
                    },
                ],
                prices: [{ amount: 1500, currency_code: "usd" }],
            })

            const send = (path: string, body: unknown, headers: any) =>
                api.post(path, body, headers).catch((e: any) => e.response)

            const expectRefused = (response: any, message: string) => {
                expect(response.status).toEqual(404)
                expect(response.data.message).toEqual(message)
            }

            const itemNotFound = (itemId: string) =>
                `Inventory item with id: ${itemId} was not found`
            const locationNotFound = (locationId: string) =>
                `Stock location with id: ${locationId} was not found`

            // Every fixture is built here: the runner snapshots the database
            // after this hook and restores it before each test.
            beforeAll(async () => {
                appContainer = getContainer()

                const ownerUser = await createSellerUser(appContainer, {
                    email: "stock-owner@test.com",
                    name: "Stock Owner",
                })
                const intruderUser = await createSellerUser(appContainer, {
                    email: "stock-intruder@test.com",
                    name: "Stock Intruder",
                })

                owner = await createGround(
                    ownerUser.headers,
                    (ownerUser.seller as { id: string }).id
                )
                intruder = await createGround(
                    intruderUser.headers,
                    (intruderUser.seller as { id: string }).id
                )

                // A level the intruder's item already has at the owner's
                // warehouse, as the open routes let any store plant one. Updates
                // need an existing level, so this is what they would aim at.
                await inventory().createInventoryLevels([
                    {
                        inventory_item_id: intruder.itemId,
                        location_id: owner.locationId,
                        stocked_quantity: 3,
                    },
                ])
            })

            describe("POST /vendor/inventory-items/location-levels/batch", () => {
                const path = `/vendor/inventory-items/location-levels/batch`

                it("refuses to change another store's stock", async () => {
                    const response = await send(
                        path,
                        {
                            update: [
                                {
                                    inventory_item_id: owner.itemId,
                                    location_id: owner.locationId,
                                    stocked_quantity: 0,
                                },
                            ],
                        },
                        intruder.headers
                    )

                    expect(await stockedAt(owner.itemId, owner.locationId)).toEqual(
                        10
                    )
                    expectRefused(response, itemNotFound(owner.itemId))
                })

                it("refuses to delete another store's level, force or not", async () => {
                    const response = await send(
                        path,
                        { delete: [owner.levelId], force: true },
                        intruder.headers
                    )

                    expect(await stockedAt(owner.itemId, owner.locationId)).toEqual(
                        10
                    )
                    expectRefused(response, itemNotFound(owner.itemId))
                })

                it("refuses to stock another store's item", async () => {
                    const response = await send(
                        path,
                        {
                            create: [
                                {
                                    inventory_item_id: owner.itemId,
                                    location_id: intruder.locationId,
                                    stocked_quantity: 50,
                                },
                            ],
                        },
                        intruder.headers
                    )

                    expect(await levelsOf(owner.itemId)).toHaveLength(1)
                    expectRefused(response, itemNotFound(owner.itemId))
                })

                it("refuses to stock the caller's own item at another store's warehouse", async () => {
                    const response = await send(
                        path,
                        {
                            create: [
                                {
                                    inventory_item_id: intruder.spareItemId,
                                    location_id: owner.locationId,
                                    stocked_quantity: 50,
                                },
                            ],
                        },
                        intruder.headers
                    )

                    expect(await levelsOf(intruder.spareItemId)).toHaveLength(0)
                    expectRefused(response, locationNotFound(owner.locationId))
                })

                it("refuses to restock a level the caller holds at another store's warehouse", async () => {
                    const response = await send(
                        path,
                        {
                            update: [
                                {
                                    inventory_item_id: intruder.itemId,
                                    location_id: owner.locationId,
                                    stocked_quantity: 99,
                                },
                            ],
                        },
                        intruder.headers
                    )

                    expect(
                        await stockedAt(intruder.itemId, owner.locationId)
                    ).toEqual(3)
                    expectRefused(response, locationNotFound(owner.locationId))
                })

                it("writes nothing when one row of the batch is foreign", async () => {
                    const response = await send(
                        path,
                        {
                            update: [
                                {
                                    inventory_item_id: intruder.itemId,
                                    location_id: intruder.locationId,
                                    stocked_quantity: 42,
                                },
                            ],
                            create: [
                                {
                                    inventory_item_id: intruder.spareItemId,
                                    location_id: owner.locationId,
                                    stocked_quantity: 50,
                                },
                            ],
                        },
                        intruder.headers
                    )

                    expect(await levelsOf(intruder.spareItemId)).toHaveLength(0)
                    expect(
                        await stockedAt(intruder.itemId, intruder.locationId)
                    ).toEqual(10)
                    expectRefused(response, locationNotFound(owner.locationId))
                })

                // An empty id passes the body schema and names no row, so the
                // checks must not read it as one that passed: Medusa opens a
                // level at warehouse "" without asking whether it exists.
                it("refuses an empty warehouse, item or level id", async () => {
                    const emptyWarehouse = await send(
                        path,
                        {
                            create: [
                                {
                                    inventory_item_id: intruder.spareItemId,
                                    location_id: "",
                                    stocked_quantity: 1,
                                },
                            ],
                        },
                        intruder.headers
                    )
                    const emptyItem = await send(
                        path,
                        {
                            create: [
                                {
                                    inventory_item_id: "",
                                    location_id: intruder.locationId,
                                    stocked_quantity: 1,
                                },
                            ],
                        },
                        intruder.headers
                    )
                    const emptyLevel = await send(
                        path,
                        { delete: [""] },
                        intruder.headers
                    )

                    expect(await levelsOf(intruder.spareItemId)).toHaveLength(0)
                    expectRefused(emptyWarehouse, locationNotFound(""))
                    expectRefused(emptyItem, itemNotFound(""))
                    expectRefused(
                        emptyLevel,
                        "Inventory level with id:  was not found"
                    )
                })

                // This schema has no `id` on a row, so one sent anyway is
                // dropped before Medusa could aim the update with it.
                it("ignores a level id in an update row", async () => {
                    const response = await send(
                        path,
                        {
                            update: [
                                {
                                    id: owner.levelId,
                                    inventory_item_id: intruder.itemId,
                                    location_id: intruder.locationId,
                                    stocked_quantity: 0,
                                },
                            ],
                        },
                        intruder.headers
                    )

                    expect(await levelsOf(owner.itemId)).toEqual([
                        expect.objectContaining({
                            id: owner.levelId,
                            location_id: owner.locationId,
                        }),
                    ])
                    expect(await stockedAt(owner.itemId, owner.locationId)).toEqual(
                        10
                    )
                    expect(
                        await stockedAt(intruder.itemId, intruder.locationId)
                    ).toEqual(0)
                    expect(response.status).toEqual(200)
                })
            })

            describe("POST /vendor/inventory-items/:id/location-levels/batch", () => {
                const path = (itemId: string) =>
                    `/vendor/inventory-items/${itemId}/location-levels/batch`

                it("refuses to delete another store's level through the caller's own item", async () => {
                    const response = await send(
                        path(intruder.itemId),
                        { delete: [owner.levelId], force: true },
                        intruder.headers
                    )

                    expect(await stockedAt(owner.itemId, owner.locationId)).toEqual(
                        10
                    )
                    expectRefused(response, itemNotFound(owner.itemId))
                })

                it("refuses to open a level at another store's warehouse", async () => {
                    const response = await send(
                        path(intruder.spareItemId),
                        {
                            create: [
                                { location_id: owner.locationId, stocked_quantity: 5 },
                            ],
                        },
                        intruder.headers
                    )

                    expect(await levelsOf(intruder.spareItemId)).toHaveLength(0)
                    expectRefused(response, locationNotFound(owner.locationId))
                })

                it("refuses to restock a level the caller holds at another store's warehouse", async () => {
                    const response = await send(
                        path(intruder.itemId),
                        {
                            update: [
                                { location_id: owner.locationId, stocked_quantity: 99 },
                            ],
                        },
                        intruder.headers
                    )

                    expect(
                        await stockedAt(intruder.itemId, owner.locationId)
                    ).toEqual(3)
                    expectRefused(response, locationNotFound(owner.locationId))
                })

                // Medusa resolves the level from item and location, then lets a
                // body `id` override it. The update lands on the caller's own
                // level at that warehouse, whatever level the id names.
                it("updates the caller's level at its warehouse, whatever level id the row names", async () => {
                    const response = await send(
                        path(intruder.itemId),
                        {
                            update: [
                                {
                                    id: owner.levelId,
                                    location_id: intruder.locationId,
                                    stocked_quantity: 0,
                                },
                            ],
                        },
                        intruder.headers
                    )

                    expect(await levelsOf(owner.itemId)).toEqual([
                        expect.objectContaining({
                            id: owner.levelId,
                            location_id: owner.locationId,
                        }),
                    ])
                    expect(await stockedAt(owner.itemId, owner.locationId)).toEqual(
                        10
                    )
                    expect(
                        await stockedAt(intruder.itemId, intruder.locationId)
                    ).toEqual(0)
                    expect(response.status).toEqual(200)
                })

                // Deleting the caller's own level in the same batch frees the
                // unique (item, warehouse) slot, and Medusa runs the update and
                // the delete side by side: the owner's level was now and then
                // moved onto the caller's item at stock 0.
                it("never moves another store's level, raced against a delete of the caller's own", async () => {
                    for (let attempt = 0; attempt < 30; attempt++) {
                        let [own] = await levelsOf(
                            intruder.itemId,
                            intruder.locationId
                        )
                        if (!own) {
                            ;[own] = await inventory().createInventoryLevels([
                                {
                                    inventory_item_id: intruder.itemId,
                                    location_id: intruder.locationId,
                                    stocked_quantity: 1,
                                },
                            ])
                        }

                        await send(
                            path(intruder.itemId),
                            {
                                update: [
                                    {
                                        id: owner.levelId,
                                        location_id: intruder.locationId,
                                        stocked_quantity: 0,
                                    },
                                ],
                                delete: [own.id],
                                force: true,
                            },
                            intruder.headers
                        )

                        expect(await levelsOf(owner.itemId)).toEqual([
                            expect.objectContaining({
                                id: owner.levelId,
                                location_id: owner.locationId,
                            }),
                        ])
                        expect(
                            await stockedAt(owner.itemId, owner.locationId)
                        ).toEqual(10)
                    }
                })
            })

            describe("single level routes", () => {
                it("POST /vendor/inventory-items/:id/location-levels refuses another store's warehouse", async () => {
                    const response = await send(
                        `/vendor/inventory-items/${intruder.spareItemId}/location-levels`,
                        { location_id: owner.locationId, stocked_quantity: 5 },
                        intruder.headers
                    )

                    expect(await levelsOf(intruder.spareItemId)).toHaveLength(0)
                    expectRefused(response, locationNotFound(owner.locationId))
                })

                it("POST /vendor/inventory-items/:id/location-levels/:location_id refuses another store's warehouse", async () => {
                    const response = await send(
                        `/vendor/inventory-items/${intruder.itemId}/location-levels/${owner.locationId}`,
                        { stocked_quantity: 99 },
                        intruder.headers
                    )

                    expect(
                        await stockedAt(intruder.itemId, owner.locationId)
                    ).toEqual(3)
                    expectRefused(response, locationNotFound(owner.locationId))
                })

                it("POST /vendor/inventory-items refuses location_levels at another store's warehouse", async () => {
                    const itemsBefore = await itemCountOf(intruder.sellerId)

                    const response = await send(
                        `/vendor/inventory-items`,
                        {
                            title: "Planted",
                            location_levels: [
                                { location_id: owner.locationId, stocked_quantity: 5 },
                            ],
                        },
                        intruder.headers
                    )

                    expect(await itemCountOf(intruder.sellerId)).toEqual(itemsBefore)
                    expectRefused(response, locationNotFound(owner.locationId))
                })
            })

            describe("offers", () => {
                it("POST /vendor/offers/:id/inventory-items/batch refuses to link another store's item", async () => {
                    const response = await send(
                        `/vendor/offers/${intruder.offerId}/inventory-items/batch`,
                        { create: [{ inventory_item_id: owner.itemId }] },
                        intruder.headers
                    )

                    expect(await linkedItemIds(intruder.offerId)).toEqual([
                        intruder.itemId,
                    ])
                    expectRefused(response, itemNotFound(owner.itemId))
                })

                // The link module already refuses to re-weigh a link that does
                // not exist; this keeps another store's item out of it.
                it("POST /vendor/offers/:id/inventory-items/batch refuses to re-weigh another store's item", async () => {
                    const response = await send(
                        `/vendor/offers/${intruder.offerId}/inventory-items/batch`,
                        {
                            update: [
                                { inventory_item_id: owner.itemId, required_quantity: 2 },
                            ],
                        },
                        intruder.headers
                    )

                    expect(await linkedItemIds(intruder.offerId)).toEqual([
                        intruder.itemId,
                    ])
                    expect(response.status).toEqual(404)
                })

                // Without a link Medusa refuses the update by itself, so the
                // test above passes with or without the check. A store that
                // linked another store's item while the route was open still
                // holds the link, and its weight sets how much of that store's
                // stock each sale reserves.
                it("POST /vendor/offers/:id/inventory-items/batch refuses to re-weigh another store's item already on its offer", async () => {
                    await appContainer.resolve(ContainerRegistrationKeys.LINK).create({
                        [MercurModules.OFFER]: { offer_id: intruder.offerId },
                        [Modules.INVENTORY]: { inventory_item_id: owner.itemId },
                        data: { required_quantity: 1 },
                    })

                    const response = await send(
                        `/vendor/offers/${intruder.offerId}/inventory-items/batch`,
                        {
                            update: [
                                { inventory_item_id: owner.itemId, required_quantity: 5 },
                            ],
                        },
                        intruder.headers
                    )

                    expect(await weightOf(intruder.offerId, owner.itemId)).toEqual(1)
                    expectRefused(response, itemNotFound(owner.itemId))
                })

                it("POST /vendor/offers refuses stock at another store's warehouse", async () => {
                    const response = await send(
                        `/vendor/offers`,
                        offerBody(intruder, "FOREIGN-WAREHOUSE", owner.locationId),
                        intruder.headers
                    )

                    expect(
                        await offersWithSku(intruder.sellerId, "FOREIGN-WAREHOUSE")
                    ).toHaveLength(0)
                    expectRefused(response, locationNotFound(owner.locationId))
                })

                it("POST /vendor/offers/batch refuses a batch with stock at another store's warehouse", async () => {
                    const response = await send(
                        `/vendor/offers/batch`,
                        {
                            offers: [
                                offerBody(intruder, "OWN-WAREHOUSE", intruder.locationId),
                                offerBody(intruder, "FOREIGN-WAREHOUSE", owner.locationId),
                            ],
                        },
                        intruder.headers
                    )

                    expect(
                        await offersWithSku(intruder.sellerId, "OWN-WAREHOUSE")
                    ).toHaveLength(0)
                    expect(
                        await offersWithSku(intruder.sellerId, "FOREIGN-WAREHOUSE")
                    ).toHaveLength(0)
                    expectRefused(response, locationNotFound(owner.locationId))
                })
            })

            describe("the store's own writes", () => {
                it("level batch: creates, updates and deletes the store's own levels", async () => {
                    const created = await send(
                        `/vendor/inventory-items/location-levels/batch`,
                        {
                            create: [
                                {
                                    inventory_item_id: owner.spareItemId,
                                    location_id: owner.locationId,
                                    stocked_quantity: 4,
                                },
                            ],
                            update: [
                                {
                                    inventory_item_id: owner.itemId,
                                    location_id: owner.locationId,
                                    stocked_quantity: 7,
                                },
                            ],
                        },
                        owner.headers
                    )
                    expect(created.status).toEqual(200)
                    expect(await stockedAt(owner.spareItemId, owner.locationId)).toEqual(
                        4
                    )
                    expect(await stockedAt(owner.itemId, owner.locationId)).toEqual(7)

                    const [spareLevel] = await levelsOf(
                        owner.spareItemId,
                        owner.locationId
                    )
                    const deleted = await send(
                        `/vendor/inventory-items/location-levels/batch`,
                        { delete: [spareLevel.id], force: true },
                        owner.headers
                    )
                    expect(deleted.status).toEqual(200)
                    expect(await levelsOf(owner.spareItemId)).toHaveLength(0)
                })

                it("item level batch: creates, updates and deletes the store's own levels", async () => {
                    const created = await send(
                        `/vendor/inventory-items/${owner.spareItemId}/location-levels/batch`,
                        {
                            create: [
                                { location_id: owner.locationId, stocked_quantity: 4 },
                            ],
                        },
                        owner.headers
                    )
                    expect(created.status).toEqual(200)

                    const updated = await send(
                        `/vendor/inventory-items/${owner.spareItemId}/location-levels/batch`,
                        {
                            update: [
                                { location_id: owner.locationId, stocked_quantity: 6 },
                            ],
                        },
                        owner.headers
                    )
                    expect(updated.status).toEqual(200)
                    expect(await stockedAt(owner.spareItemId, owner.locationId)).toEqual(
                        6
                    )

                    const [spareLevel] = await levelsOf(
                        owner.spareItemId,
                        owner.locationId
                    )
                    const deleted = await send(
                        `/vendor/inventory-items/${owner.spareItemId}/location-levels/batch`,
                        { delete: [spareLevel.id], force: true },
                        owner.headers
                    )
                    expect(deleted.status).toEqual(200)
                    expect(await levelsOf(owner.spareItemId)).toHaveLength(0)
                })

                it("single level routes and item create take the store's own warehouse", async () => {
                    const created = await send(
                        `/vendor/inventory-items/${owner.spareItemId}/location-levels`,
                        { location_id: owner.locationId, stocked_quantity: 2 },
                        owner.headers
                    )
                    expect(created.status).toEqual(200)

                    const updated = await send(
                        `/vendor/inventory-items/${owner.spareItemId}/location-levels/${owner.locationId}`,
                        { stocked_quantity: 8 },
                        owner.headers
                    )
                    expect(updated.status).toEqual(200)
                    expect(await stockedAt(owner.spareItemId, owner.locationId)).toEqual(
                        8
                    )

                    const item = await send(
                        `/vendor/inventory-items`,
                        {
                            title: "Own stocked item",
                            location_levels: [
                                { location_id: owner.locationId, stocked_quantity: 9 },
                            ],
                        },
                        owner.headers
                    )
                    expect(item.status).toEqual(200)
                    expect(
                        await stockedAt(item.data.inventory_item.id, owner.locationId)
                    ).toEqual(9)
                })

                it("links and re-weighs the store's own item on its own offer", async () => {
                    const created = await send(
                        `/vendor/offers/${owner.offerId}/inventory-items/batch`,
                        { create: [{ inventory_item_id: owner.spareItemId }] },
                        owner.headers
                    )
                    expect(created.status).toEqual(200)
                    expect((await linkedItemIds(owner.offerId)).sort()).toEqual(
                        [owner.itemId, owner.spareItemId].sort()
                    )

                    const updated = await send(
                        `/vendor/offers/${owner.offerId}/inventory-items/batch`,
                        {
                            update: [
                                { inventory_item_id: owner.spareItemId, required_quantity: 3 },
                            ],
                        },
                        owner.headers
                    )
                    expect(updated.status).toEqual(200)
                })

                it("opens offers stocked at the store's own warehouse, one or a batch", async () => {
                    const single = await send(
                        `/vendor/offers`,
                        offerBody(owner, "OWN-SINGLE", owner.locationId),
                        owner.headers
                    )
                    expect(single.status).toEqual(201)
                    expect(
                        await stockedAt(
                            single.data.offer.inventory_items[0].id,
                            owner.locationId
                        )
                    ).toEqual(5)

                    const batch = await send(
                        `/vendor/offers/batch`,
                        {
                            offers: [
                                offerBody(owner, "OWN-BATCH-1", owner.locationId),
                                offerBody(owner, "OWN-BATCH-2", owner.locationId),
                            ],
                        },
                        owner.headers
                    )
                    expect(batch.status).toEqual(201)
                    expect(batch.data.offers).toHaveLength(2)
                })

                it("checks a batch of 25 of the store's own items in one request", async () => {
                    const itemIds: string[] = await Promise.all(
                        Array.from({ length: 25 }, async (_, i) => {
                            const created = await send(
                                `/vendor/inventory-items`,
                                {
                                    title: `Bulk ${i}`,
                                    location_levels: [
                                        { location_id: owner.locationId, stocked_quantity: 1 },
                                    ],
                                },
                                owner.headers
                            )
                            return created.data.inventory_item.id
                        })
                    )

                    const response = await send(
                        `/vendor/inventory-items/location-levels/batch`,
                        {
                            update: itemIds.map((itemId) => ({
                                inventory_item_id: itemId,
                                location_id: owner.locationId,
                                stocked_quantity: 2,
                            })),
                        },
                        owner.headers
                    )

                    expect(response.status).toEqual(200)
                    expect(response.data.updated).toHaveLength(25)
                })
            })
        })
    },
})
