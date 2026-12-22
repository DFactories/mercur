import i18n from "i18next"
import { beforeAll, describe, expect, it, vi } from "vitest"

import en from "../translations/en.json"
import fa from "../translations/fa.json"
import { localizeApiMessage, translateApiError } from "../api-error-translator"
import { PENDING_PRODUCT_CHANGE_ERROR_MESSAGE } from "../../lib/product-change"

/**
 * Gate for «ارورهای فرم‌های vendor همگی ترجمه باشند».
 *
 * Every backend error the panel shows arrives as `error.message` in English and
 * is read by ~190 toast/form handlers. This table is the single place that
 * boundary is crossed, so a raw English string reaching the panel is a failure
 * of this file — hence a test rather than a review habit.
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

const isPersian = (value: string) => /[؀-ۿ]/.test(value)

describe("localizeApiMessage", () => {
  it("translates a message that is itself an apiErrors key", () => {
    expect(localizeApiMessage("apiErrors.product.axisInUse")).toBe(
      fa.apiErrors.product.axisInUse,
    )
  })

  it("translates Medusa's variant option refusals", () => {
    expect(
      localizeApiMessage("Option value 300 does not exist for option حجم"),
    ).toBe(fa.apiErrors.product.optionValueMissing)
    expect(
      localizeApiMessage(
        "Product has 5 option values but there were 4 provided option values for the variant: undefined.",
      ),
    ).toBe(fa.apiErrors.product.variantOptionsMismatch)
    expect(
      localizeApiMessage(
        "Cannot delete product options that are associated with products.",
      ),
    ).toBe(fa.apiErrors.product.optionInUse)
  })

  it("tells a store which variant clashes instead of «already used»", () => {
    expect(
      localizeApiMessage(
        "Variant (ظرف سه پرس آلومینیومی) with provided options already exists.",
      ),
    ).toBe(
      fa.apiErrors.product.variantOptionsTaken.replace(
        "{{detail}}",
        "ظرف سه پرس آلومینیومی",
      ),
    )
  })

  it("names no variant when another store's request holds the values", () => {
    expect(
      localizeApiMessage("apiErrors.product.variantOptionsRequested"),
    ).toBe(fa.apiErrors.product.variantOptionsRequested)
    expect(isPersian(fa.apiErrors.product.variantOptionsRequested)).toBe(true)
  })

  it("names the store whose offer keeps a variant or product in place", () => {
    expect(
      localizeApiMessage('Variant "45 میکرون" is on sale by آلومینیوم دلفان'),
    ).toBe(
      fa.apiErrors.product.variantOnSale
        .replace("{{detail}}", "45 میکرون")
        .replace("{{detail2}}", "آلومینیوم دلفان"),
    )
    expect(localizeApiMessage("Product is on sale by آلومینیوم دلفان")).toBe(
      fa.apiErrors.product.productOnSale.replace("{{detail}}", "آلومینیوم دلفان"),
    )
  })

  it("translates a location with no fulfillment provider", () => {
    expect(
      localizeApiMessage(
        "Providers (manual_manual) are not enabled for the service location",
      ),
    ).toBe(fa.apiErrors.shippingProviderNotEnabled)
  })


  it("translates the standard HTTP statusText strings", () => {
    expect(isPersian(localizeApiMessage("Unauthorized"))).toBe(true)
    expect(isPersian(localizeApiMessage("Not Found"))).toBe(true)
    expect(isPersian(localizeApiMessage("Internal Server Error"))).toBe(true)
  })

  it("translates a parameterised backend message and keeps the detail", () => {
    const message = localizeApiMessage("Offer off_123 was not found")
    expect(isPersian(message)).toBe(true)
    expect(message).not.toContain("Offer off_123")
  })

  it("translates the zero-price rejection the offer grid can trigger", () => {
    // The backend rejects a non-positive offer amount; the producer must be
    // told what to fix, in their own language.
    const message = localizeApiMessage(
      "Invalid request body: amount: Number must be greater than 0",
      400
    )
    expect(isPersian(message)).toBe(true)
  })

  it("translates a value over its maximum without the English sentence", () => {
    // Production 2026-10-14: a >100-row offer batch showed the producer
    // «داده‌ی ارسالی نامعتبر است: Value for field 'offers' too big, …».
    const message = localizeApiMessage(
      "Invalid request: Value for field 'offers' too big, expected at most: '100'",
      400
    )
    expect(message).toBe(
      i18n.t("apiErrors.tooBig", { detail: "offers", detail2: "100" })
    )
    expect(message).toContain("100")
    expect(message).not.toContain("too big")
  })

  it("falls back to the status message for an unrecognised backend string", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    const message = localizeApiMessage("Some brand new backend failure", 409)

    expect(isPersian(message)).toBe(true)
    expect(message).not.toContain("brand new")
    // The gap is still reported where support can see it.
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
  })

  it("never returns English when there is no status either", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    expect(isPersian(localizeApiMessage("Totally unknown"))).toBe(true)
    spy.mockRestore()
  })

  it("translates a network failure, which has no status at all", () => {
    expect(isPersian(localizeApiMessage("Failed to fetch"))).toBe(true)
  })
})

describe("translateApiError", () => {
  it("passes an already-localized message through untouched", () => {
    // The SDK transformer localizes on the way out; translating twice would
    // discard the specific message for a generic one.
    const localized = "این آفر دیگر وجود ندارد."
    expect(translateApiError(new Error(localized))).toBe(localized)
  })

  it("localizes a raw Error carrying an HTTP status", () => {
    const error = Object.assign(new Error("Nope"), { status: 403 })
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    expect(isPersian(translateApiError(error))).toBe(true)
    spy.mockRestore()
  })

  it("has something to say about a thrown non-Error", () => {
    expect(isPersian(translateApiError(undefined))).toBe(true)
  })
})

/**
 * The sign-in flow's own errors.
 *
 * These are the messages a producer actually meets: a mistyped code, an expired
 * one, a number that is not registered. The backend answers them as CODES
 * (`INVALID_PHONE`) or as the OTP module's English sentences, and every one of
 * them used to fall through to the generic message for its HTTP status — so the
 * panel carried specific Persian copy for each and showed none of it, while
 * logging `[api-error] untranslated backend message` on each attempt.
 *
 * Asserted as a table because the failure mode is "somebody added a new code
 * and nobody noticed": each entry must come back Persian, and must not be the
 * status fallback.
 */
