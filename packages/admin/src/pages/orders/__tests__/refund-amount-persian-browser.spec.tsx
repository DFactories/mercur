// @vitest-environment jsdom
/**
 * A refund typed in a Persian-locale browser must refund the amount typed
 * (release .47).
 *
 * The refund drawer and the balance settlement drawer read @medusajs/ui's
 * CurrencyInput as `{ value, float }` and send `float`. That input formats
 * with the browser's locale and parses ASCII digits only, so in a fa or fa-IR
 * browser each keystroke erases the digits before it.
 *
 * The forms are the real ones, typed into key by key; the drawer, the
 * translation, the route and the mutations are stubbed, and the refund the
 * mutation is asked for is what is asserted.
 */
import type { HttpTypes } from "@medusajs/types"
import { TooltipProvider } from "@medusajs/ui"
import type { ReactNode } from "react"
import { act } from "react"
import type { UseFormReturn } from "react-hook-form"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  BROWSERS,
  cleanup,
  render,
  simulateBrowser,
  typeInto,
} from "../../../__tests__/persian-browser"
import { OrderBalanceSettlementForm } from "../order-balance-settlement/components/order-balance-settlement-form/order-balance-settlement-form"
import { CreateRefundForm } from "../order-create-refund/components/create-refund-form/create-refund-form"

const PAYMENT_ID = "pay_01JABCDEFGHJKMNPQRSTVWXYZ0"

// The settlement type's radio group measures itself; jsdom has no layout.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const refunds = vi.hoisted(() => ({ sent: [] as { amount: number }[] }))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("react-router-dom", () => ({
  useSearchParams: () => [new URLSearchParams({ paymentId: PAYMENT_ID })],
}))
vi.mock("@mercurjs/dashboard-shared", () => ({
  // An operator whose role may refund.
  usePermissionGate: () => ({ denied: false }),
  isTomanCurrency: () => false,
  formatTomanAmount: String,
  getTomanLabel: () => "",
}))
vi.mock("../../../components/modals", async () => {
  const { FormProvider: Provider } =
    await vi.importActual<typeof import("react-hook-form")>("react-hook-form")
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  return {
    RouteDrawer: Object.assign(Pass, {
      Form: ({
        form,
        children,
      }: {
        form: UseFormReturn
        children?: ReactNode
      }) => <Provider {...form}>{children}</Provider>,
      Body: Pass,
      Footer: Pass,
      Close: Pass,
    }),
    useRouteModal: () => ({ handleSuccess: () => undefined }),
  }
})
vi.mock("../../../hooks/api", () => {
  const mutation = () => ({
    mutateAsync: async (payload: { amount: number }) => {
      refunds.sent.push(payload)
    },
    isPending: false,
  })
  return {
    useRefundPayment: mutation,
    useCreateOrderCreditLine: mutation,
    useRefundReasons: () => ({ refund_reasons: [] }),
  }
})

const order = {
  id: "order_1",
  currency_code: "irr",
  summary: { pending_difference: -300000 },
  payment_collections: [
    {
      payments: [
        {
          id: PAYMENT_ID,
          amount: 500000,
          currency_code: "irr",
          provider_id: "pp_system_default",
          refunds: [],
        },
      ],
    },
  ],
} as unknown as HttpTypes.AdminOrder

const amountInput = (host: HTMLElement, name: string) => {
  const input = host.querySelector<HTMLInputElement>(`input[name="${name}"]`)
  if (!input) {
    throw new Error(`no input named ${name}`)
  }
  return input
}

const submit = async (host: HTMLElement) => {
  const form = host.querySelector("form")
  if (!form) {
    throw new Error("the form did not render")
  }
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
  })
}

const FORMS = [
  {
    name: "the refund drawer",
    input: "amount",
    form: () => <CreateRefundForm order={order} />,
  },
  {
    name: "the balance settlement drawer",
    input: "refund.amount",
    form: () => <OrderBalanceSettlementForm order={order} />,
  },
]

afterEach(async () => {
  await cleanup()
  refunds.sent = []
})

describe.each(BROWSERS)("a refund typed in a $locale browser", (browser) => {
  beforeEach(() => simulateBrowser(browser))

  describe.each(FORMS)("$name", ({ input, form }) => {
    const open = () => render(<TooltipProvider>{form()}</TooltipProvider>)

    it("125000 refunds 125000", async () => {
      const host = await open()
      await typeInto(amountInput(host, input), "125000")
      await submit(host)
      expect(refunds.sent.map(({ amount }) => amount)).toEqual([125000])
    })

    it("125005 refunds 125005, not 5", async () => {
      const host = await open()
      await typeInto(amountInput(host, input), "125005")
      await submit(host)
      expect(refunds.sent.map(({ amount }) => amount)).toEqual([125005])
    })

    it("an untouched amount refunds the balance", async () => {
      const host = await open()
      await typeInto(amountInput(host, input), "")
      await submit(host)
      expect(refunds.sent.map(({ amount }) => amount)).toEqual([300000])
    })

    if (browser.persian) {
      it("۱۲۵۰۰۰ refunds 125000", async () => {
        const host = await open()
        await typeInto(amountInput(host, input), "۱۲۵۰۰۰")
        await submit(host)
        expect(refunds.sent.map(({ amount }) => amount)).toEqual([125000])
      })
    }
  })
})
