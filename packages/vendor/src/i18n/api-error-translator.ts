import i18n from "i18next"

import { setClientErrorMessageTransformer } from "@mercurjs/client"

import {
  PENDING_PRODUCT_CHANGE_ERROR_KEY,
  PENDING_PRODUCT_CHANGE_ERROR_MESSAGE,
} from "../lib/product-change"

/**
 * Panel-wide localization of backend (Medusa/Mercur) error messages.
 *
 * Every API error the panel raises reaches the UI as `error.message` — read by
 * ~190 `toast.error` call sites and by form-level error handlers — and the
 * backend writes those in English. Translating at the call sites would mean
 * touching each one and would still miss the next one written; the SDK builds
 * every `ClientError` through one transformer, so that is where the language
 * boundary belongs.
 *
 * Four tiers, most specific first:
 *
 * 0. A message that IS an `apiErrors.*` key — the backend's way to name a
 *    refusal without choosing its words.
 * 1. `EXACT` — whole backend strings that never vary.
 * 2. `PATTERNS` — backend strings carrying an id or a name. The captured group
 *    is passed to the key so the vendor keeps the detail (which SKU, which
 *    variant) in their own language.
 * 3. Status fallback — anything unrecognised becomes the translated message for
 *    its HTTP status, so no English ever reaches the panel. The raw string is
 *    logged to the console: the vendor should not read it, but support must be
 *    able to.
 *
 * Language-agnostic on purpose: i18next resolves the active language and falls
 * back to `en` for a missing key, so this works for every locale the panel
 * ships rather than only Persian.
 */

const EXACT: Record<string, string> = {
  // auth (reuse the login keys)
  "Invalid email or password": "login.errors.invalidCredentials",
  "Identity with email already exists": "login.errors.identityExists",
  // phone sign-in. The backend answers these as CODES so every client can pick
  // its own words — but an unmapped code falls through to the generic message
  // for its status, so the panel had specific copy for each of them and showed
  // none of it (and logged an `[api-error] untranslated` line every time a
  // producer mistyped a code).
  INVALID_PHONE: "login.phone.validation.phoneInvalid",
  INVALID_CODE: "login.phone.errors.codeInvalid",
  PHONE_NOT_REGISTERED: "login.phone.errors.notRegistered",
  PHONE_ALREADY_REGISTERED: "login.phone.errors.alreadyRegistered",
  // …and the OTP module's own sentences, which are what a producer actually
  // hits while signing in.
  "Invalid verification code.": "login.phone.errors.codeInvalid",
  "Verification code has expired. Please request a new one.":
    "login.phone.errors.codeExpired",
  "No active verification code. Please request a new one.":
    "login.phone.errors.codeMissing",
  "Too many incorrect attempts. Please request a new code.":
    "login.phone.errors.tooManyAttempts",
  "Please wait before requesting another code.": "login.phone.errors.tooSoon",
  // team: an invite used by someone it was not issued to, and a member row
  // asked for with a phone the session did not prove.
  "This invite was issued to a different member": "apiErrors.inviteOtherMember",
  "A member's phone must be the number this session signed in with":
    "apiErrors.memberPhoneMismatch",
  // products: a published product with a request still awaiting review. It
  // used to fall through to the generic 400 text, which told the producer
  // nothing about why every edit and the delete kept failing.
  [PENDING_PRODUCT_CHANGE_ERROR_MESSAGE]: PENDING_PRODUCT_CHANGE_ERROR_KEY,
  // uploads — the host's image optimizer, which every product/store image
  // passes through. Phone photos (HEIC) are converted there; this is what a
  // producer sees when one cannot be.
  "Uploaded image could not be processed (corrupt or unsupported)":
    "apiErrors.imageUnprocessable",
  // standard HTTP statusText fallbacks
  Unauthorized: "apiErrors.unauthorized",
  Forbidden: "apiErrors.forbidden",
  "Not Found": "apiErrors.notFound",
  "Bad Request": "apiErrors.badRequest",
  Conflict: "apiErrors.conflict",
  "Unprocessable Entity": "apiErrors.unprocessable",
  "Too Many Requests": "apiErrors.tooManyRequests",
  "Internal Server Error": "apiErrors.serverError",
  "Service Unavailable": "apiErrors.serviceUnavailable",
  "Request Timeout": "apiErrors.timeout",
  // network layer — thrown by fetch itself, never by the backend
  "Failed to fetch": "apiErrors.network",
  "Load failed": "apiErrors.network",
  "Network request failed": "apiErrors.network",
}

