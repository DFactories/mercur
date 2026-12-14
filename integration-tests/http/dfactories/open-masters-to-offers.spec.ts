process.env.MEDUSA_FF_PRODUCT_REQUEST = "true"

import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { IProductModuleService, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import {
  adminHeaders,
  createAdminUser,
} from "../../helpers/create-admin-user"
import { createSellerUser } from "../../helpers/create-seller-user"

/**
 * Owner's rule, 2026-12-14: any store may offer on any master product, and no
 * store may change another store's offer, price or stock.
 *
 * Until that rule a product the operator made for a store
 * (`POST /admin/products` with `seller_ids`, how the importer filed every
 * producer's catalogue) could be offered on by that store alone: the
 * `product_seller` row was a selling allowlist, so the supply store could sell
 * none of the producers' products. The row now only names the store the
 * product was made for, which sees it as a draft and changes it (owner's
 * decision, 2026-11-23). Once published, every store may offer on it.
 *
 * Run with the product-request flag on, as in production, so even the maker's
 * change waits for the operator. A store that only offers files no change to
 * a product made for another store; a master a store made itself still takes
 * any store's request, as before.
 */

jest.setTimeout(180000)

type Store = { id: string; headers: any; locationId: string; profileId: string }

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Open master products: every store offers, none changes another's", () => {
      let container: MedusaContainer
      let maker: Store
      let supplier: Store
      let master: any
      let makerOffer: any
      let seq = 0

      const call = (request: Promise<any>) =>
        request.catch((e: { response: any }) => e.response)

      const setUpStore = async (email: string, name: string): Promise<Store> => {
        const created = await createSellerUser(container, { email, name })
        const location = (
          await api.post(`/vendor/stock-locations`, { name: `${name} WH` }, created.headers)
        ).data.stock_location
        const profile = (
          await api.post(
            `/vendor/shipping-profiles`,
            { name: `${name} Profile`, type: "default" },
            created.headers
          )
        ).data.shipping_profile

        return {
          id: (created.seller as { id: string }).id,
          headers: created.headers,
          locationId: location.id,
          profileId: profile.id,
        }
      }

      const madeByOperatorFor = async (store: Store, title: string, status: string) =>
        (
          await api.post(
            `/admin/products`,
            { title, status, seller_ids: [store.id], variants: [{ title: "Default" }] },
            adminHeaders
          )
        ).data.product

      const offerBody = (store: Store, variantId: string, amount: number) => {
        const tag = `${++seq}`
        return {
          sku: `OPEN-${store.id}-${tag}`,
          variant_id: variantId,
          shipping_profile_id: store.profileId,
          inventory_items: [
            {
              title: `Open inventory ${tag}`,
              stock_levels: [{ location_id: store.locationId, stocked_quantity: 10 }],
            },
          ],
          prices: [{ amount, currency_code: "usd" }],
        }
      }

      const createOffer = (store: Store, variantId: string, amount: number) =>
        call(api.post(`/vendor/offers`, offerBody(store, variantId, amount), store.headers))

      const ids = (rows: { id: string }[]) => rows.map((row) => row.id)

      const makerOfferNow = async () =>
        (await api.get(`/vendor/offers/${makerOffer.id}`, maker.headers)).data.offer

      const stockOf = async (inventoryItemId: string, locationId: string) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "inventory_level",
          fields: ["stocked_quantity"],
          filters: { inventory_item_id: inventoryItemId, location_id: locationId },
        })
        return (data[0] as { stocked_quantity: number } | undefined)?.stocked_quantity
      }

      beforeEach(async () => {
        container = getContainer()
        await createAdminUser(dbConnection, adminHeaders, container)
        maker = await setUpStore("open-maker@test.com", "Producer")
        supplier = await setUpStore("open-supplier@test.com", "Supply")

        master = await madeByOperatorFor(maker, "Producer master", "published")
        makerOffer = (await createOffer(maker, master.variants[0].id, 1000)).data.offer
      })

      it("lets a store list, read and offer on a master the operator made for another store", async () => {
        const listed = await api.get(`/vendor/products?limit=100`, supplier.headers)
        expect(ids(listed.data.products)).toContain(master.id)
        const read = await call(api.get(`/vendor/products/${master.id}`, supplier.headers))
        expect(read.status).toEqual(200)
        const variants = await api.get(`/vendor/product-variants?limit=100`, supplier.headers)
        expect(ids(variants.data.variants)).toContain(master.variants[0].id)

        const single = await createOffer(supplier, master.variants[0].id, 2000)
        expect(single.status).toEqual(201)
        expect(single.data.offer.product_id).toEqual(master.id)

        const second = await madeByOperatorFor(maker, "Second master", "published")
        const batch = await call(
          api.post(
            `/vendor/offers/batch`,
            { offers: [offerBody(supplier, second.variants[0].id, 2000)] },
            supplier.headers
          )
        )
        expect(batch.status).toEqual(201)

        const third = await madeByOperatorFor(maker, "Third master", "published")
        const { data } = await api.post(
          `/admin/offer-drafts`,
          {
            offer_drafts: [
              {
                seller_id: supplier.id,
                product_id: third.id,
                variant_id: third.variants[0].id,
                external_id: "open-masters-1",
              },
            ],
          },
          adminHeaders
        )
        expect(data.results[0].outcome).toEqual("created")
      })

      it("keeps a draft made for one store away from the others", async () => {
        const draft = await madeByOperatorFor(maker, "Producer draft", "draft")

        const listed = await api.get(`/vendor/products?limit=100`, supplier.headers)
        expect(ids(listed.data.products)).not.toContain(draft.id)
        expect(ids((await api.get(`/vendor/products?limit=100`, maker.headers)).data.products)).toContain(draft.id)

        const statuses = await Promise.all([
          call(api.get(`/vendor/products/${draft.id}`, supplier.headers)),
          createOffer(supplier, draft.variants[0].id, 2000),
          call(api.post(`/vendor/products/${draft.id}`, { title: "Taken over" }, supplier.headers)),
          call(api.delete(`/vendor/products/${draft.id}`, supplier.headers)),
        ]).then((responses) => responses.map((r) => r.status))
        expect(statuses).toEqual([404, 404, 404, 404])

        const products = container.resolve<IProductModuleService>(Modules.PRODUCT)
        expect((await products.retrieveProduct(draft.id)).title).toEqual("Producer draft")
      })

      it("refuses every write to another store's offer, price or stock", async () => {
        const own = (await createOffer(supplier, master.variants[0].id, 2000)).data.offer
        const makerPrice = makerOffer.prices[0]
        const makerItem = makerOffer.inventory_items[0].id

        const update = await call(
          api.post(
            `/vendor/offers/${makerOffer.id}`,
            { prices: [{ id: makerPrice.id, amount: 1, currency_code: "usd" }] },
            supplier.headers
          )
        )
        expect(update.status).toEqual(404)

        // The variant's one price set holds both offers' rows.
        const throughOwnOffer = await call(
          api.post(
            `/vendor/offers/${own.id}`,
            { prices: [{ id: makerPrice.id, amount: 1, currency_code: "usd" }] },
            supplier.headers
          )
        )
        expect(throughOwnOffer.status).toEqual(400)

        const stock = await call(
          api.post(
            `/vendor/inventory-items/location-levels/batch`,
            {
              update: [
                { inventory_item_id: makerItem, location_id: maker.locationId, stocked_quantity: 0 },
              ],
            },
            supplier.headers
          )
        )
        expect(stock.status).toEqual(404)

        const relink = await call(
          api.post(
            `/vendor/offers/${makerOffer.id}/inventory-items/batch`,
            { delete: [makerItem] },
            supplier.headers
          )
        )
        expect(relink.status).toEqual(404)

        const priceList = await call(
          api.post(
            `/vendor/price-lists`,
            {
              title: "Undercut",
              description: "another store's offer",
              type: "override",
              status: "active",
              prices: [
                {
                  variant_id: master.variants[0].id,
                  currency_code: "usd",
                  amount: 1,
                  rules: { offer_id: makerOffer.id },
                },
              ],
            },
            supplier.headers
          )
        )
        expect(priceList.status).toEqual(404)

        const remove = await call(api.delete(`/vendor/offers/${makerOffer.id}`, supplier.headers))
        expect(remove.status).toEqual(404)

        const after = await makerOfferNow()
        expect(after.prices.map((p: { id: string; amount: number }) => [p.id, p.amount])).toEqual([
          [makerPrice.id, 1000],
        ])
        expect(after.inventory_items.map((i: { id: string }) => i.id)).toEqual([
          makerItem,
        ])
        expect(await stockOf(makerItem, maker.locationId)).toEqual(10)
      })

      it("leaves the product's changes to its maker: a store that only offers files none", async () => {
        await createOffer(supplier, master.variants[0].id, 2000)
        const products = container.resolve<IProductModuleService>(Modules.PRODUCT)
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const [category] = await products.createProductCategories([
          { name: "Supply category", is_active: true },
        ])

        const refused = [
          await call(
            api.post(`/vendor/products/${master.id}`, { title: "Renamed by supply" }, supplier.headers)
          ),
          await call(api.delete(`/vendor/products/${master.id}`, supplier.headers)),
          await call(
            api.post(`/vendor/products/${master.id}/variants`, { title: "Supply variant" }, supplier.headers)
          ),
          await call(
            api.post(
              `/vendor/product-categories/${category.id}/products`,
              { add: [master.id] },
              supplier.headers
            )
          ),
        ]
        expect(refused.map((r) => r.status)).toEqual([404, 404, 404, 404])

        const { data: filed } = await query.graph({
          entity: "product_change",
          fields: ["id"],
          filters: { product_id: master.id, created_by: supplier.id },
        })
        expect(filed).toEqual([])
        const { data } = await query.graph({
          entity: "product",
          fields: ["title", "categories.id", "variants.id"],
          filters: { id: master.id },
        })
        const product = data[0] as {
          title: string
          categories?: unknown[]
          variants: unknown[]
        }
        expect(product.title).toEqual("Producer master")
        expect(product.categories ?? []).toEqual([])
        expect(product.variants).toHaveLength(1)

        // The maker still files its change, which waits for the operator.
        const asked = await call(
          api.post(`/vendor/products/${master.id}`, { title: "Renamed by maker" }, maker.headers)
        )
        expect(asked.status).toEqual(202)
        expect(asked.data.product_change.status).toEqual("pending")
        expect((await products.retrieveProduct(master.id)).title).toEqual("Producer master")
      })

      it("still lets any store ask for a change to a master a store made itself, which waits for the operator", async () => {
        // No `product_seller` row: the store made it through its own route.
        const made = await call(
          api.post(
            `/vendor/products`,
            { title: "Store-made master", variants: [{ title: "Default" }] },
            maker.headers
          )
        )
        expect(made.status).toEqual(201)
        const products = container.resolve<IProductModuleService>(Modules.PRODUCT)
        await products.updateProducts(made.data.product.id, { status: "published" })

        const asked = await call(
          api.post(
            `/vendor/products/${made.data.product.id}`,
            { title: "Renamed by supply" },
            supplier.headers
          )
        )
        expect(asked.status).toEqual(202)
        expect(asked.data.product_change.status).toEqual("pending")
        expect((await products.retrieveProduct(made.data.product.id)).title).toEqual(
          "Store-made master"
        )
      })

      it("keeps the maker from pulling the product from under another store's offer", async () => {
        await createOffer(supplier, master.variants[0].id, 2000)

        const removed = await call(api.delete(`/vendor/products/${master.id}`, maker.headers))
        expect(removed.status).toEqual(400)

        const products = container.resolve<IProductModuleService>(Modules.PRODUCT)
        expect((await products.retrieveProduct(master.id)).id).toEqual(master.id)
      })
    })
  },
})
