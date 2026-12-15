import { describe, expect, it } from "vitest"

import { keepAccessibleProducts } from "./helpers"

type Category = {
  id: string
  products?: { id?: string }[]
  category_children?: Category[]
  parent_category?: Category | null
}

/** A catalogue where `prod_own` is published and every other product is another store's draft. */
const catalogue = () => {
  const lookups: string[][] = []
  const scope = {
    resolve: () => ({
      graph: async ({ entity, filters }: { entity: string; filters: { id?: string[] } }) => {
        if (entity !== "product") {
          return { data: [] }
        }
        lookups.push(filters.id ?? [])
        return {
          data: (filters.id ?? []).map((id) => ({
            id,
            status: id === "prod_own" ? "published" : "draft",
          })),
        }
      },
    }),
  } as never
  return { scope, lookups }
}

const own = { id: "prod_own" }
const draft = { id: "prod_other_draft" }

describe("keepAccessibleProducts", () => {
  // Medusa 2.18's tree builder hangs every subcategory and parent, with the
  // listed categories' relations, under `category_children` and
  // `parent_category`, and shares the node objects between them.
  it("trims the products of every subcategory and parent in a tree, in one lookup", async () => {
    const child: Category = { id: "pcat_child", products: [draft, own] }
    const grandchild: Category = { id: "pcat_grandchild", products: [draft] }
    child.category_children = [grandchild]
    const root: Category = { id: "pcat_root", products: [draft], category_children: [child] }
    child.parent_category = root
    grandchild.parent_category = child
    const { scope, lookups } = catalogue()

    await keepAccessibleProducts(scope, "sel_1", [root, child])

    expect(root.products).toEqual([])
    expect(child.products).toEqual([own])
    expect(grandchild.products).toEqual([])
    expect(lookups).toHaveLength(1)
  })

  it("trims the products of a category's parents", async () => {
    const parent: Category = { id: "pcat_parent", products: [own, draft], parent_category: null }
    const category: Category = { id: "pcat_1", parent_category: parent }
    const { scope } = catalogue()

    await keepAccessibleProducts(scope, "sel_1", [category])

    expect(parent.products).toEqual([own])
    expect(category.products).toBeUndefined()
  })
})
