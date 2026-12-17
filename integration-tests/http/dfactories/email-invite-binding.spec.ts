import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { IAuthModuleService, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { MercurModules, SellerRole } from "@mercurjs/types"
import jwt from "jsonwebtoken"

import { adminHeaders, createAdminUser } from "../../helpers/create-admin-user"
import { createSellerUser } from "../../helpers/create-seller-user"

/**
 * REGRESSION (R2-30 / MHCH-1B, GHSA-mhch-gq7f-v5p7 #1): an invite opens only
 * for whoever it names.
 *
 * 99d7cab77 bound a PHONE invite to a session that proved the number by OTP,
 * but an invite with only an email checked nothing: whoever held its token
 * took the seat, and on a store an operator had just created
 * (`POST /admin/sellers` with `member: { email }`) became its owner. The token
 * is stored in clear and listed to every operator with `seller:read`, so
 * "holding the token" proves nothing. Neither did a member row's email: the
 * already-a-member branch matched it, and `POST /vendor/sellers` writes
 * `member_email` from the request body.
 */
jest.setTimeout(120000)

type ApiError = { response: { status: number; data: { message?: string } } }
type Bearer = { headers: Record<string, string> }

const failed = (promise: Promise<unknown>) =>
  promise.then(
    (res) => res as never,
    (error: ApiError) => error
  )

const claims = (token: string): { auth_identity_id: string } =>
  JSON.parse(Buffer.from(token.split(".")[1], "base64").toString())

type OtpService = {
  requestOtp: (input: {
    identifier: string
    actor_type: string
  }) => Promise<{ code: string }>
}

type SellerService = {
  listSellerMembers: (filters: Record<string, unknown>) => Promise<
    Array<{ member_id: string; role_id: string | null; is_owner: boolean }>
  >
  listMembers: (
    filters: Record<string, unknown>
  ) => Promise<Array<{ id: string; email: string | null; phone: string | null }>>
}

const INVITED_EMAIL = "invited-owner@test.com"
const ATTACKER_PHONE = "09121230001"

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Dfactories - an invite opens only for whoever it names", () => {
      let container: MedusaContainer
      let sellers: SellerService
      let auth: IAuthModuleService

      beforeEach(async () => {
        container = getContainer()
        sellers = container.resolve(MercurModules.SELLER) as unknown as SellerService
        auth = container.resolve(Modules.AUTH)
        await createAdminUser(dbConnection, adminHeaders, container)
      })

      const bearer = (token: string): Bearer => ({
        headers: { authorization: `Bearer ${token}` },
      })

      /** Sign a phone in at the vendor panel, the way the panel does. */
      const vendorSignIn = async (phone: string) => {
        const otp = container.resolve(MercurModules.OTP) as unknown as OtpService
        const { code } = await otp.requestOtp({
          identifier: phone,
          actor_type: "member",
        })
        const { token } = (
          await api.post("/vendor/auth/phone/verify-otp", { phone, code })
        ).data
        return token as string
      }

      /** An email/password sign-up at the vendor panel's invite page. */
      const emailSignUp = async (email: string) =>
        (
          await api.post("/auth/member/emailpass/register", {
            email,
            password: "somepassword",
          })
        ).data.token as string

      const memberOf = async (authIdentityId: string) =>
        (await auth.retrieveAuthIdentity(authIdentityId)).app_metadata
          ?.member_id as string | undefined

      /** The token a later sign-in of the same identity carries. */
      const signedInAgain = async (token: string) => {
        const { auth_identity_id } = claims(token)
        const { jwtSecret } = container.resolve(
          ContainerRegistrationKeys.CONFIG_MODULE
        ).projectConfig.http
        return jwt.sign(
          {
            actor_id: await memberOf(auth_identity_id),
            actor_type: "member",
            auth_identity_id,
          },
          jwtSecret as string,
          { expiresIn: "1d" }
        )
      }

      /** A store an operator creates for a producer named by email only. */
      const storeForEmail = async (email: string, name: string) => {
        const created = await api.post(
          "/admin/sellers",
          {
            name,
            email: `${name.toLowerCase().replace(/\s/g, "-")}@test.com`,
            currency_code: "usd",
            member: { email },
          },
          adminHeaders
        )
        const sellerId = created.data.seller.id as string
        // The list shows no token; a resend hands the operator a fresh one.
        const { member_invites } = (
          await api.get(`/admin/sellers/${sellerId}/members/invites`, adminHeaders)
        ).data
        const resent = await api.post(
          `/admin/sellers/${sellerId}/members/invites/${member_invites[0].id}/resend`,
          {},
          adminHeaders
        )
        return { sellerId, inviteToken: resent.data.member_invite.token as string }
      }

      /**
       * A member who typed somebody else's email into their own sign-up:
       * `member_email` is taken from the request body, unproven.
       */
      const memberWithPlantedEmail = async (email: string) => {
        const first = await vendorSignIn(ATTACKER_PHONE)
        await api.post(
          "/vendor/sellers",
          {
            name: "Attacker Store",
            currency_code: "usd",
            member_phone: ATTACKER_PHONE,
            member_email: email,
          },
          bearer(first)
        )
        return signedInAgain(first)
      }

      const accept = (inviteToken: string, as: string) =>
        api.post(
          "/vendor/members/invites/accept",
          { invite_token: inviteToken },
          bearer(as)
        )

      describe("an invite addressed to an email alone", () => {
        it("does not make a phone sign-in holding its token the store's owner", async () => {
          const { sellerId, inviteToken } = await storeForEmail(
            INVITED_EMAIL,
            "Ownerless Store"
          )
          const attacker = await vendorSignIn(ATTACKER_PHONE)

          const error = (await failed(accept(inviteToken, attacker))) as ApiError

          expect(await sellers.listSellerMembers({ seller_id: sellerId })).toEqual([])
          expect(await memberOf(claims(attacker).auth_identity_id)).toBeUndefined()
          expect(error.response?.status).toEqual(400)
        })

        it("does not open for an email/password sign-up under another address", async () => {
          const { sellerId, inviteToken } = await storeForEmail(
            INVITED_EMAIL,
            "Ownerless Store"
          )
          const attacker = await emailSignUp("someone-else@test.com")

          const error = (await failed(accept(inviteToken, attacker))) as ApiError

          expect(await sellers.listSellerMembers({ seller_id: sellerId })).toEqual([])
          expect(await memberOf(claims(attacker).auth_identity_id)).toBeUndefined()
          expect(error.response?.status).toEqual(400)
        })

        it("does not open for a member who planted the invited email on their own account", async () => {
          const { sellerId, inviteToken } = await storeForEmail(
            INVITED_EMAIL,
            "Ownerless Store"
          )
          const attacker = await memberWithPlantedEmail(INVITED_EMAIL)

          const error = (await failed(accept(inviteToken, attacker))) as ApiError

          expect(await sellers.listSellerMembers({ seller_id: sellerId })).toEqual([])
          expect(error.response?.status).toEqual(400)
        })

        it("still opens for an email/password sign-up under the invited address", async () => {
          const { sellerId, inviteToken } = await storeForEmail(
            INVITED_EMAIL,
            "Ownerless Store"
          )
          const invitee = await emailSignUp(INVITED_EMAIL)

          const response = await accept(inviteToken, invitee)

          expect(response.status).toEqual(200)
          const [member] = await sellers.listMembers({ email: INVITED_EMAIL })
          expect(await memberOf(claims(invitee).auth_identity_id)).toEqual(member.id)
          expect(await sellers.listSellerMembers({ seller_id: sellerId })).toEqual([
            expect.objectContaining({
              member_id: member.id,
              role_id: SellerRole.SELLER_ADMINISTRATION,
              is_owner: true,
            }),
          ])
        })

        it("still opens for a member signed in with the invited address", async () => {
          const { member, headers } = await createSellerUser(container, {
            email: "existing-member@test.com",
            name: "First Store",
          })
          const { sellerId, inviteToken } = await storeForEmail(
            "existing-member@test.com",
            "Second Store"
          )

          const response = await api.post(
            "/vendor/members/invites/accept",
            { invite_token: inviteToken },
            headers
          )

          expect(response.status).toEqual(200)
          expect(await sellers.listSellerMembers({ seller_id: sellerId })).toEqual([
            expect.objectContaining({ member_id: (member as { id: string }).id }),
          ])
        })
      })

      describe("an invite addressed to a phone", () => {
        it("does not open for a member whose own account carries its email but not its number", async () => {
          const { seller } = await createSellerUser(container, {
            email: "victim-owner@test.com",
            name: "Victim Store",
          })
          const sellerId = (seller as { id: string }).id
          const invited = await api.post(
            `/admin/sellers/${sellerId}/members/invite`,
            {
              phone: "09121230002",
              email: INVITED_EMAIL,
              role_id: SellerRole.ORDER_MANAGEMENT,
            },
            adminHeaders
          )
          // The raw token is handed out on creation only; the invite keeps its hash.
          const invite = invited.data.member_invite as { token: string }
          const attacker = await memberWithPlantedEmail(INVITED_EMAIL)
          const attackerMember = await memberOf(claims(attacker).auth_identity_id)

          const error = (await failed(accept(invite.token, attacker))) as ApiError

          expect(
            await sellers.listSellerMembers({
              seller_id: sellerId,
              member_id: attackerMember,
            })
          ).toEqual([])
          expect(error.response?.status).toEqual(400)
        })

        it("still opens through its link for a sign-in with the invited number", async () => {
          const { seller } = await createSellerUser(container, {
            email: "inviting-owner@test.com",
            name: "Inviting Store",
          })
          const sellerId = (seller as { id: string }).id
          // Signed in BEFORE the invite exists: a sign-in accepts every pending
          // invite for its number on its own, which is not the path under test.
          const invitee = await vendorSignIn("09121230003")
          const invited = await api.post(
            `/admin/sellers/${sellerId}/members/invite`,
            { phone: "09121230003", role_id: SellerRole.SUPPORT },
            adminHeaders
          )
          // The raw token is handed out on creation only; the invite keeps its hash.
          const invite = invited.data.member_invite as { token: string }

          const response = await accept(invite.token, invitee)

          expect(response.status).toEqual(200)
          expect(
            await sellers.listSellerMembers({
              seller_id: sellerId,
              member_id: await memberOf(claims(invitee).auth_identity_id),
            })
          ).toEqual([expect.objectContaining({ role_id: SellerRole.SUPPORT })])
        })

        it("still opens through its link for the member holding the invited number", async () => {
          const { seller } = await createSellerUser(container, {
            email: "inviting-owner@test.com",
            name: "Inviting Store",
          })
          const sellerId = (seller as { id: string }).id
          const first = await vendorSignIn("09121230004")
          await api.post(
            "/vendor/sellers",
            {
              name: "Own Store",
              currency_code: "usd",
              member_phone: "09121230004",
            },
            bearer(first)
          )
          const member = await signedInAgain(first)
          const invited = await api.post(
            `/admin/sellers/${sellerId}/members/invite`,
            { phone: "09121230004", role_id: SellerRole.ACCOUNTING },
            adminHeaders
          )
          // The raw token is handed out on creation only; the invite keeps its hash.
          const invite = invited.data.member_invite as { token: string }

          const response = await accept(invite.token, member)

          expect(response.status).toEqual(200)
          expect(
            await sellers.listSellerMembers({
              seller_id: sellerId,
              member_id: await memberOf(claims(member).auth_identity_id),
            })
          ).toEqual([expect.objectContaining({ role_id: SellerRole.ACCOUNTING })])
        })
      })
    })
  },
})
