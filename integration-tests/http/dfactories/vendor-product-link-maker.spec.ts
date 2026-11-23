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

        expect((await read(forA)).categories).toEqual([category.id])
        expect((await read(shared)).categories).toEqual([])
        expect((await read(everyone)).categories).toEqual([])
      })
    })
  },
})
