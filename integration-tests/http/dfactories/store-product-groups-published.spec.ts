import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { IProductModuleService } from "@medusajs/framework/types"
import { Modules, ProductStatus } from "@medusajs/framework/utils"

import {
  generatePublishableKey,
  generateStoreHeaders,
} from "../../helpers/create-admin-user"

jest.setTimeout(120000)

type Titled = { title: string }
type Group = { id: string; products?: Titled[] }

const titles = (group: Group | undefined) =>
  (group?.products ?? []).map((p) => p.title).sort()

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api }) => {
    describe("Store - products below tags, types, collections and categories", () => {
      let storeHeaders: ReturnType<typeof generateStoreHeaders>
      let tagId: string
      let typeId: string
      let collectionId: string
      let categoryId: string

      beforeEach(async () => {
        const container = getContainer()
        storeHeaders = generateStoreHeaders({
          publishableKey: await generatePublishableKey(container),
        })

        const products = container.resolve<IProductModuleService>(
          Modules.PRODUCT
        )
        const [tag] = await products.createProductTags([{ value: "groups-tag" }])
        const [type] = await products.createProductTypes([
          { value: "groups-type" },
        ])
        const [collection] = await products.createProductCollections([
          { title: "Groups", handle: "groups" },
        ])
        const [category] = await products.createProductCategories([
          { name: "Groups", handle: "groups", is_active: true, is_internal: false },
        ])
        tagId = tag.id
        typeId = type.id
        collectionId = collection.id
        categoryId = category.id

        const grouped = {
          tag_ids: [tagId],
          type_id: typeId,
          collection_id: collectionId,
          category_ids: [categoryId],
        }
        await products.createProducts([
          { title: "Published", status: ProductStatus.PUBLISHED, ...grouped },
          { title: "Draft", status: ProductStatus.DRAFT, ...grouped },
          { title: "Proposed", status: ProductStatus.PROPOSED, ...grouped },
        ])
      })

      const lists: [string, string, () => string][] = [
        ["/store/product-tags", "product_tags", () => tagId],
        ["/store/product-types", "product_types", () => typeId],
        ["/store/collections", "collections", () => collectionId],
        ["/store/product-categories", "product_categories", () => categoryId],
      ]

      it.each(lists)(
        "%s lists only published products",
        async (path, key, id) => {
          for (const fields of ["*products", "id,products.title"]) {
            const res = await api.get(`${path}?fields=${fields}`, storeHeaders)
            expect(res.status).toEqual(200)
            const group = (res.data[key] as Group[]).find((g) => g.id === id())
            expect(titles(group)).toEqual(["Published"])
          }
        }
      )

      const details: [string, string, () => string][] = [
        ["/store/product-tags", "product_tag", () => tagId],
        ["/store/product-types", "product_type", () => typeId],
        ["/store/collections", "collection", () => collectionId],
        ["/store/product-categories", "product_category", () => categoryId],
      ]

      it.each(details)(
        "%s/:id lists only published products",
        async (path, key, id) => {
          const res = await api.get(
            `${path}/${id()}?fields=products.title`,
            storeHeaders
          )
          expect(res.status).toEqual(200)
          expect(titles(res.data[key])).toEqual(["Published"])
        }
      )

      it("tags and types hide drafts in their default fields too", async () => {
        const tags = await api.get(`/store/product-tags`, storeHeaders)
        const types = await api.get(`/store/product-types`, storeHeaders)

        expect(
          titles((tags.data.product_tags as Group[]).find((t) => t.id === tagId))
        ).toEqual(["Published"])
        expect(
          titles((types.data.product_types as Group[]).find((t) => t.id === typeId))
        ).toEqual(["Published"])
      })
    })
  },
})