describe("phone sign-in errors reach the producer in their own words", () => {
  const genericFor = (status: number) =>
    localizeApiMessage("something nobody mapped", status)

  it.each([
    ["INVALID_PHONE", 400],
    ["INVALID_CODE", 400],
    ["PHONE_NOT_REGISTERED", 404],
    ["PHONE_ALREADY_REGISTERED", 422],
    ["Invalid verification code.", 401],
    ["Verification code has expired. Please request a new one.", 401],
    ["No active verification code. Please request a new one.", 401],
    ["Too many incorrect attempts. Please request a new code.", 400],
    ["Please wait before requesting another code.", 400],
  ])("translates %s", (message, status) => {
    const translated = localizeApiMessage(message, status)

    expect(isPersian(translated)).toBe(true)
    expect(translated).not.toBe(genericFor(status))
  })

  it("tells a wrong code apart from an expired one", () => {
    // Two different things to do about them — ask again vs. re-enter — so they
    // must not collapse into one sentence.
    expect(localizeApiMessage("Invalid verification code.", 401)).not.toBe(
      localizeApiMessage(
        "Verification code has expired. Please request a new one.",
        401
      )
    )
  })
})

/**
 * REGRESSION — production, 2026-09-23. A producer's every edit and the delete
 * of their product were refused with "There is already an active update
 * request for this product…", and the panel showed the generic 400 text
 * («درخواست نامعتبر است.») seventeen times — nothing about a pending request,
 * nothing about where to cancel it — while logging `[api-error] untranslated`.
 */
describe("a request already pending on the product", () => {
  it("reaches the producer as its own sentence, not the status fallback", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    const message = localizeApiMessage(PENDING_PRODUCT_CHANGE_ERROR_MESSAGE, 400)

    expect(message).toBe(fa.products.edits.errors.pendingRequest)
    expect(message).not.toBe(localizeApiMessage("Bad Request"))
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })
})

describe("store document refusals", () => {
  // Written by the host's private upload route; the producer must learn what
  // to upload instead, not read «درخواست نامعتبر است».
  it("names the accepted file types", () => {
    const message = localizeApiMessage(
      "Unsupported file type for business_license (allowed: jpg, png, webp, heic, pdf)",
      400
    )
    expect(message).toBe(fa.store.documents.errors.unsupportedType)
  })

  it("tells a disguised file apart from a wrong type", () => {
    const message = localizeApiMessage(
      "File contents for health_permit do not match its declared type",
      400
    )
    expect(message).toBe(fa.store.documents.errors.contentMismatch)
  })

  it("keeps the size limit in the sentence", () => {
    const message = localizeApiMessage(
      'File "business_license" is too large (max 10 MB)',
      400
    )
    expect(isPersian(message)).toBe(true)
    expect(message).toContain("10")
  })
})

// A seat opening a page one of whose requests it may not make (the store
// documents, for one) logged `[api-error] untranslated backend message`.
describe("the permission layer's refusal", () => {
  it("is the forbidden sentence, with nothing logged", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})

    expect(
      localizeApiMessage("Missing required permission: store:edit", 403)
    ).toBe(fa.apiErrors.forbidden)
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })
})

