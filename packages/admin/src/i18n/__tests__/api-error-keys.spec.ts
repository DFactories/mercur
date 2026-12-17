import i18n from "i18next"
import { beforeAll, describe, expect, it } from "vitest"

import fa from "../translations/fa.json"
import { localizeApiErrorKey } from "../api-error-keys"

beforeAll(async () => {
  await i18n.init({
    lng: "fa",
    fallbackLng: "fa",
    resources: { fa: { translation: fa } },
  })
})

describe("localizeApiErrorKey", () => {
  it("words a refusal sent as a translation key", () => {
    expect(localizeApiErrorKey("apiErrors.product.axisInUse")).toBe(
      fa.apiErrors.product.axisInUse,
    )
  })

  it("leaves an ordinary backend sentence alone", () => {
    expect(localizeApiErrorKey("Product not found")).toBe("Product not found")
  })

  it("names the store whose offer blocks a variant removal", () => {
    expect(
      localizeApiErrorKey('Variant "45 میکرون" is on sale by آلومینیوم دلفان'),
    ).toBe(
      fa.apiErrors.product.variantOnSale
        .replace("{{detail}}", "45 میکرون")
        .replace("{{detail2}}", "آلومینیوم دلفان"),
    )
  })

  it("words Medusa's refusal to drop an option value a variant uses", () => {
    expect(
      localizeApiErrorKey(
        "Cannot unassign option values from product because the following variant(s) are using it: 45 میکرون, 50 میکرون",
      ),
    ).toBe(
      fa.apiErrors.product.optionValueInUse.replace(
        "{{detail}}",
        "45 میکرون, 50 میکرون",
      ),
    )
  })

  it("keeps an unknown key rather than inventing words", () => {
    expect(localizeApiErrorKey("apiErrors.nope")).toBe("apiErrors.nope")
  })

  it.each([
    [
      "Cannot refund more than order order_01 was paid: 500000 is left to refund",
      "overOrder",
    ],
    ["Order order_01 has no payment left to refund", "nothingLeft"],
    [
      "Order order_01 has a change in progress: confirm or cancel it before refunding",
      "changeOpen",
    ],
  ] as const)("words a refund beyond the order's share: «%s»", (message, key) => {
    expect(localizeApiErrorKey(message)).toBe(fa.apiErrors.refund[key])
  })
<<<<<<< HEAD
=======

  // Medusa's wording for a price-list (or offer) price of 0 or below.
  it.each([
    "Invalid request: Value for field 'prices, 0, amount' too small, expected at least: '0'",
    "Invalid request: Value for field 'create, 0, amount' too small, expected at least: '0'; Value for field 'update, 1, amount' too small, expected at least: '0'",
    "Invalid request: Value for field 'offers, 0, prices, 0, amount' too small, expected at least: '0'",
  ])("words the refusal of a price of 0 or below: «%s»", (message) => {
    expect(localizeApiErrorKey(message)).toBe(fa.apiErrors.amountPositive)
  })

  it("does not call a refund's amount a price", () => {
    const message =
      "Invalid request: Value for field 'amount' too small, expected at least: '0'"
    expect(localizeApiErrorKey(message)).toBe(message)
  })
>>>>>>> origin/dfactories/2.3.1
})
