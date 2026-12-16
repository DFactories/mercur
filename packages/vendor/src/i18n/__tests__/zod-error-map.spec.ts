import { changeLanguage, init } from "i18next"
import { z } from "zod"
import { beforeAll, beforeEach, describe, expect, it } from "vitest"

import { PricingFormSchema } from "../../pages/offers/[id]/pricing/pricing-form/schema"
import { installZodErrorMap } from "../zod-error-map"

/**
 * The panel's Zod error map translates validation messages into Persian.
 *
 * It was written for zod 3, which calls a map with `(issue, ctx)`. The host
 * resolves zod 4 (the panel leaves `zod` external), which calls it with the
 * issue alone and names the issue fields differently. In a browser (release
 * .47), re-entering a price cell left «۱۲۵۰۰۰» in the offer pricing form, and
 * Save stopped with no request and no message: the map threw `TypeError:
 * Cannot read properties of undefined (reading 'defaultError')`.
 *
 * These cases pass under zod 3 today; `zod-error-map.zod4.spec.ts` runs them
 * again under zod 4. That rerun is the red one, and it is not tied to the
 * browser's locale: zod 4 throws for the English panel too.
 */
const message = (schema: z.ZodTypeAny, input: unknown) => {
  const parsed = schema.safeParse(input)
  if (parsed.success) {
    throw new Error("the input was accepted")
  }
  return parsed.error.issues[0]?.message
}

beforeAll(async () => {
  await init({ lng: "fa", resources: {} })
})

beforeEach(() => {
  installZodErrorMap()
})

describe("the Zod error map in the Persian panel", () => {
  beforeEach(async () => {
    await changeLanguage("fa")
  })

  it("gives a price the offer pricing form cannot read a message", () => {
    const text = message(PricingFormSchema, {
      prices: [{ id: "offer_1", currency_prices: { irr: "۱۲۵۰۰۰" } }],
    })
    expect(typeof text).toBe("string")
    expect(text).not.toBe("")
  })

  it("says a missing field is required", () => {
    expect(message(z.object({ name: z.string() }), {})).toBe(
      "این فیلد الزامی است",
    )
  })

  it("says an empty required text is required", () => {
    expect(message(z.string().min(1), "")).toBe("این فیلد الزامی است")
  })

  it("gives a number its minimum", () => {
    expect(message(z.number().min(0), -1)).toBe("باید حداقل 0 باشد")
  })

  it("says an email is invalid", () => {
    expect(message(z.string().email(), "not-an-email")).toBe(
      "نشانی ایمیل نامعتبر است",
    )
  })

  it("says an option is not in the list", () => {
    expect(message(z.enum(["a", "b"]), "c")).toBe("گزینه نامعتبر است")
  })
})

describe("the Zod error map in the English panel", () => {
  beforeEach(async () => {
    await changeLanguage("en")
  })

  it("keeps Zod's own message", () => {
    const text = message(z.object({ name: z.string() }), {})
    expect(text).toMatch(/[A-Za-z]/)
    expect(text).not.toMatch(/[؀-ۿ]/)
  })
})
