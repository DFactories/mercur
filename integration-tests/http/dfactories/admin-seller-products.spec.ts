import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"

import {
  adminHeaders,
  createAdminUser,
} from "../../helpers/create-admin-user"
import { createSellerUser } from "../../helpers/create-seller-user"
import { createVendorProduct } from "../../helpers/create-product"

/**
 * REGRESSION — the operator could not list one store's products (supply-store
 * pilot, 2026-12-13).
 *
 * `GET /admin/products?seller_id=` answered 500: the seller filter was
 * registered ahead of the route's validator and wrote to a
 * `req.filterableFields` that did not exist yet. And the store page's own list,
 * `GET /admin/sellers/:id/products`, read the `product_seller` allowlist only,
 * so every product the store created itself was missing from it.
 */

jest.setTimeout(120000)

type Headers = { headers: Record<string, string> }

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Admin - a store's products", () => {
      let container: MedusaContainer
      let sellerId: string
      let ownDraftId: string
      let ownPublishedId: string
      let allowlistedId: string
      let otherStoreId: string
      let unrelatedId: string

      const adminCreate = async (body: Record<string, unknown>) =>
        (
          await api.post(
            `/admin/products`,
            { variants: [{ title: "Default" }], ...body },
            adminHeaders
          )
        ).data.product.id as string

      beforeEach(async () => {
        container = getContainer()
        await createAdminUser(dbConnection, adminHeaders, container)

        const store = await createSellerUser(container, {
          email: "own-products@test.com",
          name: "Own Products Store",
        })
        sellerId = (store.seller as { id: string }).id
        const other = await createSellerUser(container, {
          email: "other-products@test.com",
          name: "Other Products Store",
        })

        const vendor = (headers: Headers, title: string, status: string) =>
          createVendorProduct(api, headers, {
            title,
            status,
            variants: [{ title: "Default" }],
          }).then((p) => p.id)

        ownDraftId = await vendor(store.headers, "Own draft", "draft")
        ownPublishedId = await vendor(store.headers, "Own published", "published")
        otherStoreId = await vendor(other.headers, "Other store's", "draft")
        allowlistedId = await adminCreate({
          title: "Made for the store",
          status: "draft",
          seller_ids: [sellerId],
        })
        unrelatedId = await adminCreate({ title: "Nobody's", status: "draft" })
      })

      const storeProducts = [
        () => ownDraftId,
        () => ownPublishedId,
        () => allowlistedId,
      ]

      it("GET /admin/products?seller_id= lists the store's own and allowlisted products", async () => {
        const res = await api.get(
          `/admin/products?seller_id=${sellerId}&fields=id&limit=50`,
          adminHeaders
        )

        expect(res.status).toEqual(200)
        const ids = res.data.products.map((p: { id: string }) => p.id).sort()
        expect(ids).toEqual(storeProducts.map((id) => id()).sort())
        expect(ids).not.toContain(otherStoreId)
        expect(ids).not.toContain(unrelatedId)
        expect(res.data.count).toEqual(3)
      })

      it("GET /admin/sellers/:id/products lists the products the store created", async () => {
        const res = await api.get(
          `/admin/sellers/${sellerId}/products?fields=id&limit=50`,
          adminHeaders
        )

        expect(res.status).toEqual(200)
        const ids = res.data.products.map((p: { id: string }) => p.id).sort()
        expect(ids).toEqual(storeProducts.map((id) => id()).sort())
        expect(res.data.count).toEqual(3)
      })

      it("GET /admin/sellers/:id/products pages and searches the store's products, not its links", async () => {
        const page = await api.get(
          `/admin/sellers/${sellerId}/products?fields=id&limit=1&order=title`,
          adminHeaders
        )
        expect(page.data.products.map((p: { id: string }) => p.id)).toEqual([
          allowlistedId,
        ])
        expect(page.data.count).toEqual(3)

        const found = await api.get(
          `/admin/sellers/${sellerId}/products?fields=id&q=published`,
          adminHeaders
        )
        expect(found.data.products.map((p: { id: string }) => p.id)).toEqual([
          ownPublishedId,
        ])
        expect(found.data.count).toEqual(1)
      })

      it("GET /admin/orders?seller_id= still answers", async () => {
        const res = await api.get(
          `/admin/orders?seller_id=${sellerId}&fields=id`,
          adminHeaders
        )
        expect(res.status).toEqual(200)
        expect(res.data.orders).toEqual([])
      })
    })
  },
})
