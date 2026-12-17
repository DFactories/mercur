// @vitest-environment jsdom
/**
 * A shipping price typed in a Persian-locale browser must save the amount typed
 * (release .47).
 *
 * The shipping option price grid's cell is a copy of `DataGridCurrencyCell`:
 * it formats with react-currency-input-field and no `intlConfig`, so in a fa or
 * fa-IR browser it writes arabext digits back into the input and keeps only the
 * last digit typed. The conditional prices drawer uses @medusajs/ui's
 * CurrencyInput, which does the same. Both are the real components, typed into
 * key by key; the drawer shell and the translation are stubbed.
 */
import type { ReactNode } from "react"
import { act } from "react"
import { TooltipProvider } from "@medusajs/ui"
import { FormProvider, useForm, type UseFormReturn } from "react-hook-form"
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

import {
  BROWSERS,
  cleanup,
  mountGridCell,
  render,
  simulateBrowser,
  typeInto,
  typeOnSelectedCell,
} from "../../../../../../__tests__/persian-browser"
import { installPersianDigitInput } from "../../../../../../i18n/persian-digit-input"
import { currencies } from "../../../../../../lib/data/currencies"
import { ConditionalPriceForm } from "../conditional-price-form/conditional-price-form"
import { ShippingOptionPriceCell } from "../shipping-option-price-cell"
import { ShippingOptionPriceProvider } from "../shipping-option-price-provider"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "fa" },
  }),
  Trans: ({ i18nKey }: { i18nKey: string }) => <>{i18nKey}</>,
}))
vi.mock("@mercurjs/dashboard-shared", () => ({
  isTomanCurrency: () => false,
  formatTomanAmount: String,
  getTomanLabel: () => "",
}))
vi.mock("@components/modals", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  return {
    StackedFocusModal: Object.assign(Pass, {
      Content: Pass,
      Header: Pass,
      Body: Pass,
      Title: Pass,
      Description: Pass,
      Footer: Pass,
      Close: Pass,
    }),
  }
})

const FIELD = "region_prices.reg_1"

const priceProvider = (children: ReactNode) => (
  <TooltipProvider>
    <ShippingOptionPriceProvider
      onOpenConditionalPricesModal={() => undefined}
      onCloseConditionalPricesModal={() => undefined}
    >
      {children}
    </ShippingOptionPriceProvider>
  </TooltipProvider>
)

const mountShippingPrice = () =>
  mountGridCell({
    field: FIELD,
    type: "number",
    defaultValues: { region_prices: { reg_1: 100000 } },
    cell: (context) => (
      <ShippingOptionPriceCell
        context={context}
        code="irr"
        header="Iran"
        type="region"
      />
    ),
    wrap: priceProvider,
  })

let shippingForm: UseFormReturn | undefined

const ConditionalPrices = () => {
  const form = useForm({ defaultValues: { region_prices: { reg_1: 100000 } } })
  shippingForm = form as unknown as UseFormReturn
  return (
    <FormProvider {...form}>
      {priceProvider(
        <ConditionalPriceForm
          variant="create"
          info={{
            type: "region",
            field: FIELD,
            name: "Iran",
            currency: currencies.IRR,
          }}
        />,
      )}
    </FormProvider>
  )
}

const named = (host: HTMLElement, name: string) => {
  const found = host.querySelector<HTMLInputElement>(`input[name="${name}"]`)
  if (!found) {
    throw new Error(`no input named ${name}`)
  }
  return found
}

const save = async (host: HTMLElement) => {
  const button = [...host.querySelectorAll("button")].find(
    (b) => b.textContent === "actions.save",
  )
  if (!button) {
    throw new Error("no save button")
  }
  await act(async () => button.click())
}

beforeAll(() => {
  installPersianDigitInput()
})

afterEach(async () => {
  await cleanup()
  shippingForm = undefined
})

describe.each(BROWSERS)("a shipping price typed in a $locale browser", (browser) => {
  beforeEach(() => simulateBrowser(browser))

  describe("the shipping option price grid", () => {
    it("125000 typed on the selected cell saves 125000", async () => {
      const cell = await mountShippingPrice()
      await typeOnSelectedCell(cell, "125000")
      expect(Number(cell.value())).toBe(125000)
    })

    it("125005 typed in the open cell saves 125005, not 5", async () => {
      const cell = await mountShippingPrice()
      await typeInto(cell.input, "125005")
      expect(Number(cell.value())).toBe(125005)
    })

    it("entering and leaving the existing price keeps it", async () => {
      const cell = await mountShippingPrice()
      await act(async () => cell.input.focus())
      await act(async () => cell.input.blur())
      expect(Number(cell.value())).toBe(100000)
    })

    if (browser.persian) {
      it("۱۲۵۰۰۰ typed on the selected cell saves 125000", async () => {
        const cell = await mountShippingPrice()
        await typeOnSelectedCell(cell, "۱۲۵۰۰۰")
        expect(Number(cell.value())).toBe(125000)
      })
    }
  })

  describe("the conditional prices drawer", () => {
    it("a price of 125000 from an order total of 1000000 saves both", async () => {
      const host = await render(<ConditionalPrices />)
      await typeInto(named(host, "prices.0.amount"), "125000")
      await typeInto(named(host, "prices.0.gte"), "1000000")
      await save(host)
      const rules = shippingForm?.getValues(
        "conditional_region_prices.reg_1",
      ) as { amount: string; gte: string }[] | undefined
      expect(Number(rules?.[0]?.amount)).toBe(125000)
      expect(Number(rules?.[0]?.gte)).toBe(1000000)
    })
  })
})
