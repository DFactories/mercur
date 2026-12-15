// Production runs the review queue (the flag's default); the shared test env
// turns it off, and a published master's links are what it decides.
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
import { createSellerUser } from "../../helpers/create-seller-user"

jest.setTimeout(120000)

/**
 * A category, collection or sales-channel link is written at once, with no
 * change request for the operator to review. The routes took the operator's
 * selling allowlist (`product_seller`) for ownership, and the collection
 * route and a sales-channel removal checked nothing at all: any store could
 * move any product in or out of a collection, or take it off a sales channel.
 *
 * Owner's decision (2026-11-23): only the store that made a product, and the
 * operator, change it. A store on the allowlist only offers on it. A product
 * the operator made is its store's to change when assigned to that store
 * alone, and the operator's when shared.
 *
 * Owner's decision (2026-12-14): the maker's category or collection change to
 * a published master waits for the operator like any other edit, since every
 * store may offer on it and commission can follow the category or collection.
 * The maker's unpublished products and the operator's own changes are still
 * written at once, and so is a sales-channel link.
 */
medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Vendor product links: the maker changes, the allowlist only sells", () => {
      let appContainer: MedusaContainer
      let products: IProductModuleService
      let storeA: { seller: { id: string }; headers: any }
      let storeB: { seller: { id: string }; headers: any }

      beforeEach(async () => {
        appContainer = getContainer()
        products = appContainer.resolve(Modules.PRODUCT)
        await createAdminUser(dbConnection, adminHeaders, appContainer)
        storeA = (await createSellerUser(appContainer, {
          email: "maker-a@test.com",
          name: "Maker A",
        })) as any
        storeB = (await createSellerUser(appContainer, {
          email: "maker-b@test.com",
          name: "Maker B",
        })) as any
      })

      const statusOf = (call: Promise<{ status: number }>) =>
        call
          .then((r) => r.status)
          .catch((e: { response?: { status: number } }) => e.response?.status)

      const madeBy = async (store: { headers: any }, title: string) =>
        (
          await api.post(
            `/vendor/products`,
            { title, options: [{ title: "Default", values: ["Default"] }] },
            store.headers
          )
        ).data.product.id as string

      const madeByOperatorFor = async (title: string, sellerIds: string[]) => {
        const product = (
          await api.post(
            `/admin/products`,
            { title, status: "published", variants: [{ title: "Default" }] },
            adminHeaders
          )
        ).data.product
        if (sellerIds.length) {
          await api.post(
            `/admin/products/${product.id}/sellers`,
            { add: sellerIds, remove: [] },
            adminHeaders
          )
        }
        return product.id as string
      }

      const shareWith = (productId: string, sellerIds: string[]) =>
        api.post(
          `/admin/products/${productId}/sellers`,
          { add: sellerIds, remove: [] },
          adminHeaders
        )

      // Sales channels are a link, which only the query graph follows.
      const read = async (productId: string) => {
        const {
          data: [product],
        } = await appContainer.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "product",
          fields: ["collection_id", "categories.id", "sales_channels.id"],
          filters: { id: productId },
        })
        const p = product as {
          collection_id?: string | null
          categories?: { id: string }[]
          sales_channels?: { id: string }[]
        }
        return {
          categories: (p.categories ?? []).map((c) => c.id),
          collection_id: p.collection_id ?? null,
          sales_channels: (p.sales_channels ?? []).map((s) => s.id),
        }
      }

      const publishedBy = async (store: { headers: any }, title: string) => {
        const id = await madeBy(store, title)
        await api.post(`/admin/products/${id}/confirm`, {}, adminHeaders)
        return id
      }

      // What the store's own open request would write, field by field.
      const requested = async (productId: string, store: { headers: any }) => {
        const { product_change } = (
          await api.get(`/vendor/products/${productId}/preview`, store.headers)
        ).data
        if (!product_change) {
          return null
        }
        return Object.fromEntries(
          (product_change.actions as { action: string; details: any }[])
            .filter((a) => a.action === "UPDATE")
            .map((a) => [
              a.details.field,
              a.details.field === "categories"
                ? a.details.value.map((c: { id: string }) => c.id)
                : a.details.value,
            ])
        )
      }

      const linkTo = (
        path: string,
        body: { add?: string[]; remove?: string[] },
        store: { headers: any }
      ) =>
        api
          .post(path, body, store.headers)
          .then(({ status, data }) => ({
            status,
            changes: data.product_changes as { id: string; status: string }[] | undefined,
          }))
          .catch((e: { response?: { status: number } }) => ({
            status: e.response?.status,
            changes: undefined,
          }))

      it("lets only the maker link a product the operator shared with another store", async () => {
        const [category] = await products.createProductCategories([
          { name: "Maker Category", is_active: true },
        ])
        const [collection] = await products.createProductCollections([
          { title: "Maker Collection", handle: "maker-collection" },
        ])
        const [channel] = await appContainer
          .resolve<ISalesChannelModuleService>(Modules.SALES_CHANNEL)
          .createSalesChannels([{ name: "Maker Channel" }])

        const product = await madeBy(storeA, "A's product")
        expect(
          (await shareWith(product, [storeA.seller.id, storeB.seller.id])).status
        ).toEqual(200)
        const before = await read(product)

        // The allowlisted store: refused everywhere, adding and removing.
        for (const body of [{ add: [product] }, { remove: [product] }]) {
          expect(
            await statusOf(
              api.post(
                `/vendor/product-categories/${category.id}/products`,
                body,
                storeB.headers
              )
            )
          ).toEqual(404)
          expect(
            await statusOf(
              api.post(
                `/vendor/collections/${collection.id}/products`,
                body,
                storeB.headers
              )
            )
          ).toEqual(404)
          expect(
            await statusOf(
              api.post(
                `/vendor/sales-channels/${channel.id}/products`,
                body,
                storeB.headers
              )
            )
          ).toEqual(404)
        }
        expect(await read(product)).toEqual(before)

        // The maker links it, and the allowlisted store cannot undo that.
        for (const path of [
          `/vendor/product-categories/${category.id}/products`,
          `/vendor/collections/${collection.id}/products`,
          `/vendor/sales-channels/${channel.id}/products`,
        ]) {
          expect(
            await statusOf(api.post(path, { add: [product] }, storeA.headers))
          ).toEqual(200)
          expect(
            await statusOf(api.post(path, { remove: [product] }, storeB.headers))
          ).toEqual(404)
        }
        const after = await read(product)
        expect(after).toMatchObject({
          categories: [category.id],
          collection_id: collection.id,
        })
        expect(after.sales_channels).toContain(channel.id)
      })

      it("leaves a product nobody shared with the store out of reach of every link", async () => {
        const [collection] = await products.createProductCollections([
          { title: "Stranger Collection", handle: "stranger-collection" },
        ])
        const [channel] = await appContainer
          .resolve<ISalesChannelModuleService>(Modules.SALES_CHANNEL)
          .createSalesChannels([{ name: "Stranger Channel" }])

        const product = await madeBy(storeA, "A's own product")
        for (const path of [
          `/vendor/collections/${collection.id}/products`,
          `/vendor/sales-channels/${channel.id}/products`,
        ]) {
          expect(
            await statusOf(api.post(path, { add: [product] }, storeA.headers))
          ).toEqual(200)
        }

        // Before: the collection route checked nothing, and a sales-channel
        // removal checked nothing either.
        expect(
          await statusOf(
            api.post(
              `/vendor/collections/${collection.id}/products`,
              { remove: [product] },
              storeB.headers
            )
          )
        ).toEqual(404)
        expect(
          await statusOf(
            api.post(
              `/vendor/sales-channels/${channel.id}/products`,
              { remove: [product] },
              storeB.headers
            )
          )
        ).toEqual(404)
        const after = await read(product)
        expect(after.collection_id).toEqual(collection.id)
        expect(after.sales_channels).toContain(channel.id)
      })

      it("lets a store link the operator's product made for it alone, and nobody a shared one", async () => {
        const [category] = await products.createProductCategories([
          { name: "Assisted Category", is_active: true },
        ])
        const link = (productId: string, store: { headers: any }) =>
          statusOf(
            api.post(
              `/vendor/product-categories/${category.id}/products`,
              { add: [productId] },
              store.headers
            )
          )

        const forA = await madeByOperatorFor("Made for A", [storeA.seller.id])
        expect(await link(forA, storeA)).toEqual(200)
        expect(await link(forA, storeB)).toEqual(404)

        const shared = await madeByOperatorFor("Shared by A and B", [
          storeA.seller.id,
          storeB.seller.id,
        ])
        expect(await link(shared, storeA)).toEqual(404)
        expect(await link(shared, storeB)).toEqual(404)

        const everyone = await madeByOperatorFor("Open to every store", [])
        expect(await link(everyone, storeA)).toEqual(404)

        // Published, so the link waits for the operator.
        expect((await read(forA)).categories).toEqual([])
        expect(await requested(forA, storeA)).toEqual({ categories: [category.id] })
        expect((await read(shared)).categories).toEqual([])
        expect((await read(everyone)).categories).toEqual([])
      })

      it.each([
        ["a master the store made", () => publishedBy(storeA, "Store-made master")],
        [
          "a master the operator made for the store alone",
          () => madeByOperatorFor("Operator-made master", [storeA.seller.id]),
        ],
      ])(
        "makes the maker's category and collection change on %s wait for the operator",
        async (_name, make) => {
          const product = await make()
          const [category] = await products.createProductCategories([
            { name: "Reviewed Category", is_active: true },
          ])
          const [collection] = await products.createProductCollections([
            { title: "Reviewed Collection", handle: "reviewed-collection" },
          ])
          const categoryPath = `/vendor/product-categories/${category.id}/products`
          const collectionPath = `/vendor/collections/${collection.id}/products`
          const supplierSees = async () => {
            const { data } = await api.get(
              `/vendor/products/${product}?fields=collection_id,*categories`,
              storeB.headers
            )
            return {
              categories: (data.product.categories ?? []).map((c: { id: string }) => c.id),
              collection_id: data.product.collection_id ?? null,
            }
          }
          const confirm = (changeId: string) =>
            api.post(`/admin/product-changes/${changeId}/confirm`, {}, adminHeaders)
          const nothing = { categories: [], collection_id: null }
          const linked = { categories: [category.id], collection_id: collection.id }

          const toCategory = await linkTo(categoryPath, { add: [product] }, storeA)
          const toCollection = await linkTo(collectionPath, { add: [product] }, storeA)
          const afterAdding = {
            statuses: [toCategory.status, toCollection.status],
            queued: [toCategory.changes?.length, toCollection.changes?.length],
            one_request: toCategory.changes?.[0]?.id === toCollection.changes?.[0]?.id,
            live: await read(product),
            supplier: await supplierSees(),
            requested: await requested(product, storeA),
          }
          expect(afterAdding).toEqual({
            statuses: [200, 200],
            queued: [1, 1],
            one_request: true,
            live: expect.objectContaining(nothing),
            supplier: nothing,
            requested: linked,
          })

          await confirm(toCategory.changes![0].id)
          expect(await read(product)).toMatchObject(linked)
          expect(await supplierSees()).toEqual(linked)

          const offCategory = await linkTo(categoryPath, { remove: [product] }, storeA)
          const offCollection = await linkTo(collectionPath, { remove: [product] }, storeA)
          expect({
            queued: [offCategory.changes?.length, offCollection.changes?.length],
            live: await read(product),
            requested: await requested(product, storeA),
          }).toEqual({
            queued: [1, 1],
            live: expect.objectContaining(linked),
            requested: nothing,
          })

          await confirm(offCategory.changes![0].id)
          expect(await read(product)).toMatchObject(nothing)
        }
      )

      it("drops a queued link the maker takes back before review", async () => {
        const product = await publishedBy(storeA, "Taken-back master")
        const [category] = await products.createProductCategories([
          { name: "Taken-back Category", is_active: true },
        ])
        const [collection] = await products.createProductCollections([
          { title: "Taken-back Collection", handle: "taken-back-collection" },
        ])
        const categoryPath = `/vendor/product-categories/${category.id}/products`
        const collectionPath = `/vendor/collections/${collection.id}/products`

        await linkTo(categoryPath, { add: [product] }, storeA)
        await linkTo(collectionPath, { add: [product] }, storeA)

        const offCategory = await linkTo(categoryPath, { remove: [product] }, storeA)
        const afterCategory = {
          status: offCategory.changes?.[0]?.status,
          requested: await requested(product, storeA),
        }
        const offCollection = await linkTo(collectionPath, { remove: [product] }, storeA)

        expect({
          afterCategory,
          afterCollection: {
            status: offCollection.changes?.[0]?.status,
            requested: await requested(product, storeA),
          },
          live: await read(product),
        }).toEqual({
          afterCategory: {
            status: undefined,
            requested: { collection_id: collection.id },
          },
          afterCollection: { status: "canceled", requested: null },
          live: expect.objectContaining({ categories: [], collection_id: null }),
        })
      })

      it("lets a store withdraw its own request after the operator assigns the product to another store", async () => {
        const product = await publishedBy(storeA, "Reassigned master")
        const [category] = await products.createProductCategories([
          { name: "Reassigned Category", is_active: true },
        ])
        await linkTo(
          `/vendor/product-categories/${category.id}/products`,
          { add: [product] },
          storeA
        )
        await shareWith(product, [storeB.seller.id])

        const cancel = (store: { headers: any }) =>
          api
            .post(`/vendor/products/${product}/cancel`, {}, store.headers)
            .then(({ status, data }) => [status, data.product_change.status])
            .catch((e: { response?: { status: number } }) => [e.response?.status])

        expect({
          byB: await cancel(storeB),
          byA: await cancel(storeA),
          requested: await requested(product, storeA),
          live: await read(product),
        }).toEqual({
          byB: [404],
          byA: [200, "canceled"],
          requested: null,
          live: expect.objectContaining({ categories: [] }),
        })
      })

      it("still writes a store's link on its own unpublished product at once, and the operator's on any", async () => {
        const [category] = await products.createProductCategories([
          { name: "Mixed Category", is_active: true },
        ])
        const draft = await madeBy(storeA, "A's proposal")
        const master = await publishedBy(storeA, "A's published master")

        const batch = await linkTo(
          `/vendor/product-categories/${category.id}/products`,
          { add: [draft, master] },
          storeA
        )
        expect({
          status: batch.status,
          queued: batch.changes?.length,
          draft: (await read(draft)).categories,
          master: (await read(master)).categories,
          requested: await requested(master, storeA),
        }).toEqual({
          status: 200,
          queued: 1,
          draft: [category.id],
          master: [],
          requested: { categories: [category.id] },
        })

        const operatorMaster = await madeByOperatorFor("Operator's master", [])
        await api.post(
          `/admin/product-categories/${category.id}/products`,
          { add: [operatorMaster] },
          adminHeaders
        )
        expect((await read(operatorMaster)).categories).toEqual([category.id])
      })

      it("takes a queued move back when the store asks the product back where it is live", async () => {
        const [here, there] = await products.createProductCategories([
          { name: "Live here", is_active: true },
          { name: "Moving there", is_active: true },
        ])
        const [collection] = await products.createProductCollections([
          { title: "Live collection", handle: "live-collection" },
        ])
        const master = await publishedBy(storeA, "A's master in place")
        await api.post(
          `/admin/product-categories/${here.id}/products`,
          { add: [master] },
          adminHeaders
        )
        await api.post(
          `/admin/collections/${collection.id}/products`,
          { add: [master] },
          adminHeaders
        )
        await api.post(
          `/vendor/products/${master}`,
          { categories: [{ id: there.id }] },
          storeA.headers
        )
        const collectionProducts = `/vendor/collections/${collection.id}/products`
        await linkTo(collectionProducts, { remove: [master] }, storeA)

        // The panel's add forms send only what the store ticks, so this comes
        // from the store asking for the live link back, like any other save.
        const categoryBack = await linkTo(
          `/vendor/product-categories/${here.id}/products`,
          { add: [master] },
          storeA
        )
        const afterCategory = await requested(master, storeA)
        const collectionBack = await linkTo(collectionProducts, { add: [master] }, storeA)

        expect({
          categoryBack: [categoryBack.status, categoryBack.changes?.[0]?.status],
          afterCategory,
          collectionBack: [collectionBack.status, collectionBack.changes?.[0]?.status],
          afterCollection: await requested(master, storeA),
          live: await read(master),
        }).toEqual({
          categoryBack: [200, undefined],
          afterCategory: { collection_id: null },
          collectionBack: [200, "canceled"],
          afterCollection: null,
          live: expect.objectContaining({
            categories: [here.id],
            collection_id: collection.id,
          }),
        })
      })

      it("takes a queued move back for a product live in several categories", async () => {
        const [one, two, three] = await products.createProductCategories([
          { name: "Live one", is_active: true },
          { name: "Live two", is_active: true },
          { name: "Moved to", is_active: true },
        ])
        const master = await madeByOperatorFor("Two-category master", [
          storeA.seller.id,
        ])
        // The category routes keep one category per product; a product update
        // does not.
        await api.post(
          `/admin/products/${master}`,
          { categories: [{ id: one.id }, { id: two.id }] },
          adminHeaders
        )

        const moved = await linkTo(
          `/vendor/product-categories/${three.id}/products`,
          { add: [master] },
          storeA
        )
        const back = await linkTo(
          `/vendor/product-categories/${one.id}/products`,
          { add: [master] },
          storeA
        )

        expect({
          moved: [moved.status, moved.changes?.[0]?.status],
          back: [back.status, back.changes?.[0]?.status],
          requested: await requested(master, storeA),
          live: (await read(master)).categories.sort(),
        }).toEqual({
          moved: [200, "pending"],
          back: [200, "canceled"],
          requested: null,
          live: [one.id, two.id].sort(),
        })
      })

      it("takes no request for a link already in place, and touches nothing it was not asked to", async () => {
        const [here, elsewhere] = await products.createProductCategories([
          { name: "Here", is_active: true },
          { name: "Elsewhere", is_active: true },
        ])
        const hereProducts = `/vendor/product-categories/${here.id}/products`

        const master = await publishedBy(storeA, "Linked master")
        await api.post(
          `/admin/product-categories/${here.id}/products`,
          { add: [master] },
          adminHeaders
        )
        // A published master of another store, in the category since its draft.
        const others = await madeBy(storeB, "B's product")
        await api.post(hereProducts, { add: [others] }, storeB.headers)
        await api.post(`/admin/products/${others}/confirm`, {}, adminHeaders)
        const mine = await madeBy(storeA, "A's new product")
        const moved = await madeBy(storeA, "A's product elsewhere")
        await api.post(
          `/vendor/product-categories/${elsewhere.id}/products`,
          { add: [moved] },
          storeA.headers
        )

        const again = await linkTo(hereProducts, { add: [master] }, storeA)
        // The panel resends the category's products with every add, and the
        // category may hold another store's: that must not refuse the save.
        const resend = await linkTo(hereProducts, { add: [others, master, mine] }, storeA)
        // Removing a product from a category it is not in left it in none.
        const off = await linkTo(hereProducts, { remove: [moved] }, storeA)
        // Another store's draft stays out of reach even where it is linked.
        const intruder = await linkTo(hereProducts, { add: [mine] }, storeB)
        // A product both added and taken out asks for nothing it could keep.
        const both = await linkTo(hereProducts, { add: [master], remove: [master] }, storeA)
        // A link to a collection that does not exist must queue nothing.
        const nowhere = await linkTo(
          `/vendor/collections/pcol_does_not_exist/products`,
          { add: [master] },
          storeA
        )

        expect({
          again: { status: again.status, queued: again.changes?.length },
          resend: { status: resend.status, mine: (await read(mine)).categories },
          off: { status: off.status, moved: (await read(moved)).categories },
          intruder: intruder.status,
          both: both.status,
          nowhere: nowhere.status,
          requested: await requested(master, storeA),
        }).toEqual({
          again: { status: 200, queued: 0 },
          resend: { status: 200, mine: [here.id] },
          off: { status: 200, moved: [elsewhere.id] },
          intruder: 404,
          both: 400,
          nowhere: 404,
          requested: null,
        })
      })

      it("answers the request that holds the link, not another change the store queued", async () => {
        const [here, there] = await products.createProductCategories([
          { name: "Here", is_active: true },
          { name: "There", is_active: true },
        ])
        const thereProducts = `/vendor/product-categories/${there.id}/products`
        const master = await publishedBy(storeA, "Retitled master")
        await api.post(
          `/admin/product-categories/${here.id}/products`,
          { add: [master] },
          adminHeaders
        )
        await api.post(`/vendor/products/${master}`, { title: "Queued title" }, storeA.headers)

        const inPlace = await linkTo(
          `/vendor/product-categories/${here.id}/products`,
          { add: [master] },
          storeA
        )
        const moved = await linkTo(thereProducts, { add: [master] }, storeA)
        // Nothing changes, but the store's request holds the product's
        // categories, so the call names it whatever category it was for.
        const again = await linkTo(thereProducts, { add: [master] }, storeA)
        const offHere = await linkTo(
          `/vendor/product-categories/${here.id}/products`,
          { remove: [master] },
          storeA
        )
        const queued = await requested(master, storeA)
        // Taking the move back leaves the request with the title only.
        const back = await linkTo(
          `/vendor/product-categories/${here.id}/products`,
          { add: [master] },
          storeA
        )

        expect({
          inPlace: inPlace.changes?.map(({ status }) => status),
          moved: moved.changes?.map(({ status }) => status),
          again: again.changes?.map(({ status }) => status),
          offHere: offHere.changes?.map(({ status }) => status),
          queued,
          back: back.changes?.map(({ status }) => status),
          requested: await requested(master, storeA),
        }).toEqual({
          inPlace: [],
          moved: ["pending"],
          again: ["pending"],
          offHere: ["pending"],
          queued: { title: "Queued title", categories: [there.id] },
          back: [],
          requested: { title: "Queued title" },
        })
      })
    })
  },
})
