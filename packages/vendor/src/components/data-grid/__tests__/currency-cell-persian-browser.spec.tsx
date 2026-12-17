// @vitest-environment jsdom
/**
 * A price typed into an offer form in a Persian-locale browser must save the
 * amount that was typed.
 *
 * ## The defect (release .47, problem 2)
 *
 * Found in Chromium with the browser locale fa-IR or fa, on all three vendor
 * offer forms: create offer («سطوح موجودی و قیمت‌ها»), offer pricing
 * («قیمت‌گذاری») and edit price («ویرایش قیمت»). Each builds its price column
 * with `createDataGridPriceColumns`, so each price is a `DataGridCurrencyCell`.
 *
 * - Typing 125000 left the value "0" (refused, or a 400 from the API); typing
 *   125005 saved an offer at 5 rial with the normal success toast.
 * - Persian digits typed on a selected cell were dropped.
 * - An existing price showed «ناعدد», and entering and leaving the cell wrote
 *   the Persian-digit string back into the form.
 *
 * The cell renders react-currency-input-field 4.0.6 and calls its
 * `formatValue`, both without `intlConfig`. The library then formats with
 * `new Intl.NumberFormat()` / `new Intl.NumberFormat(undefined, …)`: the
 * runtime's DEFAULT locale, which in a browser is the browser's locale. Under
 * fa that is arabext digits («۱۲۵٬۰۰۰»), which the cell writes back into the
 * input, and which the library's own parser (ASCII `\d` only) cannot read.
 *
 * ## How the Persian browser is simulated
 *
 * Node fixes its default locale at start-up, so `simulateBrowserLocale` swaps
 * in an `Intl.NumberFormat` whose no-locale path uses the simulated locale;
 * any explicit locale passes through untouched (an `intlConfig` fix is not
 * second-guessed). `navigator.language` follows. Every case first proves that
 * the no-argument constructor really resolves arabext (or latn for en-US), so
 * none can pass vacuously.
 *
 * The cell is the real one, driven through the real `useDataGridCell` (a hand
 * built grid context stands in for `DataGridRoot`, whose virtualised rows do
 * not lay out in jsdom), the real column from `createDataGridPriceColumns`
 * with each form's field path, and a real react-hook-form. Keys are typed one
 * at a time, as a keyboard does: each keystroke sees the value the previous
 * render put in the input, which is the feedback loop the defect lives in.
 * The vendor panel's Persian digit normaliser is installed, as the panel does
 * at start-up.
 *
 * The fa-IR and fa cases fail until the .47 fix; the en-US cases are today's
 * behaviour and must keep passing.
 */
import { flexRender, type CellContext } from "@tanstack/react-table"
import type { TFunction } from "i18next"
import { act, useMemo, type ContextType } from "react"
import { createRoot, type Root } from "react-dom/client"
import { useForm, type FieldValues, type UseFormReturn } from "react-hook-form"
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

import { installPersianDigitInput } from "../../../i18n/persian-digit-input"
import { PricingFormSchema } from "../../../pages/offers/[id]/pricing/pricing-form/schema"
import { variantRowHasPrice } from "../../../pages/offers/create/create-offer-form/schema"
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

type OfferForm = {
  name: string
  /** The form's `getFieldName` for its price column, as the form has it. */
  getFieldName: (
    context: CellContext<Row, unknown>,
    currency: string,
  ) => string | null
  row: Row
  defaultValues: FieldValues
  /** What the form's submit would send, through its own gate if exported. */
  amount: (values: FieldValues, field: string) => unknown
  /** The price the form opens with, if any. */
  existing?: number
}

const getPath = (values: FieldValues, field: string) =>
  field
    .split(".")
    .reduce<unknown>((value, key) => (value as Row | undefined)?.[key], values)

const OFFER_FORMS: OfferForm[] = [
  {
    // create-offer-stock-levels-and-prices.tsx; submit: create-offer-form.tsx
    name: "create offer",
    getFieldName: (context, value) =>
      context.column.id?.startsWith("currency_prices")
        ? `variants.${(context.row.original as { __formIndex: number }).__formIndex}.prices.${value}`
        : null,
    row: { __formIndex: 0 },
    defaultValues: { variants: [{ prices: { irr: "" } }] },
    // Submit refuses a row `variantRowHasPrice` rejects, else sends
    // `Number(price) || 0`.
    amount: (values) => {
      const row = values.variants[0]
      return variantRowHasPrice(row, ["irr"])
        ? Number(row.prices.irr)
        : "refused: no price"
    },
  },
  {
    // pricing-form.tsx; schema.ts
    name: "offer pricing",
    getFieldName: (context, value) =>
      context.column.id?.startsWith("currency_prices")
        ? `prices.${context.row.index}.currency_prices.${value}`
        : null,
    row: { id: "offer_1" },
    defaultValues: {
      prices: [{ id: "offer_1", currency_prices: { irr: 100000 } }],
    },
    existing: 100000,
    // Submit sends `Number(amount)` of what `PricingFormSchema` accepts.
    amount: (values) => {
      const parsed = PricingFormSchema.safeParse(values)
      return parsed.success
        ? Number(parsed.data.prices[0].currency_prices.irr)
        : `refused: ${parsed.error.issues[0]?.message}`
    },
  },
  {
    // edit-price/index.tsx; its `parsePrice` (not exported) is a finite
    // `Number(v)`.
    name: "edit price",
    getFieldName: (context, value) =>
      context.column.id?.startsWith("currency_prices")
        ? `rows.${context.row.index}.prices.${value}`
        : null,
    row: { offer_id: "offer_1" },
    defaultValues: {
      rows: [
        {
          offer_id: "offer_1",
          variant_title: "Small",
          prices: { irr: 100000 },
        },
      ],
    },
    existing: 100000,
    amount: (values, field) => Number(getPath(values, field)),
  },
]

