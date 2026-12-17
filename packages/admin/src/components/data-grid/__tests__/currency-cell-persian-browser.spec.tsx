// @vitest-environment jsdom
/**
 * A price typed into the admin price grid in a Persian-locale browser must
 * save the amount that was typed.
 *
 * The same cell, the same defect and the same harness as the vendor spec of
 * this name (release .47, problem 2): `DataGridCurrencyCell` formats with
 * react-currency-input-field and no `intlConfig`, so in a fa/fa-IR browser it
 * writes arabext digits back into the input, and its parser keeps only ASCII
 * digits. The browser run covered the vendor offer forms; this cell is a copy
 * of the vendor one (same file contents), used by the admin price-list grid.
 *
 * Node fixes its default locale at start-up, so `simulateBrowserLocale` swaps
 * in an `Intl.NumberFormat` whose no-locale path (the one the library takes
 * without `intlConfig`) uses the simulated locale; explicit locales pass
 * through. Each case proves first that `new Intl.NumberFormat()` resolves
 * arabext (or latn).
 * Keys are typed one at a time through the real `useDataGridCell`.
 *
 * The admin panel has no Persian digit normaliser, so Persian digits typed in
 * the open cell reach the input as they are; that is asserted for the Persian
 * browsers only, as it fails in an en-US browser too.
 *
 * The fa-IR and fa cases fail until the .47 fix; the en-US cases are today's
 * behaviour and must keep passing.
 */
import { flexRender, type CellContext } from "@tanstack/react-table"
import type { TFunction } from "i18next"
import { act, useMemo, type ContextType } from "react"
import { createRoot, type Root } from "react-dom/client"
import { useForm, type FieldValues, type UseFormReturn } from "react-hook-form"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { DataGridContext } from "../context/data-grid-context"
import { createDataGridPriceColumns } from "../helpers/create-data-grid-price-columns"

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const RuntimeNumberFormat = Intl.NumberFormat

const setNumberFormat = (value: typeof Intl.NumberFormat) =>
  Object.defineProperty(Intl, "NumberFormat", {
    value,
    configurable: true,
    writable: true,
  })

/** Make `locale` this runtime's default locale, as a browser's UI locale is. */
const simulateBrowserLocale = (locale: string) => {
  class BrowserDefaultNumberFormat extends RuntimeNumberFormat {
    constructor(
      locales?: string | string[],
      options?: Intl.NumberFormatOptions,
    ) {
      super(locales ?? locale, options)
    }
  }
  setNumberFormat(BrowserDefaultNumberFormat as typeof Intl.NumberFormat)
  vi.spyOn(navigator, "language", "get").mockReturnValue(locale)
  vi.spyOn(navigator, "languages", "get").mockReturnValue([locale])
}

const BROWSERS = [
  { locale: "fa-IR", numberingSystem: "arabext", sample: "۱۲۵٬۰۰۰" },
  { locale: "fa", numberingSystem: "arabext", sample: "۱۲۵٬۰۰۰" },
  { locale: "en-US", numberingSystem: "latn", sample: "125,000" },
] as const

type Row = Record<string, unknown>

// use-price-list-grid-columns.tsx, the admin price-list grid (create and edit).
const PRICE_LIST = {
  getFieldName: (context: CellContext<Row, unknown>, value: string) =>
    context.column.id?.startsWith("currency_prices")
      ? `offers.${(context.row.original as { offer_id: string }).offer_id}.currency_prices.${value}.amount`
      : `offers.${(context.row.original as { offer_id: string }).offer_id}.region_prices.${value}.amount`,
  row: { offer_id: "offer_1" },
  defaultValues: {
    offers: { offer_1: { currency_prices: { irr: { amount: 100000 } } } },
  },
  existing: 100000,
}

const noop = () => undefined

const t = ((key: string) => key) as unknown as TFunction

let root: Root | undefined
let host: HTMLElement | undefined

/** Render the price cell as `DataGridRoot` does, as the grid's selected cell. */
const mountPriceCell = async () => {
  const [column] = createDataGridPriceColumns<Row, FieldValues>({
    currencies: ["irr"],
    getFieldName: PRICE_LIST.getFieldName as never,
    t,
  })
  const meta = column.meta as {
    field: (context: CellContext<Row, unknown>) => string
    type: "number"
  }
  const context = {
    row: { index: 0, original: PRICE_LIST.row },
    column: { id: column.id },
    rowIndex: 0,
    columnIndex: 0,
  } as unknown as CellContext<Row, unknown>
  const field = meta.field(context)

  let form: UseFormReturn<FieldValues> | undefined

  const Grid = () => {
    const rhf = useForm<FieldValues>({
      defaultValues: PRICE_LIST.defaultValues,
    })
    form = rhf
    const grid = useMemo(
      () =>
        ({
          anchor: { row: 0, col: 0 },
          trapActive: false,
          setTrapActive: noop,
          errors: {},
          getIsCellSelected: () => true,
          getIsCellDragSelected: () => false,
          setIsEditing: noop,
          setIsSelecting: noop,
          setRangeEnd: noop,
          setSingleRange: noop,
          register: rhf.register,
          control: rhf.control,
          // As `useDataGridCellHandlers` does, minus the undo history.
          getInputChangeHandler: (path: string) => (next: unknown) =>
            rhf.setValue(path, next, { shouldDirty: true, shouldTouch: true }),
          getWrapperFocusHandler: () => noop,
          getWrapperMouseOverHandler: () => undefined,
          getCellMetadata: () => ({
            id: "0:0",
            field,
            type: meta.type,
            inputAttributes: {
              "data-row": 0,
              "data-col": 0,
              "data-cell-id": "0:0",
              "data-field": field,
            },
            innerAttributes: { "data-container-id": "0:0" },
          }),
          getCellErrorMetadata: () => ({ field, accessor: null }),
          navigateToField: noop,
        }) as unknown as ContextType<typeof DataGridContext>,
      [rhf],
    )

    return (
      <DataGridContext.Provider value={grid}>
        {flexRender(column.cell, context)}
      </DataGridContext.Provider>
    )
  }

  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
  await act(async () => root?.render(<Grid />))

  const cell = host.querySelector<HTMLElement>("[data-container-id]")
  const input = host.querySelector<HTMLInputElement>("input")
  if (!cell || !input || !form) {
    throw new Error("the price cell did not render")
  }
  const rendered = form

  return {
    cell,
    input,
    // The price-list forms send `Number(amount)`.
    amount: () => Number(rendered.getValues(field)),
  }
}

