import i18n from "i18next"
import { expect, test, vi } from "vitest"

import fa from "../../../../../i18n/translations/fa.json"

vi.mock("@hooks/api/sellers", () => ({}))
// Vite's virtual module, which the panel's client reads and only a panel build has.
vi.mock("virtual:mercur/config", () => ({ default: {} }))

// Zod 4 dropped `required_error`: the form's own message was ignored and an
// empty start date read zod's default instead.
test("an empty start date reads the form's own message", async () => {
  await i18n.init({ lng: "fa", resources: { fa: { translation: fa } } })
  // The schema reads its message from i18n when the module loads.
  const { StoreClosureSchema } = await import("../store-closure-form")

  const result = StoreClosureSchema.safeParse({ closed_from: null, closed_to: null })

  expect(result.error?.issues.map((issue) => issue.message)).toEqual([
    fa.store.scheduledClosure.validation.closedFromRequired,
  ])
})
