import type { ReactNode } from "react"
import { TooltipProvider } from "@medusajs/ui"
import i18n from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { initReactI18next } from "react-i18next"
import { beforeAll, describe, expect, it, vi } from "vitest"

import { PermissionsProvider } from "@mercurjs/dashboard-shared"

import fa from "../../../../../../i18n/translations/fa.json"

const Pass = vi.hoisted(
  () =>
    ({ children }: { children?: ReactNode }) =>
      children ?? null
)

// Vite's virtual module, which dashboard-shared reads and only a panel build has.
vi.mock("virtual:mercur/config", () => ({ default: {} }))
vi.mock("@mercurjs/dashboard-shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@mercurjs/dashboard-shared")>()),
  DisplayExtensionZone: () => null,
  DisplayField: Pass,
  RichText: () => null,
}))
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useNavigate: () => vi.fn(),
}))
vi.mock("@hooks/api/products", () => ({
  useDeleteProduct: () => ({ mutateAsync: vi.fn() }),
  useSubmitProductForReview: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))
vi.mock("@components/common/action-menu", () => ({ ActionMenu: () => null }))
vi.mock("@components/common/product-change-request-icon", () => ({
  ProductChangeRequestIcon: () => null,
}))
vi.mock("@components/common/section", () => ({ SectionRow: () => null }))

import { ProductChangeGate } from "@components/common/product-change-gate"

import { ProductGeneralSection } from "../product-general-section"

beforeAll(async () => {
  await i18n.use(initReactI18next).init({
    lng: "fa",
    resources: { fa: { translation: fa } },
    interpolation: { escapeValue: false },
  })
})

const draft = { id: "prod_01", title: "Shared draft", status: "draft" }

const submitDisabled = (
  permissions: Record<string, "view" | "edit" | "manage">,
  product: Record<string, unknown>
) =>
  /<button[^>]*data-testid="product-submit-for-review-button"[^>]*disabled=""/.test(
    renderToStaticMarkup(
      <TooltipProvider>
        <PermissionsProvider permissions={permissions}>
          <ProductChangeGate product={product}>
            <ProductGeneralSection product={product} />
          </ProductChangeGate>
        </PermissionsProvider>
      </TooltipProvider>
    )
  )

/**
 * «ارسال برای بررسی» calls POST /vendor/products/:id/submit, which needs
 * products:edit and, since the owner's decision 13, a product the store may
 * change. The button asked for neither: a read-only seat, or any store of an
 * operator draft shared by several stores, was offered a request the API
 * refuses.
 */
describe("the product's «ارسال برای بررسی»", () => {
  it("is off for a seat that may not edit products", () => {
    expect(submitDisabled({ products: "view" }, draft)).toBe(true)
  })

  it("is off on a product the store may not change, the owner's seat too", () => {
    expect(
      submitDisabled({ products: "manage" }, { ...draft, is_editable: false })
    ).toBe(true)
  })

  it("is on for the store's own draft", () => {
    expect(
      submitDisabled({ products: "manage" }, { ...draft, is_editable: true })
    ).toBe(false)
  })
})