describe("image upload errors say what to do instead", () => {
  // Phone photos are HEIC; the host converts them on upload. When it cannot,
  // the producer must learn why and what to upload instead — a generic
  // «درخواست نامعتبر است» leaves them re-trying the same photo.
  it("explains an image the server could not process", () => {
    const message = localizeApiMessage(
      "Uploaded image could not be processed (corrupt or unsupported)",
      400
    )
    expect(message).toBe(fa.apiErrors.imageUnprocessable)
    expect(message).toContain("JPG")
  })

  it("explains an image above the size limit, keeping the limit", () => {
    const message = localizeApiMessage(
      "Uploaded image is too large to process (maximum 50 megapixels)",
      400
    )
    expect(message).toBe(
      fa.apiErrors.imageTooLarge.replace("{{detail}}", "50")
    )
  })
})

// dfactories-mp `lib/product-handle.ts` refuses a new product's handle with
// these keys (tier 0), so the producer reads the reason, not «درخواست نامعتبر».
describe("product handle refusals", () => {
  it.each(["invalid", "reserved", "taken", "locked"] as const)(
    "translates apiErrors.productHandle.%s",
    (key) => {
      const message = localizeApiMessage(`apiErrors.productHandle.${key}`, 400)
      expect(message).toBe(fa.apiErrors.productHandle[key])
      expect(isPersian(message)).toBe(true)
    }
  )
})

/**
 * Refusals the backend gained in core .40 to .43. Each reached the panel
 * through a generic rule: «یافت نشد: Service zone with id: serzo_…» for an id
 * that was not the caller's own, and the English sentence quoted after
 * «داده‌ی ارسالی نامعتبر است» for a rising price ladder.
 */
describe("refusals added by the ownership and price ladder checks", () => {
  it.each([
    ["Service zone with id: serzo_01 was not found", "zoneNotFound"],
    ["Service zone with id: serzo_01 not found on fulfillment set", "zoneNotFound"],
    ["Shipping option rule with id: sorul_01, sorul_02 was not found", "ruleNotFound"],
    ["Shipping Option with id: so_01 not found", "optionNotFound"],
    ["Shipping option with id: so_01 was not found", "optionNotFound"],
    ["Shipping profile with id: sp_01 was not found", "profileNotFound"],
    ["Fulfillment set with id: fuset_01 was not found", "fulfillmentSetNotFound"],
  ] as const)("says whose it must be for «%s»", (message, key) => {
    expect(localizeApiMessage(message, 404)).toBe(fa.apiErrors.shipping[key])
  })

  // AUD-U05: every profile is the operator's, so none is a store's own.
  it("does not send the producer looking for a profile of its own store", () => {
    expect(
      localizeApiMessage("Shipping profile with id: sp_01 was not found", 404)
    ).not.toContain("فروشگاه")
  })

  it("names the rule for a price ladder that rises with quantity", () => {
    expect(
      localizeApiMessage(
        "Invalid request: A larger quantity cannot cost more per unit than a smaller one: the cart charges the cheapest price the quantity reaches, so the dearer one would never apply",
        400,
      ),
    ).toBe(fa.apiErrors.priceLadderRises)
  })

  it("translates the two member refusals", () => {
    expect(
      localizeApiMessage("This invite was issued to a different member", 400),
    ).toBe(fa.apiErrors.inviteOtherMember)
    expect(
      localizeApiMessage(
        "A member's phone must be the number this session signed in with",
        400,
      ),
    ).toBe(fa.apiErrors.memberPhoneMismatch)
  })
})

/**
 * A suspended store's refused write (the host's vendor middleware) names its
 * sentence by key. Without the key the panel showed the bare 403 text, which
 * says nothing about why or what is still open.
 */
describe("a suspended store's refused write", () => {
  it("says what the store may still do", () => {
    expect(localizeApiMessage("apiErrors.sellerSuspended", 403)).toBe(
      fa.apiErrors.sellerSuspended,
    )
    expect(isPersian(fa.apiErrors.sellerSuspended)).toBe(true)
  })
})

/**
 * Refunds are the operator's (owner's decision, 2026-11-23): the store's
 * refund route refuses every seat. Unmapped, the refusal fell to the bare 403
 * text and an untranslated-message console error.
 */
describe("a store's refund", () => {
  it("says who refunds", () => {
    expect(
      localizeApiMessage("Only the marketplace operator can refund a payment", 403),
    ).toBe(fa.apiErrors.refund.operatorOnly)
    expect(isPersian(fa.apiErrors.refund.operatorOnly)).toBe(true)
  })
})
