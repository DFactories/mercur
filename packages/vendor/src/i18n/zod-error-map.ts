/*
 * Persian (fa) error map for Zod.
 *
 * Form validation messages across the panel — both our own custom forms and the
 * compiled @mercurjs/vendor bundle's forms (login, register, onboarding, …) —
 * come from Zod's default English messages. Zod 4 keeps its configuration on
 * `globalThis`, so registering ONE error map here translates validation errors
 * in every form.
 *
 * It is language-aware: when the active language isn't Persian the map returns
 * nothing and Zod's own message is used, so English (or any future locale) is
 * left untouched. A field with its own message never reaches the map.
 */
import { z } from "zod"
import i18n from "i18next"

const fa = (issue: z.core.$ZodRawIssue): string => {
  switch (issue.code) {
    case "invalid_type":
      if (issue.input === undefined || issue.input === null) {
        return "این فیلد الزامی است"
      }
      if (issue.expected === "date") return "تاریخ نامعتبر است"
      if (issue.expected === "int") return "مقدار باید یک عدد صحیح باشد"
      if (issue.expected === "number") return "مقدار باید یک عدد باشد"
      return "مقدار نامعتبر است"

    case "too_small": {
      const min = issue.minimum
      if (issue.origin === "string") {
        if (min === 1) return "این فیلد الزامی است"
        return `باید حداقل ${min} کاراکتر باشد`
      }
      if (issue.origin === "number") {
        return issue.inclusive ? `باید حداقل ${min} باشد` : `باید بیشتر از ${min} باشد`
      }
      if (issue.origin === "array") return `باید حداقل ${min} مورد باشد`
      return "مقدار بسیار کوچک است"
    }

    case "too_big": {
      const max = issue.maximum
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
      return "قالب نامعتبر است"

    case "invalid_value":
      return "گزینه نامعتبر است"

    default:
      // not_multiple_of, custom (a refine without a message), unions, keys
      return "مقدار نامعتبر است"
  }
}

export const installZodErrorMap = () => {
  // Zod 4 calls the map with the issue alone; `undefined` falls through to Zod's own message.
  z.config({
    customError: (issue) => (i18n.language === "fa" ? fa(issue) : undefined),
  })
}
