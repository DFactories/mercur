import { ProductChangeActionType } from "@mercurjs/types"
import { describe, expect, it } from "vitest"

import {
  collapseProductChangeActions,
  sameFieldValue,
} from "./collapse-product-change-actions"

let ordering = 0
const action = (
  type: ProductChangeActionType,
  details: Record<string, unknown>,
  batch: string,
) => ({
  id: `act_${++ordering}`,
  product_id: "prod_1",
  action: type,
  details,
  ordering,
  created_at: batch,
})

describe("collapseProductChangeActions", () => {
  it("keeps the latest value of a field and the first previous value", () => {
    const collapsed = collapseProductChangeActions([
      action(
        ProductChangeActionType.UPDATE,
        { field: "title", value: "B", previous_value: "A" },
        "t1",
      ),
      action(
        ProductChangeActionType.UPDATE,
        { field: "title", value: "C", previous_value: "A" },
        "t2",
      ),
    ])

    expect(collapsed).toHaveLength(1)
    expect(collapsed[0].details).toEqual({
      field: "title",
      value: "C",
      previous_value: "A",
    })
  })

  it("merges updates of one variant and nets image changes", () => {
    const collapsed = collapseProductChangeActions([
      action(
        ProductChangeActionType.VARIANT_UPDATE,
        {
          variant_id: "v1",
          fields: { title: "X", images: { add: ["img1"] } },
          previous_fields: { title: "Old" },
        },
        "t1",
      ),
      action(
        ProductChangeActionType.VARIANT_UPDATE,
        {
          variant_id: "v1",
          fields: { sku: "S", images: { remove: ["img1", "img2"] } },
          previous_fields: { sku: null },
        },
        "t2",
      ),
    ])

    expect(collapsed).toHaveLength(1)
    expect(collapsed[0].details).toEqual(
      expect.objectContaining({
        variant_id: "v1",
        fields: { title: "X", sku: "S", images: { add: [], remove: ["img2"] } },
        previous_fields: { title: "Old", sku: null },
      }),
    )
  })

  it("lets a later removal of a variant drop its earlier updates", () => {
    const collapsed = collapseProductChangeActions([
      action(
        ProductChangeActionType.VARIANT_UPDATE,
        { variant_id: "v1", fields: { title: "X" } },
        "t1",
      ),
      action(ProductChangeActionType.VARIANT_REMOVE, { variant_id: "v1" }, "t2"),
    ])

    expect(collapsed.map((a) => a.action)).toEqual([
      ProductChangeActionType.VARIANT_REMOVE,
    ])
  })

  it("treats a remove and an add of one attribute in the same save as a re-attach", () => {
    const collapsed = collapseProductChangeActions([
      action(
        ProductChangeActionType.ATTRIBUTE_ADD,
        { attribute: { id: "attr_1", value_ids: ["a"] } },
        "t1",
      ),
      action(
        ProductChangeActionType.ATTRIBUTE_REMOVE,
        { attribute_id: "attr_1" },
        "t1",
      ),
    ])

    expect(collapsed.map((a) => a.action).sort()).toEqual([
      ProductChangeActionType.ATTRIBUTE_ADD,
      ProductChangeActionType.ATTRIBUTE_REMOVE,
    ])
  })

  it("removes the live value before one a later save adds back", () => {
    const saves = (held: string[] | null, back: string) => {
      const previous_value = held && {
        attribute_id: "attr_1",
        value_ids: held,
        value: null,
      }
      return collapseProductChangeActions([
        action(
          ProductChangeActionType.ATTRIBUTE_REMOVE,
          { attribute_id: "attr_1", previous_value },
          "t1",
        ),
        action(
          ProductChangeActionType.ATTRIBUTE_ADD,
          { attribute: { id: "attr_1", value_ids: [back] }, previous_value },
          "t2",
        ),
      ]).map((a) => a.action)
    }

    expect(saves(["white"], "black")).toEqual([
      ProductChangeActionType.ATTRIBUTE_REMOVE,
      ProductChangeActionType.ATTRIBUTE_ADD,
    ])
    expect(saves(["white"], "white")).toEqual([])
    expect(saves(null, "black")).toEqual([ProductChangeActionType.ATTRIBUTE_ADD])
  })

  it("lets a later save that removes an attribute win over an earlier attach", () => {
    const collapsed = collapseProductChangeActions([
      action(
        ProductChangeActionType.ATTRIBUTE_ADD,
        { attribute: { id: "attr_1", value_ids: ["a"] } },
        "t1",
      ),
      action(
        ProductChangeActionType.ATTRIBUTE_REMOVE,
        { attribute_id: "attr_1" },
        "t1",
      ),
      action(
        ProductChangeActionType.ATTRIBUTE_REMOVE,
        { attribute_id: "attr_1" },
        "t2",
      ),
    ])

    expect(collapsed.map((a) => a.action)).toEqual([
      ProductChangeActionType.ATTRIBUTE_REMOVE,
    ])
  })

  it("merges value edits of one attribute across saves", () => {
    const collapsed = collapseProductChangeActions([
      action(
        ProductChangeActionType.ATTRIBUTE_UPDATE,
        { update: { id: "attr_1", add: [{ value: "L" }] } },
        "t1",
      ),
      action(
        ProductChangeActionType.ATTRIBUTE_UPDATE,
        { update: { id: "attr_1", add: [{ value: "XL" }], title: "Size" } },
        "t2",
      ),
      action(
        ProductChangeActionType.ATTRIBUTE_UPDATE,
        { update: { id: "attr_2", value: "Matte" } },
        "t2",
      ),
    ])

    const updates = collapsed.map(
      (a) => (a.details as { update: Record<string, unknown> }).update,
    )
    expect(updates).toEqual([
      { id: "attr_1", title: "Size", add: [{ value: "L" }, { value: "XL" }] },
      { id: "attr_2", value: "Matte" },
    ])
  })

  const held = (...value_ids: string[]) => ({
    attribute_id: "attr_1",
    value_ids,
    value: null,
  })
  const select = (value_ids: string[], batch: string) =>
    action(
      ProductChangeActionType.ATTRIBUTE_UPDATE,
      { update: { id: "attr_1", value_ids }, previous_value: held("a") },
      batch,
    )

  it("applies the latest selection of a select attribute saved twice", () => {
    const [twice] = collapseProductChangeActions([
      select(["b"], "t1"),
      select(["c"], "t2"),
    ])
    expect(twice.details!.update).toEqual({ id: "attr_1", value_ids: ["c"] })

    const delta = (update: Record<string, unknown>, batch: string) =>
      action(
        ProductChangeActionType.ATTRIBUTE_UPDATE,
        { update: { id: "attr_1", ...update }, previous_value: held("a") },
        batch,
      )
    const [selectionLast] = collapseProductChangeActions([
      delta({ add: ["b"], remove: ["a"] }, "t1"),
      select(["c"], "t2"),
    ])
    expect(selectionLast.details!.update).toEqual({
      id: "attr_1",
      value_ids: ["c"],
    })

    const [deltaLast] = collapseProductChangeActions([
      select(["b", "c"], "t1"),
      delta({ add: ["d"], remove: ["b"] }, "t2"),
    ])
    expect(deltaLast.details!.update).toEqual({
      id: "attr_1",
      value_ids: ["c", "d"],
    })
  })

  it("drops an attribute whose latest save leaves it as the product holds it", () => {
    const add = (value_ids: string[], batch: string, previous: unknown) =>
      action(
        ProductChangeActionType.ATTRIBUTE_ADD,
        {
          attribute: { id: "attr_1", value_ids },
          attribute_id: "attr_1",
          previous_value: previous,
        },
        batch,
      )
    const remove = (batch: string, previous: unknown) =>
      action(
        ProductChangeActionType.ATTRIBUTE_REMOVE,
        { attribute_id: "attr_1", previous_value: previous },
        batch,
      )

    expect(
      collapseProductChangeActions([select(["b"], "t1"), select(["a"], "t2")]),
    ).toEqual([])
    expect(
      collapseProductChangeActions([
        remove("t1", held("a")),
        add(["a"], "t2", held("a")),
      ]),
    ).toEqual([])
    expect(
      collapseProductChangeActions([
        remove("t1", held("a")),
        select(["a"], "t2"),
      ]),
    ).toEqual([])
    expect(
      collapseProductChangeActions([
        add(["b"], "t1", null),
        remove("t2", null),
      ]),
    ).toEqual([])
    // An attribute of the product's own that has no value yet is still held.
    expect(collapseProductChangeActions([remove("t1", held())])).toHaveLength(1)
  })

  it("drops a field whose latest save set it back to the live value it saw", () => {
    const update = (field: string, value: unknown, previous: unknown, batch: string) =>
      action(
        ProductChangeActionType.UPDATE,
        { field, value, previous_value: previous },
        batch,
      )

    const collapsed = collapseProductChangeActions([
      update("title", "B", "A", "t1"),
      update("subtitle", "S", null, "t1"),
      update("categories", [{ id: "pcat_1" }], [], "t1"),
      update("title", "A", "A", "t2"),
      update("subtitle", "", null, "t2"),
      update("categories", [], [], "t2"),
    ])

    expect(collapsed).toEqual([])
  })

  it("keeps a field set to a value that is no longer live, and one changed again after a withdrawal", () => {
    const update = (field: string, value: unknown, previous: unknown, batch: string) =>
      action(
        ProductChangeActionType.UPDATE,
        { field, value, previous_value: previous },
        batch,
      )

    const collapsed = collapseProductChangeActions([
      update("title", "B", "A", "t1"),
      // Live moved to C under the open request; A is a change again.
      update("title", "A", "C", "t2"),
      update("subtitle", "X", "S", "t1"),
      update("subtitle", "S", "S", "t2"),
      update("subtitle", "Y", "S", "t3"),
    ])

    expect(collapsed.map((a) => a.details)).toEqual([
      { field: "title", value: "A", previous_value: "A" },
      { field: "subtitle", value: "Y", previous_value: "S" },
    ])
  })

  const variantUpdate = (
    variant_id: string,
    fields: Record<string, unknown>,
    previous_fields: Record<string, unknown>,
    batch: string,
  ) =>
    action(
      ProductChangeActionType.VARIANT_UPDATE,
      { variant_id, fields, previous_fields },
      batch,
    )

  it("drops a variant edit whose latest save set every field back to live", () => {
    const live = { title: "A", options: { Size: "M", Color: "Red" } }

    const collapsed = collapseProductChangeActions([
      variantUpdate(
        "v1",
        {
          title: "B",
          options: { Size: "L", Color: "Red" },
          images: { add: ["img1"] },
        },
        live,
        "t1",
      ),
      variantUpdate(
        "v1",
        {
          title: "A",
          options: { Color: "Red", Size: "M" },
          images: { remove: ["img1"] },
        },
        live,
        "t2",
      ),
    ])

    expect(collapsed).toEqual([])
  })

  it("keeps the rest of a variant edit, judged against the live value its latest save saw", () => {
    const collapsed = collapseProductChangeActions([
      variantUpdate("v1", { title: "B", sku: "S1" }, { title: "A", sku: null }, "t1"),
      variantUpdate("v1", { title: "A" }, { title: "A" }, "t2"),
      variantUpdate("v2", { weight: 5 }, { weight: 3 }, "t1"),
      // Live moved to 4 under the open request; 3 is a change again.
      variantUpdate("v2", { weight: 3 }, { weight: 4 }, "t3"),
    ])

    expect(collapsed.map((a) => a.details)).toEqual([
      { variant_id: "v1", fields: { sku: "S1" }, previous_fields: { sku: null } },
      { variant_id: "v2", fields: { weight: 3 }, previous_fields: { weight: 3 } },
    ])
  })

  it("keeps added variants and deletions as they are", () => {
    const collapsed = collapseProductChangeActions([
      action(ProductChangeActionType.VARIANT_ADD, { variant: { title: "A" } }, "t1"),
      action(ProductChangeActionType.VARIANT_ADD, { variant: { title: "B" } }, "t2"),
      action(ProductChangeActionType.PRODUCT_DELETE, {}, "t3"),
    ])

    expect(collapsed).toHaveLength(3)
  })
})

