<<<<<<< HEAD
/**
 * Gets the number of decimal places in a number
 * @param num - The number for which we are getting the number of decimal places
 * @returns The number of decimal places
 *
 * @example
 * getDecimalPlaces(123.456) // 3
 * getDecimalPlaces(42) // 0
 * getDecimalPlaces(10.0000) // 0
 */
export function getNumberOfDecimalPlaces(num: number): number {
  // Convert to string and check if it contains a decimal point
  const str = num.toString()
  if (str.indexOf(".") === -1) {
    return 0
  }
  // Return the length of the part after the decimal point
  return str.split(".")[1].length
=======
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
>>>>>>> origin/dfactories/2.3.1
}
