// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import type { Editor } from "@tiptap/react"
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

test("placing the caret in a description that ends in a list is not a change", async () => {
  const stored = "<p>intro</p><ul><li><p>one</p></li></ul>"
  const onChange = vi.fn()
  const host = document.body.appendChild(document.createElement("div"))
  const root = createRoot(host)
  await act(async () => {
    root.render(
      <TooltipProvider>
        <RichTextEditor value={stored} onChange={onChange} />
      </TooltipProvider>
    )
  })
  const { editor } = host.querySelector("[contenteditable='true']") as unknown as {
    editor: Editor
  }

  await act(async () => void editor.commands.setTextSelection(3))
  expect(onChange).not.toHaveBeenCalled()

  await act(async () => void editor.commands.insertContent("!"))
  expect(onChange).toHaveBeenCalledOnce()
  expect(onChange.mock.calls[0][0]).toContain("<p>in!tro</p><ul>")

  await act(async () => root.unmount())
})
