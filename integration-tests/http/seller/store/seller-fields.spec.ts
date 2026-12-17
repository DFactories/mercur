import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { SellerRole } from "@mercurjs/types"
import {
  adminHeaders,
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../helpers/create-admin-user"
import { createSellerUser } from "../../../helpers/create-seller-user"

jest.setTimeout(120000)

const PRIVATE_FIELDS =
  "id,name,payment_details.*,professional_details.*,member_invites.*,members.*,*payout_account,*payout_account.onboarding"

// A store path naming the bank details is refused outright; the other private
// relations are dropped from the answer.
const DROPPED_FIELDS =
  "id,name,professional_details.*,member_invites.*,members.*,*payout_account,*payout_account.onboarding"

const refusal = (request: Promise<{ status: number; data: unknown }>) =>
  request.then(
    () => {
      throw new Error("expected the request to be refused")
    },
    (e: { response: { status: number; data: { message: string } } }) => e.response
  )

const PRIVATE_KEYS = [
  "payment_details",
  "professional_details",
  "member_invites",
  "members",
  "payout_account",
]

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Store - Seller private fields", () => {
      let appContainer: MedusaContainer
      let seller: any
      let sellerHeaders: any
      let storeHeaders: Record<string, Record<string, string>>

      beforeAll(async () => {
        appContainer = getContainer()
      })

      beforeEach(async () => {
        await createAdminUser(dbConnection, adminHeaders, appContainer)

        const result = await createSellerUser(appContainer, {
          email: "private-fields@test.com",
          name: "Private Fields Store",
        })
        seller = result.seller
        sellerHeaders = result.headers

        await api.post(`/admin/sellers/${seller.id}/approve`, {}, adminHeaders)

        await api.post(
          `/vendor/sellers/${seller.id}/payment-details`,
          { holder_name: "Secret Holder", iban: "DE89370400440532013000" },
          sellerHeaders
        )
        await api.post(
          `/vendor/sellers/${seller.id}/professional-details`,
          { corporate_name: "Secret Corp", tax_id: "TAX-123" },
          sellerHeaders
        )
        await api.post(
          `/vendor/sellers/${seller.id}/members`,
          // an invite goes to a phone in this fork
          { phone: "09120000431", role_id: SellerRole.SUPPORT },
          sellerHeaders
        )

        const publishableKey = await generatePublishableKey(appContainer)
        storeHeaders = generateStoreHeaders({ publishableKey })
      })

      it("never resolves private relations on the seller list", async () => {
        const refused = await refusal(
          api.get(`/store/sellers?fields=${encodeURIComponent(PRIVATE_FIELDS)}`, storeHeaders)
        )
        expect(refused.status).toEqual(400)
        expect(refused.data.message).toContain("is not available on this route")
        expect(JSON.stringify(refused.data)).not.toContain("Secret")

        const response = await api.get(
          `/store/sellers?fields=${encodeURIComponent(DROPPED_FIELDS)}`,
          storeHeaders
        )

        expect(response.status).toEqual(200)
        const listed = response.data.sellers.find((s: any) => s.id === seller.id)
        expect(listed).toBeDefined()
        expect(listed.name).toEqual("Private Fields Store")
        for (const key of PRIVATE_KEYS) {
          expect(listed[key]).toBeUndefined()
        }
        expect(JSON.stringify(response.data)).not.toContain("Secret")
        expect(JSON.stringify(response.data)).not.toContain("09120000431")
      })

      it("never resolves private relations on the seller detail", async () => {
        const refused = await refusal(
          api.get(
            `/store/sellers/${seller.id}?fields=${encodeURIComponent(PRIVATE_FIELDS)}`,
            storeHeaders
          )
        )
        expect(refused.status).toEqual(400)
        expect(refused.data.message).toContain("is not available on this route")
        expect(JSON.stringify(refused.data)).not.toContain("Secret")

        const response = await api.get(
          `/store/sellers/${seller.id}?fields=${encodeURIComponent(DROPPED_FIELDS)}`,
          storeHeaders
        )

        expect(response.status).toEqual(200)
        for (const key of PRIVATE_KEYS) {
          expect(response.data.seller[key]).toBeUndefined()
        }
        expect(JSON.stringify(response.data)).not.toContain("Secret")
      })

      it("drops private relations added on top of the defaults", async () => {
        const refused = await refusal(
          api.get(
            `/store/sellers/${seller.id}?fields=${encodeURIComponent("+payment_details.iban")}`,
            storeHeaders
          )
        )
        expect(refused.status).toEqual(400)

        const response = await api.get(
          `/store/sellers/${seller.id}?fields=${encodeURIComponent(
            "+member_invites.token,+members.email"
          )}`,
          storeHeaders
        )

        expect(response.status).toEqual(200)
        expect(response.data.seller.handle).toBeDefined()
        for (const key of PRIVATE_KEYS) {
          expect(response.data.seller[key]).toBeUndefined()
        }
      })

      // Upstream takes both off this route, which has no permission gate
      // there. This fork gates the bank details by `seller_payment_details`
      // on every vendor seller route (seller-payment-details-read.spec.ts
      // covers each role), so the owner still reads them here.
      it("serves payment and professional details to the owner on GET /vendor/sellers/me", async () => {
        const me = await api.get(`/vendor/sellers/me`, sellerHeaders)
        expect(me.status).toEqual(200)
        expect(me.data.seller.id).toEqual(seller.id)
        expect(me.data.seller.payment_details.holder_name).toEqual("Secret Holder")
        expect(me.data.seller.professional_details.corporate_name).toEqual("Secret Corp")

        const detail = await api.get(`/vendor/sellers/${seller.id}`, sellerHeaders)
        expect(detail.status).toEqual(200)
        expect(detail.data.seller.payment_details.holder_name).toEqual("Secret Holder")
        expect(detail.data.seller.professional_details.corporate_name).toEqual("Secret Corp")
      })
    })
  },
})
