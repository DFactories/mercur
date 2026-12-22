process.env.MEDUSA_FF_PRODUCT_REQUEST = "true"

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
 * Owner's decision 13 (2026-11-23): a product's category, collection and
 * sales-channel links are set only by the store that MADE it, or by the one
 * store an operator product is assigned to (assisted onboarding). The
 * shipping-profile pick, applied at once like a link, follows the same rule.
 *
 * Every other write is a change request that waits for the operator. Any
 * store may file one on a master a store made; once the operator assigns a
 * product to stores, only those stores may (owner, 2026-12-15, keeping the
 * behaviour production had). Run with the product-request flag on, as in
 * production, so no request changes the product by itself.
 */

jest.setTimeout(180000)

type Store = { id: string; headers: any; locationId: string }
type Product = { id: string; variants: { id: string }[] }

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Vendor product writes — links stay with the maker, changes wait for the operator", () => {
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

      /** A master the maker store made, published by the operator. */
      const makerProduct = async (title: string): Promise<Product> => {
        const product = await createVendorProduct(api, maker.headers, {
          title,
          status: "proposed",
        })
        await container
          .resolve(Modules.PRODUCT)
          .updateProducts(product.id, { status: "published" })
        return product
      }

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

      /** The writes applied at once: they stay with the product's maker. */
      const links = (product: Product) => ({
        shippingProfile: (h: any) =>
          api.post(
            `/vendor/products/${product.id}`,
            { shipping_profile_id: profile.id },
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
      })

      /** The writes filed for the operator's review. */
      const requests = (product: Product) => ({
        edit: (h: any) =>
          api.post(`/vendor/products/${product.id}`, { subtitle: "changed" }, h),
        attributes: (h: any) =>
          api.post(
            `/vendor/products/${product.id}/attributes/batch`,
            { add: [{ id: attribute.id, value: "Matte" }] },
            h
          ),
        editVariant: (h: any) =>
          api.post(
            `/vendor/products/${product.id}/variants/${product.variants[0].id}`,
            { title: "Renamed" },
            h
          ),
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

      const acceptedEverywhere = (calls: Record<string, unknown>) =>
        Object.fromEntries(Object.keys(calls).map((name) => [name, 202]))

      /** The changes a store filed on a product: every one still waits. */
      const filedBy = async (productId: string, store: Store) => {
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data } = await query.graph({
          entity: "product_change",
          fields: ["status"],
          filters: { product_id: productId, created_by: store.id },
        })
        return (data as { status: string }[]).map((change) => change.status)
      }

      it("keeps a product's links with its maker, even from a store the operator lets change it", async () => {
        const product = await makerProduct("Maker's cup")
        await allowlist(product.id, [maker, other])
        const before = await snapshot(product.id)

        const linkCalls = links(product)
        expect(await attempt(linkCalls, other)).toEqual(refusedEverywhere(linkCalls))

        // The operator assigned it to both stores, so either may ask.
        const requestCalls = requests(product)
        expect(await attempt(requestCalls, other)).toEqual(
          acceptedEverywhere(requestCalls)
        )
        expect((await snapshot(product.id)).product).toEqual(before.product)
        const filed = await filedBy(product.id, other)
        expect(filed.length).toBeGreaterThan(0)
        expect(filed.every((status) => status === "pending")).toBe(true)
      })

      it("keeps the links of a product with no allowlist, the shape every store-made product has, with its maker", async () => {
        // A store-made product gets no allowlist, so every store sees it,
        // offers on it and may ask for a change, which waits for the operator.
        // Removing one variant is such a change; deleting the whole product is
        // never another store's to ask (2.5.0): it is not found.
        const product = await makerProduct("Unrestricted cup")
        const before = await snapshot(product.id)

        const linkCalls = links(product)
        expect(await attempt(linkCalls, other)).toEqual(refusedEverywhere(linkCalls))

        const requestCalls = requests(product)
        expect(await attempt(requestCalls, other)).toEqual({
          ...acceptedEverywhere(requestCalls),
          delete: 404,
        })
        expect((await snapshot(product.id)).product).toEqual(before.product)
        const filed = await filedBy(product.id, other)
        expect(filed.length).toBeGreaterThan(0)
        expect(filed.every((status) => status === "pending")).toBe(true)
        expect(
          (await api.get(`/vendor/products/${product.id}`, other.headers)).data
            .product.is_editable
        ).toBe(true)
      })

      it("keeps the links of an operator-made product shared by several stores, or by none, with the operator", async () => {
        const products = {
          shared: await operatorProduct("Shared cup", "published", [maker, other]),
          open: await operatorProduct("Open cup", "published", []),
          draft: await operatorProduct("Shared draft", "draft", [maker, other]),
        }
        const before: Record<string, unknown> = {}
        const statuses: Record<string, unknown> = {}
        const expected: Record<string, unknown> = {}
        for (const [name, product] of Object.entries(products)) {
          before[name] = await snapshot(product.id)
          const calls = links(product)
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

      it("lets the maker link its product, and the one store an operator product is assigned to", async () => {
        const own = await makerProduct("Maker's own cup")
        await allowlist(own.id, [maker, other])
        const assigned = await operatorProduct("Assigned cup", "published", [maker])

        for (const product of [own, assigned]) {
          expect(
            await attempt(
              { edit: requests(product).edit, ...links(product) },
              maker
            )
          ).toEqual({
            edit: 202,
            shippingProfile: 202,
            category: 200,
            collection: 200,
            salesChannel: 200,
          })

          // The profile and the sales channel are set at once; the edit and,
          // on a published product, the category and the collection wait for
          // the operator.
          const { product: after } = await snapshot(product.id)
          expect(after.subtitle).not.toEqual("changed")
          expect(after.shipping_profile.id).toEqual(profile.id)
          expect(after.categories ?? []).toEqual([])
          expect(after.collection_id ?? null).toBeNull()
          expect(
            after.sales_channels.map((c: { id: string }) => c.id)
          ).toContain(salesChannel.id)
          // Beside the maker's own product submission, its edit waits.
          expect(await filedBy(product.id, maker)).toContain("pending")
        }
      })

      it("still lets a store offer on a product it may not change", async () => {
        const product = await makerProduct("Offered cup")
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
        const own = await makerProduct("Flagged cup")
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

        // Every store the operator assigned a product to may ask for a change;
        // a store it was not assigned to may not.
        expect(await editable(maker, own.id)).toBe(true)
        expect(await editable(other, own.id)).toBe(true)
        expect(await editable(maker, shared.id)).toBe(true)
        expect(await editable(maker, assigned.id)).toBe(true)
        expect(await editable(other, assigned.id)).toBe(false)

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
        ).toEqual({ [own.id]: true, [shared.id]: true, [assigned.id]: true })

        const { data: otherList } = await api.get(
          `/vendor/products?id[]=${own.id}&id[]=${shared.id}&id[]=${assigned.id}`,
          other.headers
        )
        expect(
          Object.fromEntries(
            otherList.products.map((p: { id: string; is_editable: boolean }) => [
              p.id,
              p.is_editable,
            ])
          )
        ).toEqual({ [own.id]: true, [shared.id]: true, [assigned.id]: false })

        const variant = async (store: Store, product: Product) =>
          (
            await api.get(
              `/vendor/products/${product.id}/variants/${product.variants[0].id}`,
              store.headers
            )
          ).data.variant.is_editable
        expect(await variant(maker, own)).toBe(true)
        expect(await variant(other, own)).toBe(true)
        expect(await variant(other, assigned)).toBe(false)
      })
    })
  },
})
