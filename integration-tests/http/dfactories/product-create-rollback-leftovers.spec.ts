import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { AttributeType } from "@mercurjs/types"

import { createProductAttributesWorkflow } from "@mercurjs/core/workflows"

import { adminHeaders, createAdminUser } from "../../helpers/create-admin-user"

/**
 * REGRESSION — a product create that rolled back kept the attribute links it
 * had written (production, 2026-07-30 to 2026-10-13: 82 live
 * product_attribute_value_link rows naming 10 products that do not exist).
 *
 * Medusa undoes a create by hard-deleting the product. The link step's own
 * rollback never ran: it was renamed inside when(), and before Medusa 2.22.7 such
 * a step rolls back with no input (medusajs/medusa#17162).
 */

jest.setTimeout(180000)

type Raw = { raw: <T>(sql: string) => Promise<{ rows: T[] }> }

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("A product create that rolls back", () => {
      let container: MedusaContainer

      const linksToMissingProducts = async () =>
        (
          await container
            .resolve<Raw>(ContainerRegistrationKeys.PG_CONNECTION)
            .raw<{ id: string }>(
              `select l.id from product_attribute_value_link l
                where l.deleted_at is null
                  and not exists (select 1 from product p where p.id = l.product_id)`
            )
        ).rows

      const createAttr = async (
        name: string,
        type: AttributeType,
        values: string[],
        is_variant_axis = false
      ) => {
        const { result } = await createProductAttributesWorkflow(container).run({
          input: {
            attributes: [
              {
                name,
                type,
                is_variant_axis,
                values: values.map((value, rank) => ({ name: value, rank })),
              },
            ],
          },
        })
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "product_attribute",
          fields: ["id", "values.id", "values.name"],
          filters: { id: result[0].id },
        })
        const attr = data[0] as { id: string; values: { id: string; name: string }[] }
        return {
          id: attr.id,
          value: (label: string) => attr.values.find((v) => v.name === label)!.id,
        }
      }

      beforeEach(async () => {
        container = getContainer()
        await createAdminUser(dbConnection, adminHeaders, container)
      })

      it("leaves no attribute link to the product it rolled back", async () => {
        const size = await createAttr("Size", AttributeType.MULTI_SELECT, ["S", "M"], true)
        const material = await createAttr("Material", AttributeType.SINGLE_SELECT, ["PP", "PET"])

        const first = await api.post(
          `/admin/products`,
          { title: "First", variants: [{ title: "One", sku: "TAKEN-SKU" }] },
          adminHeaders
        )
        expect(first.status).toEqual(200)

        const second = await api
          .post(
            `/admin/products`,
            {
              title: "Second",
              attributes: [
                { id: size.id, value_ids: [size.value("S"), size.value("M")] },
                { id: material.id, value_ids: [material.value("PP")] },
              ],
              variants: [
                { title: "S", sku: "TAKEN-SKU", options: { Size: "S" } },
                { title: "M", sku: "FREE-SKU", options: { Size: "M" } },
              ],
            },
            adminHeaders
          )
          .catch((e) => e.response)
        expect(second.status).toEqual(400)

        expect(await linksToMissingProducts()).toEqual([])
      })
    })
  },
})
