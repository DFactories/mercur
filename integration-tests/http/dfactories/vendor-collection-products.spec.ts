import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { IProductModuleService, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { createSellerUser } from "../../helpers/create-seller-user"

jest.setTimeout(50000)

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api }) => {
    describe("Vendor collections: the products each store's product list shows", () => {
      let appContainer: MedusaContainer
      let sellerHeaders: any
      let productModuleService: IProductModuleService

      beforeAll(async () => {
        appContainer = getContainer()
        productModuleService = appContainer.resolve(Modules.PRODUCT)
      })

      beforeEach(async () => {
        const result = await createSellerUser(appContainer, {
          email: "seller@test.com",
          name: "Test Seller",
        })
        sellerHeaders = result.headers
      })

      it("lists the products the store's product list shows, never another store's draft", async () => {
        const [collection] = await productModuleService.createProductCollections([
          { title: "Shared Collection", handle: "shared-collection" },
        ])
        const other = await createSellerUser(appContainer, {
          email: "other-seller@test.com",
          name: "Other Seller",
        })

        const productOf = async (headers: any, title: string, status?: string) => {
          const product = (
            await api.post(
              `/vendor/products`,
              {
                title,
                status,
                options: [{ title: "Default", values: ["Default"] }],
              },
              headers
            )
          ).data.product
          await api.post(
            `/vendor/collections/${collection.id}/products`,
            { add: [product.id] },
            headers
          )
          return product
        }

        // Made by the store itself, so no `product_seller` row names it.
        const own = await productOf(sellerHeaders, "Own Product")
        const otherDraft = await productOf(other.headers, "Other Store Draft", "draft")
        const [published] = await productModuleService.createProducts([
          { title: "Operator Product", status: "published", collection_id: collection.id },
        ])

        const idsOf = (c: { products: { id: string }[] }) =>
          c.products.map((p) => p.id).sort()
        const expected = [own.id, published.id].sort()

        const list = await api.get(`/vendor/collections?fields=*products`, sellerHeaders)
        const listed = list.data.collections.find(
          (c: { id: string }) => c.id === collection.id
        )
        expect(idsOf(listed)).toEqual(expected)

        const detail = await api.get(
          `/vendor/collections/${collection.id}?fields=*products`,
          sellerHeaders
        )
        expect(idsOf(detail.data.collection)).toEqual(expected)

        const asOther = await api.get(
          `/vendor/collections/${collection.id}?fields=*products`,
          other.headers
        )
        expect(idsOf(asOther.data.collection)).toEqual(
          [otherDraft.id, published.id].sort()
        )
      })
    })
  },
})
