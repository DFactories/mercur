import { describe, expect, it } from "vitest"
import { SellerStatus } from "@mercurjs/types"

import {
  isSellerVisibleInStore,
  sellerVisibilityFilters,
  storeSellerVisibilityFilter,
} from "./sellers"

/**
 * A closure is the window [closed_from, closed_to]; a store is hidden only
 * while the window contains now. Upstream's predicate (through v2.4.1) asks
 * for "starts in the future AND ended in the past", which no saved window
 * satisfies: any store that ever scheduled a holiday left the storefront for
 * good. The fork's rule lives under upstream's helper names too, so the index
 * path, the offer detail route and the cart checks cannot bring it back.
 */
const now = new Date("2026-11-22T12:00:00Z")
const day = 24 * 60 * 60 * 1000
const at = (days: number) => new Date(now.getTime() + days * day)

const open = (closed_from: Date | null, closed_to: Date | null) => ({
  status: SellerStatus.OPEN,
  closed_from,
  closed_to,
})

describe("a store's closure window", () => {
  it.each([
    ["no window", open(null, null), true],
    ["a window that has not begun", open(at(7), at(14)), true],
    ["a window that has finished", open(at(-14), at(-7)), true],
    ["a window that contains now", open(at(-1), at(1)), false],
    ["an open-ended closure that has begun", open(at(-1), null), false],
  ])("%s", (_name, seller, visible) => {
    expect(isSellerVisibleInStore(seller, now)).toBe(visible)
  })

  it("never shows a store that is not open", () => {
    expect(
      isSellerVisibleInStore(
        { status: SellerStatus.SUSPENDED, closed_from: null, closed_to: null },
        now
      )
    ).toBe(false)
  })

  it("is one clause under both names", () => {
    const { status, $or } = sellerVisibilityFilters(now)
    expect(storeSellerVisibilityFilter(now)).toEqual({ status, $and: [{ $or }] })
    expect($or).toEqual([
      { closed_from: { $eq: null } },
      { closed_from: { $gt: now } },
      { closed_to: { $lt: now } },
    ])
  })
})
