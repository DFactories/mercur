import i18n from "i18next"
import { expect, test, vi } from "vitest"
import { z } from "zod"

import { I18n } from "../i18n"

// Vite's virtual modules, which only a panel build has.
vi.mock("virtual:mercur/i18n", () => ({ default: {} }))
vi.mock("virtual:mercur/config", () => ({ default: { i18n: { defaultLanguage: "fa" } } }))

// The map works only once the panel installs it: without that a Persian admin
// read zod's English ("Invalid input: expected string, received undefined").
test("the panel's i18n setup words zod's messages in Persian", async () => {
  I18n()
  await vi.waitFor(() => expect(i18n.language).toBe("fa"))

  expect(z.string().safeParse(undefined).error?.issues[0]?.message).toBe("این فیلد الزامی است")
})
