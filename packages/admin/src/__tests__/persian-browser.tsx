/**
 * What the Persian-browser input specs share (release .47).
 *
 * react-currency-input-field, and @medusajs/ui's CurrencyInput on top of it,
 * format with `new Intl.NumberFormat()` / `new Intl.NumberFormat(undefined, …)`
 * when given no `intlConfig`: the runtime's default locale, which in a browser
 * is the browser's locale. Node fixes its default locale at start-up, so
 * `simulateBrowser` swaps in an `Intl.NumberFormat` whose no-locale path uses
 * the simulated locale (explicit locales pass through) and proves it took.
 *
 * Keys are typed one at a time, as a keyboard does: each keystroke sees the
 * value the previous render put in the input, which is where the defect lives.
 */
import { flexRender, type CellContext } from "@tanstack/react-table"
import { act, useMemo, type ContextType, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { useForm, type FieldValues, type UseFormReturn } from "react-hook-form"
import { expect, vi } from "vitest"

import { DataGridContext } from "../components/data-grid/context/data-grid-context"

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

export const BROWSERS = [
  { locale: "fa-IR", persian: true, sample: "۱۲۵٬۰۰۰" },
  { locale: "fa", persian: true, sample: "۱۲۵٬۰۰۰" },
  { locale: "en-US", persian: false, sample: "125,000" },
] as const

export type Browser = (typeof BROWSERS)[number]

const RuntimeNumberFormat = Intl.NumberFormat

const setNumberFormat = (value: typeof Intl.NumberFormat) =>
  Object.defineProperty(Intl, "NumberFormat", {
    value,
    configurable: true,
    writable: true,
  })

/** Make the browser's locale this runtime's default locale, and prove it. */
export const simulateBrowser = (browser: Browser) => {
  class BrowserDefaultNumberFormat extends RuntimeNumberFormat {
    constructor(
      locales?: string | string[],
      options?: Intl.NumberFormatOptions,
    ) {
      super(locales ?? browser.locale, options)
    }
  }
  setNumberFormat(BrowserDefaultNumberFormat as typeof Intl.NumberFormat)
  vi.spyOn(navigator, "language", "get").mockReturnValue(browser.locale)
  vi.spyOn(navigator, "languages", "get").mockReturnValue([browser.locale])
  expect(new Intl.NumberFormat().format(125000)).toBe(browser.sample)
}

let root: Root | undefined
let host: HTMLElement | undefined

export const render = async (ui: ReactNode) => {
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
  await act(async () => root?.render(ui))
  return host
}

export const cleanup = async () => {
  await act(async () => root?.unmount())
  host?.remove()
  root = undefined
  host = undefined
  setNumberFormat(RuntimeNumberFormat)
  vi.restoreAllMocks()
}

const setNativeValue = Object.getOwnPropertyDescriptor(
  HTMLInputElement.prototype,
  "value",
)!.set!

/**
 * Text arriving in a focused input: spliced in at the caret, then `input`.
 * A `type="number"` input has no caret API, so the text is appended.
 */
export const insertText = async (input: HTMLInputElement, text: string) => {
  const hasCaret = input.selectionStart != null
  const start = input.selectionStart ?? input.value.length
  const end = input.selectionEnd ?? start
  await act(async () => {
    setNativeValue.call(
      input,
      input.value.slice(0, start) + text + input.value.slice(end),
    )
    if (hasCaret) {
      input.setSelectionRange(start + text.length, start + text.length)
    }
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
export const press = async (key: string) => {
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

/** Click into the field, select what is in it, type `keys`, leave it. */
export const typeInto = async (input: HTMLInputElement, keys: string) => {
  await act(async () => input.focus())
  if (input.selectionStart != null) {
    input.setSelectionRange(0, input.value.length)
  }
  for (const key of keys) {
    // oxlint-disable-next-line no-await-in-loop -- one keystroke at a time
    await press(key)
  }
  await act(async () => input.blur())
}

const noop = () => undefined

type Row = Record<string, unknown>

/**
 * Render one grid cell as `DataGridRoot` does, as the grid's selected cell: a
 * hand-built grid context (its virtualised rows do not lay out in jsdom) whose
 * change handler is `setValue`, as `useDataGridCellHandlers` does minus undo.
 */
export const mountGridCell = async ({
  cell,
  field,
  type,
  row = {},
  defaultValues,
  wrap = (children) => children,
}: {
  cell: (context: CellContext<Row, unknown>) => ReactNode
  field: string
  type: "number" | "togglable-number"
  row?: Row
  defaultValues: FieldValues
  wrap?: (children: ReactNode) => ReactNode
}) => {
  const context = {
    row: { index: 0, original: row },
    column: { id: field },
    rowIndex: 0,
    columnIndex: 0,
  } as unknown as CellContext<Row, unknown>

  let form: UseFormReturn<FieldValues> | undefined

  const Grid = () => {
    const rhf = useForm<FieldValues>({ defaultValues })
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
          getInputChangeHandler: (path: string) => (next: unknown) =>
            rhf.setValue(path, next, { shouldDirty: true, shouldTouch: true }),
          getWrapperFocusHandler: () => noop,
          getWrapperMouseOverHandler: () => undefined,
          getCellMetadata: () => ({
            id: "0:0",
            field,
            type,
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
        {wrap(flexRender(cell, context))}
      </DataGridContext.Provider>
    )
  }

  const rendered = await render(<Grid />)
  const container = rendered.querySelector<HTMLElement>("[data-container-id]")
  const input = rendered.querySelector<HTMLInputElement>(
    `input[data-field="${field}"]`,
  )
  if (!container || !input || !form) {
    throw new Error("the cell did not render")
  }
  const values = form

  return {
    container,
    input,
    value: () => values.getValues(field),
  }
}

export type GridCell = Awaited<ReturnType<typeof mountGridCell>>

/** Click the cell once (it is selected, not open), type, leave it. */
export const typeOnSelectedCell = async (
  { container, input }: GridCell,
  keys: string,
) => {
  await act(async () => container.focus())
  for (const key of keys) {
    // oxlint-disable-next-line no-await-in-loop -- one keystroke at a time
    await press(key)
  }
  await act(async () => input.blur())
}
