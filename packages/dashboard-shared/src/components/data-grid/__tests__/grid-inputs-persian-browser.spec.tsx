// @vitest-environment jsdom
/**
 * The shared data grid's number inputs used from a Persian-locale browser
 * (release .47), beyond the price cell.
 *
 * - On a selected cell, `useDataGridCell` lets only ASCII digits open a number
 *   cell, so a Persian digit typed there is dropped. A cell whose input is a
 *   native number input may keep refusing them, but must not save another
 *   number.
 * - A paste goes through `convertArrayToPrimitive`, whose `Number(...)` cannot
 *   read Persian digits and throws.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import {
  BROWSERS,
  cleanup,
  mountGridCell,
  simulateBrowser,
  typeOnSelectedCell,
} from "../../../__tests__/persian-browser"
import { DataGridNumberCell } from "../components/data-grid-number-cell"
import { convertArrayToPrimitive } from "../hooks/use-data-grid-form-handlers"

const mountMinimum = () =>
  mountGridCell({
    field: "minimum",
    type: "number",
    defaultValues: { minimum: 10 },
    cell: (context) => <DataGridNumberCell context={context} />,
  })

afterEach(async () => {
  await cleanup()
})

describe.each(BROWSERS)("the data grid in a $locale browser", (browser) => {
  beforeEach(() => simulateBrowser(browser))

  it("125 typed on a selected number cell saves 125", async () => {
    const cell = await mountMinimum()
    await typeOnSelectedCell(cell, "125")
    expect(Number(cell.value())).toBe(125)
  })

  if (browser.persian) {
    // A native number input cannot take the Persian digits typed after the
    // first, so the cell may refuse them, but never saves another number.
    it("۱۲۵ typed on a selected number cell saves 125 or leaves 10", async () => {
      const cell = await mountMinimum()
      await typeOnSelectedCell(cell, "۱۲۵")
      expect([10, 125]).toContain(Number(cell.value()))
    })
  }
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
