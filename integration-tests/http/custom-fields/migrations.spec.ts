import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { MercurModules } from "@mercurjs/types"

jest.setTimeout(60000)

/**
 * The custom fields tables follow medusa-config.ts. The module's loader created
 * them only when the command line said `db:migrate`, which the test runner's
 * migration never does, so under test every route reading them answered 500.
 */
medusaIntegrationTestRunner({
    testSuite: ({ getContainer }) => {
        describe("Custom fields tables", () => {
            it("exist after the test runner's migration, as after medusa db:migrate", async () => {
                const container = getContainer()
                const collection = await container
                    .resolve(Modules.PRODUCT)
                    .createProductCollections({ title: "Seasonal" })
                const customFields: any = container.resolve(
                    MercurModules.CUSTOM_FIELDS
                )

                await customFields.upsert("product_collection", {
                    id: collection.id,
                    request_status: "pending",
                })

                const {
                    data: [read],
                } = await container
                    .resolve(ContainerRegistrationKeys.QUERY)
                    .graph({
                        entity: "product_collection",
                        fields: ["id", "custom_fields.request_status"],
                        filters: { id: collection.id },
                    })

                expect(read.custom_fields.request_status).toEqual("pending")
            })
        })
    },
})
