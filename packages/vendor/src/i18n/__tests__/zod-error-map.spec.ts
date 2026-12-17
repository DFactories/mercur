import i18n from "i18next"
import { beforeAll, describe, expect, test } from "vitest"
import { z } from "zod"

import { AddressSchema, EmailSchema } from "../../lib/schemas"
import { EditOfferSchema } from "../../pages/offers/[id]/edit/edit-offer-form/schema"
import { PricingFormSchema } from "../../pages/offers/[id]/pricing/pricing-form/schema"
import { CreateOfferSchema } from "../../pages/offers/create/create-offer-form/schema"
import { PricingCreateSchema } from "../../pages/price-lists/create/price-list-create-form/schema"
import { installZodErrorMap } from "../zod-error-map"

const messages = (schema: z.ZodType, value: unknown) => {
  const result = schema.safeParse(value)
  return result.success ? [] : result.error.issues.map((issue) => issue.message)
}

const offerRow = {
  variant_id: "variant_1",
  product_id: "prod_1",
  product_title: "Cup",
  variant_title: "250 ml",
}

// The panel installs the map once i18n is up (`installPersianLocale`); every
// form's zodResolver then parses through it.
beforeAll(async () => {
  await i18n.init({ lng: "fa", resources: {} })
  installZodErrorMap()
})

describe("Persian zod messages", () => {
  // Zod 4 renamed the issue codes the map was written for (invalid_string,
  // invalid_enum_value, invalid_date) and calls it without a context: a bad
  // e-mail, pattern or option threw a TypeError instead of showing a message.
  test.each<[string, z.ZodType, unknown, string]>([
    ["a missing required field", AddressSchema.pick({ first_name: true }), {}, "این فیلد الزامی است"],
    ["an emptied required field", AddressSchema.pick({ first_name: true }), { first_name: "" }, "این فیلد الزامی است"],
    ["a too short code", z.string().min(2).max(2), "i", "باید حداقل 2 کاراکتر باشد"],
    ["a too long SKU", EditOfferSchema.pick({ sku: true }), { sku: "x".repeat(65) }, "باید حداکثر 64 کاراکتر باشد"],
    ["no product picked", CreateOfferSchema.pick({ selected_product_ids: true }), { selected_product_ids: [] }, "باید حداقل 1 مورد باشد"],
    ["a negative lead time", CreateOfferSchema.pick({ variants: true }), { variants: [{ ...offerRow, leadtime_to_ship: -1 }] }, "باید حداقل 0 باشد"],
    ["a zero where more than zero is asked", z.number().positive(), 0, "باید بیشتر از 0 باشد"],
    ["a too big number", z.number().min(0).max(100), 101, "باید حداکثر 100 باشد"],
    ["a bad e-mail", EmailSchema, { email: "nope" }, "نشانی ایمیل نامعتبر است"],
    ["a bad link", z.string().url(), "nope", "نشانی اینترنتی نامعتبر است"],
    ["a lead time with letters", EditOfferSchema.pick({ leadtime_to_ship: true }), { leadtime_to_ship: "3d" }, "قالب نامعتبر است"],
    ["an unknown price list type", PricingCreateSchema.pick({ type: true }), { type: "x" }, "گزینه نامعتبر است"],
    ["an invalid date", PricingCreateSchema.pick({ starts_at: true }), { starts_at: new Date("x") }, "تاریخ نامعتبر است"],
    ["text in a number field", z.number(), Number.NaN, "مقدار باید یک عدد باشد"],
    ["a fraction in a whole-number field", z.number().int(), 1.5, "مقدار باید یک عدد صحیح باشد"],
    ["a refine without its own message", z.string().refine((value) => value === "a"), "b", "مقدار نامعتبر است"],
  ])("%s", (_, schema, value, message) => {
    expect(messages(schema, value)).toEqual([message])
  })

  test("no issue zod 4 emits comes back in English", () => {
    const failures: [z.ZodType, unknown][] = [
      [z.string(), 1], // invalid_type
      [z.string().max(1), "ab"], // too_big
      [z.array(z.string()).min(1), []], // too_small
      [z.string().regex(/^a$/), "b"], // invalid_format
      [z.number().multipleOf(5), 3], // not_multiple_of
      [z.strictObject({}), { a: 1 }], // unrecognized_keys
      [z.union([z.string(), z.number()]), true], // invalid_union
      [z.record(z.string().min(2), z.string()), { a: "b" }], // invalid_key
      [z.map(z.object({}), z.string()), new Map([[{}, 1]])], // invalid_element
      [z.literal(true), false], // invalid_value
      [z.string().refine(() => false), "a"], // custom
    ]
    const codes = new Set<string>()
    for (const [schema, value] of failures) {
      const result = schema.safeParse(value)
      for (const issue of result.error?.issues ?? []) {
        codes.add(issue.code)
        expect(issue.message, issue.code).not.toMatch(/[A-Za-z]/)
      }
    }
    expect(codes.size).toBe(11)
  })

  // In a browser the offer pricing form kept «۱۲۵۰۰۰» in a re-entered price
  // cell, and Save stopped with no request and no message.
  test("gives a price the offer pricing form cannot read a message", () => {
    const result = PricingFormSchema.safeParse({
      prices: [{ id: "offer_1", currency_prices: { irr: "۱۲۵۰۰۰" } }],
    })
    expect(result.success).toBe(false)
    const message = result.error?.issues[0]?.message
    expect(typeof message).toBe("string")
    expect(message).not.toBe("")
  })

  test("another language keeps zod's own message", async () => {
    await i18n.changeLanguage("en")
    try {
      expect(messages(EmailSchema, { email: "nope" })).toEqual(["Invalid email address"])
    } finally {
      await i18n.changeLanguage("fa")
    }
  })
})
