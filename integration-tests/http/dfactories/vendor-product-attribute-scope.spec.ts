// Production runs the product-request queue: a published product's edits wait
// for an operator, an unpublished one's are applied as they are made.
process.env.MEDUSA_FF_PRODUCT_REQUEST = "true"

import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { AttributeType, MercurModules, ProductChangeActionType } from "@mercurjs/types"
import {
  applyProductAttributeChangeActionsWorkflow,
  createProductAttributesWorkflow,
  stageProductChangeWorkflow,
} from "@mercurjs/core/workflows"

import {
  adminHeaders,
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../helpers/create-admin-user"
import { createSellerUser } from "../../helpers/create-seller-user"

jest.setTimeout(180_000)

/**
 * A store's attribute batch on its own product reached other products' rows
 * (core .44; upstream fixed it in c823836ee, whose
 * product-attribute-batch-ownership.spec.ts this extends).
 *
 * - A ref's `value_ids` linked any value row, so a store could take another
 *   store's text value and rename it in place with its next text edit; the
 *   other store's published page showed the new text, unreviewed.
 * - A shared axis's bare-id `add` linked any value row the same way.
 * - Another product's scoped attribute could be renamed (with its option),
 *   given value rows, given or stripped axis values, and deleted.
 *
 * Every id is public: `GET /store/products/:id` returns them all. A store
 * works through its own draft, which is edited without review.
 */
medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Vendor attribute writes reach no other product", () => {
      type Headers = { headers: Record<string, string> }
      type Value = { id: string; name: string }

      let container: MedusaContainer
      let attacker: Headers
      let victim: Headers

      beforeAll(() => {
        container = getContainer()
      })

      beforeEach(async () => {
        await createAdminUser(dbConnection, adminHeaders, container)
        attacker = (
          await createSellerUser(container, {
            email: "attr-scope-attacker@test.com",
            name: "Attr Scope Attacker",
          })
        ).headers
        victim = (
          await createSellerUser(container, {
            email: "attr-scope-victim@test.com",
            name: "Attr Scope Victim",
          })
        ).headers
      })

      const query = () => container.resolve(ContainerRegistrationKeys.QUERY)

      const globalAttribute = async (
        name: string,
        type: AttributeType,
        values: string[] = [],
        is_variant_axis = false,
      ) => {
        const { result } = await createProductAttributesWorkflow(
          container,
        ).run({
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
        return (result as { id: string }[])[0].id
      }

      const attribute = async (id: string) => {
        const { data } = await query().graph({
          entity: "product_attribute",
          fields: [
            "id",
            "name",
            "product_option_id",
            "values.id",
            "values.name",
          ],
          filters: { id },
        })
        return data[0] as
          | {
              id: string
              name: string
              product_option_id: string | null
              values: Value[]
            }
          | undefined
      }

      // An attribute read leaves a text or unit attribute's `values` empty.
      const valueNames = async (attributeId: string) => {
        const { data } = await query().graph({
          entity: "product_attribute_value",
          fields: ["name"],
          filters: { attribute_id: attributeId },
        })
        return (data as { name: string }[]).map((v) => v.name).sort()
      }

      const valueId = async (attributeId: string, name: string) =>
        (await attribute(attributeId))!.values.find((v) => v.name === name)!.id

      const option = async (id: string) => {
        const {
          data: [opt],
        } = await query().graph({
          entity: "product_option",
          fields: ["title", "values.value"],
          filters: { id },
        })
        return {
          title: opt.title as string,
          values: ((opt.values ?? []) as { value: string }[])
            .map((v) => v.value)
            .sort(),
        }
      }

      const linkedValues = async (productId: string) => {
        const {
          data: [product],
        } = await query().graph({
          entity: "product",
          fields: [
            "product_attribute_values.id",
            "product_attribute_values.name",
            "product_attribute_values.attribute.id",
          ],
          filters: { id: productId },
        })
        return (product?.product_attribute_values ?? []) as (Value & {
          attribute: { id: string }
        })[]
      }

      const linkedNames = async (productId: string, attributeId: string) =>
        (await linkedValues(productId))
          .filter((v) => v?.attribute.id === attributeId)
          .map((v) => v.name)
          .sort()

      // A link whose value row was deleted reads back as an empty entry.
      const danglingLinks = async (productId: string) => {
        const {
          data: [product],
        } = await query().graph({
          entity: "product",
          fields: ["product_attribute_values.id"],
          filters: { id: productId },
        })
        return ((product?.product_attribute_values ?? []) as unknown[]).filter(
          (v) => !v,
        ).length
      }

      const productsLinking = async (valueRowId: string) => {
        const { data } = await query().graph({
          entity: "product",
          fields: ["id", "product_attribute_values.id"],
        })
        return (
          data as { id: string; product_attribute_values?: { id: string }[] }[]
        )
          .filter((p) =>
            (p.product_attribute_values ?? []).some((v) => v.id === valueRowId),
          )
          .map((p) => p.id)
      }

      const scoped = async (productId: string, name: string) => {
        const { data } = await query().graph({
          entity: "product_attribute",
          fields: ["id", "name"],
          filters: { product_id: productId },
        })
        return (data as { id: string; name: string }[]).find(
          (a) => a.name === name,
        )!.id
      }

      const scopedNames = async (productId: string) => {
        const { data } = await query().graph({
          entity: "product_attribute",
          fields: ["name"],
          filters: { product_id: productId },
        })
        return (data as { name: string }[]).map((a) => a.name).sort()
      }

      const pendingChanges = async (productId: string) => {
        const { data } = await query().graph({
          entity: "product_change",
          fields: ["id"],
          filters: { product_id: productId, status: "pending" },
        })
        return data
      }

      type Action = { id: string; created_at: string }

      const stampsOf = (res: {
        data: { product_change: { actions: Action[] } }
      }) =>
        new Set(res.data.product_change.actions.map((a) => a.created_at)).size

      const batch = (
        productId: string,
        body: Record<string, unknown>,
        headers: Headers = attacker,
      ) =>
        api
          .post(`/vendor/products/${productId}/attributes/batch`, body, headers)
          .catch((e) => e.response)

      const createProduct = (
        headers: Headers,
        body: Record<string, unknown>,
      ) =>
        api
          .post(
            `/vendor/products`,
            { variants: [{ title: "Default" }], ...body },
            headers,
          )
          .catch((e) => e.response)

      const draft = async (title: string, body: Record<string, unknown> = {}) => {
        const res = await createProduct(attacker, {
          title,
          status: "draft",
          ...body,
        })
        expect(res.status).toBe(201)
        return res.data.product.id as string
      }

      const publish = async (
        headers: Headers,
        body: Record<string, unknown>,
      ) => {
        const res = await createProduct(headers, { status: "proposed", ...body })
        expect(res.status).toBe(201)
        const id = res.data.product.id as string
        await api.post(`/admin/products/${id}/confirm`, {}, adminHeaders)
        const {
          data: [product],
        } = await query().graph({
          entity: "product",
          fields: ["status"],
          filters: { id },
        })
        expect(product.status).toBe("published")
        return id
      }

      /**
       * The victim's published product: a global text value, a scoped text
       * attribute, a scoped axis, and a scoped attribute holding no value.
       */
      const publishVictim = async (material: string) => {
        const id = await publish(victim, {
          title: "Victim tray",
          attributes: [
            { id: material, value: "Oak" },
            { title: "Finish", type: "text", value: "Matte" },
            { title: "Size", values: ["S", "M"], is_variant_axis: true },
          ],
          variants: [
            { title: "S", options: { Size: "S" } },
            { title: "M", options: { Size: "M" } },
          ],
        })
        await applyProductAttributeChangeActionsWorkflow(container).run({
          input: {
            product_id: id,
            add: [{ title: "Notes", type: AttributeType.TEXT }],
            remove: [],
            update: [],
          },
        })
        const row = (await linkedValues(id)).find(
          (v) => v.attribute.id === material,
        )!
        expect(row.name).toBe("Oak")
        return { id, row }
      }

      /**
       * Runs `fn` on a clock that has moved at least a millisecond between any
       * two readings, as a busy server's has between two rows of one save.
       */
      const steppingClock = async <T,>(fn: () => Promise<T>): Promise<T> => {
        const RealDate = Date
        let last = 0
        function SteppingDate(...args: unknown[]) {
          if (!new.target) return RealDate()
          if (args.length) return Reflect.construct(RealDate, args)
          last = Math.max(RealDate.now(), last + 1)
          return new RealDate(last)
        }
        Object.setPrototypeOf(SteppingDate, RealDate)
        SteppingDate.prototype = RealDate.prototype
        global.Date = SteppingDate as unknown as DateConstructor
        try {
          return await fn()
        } finally {
          global.Date = RealDate
        }
      }

      const storeHeaders = async (productIds: string[]) => {
        const channel = await container
          .resolve(Modules.SALES_CHANNEL)
          .createSalesChannels({ name: "Attribute scope store" })
        const key = await generatePublishableKey(container)
        const link = container.resolve(ContainerRegistrationKeys.LINK)
        await link.create([
          {
            [Modules.API_KEY]: { publishable_key_id: key.id },
            [Modules.SALES_CHANNEL]: { sales_channel_id: channel.id },
          },
          ...productIds.map((product_id) => ({
            [Modules.PRODUCT]: { product_id },
            [Modules.SALES_CHANNEL]: { sales_channel_id: channel.id },
          })),
        ])
        return generateStoreHeaders({ publishableKey: key })
      }

      it("does not let a draft take another product's text value and rename it", async () => {
        const material = await globalAttribute("Material", AttributeType.TEXT)
        const pv = await publishVictim(material)
        const pa = await draft("Attacker draft")

        const taken = await batch(pa, {
          add: [{ id: material, value_ids: [pv.row.id] }],
        })
        const renamed = await batch(pa, {
          update: [{ id: material, value: "Defaced" }],
        })

        expect((await linkedValues(pv.id)).map((v) => v.name)).toContain("Oak")
        expect(await productsLinking(pv.row.id)).toEqual([pv.id])
        expect(taken.status).toBe(400)
        expect(renamed.status).toBe(202)
        expect(
          (await linkedValues(pa)).find((v) => v.attribute.id === material)
            ?.name,
        ).toBe("Defaced")
      })

      it("refuses the take and the rename sent in one request", async () => {
        const material = await globalAttribute("Material", AttributeType.TEXT)
        const pv = await publishVictim(material)
        const pa = await draft("Attacker draft")

        const res = await batch(pa, {
          add: [{ id: material, value_ids: [pv.row.id] }],
          update: [{ id: material, value: "Defaced" }],
        })

        expect((await linkedValues(pv.id)).map((v) => v.name)).toContain("Oak")
        expect(await productsLinking(pv.row.id)).toEqual([pv.id])
        expect(res.status).toBe(400)
      })

      it("takes a select's own values only", async () => {
        const color = await globalAttribute(
          "Color",
          AttributeType.SINGLE_SELECT,
          ["Red"],
        )
        const size = await globalAttribute(
          "Size",
          AttributeType.SINGLE_SELECT,
          ["L"],
        )
        const sizeL = await valueId(size, "L")
        const pa = await draft("Attacker select draft")

        const res = await batch(pa, {
          add: [{ id: color, value_ids: [sizeL] }],
        })

        expect((await linkedValues(pa)).map((v) => v.id)).not.toContain(sizeL)
        expect(res.status).toBe(400)
      })

      it("adds a shared axis's own values only", async () => {
        const material = await globalAttribute("Material", AttributeType.TEXT)
        const pv = await publishVictim(material)
        const colour = await globalAttribute(
          "Colour",
          AttributeType.MULTI_SELECT,
          ["Red", "Blue"],
          true,
        )
        const pa = await draft("Attacker axis draft", {
          attributes: [
            { id: colour, value_ids: [await valueId(colour, "Red")] },
          ],
          variants: [{ title: "Red", options: { Colour: "Red" } }],
        })

        const res = await batch(pa, {
          update: [{ id: colour, add: [pv.row.id] }],
        })

        expect(await productsLinking(pv.row.id)).toEqual([pv.id])
        expect(res.status).toBe(400)
      })

      it("leaves another product's scoped attributes and their option named as they were", async () => {
        const material = await globalAttribute("Material", AttributeType.TEXT)
        const pv = await publishVictim(material)
        const size = await scoped(pv.id, "Size")
        const finish = await scoped(pv.id, "Finish")
        const sizeOption = (await attribute(size))!.product_option_id!
        const pa = await draft("Attacker draft")

        const axis = await batch(pa, {
          update: [{ id: size, title: "Hijacked" }],
        })
        const text = await batch(pa, {
          update: [{ id: finish, title: "Hijacked" }],
        })

        expect((await attribute(size))!.name).toBe("Size")
        expect((await option(sizeOption)).title).toBe("Size")
        expect((await attribute(finish))!.name).toBe("Finish")
        expect(axis.status).toBe(404)
        expect(text.status).toBe(404)
      })

      it("adds no value row under another product's scoped attribute", async () => {
        const material = await globalAttribute("Material", AttributeType.TEXT)
        const pv = await publishVictim(material)
        const finish = await scoped(pv.id, "Finish")
        const pa = await draft("Attacker draft")

        const added = await batch(pa, { add: [{ id: finish, value: "x" }] })
        const updated = await batch(pa, {
          update: [{ id: finish, value: "y" }],
        })

        expect(await valueNames(finish)).toEqual(["Matte"])
        expect(added.status).toBe(404)
        expect(updated.status).toBe(404)
      })

      it("leaves another product's scoped axis with the values it had", async () => {
        const material = await globalAttribute("Material", AttributeType.TEXT)
        const pv = await publishVictim(material)
        const size = await scoped(pv.id, "Size")
        const sizeOption = (await attribute(size))!.product_option_id!
        const pa = await draft("Attacker draft")

        const added = await batch(pa, {
          update: [{ id: size, add: [{ value: "XL" }] }],
        })
        const removed = await batch(pa, {
          update: [{ id: size, remove: [await valueId(size, "S")] }],
        })

        expect((await option(sizeOption)).values).toEqual(["M", "S"])
        expect(await valueNames(size)).toEqual(["M", "S"])
        expect(added.status).toBe(404)
        expect(removed.status).toBe(404)
      })

      it("does not delete another product's scoped attribute", async () => {
        const material = await globalAttribute("Material", AttributeType.TEXT)
        const pv = await publishVictim(material)
        const notes = await scoped(pv.id, "Notes")
        const pa = await draft("Attacker draft")

        // A request staged before this fix reaches the engine unfiltered when
        // an operator approves it.
        await applyProductAttributeChangeActionsWorkflow(container).run({
          input: { product_id: pa, add: [], remove: [notes], update: [] },
        })
        expect(await attribute(notes)).toBeDefined()

        const res = await batch(pa, { remove: [notes] })
        expect(await attribute(notes)).toBeDefined()
        expect(res.status).toBe(202)
        // Staged, the removal would wait in the operator's queue for nothing.
        expect(res.data.product_change.actions).toEqual([])

        const own = await publish(attacker, { title: "Attacker published" })
        const queued = await batch(own, { remove: [notes] })
        expect(queued.status).toBe(202)
        expect(queued.data.product_change.actions).toEqual([])
      })

      it("creates no product holding another product's value row or scoped attribute", async () => {
        const material = await globalAttribute("Material", AttributeType.TEXT)
        const pv = await publishVictim(material)
        const finish = await scoped(pv.id, "Finish")

        const taken = await createProduct(attacker, {
          title: "Attacker copy",
          status: "draft",
          attributes: [{ id: material, value_ids: [pv.row.id] }],
        })
        const scopedTaken = await createProduct(attacker, {
          title: "Attacker scoped copy",
          status: "draft",
          attributes: [{ id: finish, value: "x" }],
        })

        expect(await productsLinking(pv.row.id)).toEqual([pv.id])
        expect(await valueNames(finish)).toEqual(["Matte"])
        expect(taken.status).toBe(400)
        expect(scopedTaken.status).toBe(404)
      })

      it("refuses a request on a published product when the store sends it, and one queued before this fix when the operator confirms it", async () => {
        const material = await globalAttribute("Material", AttributeType.TEXT)
        const color = await globalAttribute(
          "Color",
          AttributeType.SINGLE_SELECT,
          ["Red"],
        )
        const pv = await publishVictim(material)
        const size = await scoped(pv.id, "Size")
        const own = await publish(attacker, {
          title: "Attacker published",
          attributes: [{ id: color, value_ids: [await valueId(color, "Red")] }],
        })

        // Queued, it would hold up every other edit waiting in the request.
        const sent = await batch(own, {
          remove: [color],
          add: [{ id: material, value_ids: [pv.row.id] }],
          update: [{ id: size, title: "Hijacked" }],
        })
        expect(sent.status).toBe(400)
        expect(await pendingChanges(own)).toEqual([])

        const { result: queued } = await stageProductChangeWorkflow(
          container,
        ).run({
          input: {
            product_id: own,
            actions: [
              {
                product_id: own,
                action: ProductChangeActionType.ATTRIBUTE_REMOVE,
                details: { attribute_id: color },
              },
              {
                product_id: own,
                action: ProductChangeActionType.ATTRIBUTE_ADD,
                details: { attribute: { id: material, value_ids: [pv.row.id] } },
              },
              {
                product_id: own,
                action: ProductChangeActionType.ATTRIBUTE_UPDATE,
                details: { update: { id: size, title: "Hijacked" } },
              },
            ],
          },
        })
        expect(queued.status).toBe("pending")

        const confirmed = await api
          .post(
            `/admin/product-changes/${queued.id}/confirm`,
            {},
            adminHeaders,
          )
          .catch((e) => e.response)

        expect((await attribute(size))!.name).toBe("Size")
        expect(await productsLinking(pv.row.id)).toEqual([pv.id])
        expect(await linkedNames(own, color)).toEqual(["Red"])
        expect(confirmed.status).toBeGreaterThanOrEqual(400)
      })

      it("writes nothing of a batch it refuses, through the store's route or the operator's", async () => {
        const material = await globalAttribute("Material", AttributeType.TEXT)
        const color = await globalAttribute(
          "Color",
          AttributeType.SINGLE_SELECT,
          ["Red", "Green"],
        )
        const grade = await globalAttribute(
          "Grade",
          AttributeType.SINGLE_SELECT,
          ["A"],
        )
        const red = await valueId(color, "Red")
        const green = await valueId(color, "Green")
        const gradeA = await valueId(grade, "A")
        const pv = await publishVictim(material)
        const foreignFinish = await scoped(pv.id, "Finish")

        const tray = async (title: string) => {
          const id = await draft(title, {
            attributes: [
              { id: color, value_ids: [red] },
              { title: "Finish", type: "text", value: "Gloss" },
            ],
          })
          return { id, finish: await scoped(id, "Finish") }
        }
        const refusals = (
          finish: string,
        ): [string, Record<string, unknown>, number][] => [
          [
            "removal, then a value the attribute does not take",
            { remove: [color], add: [{ id: material, value_ids: [red] }] },
            400,
          ],
          [
            "own scoped removal, then an update the check refuses",
            { remove: [finish], update: [{ id: material, add: [red] }] },
            400,
          ],
          [
            "new attribute and a catalogue value, then another product's",
            {
              add: [
                { title: "Planted", type: "text", value: "p" },
                { id: grade, value_ids: [gradeA] },
              ],
              update: [{ id: foreignFinish, value: "x" }],
            },
            404,
          ],
          // The panel's swap to a value the operator deleted after it loaded.
          [
            "stale select swap",
            { remove: [color], add: [{ id: color, value_ids: [green] }] },
            400,
          ],
        ]
        const viaStore = await tray("Store tray")
        const viaOperator = await tray("Operator tray")
        await api.delete(
          `/admin/product-attributes/${color}/values/${green}`,
          adminHeaders,
        )

        const statuses: [string, number][] = []
        for (const [label, body] of refusals(viaStore.finish)) {
          statuses.push([label, (await batch(viaStore.id, body)).status])
        }
        for (const [label, body] of refusals(viaOperator.finish)) {
          const res = await api
            .post(
              `/admin/products/${viaOperator.id}/attributes/batch`,
              body,
              adminHeaders,
            )
            .catch((e) => e.response)
          statuses.push([`operator: ${label}`, res.status])
        }

        const state = async (p: { id: string; finish: string }) => ({
          color: await linkedNames(p.id, color),
          finish: await linkedNames(p.id, p.finish),
          grade: await linkedNames(p.id, grade),
          scoped: await scopedNames(p.id),
          dangling: await danglingLinks(p.id),
        })
        const untouched = {
          color: ["Red"],
          finish: ["Gloss"],
          grade: [],
          scoped: ["Finish"],
          dangling: 0,
        }
        expect({
          store: await state(viaStore),
          operator: await state(viaOperator),
          foreignFinish: await valueNames(foreignFinish),
        }).toEqual({
          store: untouched,
          operator: untouched,
          foreignFinish: ["Matte"],
        })
        expect(statuses).toEqual([
          ...refusals(viaStore.finish).map(([label, , status]) => [
            label,
            status,
          ]),
          ...refusals(viaOperator.finish).map(([label, , status]) => [
            `operator: ${label}`,
            status,
          ]),
        ])
      })

      it("holds the operator's batch route to the same value rules", async () => {
        const material = await globalAttribute("Material", AttributeType.TEXT)
        const grade = await globalAttribute(
          "Grade",
          AttributeType.SINGLE_SELECT,
          ["A"],
        )
        const pv = await publishVictim(material)
        const pa = await draft("Attacker draft")

        const foreign = await api
          .post(
            `/admin/products/${pa}/attributes/batch`,
            { add: [{ id: material, value_ids: [pv.row.id] }] },
            adminHeaders,
          )
          .catch((e) => e.response)
        expect(await productsLinking(pv.row.id)).toEqual([pv.id])
        expect(foreign.status).toBe(400)

        // product-add-existing-attributes.tsx
        const own = await api.post(
          `/admin/products/${pa}/attributes/batch`,
          { add: [{ id: grade, value_ids: [await valueId(grade, "A")] }] },
          adminHeaders,
        )
        expect(own.status).toBe(200)
      })

      it("keeps every attribute body the vendor panel sends on the store's own product", async () => {
        const colour = await globalAttribute(
          "Colour",
          AttributeType.MULTI_SELECT,
          ["Red", "Blue"],
          true,
        )
        const grade = await globalAttribute(
          "Grade",
          AttributeType.SINGLE_SELECT,
          ["A", "B"],
        )
        const material = await globalAttribute("Material", AttributeType.TEXT)
        const weight = await globalAttribute("Weight", AttributeType.UNIT)
        const red = await valueId(colour, "Red")
        const blue = await valueId(colour, "Blue")
        const gradeA = await valueId(grade, "A")
        const gradeB = await valueId(grade, "B")

        // products/create/utils.ts normalizeFormAttributes
        const pa = await draft("Own tray", {
          attributes: [
            { id: colour, value_ids: [red] },
            { id: grade, value_ids: [gradeA] },
            { id: material, value: "Paper" },
            { title: "Lid", type: "text", value: "Clear" },
          ],
          variants: [{ title: "Red", options: { Colour: "Red" } }],
        })

        const sent: [string, Record<string, unknown>][] = [
          // attributes/add/index.tsx; edit-attribute-form.tsx, not attached
          ["add a scalar", { add: [{ id: weight, value: "12" }] }],
          // edit-attribute-form.tsx: a shared axis by its own bare ids
          ["axis add", { update: [{ id: colour, add: [blue], remove: [] }] }],
          ["axis remove", { update: [{ id: colour, add: [], remove: [blue] }] }],
          // edit-attribute-form.tsx: a non-axis select is removed and re-added
          [
            "select swap",
            { remove: [grade], add: [{ id: grade, value_ids: [gradeB] }] },
          ],
          // edit-attribute-form.tsx: a scalar in place
          ["scalar update", { update: [{ id: material, value: "Card" }] }],
          // create-attribute-form.tsx
          [
            "new scoped text",
            {
              add: [
                {
                  title: "Coating",
                  type: "text",
                  is_variant_axis: false,
                  values: ["Wax"],
                },
              ],
            },
          ],
          [
            "new scoped axis",
            {
              add: [
                {
                  title: "Pack",
                  type: "multi_select",
                  is_variant_axis: true,
                  values: ["10", "20"],
                },
              ],
            },
          ],
        ]
        // A request is collapsed save by save, keyed on the actions' created_at.
        const stamps: [string, number][] = []
        await steppingClock(async () => {
          for (const [label, body] of sent) {
            const res = await batch(pa, body)
            expect([label, res.status]).toEqual([label, 202])
            stamps.push([label, stampsOf(res)])
          }
        })

        const pack = await scoped(pa, "Pack")
        const coating = await scoped(pa, "Coating")
        const lid = await scoped(pa, "Lid")
        const twenty = await valueId(pack, "20")
        const ownSent: [string, Record<string, unknown>][] = [
          // edit-attribute-form.tsx: the store's own scoped axis and text
          [
            "own axis edit",
            {
              update: [
                {
                  id: pack,
                  title: "Pack size",
                  add: [{ value: "30" }],
                  remove: [twenty],
                },
              ],
            },
          ],
          [
            "own text edit",
            { update: [{ id: coating, title: "Coat", value: "Oil" }] },
          ],
          // product-attribute-section.tsx
          ["remove scoped", { remove: [lid] }],
          ["remove global", { remove: [weight] }],
        ]
        for (const [label, body] of ownSent) {
          const res = await batch(pa, body)
          expect([label, res.status]).toEqual([label, 202])
        }

        const values = await linkedValues(pa)
        const namesOf = (attributeId: string) =>
          values
            .filter((v) => v.attribute.id === attributeId)
            .map((v) => v.name)
            .sort()
        expect(namesOf(colour)).toEqual(["Red"])
        expect(namesOf(grade)).toEqual(["B"])
        expect(namesOf(material)).toEqual(["Card"])
        expect(namesOf(weight)).toEqual([])
        expect(namesOf(coating)).toEqual(["Oil"])
        expect((await attribute(coating))!.name).toBe("Coat")
        expect((await attribute(pack))!.name).toBe("Pack size")
        expect(await valueNames(pack)).toEqual(["10", "30"])
        expect(await attribute(lid)).toBeUndefined()
        expect(stamps).toEqual(sent.map(([label]) => [label, 1]))
      })

      it("keeps a store's single-select change that joins the open request on its published product", async () => {
        const grade = await globalAttribute(
          "Grade",
          AttributeType.SINGLE_SELECT,
          ["A", "B"],
        )
        const material = await globalAttribute("Material", AttributeType.TEXT)
        const gradeB = await valueId(grade, "B")
        const own = await publish(attacker, {
          title: "Own published",
          attributes: [
            { id: grade, value_ids: [await valueId(grade, "A")] },
            { id: material, value: "Paper" },
          ],
        })

        const first = await batch(own, {
          update: [{ id: material, value: "Card" }],
        })
        // edit-attribute-form.tsx
        const swap = await steppingClock(() =>
          batch(own, {
            remove: [grade],
            add: [{ id: grade, value_ids: [gradeB] }],
          }),
        )
        const earlier = new Set(
          (first.data.product_change.actions as Action[]).map((a) => a.id),
        )
        const swapped = (swap.data.product_change.actions as Action[]).filter(
          (a) => !earlier.has(a.id),
        )
        expect(swap.data.product_change.id).toBe(first.data.product_change.id)
        expect(swapped).toHaveLength(2)
        expect(new Set(swapped.map((a) => a.created_at)).size).toBe(1)

        const confirmed = await api.post(
          `/admin/product-changes/${swap.data.product_change.id}/confirm`,
          {},
          adminHeaders,
        )
        expect(confirmed.status).toBe(200)
        expect(await linkedNames(own, grade)).toEqual(["B"])
        expect(await linkedNames(own, material)).toEqual(["Card"])
      })

      it("still removes the store's own scoped attribute that holds no value", async () => {
        const pa = await draft("Own tray")
        await applyProductAttributeChangeActionsWorkflow(container).run({
          input: {
            product_id: pa,
            add: [{ title: "Notes", type: AttributeType.TEXT }],
            remove: [],
            update: [],
          },
        })
        const notes = await scoped(pa, "Notes")

        const res = await batch(pa, { remove: [notes] })

        expect(res.status).toBe(202)
        expect(await attribute(notes)).toBeUndefined()
      })

      it("still reads and saves a product one of whose linked values the operator deleted", async () => {
        const grade = await globalAttribute(
          "Grade",
          AttributeType.SINGLE_SELECT,
          ["A", "B"],
        )
        const material = await globalAttribute("Material", AttributeType.TEXT)
        const coating = await globalAttribute("Coating", AttributeType.TEXT)
        const gradeA = await valueId(grade, "A")
        const attributes = [
          { id: grade, value_ids: [gradeA] },
          { id: material, value: "Pine" },
        ]
        const pa = await draft("Own tray", {
          attributes: [...attributes, { id: coating, value: "Wax" }],
        })
        const own = await publish(attacker, {
          title: "Own published",
          attributes,
        })
        const store = await storeHeaders([own])

        // Mercur 2.5.0 refuses to delete a value a product uses, but a value
        // deleted before that left its products' links behind.
        await container
          .resolve<{ softDeleteProductAttributeValues: (ids: string[]) => Promise<unknown> }>(
            MercurModules.PRODUCT_ATTRIBUTE,
          )
          .softDeleteProductAttributeValues([gradeA])
        expect(await danglingLinks(pa)).toBe(1)

        const reads: [string, string, Headers][] = [
          ["vendor product", `/vendor/products/${pa}`, attacker],
          ["vendor list", `/vendor/products`, attacker],
          ["admin product", `/admin/products/${pa}`, adminHeaders],
          ["admin list", `/admin/products`, adminHeaders],
          ["store product", `/store/products/${own}`, store],
          ["store list", `/store/products`, store],
        ]
        const read: [string, number][] = []
        for (const [label, path, headers] of reads) {
          const res = await api.get(path, headers).catch((e) => e.response)
          read.push([label, res.status])
        }
        expect(read).toEqual(reads.map(([label]) => [label, 200]))
        // The storefront reads the raw links as well as `attributes`.
        const {
          data: { product },
        } = await api.get(`/store/products/${own}`, store)
        expect(
          (product.product_attribute_values as Value[]).map((v) => v?.name),
        ).toEqual(["Pine"])

        const note = { add: [{ title: "Note", type: "text", value: "n" }] }
        const saves: [string, string, Record<string, unknown>][] = [
          ["draft add", pa, note],
          ["draft update", pa, { update: [{ id: material, value: "Oak" }] }],
          ["draft remove", pa, { remove: [coating] }],
          ["published add", own, note],
        ]
        const saved: [string, number][] = []
        for (const [label, id, body] of saves) {
          saved.push([label, (await batch(id, body)).status])
        }
        expect(saved).toEqual(saves.map(([label]) => [label, 202]))
        expect(await linkedNames(pa, material)).toEqual(["Oak"])
        expect(await linkedNames(pa, coating)).toEqual([])
      })
    })
  },
})
