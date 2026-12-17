import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { MercurModules, SellerRole } from "@mercurjs/types"
import {
  addSellerMemberWorkflow,
  createMemberInvitesWorkflow,
  updateMemberRoleWorkflow,
} from "@mercurjs/core/workflows"

import { adminHeaders, createAdminUser } from "../../helpers/create-admin-user"
import { createSellerUser } from "../../helpers/create-seller-user"

/**
 * REGRESSION (R2-03 / RBI-01 / AUTH-2, the fork's half): a seat or an invite
 * carries a seller role, and nothing else.
 *
 * The vendor routes take `role_id` as one of `SellerRole`; the admin's
 * `POST /admin/sellers/:id/members` and `/members/invite` took any string, and
 * `addSellerMemberWorkflow` and a resend wrote whatever they were handed. A
 * seat's role is handed to RBAC as the member's role on every vendor request,
 * so any role id in the system, an operator role included, could be put on a
 * store's team. Who may assign WHICH seller role is the host's guard; this is
 * only the floor under it.
 */
jest.setTimeout(120000)

type ApiError = { response: { status: number; data: { message?: string } } }

const failed = (promise: Promise<unknown>) =>
  promise.then(
    (res) => res as never,
    (error: ApiError) => error
  )

/** `workflow.run()` rejections are caught by hand: jest's matcher misreports them. */
const refusal = async (run: Promise<unknown>) => {
  try {
    await run
  } catch (error) {
    return (error as Error).message
  }
  return undefined
}

type OtpService = {
  requestOtp: (input: {
    identifier: string
    actor_type: string
  }) => Promise<{ code: string }>
}

type SellerService = {
  createMembers: (
    data: Array<{ phone: string }>
  ) => Promise<Array<{ id: string }>>
  listMembers: (
    filters: Record<string, unknown>
  ) => Promise<Array<{ id: string }>>
  listMemberInvites: (
    filters: Record<string, unknown>
  ) => Promise<Array<{ id: string; role_id: string; token: string }>>
  listSellerMembers: (
    filters: Record<string, unknown>
  ) => Promise<Array<{ id: string; member_id: string; role_id: string | null }>>
}

