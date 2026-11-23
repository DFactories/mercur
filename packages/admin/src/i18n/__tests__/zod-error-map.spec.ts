import i18n from "i18next"
import { beforeAll, describe, expect, test } from "vitest"
import { z } from "zod"

import { AddressSchema, EmailSchema } from "../../lib/schemas"
import { PricingCreateSchema } from "../../pages/price-lists/price-list-create/components/price-list-create-form/schema"
import { installZodErrorMap } from "../zod-error-map"

const messages = (schema: z.ZodType, value: unknown) => {
  const result = schema.safeParse(value)
  return result.success ? [] : result.error.issues.map((issue) => issue.message)
}

// The panel installs the map once i18n is up (the `I18n` component); every
// form's zodResolver then parses through it. Without it a Persian admin read
// zod's English ("Invalid input: expected string, received undefined").
beforeAll(async () => {
  await i18n.init({ lng: "fa", resources: {} })
  installZodErrorMap()
})

describe("Persian zod messages", () => {
  test.each<[string, z.ZodType, unknown, string]>([
    ["a missing required field", AddressSchema.pick({ first_name: true }), {}, "این فیلد الزامی است"],
    ["an emptied required field", AddressSchema.pick({ city: true }), { city: "" }, "این فیلد الزامی است"],
    ["a bad e-mail", EmailSchema, { email: "nope" }, "نشانی ایمیل نامعتبر است"],
    ["an unknown price list type", PricingCreateSchema.pick({ type: true }), { type: "x" }, "گزینه نامعتبر است"],
    ["an invalid date", PricingCreateSchema.pick({ starts_at: true }), { starts_at: new Date("x") }, "تاریخ نامعتبر است"],
    ["no product picked", PricingCreateSchema.pick({ product_ids: true }), { product_ids: [] }, "باید حداقل 1 مورد باشد"],
    ["a share over 100 percent", z.number().min(0).max(100).nullable(), 101, "باید حداکثر 100 باشد"],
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

  test("another language keeps zod's own message", async () => {
    await i18n.changeLanguage("en")
    try {
      expect(messages(EmailSchema, { email: "nope" })).toEqual(["Invalid email address"])
    } finally {
      await i18n.changeLanguage("fa")
    }
  })
})
