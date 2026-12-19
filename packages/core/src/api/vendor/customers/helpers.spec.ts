import { describe, expect, it } from "vitest"

import { keepOwnCustomerGroups } from "./helpers"

/** A container whose link table says the store owns `owned`. */
const scopeOwning = (owned: string[]) =>
  ({
    resolve: () => ({
      graph: async () => ({
        data: owned.map((customer_group_id) => ({ customer_group_id })),
      }),
    }),
  }) as never

describe("keepOwnCustomerGroups", () => {
  it("keeps only the store's own groups", async () => {
    const customers = [{ groups: [{ id: "cusgroup_own" }, { id: "cusgroup_other" }] }]

    await keepOwnCustomerGroups(scopeOwning(["cusgroup_own"]), "sel_1", customers)

    expect(customers[0].groups).toEqual([{ id: "cusgroup_own" }])
  })

  // Medusa 2.18 answers `groups.customers.email` with undefined entries and
  // `groups.name` with groups that have no id.
  it.each([
    ["missing", [undefined, { id: "cusgroup_own" }], [{ id: "cusgroup_own" }]],
    ["without an id", [{ name: "Another store's regulars" }], []],
  ])("drops the groups that come back %s", async (_name, groups, kept) => {
    const customers = [{ groups: groups as ({ id?: string } | undefined)[] }]

    await keepOwnCustomerGroups(scopeOwning(["cusgroup_own"]), "sel_1", customers)

    expect(customers[0].groups).toEqual(kept)
  })
})
