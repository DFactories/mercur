import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { MedusaContainer } from "@medusajs/framework/types"
import {
  createStep,
  createWorkflow,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { AttributeType } from "@mercurjs/types"

import {
  createProductAttributesWorkflow,
  createProductsWorkflow,
  updateProductAttributesOnProductWorkflow,
  type UpdateProductAttributesOnProductWorkflowInput,
} from "@mercurjs/core/workflows"

import { adminHeaders, createAdminUser } from "../../helpers/create-admin-user"

/**
 * REGRESSION — an attribute save that failed kept the link changes it had
 * already made (production, 2026-10-15: a refused vendor save rolled back the
 * values it had created, left their links live, and the product pages 500'd).
 *
 * The link steps were renamed inside when(), and before Medusa 2.22.7 such a
 * step rolls back with no input (medusajs/medusa#17162), so none of them was
 * undone. The scoped-axis link steps have nothing after them that fails in
 * normal use, so their case forces a failure after the update.
 */

jest.setTimeout(180000)

type Raw = {
  raw: <T>(sql: string, bindings: string[]) => Promise<{ rows: T[] }>
}

const failAfterUpdateStep = createStep("test-fail-after-attribute-update", async () => {
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "fails after the update")
})

const updateThenFailWorkflow = createWorkflow(
  "test-update-attributes-then-fail",
  (input: UpdateProductAttributesOnProductWorkflowInput) => {
    updateProductAttributesOnProductWorkflow.runAsStep({ input })
    failAfterUpdateStep()
    return new WorkflowResponse(void 0)
  }
)

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("An attribute save that fails", () => {
      let container: MedusaContainer

      const query = () => container.resolve(ContainerRegistrationKeys.QUERY)

      /** Value ids of the product's live links, read from the pivot so a link to a deleted value shows. */
      const liveLinks = async (productId: string) =>
        (
          await container
            .resolve<Raw>(ContainerRegistrationKeys.PG_CONNECTION)
            .raw<{ value_id: string }>(
              `select product_attribute_value_id as value_id from product_attribute_value_link
                where product_id = ? and deleted_at is null order by 1`,
              [productId]
            )
        ).rows.map((r) => r.value_id)

      const createAttr = async (
        name: string,
        type: AttributeType,
        values: string[] = [],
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
        const { data } = await query().graph({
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

      const batch = (productId: string, body: Record<string, unknown>) =>
        api
          .post(`/admin/products/${productId}/attributes/batch`, body, adminHeaders)
          .catch((e) => e.response)

      /** A one-variant product with a product-scoped axis «Pack» (P1, P2); the variant takes P1. */
      const productWithPack = async (add: Record<string, unknown>[] = []) => {
        const { result } = await createProductsWorkflow(container).run({
          input: {
            products: [{ title: "Cup", status: "published", variants: [{ title: "One", sku: "CUP-1" }] }],
            created_by: "admin_user",
          },
        })
        const productId = (result as { id: string }[])[0].id

        const res = await batch(productId, {
          add: [...add, { title: "Pack", values: ["P1", "P2"], is_variant_axis: true }],
        })
        expect(res.status).toEqual(200)

        const { data } = await query().graph({
          entity: "product",
          fields: ["scoped_attributes.id", "scoped_attributes.values.id", "scoped_attributes.values.name"],
          filters: { id: productId },
        })
        const pack = (
          data[0] as { scoped_attributes: { id: string; values: { id: string; name: string }[] }[] }
        ).scoped_attributes[0]
        return {
          productId,
          pack: {
            id: pack.id,
            value: (label: string) => pack.values.find((v) => v.name === label)!.id,
          },
        }
      }

      beforeEach(async () => {
        container = getContainer()
        await createAdminUser(dbConnection, adminHeaders, container)
      })

      it("puts back the links its removal dismissed", async () => {
        const material = await createAttr("Material", AttributeType.SINGLE_SELECT, ["PP", "PET"])
        const { productId, pack } = await productWithPack([
          { id: material.id, value_ids: [material.value("PP")] },
        ])
        const before = await liveLinks(productId)
        expect(before).toContain(material.value("PP"))

        // The variant still uses P1, so Medusa refuses it after the removal ran.
        const res = await batch(productId, {
          remove: [material.id],
          update: [{ id: pack.id, remove: [pack.value("P1")] }],
        })
        expect(res.status).toEqual(400)

        expect(await liveLinks(productId)).toEqual(before)
      })

      it("takes back the links it wrote and puts back those it dismissed", async () => {
        const lid = await createAttr("Lid", AttributeType.TEXT)
        const waterproof = await createAttr("Waterproof", AttributeType.TOGGLE)
        const color = await createAttr("Color", AttributeType.MULTI_SELECT, ["Red", "Blue", "Green"], true)
        const { productId, pack } = await productWithPack([
          { id: waterproof.id, value: true },
          { id: color.id, value_ids: [color.value("Red"), color.value("Blue")] },
        ])
        // The variant took one of the two colors; only the other may come off.
        const { data } = await query().graph({
          entity: "product_variant",
          fields: ["options.value"],
          filters: { product_id: productId },
        })
        const taken = (data[0] as { options: { value: string }[] }).options.map((o) => o.value)
        const spare = taken.includes("Red") ? "Blue" : "Red"
        const before = await liveLinks(productId)

        // Every change below runs before the refusal of P1, which the variant still uses.
        const res = await batch(productId, {
          update: [
            { id: lid.id, value: "screw" },
            { id: waterproof.id, value: false },
            { id: color.id, add: [color.value("Green")], remove: [color.value(spare)] },
            { id: pack.id, remove: [pack.value("P1")] },
          ],
        })
        expect(res.status).toEqual(400)

        expect(await liveLinks(productId)).toEqual(before)
        const read = await api.get(`/admin/products/${productId}`, adminHeaders).catch((e) => e.response)
        expect(read.status).toEqual(200)
      })

      it("undoes the link changes of a product-scoped axis", async () => {
        const { productId, pack } = await productWithPack()
        const before = await liveLinks(productId)

        const { errors } = await updateThenFailWorkflow(container).run({
          input: {
            product_id: productId,
            update: [{ id: pack.id, add: [{ value: "P3" }], remove: [pack.value("P2")] }],
          },
          throwOnError: false,
        })
        expect(errors[0]?.error?.message).toEqual("fails after the update")

        expect(await liveLinks(productId)).toEqual(before)
      })
    })
  },
})
