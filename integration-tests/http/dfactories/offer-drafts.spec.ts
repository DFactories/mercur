import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"

import {
  adminHeaders,
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../helpers/create-admin-user"
import { createSellerUser } from "../../helpers/create-seller-user"
import { createShippingProfile } from "../../helpers/create-shipping-profile"
import { createRestrictedAdmin } from "../../helpers/create-restricted-admin"
import { eventually } from "../../helpers/eventually"

/**
 * Offer drafts — "store X sells product Y", with no price or stock yet,
 * created by the supplier importer through the admin API.
 *
 * What must hold, beyond the API working:
 * - a draft never reaches a buyer: not the store offers, products or sellers,
 *   whatever `fields` a client asks for;
 * - one store never sees another store's drafts, and a vendor never sees a
 *   draft's metadata (the producer's own site price among it);
 * - an operator without `offer_draft` grants can neither touch drafts nor see
 *   draft rows in the offers list;
 * - a draft becomes an offer only through the offer routes, with their checks,
 *   and only its own store's offer closes it.
 */

jest.setTimeout(180000)

type Seller = { id: string; headers: any; locationId: string; profileId: string }
type Product = { id: string; variants: { id: string }[] }

const REFERENCE_PRICE = 4_250_000

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Offer drafts", () => {
      let appContainer: MedusaContainer
      let a: Seller
      let b: Seller
      let product: Product
      let seq = 0

      const key = () => `dfimport:test-${++seq}-${Date.now()}`

      const setUpSeller = async (email: string, name: string): Promise<Seller> => {
        const created = await createSellerUser(appContainer, { email, name })
        const headers = created.headers
        const location = (
          await api.post(`/vendor/stock-locations`, { name: `${name} WH` }, headers)
        ).data.stock_location
        const profile = (
          { data: { shipping_profile: await createShippingProfile(getContainer(), { name: `${name} Profile`, type: "default" }) } }
        ).data.shipping_profile
        return {
          id: (created.seller as { id: string }).id,
          headers,
          locationId: location.id,
          profileId: profile.id,
        }
      }

      const makeProduct = async (
        title: string,
        variantTitles: string[],
        status: "published" | "draft" = "published"
      ): Promise<Product> => {
        const { result } = await createProductsWorkflow(appContainer).run({
          input: {
            products: [
              {
                title,
                status,
                options: [{ title: "Size", values: variantTitles }],
                variants: variantTitles.map((v) => ({
                  title: v,
                  options: { Size: v },
                  manage_inventory: false,
                  prices: [{ currency_code: "usd", amount: 10 }],
                })),
              },
            ],
          } as never,
        })
        return result[0] as unknown as Product
      }

      const createDrafts = (items: Record<string, unknown>[], headers = adminHeaders) =>
        api
          .post(`/admin/offer-drafts`, { offer_drafts: items }, headers)
          .catch((e: { response: any }) => e.response)

      const draftFor = async (
        seller: Seller,
        variantId: string | null,
        target: Product = product
      ) => {
        const response = await createDrafts([
          {
            seller_id: seller.id,
            product_id: target.id,
            variant_id: variantId,
            external_id: key(),
            metadata: { reference_price: { amount: REFERENCE_PRICE } },
          },
        ])
        expect(response.data.results[0].outcome).toEqual("created")
        return response.data.results[0].offer_draft as {
          id: string
          external_id: string
        }
      }

      const createOffer = (seller: Seller, variantId: string, amount = 1000) =>
        api
          .post(
            `/vendor/offers/batch`,
            {
              offers: [
                {
                  sku: `DRAFT-${seller.id}-${++seq}`,
                  variant_id: variantId,
                  shipping_profile_id: seller.profileId,
                  inventory_items: [
                    {
                      title: "Stock",
                      stock_levels: [
                        { location_id: seller.locationId, stocked_quantity: 5 },
                      ],
                    },
                  ],
                  prices: [{ amount, currency_code: "usd" }],
                },
              ],
            },
            seller.headers
          )
          .catch((e: { response: any }) => e.response)

      const getDraft = async (id: string) =>
        (await api.get(`/admin/offer-drafts/${id}`, adminHeaders)).data.offer_draft

      const restrictedAdmin = (
        email: string,
        grant: Record<string, "view" | "edit" | "manage">
      ) => createRestrictedAdmin(appContainer, email, grant)

      beforeEach(async () => {
        appContainer = getContainer()
        await createAdminUser(dbConnection, adminHeaders, appContainer)
        a = await setUpSeller("a@test.com", "Store A")
        b = await setUpSeller("b@test.com", "Store B")
        product = await makeProduct("Master product", ["S", "L"])
      })

      describe("admin API", () => {
        it("creates a draft once per key and answers every refusal with its code", async () => {
          const offered = await makeProduct("Offered", ["One"])
          expect((await createOffer(a, offered.variants[0].id)).status).toEqual(201)
          const unpublished = await makeProduct("Unpublished", ["One"], "draft")
          const k1 = key()

          const { data } = await createDrafts([
            { seller_id: b.id, product_id: product.id, variant_id: product.variants[0].id, external_id: k1 },
            { seller_id: b.id, product_id: product.id, variant_id: product.variants[0].id, external_id: k1 },
            { seller_id: b.id, product_id: product.id, variant_id: product.variants[0].id, external_id: key() },
            { seller_id: b.id, product_id: product.id, variant_id: null, external_id: key() },
            { seller_id: b.id, product_id: offered.id, variant_id: offered.variants[0].id, external_id: k1 },
            { seller_id: a.id, product_id: offered.id, variant_id: null, external_id: key() },
            { seller_id: b.id, product_id: unpublished.id, external_id: key() },
            { seller_id: b.id, product_id: product.id, variant_id: offered.variants[0].id, external_id: key() },
            { seller_id: "sel_missing", product_id: product.id, external_id: key() },
          ])

          expect(
            data.results.map(
              (r: { outcome: string; error?: { code: string } }) => r.error?.code ?? r.outcome
            )
          ).toEqual([
            "created",
            "existing",
            "open_draft_exists",
            "open_draft_exists",
            "external_id_conflict",
            "active_offer_exists",
            "product_not_offerable",
            "variant_not_in_product",
            "seller_not_found",
          ])
          expect(data.results[1].offer_draft.id).toEqual(data.results[0].offer_draft.id)
        })

        it("names the draft's store, product and variant on create, list and detail", async () => {
          const created = await createDrafts([
            {
              seller_id: b.id,
              product_id: product.id,
              variant_id: product.variants[0].id,
              external_id: key(),
            },
          ])
          const draft = created.data.results[0].offer_draft
          const listed = (
            await api.get(`/admin/offer-drafts?seller_id=${b.id}`, adminHeaders)
          ).data.offer_drafts
          expect(listed).toHaveLength(1)

          for (const row of [draft, listed[0], await getDraft(draft.id)]) {
            expect(row.seller).toEqual(
              expect.objectContaining({ id: b.id, name: "Store B" })
            )
            expect(row.product).toEqual(
              expect.objectContaining({
                id: product.id,
                title: "Master product",
                status: "published",
              })
            )
            expect(row.variant).toEqual(
              expect.objectContaining({ id: product.variants[0].id, title: "S" })
            )
          }
        })

        it("refuses a suspended or a terminated store's new drafts on their own rows and keeps its open ones", async () => {
          const lifecycle = async (action: string) =>
            (await api.post(`/admin/sellers/${b.id}/${action}`, {}, adminHeaders)).data.seller.status
          const codes = (results: { outcome: string; error?: { code: string } }[]) =>
            results.map((r) => r.error?.code ?? r.outcome)
          const other = await makeProduct("Other product", ["One"])
          // Every inactive row would be created without the rule: the store has nothing open on this product.
          const onOther = (sellerId: string) => ({
            seller_id: sellerId,
            product_id: other.id,
            variant_id: other.variants[0].id,
            external_id: key(),
          })

          const whilePending = await draftFor(b, product.variants[0].id)
          expect(await lifecycle("approve")).toEqual("open")
          const whileOpen = await draftFor(b, product.variants[1].id)

          expect(await lifecycle("suspend")).toEqual("suspended")
          const suspended = await createDrafts([
            {
              seller_id: b.id,
              product_id: product.id,
              variant_id: product.variants[0].id,
              external_id: whilePending.external_id,
            },
            onOther(b.id),
            { seller_id: b.id, product_id: "prod_missing", external_id: key() },
            onOther(a.id),
            onOther("sel_missing"),
          ])
          expect(suspended.status).toEqual(200)
          expect(codes(suspended.data.results)).toEqual([
            "existing",
            "seller_not_allowed",
            "seller_not_allowed",
            "created",
            "seller_not_found",
          ])
          expect(suspended.data.results[1].error.message).toEqual(
            `Seller ${b.id} is suspended and cannot take new offer drafts`
          )
          expect(suspended.data.summary).toEqual({ created: 1, existing: 1, refused: 3 })

          expect(await lifecycle("terminate")).toEqual("terminated")
          const terminated = await createDrafts([onOther(b.id)])
          expect(terminated.status).toEqual(200)
          expect(codes(terminated.data.results)).toEqual(["seller_not_allowed"])
          expect(terminated.data.results[0].error.message).toEqual(
            `Seller ${b.id} is terminated and cannot take new offer drafts`
          )

          const kept = (await api.get(`/admin/offer-drafts?seller_id=${b.id}`, adminHeaders)).data
            .offer_drafts
          expect(kept).toHaveLength(2)
          expect(kept).toEqual(
            expect.arrayContaining([
              expect.objectContaining({ id: whilePending.id, status: "open" }),
              expect.objectContaining({ id: whileOpen.id, status: "open" }),
            ])
          )
        })

        it("refuses an unpublished product even when it was made for the store", async () => {
          // The store sees an operator-made draft in its own catalogue (so it
          // can finish it), but a draft offer must be completable into an
          // offer a buyer can reach, so publication is checked on its own.
          const unpublished = await makeProduct("Made for B", ["One"], "draft")
          await api.post(
            `/admin/products/${unpublished.id}/sellers`,
            { add: [b.id], remove: [] },
            adminHeaders
          )
          const listed = await api.get(`/vendor/products?limit=100`, b.headers)
          expect(listed.data.products.map((p: { id: string }) => p.id)).toContain(
            unpublished.id
          )

          const { data } = await createDrafts([
            { seller_id: b.id, product_id: unpublished.id, external_id: key() },
          ])
          expect(data.results[0].error.code).toEqual("product_not_offerable")
        })

        it("deletes a draft, which frees its key", async () => {
          const draft = await draftFor(b, product.variants[0].id)
          const deleted = await api.delete(`/admin/offer-drafts/${draft.id}`, adminHeaders)
          expect(deleted.data).toEqual({ id: draft.id, object: "offer_draft", deleted: true })

          const again = await createDrafts([
            {
              seller_id: b.id,
              product_id: product.id,
              variant_id: product.variants[0].id,
              external_id: draft.external_id,
            },
          ])
          expect(again.data.results[0].outcome).toEqual("created")
          expect(again.data.results[0].offer_draft.id).not.toEqual(draft.id)
        })

        it("is refused to an operator without offer_draft grants, who also sees no draft rows", async () => {
          const draft = await draftFor(b, product.variants[0].id)
          const operator = await restrictedAdmin("offers-only@test.com", { offers: "view" })

          // Thunks: a request created before the previous one is awaited would
          // reject with no handler attached yet.
          for (const call of [
            () => api.get(`/admin/offer-drafts`, operator),
            () => api.get(`/admin/offer-drafts/${draft.id}`, operator),
            () =>
              api.post(
                `/admin/offer-drafts`,
                { offer_drafts: [{ seller_id: b.id, product_id: product.id, external_id: key() }] },
                operator
              ),
            () => api.delete(`/admin/offer-drafts/${draft.id}`, operator),
          ]) {
            expect((await call().catch((e: { response: any }) => e.response)).status).toEqual(403)
          }

          const listed = await api.get(`/admin/offers?group_by_seller=true`, operator)
          expect(JSON.stringify(listed.data)).not.toContain(draft.id)

          const full = await api.get(
            `/admin/offers?group_by_seller=true&fields=id,product_id,seller_id,offer_ids,offer_draft_ids`,
            adminHeaders
          )
          expect(full.data.offers).toContainEqual(
            expect.objectContaining({
              product_id: product.id,
              seller_id: b.id,
              offer_ids: [],
              offer_draft_ids: [draft.id],
            })
          )
        })

        it("names the product and the store of a row that has only drafts, beside a row with an offer", async () => {
          await draftFor(b, product.variants[0].id)
          const rows = (
            await api.get(
              `/admin/offers?group_by_seller=true&fields=id,seller_id,offer_ids,product.id,product.title,product.categories.id,seller.id,seller.name`,
              adminHeaders
            )
          ).data.offers

          expect(rows.find((row: { seller_id: string }) => row.seller_id === b.id)).toMatchObject({
            offer_ids: [],
            product: { id: product.id, title: "Master product", categories: [] },
            seller: { id: b.id, name: "Store B" },
          })
          for (const row of rows) {
            expect(row).toMatchObject({
              product: { title: expect.any(String) },
              seller: { name: expect.any(String) },
            })
            expect(row).not.toHaveProperty("draft_product")
          }
        })
      })

      describe("isolation", () => {
        it("shows a store its own drafts on the offers list, without metadata, and no one else's", async () => {
          const draft = await draftFor(b, product.variants[0].id)
          const fields = "id,variants.id,variants.offers.id"

          const mine = await api.get(
            `/vendor/products?has_offer=true&fields=${fields}`,
            b.headers
          )
          const row = mine.data.products.find((p: { id: string }) => p.id === product.id)
          expect(row.offer_drafts).toEqual([
            expect.objectContaining({ id: draft.id, variant_id: product.variants[0].id }),
          ])
          expect(row.offer_drafts[0]).not.toHaveProperty("metadata")
          expect(JSON.stringify(mine.data)).not.toContain(String(REFERENCE_PRICE))

          const theirs = await api.get(
            `/vendor/products?has_offer=true&fields=${fields}`,
            a.headers
          )
          expect(theirs.data.products.map((p: { id: string }) => p.id)).not.toContain(product.id)

          for (const probe of [
            `/vendor/products/${product.id}?fields=${fields}`,
            `/vendor/products/${product.id}?fields=id,*offer_drafts`,
            `/vendor/products?fields=id,*offer_drafts`,
          ]) {
            const response = await api
              .get(probe, a.headers)
              .catch((e: { response: any }) => e.response)
            expect(JSON.stringify(response.data)).not.toContain(draft.id)
          }
        })

        it("never returns a draft to a buyer, whatever fields are asked for", async () => {
          const draft = await draftFor(b, product.variants[0].id)
          const store = generateStoreHeaders({
            publishableKey: await generatePublishableKey(appContainer),
          })

          for (const probe of [
            `/store/offers?product_id=${product.id}`,
            `/store/products?fields=id,*offer_drafts`,
            `/store/products?fields=id,offer_drafts.metadata`,
            `/store/products/${product.id}?fields=id,*offer_drafts`,
            `/store/sellers?fields=id,*offer_drafts`,
          ]) {
            const response = await api
              .get(probe, store)
              .catch((e: { response: any }) => e.response)
            expect(response.status).toBeLessThan(500)
            const json = JSON.stringify(response.data)
            expect(json).not.toContain(draft.id)
            expect(json).not.toContain(String(REFERENCE_PRICE))
          }
        })
      })

      describe("completion", () => {
        it("closes a draft only through its own store's offer, with the offer checks intact", async () => {
          const draft = await draftFor(b, product.variants[0].id)

          expect((await createOffer(a, product.variants[0].id)).status).toEqual(201)
          expect((await getDraft(draft.id)).status).toEqual("open")

          expect((await createOffer(b, product.variants[0].id, 0)).status).toEqual(400)
          expect((await getDraft(draft.id)).status).toEqual("open")

          const created = await createOffer(b, product.variants[0].id)
          expect(created.status).toEqual(201)
          expect(await getDraft(draft.id)).toMatchObject({
            status: "completed",
            completed_offer_id: created.data.offers[0].id,
          })
        })

        it("closes a whole-product draft with an offer on any of its variants", async () => {
          const draft = await draftFor(b, null)
          expect((await createOffer(b, product.variants[1].id)).status).toEqual(201)
          expect((await getDraft(draft.id)).status).toEqual("completed")
        })
      })

      describe("a deleted catalogue entry", () => {
        const draftIds = async () =>
          (await api.get(`/admin/offer-drafts`, adminHeaders)).data.offer_drafts
            .map((draft: { id: string }) => draft.id)
            .sort()

        it("takes the drafts made on a deleted variant and leaves the product's other drafts", async () => {
          const onDeleted = await draftFor(b, product.variants[0].id)
          const onSibling = await draftFor(b, product.variants[1].id)
          const onProduct = await draftFor(a, null)
          expect(await draftIds()).toEqual(
            [onDeleted.id, onSibling.id, onProduct.id].sort()
          )

          const deleted = await api.delete(
            `/admin/products/${product.id}/variants/${product.variants[0].id}`,
            adminHeaders
          )
          expect(deleted.status).toEqual(200)

          // The subscriber runs after the response.
          await eventually(async () =>
            expect(await draftIds()).toEqual([onSibling.id, onProduct.id].sort())
          )
        })

        it("takes every draft made on a deleted product and leaves another product's", async () => {
          const other = await makeProduct("Other product", ["One"])
          const onVariant = await draftFor(b, product.variants[0].id)
          const onProduct = await draftFor(a, null)
          const elsewhere = await draftFor(b, null, other)
          expect(await draftIds()).toEqual(
            [onVariant.id, onProduct.id, elsewhere.id].sort()
          )

          const deleted = await api.delete(
            `/admin/products/${product.id}`,
            adminHeaders
          )
          expect(deleted.status).toEqual(200)

          await eventually(async () =>
            expect(await draftIds()).toEqual([elsewhere.id])
          )
        })
      })
    })
  },
})
