process.env.MEDUSA_FF_PRODUCT_REQUEST = "true"

import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  IProductModuleService,
  ISalesChannelModuleService,
  MedusaContainer,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import {
  adminHeaders,
  createAdminUser,
} from "../../helpers/create-admin-user"
import { createVendorProduct } from "../../helpers/create-product"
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
 * Owner, the same day: only approved masters are shown to the other stores or
 * take their offers. Approval is the operator publishing the product, so a
 * draft, a proposal or a rejected product stays with its maker, and a change
 * waiting for review is shown to no other store.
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

      const listed = async (store: Store, query: string) =>
        ids((await api.get(`/vendor/products?${query}`, store.headers)).data.products)

      const proposedBy = async (store: Store, title: string) =>
        (await api.post(`/vendor/products`, { title, variants: [{ title: "Default" }] }, store.headers))
          .data.product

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

      it.each([
        ["a draft the operator made for its store", "draft", () => madeByOperatorFor(maker, "Hidden draft", "draft")],
        ["a product its store proposed", "proposed", () => proposedBy(maker, "Hidden proposal")],
        [
          "a proposal the operator rejected",
          "rejected",
          async () => {
            const proposal = await proposedBy(maker, "Hidden rejection")
            await api.post(`/admin/products/${proposal.id}/reject`, { message: "Not this one" }, adminHeaders)
            return proposal
          },
        ],
      ])("shows the other stores nothing of %s and takes no offer on it", async (_name, state, make) => {
        const hidden = await make()
        const variantId = hidden.variants[0].id
        const products = container.resolve<IProductModuleService>(Modules.PRODUCT)
        expect((await products.retrieveProduct(hidden.id)).status).toEqual(state)
        expect(await listed(maker, "limit=100")).toContain(hidden.id)

        const listedTo = async (query: string) => (await listed(supplier, query)).includes(hidden.id)
        const variants = await api.get(`/vendor/product-variants?limit=100`, supplier.headers)
        const status = async (request: Promise<any>) => (await call(request)).status
        const supplierSees = {
          listed: await listedTo("limit=100"),
          picked_by_id: await listedTo(`id=${hidden.id}`),
          searched: await listedTo(`q=${encodeURIComponent(hidden.title)}`),
          filtered_by_status: await listedTo(`status[]=${state}&limit=100`),
          variant_listed: ids(variants.data.variants).includes(variantId),
          offer_draft: await api
            .post(
              `/admin/offer-drafts`,
              {
                offer_drafts: [
                  {
                    seller_id: supplier.id,
                    product_id: hidden.id,
                    variant_id: variantId,
                    external_id: `hidden-${state}`,
                  },
                ],
              },
              adminHeaders
            )
            .then(({ data }) => data.results[0].error?.code ?? data.results[0].outcome),
          page: await status(api.get(`/vendor/products/${hidden.id}`, supplier.headers)),
          offer: (await createOffer(supplier, variantId, 2000)).status,
          offer_batch: await status(
            api.post(`/vendor/offers/batch`, { offers: [offerBody(supplier, variantId, 2000)] }, supplier.headers)
          ),
          update: await status(api.post(`/vendor/products/${hidden.id}`, { title: "Taken over" }, supplier.headers)),
          delete: await status(api.delete(`/vendor/products/${hidden.id}`, supplier.headers)),
        }
        expect(supplierSees).toEqual({
          listed: false,
          picked_by_id: false,
          searched: false,
          filtered_by_status: false,
          variant_listed: false,
          page: 404,
          offer: 404,
          offer_batch: 404,
          offer_draft: "product_not_offerable",
          update: 404,
          delete: 404,
        })

        const { data: offers } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "offer",
          fields: ["id"],
          filters: { seller_id: supplier.id, product_id: hidden.id },
        })
        expect(offers).toEqual([])
        expect((await products.retrieveProduct(hidden.id)).title).toEqual(hidden.title)
      })

      it("opens a store's proposal to the other stores only once the operator approves it", async () => {
        const proposal = await proposedBy(maker, "Awaiting approval")
        const variantId = proposal.variants[0].id

        expect(await listed(supplier, "limit=100")).not.toContain(proposal.id)
        expect((await createOffer(supplier, variantId, 2000)).status).toEqual(404)

        await api.post(`/admin/products/${proposal.id}/confirm`, {}, adminHeaders)

        expect(await listed(supplier, "limit=100")).toContain(proposal.id)
        expect((await createOffer(supplier, variantId, 2000)).status).toEqual(201)
      })

      it("keeps a proposal the operator assigned to another store out of that store's own record", async () => {
        const proposal = await proposedBy(maker, "Assigned before approval")
        await api.post(
          `/admin/products/${proposal.id}/sellers`,
          { add: [supplier.id], remove: [] },
          adminHeaders
        )

        const own = await Promise.all(
          [`/vendor/sellers/me`, `/vendor/sellers/${supplier.id}`].map((path) =>
            call(api.get(`${path}?fields=id,products.id`, supplier.headers))
          )
        )

        expect({
          status: own.map((res) => res.status),
          leaked: own.some((res) => JSON.stringify(res.data).includes(proposal.id)),
          listed: await listed(supplier, "limit=100"),
        }).toEqual({
          status: [400, 400],
          leaked: false,
          listed: expect.not.arrayContaining([proposal.id]),
        })
      })

      it("shows the other stores only the approved version of a master while its maker's change waits", async () => {
        const asked = await call(
          api.post(
            `/vendor/products/${master.id}`,
            { title: "Renamed by maker", description: "Waiting for review" },
            maker.headers
          )
        )
        expect(asked.status).toEqual(202)
        const changeId = asked.data.product_change.id

        const preview = async (store: Store) =>
          (await api.get(`/vendor/products/${master.id}/preview`, store.headers)).data.product_change
        const row = async (store: Store, query: string) =>
          (await api.get(`/vendor/products?${query}`, store.headers)).data.products.find(
            (product: { id: string }) => product.id === master.id
          )
        const shown = (await api.get(`/vendor/products/${master.id}`, supplier.headers)).data.product

        expect({
          title: shown.title,
          description: shown.description,
          preview: (await preview(supplier))?.id ?? null,
          marked_pending: (await row(supplier, `id=${master.id}`)).pending_change,
          in_pending_filter: !!(await row(supplier, "has_pending_change=true")),
          found_by_new_title: !!(await row(supplier, "q=Renamed")),
        }).toEqual({
          title: "Producer master",
          description: null,
          preview: null,
          marked_pending: null,
          in_pending_filter: false,
          found_by_new_title: false,
        })
        expect({
          preview: (await preview(maker))?.id,
          marked_pending: (await row(maker, `id=${master.id}`)).pending_change,
          in_pending_filter: !!(await row(maker, "has_pending_change=true")),
        }).toEqual({ preview: changeId, marked_pending: { id: changeId }, in_pending_filter: true })

        await api.post(`/admin/product-changes/${changeId}/confirm`, {}, adminHeaders)
        expect((await api.get(`/vendor/products/${master.id}`, supplier.headers)).data.product.title).toEqual(
          "Renamed by maker"
        )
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

      it("tells each store which products it may change, as the change routes decide", async () => {
        const products = container.resolve<IProductModuleService>(Modules.PRODUCT)
        const storeMade = (
          await api.post(
            `/vendor/products`,
            { title: "Store-made master", variants: [{ title: "Default" }] },
            maker.headers
          )
        ).data.product
        await products.updateProducts(storeMade.id, { status: "published" })

        // The panel turns a product's actions off where `is_editable` is false.
        const seenBy = async (store: Store, productId: string) => {
          const [variant] = await products.listProductVariants({ product_id: productId })
          const detail = await api.get(`/vendor/products/${productId}`, store.headers)
          const list = await api.get(`/vendor/products?id=${productId}`, store.headers)
          const variantRead = await api.get(
            `/vendor/products/${productId}/variants/${variant.id}`,
            store.headers
          )
          const change = await call(
            api.post(`/vendor/products/${productId}`, { title: "Asked rename" }, store.headers)
          )
          return {
            detail: detail.data.product.is_editable,
            list: list.data.products.map((row: { is_editable?: boolean }) => row.is_editable),
            variant: variantRead.data.variant.is_editable,
            change: change.status,
          }
        }

        expect({
          supplier_on_master: await seenBy(supplier, master.id),
          maker_on_master: await seenBy(maker, master.id),
          supplier_on_store_made: await seenBy(supplier, storeMade.id),
        }).toEqual({
          supplier_on_master: { detail: false, list: [false], variant: false, change: 404 },
          maker_on_master: { detail: true, list: [true], variant: true, change: 202 },
          supplier_on_store_made: { detail: true, list: [true], variant: true, change: 202 },
        })
      })

      it("tells each store which products it may link, as the link routes decide", async () => {
        const products = container.resolve<IProductModuleService>(Modules.PRODUCT)
        const storeMade = (
          await api.post(
            `/vendor/products`,
            { title: "Store-made master", variants: [{ title: "Default" }] },
            maker.headers
          )
        ).data.product
        await products.updateProducts(storeMade.id, { status: "published" })
        const unassigned = (
          await api.post(
            `/admin/products`,
            { title: "Unassigned master", status: "published", variants: [{ title: "Default" }] },
            adminHeaders
          )
        ).data.product
        const [collection] = await products.createProductCollections([
          { title: "Linked collection", handle: `linked-collection-${++seq}` },
        ])

        // Any store may ask to change a product another store made, but only its
        // own store links it, so the panel's link actions read `is_linkable`.
        const seenBy = async (store: Store, productId: string) => {
          const detail = await api.get(`/vendor/products/${productId}`, store.headers)
          const list = await api.get(`/vendor/products?id=${productId}`, store.headers)
          const link = await call(
            api.post(
              `/vendor/collections/${collection.id}/products`,
              { add: [productId] },
              store.headers
            )
          )
          return {
            editable: detail.data.product.is_editable,
            detail: detail.data.product.is_linkable,
            list: list.data.products.map((row: { is_linkable?: boolean }) => row.is_linkable),
            link: link.status,
          }
        }

        expect({
          supplier_on_master: await seenBy(supplier, master.id),
          maker_on_master: await seenBy(maker, master.id),
          supplier_on_store_made: await seenBy(supplier, storeMade.id),
          maker_on_store_made: await seenBy(maker, storeMade.id),
          supplier_on_unassigned: await seenBy(supplier, unassigned.id),
        }).toEqual({
          supplier_on_master: { editable: false, detail: false, list: [false], link: 404 },
          maker_on_master: { editable: true, detail: true, list: [true], link: 200 },
          supplier_on_store_made: { editable: true, detail: false, list: [false], link: 404 },
          maker_on_store_made: { editable: true, detail: true, list: [true], link: 200 },
          supplier_on_unassigned: { editable: true, detail: false, list: [false], link: 404 },
        })
      })

      it("keeps the maker from pulling the product from under another store's offer", async () => {
        await createOffer(supplier, master.variants[0].id, 2000)

        const removed = await call(api.delete(`/vendor/products/${master.id}`, maker.headers))
        expect(removed.status).toEqual(400)

        const products = container.resolve<IProductModuleService>(Modules.PRODUCT)
        expect((await products.retrieveProduct(master.id)).id).toEqual(master.id)
      })

      it("keeps the maker from taking the product off a sales channel under another store's offer", async () => {
        // The host's wishlist lists only a channel's products, so a removal hid
        // the master from every buyer who saved it for another store's offer.
        const channel = await container
          .resolve<ISalesChannelModuleService>(Modules.SALES_CHANNEL)
          .createSalesChannels({ name: "Storefront" })
        const link = (body: object) =>
          call(api.post(`/vendor/sales-channels/${channel.id}/products`, body, maker.headers))
        const channelsOf = async () => {
          const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
            entity: "product",
            fields: ["sales_channels.id"],
            filters: { id: master.id },
          })
          return ids((data[0] as { sales_channels?: { id: string }[] }).sales_channels ?? [])
        }

        // Its own offer does not hold it.
        expect((await link({ add: [master.id] })).status).toEqual(200)
        expect((await link({ remove: [master.id] })).status).toEqual(200)
        expect((await link({ add: [master.id] })).status).toEqual(200)

        await createOffer(supplier, master.variants[0].id, 2000)
        const removal = await link({ remove: [master.id] })
        expect({ status: removal.status, message: removal.data.message }).toEqual({
          status: 400,
          message: expect.stringContaining("is on sale by"),
        })
        expect(await channelsOf()).toEqual([channel.id])
      })

      it("leaves publishing to the operator: a store cannot publish its own product", async () => {
        const products = container.resolve<IProductModuleService>(Modules.PRODUCT)
        const status = async (request: Promise<any>) => (await call(request)).status
        const own = (
          await api.post(
            `/vendor/products`,
            { title: "Own draft", status: "draft", variants: [{ title: "Default" }] },
            maker.headers
          )
        ).data.product
        const assigned = await madeByOperatorFor(maker, "Assigned draft", "draft")
        const rejected = await proposedBy(maker, "Rejected once")
        await api.post(`/admin/products/${rejected.id}/reject`, { message: "Fix the photos" }, adminHeaders)
        const mine = [own.id, assigned.id, rejected.id]

        const attempts = {
          create_published: await status(
            api.post(
              `/vendor/products`,
              { title: "Self-published", status: "published", variants: [{ title: "Default" }] },
              maker.headers
            )
          ),
          update_own: await status(api.post(`/vendor/products/${own.id}`, { status: "published" }, maker.headers)),
          update_assigned: await status(
            api.post(`/vendor/products/${assigned.id}`, { status: "published" }, maker.headers)
          ),
          submit_own: await status(api.post(`/vendor/products/${own.id}/submit`, {}, maker.headers)),
          submit_assigned: await status(api.post(`/vendor/products/${assigned.id}/submit`, {}, maker.headers)),
          submit_rejected: await status(api.post(`/vendor/products/${rejected.id}/submit`, {}, maker.headers)),
        }
        const now = await Promise.all(mine.map(async (id) => (await products.retrieveProduct(id)).status))
        const seenBySupplier = (await listed(supplier, "limit=100")).filter((id) => mine.includes(id))

        expect({ ...attempts, now, seenBySupplier }).toEqual({
          create_published: 400,
          update_own: 400,
          update_assigned: 400,
          submit_own: 200,
          submit_assigned: 200,
          submit_rejected: 200,
          now: ["proposed", "proposed", "proposed"],
          seenBySupplier: [],
        })
      })

      // Two reads reach a product through what many products share, a category
      // tree and an operator's variant axis. Both showed other stores' drafts
      // before this rule; the vendor fields package (bbcbab425, 998910c00)
      // closes them.
      describe("reads that reach a product through what products share", () => {
        const leaked = (res: { data?: unknown }, secrets: string[]) =>
          secrets.filter((secret) => JSON.stringify(res?.data ?? null).includes(secret))

        it("keeps a store's proposal out of every other store's category tree", async () => {
          const category = async (name: string, parent_category_id?: string) =>
            (
              await api.post(
                `/admin/product-categories`,
                { name, is_active: true, ...(parent_category_id ? { parent_category_id } : {}) },
                adminHeaders
              )
            ).data.product_category
          const parent = await category("Open parent")
          const child = await category("Open child", parent.id)
          const inChild = await proposedBy(maker, "Maker's proposal in the child")
          const inParent = await proposedBy(maker, "Maker's proposal in the parent")
          await api.post(`/admin/product-categories/${child.id}/products`, { add: [inChild.id] }, adminHeaders)
          await api.post(
            `/admin/product-categories/${parent.id}/products`,
            { add: [inParent.id, master.id] },
            adminHeaders
          )
          const secrets = [inChild.id, inChild.title, inParent.id, inParent.title]

          // bbcbab425's paths: the subcategories and the parents of a listed category
          const urls = [
            `/vendor/product-categories?include_descendants_tree=true&fields=%2Bproducts.title`,
            `/vendor/product-categories?include_descendants_tree=true&parent_category_id=null&fields=id,name,category_children,handle,is_internal,is_active,*products&limit=20&offset=0`,
            `/vendor/product-categories?include_ancestors_tree=true&id=${child.id}&fields=id,name,parent_category,*products`,
            `/vendor/product-categories/${parent.id}?include_descendants_tree=true&fields=%2Bproducts.title`,
            `/vendor/product-categories/${child.id}?include_ancestors_tree=true&fields=id,name,parent_category,*products`,
          ]
          const answers = await Promise.all(urls.map((url) => call(api.get(url, supplier.headers))))

          expect(answers.map((res, i) => [urls[i], res.status, leaked(res, secrets)])).toEqual(
            urls.map((url) => [url, 200, []])
          )
          // The approved master stays in the other store's tree, and the maker
          // still finds its own proposals in its own.
          expect(leaked(answers[1], [master.id])).toEqual([master.id])
          expect(leaked(await call(api.get(urls[1], maker.headers)), [inChild.id, inParent.id])).toEqual([
            inChild.id,
            inParent.id,
          ])
        })

        it("keeps a store's draft out of the option values another store reads on a shared variant axis", async () => {
          // An operator's variant axis is one product option every product on it shares.
          const axis = (
            await api.post(
              `/admin/product-attributes`,
              { name: "Open Axis", type: "multi_select", is_variant_axis: true, values: [{ name: "Red" }] },
              adminHeaders
            )
          ).data.product_attribute
          const onAxis = (store: Store, title: string) =>
            createVendorProduct(api, store.headers, {
              title,
              status: "draft",
              attributes: [{ id: axis.id, value_ids: [axis.values[0].id] }],
              variants: [{ title: `${title} variant`, options: { "Open Axis": "Red" } }],
            })
          const own = await onAxis(supplier, "Supplier's axis product")
          const hidden = await onAxis(maker, "Maker's axis draft")
          const secrets = [hidden.id, hidden.title, hidden.variants[0].id, `${hidden.title} variant`]

          // 998910c00's paths: an option value's variants and products
          const urls = [
            `/vendor/products/${own.id}?fields=id,options.values.variants.product_id,options.values.variants.title`,
            `/vendor/products/${own.id}?fields=id,options.values.product_options.product_id,options.values.product_options.product.title`,
            `/vendor/product-attributes/${axis.id}?fields=id,values.product_option_value.variants.title`,
          ]
          const answers = await Promise.all(urls.map((url) => call(api.get(url, supplier.headers))))

          expect(answers.map((res, i) => [urls[i], res.status, leaked(res, secrets)])).toEqual(
            urls.map((url) => [url, 400, []])
          )
          const page = await call(api.get(`/vendor/products/${own.id}`, supplier.headers))
          expect([page.status, leaked(page, secrets)]).toEqual([200, []])
        })
      })
    })
  },
})
