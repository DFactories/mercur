import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { sellerVisibilityFilters } from "../../../api/utils/sellers"
import { resolveOrderableSellerIds } from "./resolve-visible-seller-ids"

/**
 * The cart asks "may this store be ordered from right now" with its own query.
 * Upstream's closure clause there is "starts in the future AND ended in the
 * past", which no saved window satisfies: a store that ever scheduled a
 * holiday could never be bought from again. The cart must use the same clause
 * as the storefront: closed only while the window contains now.
 */
describe("resolveOrderableSellerIds", () => {
  const now = new Date("2026-11-22T12:00:00.000Z")

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("closes a store only while its window contains now", async () => {
    const graph = vi.fn().mockResolvedValue({ data: [{ id: "sel_1" }] })
    const scope = {
      resolve: (key: string) =>
        key === ContainerRegistrationKeys.QUERY ? { graph } : undefined,
    }

    await expect(
      resolveOrderableSellerIds(scope as never, ["sel_1"])
    ).resolves.toEqual(["sel_1"])

    const { filters } = graph.mock.calls[0][0]
    expect(filters.$and).toEqual([{ $or: sellerVisibilityFilters(now).$or }])
  })
})
