// @vitest-environment jsdom
/**
 * The data grid's number inputs used from a Persian-locale browser (release
 * .47). This covers the grid inputs other than the price cell: the stock
 * quantity cell, Persian digits typed on a selected cell, and a paste.
 *
 * - The stock quantity cell (`DataGridTogglableNumberCell`, used by the offer
 *   and inventory stock grids) uses react-currency-input-field with no
 *   `intlConfig`. In a fa or fa-IR browser it writes arabext digits back into
 *   the input and keeps only the last digit typed.
 * - On a selected cell, `useDataGridCell` lets only ASCII digits open a number
 *   cell, so Persian digits typed there are dropped. A cell whose input is a
 *   native number input may keep refusing them, but must not save another
 *   number.
 * - A paste goes through `convertArrayToPrimitive`, whose `Number(...)` cannot
 *   read Persian digits and throws.
 */
import { TooltipProvider } from "@medusajs/ui"
import type { ReactNode } from "react"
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
  simulateBrowser,
  typeInto,
  typeOnSelectedCell,
} from "../../../__tests__/persian-browser"
import { installPersianDigitInput } from "../../../i18n/persian-digit-input"
import { DataGridNumberCell } from "../components/data-grid-number-cell"
import { DataGridTogglableNumberCell } from "../components/data-grid-toggleable-number-cell"
import { convertArrayToPrimitive } from "../hooks/use-data-grid-form-handlers"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

const STOCK = "inventory_items.iitem_1.locations.sloc_1"

const withTooltips = (children: ReactNode) => (
  <TooltipProvider>{children}</TooltipProvider>
)

const mountStock = () =>
  mountGridCell({
    field: STOCK,
    type: "togglable-number",
    defaultValues: {
      inventory_items: {
        iitem_1: { locations: { sloc_1: { quantity: 40, checked: true } } },
      },
    },
    cell: (context) => <DataGridTogglableNumberCell context={context} />,
    wrap: withTooltips,
  })

const quantity = (value: unknown) =>
  Number((value as { quantity: unknown }).quantity)

const mountMinimum = () =>
  mountGridCell({
    field: "minimum",
    type: "number",
    defaultValues: { minimum: 10 },
    cell: (context) => <DataGridNumberCell context={context} />,
  })

beforeAll(() => {
  installPersianDigitInput()
})

afterEach(async () => {
  await cleanup()
})

describe.each(BROWSERS)("the data grid in a $locale browser", (browser) => {
  beforeEach(() => simulateBrowser(browser))

  describe("the stock quantity cell", () => {
    it("1250 typed on the selected cell saves 1250", async () => {
      const cell = await mountStock()
      await typeOnSelectedCell(cell, "1250")
      expect(quantity(cell.value())).toBe(1250)
    })

    it("1205 typed in the open cell saves 1205, not 5", async () => {
      const cell = await mountStock()
      await typeInto(cell.input, "1205")
      expect(quantity(cell.value())).toBe(1205)
    })

    if (browser.persian) {
      it("۱۲۵۰ typed on the selected cell saves 1250", async () => {
        const cell = await mountStock()
        await typeOnSelectedCell(cell, "۱۲۵۰")
        expect(quantity(cell.value())).toBe(1250)
      })
    }
  })

  describe("a number cell", () => {
    it("125 typed on the selected cell saves 125", async () => {
      const cell = await mountMinimum()
      await typeOnSelectedCell(cell, "125")
      expect(Number(cell.value())).toBe(125)
    })

    if (browser.persian) {
      // A native number input cannot take the Persian digits typed after the
      // first, so the cell may refuse them, but never saves another number.
      it("۱۲۵ typed on the selected cell saves 125 or leaves 10", async () => {
        const cell = await mountMinimum()
        await typeOnSelectedCell(cell, "۱۲۵")
        expect([10, 125]).toContain(Number(cell.value()))
      })
    }
  })
})

describe("a paste into number cells", () => {
  it("reads ASCII digits", () => {
    expect(convertArrayToPrimitive(["125000", "9.5"], "number")).toEqual([
      125000, 9.5,
    ])
  })

  it("reads Persian digits", () => {
    expect(convertArrayToPrimitive(["۱۲۵۰۰۰"], "number")).toEqual([125000])
  })

  it("reads Arabic-Indic digits", () => {
    expect(convertArrayToPrimitive(["١٢٥٠٠٠"], "number")).toEqual([125000])
  })

  it("reads a Persian decimal and thousands separator", () => {
    expect(convertArrayToPrimitive(["۹٫۵", "۱۲۵٬۰۰۰"], "number")).toEqual([
      9.5, 125000,
    ])
  })
})
