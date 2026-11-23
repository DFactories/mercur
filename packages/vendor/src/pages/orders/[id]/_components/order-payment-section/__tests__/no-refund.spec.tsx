import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { TooltipProvider } from "@medusajs/ui"
import i18n from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { initReactI18next } from "react-i18next"
import { beforeAll, describe, expect, it, vi } from "vitest"

import fa from "../../../../../../i18n/translations/fa.json"

// Vite's virtual module, which dashboard-shared reads and only a panel build has.
vi.mock("virtual:mercur/config", () => ({ default: {} }))
// The stand-in prints what each action of a menu would do.
vi.mock("@components/common/action-menu", () => ({
  ActionMenu: ({
    groups,
  }: {
    groups: { actions: { permission?: string; to?: string }[] }[]
  }) => (
    <span>
      {groups
        .flatMap((group) => group.actions)
        .map((action) => `action ${action.permission} ${action.to}`)
        .join(" ")}
    </span>
  ),
}))

import { OrderPaymentSection } from "../order-payment-section"

beforeAll(async () => {
  await i18n.use(initReactI18next).init({
    lng: "fa",
    resources: { fa: { translation: fa } },
    interpolation: { escapeValue: false },
  })
})

const ordersDir = join(__dirname, "..", "..", "..", "..")
const source = (...segments: string[]) =>
  readFileSync(join(ordersDir, ...segments), "utf8")

/**
 * Refunds are the operator's alone (owner's decision 11, 2026-11-23): the
 * operator refunds from the admin, after a cancel or a dispute decision. The
 * producer's panel offered a refund on every captured payment, a canceled
 * order's included, and the server no longer has the route it called.
 */
describe("a producer's order page", () => {
  it("offers no refund of a captured payment, even on a canceled order", () => {
    const order = {
      id: "order_01",
      status: "canceled",
      currency_code: "irr",
      payment_status: "captured",
      payment_collections: [
        {
          id: "pay_col_01",
          status: "captured",
          amount: 500000,
          captured_amount: 500000,
          refunded_amount: 0,
          payments: [
            {
              id: "pay_01",
              amount: 500000,
              currency_code: "irr",
              provider_id: "pp_system_default",
              created_at: "2026-11-20T10:00:00.000Z",
              captured_at: "2026-11-20T10:05:00.000Z",
              canceled_at: null,
              refunds: [],
            },
          ],
        },
      ],
    }

    const html = renderToStaticMarkup(
      <TooltipProvider>
        <OrderPaymentSection order={order as never} />
      </TooltipProvider>
    )

    expect(html).toContain('data-testid="payment-row-pay_01"')
    expect(html).not.toContain("/refund")
    expect(html).not.toContain("payments:edit")
  })

  it("has no refund page, and no other section links to one", () => {
    expect(existsSync(join(ordersDir, "[id]", "refund"))).toBe(false)
    expect(
      readFileSync(join(ordersDir, "..", "..", "get-route-map.tsx"), "utf8")
    ).not.toContain("pages/orders/[id]/refund")
    expect(
      source(
        "[id]",
        "_components",
        "order-summary-section",
        "order-summary-section.tsx"
      )
    ).not.toContain("/refund")
  })
})
