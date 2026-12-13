import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { IUserModuleService, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import jwt from "jsonwebtoken"

import { adminHeaders, createAdminUser } from "../../helpers/create-admin-user"
import { createSellerUser } from "../../helpers/create-seller-user"

/**
 * REGRESSION — a batch route is an update by its URL, whatever its body does.
 *
 * The admin guard reads `POST /admin/<resource>/*` as `update`. The product
 * batch's `delete` list removed products for an admin who holds no
 * `product:delete`, and the offer batch, which only creates, was open to an
 * admin without `offer:create` (found in the supply-store pilot, 2026-12-13).
 * The variant batch's `delete` list asks for `product:delete` the same way.
 */

jest.setTimeout(120000)

type RbacService = {
  createRbacRoles(data: { name: string }): Promise<{ id: string }>
  listRbacPolicies(
    filters: Record<string, unknown>
  ): Promise<{ id: string; resource: string; operation: string }[]>
  createRbacRolePolicies(data: { role_id: string; policy_id: string }): Promise<unknown>
}

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Admin - batch routes ask for what their body does", () => {
      let appContainer: MedusaContainer
      let productIds: string[]
      let sellerId: string

      const restrictedAdmin = async (email: string, keys: string[]) => {
        const users = appContainer.resolve<IUserModuleService>(Modules.USER)
        const rbac = appContainer.resolve<RbacService>("rbac")
        const user = await users.createUsers({ email })
        const role = await rbac.createRbacRoles({ name: `Role ${email}` })
        const policies = await rbac.listRbacPolicies({})
        for (const key of keys) {
          const [resource, operation] = key.split(":")
          const policy = policies.find(
            (p) => p.resource === resource && p.operation === operation
          )
          expect(policy).toBeDefined()
          await rbac.createRbacRolePolicies({
            role_id: role.id,
            policy_id: policy!.id,
          })
        }
        const { jwtSecret, jwtOptions } = appContainer.resolve(
          ContainerRegistrationKeys.CONFIG_MODULE
        ).projectConfig.http
        const token = jwt.sign(
          {
            actor_id: user.id,
            actor_type: "user",
            auth_identity_id: `test_ai_${user.id}`,
            app_metadata: { roles: [role.id] },
          },
          jwtSecret as string,
          { expiresIn: "1d", ...(jwtOptions ?? {}) }
        )
        return { headers: { authorization: `Bearer ${token}` } }
      }

      const statusOf = (call: () => Promise<{ status: number }>) =>
        call()
          .then((r) => r.status)
          .catch((e: { response?: { status: number } }) => e.response?.status)

      beforeEach(async () => {
        appContainer = getContainer()
        await createAdminUser(dbConnection, adminHeaders, appContainer)
        const { seller } = await createSellerUser(appContainer, {
          email: "batch-guard@test.com",
          name: "Batch Guard Store",
        })
        sellerId = (seller as { id: string }).id

        const { result } = await createProductsWorkflow(appContainer).run({
          input: {
            products: ["First", "Second"].map((title) => ({
              title,
              status: "published" as const,
              options: [{ title: "Size", values: ["One"] }],
              variants: [{ title: "One", options: { Size: "One" } }],
            })),
          },
        })
        productIds = result.map((p) => p.id)
      })

      it("needs product:delete to delete through the product batch", async () => {
        const editor = await restrictedAdmin("product-editor@test.com", [
          "product:read",
          "product:update",
        ])

        expect(
          await statusOf(() =>
            api.post(`/admin/products/batch`, { delete: [productIds[0]] }, editor)
          )
        ).toEqual(403)
        expect(
          await statusOf(() => api.get(`/admin/products/${productIds[0]}`, adminHeaders))
        ).toEqual(200)

        expect(
          await statusOf(() =>
            api.post(
              `/admin/products/batch`,
              { update: [{ id: productIds[1], subtitle: "edited" }] },
              editor
            )
          )
        ).toEqual(200)

        const remover = await restrictedAdmin("product-remover@test.com", [
          "product:read",
          "product:update",
          "product:delete",
        ])
        expect(
          await statusOf(() =>
            api.post(`/admin/products/batch`, { delete: [productIds[0]] }, remover)
          )
        ).toEqual(200)
        expect(
          await statusOf(() => api.get(`/admin/products/${productIds[0]}`, adminHeaders))
        ).toEqual(404)
      })

      it("needs product:delete to delete through the variant batch", async () => {
        const query = appContainer.resolve(ContainerRegistrationKeys.QUERY)
        const liveVariantIds = async () =>
          (
            (
              await query.graph({
                entity: "variant",
                fields: ["id"],
                filters: { product_id: productIds[0] },
              })
            ).data as { id: string }[]
          ).map((v) => v.id)
        const [variantId] = await liveVariantIds()
        const batchDelete = (headers: { headers: Record<string, string> }) =>
          statusOf(() =>
            api.post(
              `/admin/products/${productIds[0]}/variants/batch`,
              { delete: [variantId] },
              headers
            )
          )

        const editor = await restrictedAdmin("variant-editor@test.com", [
          "product:read",
          "product:update",
        ])
        expect(await batchDelete(editor)).toEqual(403)
        expect(await liveVariantIds()).toEqual([variantId])

        const remover = await restrictedAdmin("variant-remover@test.com", [
          "product:read",
          "product:update",
          "product:delete",
        ])
        expect(await batchDelete(remover)).toEqual(200)
        expect(await liveVariantIds()).toEqual([])
      })

      it("needs offer:create to create through the offer batch", async () => {
        const body = {
          seller_id: sellerId,
          offers: [
            {
              sku: "BATCH-GUARD-1",
              variant_id: "variant_missing",
              shipping_profile_id: "sp_missing",
              prices: [{ currency_code: "usd", amount: 10 }],
              inventory_items: [{ required_quantity: 1 }],
            },
          ],
        }

        const editor = await restrictedAdmin("offer-editor@test.com", [
          "offer:read",
          "offer:update",
        ])
        expect(
          await statusOf(() => api.post(`/admin/offers/batch`, body, editor))
        ).toEqual(403)

        const creator = await restrictedAdmin("offer-creator@test.com", [
          "offer:read",
          "offer:update",
          "offer:create",
        ])
        expect(
          await statusOf(() => api.post(`/admin/offers/batch`, body, creator))
        ).not.toEqual(403)
      })
    })
  },
})
