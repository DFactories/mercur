// @vitest-environment jsdom
/**
 * A fixed commission typed in a Persian-locale browser must save the amount
 * typed (release .47).
 *
 * The per-currency fixed amount is @medusajs/ui's CurrencyInput, which formats
 * with the browser's locale and parses ASCII digits only: in a fa or fa-IR
 * browser each keystroke erases the digits before it.
 */
import { TooltipProvider } from "@medusajs/ui"
import { FormProvider, useForm, type UseFormReturn } from "react-hook-form"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  BROWSERS,
  cleanup,
  render,
  simulateBrowser,
  typeInto,
} from "../../../__tests__/persian-browser"
import { CommissionValueFields } from "../common/components/commission-value-fields"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

let commission: UseFormReturn | undefined

const FixedCommission = () => {
  const form = useForm({ defaultValues: { fixed_values: { irr: 50000 } } })
  commission = form as unknown as UseFormReturn
  return (
    <TooltipProvider>
      <FormProvider {...form}>
        <CommissionValueFields
          control={form.control}
          type="fixed"
          currencies={["irr"]}
        />
      </FormProvider>
    </TooltipProvider>
  )
}

const amountInput = (host: HTMLElement) => {
  const input = host.querySelector<HTMLInputElement>(
    'input[name="fixed_values.irr"]',
  )
  if (!input) {
    throw new Error("the amount input did not render")
  }
  return input
}

afterEach(async () => {
  await cleanup()
  commission = undefined
})

describe.each(BROWSERS)("a fixed commission typed in a $locale browser", (browser) => {
  beforeEach(() => simulateBrowser(browser))

  it("125000 sets 125000", async () => {
    const host = await render(<FixedCommission />)
    await typeInto(amountInput(host), "125000")
    expect(commission?.getValues("fixed_values.irr")).toBe(125000)
  })

  it("125005 sets 125005, not 5", async () => {
    const host = await render(<FixedCommission />)
    await typeInto(amountInput(host), "125005")
    expect(commission?.getValues("fixed_values.irr")).toBe(125005)
  })

  if (browser.persian) {
    it("۱۲۵۰۰۰ sets 125000", async () => {
      const host = await render(<FixedCommission />)
      await typeInto(amountInput(host), "۱۲۵۰۰۰")
      expect(commission?.getValues("fixed_values.irr")).toBe(125000)
    })
  }
})