const NOT_A_SELLER_ROLE = "role_super_admin"
const ROLES = Object.values(SellerRole)

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Dfactories - a seat carries a seller role", () => {
      let container: MedusaContainer
      let sellers: SellerService
      let sellerId: string

      beforeEach(async () => {
        container = getContainer()
        sellers = container.resolve(MercurModules.SELLER) as unknown as SellerService
        await createAdminUser(dbConnection, adminHeaders, container)
        const { seller } = await createSellerUser(container, {
          email: "roles-owner@test.com",
          name: "Roles Store",
        })
        sellerId = (seller as { id: string }).id
      })

      const newMember = async (phone: string) =>
        (await sellers.createMembers([{ phone }]))[0].id

      /** A vendor-panel sign-in; it accepts the number's pending invites on its own. */
      const vendorSignIn = async (phone: string) => {
        const otp = container.resolve(MercurModules.OTP) as unknown as OtpService
        const { code } = await otp.requestOtp({
          identifier: phone,
          actor_type: "member",
        })
        return api.post("/vendor/auth/phone/verify-otp", { phone, code })
      }

      /** An invite as a row written before the routes checked the role. */
      const legacyInvite = async (phone: string) => {
        const invited = await api.post(
          `/admin/sellers/${sellerId}/members/invite`,
          { phone, role_id: SellerRole.SUPPORT },
          adminHeaders
        )
        const [invite] = await sellers.listMemberInvites({
          id: invited.data.member_invite.id,
        })
        await dbConnection.raw(
          `update member_invite set role_id = ? where id = ?`,
          [NOT_A_SELLER_ROLE, invite.id]
        )
        return invite
      }

      describe("the admin routes", () => {
        it("refuse a seat whose role is not a seller role", async () => {
          const memberId = await newMember("09121240001")

          const error = (await failed(
            api.post(
              `/admin/sellers/${sellerId}/members`,
              { member_id: memberId, role_id: NOT_A_SELLER_ROLE },
              adminHeaders
            )
          )) as ApiError

          expect(
            await sellers.listSellerMembers({ seller_id: sellerId, member_id: memberId })
          ).toEqual([])
          expect(error.response?.status).toEqual(400)
        })

        it("refuse an invite whose role is not a seller role", async () => {
          const error = (await failed(
            api.post(
              `/admin/sellers/${sellerId}/members/invite`,
              { phone: "09121240002", role_id: NOT_A_SELLER_ROLE },
              adminHeaders
            )
          )) as ApiError

          expect(await sellers.listMemberInvites({ seller_id: sellerId })).toEqual([])
          expect(error.response?.status).toEqual(400)
        })

        it.each(ROLES)("still seat and invite as %s", async (role) => {
          const index = ROLES.indexOf(role)
          const memberId = await newMember(`0912125000${index}`)

          const seated = await api.post(
            `/admin/sellers/${sellerId}/members`,
            { member_id: memberId, role_id: role },
            adminHeaders
          )
          const invited = await api.post(
            `/admin/sellers/${sellerId}/members/invite`,
            { phone: `0912126000${index}`, role_id: role },
            adminHeaders
          )

          expect(seated.status).toEqual(201)
          expect(seated.data.seller_member.role_id).toEqual(role)
          expect(invited.status).toEqual(201)
          expect(invited.data.member_invite.role_id).toEqual(role)
        })

        it("refuse to resend an invite left with a role that is not a seller role, and keep it", async () => {
          const { id: inviteId } = await legacyInvite("09121240003")

          const error = (await failed(
            api.post(
              `/admin/sellers/${sellerId}/members/invites/${inviteId}/resend`,
              {},
              adminHeaders
            )
          )) as ApiError

          expect(await sellers.listMemberInvites({ seller_id: sellerId })).toEqual([
            expect.objectContaining({ id: inviteId }),
          ])
          expect(error.response?.status).toEqual(400)
        })
      })

      describe("an invite written before the check", () => {
        it("is refused by its link before the invitee becomes a member", async () => {
          const phone = "09121240007"
          // Signed in before the invite exists: a sign-in accepts its number's
          // pending invites on its own, which is not the path under test.
          const { token } = (await vendorSignIn(phone)).data
          const invite = await legacyInvite(phone)

          const error = (await failed(
            api.post(
              "/vendor/members/invites/accept",
              { invite_token: invite.token },
              { headers: { authorization: `Bearer ${token}` } }
            )
          )) as ApiError

          expect(await sellers.listMembers({ phone })).toEqual([])
          expect(
            await sellers.listSellerMembers({ seller_id: sellerId, role_id: NOT_A_SELLER_ROLE })
          ).toEqual([])
          expect(error.response?.status).toEqual(400)
        })

        // The path every phone invite actually takes. Skipped, not refused: a
        // refusal here would be the invitee's sign-in failing.
        it("is passed over by a sign-in of its number, which still signs in", async () => {
          const phone = "09121240008"
          await legacyInvite(phone)

          const response = await vendorSignIn(phone)

          expect(response.status).toEqual(200)
          expect(
            await sellers.listSellerMembers({ seller_id: sellerId, role_id: NOT_A_SELLER_ROLE })
          ).toEqual([])
        })
      })

      describe("the workflows behind them", () => {
        it("addSellerMemberWorkflow refuses it", async () => {
          const memberId = await newMember("09121240004")

          const message = await refusal(
            addSellerMemberWorkflow(container).run({
              input: {
                seller_id: sellerId,
                member_id: memberId,
                role_id: NOT_A_SELLER_ROLE,
              },
            })
          )

          expect(
            await sellers.listSellerMembers({ seller_id: sellerId, member_id: memberId })
          ).toEqual([])
          expect(message).toContain(NOT_A_SELLER_ROLE)
        })

        it("createMemberInvitesWorkflow refuses it", async () => {
          const message = await refusal(
            createMemberInvitesWorkflow(container).run({
              input: [
                {
                  seller_id: sellerId,
                  phone: "09121240005",
                  role_id: NOT_A_SELLER_ROLE,
                },
              ],
            })
          )

          expect(await sellers.listMemberInvites({ seller_id: sellerId })).toEqual([])
          expect(message).toContain(NOT_A_SELLER_ROLE)
        })

        it("updateMemberRoleWorkflow refuses it", async () => {
          const memberId = await newMember("09121240006")
          const seated = await api.post(
            `/admin/sellers/${sellerId}/members`,
            { member_id: memberId, role_id: SellerRole.SUPPORT },
            adminHeaders
          )

          const message = await refusal(
            updateMemberRoleWorkflow(container).run({
              input: {
                seller_member_id: seated.data.seller_member.id,
                role_id: NOT_A_SELLER_ROLE,
              },
            })
          )

          expect(
            await sellers.listSellerMembers({ seller_id: sellerId, member_id: memberId })
          ).toEqual([expect.objectContaining({ role_id: SellerRole.SUPPORT })])
          expect(message).toContain(NOT_A_SELLER_ROLE)
        })
      })
    })
  },
})
