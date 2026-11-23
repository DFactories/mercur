import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

import {
  adminHeaders,
  createAdminUser,
} from "../../helpers/create-admin-user"

/**
 * REGRESSION: an order with no order group opened as the 404 screen in the
 * admin panel.
 *
 * The order page's sidebar lists the other orders of the same checkout through
 * `GET /admin/orders/:id/order-group`. For an order that never had a group
 * (older than order groups, or made from a draft order) the route answered
 * 404, the section rethrows whatever its request fails with, and the route's
 * error boundary showed "not found" in place of an order whose six other
 * requests had all answered 200.
 */

jest.setTimeout(120000)

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Admin - an order without an order group", () => {
      let container: MedusaContainer

      beforeEach(async () => {
        container = getContainer()
        await createAdminUser(dbConnection, adminHeaders, container)
      })

      it("answers that there is no group instead of 404", async () => {
        const order = await container.resolve(Modules.ORDER).createOrders({
          currency_code: "usd",
          email: "no-group@test.com",
        })

        const detail = await api.get(`/admin/orders/${order.id}`, adminHeaders)
        expect(detail.status).toEqual(200)

        const group = await api
          .get(`/admin/orders/${order.id}/order-group`, adminHeaders)
          .catch((e: { response: unknown }) => e.response)

        expect(group.status).toEqual(200)
        expect(group.data).toEqual({ order_group: null })
      })
    })
  },
})