describe("sameFieldValue", () => {
  it("compares images by url and in order, the way the live product is read", () => {
    const live = [{ url: "u1" }, { url: "u2" }]
    expect({
      mediaForm: sameFieldValue([{ url: "u1", id: "img_1" }, { url: "u2", id: "img_2" }], live),
      reordered: sameFieldValue([{ url: "u2", id: "img_2" }, { url: "u1", id: "img_1" }], live),
      newUpload: sameFieldValue([{ url: "u1", id: "img_1" }, { url: "u3", id: "tmp_3" }], live),
      categories: sameFieldValue(
        [{ id: "pcat_2" }, { id: "pcat_1" }],
        [{ id: "pcat_1", name: "Cups" }, { id: "pcat_2" }],
      ),
    }).toEqual({ mediaForm: true, reordered: false, newUpload: false, categories: true })
  })

  it("reads a metadata key the form sends as empty as removed", () => {
    expect({
      removedAgain: sameFieldValue({ a: "x", b: "" }, { a: "x" }),
      removedLive: sameFieldValue({ a: "x", b: "" }, { a: "x", b: "y" }),
      emptiedToNull: sameFieldValue(null, {}),
      lastKeyRemoved: sameFieldValue({ b: "" }, {}),
    }).toEqual({
      removedAgain: true,
      removedLive: false,
      emptiedToNull: true,
      lastKeyRemoved: true,
    })
  })
})
