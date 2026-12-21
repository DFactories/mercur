process.env.MEDUSA_FF_PRODUCT_REQUEST = "true"

import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"

import { adminHeaders, createAdminUser } from "../../helpers/create-admin-user"
import { createSellerUser } from "../../helpers/create-seller-user"
import { createVendorProduct } from "../../helpers/create-product"

/**
 * REGRESSION — a variant added with no option value (supply store, 2026-12-21).
 *
 * Medusa checks a new variant's option values only when some are sent. A
 * store's "add variant" on a product with no variant axis sent none, so the
 * variant was made with no option at all; the next axis added to that product
 * gave it the same value as its sibling and every attribute save failed with
 * «Variant "undefined" has same combination of option values». The admin
 * variant create had the same hole.
 *
 * Once filled in, a second variant on such a product repeats its sibling's
 * placeholder value. Medusa refuses that only when the operator confirms the
 * request, after the product update, so it is refused when the request is filed.
 */

jest.setTimeout(120000)

type Headers = { headers: Record<string, string> }
type VariantRow = { id: string; title: string; options: { value: string }[] | null }

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("A new variant carries a value for every option of its product", () => {
      let container: MedusaContainer
      let sellerHeaders: Headers

      const variantsOf = async (productId: string) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "product_variant",
          fields: ["id", "title", "options.value"],
          filters: { product_id: productId },
        })
        return data as VariantRow[]
      }

      const statusOf = (call: () => Promise<{ status: number }>) =>
        call()
          .then((r) => r.status)
          .catch((e: { response?: { status: number } }) => e.response?.status)

      beforeEach(async () => {
        container = getContainer()
        await createAdminUser(dbConnection, adminHeaders, container)
        sellerHeaders = (
          await createSellerUser(container, {
            email: "variant-options@test.com",
            name: "Variant Options Store",
          })
        ).headers
      })

      it("refuses a store's second variant on a product with no variant axis", async () => {
        const product = await createVendorProduct(api, sellerHeaders, {
          title: "No axis",
          status: "draft",
        })

        expect(
          await statusOf(() =>
            api.post(`/vendor/products/${product.id}/variants`, { title: "Second" }, sellerHeaders)
          )
        ).toEqual(400)

        const variants = await variantsOf(product.id)
        expect(variants.map((v) => v.title)).toEqual(["Default"])
        expect(variants.every((v) => (v.options ?? []).length > 0)).toBe(true)
      })

      const publishedNoAxis = async (title: string) => {
        const product = await createVendorProduct(api, sellerHeaders, { title, status: "proposed" })
        await api.post(`/admin/products/${product.id}/confirm`, {}, adminHeaders)
        return product
      }

      const call = (request: Promise<{ status: number; data: Record<string, unknown> }>) =>
        request.catch(
          (e: { response: { status: number; data: Record<string, unknown> } }) => e.response
        )

      it("refuses a store's second variant on a published product with no axis when it is filed", async () => {
        const product = await publishedNoAxis("Published no axis")

        const refused = await call(
          api.post(`/vendor/products/${product.id}/variants`, { title: "Second" }, sellerHeaders)
        )
        expect(refused.status).toEqual(400)
        expect(refused.data.message).toEqual("Variant (Default) with provided options already exists.")

        const { data: adds } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "product_change_action",
          fields: ["id"],
          filters: { product_id: product.id, action: "VARIANT_ADD" },
        })
        expect(adds).toEqual([])
      })

      it("counts the store's open request: a removal asked for frees the place, an add asked for takes it", async () => {
        const product = await publishedNoAxis("Swap the only variant")

        const removal = await call(
          api.delete(`/vendor/products/${product.id}/variants/${product.variants[0].id}`, sellerHeaders)
        )
        expect(removal.status).toEqual(202)

        const added = await call(
          api.post(`/vendor/products/${product.id}/variants`, { title: "Replacement" }, sellerHeaders)
        )
        expect(added.status).toEqual(202)
        expect((added.data.product_change as { status: string }).status).toEqual("pending")

        const third = await call(
          api.post(`/vendor/products/${product.id}/variants`, { title: "Third" }, sellerHeaders)
        )
        expect(third.status).toEqual(400)
        expect(third.data.message).toEqual("Variant (Replacement) with provided options already exists.")

        const changeId = (added.data.product_change as { id: string }).id
        const confirmed = await api.post(`/admin/product-changes/${changeId}/confirm`, {}, adminHeaders)
        expect(confirmed.status).toEqual(200)

        const variants = await variantsOf(product.id)
        expect(variants.map((v) => [v.title, (v.options ?? []).map((o) => o.value)])).toEqual([
          ["Replacement", ["__default__"]],
        ])
      })

      it("counts every store's pending adds when filing; confirm refuses a removal of a variant already gone", async () => {
        const product = await publishedNoAxis("Two stores")
        const otherHeaders = (
          await createSellerUser(container, {
            email: "variant-options-other@test.com",
            name: "Other Store",
          })
        ).headers
        const v0 = product.variants[0].id
        // A removal is asked for only by a store the product is made for.
        const { data: stores } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "seller",
          fields: ["id"],
        })
        await api.post(
          `/admin/products/${product.id}/sellers`,
          { add: (stores as { id: string }[]).map((s) => s.id), remove: [] },
          adminHeaders
        )

        expect(
          (await call(api.delete(`/vendor/products/${product.id}/variants/${v0}`, sellerHeaders))).status
        ).toEqual(202)
        const makerAdd = await call(
          api.post(`/vendor/products/${product.id}/variants`, { title: "MakerX" }, sellerHeaders)
        )
        expect(makerAdd.status).toEqual(202)

        const otherRemoval = await call(
          api.delete(`/vendor/products/${product.id}/variants/${v0}`, otherHeaders)
        )
        expect(otherRemoval.status).toEqual(202)
        const otherAdd = await call(
          api.post(`/vendor/products/${product.id}/variants`, { title: "OtherY" }, otherHeaders)
        )
        expect(otherAdd.status).toEqual(400)
        // Another store's pending variant is not this store's to read.
        expect(otherAdd.data.message).toEqual("apiErrors.product.variantOptionsRequested")

        const makerChange = (makerAdd.data.product_change as { id: string }).id
        const otherChange = (otherRemoval.data.product_change as { id: string }).id
        expect(
          (await api.post(`/admin/product-changes/${makerChange}/confirm`, {}, adminHeaders)).status
        ).toEqual(200)
        const stale = await call(
          api.post(`/admin/product-changes/${otherChange}/confirm`, {}, adminHeaders)
        )
        expect(stale.status).toEqual(400)
        expect(stale.data.message).toEqual("apiErrors.product.requestEditsMissingVariant")

        const variants = await variantsOf(product.id)
        expect(variants.map((v) => [v.title, (v.options ?? []).map((o) => o.value)])).toEqual([
          ["MakerX", ["__default__"]],
        ])
      })

      it("counts the placeholder's place again on confirm, before anything is written", async () => {
        const product = await publishedNoAxis("Taken before confirm")
        await api.delete(`/admin/products/${product.id}/variants/${product.variants[0].id}`, adminHeaders)
        const tag = (await api.post(`/admin/product-tags`, { value: "placeholder-recount" }, adminHeaders))
          .data.product_tag as { id: string }

        const filed = await call(
          api.post(`/vendor/products/${product.id}/variants`, { title: "Store variant" }, sellerHeaders)
        )
        expect(filed.status).toEqual(202)
        expect(
          (await call(api.post(`/vendor/products/${product.id}`, { tags: [{ id: tag.id }] }, sellerHeaders)))
            .status
        ).toEqual(202)

        await api.post(`/admin/products/${product.id}/variants`, { title: "Operator variant" }, adminHeaders)

        const changeId = (filed.data.product_change as { id: string }).id
        const refused = await call(api.post(`/admin/product-changes/${changeId}/confirm`, {}, adminHeaders))
        expect(refused.status).toEqual(400)
        expect(refused.data.message).toEqual(
          "Variant (Operator variant) with provided options already exists."
        )

        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "product",
          fields: ["tags.id", "variants.title"],
          filters: { id: product.id },
        })
        const [after] = data as { tags?: { id: string }[]; variants: { title: string }[] }[]
        expect(after.tags ?? []).toEqual([])
        expect(after.variants.map((v) => v.title)).toEqual(["Operator variant"])
      })

      it("refuses on confirm a store's removal of a variant that is already gone", async () => {
        const product = await publishedNoAxis("Removed twice")
        const v0 = product.variants[0].id

        const removal = await call(api.delete(`/vendor/products/${product.id}/variants/${v0}`, sellerHeaders))
        expect(removal.status).toEqual(202)
        await api.delete(`/admin/products/${product.id}/variants/${v0}`, adminHeaders)

        const changeId = (removal.data.product_change as { id: string }).id
        const refused = await call(api.post(`/admin/product-changes/${changeId}/confirm`, {}, adminHeaders))
        expect(refused.status).toEqual(400)
        expect(refused.data.message).toEqual("apiErrors.product.requestEditsMissingVariant")
      })

      const publishedWithAxis = async (title: string) => {
        const product = await createVendorProduct(api, sellerHeaders, {
          title,
          status: "proposed",
          attributes: [{ title: "Size", values: ["A", "B", "C"], is_variant_axis: true }],
          variants: [{ title: "Size A", options: { Size: "A" } }],
        })
        await api.post(`/admin/products/${product.id}/confirm`, {}, adminHeaders)
        return product
      }

      const pendingAddTitles = async (productId: string) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "product_change_action",
          fields: ["details"],
          filters: { product_id: productId, action: "VARIANT_ADD" },
        })
        return (data as { details: { variant: { title: string } } }[])
          .map((a) => a.details.variant.title)
          .sort()
      }

      it("refuses on filing a value a live variant or an open request already holds, naming only what the store may read", async () => {
        const product = await publishedWithAxis("Axis filing")
        const otherHeaders = (
          await createSellerUser(container, {
            email: "variant-axis-other@test.com",
            name: "Axis Other Store",
          })
        ).headers

        const live = await call(
          api.post(`/vendor/products/${product.id}/variants`, { title: "Again A", options: { Size: "A" } }, sellerHeaders)
        )
        expect(live.status).toEqual(400)
        expect(live.data.message).toEqual("Variant (Size A) with provided options already exists.")

        const first = await call(
          api.post(`/vendor/products/${product.id}/variants`, { title: "Maker B", options: { Size: "B" } }, sellerHeaders)
        )
        expect(first.status).toEqual(202)

        const own = await call(
          api.post(`/vendor/products/${product.id}/variants`, { title: "Maker B again", options: { Size: "B" } }, sellerHeaders)
        )
        expect(own.status).toEqual(400)
        expect(own.data.message).toEqual("Variant (Maker B) with provided options already exists.")

        const other = await call(
          api.post(`/vendor/products/${product.id}/variants`, { title: "Other B", options: { Size: "B" } }, otherHeaders)
        )
        expect(other.status).toEqual(400)
        expect(other.data.message).toEqual("apiErrors.product.variantOptionsRequested")

        const otherC = await call(
          api.post(`/vendor/products/${product.id}/variants`, { title: "Other C", options: { Size: "C" } }, otherHeaders)
        )
        expect(otherC.status).toEqual(202)

        expect(await pendingAddTitles(product.id)).toEqual(["Maker B", "Other C"])
      })

      const tagRequest = async (productId: string, value: string) => {
        const tag = (await api.post(`/admin/product-tags`, { value }, adminHeaders)).data
          .product_tag as { id: string }
        expect(
          (await call(api.post(`/vendor/products/${productId}`, { tags: [{ id: tag.id }] }, sellerHeaders)))
            .status
        ).toEqual(202)
      }

      const tagsAndVariantsOf = async (productId: string) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "product",
          fields: ["tags.id", "variants.title", "variants.options.value"],
          filters: { id: productId },
        })
        const [after] = data as {
          tags?: { id: string }[]
          variants: { title: string; options: { value: string }[] }[]
        }[]
        return {
          tags: after.tags ?? [],
          variants: after.variants
            .map((v) => [v.title, v.options.map((o) => o.value)])
            .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
        }
      }

      it("checks a new variant's values against live variants on confirm, before anything is written", async () => {
        const product = await publishedWithAxis("Axis add confirm")

        const filed = await call(
          api.post(`/vendor/products/${product.id}/variants`, { title: "Store B", options: { Size: "B" } }, sellerHeaders)
        )
        expect(filed.status).toEqual(202)
        await tagRequest(product.id, "axis-add-recount")

        await api.post(
          `/admin/products/${product.id}/variants`,
          { title: "Operator B", options: { Size: "B" } },
          adminHeaders
        )

        const changeId = (filed.data.product_change as { id: string }).id
        const refused = await call(api.post(`/admin/product-changes/${changeId}/confirm`, {}, adminHeaders))
        expect(refused.status).toEqual(400)
        expect(refused.data.message).toEqual("Variant (Operator B) with provided options already exists.")

        expect(await tagsAndVariantsOf(product.id)).toEqual({
          tags: [],
          variants: [
            ["Operator B", ["B"]],
            ["Size A", ["A"]],
          ],
        })
      })

      it("checks a variant's changed values against live variants on confirm, before anything is written", async () => {
        const product = await publishedWithAxis("Axis update confirm")

        const filed = await call(
          api.post(
            `/vendor/products/${product.id}/variants/${product.variants[0].id}`,
            { options: { Size: "C" } },
            sellerHeaders
          )
        )
        expect(filed.status).toEqual(202)
        await tagRequest(product.id, "axis-update-recount")

        await api.post(
          `/admin/products/${product.id}/variants`,
          { title: "Operator C", options: { Size: "C" } },
          adminHeaders
        )

        const changeId = (filed.data.product_change as { id: string }).id
        const refused = await call(api.post(`/admin/product-changes/${changeId}/confirm`, {}, adminHeaders))
        expect(refused.status).toEqual(400)
        expect(refused.data.message).toEqual("Variant (Operator C) with provided options already exists.")

        expect(await tagsAndVariantsOf(product.id)).toEqual({
          tags: [],
          variants: [
            ["Operator C", ["C"]],
            ["Size A", ["A"]],
          ],
        })
      })

      const sizeOf = async (productId: string) => {
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "product_attribute",
          fields: ["id", "name", "values.id", "values.name"],
          filters: { product_id: productId },
        })
        return (data as { id: string; name: string; values: { id: string; name: string }[] }[]).find(
          (a) => a.name === "Size"
        )!
      }

      it("checks a new variant's values against the product's axis on confirm, before anything is written", async () => {
        const product = await publishedWithAxis("Axis value gone")

        const filed = await call(
          api.post(`/vendor/products/${product.id}/variants`, { title: "Store C", options: { Size: "C" } }, sellerHeaders)
        )
        expect(filed.status).toEqual(202)
        await tagRequest(product.id, "axis-value-gone")

        const size = await sizeOf(product.id)
        const removed = await api.post(
          `/admin/products/${product.id}/attributes/batch`,
          { update: [{ id: size.id, remove: [size.values.find((v) => v.name === "C")!.id] }] },
          adminHeaders
        )
        expect(removed.status).toEqual(200)

        const changeId = (filed.data.product_change as { id: string }).id
        const refused = await call(api.post(`/admin/product-changes/${changeId}/confirm`, {}, adminHeaders))
        expect(refused.status).toEqual(400)
        expect(refused.data.message).toEqual("apiErrors.product.requestVariantValuesStale")

        expect(await tagsAndVariantsOf(product.id)).toEqual({
          tags: [],
          variants: [["Size A", ["A"]]],
        })
      })

      it("checks a new variant's values against an axis added since it was filed, before anything is written", async () => {
        const product = await publishedWithAxis("Axis added")

        const filed = await call(
          api.post(`/vendor/products/${product.id}/variants`, { title: "Store B", options: { Size: "B" } }, sellerHeaders)
        )
        expect(filed.status).toEqual(202)
        await tagRequest(product.id, "axis-added")

        const added = await api.post(
          `/admin/products/${product.id}/attributes/batch`,
          { add: [{ title: "Color", values: ["Red"], is_variant_axis: true }] },
          adminHeaders
        )
        expect(added.status).toEqual(200)

        const changeId = (filed.data.product_change as { id: string }).id
        const refused = await call(api.post(`/admin/product-changes/${changeId}/confirm`, {}, adminHeaders))
        expect(refused.status).toEqual(400)
        expect(refused.data.message).toEqual("apiErrors.product.requestVariantValuesStale")

        const after = await tagsAndVariantsOf(product.id)
        expect(after.tags).toEqual([])
        expect(after.variants.map(([title]) => title)).toEqual(["Size A"])
      })

      it("refuses on confirm a staged update that clears a variant's values", async () => {
        const product = await publishedNoAxis("Values cleared")
        const variantId = product.variants[0].id

        const filed = await call(
          api.post(`/vendor/products/${product.id}/variants/${variantId}`, { title: "Renamed" }, sellerHeaders)
        )
        expect(filed.status).toEqual(202)
        const changeId = (filed.data.product_change as { id: string }).id

        // No route files `{}`; only a request staged before filing normalised
        // options can hold one.
        const service = container.resolve<{
          listProductChangeActions: (
            filters: Record<string, unknown>
          ) => Promise<{ id: string; details: { fields: Record<string, unknown> } }[]>
          updateProductChangeActions: (data: Record<string, unknown>[]) => Promise<unknown>
        }>("product_edit")
        const [action] = await service.listProductChangeActions({
          product_change_id: changeId,
          action: "VARIANT_UPDATE",
        })
        await service.updateProductChangeActions([
          { id: action.id, details: { ...action.details, fields: { ...action.details.fields, options: {} } } },
        ])

        const refused = await call(api.post(`/admin/product-changes/${changeId}/confirm`, {}, adminHeaders))
        expect(refused.status).toEqual(400)
        expect(refused.data.message).toEqual("apiErrors.product.requestVariantValuesStale")

        const [variant] = await variantsOf(product.id)
        expect(variant.title).toEqual("Default")
        expect((variant.options ?? []).map((o) => o.value)).toEqual(["__default__"])
      })

      // The product update is written before the variants, and Medusa's batch
      // rollback reverts its columns only.
      it("puts back everything the request's product update wrote when a variant write fails on confirm", async () => {
        const product = await createVendorProduct(api, sellerHeaders, {
          title: "Rollback all",
          status: "proposed",
          attributes: [{ title: "Size", values: ["A", "B", "C"], is_variant_axis: true }],
          variants: [{ title: "Size A", options: { Size: "A" } }],
          extra: {
            images: [
              { url: "https://example.com/rollback-a.png" },
              { url: "https://example.com/rollback-b.png" },
            ],
            metadata: { origin: "factory" },
          },
        })
        await api.post(`/admin/products/${product.id}/confirm`, {}, adminHeaders)

        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const knex = container.resolve<{
          raw: (sql: string, bindings: unknown[]) => Promise<{ rows: { image_id: string }[] }>
        }>(ContainerRegistrationKeys.PG_CONNECTION)
        const productState = async () => {
          const { data } = await query.graph({
            entity: "product",
            fields: ["title", "metadata", "tags.id", "categories.id", "images.id", "images.url"],
            filters: { id: product.id },
          })
          const [p] = data as {
            title: string
            metadata: Record<string, unknown> | null
            tags?: { id: string }[]
            categories?: { id: string }[]
            images?: { id: string; url: string }[]
          }[]
          const { rows } = await knex.raw(
            `select image_id from product_variant_product_image where variant_id = ? and deleted_at is null`,
            [product.variants[0].id]
          )
          return {
            title: p.title,
            metadata: p.metadata,
            tags: (p.tags ?? []).map((t) => t.id),
            categories: (p.categories ?? []).map((c) => c.id),
            images: (p.images ?? []).map((i) => `${i.id} ${i.url}`).sort(),
            variantImages: rows.map((r) => r.image_id),
          }
        }

        const images = (await productState()).images.map((i) => {
          const [id, url] = i.split(" ")
          return { id, url }
        })
        const linked = images.find((i) => i.url.endsWith("rollback-a.png"))!
        const kept = images.find((i) => i.url.endsWith("rollback-b.png"))!
        await container
          .resolve<{
            addImageToVariant: (data: { variant_id: string; image_id: string }[]) => Promise<unknown>
          }>("product")
          .addImageToVariant([{ variant_id: product.variants[0].id, image_id: linked.id }])
        const before = await productState()
        expect(before.variantImages).toEqual([linked.id])

        const filed = await call(
          api.post(
            `/vendor/products/${product.id}/variants`,
            { title: "Store B", sku: "ROLLBACK-SKU", options: { Size: "B" } },
            sellerHeaders
          )
        )
        expect(filed.status).toEqual(202)
        const tag = (await api.post(`/admin/product-tags`, { value: "rollback-tag" }, adminHeaders)).data
          .product_tag as { id: string }
        const category = (
          await api.post(`/admin/product-categories`, { name: "Rollback category", is_active: true }, adminHeaders)
        ).data.product_category as { id: string }
        const edited = await call(
          api.post(
            `/vendor/products/${product.id}`,
            {
              title: "Renamed by the store",
              tags: [{ id: tag.id }],
              categories: [{ id: category.id }],
              images: [kept],
              metadata: { origin: "factory", added: "by the store" },
            },
            sellerHeaders
          )
        )
        expect(edited.status).toEqual(202)

        await api.post(
          `/admin/products/${product.id}/variants`,
          { title: "Operator C", sku: "ROLLBACK-SKU", options: { Size: "C" } },
          adminHeaders
        )

        const changeId = (filed.data.product_change as { id: string }).id
        const refused = await call(api.post(`/admin/product-changes/${changeId}/confirm`, {}, adminHeaders))
        expect(refused.status).toEqual(400)
        expect(refused.data.message).toEqual("Product variant with sku: ROLLBACK-SKU, already exists.")

        expect(await productState()).toEqual(before)
      })

      it("takes back the request's variant image links when a later write fails on confirm", async () => {
        const product = await createVendorProduct(api, sellerHeaders, {
          title: "Rollback links",
          status: "proposed",
          attributes: [{ title: "Size", values: ["A", "B", "C"], is_variant_axis: true }],
          variants: [{ title: "Size A", options: { Size: "A" } }],
          extra: { images: [{ url: "https://example.com/links-a.png" }] },
        })
        await api.post(`/admin/products/${product.id}/confirm`, {}, adminHeaders)
        const variantId = product.variants[0].id

        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "product",
          fields: ["images.id"],
          filters: { id: product.id },
        })
        const [image] = (data[0] as { images: { id: string }[] }).images
        const linksOf = async () =>
          (
            await container
              .resolve<{
                raw: (sql: string, bindings: unknown[]) => Promise<{ rows: { image_id: string }[] }>
              }>(ContainerRegistrationKeys.PG_CONNECTION)
              .raw(
                `select image_id from product_variant_product_image where variant_id = ? and deleted_at is null`,
                [variantId]
              )
          ).rows.map((r) => r.image_id)

        const filed = await call(
          api.post(
            `/vendor/products/${product.id}/variants/${variantId}`,
            { images: { add: [image.id] } },
            sellerHeaders
          )
        )
        expect(filed.status).toEqual(202)
        const size = await sizeOf(product.id)
        const trimmed = await call(
          api.post(
            `/vendor/products/${product.id}/attributes/batch`,
            { update: [{ id: size.id, remove: [size.values.find((v) => v.name === "C")!.id] }] },
            sellerHeaders
          )
        )
        expect(trimmed.status).toEqual(202)

        await api.post(
          `/admin/products/${product.id}/variants`,
          { title: "Operator C", options: { Size: "C" } },
          adminHeaders
        )

        const changeId = (filed.data.product_change as { id: string }).id
        const refused = await call(api.post(`/admin/product-changes/${changeId}/confirm`, {}, adminHeaders))
        expect(refused.status).toEqual(400)

        expect(await linksOf()).toEqual([])
      })

      // The link table has no unique index on the pair.
      it("links an image a variant already has only once", async () => {
        const product = await createVendorProduct(api, sellerHeaders, {
          title: "Link once",
          status: "proposed",
          extra: { images: [{ url: "https://example.com/link-once.png" }] },
        })
        await api.post(`/admin/products/${product.id}/confirm`, {}, adminHeaders)
        const variantId = product.variants[0].id

        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "product",
          fields: ["images.id"],
          filters: { id: product.id },
        })
        const [image] = (data[0] as { images: { id: string }[] }).images
        const linksOf = async () =>
          (
            await container
              .resolve<{
                raw: (sql: string, bindings: unknown[]) => Promise<{ rows: { image_id: string }[] }>
              }>(ContainerRegistrationKeys.PG_CONNECTION)
              .raw(
                `select image_id from product_variant_product_image where variant_id = ? and deleted_at is null`,
                [variantId]
              )
          ).rows.map((r) => r.image_id)

        // Added and removed in one request: the removal wins, as it always has.
        const both = await call(
          api.post(
            `/vendor/products/${product.id}/variants/${variantId}`,
            { images: { add: [image.id], remove: [image.id] } },
            sellerHeaders
          )
        )
        expect(both.status).toEqual(202)
        const bothId = (both.data.product_change as { id: string }).id
        expect((await call(api.post(`/admin/product-changes/${bothId}/confirm`, {}, adminHeaders))).status).toEqual(200)
        expect(await linksOf()).toEqual([])

        await container
          .resolve<{
            addImageToVariant: (data: { variant_id: string; image_id: string }[]) => Promise<unknown>
          }>("product")
          .addImageToVariant([{ variant_id: variantId, image_id: image.id }])

        const filed = await call(
          api.post(
            `/vendor/products/${product.id}/variants/${variantId}`,
            { images: { add: [image.id, image.id] } },
            sellerHeaders
          )
        )
        expect(filed.status).toEqual(202)

        const changeId = (filed.data.product_change as { id: string }).id
        expect((await call(api.post(`/admin/product-changes/${changeId}/confirm`, {}, adminHeaders))).status).toEqual(
          200
        )

        expect(await linksOf()).toEqual([image.id])
      })

      it("refuses an operator's variant that leaves an axis without a value", async () => {
        const { result } = await createProductsWorkflow(container).run({
          input: {
            products: [
              {
                title: "With axis",
                status: "published" as const,
                options: [{ title: "Size", values: ["A", "B"] }],
                variants: [
                  { title: "A", manage_inventory: false, options: { Size: "A" } },
                ],
              },
            ],
          },
        })
        const productId = result[0].id

        expect(
          await statusOf(() =>
            api.post(`/admin/products/${productId}/variants`, { title: "No size" }, adminHeaders)
          )
        ).toEqual(400)

        const variants = await variantsOf(productId)
        expect(variants.map((v) => v.title)).toEqual(["A"])

        const res = await api.post(
          `/admin/products/${productId}/variants`,
          { title: "B", options: { Size: "B" } },
          adminHeaders
        )
        expect(res.status).toEqual(200)
        expect((await variantsOf(productId)).every((v) => (v.options ?? []).length === 1)).toBe(true)
      })
    })
  },
})
