import { describe, expect, it, vi } from "vitest"

import { PriceListPricesAddSchema } from "../price-list-prices-add/components/price-list-prices-add-form/schema"
import { PricingCreateSchema } from "../price-list-create/components/price-list-create-form/schema"
import { PriceListUpdateOffersSchema } from "./schemas"

// The panel leaves `zod` external, so in production these forms are parsed by
// the host's zod 4, while this repo's root override installs zod 3. The
// `zod/v4` subpath of that zod 3 is zod 4's API.
vi.mock("zod", () => vi.importActual("zod/v4"))

const offers = {
  off_1: {
    variant_id: "variant_1",
    currency_prices: { usd: { amount: "1200" } },
    region_prices: { reg_1: { amount: 900 } },
  },
}

const forms = [
  {
    name: "create a price list",
    parse: () =>
      PricingCreateSchema.safeParse({
        type: "sale",
        status: "draft",
        title: "Sale",
        description: "Sale",
        product_ids: [{ id: "prod_1" }],
        offer_ids: ["off_1"],
        offers,
      }),
  },
  {
    name: "add offers to a price list",
    parse: () =>
      PriceListPricesAddSchema.safeParse({
        product_ids: [{ id: "prod_1" }],
        offer_ids: ["off_1"],
        offers,
      }),
  },
  {
    name: "edit a price list's prices",
    parse: () => PriceListUpdateOffersSchema.safeParse(offers),
  },
]

describe("the operator's price-list forms under zod 4", () => {
  it("are built by zod 4, not zod 3", () => {
    // Without this, a swap that silently failed would re-prove zod 3 only.
    expect(PriceListUpdateOffersSchema).toHaveProperty("_zod")
  })

  it.each(forms)("$name: a typed price can be saved", ({ parse }) => {
    const result = parse()

    expect(result.error?.issues).toBeUndefined()
    expect(result.success).toBe(true)
  })
})