/**
 * Ordered: the first pattern that matches wins, so put narrow rules above broad
 * ones. `detail` is whatever the capture group holds — an id, a SKU, a field
 * name — and is interpolated into the key.
 */
const PATTERNS: { test: RegExp; key: string }[] = [
  // variant axes — Medusa's own wording when a variant's options do not match
  // the product's
  {
    test: /^Option value (.+) does not exist for option (.+)$/i,
    key: "apiErrors.product.optionValueMissing",
  },
  {
    test: /^Product has (\d+) option values but there were (\d+) provided/i,
    key: "apiErrors.product.variantOptionsMismatch",
  },
  {
    test: /^Cannot (?:delete product options that are associated|unassign product option)/i,
    key: "apiErrors.product.optionInUse",
  },
  {
    test: /^Cannot unassign option values .* using it: (.+)$/i,
    key: "apiErrors.product.optionValueInUse",
  },
  {
    test: /^Variant \((.+)\) with provided options already exists\.?$/i,
    key: "apiErrors.product.variantOptionsTaken",
  },
  // a master product's variant or the product itself, sold by another store
  {
    test: /^Variant "(.+)" is on sale by (.+)$/i,
    key: "apiErrors.product.variantOnSale",
  },
  { test: /^Product is on sale by (.+)$/i, key: "apiErrors.product.productOnSale" },
  // shipping — a stock location with no fulfillment provider enabled
  {
    test: /^Providers \((.+)\) are not enabled for the service location$/i,
    key: "apiErrors.shippingProviderNotEnabled",
  },
  // shipping: an id that is not the caller's own. The generic "not found"
  // rule below would show the English sentence with its id as the detail.
  {
    test: /^Service zone with id: .+ not found/i,
    key: "apiErrors.shipping.zoneNotFound",
  },
  {
    test: /^Shipping option rule with id: .+ was not found$/i,
    key: "apiErrors.shipping.ruleNotFound",
  },
  {
    test: /^Shipping option with id: .+ (?:was )?not found$/i,
    key: "apiErrors.shipping.optionNotFound",
  },
  {
    test: /^Shipping profile with id: .+ was not found$/i,
    key: "apiErrors.shipping.profileNotFound",
  },
  {
    test: /^Fulfillment set with id: .+ was not found$/i,
    key: "apiErrors.shipping.fulfillmentSetNotFound",
  },
  // offers
  { test: /^Offer (.+) was not found$/i, key: "apiErrors.offerNotFound" },
  { test: /^Variant (.+) has no PriceSet$/i, key: "apiErrors.variantNoPriceSet" },
  {
    test: /price .* does not belong to offer (.+)/i,
    key: "apiErrors.priceNotOwned",
  },
  { test: /Offer must have at least one inventory item/i, key: "apiErrors.offerNeedsInventory" },
  // uploads
  {
    test: /^Uploaded image is too large to process \(maximum (\d+) megapixels\)$/i,
    key: "apiErrors.imageTooLarge",
  },
  // a list, text or number over its maximum. Above the generic validation
  // rule, which on 2026-10-14 showed a producer «داده‌ی ارسالی نامعتبر است:
  // Value for field 'offers' too big, expected at most: '100'».
  {
    test: /Value for field '([^']+)' too big, expected at most: '([^']+)'/i,
    key: "apiErrors.tooBig",
  },
  // a price ladder that rises with quantity, refused by the offer routes.
  // Above the generic validation rule, which would quote it in English.
  {
    test: /A larger quantity cannot cost more per unit than a smaller one/i,
    key: "apiErrors.priceLadderRises",
  },
  // refunds: a store checkout's payment is shared by the cart's orders, so a
  // producer refunds at most what is left of their own order's payment
  {
    test: /^Cannot refund more than order \S+ was paid\b/i,
    key: "apiErrors.refund.overOrder",
  },
  {
    test: /^Order \S+ has no payment left to refund$/i,
    key: "apiErrors.refund.nothingLeft",
  },
  {
    test: /^Order \S+ has a change in progress\b/i,
    key: "apiErrors.refund.changeOpen",
  },
  // validation — zod/Medusa body validation, e.g.
  // "Invalid request body: amount: Number must be greater than 0"
  { test: /^Invalid request(?: body)?:?\s*(.+)$/i, key: "apiErrors.invalidField" },
  { test: /must be greater than 0/i, key: "apiErrors.mustBePositive" },
  { test: /Required$/i, key: "apiErrors.fieldRequired" },
  // uniqueness
  {
    test: /(?:already exists|duplicate key value|must be unique)/i,
    key: "apiErrors.duplicate",
  },
  // store documents — refusals from the host's private upload route
  // (`POST /vendor/store-documents`). Above the generic shapes: "Unsupported
  // file type" would otherwise land on the bare 400 text.
  {
    test: /^Unsupported file type for (business_license|health_permit)\b/i,
    key: "store.documents.errors.unsupportedType",
  },
  {
    test: /^File contents for (\S+) do not match its declared type$/i,
    key: "store.documents.errors.contentMismatch",
  },
  // any multipart upload over its limit — store documents, KYC, support
  { test: /is too large \(max (\d+) MB\)$/i, key: "apiErrors.fileTooLarge" },
  // the permission layer's refusal: "Missing required permission: store:edit"
  { test: /^Missing required permission\b/i, key: "apiErrors.forbidden" },
  // generic shapes
  { test: /^(.+) (?:was |is )?not found$/i, key: "apiErrors.entityNotFound" },
  { test: /not allowed|cannot be|is not permitted/i, key: "apiErrors.forbidden" },
]

