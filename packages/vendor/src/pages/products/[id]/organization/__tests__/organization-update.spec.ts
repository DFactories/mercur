import { describe, expect, it } from "vitest"

import { organizationUpdate } from "../product-organization-form/organization-update"

// The drawer sent every field, untouched ones included. A field it does not
// fully show (tags it never loaded, the categories after the first) went out
// emptied: queued for review on a published product, applied at once on the
// store's own draft.
describe("organizationUpdate", () => {
  const opened = {
    type_id: "ptyp_1",
    collection_id: "pcol_1",
    category_id: "pcat_1",
    tag_ids: ["ptag_1", "ptag_2"],
  }

  it("sends nothing for a save that changes nothing", () => {
    expect(organizationUpdate(opened, { ...opened, tag_ids: ["ptag_2", "ptag_1"] })).toEqual({})
  })

  it("sends only the fields the store changed", () => {
    expect({
      type: organizationUpdate(opened, { ...opened, type_id: "ptyp_2" }),
      collectionCleared: organizationUpdate(opened, { ...opened, collection_id: "" }),
      category: organizationUpdate(opened, { ...opened, category_id: "pcat_2" }),
      tags: organizationUpdate(opened, { ...opened, tag_ids: ["ptag_1"] }),
    }).toEqual({
      type: { type_id: "ptyp_2" },
      collectionCleared: { collection_id: null },
      category: { categories: [{ id: "pcat_2" }] },
      tags: { tags: [{ id: "ptag_1" }] },
    })
  })
})
