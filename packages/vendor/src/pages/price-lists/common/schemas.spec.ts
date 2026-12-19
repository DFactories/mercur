import i18n from "i18next"
import { beforeAll, describe, expect, it } from "vitest"

import en from "../../../i18n/translations/en.json"
import fa from "../../../i18n/translations/fa.json"
import { PriceListPricesAddSchema } from "../[id]/products/add/price-list-prices-add-form/schema"
import { PricingCreateSchema } from "../create/price-list-create-form/schema"
import { PriceListUpdateOffersSchema } from "./schemas"

/**
 * B2B-2 — a price-list price the producer types must be a real price.
 *
 * A blank cell is "no price" and is skipped. Anything typed is sent as the
 * amount, and «0» put the offer on sale for nothing while the list was active;
 * the currency input takes a minus sign too. The server now refuses both, so
 * the three forms that write these prices refuse them first, on the cell, in
 * the producer's language.
 */

beforeAll(async () => {
  await i18n.init({
    lng: "fa",
    fallbackLng: "en",
    resources: {
      fa: { translation: fa },
      en: { translation: en },
    },
    interpolation: { escapeValue: false },
  })
})

type Amount = string | number

const offer = (amount: Amount) => ({
  variant_id: "variant_1",
  currency_prices: { usd: { amount } },
  region_prices: {},
})

const forms = [
  {
    name: "create a price list",
    parse: (amount: Amount) =>
      PricingCreateSchema.safeParse({
        type: "sale",
        status: "draft",
        title: "Sale",
        description: "Sale",
        product_ids: [{ id: "prod_1" }],
        offer_ids: ["off_1"],
        offers: { off_1: offer(amount) },
      }),
    cell: ["offers", "off_1", "currency_prices", "usd", "amount"],
  },
  {
    name: "add offers to a price list",
    parse: (amount: Amount) =>
      PriceListPricesAddSchema.safeParse({
        product_ids: [{ id: "prod_1" }],
        offer_ids: ["off_1"],
        offers: { off_1: offer(amount) },
      }),
    cell: ["offers", "off_1", "currency_prices", "usd", "amount"],
  },
  {
    name: "edit a price list's prices",
    parse: (amount: Amount) =>
      PriceListUpdateOffersSchema.safeParse({ off_1: offer(amount) }),
    cell: ["off_1", "currency_prices", "usd", "amount"],
  },
]

describe.each(forms)("$name", ({ parse, cell }) => {
  it.each(["0", "0.00", "-5", 0, -5])(
    "refuses %s on the cell it was typed in",
    (amount) => {
      const result = parse(amount)

      expect(result.success).toBe(false)
      expect(result.error?.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: cell,
            message: fa.priceLists.validation.amountPositive,
          }),
        ])
      )
    }
  )

  it.each(["1200", "0.5", 1200])("accepts %s", (amount) => {
    // A rule that refuses everything is not a fix.
    expect(parse(amount).success).toBe(true)
  })
})

describe("a blank cell is no price, not a zero", () => {
  it("is skipped by the create and edit forms", () => {
    expect(forms[0].parse("").success).toBe(true)
    expect(forms[2].parse("").success).toBe(true)
  })

  it("lets the add form save the prices that were typed", () => {
    const result = PriceListPricesAddSchema.safeParse({
      product_ids: [{ id: "prod_1" }],
      offer_ids: ["off_1", "off_2"],
      offers: { off_1: offer(""), off_2: offer("900") },
    })

    expect(result.success).toBe(true)
  })
})
