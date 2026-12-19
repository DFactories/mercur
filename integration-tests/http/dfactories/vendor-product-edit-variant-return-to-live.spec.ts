process.env.MEDUSA_FF_PRODUCT_REQUEST = "true"

import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  ProductChangeActionType,
  ProductChangeStatus,
} from "@mercurjs/types"

import {
  adminHeaders,
  createAdminUser,
} from "../../helpers/create-admin-user"
import { createSellerUser } from "../../helpers/create-seller-user"

jest.setTimeout(120_000)

type ChangeAction = {
  action: string
  details: { fields?: Record<string, unknown> }
}

/**
 * A variant save to a published product was compared with the live variant,
 * so a field set back to its live value recorded nothing and the queued value
 * still went live when the operator confirmed. The approval queue is on in
 * production; the shared test env turns it off.
 */
medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("A store takes a queued variant edit back", () => {
      let container: MedusaContainer
      let sellerHeaders: { headers: Record<string, string> }

      beforeAll(() => {
        container = getContainer()
      })

      beforeEach(async () => {
        await createAdminUser(dbConnection, adminHeaders, container)
        const res = await createSellerUser(container, {
          email: "variant-back@test.com",
          name: "Variant Back",
        })
        sellerHeaders = res.headers
      })

      const createDraft = async (body: Record<string, unknown> = {}) => {
        const res = await api.post(
          `/vendor/products`,
          {
            title: "Cup",
            status: "proposed",
            variants: [{ title: "Default" }],
            ...body,
          },
          sellerHeaders,
        )
        const id = res.data.product.id as string
        const variantId = (
          await api.get(`/vendor/products/${id}`, sellerHeaders)
        ).data.product.variants[0].id as string
        return { id, variantId }
      }

      const publish = (id: string) =>
        api.post(`/admin/products/${id}/confirm`, {}, adminHeaders)

      const editVariant = (
        id: string,
        variantId: string,
        body: Record<string, unknown>,
      ) =>
        api.post(`/vendor/products/${id}/variants/${variantId}`, body, sellerHeaders)

      const storePreview = async (id: string) =>
        (await api.get(`/vendor/products/${id}/preview`, sellerHeaders)).data
          .product_change

      const operatorPreview = async (id: string) =>
        (await api.get(`/admin/products/${id}/preview`, adminHeaders)).data
          .product_change

      const confirm = (changeId: string) =>
        api.post(`/admin/product-changes/${changeId}/confirm`, {}, adminHeaders)

      const variantEdits = (change: { actions: ChangeAction[] }) =>
        change.actions
          .filter((a) => a.action === ProductChangeActionType.VARIANT_UPDATE)
          .map((a) => a.details.fields)

      const liveVariant = async (variantId: string) => {
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data } = await query.graph({
          entity: "variant",
          fields: [
            "title",
            "sku",
            "thumbnail",
            "images.id",
            "images.variants.id",
            "options.value",
            "options.option.title",
          ],
          filters: { id: variantId },
        })
        const variant = data[0] as {
          title: string
          sku: string | null
          thumbnail: string | null
          images?: { id: string; variants?: { id: string }[] }[]
          options?: { value: string; option: { title: string } }[]
        }
        return {
          title: variant.title,
          sku: variant.sku,
          thumbnail: variant.thumbnail,
          // `variant.images` also lists the product's images linked to no variant.
          image_ids: (variant.images ?? [])
            .filter((i) => (i.variants ?? []).some((v) => v.id === variantId))
            .map((i) => i.id)
            .sort(),
          options: Object.fromEntries(
            (variant.options ?? []).map((o) => [o.option.title, o.value]),
          ),
        }
      }

      it("withdraws a variant field the store sets back to its live value", async () => {
        const { id, variantId } = await createDraft()
        await publish(id)

        const first = await editVariant(id, variantId, { title: "Renamed" })
        const back = await editVariant(id, variantId, { title: "Default" })

        expect({
          same_request:
            back.data.product_change.id === first.data.product_change.id,
          status: back.data.product_change.status,
          store_preview: await storePreview(id),
          operator_preview: await operatorPreview(id),
          live_title: (await liveVariant(variantId)).title,
        }).toEqual({
          same_request: true,
          status: ProductChangeStatus.CANCELED,
          store_preview: null,
          operator_preview: null,
          live_title: "Default",
        })
      })

      it("keeps the rest of the variant edit when one field goes back to live", async () => {
        const { id, variantId } = await createDraft()
        await publish(id)

        const first = await editVariant(id, variantId, { title: "Renamed" })
        await editVariant(id, variantId, { sku: "CUP-1" })
        const back = await editVariant(id, variantId, { title: "Default" })
        expect(back.data.product_change.status).toBe(ProductChangeStatus.PENDING)

        expect(variantEdits(await operatorPreview(id))).toEqual([
          { sku: "CUP-1" },
        ])

        await confirm(first.data.product_change.id)
        const applied = await liveVariant(variantId)
        expect({ title: applied.title, sku: applied.sku }).toEqual({
          title: "Default",
          sku: "CUP-1",
        })
      })

      it("withdraws a variant option set back to its live value", async () => {
        const { id, variantId } = await createDraft()
        const axis = await api.post(
          `/vendor/products/${id}/attributes/batch`,
          {
            add: [
              {
                title: "حجم",
                values: ["300 سی سی", "500 سی سی"],
                is_variant_axis: true,
              },
            ],
          },
          sellerHeaders,
        )
        expect(axis.status).toBe(202)
        await publish(id)

        const live = (await liveVariant(variantId)).options["حجم"]
        const other = live === "300 سی سی" ? "500 سی سی" : "300 سی سی"

        const changed = await editVariant(id, variantId, {
          options: { حجم: other },
        })
        expect(changed.data.product_change.status).toBe(
          ProductChangeStatus.PENDING,
        )
        const back = await editVariant(id, variantId, {
          options: { حجم: live },
        })

        expect({
          status: back.data.product_change.status,
          store_preview: await storePreview(id),
          live_option: (await liveVariant(variantId)).options["حجم"],
        }).toEqual({
          status: ProductChangeStatus.CANCELED,
          store_preview: null,
          live_option: live,
        })
      })

      describe("media", () => {
        const urlA = "https://cdn.test/cup-a.jpg"
        const urlB = "https://cdn.test/cup-b.jpg"

        // The variant shows image A as its thumbnail. The media form sends the
        // whole selection as a delta, with the thumbnail every time.
        const createWithMedia = async () => {
          const draft = await createDraft({
            images: [{ url: urlA }, { url: urlB }],
          })
          const query = container.resolve(ContainerRegistrationKeys.QUERY)
          const { data } = await query.graph({
            entity: "product",
            fields: ["images.id", "images.url"],
            filters: { id: draft.id },
          })
          const images = (data[0] as { images: { id: string; url: string }[] })
            .images
          const imageA = images.find((i) => i.url === urlA)!.id
          const imageB = images.find((i) => i.url === urlB)!.id
          await editVariant(draft.id, draft.variantId, {
            images: { add: [imageA] },
            thumbnail: urlA,
          })
          await publish(draft.id)
          return { ...draft, imageA, imageB }
        }

        it("withdraws an image the store adds to the variant and takes off again", async () => {
          const { id, variantId, imageA, imageB } = await createWithMedia()

          const added = await editVariant(id, variantId, {
            images: { add: [imageB], remove: [] },
            thumbnail: urlA,
          })
          expect(variantEdits(added.data.product_change)).toEqual([
            { images: { add: [imageB], remove: [] } },
          ])

          const back = await editVariant(id, variantId, {
            images: { add: [], remove: [imageB] },
            thumbnail: urlA,
          })

          expect({
            status: back.data.product_change.status,
            store_preview: await storePreview(id),
            live: await liveVariant(variantId),
          }).toEqual({
            status: ProductChangeStatus.CANCELED,
            store_preview: null,
            live: expect.objectContaining({
              thumbnail: urlA,
              image_ids: [imageA],
            }),
          })
        })

        it("refuses another product's image on the store's own variant", async () => {
          // Before: another store's image went onto this variant, and its own
          // variant stopped showing it: an image linked to no variant shows on
          // every variant of its product.
          const other = await createWithMedia()
          const store = await createSellerUser(container, {
            email: "variant-image-other@test.com",
            name: "Variant Image Other",
          })
          const res = await api.post(
            `/vendor/products`,
            { title: "Mug", status: "proposed", variants: [{ title: "Default" }] },
            store.headers,
          )
          const id = res.data.product.id as string
          const variantId = (
            await api.get(`/vendor/products/${id}`, store.headers)
          ).data.product.variants[0].id as string

          const send = (images: { add?: string[]; remove?: string[] }) =>
            api
              .post(`/vendor/products/${id}/variants/${variantId}`, { images }, store.headers)
              .then(({ status }) => status)
              .catch((e: { response: { status: number } }) => e.response.status)

          // The image's owner reads its variant's images.
          const otherImages = async () =>
            (
              await api.get(
                `/vendor/products/${other.id}/variants/${other.variantId}?fields=id,images.url`,
                sellerHeaders,
              )
            ).data.variant.images
              .map((image: { url: string }) => image.url)
              .sort()

          const add = await send({ add: [other.imageB] })
          const afterAdd = {
            mine: await liveVariant(variantId),
            other: await otherImages(),
          }
          const remove = await send({ remove: [other.imageB] })

          expect({ add, afterAdd, remove }).toEqual({
            add: 404,
            afterAdd: {
              mine: expect.objectContaining({ image_ids: [] }),
              other: [urlA, urlB],
            },
            remove: 404,
          })
        })

        it("refuses at the save an image id the product does not hold", async () => {
          // Before: the id was kept with the request, became the new image's
          // id on apply, and a taken one failed only at the operator's confirm.
          const { id, imageA } = await createWithMedia()
          const other = await createDraft({ title: "Saucer", images: [{ url: urlB }] })
          const {
            data: [saucer],
          } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
            entity: "product",
            fields: ["images.id"],
            filters: { id: other.id },
          })
          const otherImage = (saucer as { images: { id: string }[] }).images[0].id
          const send = (images: { id?: string; url: string }[]) =>
            api
              .post(`/vendor/products/${id}`, { images }, sellerHeaders)
              .then(({ status }) => status)
              .catch((e: { response: { status: number } }) => e.response.status)

          const foreign = await send([
            { id: imageA, url: urlA },
            { id: otherImage, url: urlB },
          ])
          const madeUp = await send([
            { id: imageA, url: urlA },
            { id: "x7k2q", url: "https://cdn.test/cup-new.jpg" },
          ])
          const refused = await storePreview(id)
          const added = await send([
            { id: imageA, url: urlA },
            { url: "https://cdn.test/cup-new.jpg" },
          ])

          expect({ foreign, madeUp, refused, added }).toEqual({
            foreign: 404,
            madeUp: 404,
            refused: null,
            added: 202,
          })
        })

        describe("an image the request links to a variant and the product loses", () => {
          const urlC = "https://cdn.test/cup-c.jpg"

          const productImages = async (id: string) => {
            const { data } = await container
              .resolve(ContainerRegistrationKeys.QUERY)
              .graph({
                entity: "product",
                fields: ["images.id", "images.url"],
                filters: { id },
              })
            return Object.fromEntries(
              (data[0] as { images: { id: string; url: string }[] }).images.map(
                (image) => [image.url, image.id],
              ),
            ) as Record<string, string>
          }

          const createWithThree = async () => {
            const draft = await createDraft({
              images: [{ url: urlA }, { url: urlB }, { url: urlC }],
            })
            await publish(draft.id)
            return { ...draft, ids: await productImages(draft.id) }
          }

          // The product-page delete sends the images it keeps, with their ids.
          const keep = (id: string, ids: Record<string, string>, urls: string[]) =>
            api.post(
              `/vendor/products/${id}`,
              { images: urls.map((url) => ({ id: ids[url], url })) },
              sellerHeaders,
            )

          const shown = async (id: string) => {
            const { data } = await api.get(`/admin/products/${id}/preview`, adminHeaders)
            return { id: data.product_change?.id as string, revision: data.revision as number }
          }

          const answer = (call: Promise<{ status: number }>) =>
            call
              .then(({ status }) => ({ status }))
              .catch(
                (e: { response: { status: number; data: { message: string } } }) => ({
                  status: e.response.status,
                  message: e.response.data.message,
                }),
              )

          it.each(["deleted first", "linked first"])(
            "refuses the confirm before it writes anything, %s",
            async (order) => {
              // Before: the confirm deleted the image, then failed to link it,
              // and left the product without it while the request stayed
              // pending; a decline then kept the deletion live.
              const { id, variantId, ids } = await createWithThree()
              const remove = () => keep(id, ids, [urlA, urlC])
              const link = () =>
                editVariant(id, variantId, { images: { add: [ids[urlB]], remove: [] } })
              if (order === "deleted first") {
                await remove()
                await link()
              } else {
                await link()
                await remove()
              }

              const review = await shown(id)
              const confirmed = await answer(
                api.post(
                  `/admin/product-changes/${review.id}/confirm`,
                  { revision: review.revision },
                  adminHeaders,
                ),
              )
              const afterConfirm = {
                images: await productImages(id),
                variant: (await liveVariant(variantId)).image_ids,
                review: await shown(id),
              }
              const declined = await answer(
                api.post(
                  `/admin/product-changes/${review.id}/reject`,
                  { revision: review.revision },
                  adminHeaders,
                ),
              )

              expect({
                confirmed,
                afterConfirm,
                declined,
                afterDecline: await productImages(id),
              }).toEqual({
                confirmed: {
                  status: 400,
                  message: "apiErrors.product.requestLinksMissingImage",
                },
                afterConfirm: { images: ids, variant: [], review },
                declined: { status: 200 },
                afterDecline: ids,
              })
            },
          )

          it("refuses the confirm before it writes anything when the variant it changes is gone", async () => {
            // Before: the confirm deleted the image, then failed on the variant
            // the operator had deleted, and the deletion stayed live.
            const { id, variantId, ids } = await createWithThree()
            await keep(id, ids, [urlA, urlB])
            await editVariant(id, variantId, { title: "Renamed" })
            await api.delete(`/admin/products/${id}/variants/${variantId}`, adminHeaders)

            const review = await shown(id)
            const confirmed = await answer(
              api.post(
                `/admin/product-changes/${review.id}/confirm`,
                { revision: review.revision },
                adminHeaders,
              ),
            )
            const afterConfirm = { images: await productImages(id), review: await shown(id) }
            const declined = await answer(
              api.post(
                `/admin/product-changes/${review.id}/reject`,
                { revision: review.revision },
                adminHeaders,
              ),
            )

            expect({
              confirmed,
              afterConfirm,
              declined,
              afterDecline: await productImages(id),
            }).toEqual({
              confirmed: {
                status: 400,
                message: "apiErrors.product.requestEditsMissingVariant",
              },
              afterConfirm: { images: ids, review },
              declined: { status: 200 },
              afterDecline: ids,
            })
          })

          it.each([
            ["a link", { add: [urlB], remove: [] as string[] }],
            ["an unlink", { add: [] as string[], remove: [urlA] }],
          ])("refuses %s on a variant that is gone", async (_, images) => {
            // Before: both confirmed with 200 on the removed variant.
            const draft = await createDraft({
              images: [{ url: urlA }, { url: urlB }, { url: urlC }],
            })
            const ids = await productImages(draft.id)
            await editVariant(draft.id, draft.variantId, {
              images: { add: [ids[urlA]], remove: [] },
            })
            await publish(draft.id)
            await editVariant(draft.id, draft.variantId, {
              images: {
                add: images.add.map((url) => ids[url]),
                remove: images.remove.map((url) => ids[url]),
              },
            })
            await api.delete(
              `/admin/products/${draft.id}/variants/${draft.variantId}`,
              adminHeaders,
            )

            const review = await shown(draft.id)
            const confirmed = await answer(
              api.post(
                `/admin/product-changes/${review.id}/confirm`,
                { revision: review.revision },
                adminHeaders,
              ),
            )

            expect({
              confirmed,
              review: await shown(draft.id),
              images: await productImages(draft.id),
            }).toEqual({
              confirmed: {
                status: 400,
                message: "apiErrors.product.requestEditsMissingVariant",
              },
              review,
              images: ids,
            })
          })

          it("confirms a link to an image the request keeps", async () => {
            const { id, variantId, ids } = await createWithThree()
            await keep(id, ids, [urlA, urlC])
            await editVariant(id, variantId, { images: { add: [ids[urlC]], remove: [] } })

            const review = await shown(id)
            const confirmed = await answer(
              api.post(
                `/admin/product-changes/${review.id}/confirm`,
                { revision: review.revision },
                adminHeaders,
              ),
            )

            expect({
              confirmed,
              images: await productImages(id),
              variant: (await liveVariant(variantId)).image_ids,
            }).toEqual({
              confirmed: { status: 200 },
              images: { [urlA]: ids[urlA], [urlC]: ids[urlC] },
              variant: [ids[urlC]],
            })
          })
        })

        it("queues the thumbnail cleared with the image it pointed at", async () => {
          // Before: the diff never read the live thumbnail, so a null sent
          // here matched "nothing" and the confirm kept image A's thumbnail.
          const { id, variantId, imageA } = await createWithMedia()

          const cleared = await editVariant(id, variantId, {
            images: { add: [], remove: [imageA] },
            thumbnail: null,
          })
          await confirm(cleared.data.product_change.id)

          expect(await liveVariant(variantId)).toEqual(
            expect.objectContaining({ thumbnail: null, image_ids: [] }),
          )
        })
      })

      it("leaves a pending variant value in place when a save sends it again", async () => {
        // The variant edit form opens on the store's pending values and sends
        // every field back, the untouched ones included.
        const { id, variantId } = await createDraft()
        await publish(id)

        await editVariant(id, variantId, { title: "Pending" })
        await editVariant(id, variantId, { title: "Pending", sku: "CUP-2" })

        const change = await storePreview(id)
        expect(change.actions).toEqual([
          expect.objectContaining({
            action: ProductChangeActionType.VARIANT_UPDATE,
            details: expect.objectContaining({
              fields: { title: "Pending", sku: "CUP-2" },
              previous_fields: { title: "Default", sku: null },
            }),
          }),
        ])
      })
    })
  },
})
