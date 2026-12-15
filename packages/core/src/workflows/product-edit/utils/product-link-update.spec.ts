import { describe, expect, it } from "vitest"

import { productLinkUpdate } from "./product-link-update"

const categories = (...ids: string[]) => ids.map((id) => ({ id }))

describe("productLinkUpdate", () => {
  describe("categories", () => {
    const live = { categories: categories("A", "B") }
    const none = new Map<string, unknown>()
    const queued = new Map<string, unknown>([["categories", categories("C")]])

    it.each([
      ["adds a live product to a new category alone", "D", false, none, ["D"]],
      ["keeps a link already live", "A", false, none, ["A", "B"]],
      ["takes a live category out", "A", true, none, ["B"]],
      ["writes nothing for a category it is not in", "D", true, none, ["A", "B"]],
      ["keeps a link the request already asks for", "C", false, queued, ["C"]],
      ["takes a queued move back to the live categories", "A", false, queued, ["A", "B"]],
      ["moves a queued move on to another category", "D", false, queued, ["D"]],
      ["takes the queued category out", "C", true, queued, []],
      ["writes nothing for a live category the request leaves", "A", true, queued, ["C"]],
    ])("%s", (_, target_id, remove, requested, expected) => {
      expect(
        productLinkUpdate(
          { field: "categories", target_id, remove },
          live,
          requested as Map<string, unknown>
        )
      ).toEqual({ categories: categories(...(expected as string[])) })
    })

    it("reads category ids a request stored as strings", () => {
      expect(
        productLinkUpdate(
          { field: "categories", target_id: "C", remove: true },
          live,
          new Map<string, unknown>([["categories", ["C", "D"]]])
        )
      ).toEqual({ categories: categories("D") })
    })
  })

  describe("collection", () => {
    const live = { collection_id: "A" }
    const none = new Map<string, unknown>()
    const queued = new Map<string, unknown>([["collection_id", "C"]])
    const queuedNone = new Map<string, unknown>([["collection_id", null]])

    it.each([
      ["moves a live product to another collection", "D", false, none, "D"],
      ["keeps the live collection", "A", false, none, "A"],
      ["takes the live collection out", "A", true, none, null],
      ["writes nothing for a collection it is not in", "D", true, none, "A"],
      ["keeps the queued collection", "C", false, queued, "C"],
      ["takes the queued collection out", "C", true, queued, null],
      ["writes nothing for the live collection the request leaves", "A", true, queued, "C"],
      ["keeps a queued removal when the live collection is taken out", "A", true, queuedNone, null],
      ["asks for the live collection back over a queued removal", "A", false, queuedNone, "A"],
    ])("%s", (_, target_id, remove, requested, expected) => {
      expect(
        productLinkUpdate(
          { field: "collection_id", target_id, remove },
          live,
          requested as Map<string, unknown>
        )
      ).toEqual({ collection_id: expected })
    })
  })
})
