import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"

import {
  adminHeaders,
  createAdminUser,
} from "../../../helpers/create-admin-user"
import { createSellerUser } from "../../../helpers/create-seller-user"
import { createRestrictedAdmin } from "../../../helpers/create-restricted-admin"

jest.setTimeout(120000)

/**
 * `seller:read` must not carry a producer's bank details with it.
 *
 * `seller_payment_details` exists as a resource of its own precisely because
 * "may fill in a store's profile" and "may change where its money goes" are
 * different trusts — but the split was only ever applied to writes. The admin
 * seller routes select `*payment_details` by default, so any role that could
 * open the store list could read every producer's IBAN.
 *
 * Reported against a live deployment where the onboarding operator role holds
 * `seller:read` and nothing about money.
 */
const IBAN = "IR820540102680020817909002"

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Admin - reading a seller's payment details", () => {
      let appContainer: MedusaContainer
      let sellerId: string

      const restrictedAdmin = (
        email: string,
        grant: Record<string, "view" | "edit" | "manage">
      ) => createRestrictedAdmin(appContainer, email, grant)

      beforeEach(async () => {
        appContainer = getContainer()
        await createAdminUser(dbConnection, adminHeaders, appContainer)

        const { seller } = await createSellerUser(appContainer, {
          email: "payee@test.com",
          name: "Payee Store",
        })
        sellerId = seller.id

        const sellerModule: any = appContainer.resolve("seller")
        await sellerModule.createPaymentDetails({
          seller_id: sellerId,
          holder_name: "The Producer",
          iban: IBAN,
          account_number: "0201234567001",
        })
      })

      it("gives them to a super admin", async () => {
        // Without this the assertions below would pass against a route that
        // never returns payment details to anybody.
        const res = await api.get(`/admin/sellers/${sellerId}`, adminHeaders)

        expect(res.status).toBe(200)
        expect(res.data.seller.payment_details?.iban).toBe(IBAN)
      })

      it("withholds them from a role that only holds seller:read", async () => {
        const operator = await restrictedAdmin("operator@test.com", { sellers: "view" })

        const res = await api.get(`/admin/sellers/${sellerId}`, operator)

        expect(res.status).toBe(200)
        expect(res.data.seller.id).toBe(sellerId)
        expect(res.data.seller.payment_details).toBeFalsy()
      })

      it("withholds them from the list as well as the detail route", async () => {
        const operator = await restrictedAdmin("lister@test.com", { sellers: "view" })

        const res = await api.get("/admin/sellers", operator)

        expect(res.status).toBe(200)
        expect(res.data.sellers.length).toBeGreaterThan(0)
        for (const seller of res.data.sellers) {
          expect(seller.payment_details).toBeFalsy()
        }
      })

      it("withholds them when they are asked for by name", async () => {
        // `+payment_details` is merged into the query config, so filtering the
        // defaults alone would leave the field one query parameter away.
        const operator = await restrictedAdmin("asker@test.com", { sellers: "view" })

        const res = await api.get(
          `/admin/sellers/${sellerId}?fields=%2Bpayment_details.iban`,
          operator
        )

        expect(res.status).toBe(200)
        expect(res.data.seller.payment_details).toBeFalsy()
      })

      it("gives them to a role that holds seller_payment_details:read", async () => {
        const finance = await restrictedAdmin("finance@test.com", { sellers: "view", seller_payment_details: "view" })

        const res = await api.get(`/admin/sellers/${sellerId}`, finance)

        expect(res.status).toBe(200)
        expect(res.data.seller.payment_details?.iban).toBe(IBAN)
      })
    })
  },
})
