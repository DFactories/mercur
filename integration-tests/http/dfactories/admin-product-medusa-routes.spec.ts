import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { IUserModuleService, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import jwt from "jsonwebtoken"

import { adminHeaders, createAdminUser } from "../../helpers/create-admin-user"

/**
 * REGRESSION — Medusa's admin product routes the fork never re-declared.
 *
 * `utils/disable-medusa-middlewares.ts` empties Medusa's admin product
 * middlewares, and a route file cannot be unregistered, so Medusa's handlers
 * for these routes kept answering with no validator in front of them: mostly
 * a 500, and `DELETE …/inventory-items/:inventory_item_id` unlinked the
 * inventory item before failing (found in the supply-store pilot,
 * 2026-12-13). Each route is now either given its middleware back or closed.
 */

jest.setTimeout(120000)

type RbacService = {
  createRbacRoles(data: { name: string }): Promise<{ id: string }>
  listRbacPolicies(
    filters: Record<string, unknown>
  ): Promise<{ id: string; resource: string; operation: string }[]>
  createRbacRolePolicies(data: {
    role_id: string
    policy_id: string
  }): Promise<unknown>
}

type Answer = { status?: number; data?: { type?: string; message?: string } }

const answerOf = (call: () => Promise<Answer>): Promise<Answer> =>
  call()
    .then((r) => ({ status: r.status, data: r.data }))
    .catch((e: { response?: Answer }) => ({
      status: e.response?.status,
      data: e.response?.data,
    }))

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Admin - Medusa product routes the fork does not re-declare", () => {
      let appContainer: MedusaContainer
      let productId: string
      let imageId: string
      let variantIds: string[]
      let inventoryItemId: string

      const linkedInventory = async () => {
        const query = appContainer.resolve(ContainerRegistrationKeys.QUERY)
        const { data } = await query.graph({
          entity: "variant",
          fields: [
            "inventory_items.inventory_item_id",
            "inventory_items.required_quantity",
          ],
          filters: { id: variantIds[0] },
        })
        const [variant] = data as {
          inventory_items: { inventory_item_id: string; required_quantity: number }[]
        }[]
        return variant.inventory_items.filter(
          (link) => link.inventory_item_id === inventoryItemId
        )
      }

      beforeEach(async () => {
        appContainer = getContainer()
        await createAdminUser(dbConnection, adminHeaders, appContainer)

        const { result } = await createProductsWorkflow(appContainer).run({
          input: {
            products: [
              {
                title: "Routes",
                status: "published" as const,
                images: [{ url: "https://example.test/routes.png" }],
                options: [{ title: "Size", values: ["One", "Two"] }],
                variants: [
                  { title: "One", options: { Size: "One" } },
                  { title: "Two", options: { Size: "Two" } },
                ],
              },
            ],
          },
        })
        productId = result[0].id
        const { data } = await appContainer
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({
            entity: "product",
            fields: ["images.id", "variants.id"],
            filters: { id: productId },
          })
        const [product] = data as {
          images: { id: string }[]
          variants: { id: string }[]
        }[]
        imageId = product.images[0].id
        variantIds = product.variants.map((v) => v.id)

        const [item] = await appContainer
          .resolve(Modules.INVENTORY)
          .createInventoryItems([{ sku: "ROUTES-1" }])
        inventoryItemId = item.id
        await appContainer.resolve(ContainerRegistrationKeys.LINK).create({
          [Modules.PRODUCT]: { variant_id: variantIds[0] },
          [Modules.INVENTORY]: { inventory_item_id: inventoryItemId },
          data: { required_quantity: 1 },
        })
      })

      it("lists a product's options to an admin who can read products", async () => {
        const users = appContainer.resolve<IUserModuleService>(Modules.USER)
        const rbac = appContainer.resolve<RbacService>("rbac")
        const user = await users.createUsers({ email: "option-reader@test.com" })
        const role = await rbac.createRbacRoles({ name: "Option reader" })
        const read = (await rbac.listRbacPolicies({})).find(
          (p) => p.resource === "product" && p.operation === "read"
        )
        expect(read).toBeDefined()
        await rbac.createRbacRolePolicies({ role_id: role.id, policy_id: read!.id })
        const { jwtSecret, jwtOptions } = appContainer.resolve(
          ContainerRegistrationKeys.CONFIG_MODULE
        ).projectConfig.http
        const reader = {
          headers: {
            authorization: `Bearer ${jwt.sign(
              {
                actor_id: user.id,
                actor_type: "user",
                auth_identity_id: `test_ai_${user.id}`,
                app_metadata: { roles: [role.id] },
              },
              jwtSecret as string,
              { expiresIn: "1d", ...(jwtOptions ?? {}) }
            )}`,
          },
        }

        const response = await api.get(
          `/admin/products/${productId}/options?fields=title,*values`,
          reader
        )

        expect(response.status).toEqual(200)
        expect(response.data.count).toEqual(1)
        expect(response.data.product_options).toEqual([
          expect.objectContaining({
            title: "Size",
            values: expect.arrayContaining([
              expect.objectContaining({ value: "One" }),
              expect.objectContaining({ value: "Two" }),
            ]),
          }),
        ])

        const invalid = await answerOf(() =>
          api.get(`/admin/products/${productId}/options?limit=many`, reader)
        )
        expect(invalid.status).toEqual(400)
      })

      it("closes the option batch: options follow the variant-axis attributes", async () => {
        const answer = await answerOf(() =>
          api.post(
            `/admin/products/${productId}/options/batch`,
            { add: [{ title: "Color", values: ["Red"] }] },
            adminHeaders
          )
        )

        expect(answer.status).toEqual(404)
        expect(answer.data).toEqual({
          type: "not_found",
          message: expect.stringContaining("/attributes/batch"),
        })
        const { data } = await appContainer
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({
            entity: "product",
            fields: ["options.title"],
            filters: { id: productId },
          })
        expect((data[0] as { options: { title: string }[] }).options).toEqual([
          { title: "Size" },
        ])
      })

      it("closes both image batches", async () => {
        for (const url of [
          `/admin/products/${productId}/images/${imageId}/variants/batch`,
          `/admin/products/${productId}/variants/${variantIds[0]}/images/batch`,
        ]) {
          const answer = await answerOf(() =>
            api.post(
              url,
              { add: url.includes("/images/batch") ? [imageId] : [variantIds[0]] },
              adminHeaders
            )
          )
          expect([url, answer.status, answer.data?.type]).toEqual([
            url,
            404,
            "not_found",
          ])
        }
      })

      it("closes the variant inventory-item routes and leaves the link alone", async () => {
        const base = `/admin/products/${productId}/variants`
        const calls: [string, () => Promise<Answer>][] = [
          [
            "delete",
            () =>
              api.delete(
                `${base}/${variantIds[0]}/inventory-items/${inventoryItemId}`,
                adminHeaders
              ),
          ],
          [
            "create",
            () =>
              api.post(
                `${base}/${variantIds[1]}/inventory-items`,
                { inventory_item_id: inventoryItemId, required_quantity: 2 },
                adminHeaders
              ),
          ],
          [
            "update",
            () =>
              api.post(
                `${base}/${variantIds[0]}/inventory-items/${inventoryItemId}`,
                { required_quantity: 5 },
                adminHeaders
              ),
          ],
          [
            "batch",
            () =>
              api.post(
                `${base}/inventory-items/batch`,
                {
                  delete: [
                    { variant_id: variantIds[0], inventory_item_id: inventoryItemId },
                  ],
                },
                adminHeaders
              ),
          ],
        ]

        for (const [name, call] of calls) {
          const answer = await answerOf(call)
          expect([name, await linkedInventory()]).toEqual([
            name,
            [expect.objectContaining({ required_quantity: 1 })],
          ])
          expect([name, answer.status, answer.data?.type]).toEqual([
            name,
            404,
            "not_found",
          ])
        }
      })

      it("closes Medusa's CSV import and export", async () => {
        for (const url of [
          "/admin/products/import",
          "/admin/products/import/tx_missing/confirm",
          "/admin/products/imports",
          "/admin/products/imports/tx_missing/confirm",
          "/admin/products/export",
        ]) {
          const answer = await answerOf(() => api.post(url, {}, adminHeaders))
          expect([url, answer.status, answer.data]).toEqual([
            url,
            404,
            { type: "not_found", message: expect.stringContaining("CSV") },
          ])
        }
      })

      it("keeps the neighbouring variant routes the fork declares", async () => {
        const base = `/admin/products/${productId}/variants`

        expect((await api.get(base, adminHeaders)).status).toEqual(200)
        const updated = await api.post(
          `${base}/${variantIds[0]}`,
          { title: "One, renamed" },
          adminHeaders
        )
        expect(updated.status).toEqual(200)
      })
    })
  },
})
