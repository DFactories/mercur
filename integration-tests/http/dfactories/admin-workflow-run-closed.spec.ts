import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { adminHeaders, createAdminUser } from "../../helpers/create-admin-user"

jest.setTimeout(60000)

type Reply = { status: number; data: Record<string, unknown> }

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    // A run takes any registered workflow with any input, past every rule the
    // routes enforce, so not even the super admin may start one.
    describe("Admin workflow executions: no workflow runs and no step completes through the API", () => {
      const post = (url: string, body: object): Promise<Reply> =>
        api.post(url, body, adminHeaders).catch((e: { response: Reply }) => e.response)

      beforeEach(async () => {
        await createAdminUser(dbConnection, adminHeaders, getContainer())
      })

      it("refuses a run and a step result, and runs nothing", async () => {
        const run = await post(`/admin/workflows-executions/create-customer-groups/run`, {
          input: { customersData: [{ name: "Made by a workflow run" }] },
        })
        expect(run.status).toEqual(403)
        const groups = await api.get(`/admin/customer-groups`, adminHeaders)
        expect(groups.data.customer_groups).toEqual([])

        for (const outcome of ["success", "failure"]) {
          const step = await post(
            `/admin/workflows-executions/create-customer-groups/steps/${outcome}`,
            { transaction_id: "wf-closed-transaction", step_id: "create-customer-groups" }
          )
          expect(step.status).toEqual(403)
        }
      })

      it("still lists workflow executions", async () => {
        const list = await api.get(`/admin/workflows-executions`, adminHeaders)
        expect(list.status).toEqual(200)
        expect(Array.isArray(list.data.workflow_executions)).toBe(true)
      })
    })
  },
})
