// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, test, vi } from "vitest"

import { RichTextEditor } from "./rich-text-editor"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => {
  document.body.innerHTML = ""
})

test.each([
  ['a "quoted" word', "plain text with quotes"],
  ["two  spaces\r\nand a line", "plain text with odd spacing"],
  ['<p>see <a href="https://example.com">this</a></p>', "a link without rel"],
])("reports no change for %j before anyone types (%s)", async (stored) => {
  const onChange = vi.fn()
  const host = document.body.appendChild(document.createElement("div"))
  const root = createRoot(host)
  const show = (disabled: boolean) =>
    act(async () => {
      root.render(
        <TooltipProvider>
          <RichTextEditor value={stored} onChange={onChange} disabled={disabled} />
        </TooltipProvider>
      )
    })

  await show(false)
  await show(true)
  await show(false)

  expect(host.querySelector("[contenteditable='true']")).not.toBeNull()
  expect(onChange).not.toHaveBeenCalled()

  await act(async () => root.unmount())
})
