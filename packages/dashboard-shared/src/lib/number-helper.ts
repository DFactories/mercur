import { toLatinDigits } from "./phone"

/**
 * A number typed or pasted with Persian or Arabic-Indic digits and separators,
 * read as ASCII: «۱۲۵٬۰۰۰» → "125000", «۹٫۵» → "9.5".
 */
export const toLatinNumber = (value: string) =>
  toLatinDigits(value).replace(/٫/g, ".").replace(/٬/g, "")

/**
 * Props for every react-currency-input-field input. Without an `intlConfig`
 * the library formats in the browser's locale, which under fa is Persian
 * digits that its own parser then drops, so the amount saved is not the amount
 * typed.
 */
export const latinDigitInput = {
  intlConfig: { locale: "en-US" },
  transformRawValue: toLatinNumber,
}
