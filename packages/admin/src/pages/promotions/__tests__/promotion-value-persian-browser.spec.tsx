// @vitest-environment jsdom
/**
 * A fixed promotion value typed in a Persian-locale browser must set the
 * amount typed (release .47).
 *
 * The create promotion form's fixed amount is @medusajs/ui's CurrencyInput,
 * read as `values.value`. That input formats with the browser's locale and
 * parses ASCII digits only, so in a fa or fa-IR browser each keystroke erases
 * the digits before it.
 *
 * The details tab is the real one; the tabbed form, the store picker, the
 * rule fields and the translation are stubbed.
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
import { PromotionDetailsTab } from "../promotion-create/components/create-promotion-form/promotion-details-tab"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  Trans: ({ i18nKey }: { i18nKey: string }) => <>{i18nKey}</>,
}))
vi.mock("../../../components/tabbed-form/tabbed-form", async () => {
  const { useFormContext } =
    await vi.importActual<typeof import("react-hook-form")>("react-hook-form")
  return { useTabbedForm: useFormContext }
})
vi.mock("@mercurjs/dashboard-shared", () => ({
  SwitchBox: () => null,
  // An operator whose role may edit promotions.
  usePermissionGate: () => ({ denied: false }),
}))
vi.mock("../../../components/inputs/combobox", () => ({
  Combobox: () => null,
}))
vi.mock("../../../hooks/use-combobox-data", () => ({
  useComboboxData: () => ({ options: [] }),
}))
vi.mock("../../../lib/client", () => ({ sdk: {} }))
vi.mock("../common/edit-rules/components/rules-form-field", () => ({
  RulesFormField: () => null,
}))

let promotion: UseFormReturn | undefined

const Details = () => {
  const form = useForm({
    defaultValues: {
      is_automatic: "false",
      code: "ZZ",
      type: "standard",
      status: "draft",
      is_tax_inclusive: false,
      rules: [],
      application_method: {
        type: "fixed",
        currency_code: "irr",
        allocation: "each",
        target_type: "items",
        max_quantity: 1,
        target_rules: [],
        buy_rules: [],
      },
    },
  })
  promotion = form as unknown as UseFormReturn
  return (
    <TooltipProvider>
      <FormProvider {...form}>
        <PromotionDetailsTab />
      </FormProvider>
    </TooltipProvider>
  )
}

const valueInput = (host: HTMLElement) => {
  const input = host.querySelector<HTMLInputElement>(
    'input[name="application_method.value"]',
  )
  if (!input) {
    throw new Error("the value input did not render")
  }
  return input
}

const value = () => Number(promotion?.getValues("application_method.value"))

afterEach(async () => {
  await cleanup()
  promotion = undefined
})

describe.each(BROWSERS)("a fixed promotion value typed in a $locale browser", (browser) => {
  beforeEach(() => simulateBrowser(browser))

  it("125000 sets 125000", async () => {
    const host = await render(<Details />)
    await typeInto(valueInput(host), "125000")
    expect(value()).toBe(125000)
  })

  it("125005 sets 125005, not 5", async () => {
    const host = await render(<Details />)
    await typeInto(valueInput(host), "125005")
    expect(value()).toBe(125005)
  })

  if (browser.persian) {
    it("۱۲۵۰۰۰ sets 125000", async () => {
      const host = await render(<Details />)
      await typeInto(valueInput(host), "۱۲۵۰۰۰")
      expect(value()).toBe(125000)
    })
  }
})
