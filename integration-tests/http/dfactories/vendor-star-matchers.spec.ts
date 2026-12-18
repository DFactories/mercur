import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { SellerRole } from "@mercurjs/types"
import jwt from "jsonwebtoken"

import { createSellerUser } from "../../helpers/create-seller-user"

jest.setTimeout(120000)

/**
 * Medusa 2.23 runs on Express 5, whose path matching no longer reads `*` the
 * way Express 4 did; Medusa rewrites the wildcard matchers it is given. These
 * requests pin that the guards hung on wildcard matchers still reach the
 * routes beneath them: sign-in on `/vendor/*`, and the store permission on
 * `/vendor/sellers/me/phone/*`.
 */
type Res = { status: number; data: Record<string, unknown> }
type Headers = Record<string, string>

type SellerModule = {
  createSellerMembers: (data: Record<string, unknown>) => Promise<unknown>
}

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api }) => {
    describe("Vendor - guards on wildcard matchers", () => {
      let container: MedusaContainer
      let sellerId: string
      let supportSeat: Headers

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

      beforeEach(async () => {
        container = getContainer()

        const owner = await createSellerUser(container, {
          email: "star-owner@test.com",
          name: "Star Store",
        })
        sellerId = (owner.seller as { id: string }).id

        const other = await createSellerUser(container, {
          email: "star-support@test.com",
          name: "Other Store",
        })
        await container.resolve<SellerModule>("seller").createSellerMembers({
          seller_id: sellerId,
          member_id: other.member.id,
          role_id: SellerRole.SUPPORT,
          is_owner: false,
        })

        const { jwtSecret, jwtOptions } = container.resolve(
          ContainerRegistrationKeys.CONFIG_MODULE
        ).projectConfig.http
        const token = jwt.sign(
          {
            actor_id: other.member.id,
            actor_type: "member",
            auth_identity_id: other.authIdentity.id,
          },
          jwtSecret as string,
          { expiresIn: "1d", ...(jwtOptions ?? {}) }
        )
        supportSeat = { authorization: `Bearer ${token}`, "x-seller-id": sellerId }
      })

      it.each([
        ["get", "/vendor/products"],
        ["get", "/vendor/products/"],
        ["get", "/vendor/orders"],
        ["get", "/vendor/sellers/me"],
        ["post", "/vendor/sellers/me/phone/request-otp"],
        ["post", "/vendor/sellers/me/phone/verify-otp"],
      ] as const)("refuses %s %s without a sign-in", async (method, url) => {
        const res = await call(method, url)

        expect(res.status).toEqual(401)
      })

      it("refuses the store's phone routes to a seat that may not edit the store", async () => {
        expect((await call("get", "/vendor/products", supportSeat)).status).toEqual(200)

        const request = await call(
          "post",
          "/vendor/sellers/me/phone/request-otp",
          supportSeat
        )
        const verify = await call(
          "post",
          "/vendor/sellers/me/phone/verify-otp",
          supportSeat,
          { code: "000000" }
        )

        expect(request.status).toEqual(403)
        expect(verify.status).toEqual(403)
      })
    })
  },
})
