import { MedusaContainer } from "@medusajs/framework/types"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  IPermissionResolver,
  PERMISSIONS_MODULE,
  PermissionMap,
} from "@mercurjs/types"
import { asValue } from "@medusajs/framework/awilix"
import { ConfigModule } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { adminHeaders, createAdminUser } from "../../../helpers/create-admin-user"
import { createSellerUser } from "../../../helpers/create-seller-user"

jest.setTimeout(90000)

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Permissions - vendor", () => {
      let container: MedusaContainer
      let headers: { headers: Record<string, string> }
      let granted: PermissionMap | null

      const resolver: IPermissionResolver = {
        resolvePermissions: async () => granted ?? {},
      }

      const modulesConfig = () => {
        const config = container.resolve<ConfigModule>(
          ContainerRegistrationKeys.CONFIG_MODULE
        )
        config.modules ??= {}
        return config.modules as Record<string, unknown>
      }

      beforeAll(() => {
        container = getContainer()
      })

      beforeEach(async () => {
        granted = null
        await createAdminUser(dbConnection, adminHeaders, container)
        const result = await createSellerUser(container, {
          email: "permissions-seller@test.com",
          name: "Permissions Store",
        })
        headers = result.headers
      })

      // Upstream removes the entry: no resolver is its default. This fork
      // registers one, so each test hands the fork's own back.
      let shipped: { entry: unknown; resolver: unknown }

      beforeEach(() => {
        shipped ??= {
          entry: modulesConfig()[PERMISSIONS_MODULE],
          resolver: container.resolve(PERMISSIONS_MODULE),
        }
      })

      afterEach(() => {
        modulesConfig()[PERMISSIONS_MODULE] = shipped.entry
        container.register(PERMISSIONS_MODULE, asValue(shipped.resolver))
      })

      const useResolver = (permissions: PermissionMap) => {
        granted = permissions
        modulesConfig()[PERMISSIONS_MODULE] = { resolve: "test-permissions" }
        container.register(PERMISSIONS_MODULE, asValue(resolver))
      }

      it("allows everything when the permissions module is not configured", async () => {
        const orders = await api.get("/vendor/orders", headers)
        const payouts = await api.get("/vendor/payouts", headers)

        expect(orders.status).toEqual(200)
        expect(payouts.status).toEqual(200)
      })

      // Upstream omits the field until a project registers a resolver. This
      // fork ships one, so the panel always learns what the member holds; the
      // helper's member is the store's owner and holds everything.
      it("answers the permissions field from the fork's own resolver", async () => {
        const response = await api.get(
          "/vendor/members/me?fields=+permissions",
          headers
        )

        expect(response.status).toEqual(200)
        expect(response.data.seller_member.id).toBeDefined()
        expect(response.data.seller_member.permissions).toEqual(
          expect.objectContaining({ orders: "manage", payouts: "edit" })
        )
      })

      it("enforces the resolved rights", async () => {
        useResolver({ orders: "view" })

        const orders = await api.get("/vendor/orders", headers)
        expect(orders.status).toEqual(200)

        const payouts = await api
          .get("/vendor/payouts", headers)
          .catch((error) => error.response)

        expect(payouts.status).toEqual(403)
        expect(payouts.data).toEqual(
          expect.objectContaining({
            code: "MISSING_PERMISSION",
            permission: "payouts",
            right: "view",
          })
        )
      })

      it("returns the permissions field when requested", async () => {
        useResolver({ orders: "edit", store: "view" })

        const withField = await api.get(
          "/vendor/members/me?fields=+permissions",
          headers
        )
        expect(withField.data.seller_member.permissions).toEqual({
          orders: "edit",
          store: "view",
        })

        const withoutField = await api.get("/vendor/members/me", headers)
        expect(withoutField.data.seller_member.permissions).toBeUndefined()
      })

      it("lists members with members:view alone", async () => {
        useResolver({ members: "view" })

        const members = await api.get(
          `/vendor/sellers/${headers.headers["x-seller-id"]}/members`,
          headers
        )

        expect(members.status).toEqual(200)
      })

      // Owner's decision for this fork: every seat uploads its own profile
      // photo here, so a seat that edits neither products nor the store is not
      // refused either. The empty body gets past every guard to the handler.
      it("accepts uploads from a seat whatever it may edit", async () => {
        for (const permissions of [
          { orders: "view" },
          { store: "edit" },
          { products: "edit" },
        ] as PermissionMap[]) {
          useResolver(permissions)

          const response = await api
            .post("/vendor/uploads", {}, headers)
            .catch((error) => error.response)

          expect(response.status).toEqual(400)
          expect(response.data.message).toEqual("No files were uploaded")
        }
      })
    })
  },
})
