import { expect, test } from "vitest"

import en from "../en.json"
import fa from "../fa.json"

// 2.5.0 renamed what a producer sets up at registration from an "admin
// account" to a "store account"; the Persian hint keeps its own wording (a
// phone is confirmed, no password is set) and follows that one change.
test("the registration hint names the store account in both languages", () => {
  expect(en.register.hint).toContain("store account")
  expect(fa.register.hint).toContain("حساب فروشگاه")
  expect(fa.register.hint).not.toContain("حساب مدیریتی")
})
