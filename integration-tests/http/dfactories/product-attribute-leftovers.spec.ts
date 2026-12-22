import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { AttributeType, MercurModules } from "@mercurjs/types"

import {
  createProductAttributesWorkflow,
  createProductsWorkflow,
} from "@mercurjs/core/workflows"

import { adminHeaders, createAdminUser } from "../../helpers/create-admin-user"

/**
 * REGRESSION — attribute rows a product owned outlived it (supply-store pilot,
 * 2026-12-13).
 *
 * Deleting a product soft-deleted its pivot links and left live: its
 * product-scoped attributes with their values, and the value row a global
 * TEXT/UNIT attribute creates for each product. Taking a global TEXT/UNIT
 * attribute off a product left that value row too. Shared values (select
 * choices, the seeded toggle values) belong to the attribute and must stay.
 */

jest.setTimeout(180000)

type Row = { id: string }

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Product attribute rows a product owns", () => {
      let container: MedusaContainer

      const query = () => container.resolve(ContainerRegistrationKeys.QUERY)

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
          value: (name: string) => attr.values.find((v) => v.name === name)!.id,
        }
      }

      const createProduct = async (title: string, sku?: string) => {
        const { result } = await createProductsWorkflow(container).run({
          input: {
            products: [
              {
                title,
                status: "published",
                ...(sku ? { variants: [{ title: "One", sku }] } : {}),
              },
            ],
            created_by: "admin_user",
          },
        })
        return (result as Row[])[0].id
      }

      const addAttributes = (productId: string, body: Record<string, unknown>) =>
        api.post(`/admin/products/${productId}/attributes/batch`, body, adminHeaders)

      const live = async (entity: string, ids: string[]) => {
        if (!ids.length) {
          return []
        }
        const { data } = await query().graph({ entity, fields: ["id"], filters: { id: ids } })
        return (data as Row[]).map((r) => r.id).sort()
      }

      /** A product carrying one of every kind of attribute row. */
      const productWithEveryKind = async () => {
        const capacity = await createAttr("Capacity", AttributeType.UNIT)
        const material = await createAttr("Material", AttributeType.SINGLE_SELECT, ["Cotton", "Wool"])
        const waterproof = await createAttr("Waterproof", AttributeType.TOGGLE)
        const productId = await createProduct("Cup")

        const res = await addAttributes(productId, {
          add: [
            { id: capacity.id, value: "500" },
            { id: material.id, value_ids: [material.value("Cotton")] },
            { id: waterproof.id, value: true },
            { title: "Lid", type: "text", value: "screw" },
            { title: "Size", values: ["S", "M"], is_variant_axis: true },
          ],
        })
        expect(res.status).toEqual(200)

        const { data } = await query().graph({
          entity: "product",
          fields: [
            "product_attribute_values.id",
            "product_attribute_values.attribute.id",
            "scoped_attributes.id",
            "scoped_attributes.product_option_id",
            "scoped_attributes.values.id",
          ],
          filters: { id: productId },
        })
        const product = data[0] as {
          product_attribute_values: { id: string; attribute: Row }[]
          scoped_attributes: { id: string; product_option_id: string | null; values: Row[] }[]
        }
        const valueOf = (attributeId: string) =>
          product.product_attribute_values
            .filter((v) => v.attribute.id === attributeId)
            .map((v) => v.id)

        expect(product.scoped_attributes).toHaveLength(2)
        return {
          productId,
          globals: [capacity.id, material.id, waterproof.id],
          perProductValues: valueOf(capacity.id),
          sharedValues: [...valueOf(material.id), ...valueOf(waterproof.id)],
          scoped: product.scoped_attributes.map((a) => a.id),
          scopedValues: product.scoped_attributes.flatMap((a) => a.values.map((v) => v.id)),
          scopedOptions: product.scoped_attributes
            .map((a) => a.product_option_id)
            .filter((id): id is string => !!id),
        }
      }

      const expectOnlySharedRowsLeft = async (
        rows: Awaited<ReturnType<typeof productWithEveryKind>>
      ) => {
        expect(rows.perProductValues).toHaveLength(1)
        expect(rows.sharedValues).toHaveLength(2)
        expect(rows.scopedOptions).toHaveLength(1)

        expect(await live("product_attribute", rows.scoped)).toEqual([])
        expect(await live("product_attribute_value", rows.scopedValues)).toEqual([])
        expect(await live("product_attribute_value", rows.perProductValues)).toEqual([])
        expect(await live("product_option", rows.scopedOptions)).toEqual([])

        expect(await live("product_attribute", rows.globals)).toEqual([...rows.globals].sort())
        expect(await live("product_attribute_value", rows.sharedValues)).toEqual(
          [...rows.sharedValues].sort()
        )
      }

      const unlinkedDefaults = async () => {
        const { data } = await query().graph({
          entity: "product_option",
          fields: ["id", "products.id"],
          filters: { title: "__default__" },
        })
        return (data as { id: string; products?: Row[] | null }[])
          .filter((o) => !(o.products ?? []).length)
          .map((o) => o.id)
      }

      beforeEach(async () => {
        container = getContainer()
        await createAdminUser(dbConnection, adminHeaders, container)
      })

      it("DELETE /admin/products/:id takes the product's own attribute rows with it", async () => {
        const rows = await productWithEveryKind()

        const res = await api.delete(`/admin/products/${rows.productId}`, adminHeaders)
        expect(res.status).toEqual(200)

        await expectOnlySharedRowsLeft(rows)
      })

      it("a batch delete takes the product's own attribute rows with it", async () => {
        const rows = await productWithEveryKind()

        const res = await api.post(
          `/admin/products/batch`,
          { delete: [rows.productId] },
          adminHeaders
        )
        expect(res.status).toEqual(200)

        await expectOnlySharedRowsLeft(rows)
      })

      it("keeps a product's own attribute while a product that lives on carries its value", async () => {
        const rows = await productWithEveryKind()
        const survivorId = await createProduct("Mug")
        const { data } = await query().graph({
          entity: "product_attribute_value",
          fields: ["id", "attribute_id"],
          filters: { attribute_id: rows.scoped, name: "screw" },
        })
        const [lid] = data as { id: string; attribute_id: string }[]
        // Only older rows hold such a link, so it is made directly.
        await container.resolve(ContainerRegistrationKeys.LINK).create({
          [Modules.PRODUCT]: { product_id: survivorId },
          [MercurModules.PRODUCT_ATTRIBUTE]: {
            product_attribute_value_id: lid.id,
          },
        })

        const res = await api.delete(`/admin/products/${rows.productId}`, adminHeaders)
        expect(res.status).toEqual(200)

        expect(await live("product_attribute", rows.scoped)).toEqual([lid.attribute_id])
        expect(
          await live("product_attribute_value", [lid.id, ...rows.scopedValues])
        ).toEqual([lid.id])
        const { data: survivors } = await query().graph({
          entity: "product",
          fields: ["product_attribute_values.id"],
          filters: { id: survivorId },
        })
        expect(survivors[0].product_attribute_values).toEqual([
          expect.objectContaining({ id: lid.id }),
        ])
      })

      it("taking a global unit attribute off a product deletes the product's value", async () => {
        const rows = await productWithEveryKind()
        const [capacityId, materialId] = rows.globals

        const res = await addAttributes(rows.productId, { remove: [capacityId, materialId] })
        expect(res.status).toEqual(200)

        expect(await live("product_attribute_value", rows.perProductValues)).toEqual([])
        expect(await live("product_attribute_value", rows.sharedValues)).toEqual(
          [...rows.sharedValues].sort()
        )
      })

      it("a product create that fails after the product row exists leaves no __default__ option", async () => {
        await createProduct("First", "DUP-SKU-1")
        const before = await unlinkedDefaults()

        await expect(createProduct("Second", "DUP-SKU-1")).rejects.toBeTruthy()

        expect(await unlinkedDefaults()).toEqual(before)
      })

      it("creating an axis product leaves no __default__ option", async () => {
        const size = await createAttr("Size", AttributeType.MULTI_SELECT, ["S", "M"], true)
        const before = await unlinkedDefaults()

        await createProductsWorkflow(container).run({
          input: {
            products: [
              {
                title: "Shirt",
                status: "published",
                attributes: [{ id: size.id, value_ids: [size.value("S"), size.value("M")] }],
                variants: [
                  { title: "S", options: { Size: "S" } },
                  { title: "M", options: { Size: "M" } },
                ],
              },
            ],
            created_by: "admin_user",
          },
        })

        expect(await unlinkedDefaults()).toEqual(before)
      })

      it("adding, removing and re-adding an axis leaves no __default__ option", async () => {
        const size = await createAttr("Size", AttributeType.MULTI_SELECT, ["S", "M"], true)
        const productId = await createProduct("Bottle", "AXIS-CYCLE-1")
        const before = await unlinkedDefaults()

        const axis = { id: size.id, value_ids: [size.value("S")] }
        expect((await addAttributes(productId, { add: [axis] })).status).toEqual(200)
        expect((await addAttributes(productId, { remove: [size.id] })).status).toEqual(200)
        expect((await addAttributes(productId, { add: [axis] })).status).toEqual(200)

        expect(await unlinkedDefaults()).toEqual(before)
      })
    })
  },
})
