import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"

import { adminHeaders, createAdminUser } from "../../helpers/create-admin-user"
import { createSellerUser } from "../../helpers/create-seller-user"
import { createShippingProfile } from "../../helpers/create-shipping-profile"

jest.setTimeout(60000)

type Headers = { headers: Record<string, string> }
type Reply = { status: number; data: Record<string, unknown> }
type StoredOffer = { id: string; sku: string; shipping_profile_id: string }

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Admin offer batch: the store can take offers and the operator keeps the shipping profile", () => {
      let appContainer: MedusaContainer
      let sellerId: string
      let sellerHeaders: Headers
      let productId: string
      let variantId: string
      let profileId: string
      let removedProfileId: string

      const post = (url: string, body: object, headers: Headers): Promise<Reply> =>
        api.post(url, body, headers).catch((e: { response: Reply }) => e.response)

      const offer = (sku: string, shipping_profile_id: string) => ({
        sku,
        variant_id: variantId,
        shipping_profile_id,
        inventory_items: [{ required_quantity: 1 }],
        prices: [{ amount: 2000, currency_code: "usd" }],
      })

      const batch = (...offers: ReturnType<typeof offer>[]) =>
        post(`/admin/offers/batch`, { seller_id: sellerId, offers }, adminHeaders)

      const notFound = (shippingProfileId: string) => ({
        type: "not_found",
        message: `Shipping profile with id: ${shippingProfileId} was not found`,
      })

      const sellerOffers = async (): Promise<StoredOffer[]> =>
        (await api.get(`/admin/offers?seller_id=${sellerId}`, adminHeaders)).data.offers

      beforeAll(() => {
        appContainer = getContainer()
      })

      beforeEach(async () => {
        await createAdminUser(dbConnection, adminHeaders, appContainer)

        const seller = await createSellerUser(appContainer, {
          email: "admin-scope-a@test.com",
          name: "Admin Scope A",
        })
        sellerId = (seller.seller as { id: string }).id
        sellerHeaders = seller.headers

        const {
          result: [product],
        } = await createProductsWorkflow(appContainer).run({
          input: {
            products: [
              {
                title: "Admin scope product",
                status: "published" as const,
                options: [{ title: "Size", values: ["S"] }],
                variants: [
                  {
                    title: "S",
                    options: { Size: "S" },
                    manage_inventory: false,
                    prices: [{ currency_code: "usd", amount: 10 }],
                  },
                ],
              },
            ],
          },
        })
        productId = product.id
        variantId = product.variants[0].id

        profileId = (
          await createShippingProfile(appContainer, { name: "Admin scope kept" })
        ).id
        removedProfileId = (
          await createShippingProfile(appContainer, { name: "Admin scope removed" })
        ).id
        await appContainer
          .resolve(Modules.FULFILLMENT)
          .softDeleteShippingProfiles([removedProfileId])
      })

      it("refuses a profile the operator removed with the vendor route's answer and creates nothing", async () => {
        const vendor = await post(
          `/vendor/offers`,
          offer("VENDOR-REMOVED", removedProfileId),
          sellerHeaders
        )
        expect(vendor.status).toEqual(404)

        const refused = await batch(
          offer("ADMIN-KEPT", profileId),
          offer("ADMIN-REMOVED", removedProfileId)
        )
        expect(refused.status).toEqual(404)
        expect(refused.data).toEqual(vendor.data)
        expect(refused.data).toEqual(notFound(removedProfileId))
        expect(await sellerOffers()).toEqual([])
      })

      it("refuses a profile that does not exist", async () => {
        const refused = await batch(offer("ADMIN-MADE-UP", "sp_made_up"))
        expect(refused.status).toEqual(404)
        expect(refused.data).toEqual(notFound("sp_made_up"))
        expect(await sellerOffers()).toEqual([])
      })

      it("refuses a seller that does not exist, even on a kept profile", async () => {
        const refused = await post(
          `/admin/offers/batch`,
          { seller_id: "sel_made_up", offers: [offer("ADMIN-NO-SELLER", profileId)] },
          adminHeaders
        )
        expect(refused.status).toEqual(404)
        expect(refused.data).toEqual({
          type: "not_found",
          message: "Seller with id: sel_made_up was not found",
        })
        expect(
          (await api.get(`/admin/offers?seller_id=sel_made_up`, adminHeaders)).data.offers
        ).toEqual([])
      })

      it("refuses a suspended or a terminated seller and still takes a pending or an open one", async () => {
        const lifecycle = async (action: string) =>
          (await api.post(`/admin/sellers/${sellerId}/${action}`, {}, adminHeaders)).data.seller.status
        const refusedFor = (status: string) => ({
          type: "not_allowed",
          message: `Cannot create offers for a ${status} seller`,
        })

        expect((await batch(offer("ADMIN-PENDING", profileId))).status).toEqual(201)
        expect(await lifecycle("approve")).toEqual("open")
        expect((await batch(offer("ADMIN-OPEN", profileId))).status).toEqual(201)

        expect(await lifecycle("suspend")).toEqual("suspended")
        const suspended = await batch(offer("ADMIN-SUSPENDED", profileId))
        expect(suspended.status).toEqual(400)
        expect(suspended.data).toEqual(refusedFor("suspended"))

        expect(await lifecycle("terminate")).toEqual("terminated")
        const terminated = await batch(offer("ADMIN-TERMINATED", profileId))
        expect(terminated.status).toEqual(400)
        expect(terminated.data).toEqual(refusedFor("terminated"))
        // A removed profile would get the profile 404 if the status were read after it.
        const terminatedRemoved = await batch(offer("ADMIN-TERMINATED-REMOVED", removedProfileId))
        expect(terminatedRemoved.status).toEqual(400)
        expect(terminatedRemoved.data).toEqual(refusedFor("terminated"))

        expect((await sellerOffers()).map((stored) => stored.sku).sort()).toEqual([
          "ADMIN-OPEN",
          "ADMIN-PENDING",
        ])
      })

      it("refuses an empty profile at validation, as the vendor batch does", async () => {
        const vendor = await post(
          `/vendor/offers/batch`,
          { offers: [offer("VENDOR-EMPTY", "")] },
          sellerHeaders
        )
        expect(vendor.status).toEqual(400)

        const refused = await batch(offer("ADMIN-EMPTY", ""))
        expect(refused.status).toEqual(400)
        expect(refused.data).toEqual(vendor.data)
        expect(await sellerOffers()).toEqual([])
      })

      it("takes a kept profile after an importer draft, which it closes", async () => {
        const drafts = await post(
          `/admin/offer-drafts`,
          {
            offer_drafts: [
              {
                seller_id: sellerId,
                product_id: productId,
                variant_id: variantId,
                external_id: "dfimport:admin-scope",
                metadata: { source: "importer" },
              },
            ],
          },
          adminHeaders
        )
        const [registered] = drafts.data.results as {
          outcome: string
          offer_draft: { id: string }
        }[]
        expect(registered.outcome).toEqual("created")

        const imported = await batch(offer("ADMIN-IMPORTED", profileId))
        expect(imported.status).toEqual(201)
        const [importedOffer] = imported.data.offers as StoredOffer[]
        expect(importedOffer.shipping_profile_id).toEqual(profileId)

        const draft = (
          await api.get(`/admin/offer-drafts/${registered.offer_draft.id}`, adminHeaders)
        ).data.offer_draft
        expect(draft).toEqual(
          expect.objectContaining({
            status: "completed",
            completed_offer_id: importedOffer.id,
          })
        )
      })
    })
  },
})
