import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createProductAttributesWorkflow } from "@mercurjs/core/workflows"
import { AttributeType } from "@mercurjs/types"
import {
  adminHeaders,
  createAdminUser,
} from "../../helpers/create-admin-user"
import { createSellerUser } from "../../helpers/create-seller-user"
import { createVendorProduct } from "../../helpers/create-product"
import { createShippingProfile } from "../../helpers/create-shipping-profile"

/**
 * Owner's decision 13 (2026-11-23): only the store that MADE a product, and
 * the operator, change it. `product_seller` is the operator's selling
 * allowlist: a store the operator adds to another store's product only offers
 * on it. An operator-made product shared by several stores, or open to every
 * store, is the operator's alone to change; one assigned to a single store
 * (assisted onboarding) is that store's.
 *
 * Until then only the shipping-profile pick checked the maker (d06b3297d): an
 * allowlisted store could edit the product and its variants, attributes,
 * categories, collection and sales channels, send it for review, and delete
 * it, and every store an operator product was shared with could do the same.
 */

jest.setTimeout(180000)

type Store = { id: string; headers: any; locationId: string }
type Product = { id: string; variants: { id: string }[] }

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Vendor product writes — the maker and the operator only", () => {
      let container: MedusaContainer
      let maker: Store
      let other: Store
      let profile: { id: string }
      let category: { id: string }
      let collection: { id: string }
      let salesChannel: { id: string }
      let attribute: { id: string }

      const setUpStore = async (email: string, name: string): Promise<Store> => {
        const created = await createSellerUser(container, { email, name })
        const location = (
          await api.post(
            `/vendor/stock-locations`,
            { name: `${name} WH` },
            created.headers
          )
        ).data.stock_location
        return {
          id: (created.seller as { id: string }).id,
          headers: created.headers,
          locationId: location.id,
        }
      }

      const allowlist = (productId: string, stores: Store[]) =>
        api.post(
          `/admin/products/${productId}/sellers`,
          { add: stores.map((store) => store.id), remove: [] },
          adminHeaders
        )

      const operatorProduct = async (
        title: string,
        status: string,
        stores: Store[]
      ): Promise<Product> => {
        const { data } = await api.post(
          `/admin/products`,
          { title, status, variants: [{ title: "Default" }] },
          adminHeaders
        )
        if (stores.length) {
          await allowlist(data.product.id, stores)
        }
        return data.product
      }

      const statusOf = (request: Promise<{ status: number }>) =>
        request.then(
          (response) => response.status,
          (e: { response?: { status: number } }) => e.response?.status
        )

      /** Every vendor write that changes a product or what hangs on it. */
      const writes = (product: Product) => ({
        edit: (h: any) =>
          api.post(`/vendor/products/${product.id}`, { subtitle: "changed" }, h),
        shippingProfile: (h: any) =>
          api.post(
            `/vendor/products/${product.id}`,
            { shipping_profile_id: profile.id },
            h
          ),
        attributes: (h: any) =>
          api.post(
            `/vendor/products/${product.id}/attributes/batch`,
            { add: [{ id: attribute.id, value: "Matte" }] },
            h
          ),
        category: (h: any) =>
          api.post(
            `/vendor/product-categories/${category.id}/products`,
            { add: [product.id] },
            h
          ),
        collection: (h: any) =>
          api.post(
            `/vendor/collections/${collection.id}/products`,
            { add: [product.id] },
            h
          ),
        salesChannel: (h: any) =>
          api.post(
            `/vendor/sales-channels/${salesChannel.id}/products`,
            { add: [product.id] },
            h
          ),
        addVariant: (h: any) =>
          api.post(`/vendor/products/${product.id}/variants`, { title: "Extra" }, h),
        editVariant: (h: any) =>
          api.post(
            `/vendor/products/${product.id}/variants/${product.variants[0].id}`,
            { title: "Renamed" },
            h
          ),
        submit: (h: any) => api.post(`/vendor/products/${product.id}/submit`, {}, h),
        deleteVariant: (h: any) =>
          api.delete(
            `/vendor/products/${product.id}/variants/${product.variants[0].id}`,
            h
          ),
        delete: (h: any) => api.delete(`/vendor/products/${product.id}`, h),
      })

      const attempt = async (
        calls: Record<string, (h: any) => Promise<{ status: number }>>,
        store: Store
      ) => {
        const statuses: Record<string, number | undefined> = {}
        for (const [name, call] of Object.entries(calls)) {
          statuses[name] = await statusOf(call(store.headers))
        }
        return statuses
      }

      const refusedEverywhere = (calls: Record<string, unknown>) =>
        Object.fromEntries(Object.keys(calls).map((name) => [name, 404]))

      /** What a write could have changed, read past the vendor API. */
      const snapshot = async (productId: string) => {
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const {
          data: [product],
        } = await query.graph({
          entity: "product",
          fields: [
            "id",
            "subtitle",
            "status",
            "collection_id",
            "variants.id",
            "variants.title",
            "categories.id",
            "sales_channels.id",
            "shipping_profile.id",
          ],
          filters: { id: productId },
        })
        const { data: changes } = await query.graph({
          entity: "product_change",
          fields: ["id", "created_by"],
          filters: { product_id: productId },
        })
        return { product, changes }
      }

      beforeEach(async () => {
        container = getContainer()
        await createAdminUser(dbConnection, adminHeaders, container)

        maker = await setUpStore("maker@test.com", "Maker Store")
        other = await setUpStore("other@test.com", "Other Store")

        profile = await createShippingProfile(container, { name: "Fragile" })

        const productModule = container.resolve(Modules.PRODUCT)
        ;[category] = await productModule.createProductCategories([
          { name: "Cups", is_active: true },
        ])
        ;[collection] = await productModule.createProductCollections([
          { title: "Summer" },
        ])
        salesChannel = await container
          .resolve(Modules.SALES_CHANNEL)
          .createSalesChannels({ name: "Wholesale" })
        ;[attribute] = (
          await createProductAttributesWorkflow(container).run({
            input: {
              attributes: [
                {
                  name: "Finish",
                  type: AttributeType.TEXT,
                  is_variant_axis: false,
                  values: [],
                },
              ],
            },
          })
        ).result
      })

      it("refuses every write to another store's product from a store the operator lets sell it", async () => {
        const product = await createVendorProduct(api, maker.headers, {
          title: "Maker's cup",
        })
        await allowlist(product.id, [maker, other])
        const before = await snapshot(product.id)

        // Sending a published product for review is refused to every store;
        // the drafts below pin it.
        const { submit: _published, ...calls } = writes(product)
        expect(await attempt(calls, other)).toEqual(refusedEverywhere(calls))
        expect(await snapshot(product.id)).toEqual(before)
      })

      it("refuses every write to another store's product with no allowlist, the shape every store-made product has", async () => {
        // A store-made product gets no allowlist, so every store sees it and
        // offers on it. In production one store filed 56 change requests on
        // four products another store made, all of this shape.
        const product = await createVendorProduct(api, maker.headers, {
          title: "Unrestricted cup",
        })
        const before = await snapshot(product.id)

        const { submit: _published, ...calls } = writes(product)
        expect(await attempt(calls, other)).toEqual(refusedEverywhere(calls))
        expect(await snapshot(product.id)).toEqual(before)
        expect(
          (await api.get(`/vendor/products/${product.id}`, other.headers)).data
            .product.is_editable
        ).toBe(false)
      })

      it("refuses every write to an operator-made product shared by several stores, from each of them", async () => {
        const shared = await operatorProduct("Shared cup", "published", [maker, other])
        const open = await operatorProduct("Open cup", "published", [])
        const draft = await operatorProduct("Shared draft", "draft", [maker, other])

        const products = { shared, open, draft }
        const before: Record<string, unknown> = {}
        const statuses: Record<string, unknown> = {}
        const expected: Record<string, unknown> = {}
        for (const [name, product] of Object.entries(products)) {
          before[name] = await snapshot(product.id)
          const calls = writes(product)
          for (const [storeName, store] of Object.entries({ maker, other })) {
            statuses[`${name} by ${storeName}`] = await attempt(calls, store)
            expected[`${name} by ${storeName}`] = refusedEverywhere(calls)
          }
        }

        expect(statuses).toEqual(expected)
        for (const [name, product] of Object.entries(products)) {
          expect(await snapshot(product.id)).toEqual(before[name])
        }
      })

      it("lets the maker change its product, and the one store an operator product is assigned to", async () => {
        const own = await createVendorProduct(api, maker.headers, {
          title: "Maker's own cup",
        })
        await allowlist(own.id, [maker, other])
        const assigned = await operatorProduct("Assigned cup", "published", [maker])

        for (const product of [own, assigned]) {
          const calls = writes(product)

          expect(
            await attempt(
              {
                edit: calls.edit,
                shippingProfile: calls.shippingProfile,
                category: calls.category,
                collection: calls.collection,
                salesChannel: calls.salesChannel,
              },
              maker
            )
          ).toEqual({
            edit: 202,
            shippingProfile: 202,
            category: 200,
            collection: 200,
            salesChannel: 200,
          })

          const { product: after } = await snapshot(product.id)
          expect(after.subtitle).toEqual("changed")
          expect(after.shipping_profile.id).toEqual(profile.id)
          expect(after.categories.map((c: { id: string }) => c.id)).toEqual([
            category.id,
          ])
          expect(after.collection_id).toEqual(collection.id)
          expect(
            after.sales_channels.map((c: { id: string }) => c.id)
          ).toContain(salesChannel.id)
        }
      })

      it("still lets a store offer on a product it may not change", async () => {
        const product = await createVendorProduct(api, maker.headers, {
          title: "Offered cup",
        })
        await allowlist(product.id, [maker, other])
        const shared = await operatorProduct("Offered shared cup", "published", [
          maker,
          other,
        ])

        for (const [index, variantId] of [
          product.variants[0].id,
          shared.variants[0].id,
        ].entries()) {
          const offer = await api.post(
            `/vendor/offers`,
            {
              sku: `MAKER-ONLY-${index}`,
              variant_id: variantId,
              shipping_profile_id: profile.id,
              inventory_items: [
                {
                  title: `Inventory ${index}`,
                  stock_levels: [
                    { location_id: other.locationId, stocked_quantity: 5 },
                  ],
                },
              ],
              prices: [{ amount: 1000, currency_code: "usd" }],
            },
            other.headers
          )
          expect(offer.status).toEqual(201)
        }
      })

      it("tells the panel which products a store may change", async () => {
        const own = await createVendorProduct(api, maker.headers, {
          title: "Flagged cup",
        })
        await allowlist(own.id, [maker, other])
        const shared = await operatorProduct("Flagged shared cup", "published", [
          maker,
          other,
        ])
        const assigned = await operatorProduct("Flagged assigned cup", "published", [
          maker,
        ])

        const editable = async (store: Store, productId: string) =>
          (await api.get(`/vendor/products/${productId}`, store.headers)).data
            .product.is_editable

        expect(await editable(maker, own.id)).toBe(true)
        expect(await editable(other, own.id)).toBe(false)
        expect(await editable(maker, shared.id)).toBe(false)
        expect(await editable(maker, assigned.id)).toBe(true)

        const { data: list } = await api.get(
          `/vendor/products?id[]=${own.id}&id[]=${shared.id}&id[]=${assigned.id}`,
          maker.headers
        )
        expect(
          Object.fromEntries(
            list.products.map((p: { id: string; is_editable: boolean }) => [
              p.id,
              p.is_editable,
            ])
          )
        ).toEqual({ [own.id]: true, [shared.id]: false, [assigned.id]: true })

        const variant = async (store: Store) =>
          (
            await api.get(
              `/vendor/products/${own.id}/variants/${own.variants[0].id}`,
              store.headers
            )
          ).data.variant.is_editable
        expect(await variant(maker)).toBe(true)
        expect(await variant(other)).toBe(false)
      })
    })
  },
})