const noop = () => undefined

const t = ((key: string) => key) as unknown as TFunction

let root: Root | undefined
let host: HTMLElement | undefined

/** Render the price cell as `DataGridRoot` does, as the grid's selected cell. */
const mountPriceCell = async (offerForm: OfferForm) => {
  const [column] = createDataGridPriceColumns<Row, FieldValues>({
    currencies: ["irr"],
    getFieldName: offerForm.getFieldName as never,
    t,
  })
  const meta = column.meta as {
    field: (context: CellContext<Row, unknown>) => string
    type: "number"
  }
  const context = {
    row: { index: 0, original: offerForm.row },
    column: { id: column.id },
    rowIndex: 0,
    columnIndex: 0,
  } as unknown as CellContext<Row, unknown>
  const field = meta.field(context)

  let form: UseFormReturn<FieldValues> | undefined

  const Grid = () => {
    const rhf = useForm<FieldValues>({ defaultValues: offerForm.defaultValues })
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
    amount: () => offerForm.amount(rendered.getValues(), field),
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

beforeAll(() => {
  installPersianDigitInput()
})

afterEach(async () => {
  await act(async () => root?.unmount())
  host?.remove()
  root = undefined
  host = undefined
  setNumberFormat(RuntimeNumberFormat)
  vi.restoreAllMocks()
})

describe.each(BROWSERS)(
  "an offer price typed in a $locale browser",
  (browser) => {
    const persian = browser.numberingSystem === "arabext"

    beforeEach(() => {
      simulateBrowserLocale(browser.locale)
      // Proof the simulation took, from what the library itself calls.
      const resolved = new Intl.NumberFormat().resolvedOptions()
      expect(navigator.language).toBe(browser.locale)
      expect(resolved.locale).toBe(browser.locale)
      expect(resolved.numberingSystem).toBe(browser.numberingSystem)
      expect(new Intl.NumberFormat().format(125000)).toBe(browser.sample)
    })

    describe.each(OFFER_FORMS)("$name", (offerForm) => {
      it("125000 typed on the selected cell saves 125000", async () => {
        const cell = await mountPriceCell(offerForm)
        await typeOnSelectedCell(cell, "125000")
        expect(cell.amount()).toBe(125000)
      })

      it("125000 typed in the open cell saves 125000", async () => {
        const cell = await mountPriceCell(offerForm)
        await typeInOpenCell(cell, "125000")
        expect(cell.amount()).toBe(125000)
      })

      it("125005 typed on the selected cell saves 125005, not 5", async () => {
        const cell = await mountPriceCell(offerForm)
        await typeOnSelectedCell(cell, "125005")
        expect(cell.amount()).toBe(125005)
      })

      it("۱۲۵۰۰۰ typed in the open cell saves 125000", async () => {
        const cell = await mountPriceCell(offerForm)
        await typeInOpenCell(cell, "۱۲۵۰۰۰")
        expect(cell.amount()).toBe(125000)
      })

      if (offerForm.existing !== undefined) {
        it("entering and leaving the existing price keeps it", async () => {
          const cell = await mountPriceCell(offerForm)
          await act(async () => cell.input.focus())
          await act(async () => cell.input.blur())
          expect(cell.amount()).toBe(offerForm.existing)
        })
      }

      // Not asserted for en-US: it fails there too, for a reason that is not the
      // locale (the grid starts editing only on /^[0-9]$/ keys). In a Persian
      // browser a Persian keyboard is the normal input.
      if (persian) {
        it("۱۲۵۰۰۰ typed on the selected cell saves 125000", async () => {
          const cell = await mountPriceCell(offerForm)
          await typeOnSelectedCell(cell, "۱۲۵۰۰۰")
          expect(cell.amount()).toBe(125000)
        })
      }
    })
  },
)
