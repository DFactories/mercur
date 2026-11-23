import i18n from "i18next"
import { expect, test, vi } from "vitest"

import fa from "../../../../../i18n/translations/fa.json"

vi.mock("@hooks/api/sellers", () => ({}))
// Vite's virtual module, which the panel's client reads and only a panel build has.
vi.mock("virtual:mercur/config", () => ({ default: {} }))

// Zod 4 dropped `required_error`: the form's own message was ignored and an
// empty start date read zod's default instead.
// The import inside compiles the form's module graph against the test's own
// clock: over vitest's 5 s on a loaded machine, as its vendor twin (8731f99fc).
test("an empty start date reads the form's own message", { timeout: 30_000 }, async () => {
  await i18n.init({ lng: "fa", resources: { fa: { translation: fa } } })
  // The schema reads its message from i18n when the module loads.
  const { StoreClosureSchema } = await import("../store-closure-form")

  const result = StoreClosureSchema.safeParse({ closed_from: null, closed_to: null })

  expect(result.error?.issues.map((issue) => issue.message)).toEqual([
    fa.store.scheduledClosure.validation.closedFromRequired,
  ])
})
