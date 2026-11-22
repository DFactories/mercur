import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { SellerRole } from "@mercurjs/types"
import jwt from "jsonwebtoken"

import { adminHeaders, createAdminUser } from "../../helpers/create-admin-user"
import { createRestrictedAdmin } from "../../helpers/create-restricted-admin"
import { createSellerUser } from "../../helpers/create-seller-user"

jest.setTimeout(120000)

/**
 * The fork's own rules on top of the permission layer, end to end.
 *
 * Upstream ships the layer with no resolver: every check passes until a
 * project registers one. This fork registers its resolver by default and
 * answers from roles:
 *
 *   - a store's owner is never role-restricted;
 *   - any other member holds what `seller_member.role_id` grants, and a member
 *     with no role holds nothing;
 *   - an admin holds what the roles stored on its auth identity grant, not
 *     what its token claims, and an admin with no role holds nothing (it is
 *     refused, never promoted to super admin).
 */
medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Permissions - roles", () => {
      let container: MedusaContainer
      let seller: any
      let member: any
      let headers: any
      let adminAuthIdentityId: string

      const statusOf = (call: Promise<{ status: number }>) =>
        call.then(
          (res) => res.status,
          (e) => e.response?.status as number
        )

      /** Gives the store's first member a role and, unless told otherwise, takes ownership away. */
      const seat = async (roleId: string | null, isOwner = false) => {
        const sellerModule: any = container.resolve("seller")
        const [sellerMember] = await sellerModule.listSellerMembers({
          seller_id: seller.id,
          member_id: member.id,
        })
        await sellerModule.updateSellerMembers({
          id: sellerMember.id,
          role_id: roleId,
          is_owner: isOwner,
        })
      }

      beforeEach(async () => {
        container = getContainer()
        adminAuthIdentityId = (
          await createAdminUser(dbConnection, adminHeaders, container)
        ).authIdentity.id
        const created = await createSellerUser(container, {
          email: "roles@test.com",
          name: "Roles Store",
        })
        seller = created.seller
        member = created.member
        headers = created.headers
      })

      describe("on the vendor API", () => {
        it("never restricts the owner, whatever role the seat carries", async () => {
          await seat(SellerRole.SUPPORT, true)

          await expect(statusOf(api.get("/vendor/payouts", headers))).resolves.toBe(200)
          await expect(
            statusOf(api.post("/vendor/product-tags", { value: "owner" }, headers))
          ).resolves.not.toBe(403)
        })

        it("holds a member to their role", async () => {
          await seat(SellerRole.SUPPORT)

          await expect(statusOf(api.get("/vendor/orders", headers))).resolves.toBe(200)

          const write = await api
            .post("/vendor/products", { title: "Not mine to make" }, headers)
            .catch((e: any) => e.response)
          expect(write.status).toBe(403)
          expect(write.data).toEqual(
            expect.objectContaining({
              code: "MISSING_PERMISSION",
              permission: "products",
              right: "edit",
            })
          )

          await expect(statusOf(api.get("/vendor/payouts", headers))).resolves.toBe(403)
        })

        it("keeps inventory management away from payouts", async () => {
          await seat(SellerRole.INVENTORY_MANAGEMENT)

          await expect(statusOf(api.get("/vendor/products", headers))).resolves.toBe(200)
          await expect(statusOf(api.get("/vendor/payouts", headers))).resolves.toBe(403)
        })

        it("refuses a member who has no role", async () => {
          await seat(null)

          await expect(statusOf(api.get("/vendor/products", headers))).resolves.toBe(403)
          await expect(statusOf(api.get("/vendor/orders", headers))).resolves.toBe(403)
        })

        it("tells the panel what the member holds", async () => {
          await seat(SellerRole.ACCOUNTING)

          const me = await api.get("/vendor/members/me?fields=+permissions", headers)
          const permissions = me.data.seller_member.permissions

          expect(permissions).toEqual(
            expect.objectContaining({
              seller_payment_details: "edit",
              payouts: "view",
              orders: "view",
            })
          )
          expect(permissions.products).toBeUndefined()
        })
      })

      describe("on the admin API", () => {
        it("refuses an admin with no role instead of promoting it", async () => {
          const userModule: any = container.resolve(Modules.USER)
          const user = await userModule.createUsers({ email: "noroles@test.com" })
          const { jwtSecret, jwtOptions } = container.resolve(
            ContainerRegistrationKeys.CONFIG_MODULE
          ).projectConfig.http
          const token = jwt.sign(
            {
              actor_id: user.id,
              actor_type: "user",
              auth_identity_id: `test_ai_${user.id}`,
            },
            jwtSecret as string,
            { expiresIn: "1d", ...(jwtOptions ?? {}) }
          )
          const noRole = { headers: { authorization: `Bearer ${token}` } }

          await expect(statusOf(api.get("/admin/sellers", noRole))).resolves.toBe(403)
          await expect(statusOf(api.get("/admin/orders", noRole))).resolves.toBe(403)
        })

        it("limits an admin to what the role grants", async () => {
          const reader = await createRestrictedAdmin(container, "reader@test.com", {
            sellers: "view",
          })

          await expect(statusOf(api.get("/admin/sellers", reader))).resolves.toBe(200)
          await expect(statusOf(api.get("/admin/products", reader))).resolves.toBe(403)
          await expect(
            statusOf(api.post(`/admin/sellers/${seller.id}/suspend`, {}, reader))
          ).resolves.toBe(403)
        })

        it("opens everything to the super admin", async () => {
          await expect(statusOf(api.get("/admin/sellers", adminHeaders))).resolves.toBe(200)
          await expect(statusOf(api.get("/admin/orders", adminHeaders))).resolves.toBe(200)
        })

        // A login copies the stored roles into the token, which then lives for
        // days: the copy must not outlive the stored value.
        it("stops honouring a role taken off the identity, on the same token", async () => {
          await expect(statusOf(api.get("/admin/sellers", adminHeaders))).resolves.toBe(200)

          const auth: any = container.resolve(Modules.AUTH)
          const { app_metadata } = await auth.retrieveAuthIdentity(adminAuthIdentityId)
          await auth.updateAuthIdentities({
            id: adminAuthIdentityId,
            app_metadata: { ...app_metadata, roles: [] },
          })
          await expect(statusOf(api.get("/admin/sellers", adminHeaders))).resolves.toBe(403)

          await auth.updateAuthIdentities({
            id: adminAuthIdentityId,
            app_metadata: { user_id: app_metadata.user_id },
          })
          await expect(statusOf(api.get("/admin/sellers", adminHeaders))).resolves.toBe(403)
        })

        // Removing a user keeps its auth identity whenever the identity
        // carries anything besides the user id, and the stored roles are such
        // a thing: they must not go on answering for the user that is gone.
        it("refuses a removed admin's token", async () => {
          const removed = { headers: {} as Record<string, string> }
          const { user } = await createAdminUser(dbConnection, removed, container, {
            email: "removed@test.com",
          })
          await expect(statusOf(api.get("/admin/sellers", removed))).resolves.toBe(200)

          await expect(
            statusOf(api.delete(`/admin/users/${user.id}`, adminHeaders))
          ).resolves.toBe(200)

          await expect(statusOf(api.get("/admin/sellers", removed))).resolves.toBe(403)
        })
      })
    })
  },
})