const setNativeValue = Object.getOwnPropertyDescriptor(
  HTMLInputElement.prototype,
  "value",
)!.set!

/** Text arriving in a focused input: spliced in at the caret, then `input`. */
const insertText = async (input: HTMLInputElement, text: string) => {
  const start = input.selectionStart ?? input.value.length
  const end = input.selectionEnd ?? start
  await act(async () => {
    setNativeValue.call(
      input,
      input.value.slice(0, start) + text + input.value.slice(end),
    )
    input.setSelectionRange(start + text.length, start + text.length)
    input.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        data: text,
        inputType: "insertText",
      }),
    )
  })
}

/**
 * One key: keydown on the focused element, then, unless a handler cancelled
 * it, the character goes into a focused input.
 */
const press = async (key: string) => {
  const target = document.activeElement as HTMLElement
  const keydown = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
  })
  await act(async () => {
    target.dispatchEvent(keydown)
  })
  if (!keydown.defaultPrevented && target instanceof HTMLInputElement) {
    await insertText(target, key)
  }
  await act(async () => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keyup", { key, bubbles: true }),
    )
  })
}

type Cell = Awaited<ReturnType<typeof mountPriceCell>>

/** Click the cell once (it is selected, not open), type, leave it. */
const typeOnSelectedCell = async ({ cell, input }: Cell, keys: string) => {
  await act(async () => cell.focus())
  for (const key of keys) {
    await press(key)
  }
  await act(async () => input.blur())
}

/** Double-click the cell (it opens), select what is there, type, leave it. */
const typeInOpenCell = async ({ input }: Cell, keys: string) => {
  await act(async () => input.focus())
  input.setSelectionRange(0, input.value.length)
  for (const key of keys) {
    await press(key)
  }
  await act(async () => input.blur())
}

afterEach(async () => {
  await act(async () => root?.unmount())
  host?.remove()
  root = undefined
  host = undefined
  setNumberFormat(RuntimeNumberFormat)
  vi.restoreAllMocks()
})

describe.each(BROWSERS)(
  "a price-list price typed in a $locale browser",
  (browser) => {
    const persian = browser.numberingSystem === "arabext"

    beforeEach(() => {
      simulateBrowserLocale(browser.locale)
      const resolved = new Intl.NumberFormat().resolvedOptions()
      expect(navigator.language).toBe(browser.locale)
      expect(resolved.locale).toBe(browser.locale)
      expect(resolved.numberingSystem).toBe(browser.numberingSystem)
      expect(new Intl.NumberFormat().format(125000)).toBe(browser.sample)
    })

    it("125000 typed on the selected cell saves 125000", async () => {
      const cell = await mountPriceCell()
      await typeOnSelectedCell(cell, "125000")
      expect(cell.amount()).toBe(125000)
    })

    it("125000 typed in the open cell saves 125000", async () => {
      const cell = await mountPriceCell()
      await typeInOpenCell(cell, "125000")
      expect(cell.amount()).toBe(125000)
    })

    it("125005 typed on the selected cell saves 125005, not 5", async () => {
      const cell = await mountPriceCell()
      await typeOnSelectedCell(cell, "125005")
      expect(cell.amount()).toBe(125005)
    })

    it("entering and leaving the existing price keeps it", async () => {
      const cell = await mountPriceCell()
      await act(async () => cell.input.focus())
      await act(async () => cell.input.blur())
      expect(cell.amount()).toBe(PRICE_LIST.existing)
    })

    // Not asserted for en-US: both fail there too, for reasons that are not the
    // locale (the grid starts editing only on /^[0-9]$/ keys, and the input
    // keeps only ASCII digits). In a Persian browser a Persian keyboard is the
    // normal input.
    if (persian) {
      it("۱۲۵۰۰۰ typed on the selected cell saves 125000", async () => {
        const cell = await mountPriceCell()
        await typeOnSelectedCell(cell, "۱۲۵۰۰۰")
        expect(cell.amount()).toBe(125000)
      })

      it("۱۲۵۰۰۰ typed in the open cell saves 125000", async () => {
        const cell = await mountPriceCell()
        await typeInOpenCell(cell, "۱۲۵۰۰۰")
        expect(cell.amount()).toBe(125000)
      })
    }
  },
)