const BY_STATUS: Record<number, string> = {
  400: "apiErrors.badRequest",
  401: "apiErrors.unauthorized",
  403: "apiErrors.forbidden",
  404: "apiErrors.notFound",
  409: "apiErrors.conflict",
  422: "apiErrors.unprocessable",
  429: "apiErrors.tooManyRequests",
  500: "apiErrors.serverError",
  502: "apiErrors.serviceUnavailable",
  503: "apiErrors.serviceUnavailable",
  504: "apiErrors.timeout",
}

/**
 * Character-by-character rather than a regex: the equivalent pattern needs a
 * control-character range, which the linter rejects.
 */
const hasNonAscii = (value: string): boolean => {
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) > 127) {
      return true
    }
  }
  return false
}

const resolve = (key: string, options?: Record<string, unknown>): string => {
  const translated = i18n.t(key, options)
  // i18next echoes the key back when nothing resolves; that is worse than the
  // English it would have replaced.
  return translated && translated !== key ? translated : ""
}

/**
 * Turn any backend/network error message into panel language. Exported so a
 * caller holding a raw `Error` (not a `ClientError`) can go through the same
 * table instead of inventing its own wording.
 */
export const localizeApiMessage = (
  message: string | undefined,
  status?: number
): string => {
  const raw = (message ?? "").trim()

  if (raw) {
    if (/^apiErrors\.[\w.]+$/.test(raw)) {
      const hit = resolve(raw)
      if (hit) return hit
    }

    const exact = EXACT[raw]
    if (exact) {
      const hit = resolve(exact)
      if (hit) return hit
    }

    for (const { test, key } of PATTERNS) {
      const match = raw.match(test)
      if (!match) continue
      const hit = resolve(key, {
        detail: match[1] ?? "",
        detail2: match[2] ?? "",
      })
      if (hit) return hit
    }
  }

  const statusKey = status ? BY_STATUS[status] : undefined
  const fallback = resolve(statusKey ?? "apiErrors.unknown")

  if (raw && fallback) {
    // Untranslated backend text is a gap in this table, not something to show.
    // eslint-disable-next-line no-console
    console.error(`[api-error] untranslated backend message: ${raw}`)
  }

  return fallback || raw
}

/**
 * For call sites holding an arbitrary thrown value (a `ClientError` whose
 * message the SDK already localized passes through unchanged, because the
 * translated string matches no rule and there is no status to fall back to).
 */
export const translateApiError = (error: unknown): string => {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : ""
  const status = (error as { status?: number })?.status

  if (!message) {
    return resolve("apiErrors.unknown") || ""
  }

  // Already localized by the transformer (or written by the panel itself):
  // a message carrying non-ASCII characters cannot be a raw backend string.
  if (hasNonAscii(message)) {
    return message
  }

  return localizeApiMessage(message, status)
}

export const installApiErrorTranslator = () => {
  setClientErrorMessageTransformer((message, context) =>
    localizeApiMessage(message, context?.status)
  )
}
