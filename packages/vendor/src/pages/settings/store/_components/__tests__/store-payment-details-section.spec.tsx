import fs from "fs"
import i18n from "i18next"
import path from "path"
import { renderToStaticMarkup } from "react-dom/server"
import { initReactI18next } from "react-i18next"
import { beforeAll, describe, expect, it, vi } from "vitest"

import fa from "../../../../../i18n/translations/fa.json"

// Vite's virtual module, which dashboard-shared reads and only a panel build has.
vi.mock("virtual:mercur/config", () => ({ default: {} }))
// The menu links into the router; the stand-in shows what its action asks.
vi.mock("@components/common/action-menu", () => ({
  ActionMenu: ({
    groups,
  }: {
    groups: { actions: { permission?: string }[] }[]
  }) => <span>{`action-menu asks ${groups[0].actions[0].permission}`}</span>,
}))

import { StorePaymentDetailsSection } from "../store-payment-details-section"

beforeAll(async () => {
  await i18n.use(initReactI18next).init({
    lng: "fa",
    resources: { fa: { translation: fa } },
    interpolation: { escapeValue: false },
  })
})

/**
 * The bank details are saved through `POST /vendor/sellers/:id/payment-details`,
 * which asks `seller_payment_details:edit`, not `store:edit` (core's
 * vendor/sellers/middlewares.ts): Accounting holds the first and not the
 * second, the assisted-onboarding operator the second and not the first.
 */
describe("StorePaymentDetailsSection", () => {
  it("asks the bank-details right for the edit, on the action and on its route", () => {
    const routeMap = fs.readFileSync(
      path.resolve(__dirname, "../../../../../get-route-map.tsx"),
      "utf-8"
    )

    expect(
      renderToStaticMarkup(
        <StorePaymentDetailsSection seller={{ payment_details: null } as never} />
      )
    ).toContain("action-menu asks seller_payment_details:edit")
    expect(routeMap).toMatch(
      /path: "payment-details",\s*handle: \{ permissions: "seller_payment_details:edit" \}/
    )
  })
})
