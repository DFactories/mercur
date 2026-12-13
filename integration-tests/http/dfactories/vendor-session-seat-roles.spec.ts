import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { SellerRole } from "@mercurjs/types"
import jwt from "jsonwebtoken"

import { createSellerUser } from "../../helpers/create-seller-user"

jest.setTimeout(120000)

/**
 * R2-36: a seller role belongs to one seat of one store.
 *
 * - On a panel session `req.auth_context` IS `req.session.auth_context`, and
 *   the seat check wrote the role onto it only when the seat had one. The next
 *   request started from the previous store's role, so a role-less seat passed
 *   every route policy.
 *
 * A row that may never show a bank account asserts only that the account is
 * absent, never the status: a field guard may refuse the path with a 400.
 */
const IBAN = {
  A: "IR110540102680020817909011",
  B: "IR220540102680020817909022",
  C: "IR330540102680020817909033",
}

type Headers = Record<string, string>
type Res = { status: number; data: Record<string, unknown> }
type Store = { sellerId: string; ownerId: string }

type SellerModule = {
  createPaymentDetails: (data: Record<string, unknown>) => Promise<unknown>
  createSellerMembers: (data: Record<string, unknown>) => Promise<unknown>
}

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api }) => {
    describe("Vendor - a seller role belongs to one seat", () => {
      let container: MedusaContainer
      let a: Store
      let b: Store
      let c: Store

      const call = async (
        method: "get" | "post",
        url: string,
        headers: Headers = {},
        body: Record<string, unknown> = {}
      ): Promise<Res> => {
        try {
          const res =
            method === "get"
              ? await api.get(url, { headers })
              : await api.post(url, body, { headers })
          return { status: res.status, data: res.data }
        } catch (e: unknown) {
          const err = e as { response?: Res }
          if (!err.response?.status) throw e
          return { status: err.response.status, data: err.response.data }
        }
      }

      const leaked = (res: Res, ...ibans: string[]) =>
        ibans.filter((iban) => JSON.stringify(res.data ?? null).includes(iban))

      const tokenFor = (memberId: string, roles?: string[]) => {
        const config = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
        const { jwtSecret, jwtOptions } = config.projectConfig.http
        return jwt.sign(
          {
            actor_id: memberId,
            actor_type: "member",
            auth_identity_id: `test_ai_${memberId}`,
            ...(roles ? { app_metadata: { roles } } : {}),
          },
          jwtSecret as string,
          { expiresIn: "1d", ...(jwtOptions ?? {}) }
        )
      }

      /** A panel sign-in: from here on only the cookie is sent. */
      const signIn = async (token: string): Promise<Headers> => {
        const res = await api.post(
          "/auth/session",
          {},
          { headers: { authorization: `Bearer ${token}` } }
        )
        const cookie = String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0]
        expect(cookie).toMatch(/^connect\.sid=/)
        return { cookie }
      }

      const select = async (session: Headers, sellerId: string) =>
        expect(
          (await call("post", "/vendor/sellers/select", session, { seller_id: sellerId }))
            .status
        ).toBe(200)

      beforeEach(async () => {
        container = getContainer()
        const sellerModule = container.resolve<SellerModule>("seller")

        const store = async (key: keyof typeof IBAN): Promise<Store> => {
          const created = await createSellerUser(container, {
            email: `owner-${key.toLowerCase()}@test.com`,
            name: `Store ${key}`,
          })
          const sellerId = (created.seller as { id: string }).id
          await sellerModule.createPaymentDetails({
            seller_id: sellerId,
            holder_name: `Store ${key}`,
            iban: IBAN[key],
            account_number: "0201234567001",
          })
          return { sellerId, ownerId: created.member.id }
        }
        const seat = (store: Store, member: Store, role_id: string | null) =>
          sellerModule.createSellerMembers({
            seller_id: store.sellerId,
            member_id: member.ownerId,
            role_id,
            is_owner: false,
          })

        a = await store("A")
        b = await store("B")
        c = await store("C")

        // A's owner holds a seat on B with no role.
        await seat(b, a, null)
        // C's owner is Support on B and Inventory on A.
        await seat(b, c, SellerRole.SUPPORT)
        await seat(a, c, SellerRole.INVENTORY_MANAGEMENT)
        // B's owner keeps A's books.
        await seat(a, b, SellerRole.ACCOUNTING)
      })

      it("refuses a role-less seat after a request on the member's own store", async () => {
        const session = await signIn(tokenFor(a.ownerId))
        await select(session, a.sellerId)
        expect((await call("get", "/vendor/sellers/me", session)).status).toBe(200)
        await select(session, b.sellerId)

        const detail = await call("get", `/vendor/sellers/${b.sellerId}`, session)
        expect([detail.status, detail.data.message]).toEqual([403, "Forbidden"])

        const me = await call(
          "get",
          "/vendor/sellers/me?fields=id,payment_details.iban",
          session
        )
        expect(leaked(me, IBAN.B)).toEqual([])
      })

      it("shows Support no bank details in the store list after a request on its own store", async () => {
        const session = await signIn(tokenFor(c.ownerId))
        await select(session, c.sellerId)
        expect((await call("get", "/vendor/sellers/me", session)).status).toBe(200)

        const list = await call(
          "get",
          "/vendor/sellers?fields=seller.id,seller.payment_details.iban",
          session
        )
        expect(leaked(list, IBAN.A, IBAN.B, IBAN.C)).toEqual([])
      })
    })
  },
})
