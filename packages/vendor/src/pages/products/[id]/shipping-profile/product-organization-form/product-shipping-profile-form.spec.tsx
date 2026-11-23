import i18n from "i18next"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { UseFormReturn } from "react-hook-form"
import { initReactI18next } from "react-i18next"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import fa from "../../../../../i18n/translations/fa.json"

const seen = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  toastSuccess: vi.fn(),
  combobox: {} as { allowClear?: boolean; onChange?: (value: unknown) => void },
  submit: undefined as undefined | (() => Promise<void>),
}))

vi.mock("@mercurjs/dashboard-shared", () => ({
  usePermissionGate: () => ({ allowed: true, denied: false }),
}))
vi.mock("@medusajs/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medusajs/ui")>()),
  toast: { success: seen.toastSuccess, error: vi.fn() },
}))
vi.mock("@lib/client", () => ({ fetchQuery: vi.fn() }))
vi.mock("@hooks/use-combobox-data", () => ({
  useComboboxData: () => ({ options: [], fetchNextPage: vi.fn() }),
}))
vi.mock("@hooks/api/products", () => ({
  useUpdateProduct: () => ({ mutateAsync: seen.mutateAsync, isPending: false }),
}))
// The stand-ins hand the test what a click would reach: the picker's props
// and the form's submit handler.
vi.mock("@components/inputs/combobox", () => ({
  Combobox: (props: typeof seen.combobox) => {
    seen.combobox = props
    return null
  },
}))
vi.mock("@components/utilities/keybound-form", () => ({
  KeyboundForm: ({
    onSubmit,
    children,
  }: {
    onSubmit: () => Promise<void>
    children: ReactNode
  }) => {
    seen.submit = onSubmit
    return <form>{children}</form>
  },
}))
vi.mock("@components/modals", async () => {
  const { FormProvider } = await import("react-hook-form")
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  return {
    RouteDrawer: {
      Form: ({
        form,
        children,
      }: {
        form: UseFormReturn
        children: ReactNode
      }) => <FormProvider {...form}>{children}</FormProvider>,
      Body: Pass,
      Footer: Pass,
      Close: Pass,
    },
    useRouteModal: () => ({ handleSuccess: vi.fn() }),
  }
})

import { ProductShippingProfileForm } from "./product-shipping-profile-form"

beforeAll(async () => {
  await i18n.use(initReactI18next).init({
    lng: "fa",
    resources: { fa: { translation: fa } },
    interpolation: { escapeValue: false },
  })
})

beforeEach(() => {
  seen.mutateAsync.mockReset()
  seen.toastSuccess.mockReset()
})

const open = () =>
  renderToStaticMarkup(
    <ProductShippingProfileForm
      product={
        {
          id: "prod_1",
          title: "لیوان کاغذی",
          shipping_profile: { id: "sp_bulk" },
        } as never
      }
    />
  )

/**
 * AUD-U05: the producer picks one of the operator's profiles for its product.
 * The save goes to `POST /vendor/products/:id` (core's
 * `vendor-product-shipping-profile` HTTP spec pins what the server accepts).
 */
describe("ProductShippingProfileForm", () => {
  it("sends the profile the producer picks and names the product in the toast", async () => {
    seen.mutateAsync.mockImplementation(
      async (_payload: unknown, options: { onSuccess: () => void }) =>
        options.onSuccess()
    )
    open()

    seen.combobox.onChange!("sp_fragile")
    await seen.submit!()

    expect(seen.mutateAsync).toHaveBeenCalledWith(
      { shipping_profile_id: "sp_fragile" },
      expect.anything()
    )
    expect(seen.toastSuccess).toHaveBeenCalledWith(
      "پروفایل ارسال برای لیوان کاغذی با موفقیت به‌روزرسانی شد."
    )
  })

  it("offers no way to clear the profile and saves nothing without one", async () => {
    open()

    expect(seen.combobox.allowClear).toBeFalsy()

    seen.combobox.onChange!("")
    await seen.submit!()

    expect(seen.mutateAsync).not.toHaveBeenCalled()
  })
})
