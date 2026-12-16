// @vitest-environment jsdom
/**
 * A tax rate typed in a Persian-locale browser must save the rate typed
 * (release .47).
 *
 * `PercentageInput` renders react-currency-input-field with no `intlConfig`,
 * so in a fa or fa-IR browser it formats with arabext digits and its parser
 * (ASCII digits only) then drops them. Every tax region and tax override form
 * reads it the same way, `{ value, float: values.float }`, which is what is
 * driven here.
 */
import { useState } from "react"
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest"

import {
  BROWSERS,
  cleanup,
  render,
  simulateBrowser,
  typeInto,
} from "../../../../__tests__/persian-browser"
import { installPersianDigitInput } from "../../../../i18n/persian-digit-input"
import { PercentageInput } from "../percentage-input"

type Rate = { value?: string; float?: number | null }

let saved: Rate = {}

const TaxRate = ({ initial }: { initial?: string }) => {
  const [rate, setRate] = useState<Rate>({ value: initial })
  return (
    <PercentageInput
      name="rate"
      value={rate.value}
      onValueChange={(value, _name, values) => {
        saved = { value, float: values?.float }
        setRate(saved)
      }}
    />
  )
}

const rateInput = (host: HTMLElement) => {
  const input = host.querySelector<HTMLInputElement>('input[name="rate"]')
  if (!input) {
    throw new Error("the rate input did not render")
  }
  return input
}

beforeAll(() => {
  installPersianDigitInput()
})

afterEach(async () => {
  await cleanup()
  saved = {}
})

describe.each(BROWSERS)("a tax rate typed in a $locale browser", (browser) => {
  beforeEach(() => simulateBrowser(browser))

  it("12 saves 12", async () => {
    const host = await render(<TaxRate />)
    await typeInto(rateInput(host), "12")
    expect(saved.float).toBe(12)
  })

  it("9.5 saves 9.5", async () => {
    const host = await render(<TaxRate />)
    await typeInto(rateInput(host), "9.5")
    expect(saved.float).toBe(9.5)
  })

  it("entering and leaving a rate of 12.5 keeps it", async () => {
    const host = await render(<TaxRate initial="12.5" />)
    await typeInto(rateInput(host), "")
    expect(rateInput(host).value).toBe("12.50")
    expect(saved.float === undefined ? 12.5 : saved.float).toBe(12.5)
  })

  if (browser.persian) {
    it("۹٫۵ saves 9.5", async () => {
      const host = await render(<TaxRate />)
      await typeInto(rateInput(host), "۹٫۵")
      expect(saved.float).toBe(9.5)
    })
  }
})
