// The approval queue is ON in production; the shared test env turns it off.
process.env.MEDUSA_FF_PRODUCT_REQUEST = "true"

import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  MercurModules,
  ProductChangeActionType,
  ProductChangeStatus,
} from "@mercurjs/types"

import { autoConfirmProductChangeWorkflow } from "@mercurjs/core/workflows"

import {
  adminHeaders,
  createAdminUser,
} from "../../helpers/create-admin-user"
import { createSellerUser } from "../../helpers/create-seller-user"

jest.setTimeout(120_000)

/**
 * Production, 2026-10-05: an operator editing a published product was refused
 * every second save — "There is already an active update request…" — because
 * a store may hold only one open request per product. Decided the same day:
 * the next save joins the open request, and the operator reviews one combined
 * change with the latest value of everything.
 */
medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Vendor edits to a published product join the open request", () => {
      let container: MedusaContainer
      let sellerHeaders: { headers: Record<string, string> }
      let sellerId: string

      beforeAll(() => {
        container = getContainer()
      })

      beforeEach(async () => {
        await createAdminUser(dbConnection, adminHeaders, container)
        const res = await createSellerUser(container, {
          email: "merge-seller@test.com",
          name: "Merge Seller",
        })
        sellerHeaders = res.headers
        sellerId = res.seller.id
      })

      const createDraft = async (title: string) => {
        const res = await api.post(
          `/vendor/products`,
          { title, status: "proposed", variants: [{ title: "Default" }] },
          sellerHeaders,
        )
        return res.data.product.id as string
      }

      const publish = (id: string) =>
        api.post(`/admin/products/${id}/confirm`, {}, adminHeaders)

      const product = async (id: string) =>
        (await api.get(`/vendor/products/${id}`, sellerHeaders)).data.product

      const preview = async (id: string) =>
        (await api.get(`/admin/products/${id}/preview`, adminHeaders)).data
          .product_change

      const confirm = (changeId: string) =>
        api.post(
          `/admin/product-changes/${changeId}/confirm`,
          {},
          adminHeaders,
        )

      it("keeps one request and shows the latest value of a field edited twice", async () => {
        const id = await createDraft("Original")
        await publish(id)

        const first = await api.post(
          `/vendor/products/${id}`,
          { title: "First" },
          sellerHeaders,
        )
        const second = await api.post(
          `/vendor/products/${id}`,
          { title: "Second", subtitle: "Sub" },
          sellerHeaders,
        )

        expect(second.data.product_change.id).toBe(first.data.product_change.id)
        expect(second.data.product_change.status).toBe(
          ProductChangeStatus.PENDING,
        )

        const change = await preview(id)
        const titleUpdates = change.actions.filter(
          (a: { action: string; details: { field?: string } }) =>
            a.action === ProductChangeActionType.UPDATE &&
            a.details.field === "title",
        )
        expect(titleUpdates).toHaveLength(1)
        expect(titleUpdates[0].details.value).toBe("Second")
        expect(titleUpdates[0].details.previous_value).toBe("Original")

        await confirm(change.id)
        const applied = await product(id)
        expect(applied.title).toBe("Second")
        expect(applied.subtitle).toBe("Sub")
      })

      const storePreview = async (id: string) =>
        (await api.get(`/vendor/products/${id}/preview`, sellerHeaders)).data
          .product_change

      it("withdraws a field the store sets back to its live value", async () => {
        const id = await createDraft("Original")
        await publish(id)

        const first = await api.post(
          `/vendor/products/${id}`,
          { title: "Changed" },
          sellerHeaders,
        )
        const back = await api.post(
          `/vendor/products/${id}`,
          { title: "Original" },
          sellerHeaders,
        )

        expect({
          same_request: back.data.product_change.id === first.data.product_change.id,
          status: back.data.product_change.status,
          store_preview: await storePreview(id),
          operator_preview: await preview(id),
          live_title: (await product(id)).title,
        }).toEqual({
          same_request: true,
          status: ProductChangeStatus.CANCELED,
          store_preview: null,
          operator_preview: null,
          live_title: "Original",
        })
      })

      it("keeps the rest of the request when one field goes back to live", async () => {
        const id = await createDraft("Kept")
        await publish(id)

        const first = await api.post(
          `/vendor/products/${id}`,
          { title: "Renamed" },
          sellerHeaders,
        )
        await api.post(`/vendor/products/${id}`, { subtitle: "Sub" }, sellerHeaders)
        const back = await api.post(
          `/vendor/products/${id}`,
          { title: "Kept" },
          sellerHeaders,
        )
        expect(back.data.product_change.status).toBe(ProductChangeStatus.PENDING)

        const change = await preview(id)
        expect(
          change.actions.map(
            (a: { action: string; details: { field?: string; value?: unknown } }) => [
              a.action,
              a.details.field,
              a.details.value,
            ],
          ),
        ).toEqual([[ProductChangeActionType.UPDATE, "subtitle", "Sub"]])

        await confirm(first.data.product_change.id)
        const applied = await product(id)
        expect({ title: applied.title, subtitle: applied.subtitle }).toEqual({
          title: "Kept",
          subtitle: "Sub",
        })
      })

      it("opens no request for a save that changes nothing", async () => {
        const id = await createDraft("Untouched")
        await publish(id)

        const res = await api.post(
          `/vendor/products/${id}`,
          { title: "Untouched" },
          sellerHeaders,
        )

        // Before: an empty request stayed open for the operator to review.
        expect({
          status: res.data.product_change.status,
          store_preview: await storePreview(id),
          operator_preview: await preview(id),
        }).toEqual({
          status: ProductChangeStatus.CANCELED,
          store_preview: null,
          operator_preview: null,
        })
      })

      it("leaves a pending value in place when a save sends it again", async () => {
        // The panel's edit forms open on the store's pending values and send
        // every field back, the untouched ones included.
        const id = await createDraft("Resent")
        await publish(id)

        await api.post(`/vendor/products/${id}`, { title: "Pending" }, sellerHeaders)
        await api.post(
          `/vendor/products/${id}`,
          { title: "Pending", subtitle: "Added" },
          sellerHeaders,
        )

        const change = await storePreview(id)
        expect(
          Object.fromEntries(
            change.actions.map(
              (a: { details: { field: string; value: unknown } }) => [
                a.details.field,
                a.details.value,
              ],
            ),
          ),
        ).toEqual({ title: "Pending", subtitle: "Added" })
      })

      it("waits while the operator holds the request before it joins it", async () => {
        const id = await createDraft("Held")
        await publish(id)
        const first = await api.post(
          `/vendor/products/${id}`,
          { title: "Queued" },
          sellerHeaders,
        )

        // The key the operator's confirm holds while it applies the request.
        const key = `product-change:${first.data.product_change.id}`
        const locking = container.resolve(Modules.LOCKING)
        await locking.acquire(key, { expire: 30 })
        const save = api.post(
          `/vendor/products/${id}`,
          { subtitle: "Later" },
          sellerHeaders,
        )
        const whileHeld = await new Promise((resolve) => setTimeout(resolve, 1500))
          .then(() => preview(id))
          .then((change) => change.actions.length)
          .finally(() => locking.release(key))
        const saved = await save

        expect({
          whileHeld,
          afterRelease: (await preview(id)).actions.length,
          status: saved.data.product_change.status,
        }).toEqual({
          whileHeld: 1,
          afterRelease: 2,
          status: ProductChangeStatus.PENDING,
        })
      })

      it("auto-confirms a request only once nobody else holds it", async () => {
        const id = await createDraft("Held confirm")
        await publish(id)
        const queued = await api.post(
          `/vendor/products/${id}`,
          { title: "Confirmed later" },
          sellerHeaders,
        )

        // An operator's save confirms its request through auto-confirm, which
        // runs the confirm as a step.
        const key = `product-change:${queued.data.product_change.id}`
        const locking = container.resolve(Modules.LOCKING)
        await locking.acquire(key, { expire: 30 })
        const run = autoConfirmProductChangeWorkflow(container).run({
          input: { change_id: queued.data.product_change.id, force: true },
        })
        const whileHeld = await new Promise((resolve) => setTimeout(resolve, 1500))
          .then(() => storePreview(id))
          .then((change) => change?.status ?? null)
          .finally(() => locking.release(key))
        await run

        expect({
          whileHeld,
          afterRelease: await storePreview(id),
          title: (await product(id)).title,
        }).toEqual({
          whileHeld: ProductChangeStatus.PENDING,
          afterRelease: null,
          title: "Confirmed later",
        })
      })

      it("shows the store the request its next save joins", async () => {
        const id = await createDraft("Two requests")
        await publish(id)
        const first = await api.post(
          `/vendor/products/${id}`,
          { title: "Older" },
          sellerHeaders,
        )
        // Two first saves at the same moment can each open a request.
        const requests = container.resolve(MercurModules.PRODUCT_EDIT) as {
          createProductChanges: (data: object[]) => Promise<unknown>
          updateProductChanges: (data: object) => Promise<unknown>
        }
        await requests.createProductChanges([
          { product_id: id, created_by: sellerId, status: ProductChangeStatus.PENDING },
        ])
        // Touched last, the older request is still the one a save joins.
        await requests.updateProductChanges({
          id: first.data.product_change.id,
          internal_note: "touched",
        })

        const shown = (
          await api.get(`/vendor/products/${id}/preview`, sellerHeaders)
        ).data.product_change
        expect(shown?.id).toBe(first.data.product_change.id)
      })

      it("withdraws every request the store has pending on the product", async () => {
        const id = await createDraft("Two requests to withdraw")
        await publish(id)
        await api.post(`/vendor/products/${id}`, { title: "First" }, sellerHeaders)
        // Two first saves at the same moment can each open a request.
        const requests = container.resolve(MercurModules.PRODUCT_EDIT) as {
          createProductChanges: (data: object[]) => Promise<unknown>
          listProductChanges: (filters: object) => Promise<{ id: string }[]>
        }
        await requests.createProductChanges([
          { product_id: id, created_by: sellerId, status: ProductChangeStatus.PENDING },
        ])

        const canceled = await api.post(`/vendor/products/${id}/cancel`, {}, sellerHeaders)

        const left = await requests.listProductChanges({
          product_id: id,
          created_by: sellerId,
          status: ProductChangeStatus.PENDING,
        })
        expect({ status: canceled.status, left }).toEqual({ status: 200, left: [] })
      })

      it("merges two edits of one variant", async () => {
        const id = await createDraft("Variant merge")
        await publish(id)
        const variantId = (await product(id)).variants[0].id

        const a = await api.post(
          `/vendor/products/${id}/variants/${variantId}`,
          { title: "Renamed" },
          sellerHeaders,
        )
        const b = await api.post(
          `/vendor/products/${id}/variants/${variantId}`,
          { sku: "SKU-1" },
          sellerHeaders,
        )
        expect(b.data.product_change.id).toBe(a.data.product_change.id)

        const change = await preview(id)
        const variantUpdates = change.actions.filter(
          (x: { action: string }) =>
            x.action === ProductChangeActionType.VARIANT_UPDATE,
        )
        expect(variantUpdates).toHaveLength(1)
        expect(variantUpdates[0].details.fields).toEqual({
          title: "Renamed",
          sku: "SKU-1",
        })

        await confirm(change.id)
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data } = await query.graph({
          entity: "variant",
          fields: ["id", "title", "sku"],
          filters: { id: variantId },
        })
        expect(data[0]).toEqual(
          expect.objectContaining({ title: "Renamed", sku: "SKU-1" }),
        )
      })

      it("applies value additions to two different axes saved separately", async () => {
        const id = await createDraft("Two axes")
        for (const title of ["حجم", "رنگ"]) {
          const res = await api.post(
            `/vendor/products/${id}/attributes/batch`,
            {
              add: [
                {
                  title,
                  values: [title === "حجم" ? "300 سی سی" : "نقره‌ای"],
                  is_variant_axis: true,
                },
              ],
            },
            sellerHeaders,
          )
          expect(res.status).toBe(202)
        }
        await publish(id)

        const attributes = (await product(id)).attributes as {
          id: string
          name: string
        }[]
        const volume = attributes.find((a) => a.name === "حجم")!
        const color = attributes.find((a) => a.name === "رنگ")!

        const first = await api.post(
          `/vendor/products/${id}/attributes/batch`,
          { update: [{ id: volume.id, add: [{ value: "500 سی سی" }] }] },
          sellerHeaders,
        )
        const second = await api.post(
          `/vendor/products/${id}/attributes/batch`,
          { update: [{ id: color.id, add: [{ value: "طلایی" }] }] },
          sellerHeaders,
        )
        expect(second.data.product_change.id).toBe(first.data.product_change.id)

        await confirm(first.data.product_change.id)

        const after = (await product(id)).attributes as {
          name: string
          all_values?: { name: string }[]
          values: { name: string }[]
        }[]
        const names = (name: string) =>
          (after.find((a) => a.name === name)?.all_values ?? [])
            .map((v) => v.name)
            .sort()
        expect(names("حجم")).toEqual(["300 سی سی", "500 سی سی"])
        expect(names("رنگ")).toEqual(["طلایی", "نقره‌ای"])
      })

      describe("attributes of the catalogue", () => {
        type Values = { id: string; name: string }[]
        let colour: { id: string; values: Values }
        let depth: { id: string }

        const createAttribute = async (body: Record<string, unknown>) =>
          (await api.post(`/admin/product-attributes`, body, adminHeaders)).data
            .product_attribute

        const save = (id: string, body: Record<string, unknown>) =>
          api.post(`/vendor/products/${id}/attributes/batch`, body, sellerHeaders)

        const names = async (id: string, attributeId: string) =>
          (
            (await product(id)).attributes as { id: string; values: Values }[]
          )
            .find((a) => a.id === attributeId)
            ?.values.map((v) => v.name)

        const colourId = (name: string) =>
          colour.values.find((v) => v.name === name)!.id

        const pickColour = (id: string, name: string) =>
          save(id, { update: [{ id: colour.id, value_ids: [colourId(name)] }] })

        const publishedWithAttributes = async (title: string) => {
          const id = await createDraft(title)
          await save(id, {
            add: [
              { id: colour.id, value_ids: [colourId("White")] },
              { id: depth.id, value: "10" },
            ],
          })
          await publish(id)
          return id
        }

        beforeEach(async () => {
          colour = await createAttribute({
            name: "Colour",
            type: "single_select",
            values: [{ name: "White" }, { name: "Black" }, { name: "Clear" }],
          })
          depth = await createAttribute({ name: "Depth", type: "text" })
        })

        it("applies the last of two selections saved before the review", async () => {
          const id = await publishedWithAttributes("Two selections")
          await pickColour(id, "Black")
          const { data } = await pickColour(id, "Clear")

          await confirm(data.product_change.id)
          expect(await names(id, colour.id)).toEqual(["Clear"])
        })

        it("takes an attribute change back when the store saves the live value again", async () => {
          const id = await publishedWithAttributes("Taken back")
          await save(id, { update: [{ id: depth.id, value: "20" }] })
          await pickColour(id, "Black")
          await save(id, { update: [{ id: depth.id, value: "10" }] })

          const change = await preview(id)
          expect(
            change.actions.map(
              (a: { details: { attribute_id?: string } }) =>
                a.details.attribute_id,
            ),
          ).toEqual([colour.id])

          await confirm(change.id)
          expect({
            depth: await names(id, depth.id),
            colour: await names(id, colour.id),
          }).toEqual({ depth: ["10"], colour: ["Black"] })
        })

        it("keeps an attribute the store removed and then put back", async () => {
          const id = await publishedWithAttributes("Put back")
          await save(id, { remove: [colour.id] })
          const back = await save(id, {
            add: [{ id: colour.id, value_ids: [colourId("White")] }],
          })

          expect({
            status: back.data.product_change.status,
            preview: await preview(id),
            colour: await names(id, colour.id),
          }).toEqual({
            status: ProductChangeStatus.CANCELED,
            preview: null,
            colour: ["White"],
          })
        })

        it("leaves the value of a save that removes and adds the same one", async () => {
          const id = await publishedWithAttributes("Same again")
          const res = await save(id, {
            remove: [colour.id],
            add: [{ id: colour.id, value_ids: [colourId("White")] }],
          })
          if (res.data.product_change?.status === ProductChangeStatus.PENDING) {
            await confirm(res.data.product_change.id)
          }
          expect(await names(id, colour.id)).toEqual(["White"])
        })
      })

      it("withdraws every joined edit on cancel, and the next save opens a new request", async () => {
        const id = await createDraft("Cancel all")
        await publish(id)

        const first = await api.post(
          `/vendor/products/${id}`,
          { title: "A" },
          sellerHeaders,
        )
        await api.post(`/vendor/products/${id}`, { subtitle: "B" }, sellerHeaders)
        await api.post(`/vendor/products/${id}/cancel`, {}, sellerHeaders)

        expect(await preview(id)).toBeNull()
        const untouched = await product(id)
        expect(untouched.title).toBe("Cancel all")

        const next = await api.post(
          `/vendor/products/${id}`,
          { title: "C" },
          sellerHeaders,
        )
        expect(next.data.product_change.id).not.toBe(
          first.data.product_change.id,
        )
      })

      it("lets an operator reject the request with a reason", async () => {
        const id = await createDraft("Reject me")
        await publish(id)
        const edit = await api.post(
          `/vendor/products/${id}`,
          { title: "Unwanted" },
          sellerHeaders,
        )

        const res = await api.post(
          `/admin/product-changes/${edit.data.product_change.id}/reject`,
          { reason: "عکس‌ها ناقص است" },
          adminHeaders,
        )

        expect(res.data.product_change.status).toBe(
          ProductChangeStatus.DECLINED,
        )
        expect(res.data.product_change.declined_reason).toBe("عکس‌ها ناقص است")
        expect((await product(id)).title).toBe("Reject me")
      })

      const withImages = async (title: string) => {
        const res = await api.post(
          `/vendor/products`,
          {
            title,
            status: "proposed",
            variants: [{ title: "Default" }],
            images: ["a", "b", "c"].map((name) => ({
              url: `https://images.test/${title.replace(/ /g, "-")}-${name}.png`,
            })),
          },
          sellerHeaders,
        )
        return res.data.product.id as string
      }

      const images = async (id: string) =>
        (await api.get(`/vendor/products/${id}?fields=id,*images`, sellerHeaders))
          .data.product.images as { id: string; url: string }[]

      const urls = (list: { url: string }[]) => list.map((image) => image.url)

      it("applies a draft's images in the order the store saves them", async () => {
        const id = await withImages("Draft order")
        const before = await images(id)

        await api.post(
          `/vendor/products/${id}`,
          { images: [...before].reverse() },
          sellerHeaders,
        )

        expect(urls(await images(id))).toEqual(urls(before).reverse())
      })

      it("queues a new image order for review and applies it on confirm", async () => {
        const id = await withImages("Published order")
        await publish(id)
        const before = await images(id)

        // The media form sends each image with its id.
        const untouched = await api.post(
          `/vendor/products/${id}`,
          { images: before },
          sellerHeaders,
        )
        const reordered = await api.post(
          `/vendor/products/${id}`,
          { images: [...before].reverse() },
          sellerHeaders,
        )
        const whileQueued = urls(await images(id))
        await confirm(reordered.data.product_change.id)

        expect({
          untouched: untouched.data.product_change.status,
          reordered: reordered.data.product_change.status,
          whileQueued,
          confirmed: urls(await images(id)),
        }).toEqual({
          untouched: ProductChangeStatus.CANCELED,
          reordered: ProductChangeStatus.PENDING,
          whileQueued: urls(before),
          confirmed: urls(before).reverse(),
        })
      })

      it("takes a queued image order back when the store restores the live order", async () => {
        const id = await withImages("Order back")
        await publish(id)
        const before = await images(id)

        await api.post(
          `/vendor/products/${id}`,
          { images: [...before].reverse() },
          sellerHeaders,
        )
        const back = await api.post(
          `/vendor/products/${id}`,
          { images: before },
          sellerHeaders,
        )

        expect({
          status: back.data.product_change.status,
          store_preview: await storePreview(id),
          live: urls(await images(id)),
        }).toEqual({
          status: ProductChangeStatus.CANCELED,
          store_preview: null,
          live: urls(before),
        })
      })

      it("refuses to confirm or decline a request the store changed after the operator opened it", async () => {
        const id = await createDraft("Reviewed as shown")
        await publish(id)
        const first = await api.post(
          `/vendor/products/${id}`,
          { title: "Shown to the operator" },
          sellerHeaders,
        )
        const changeId = first.data.product_change.id
        const shown = (
          await api.get(`/admin/products/${id}/preview`, adminHeaders)
        ).data
        await api.post(
          `/vendor/products/${id}`,
          { subtitle: "Added after" },
          sellerHeaders,
        )
        const review = (action: "confirm" | "reject", revision: number) =>
          api
            .post(
              `/admin/product-changes/${changeId}/${action}`,
              { revision },
              adminHeaders,
            )
            .catch((e: { response: { status: number; data: { message: string } } }) => e.response)

        const staleConfirm = await review("confirm", shown.revision)
        const staleDecline = await review("reject", shown.revision)
        const afterStale = await product(id)
        const current = (
          await api.get(`/admin/products/${id}/preview`, adminHeaders)
        ).data
        const confirmed = await review("confirm", current.revision)
        const live = await product(id)

        expect({
          staleConfirm: [staleConfirm.status, staleConfirm.data.message],
          staleDecline: [staleDecline.status, staleDecline.data.message],
          afterStale: [afterStale.title, afterStale.subtitle],
          stillPending: current.product_change?.status ?? null,
          confirmed: confirmed.status,
          live: [live.title, live.subtitle],
        }).toEqual({
          staleConfirm: [400, "apiErrors.product.requestChangedSinceReview"],
          staleDecline: [400, "apiErrors.product.requestChangedSinceReview"],
          afterStale: ["Reviewed as shown", null],
          stillPending: ProductChangeStatus.PENDING,
          confirmed: 200,
          live: ["Shown to the operator", "Added after"],
        })
      })

      it("answers 404 to a review of a request that does not exist", async () => {
        const statuses = await Promise.all(
          ["confirm", "reject", "cancel"].map((action) =>
            api
              .post(`/admin/product-changes/pc_missing/${action}`, {}, adminHeaders)
              .then((res) => res.status)
              .catch((e: { response: { status: number } }) => e.response.status),
          ),
        )

        expect(statuses).toEqual([404, 404, 404])
      })

      it("opens a new request once the previous one was confirmed", async () => {
        const id = await createDraft("After review")
        await publish(id)

        const first = await api.post(
          `/vendor/products/${id}`,
          { title: "Reviewed" },
          sellerHeaders,
        )
        await confirm(first.data.product_change.id)

        const next = await api.post(
          `/vendor/products/${id}`,
          { title: "Next" },
          sellerHeaders,
        )
        expect(next.data.product_change.id).not.toBe(
          first.data.product_change.id,
        )
        expect(next.data.product_change.status).toBe(
          ProductChangeStatus.PENDING,
        )
      })
    })
  },
})
