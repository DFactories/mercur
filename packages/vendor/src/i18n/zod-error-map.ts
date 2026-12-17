/*
 * Persian (fa) error map for Zod.
 *
 * Form validation messages across the panel — both our own custom forms and the
 * compiled @mercurjs/vendor bundle's forms (login, register, onboarding, …) —
<<<<<<< HEAD
 * come from Zod's default English messages. Zod 4 keeps its configuration on
 * `globalThis`, so registering ONE error map here translates validation errors
 * in every form.
 *
 * It is language-aware: when the active language isn't Persian the map returns
 * nothing and Zod's own message is used, so English (or any future locale) is
 * left untouched. A field with its own message never reaches the map.
=======
 * come from Zod's default English messages. The panel leaves `zod` external, so
 * registering ONE global error map here translates validation errors
 * everywhere.
 *
 * It is language-aware: when the active language isn't Persian, Zod's own
 * default message is kept, so English (or any future locale) is left untouched.
 *
 * This repo's tests run zod 3, the host runs zod 4. zod 3 calls the map with
 * `(issue, ctx)` and needs a message back; zod 4 calls it with the issue alone,
 * names some issue fields differently, and keeps its own message when the map
 * returns none.
>>>>>>> origin/dfactories/2.3.1
 */
import { z } from "zod"
import i18n from "i18next"

<<<<<<< HEAD
const fa = (issue: z.core.$ZodRawIssue): string => {
  switch (issue.code) {
    case "invalid_type":
      if (issue.input === undefined || issue.input === null) {
=======
type Issue = {
  code: string
  expected?: unknown
  minimum?: unknown
  maximum?: unknown
  // zod 3
  received?: unknown
  type?: unknown
  validation?: unknown
  // zod 4
  input?: unknown
  origin?: unknown
  format?: unknown
}

type ErrorMap = (
  issue: Issue,
  ctx?: { defaultError: string }
) => { message?: string }

const isMissing = (issue: Issue) =>
  "received" in issue
    ? issue.received === "undefined" || issue.received === "null"
    : issue.input === undefined || issue.input === null

const fa = (issue: Issue): string | undefined => {
  const kind = issue.type ?? issue.origin

  switch (issue.code) {
    case "invalid_type":
      if (isMissing(issue)) {
>>>>>>> origin/dfactories/2.3.1
        return "این فیلد الزامی است"
      }
      if (issue.expected === "date") return "تاریخ نامعتبر است"
      if (issue.expected === "int") return "مقدار باید یک عدد صحیح باشد"
      if (issue.expected === "number") return "مقدار باید یک عدد باشد"
      return "مقدار نامعتبر است"

    case "too_small": {
      const min = issue.minimum
<<<<<<< HEAD
      if (issue.origin === "string") {
        if (min === 1) return "این فیلد الزامی است"
        return `باید حداقل ${min} کاراکتر باشد`
      }
      if (issue.origin === "number") {
        return issue.inclusive ? `باید حداقل ${min} باشد` : `باید بیشتر از ${min} باشد`
      }
      if (issue.origin === "array") return `باید حداقل ${min} مورد باشد`
=======
      if (kind === "string") {
        if (min === 1) return "این فیلد الزامی است"
        return `باید حداقل ${min} کاراکتر باشد`
      }
      if (kind === "number") return `باید حداقل ${min} باشد`
      if (kind === "array") return `باید حداقل ${min} مورد باشد`
>>>>>>> origin/dfactories/2.3.1
      return "مقدار بسیار کوچک است"
    }

    case "too_big": {
      const max = issue.maximum
<<<<<<< HEAD
      if (issue.origin === "string") return `باید حداکثر ${max} کاراکتر باشد`
      if (issue.origin === "number") {
        return issue.inclusive ? `باید حداکثر ${max} باشد` : `باید کمتر از ${max} باشد`
      }
      if (issue.origin === "array") return `باید حداکثر ${max} مورد باشد`
      return "مقدار بسیار بزرگ است"
    }

    case "invalid_format":
      if (issue.format === "email") return "نشانی ایمیل نامعتبر است"
      if (issue.format === "url") return "نشانی اینترنتی نامعتبر است"
      if (issue.format === "uuid") return "شناسه نامعتبر است"
=======
      if (kind === "string") return `باید حداکثر ${max} کاراکتر باشد`
      if (kind === "number") return `باید حداکثر ${max} باشد`
      if (kind === "array") return `باید حداکثر ${max} مورد باشد`
      return "مقدار بسیار بزرگ است"
    }

    case "invalid_string":
    case "invalid_format": {
      const format = issue.validation ?? issue.format
      if (format === "email") return "نشانی ایمیل نامعتبر است"
      if (format === "url") return "نشانی اینترنتی نامعتبر است"
      if (format === "uuid") return "شناسه نامعتبر است"
>>>>>>> origin/dfactories/2.3.1
      return "قالب نامعتبر است"

<<<<<<< HEAD
    case "invalid_value":
      return "گزینه نامعتبر است"

    default:
      // not_multiple_of, custom (a refine without a message), unions, keys
      return "مقدار نامعتبر است"
=======
    case "invalid_enum_value":
    case "invalid_value":
      return "گزینه نامعتبر است"

    case "not_multiple_of":
      return "مقدار نامعتبر است"

    case "invalid_date":
      return "تاریخ نامعتبر است"

    default:
      return undefined
>>>>>>> origin/dfactories/2.3.1
  }
}

const panelErrorMap: ErrorMap = (issue, ctx) => ({
  message: (i18n.language === "fa" ? fa(issue) : undefined) ?? ctx?.defaultError,
})

export const installZodErrorMap = () => {
<<<<<<< HEAD
  // Zod 4 calls the map with the issue alone; `undefined` falls through to Zod's own message.
  z.config({
    customError: (issue) => (i18n.language === "fa" ? fa(issue) : undefined),
  })
=======
  // Typed against this repo's zod 3, which always passes `ctx`.
  z.setErrorMap(panelErrorMap as Parameters<typeof z.setErrorMap>[0])
>>>>>>> origin/dfactories/2.3.1
}
