import { describe, expect, test } from "vitest"

import { isHtml, isSameRichText, plainTextToHtml } from "./rich-text"

describe("rich-text helpers", () => {
  test("isHtml detects markup only", () => {
    expect(isHtml("<p>x</p>")).toBe(true)
    expect(isHtml("5 < 6 and 7 > 3")).toBe(false)
    expect(isHtml(null)).toBe(false)
    expect(isHtml("<a".repeat(50000))).toBe(false)
  })

  test("plainTextToHtml converts legacy text to paragraphs", () => {
    expect(plainTextToHtml("One\nline\n\nTwo & <3")).toBe(
      "<p>One<br>line</p><p>Two &amp; &lt;3</p>"
    )
    expect(plainTextToHtml("<p>already</p>")).toBe("<p>already</p>")
    expect(plainTextToHtml(undefined)).toBe("")
  })
})

describe("isSameRichText", () => {
  test("takes the HTML the editor starts from as the stored plain text", () => {
    const stored = "First line\nsecond line\n\nAnother <paragraph"
    expect(isSameRichText(plainTextToHtml(stored), stored)).toBe(true)
    expect(isSameRichText("<p>Stored as HTML</p>", "<p>Stored as HTML</p>")).toBe(true)
    expect(isSameRichText("", null)).toBe(true)
    expect(isSameRichText(stored, stored)).toBe(true)
  })

  test("sees an edit, and a description that was emptied", () => {
    expect(isSameRichText("<p>First line!</p>", "First line")).toBe(false)
    expect(isSameRichText("", "First line")).toBe(false)
  })
})
