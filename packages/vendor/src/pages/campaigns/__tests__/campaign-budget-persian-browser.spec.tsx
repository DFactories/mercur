// @vitest-environment jsdom
/**
 * A campaign's spend budget typed in a Persian-locale browser must save the
 * amount typed (release .47).
 *
 * Seen in Chromium in fa-IR: an existing budget of 100000 showed «۱۰۰٬۰۰۰»,
 * typing 125000 showed «۰», and Save sent `{"budget":{"limit":null}}` with the
 * success toast, so the spend limit was removed. @medusajs/ui's CurrencyInput
 * formats with the browser's locale and its parser keeps only ASCII digits, so
 * each keystroke erases the digits before it.
 *
 * The forms are the real ones, typed into key by key; the drawer, the
 * translation and the mutation are stubbed, and the mutation's payload is what
 * is asserted.
 */
import type { AdminCampaign } from "@medusajs/types"
import { TooltipProvider } from "@medusajs/ui"
import type { ReactNode } from "react"
import { act } from "react"
import { FormProvider, useForm, type UseFormReturn } from "react-hook-form"
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

import { installPersianDigitInput } from "../../../i18n/persian-digit-input"
import {
  BROWSERS,
  cleanup,
  render,
  simulateBrowser,
  typeInto,
} from "../../../__tests__/persian-browser"
import { EditCampaignBudgetForm } from "../[id]/edit-budget/edit-campaign-budget-form/edit-campaign-budget-form"
import { CreateCampaignFormFields } from "../common/components/create-campaign-form-fields/create-campaign-form-fields"

const sent = vi.hoisted(() => ({ payloads: [] as unknown[] }))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("@components/modals", async () => {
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
vi.mock("@hooks/api/campaigns", () => ({
  useUpdateCampaign: () => ({
    mutateAsync: async (payload: unknown) => {
      sent.payloads.push(payload)
    },
    isPending: false,
  }),
}))
vi.mock("@hooks/api/sellers", () => ({
  useCurrentSeller: () => ({ currency_code: "irr" }),
}))
vi.mock("@components/inputs/jalali-date-picker", () => ({
  JalaliDatePicker: () => null,
}))

const campaign = {
  id: "camp_1",
  name: "ZZ campaign",
  budget: { type: "spend", currency_code: "irr", limit: 100000 },
} as unknown as AdminCampaign

const submit = async (host: HTMLElement) => {
  const form = host.querySelector("form")
  if (!form) {
    throw new Error("the form did not render")
  }
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
  })
}

const input = (host: HTMLElement, name: string) => {
  const found = host.querySelector<HTMLInputElement>(`input[name="${name}"]`)
  if (!found) {
    throw new Error(`no input named ${name}`)
  }
  return found
}

let createForm: UseFormReturn | undefined

const CreateCampaign = () => {
  const form = useForm({
    defaultValues: {
      name: "",
      budget: { type: "spend", currency_code: "irr", limit: null },
    },
  })
  createForm = form as unknown as UseFormReturn
  return (
    <TooltipProvider>
      <FormProvider {...form}>
        <CreateCampaignFormFields form={form as never} />
      </FormProvider>
    </TooltipProvider>
  )
}

beforeAll(() => {
  installPersianDigitInput()
})

afterEach(async () => {
  await cleanup()
  sent.payloads = []
  createForm = undefined
})

describe.each(BROWSERS)("a campaign budget typed in a $locale browser", (browser) => {
  beforeEach(() => simulateBrowser(browser))

  describe("edit budget", () => {
    it("125000 saves a spend limit of 125000", async () => {
      const host = await render(<EditCampaignBudgetForm campaign={campaign} />)
      await typeInto(input(host, "limit"), "125000")
      await submit(host)
      expect(sent.payloads).toEqual([{ budget: { limit: 125000 } }])
    })

    it("125005 saves 125005, not 5", async () => {
      const host = await render(<EditCampaignBudgetForm campaign={campaign} />)
      await typeInto(input(host, "limit"), "125005")
      await submit(host)
      expect(sent.payloads).toEqual([{ budget: { limit: 125005 } }])
    })

    it("entering and leaving the budget keeps it", async () => {
      const host = await render(<EditCampaignBudgetForm campaign={campaign} />)
      await typeInto(input(host, "limit"), "")
      await submit(host)
      expect(sent.payloads).toEqual([{ budget: { limit: 100000 } }])
    })

    if (browser.persian) {
      it("۱۲۵۰۰۰ saves 125000", async () => {
        const host = await render(<EditCampaignBudgetForm campaign={campaign} />)
        await typeInto(input(host, "limit"), "۱۲۵۰۰۰")
        await submit(host)
        expect(sent.payloads).toEqual([{ budget: { limit: 125000 } }])
      })
    }
  })

  describe("create campaign", () => {
    it("125000 sets a spend limit of 125000", async () => {
      const host = await render(<CreateCampaign />)
      await typeInto(input(host, "budget.limit"), "125000")
      expect(createForm?.getValues("budget.limit")).toBe(125000)
    })

    it("125005 sets 125005, not 5", async () => {
      const host = await render(<CreateCampaign />)
      await typeInto(input(host, "budget.limit"), "125005")
      expect(createForm?.getValues("budget.limit")).toBe(125005)
    })
  })
})
