import { describe, expect, it } from "vitest"

import { enableFeedback, isFeedbackEnabled } from "./feedback"

describe("upstream's feedback box", () => {
  // It posts what the operator typed, and the page they were on, to
  // upstream's server: nothing leaves the panel unless the project asked.
  it("is off until the project enables it", () => {
    expect(isFeedbackEnabled()).toBe(false)

    enableFeedback()

    expect(isFeedbackEnabled()).toBe(true)
  })
})
