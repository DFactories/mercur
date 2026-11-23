import { Button, TooltipProvider } from "@medusajs/ui"
import i18n from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { initReactI18next } from "react-i18next"
import { beforeAll, describe, expect, it, vi } from "vitest"

import { PermissionAction, PermissionsProvider } from "@mercurjs/dashboard-shared"

import fa from "../../../../i18n/translations/fa.json"

// Vite's virtual module, which dashboard-shared reads and only a panel build has.
vi.mock("virtual:mercur/config", () => ({ default: {} }))

import { ProductChangeGate } from "../product-change-gate"

beforeAll(async () => {
  await i18n.use(initReactI18next).init({
    lng: "fa",
    resources: { fa: { translation: fa } },
    interpolation: { escapeValue: false },
  })
})

const OWNER = { products: "manage", offers: "manage" } as const

const render = (
  product: { is_editable?: boolean } | null,
  permissions: Record<string, "view" | "edit" | "manage"> | null = OWNER
) =>
  renderToStaticMarkup(
    <TooltipProvider>
      <PermissionsProvider permissions={permissions}>
        <ProductChangeGate product={product}>
          <PermissionAction permission="products:edit">
            <Button data-testid="edit">edit</Button>
          </PermissionAction>
          <PermissionAction permission="products:manage">
            <Button data-testid="delete">delete</Button>
          </PermissionAction>
          <PermissionAction permission="offers:edit">
            <Button data-testid="offer">offer</Button>
          </PermissionAction>
        </ProductChangeGate>
      </PermissionsProvider>
    </TooltipProvider>
  )

const disabled = (html: string, testId: string) =>
  new RegExp(`<button[^>]*data-testid="${testId}"[^>]*disabled=""`).test(html) ||
  new RegExp(`<button[^>]*disabled=""[^>]*data-testid="${testId}"`).test(html)

/**
 * Only the store that made a product, and the operator, change it (owner's
 * decision 13). The API says which products a store may change in
 * `is_editable`, and every product action inside the gate turns itself off
 * there, the owner's included; offering on the product stays open.
 */
describe("ProductChangeGate", () => {
  it("turns off every product action on a product the store may not change", () => {
    const html = render({ is_editable: false })

    expect(disabled(html, "edit")).toBe(true)
    expect(disabled(html, "delete")).toBe(true)
    expect(disabled(html, "offer")).toBe(false)
  })

  it("leaves them on for the store's own product, and where the API does not say", () => {
    for (const product of [{ is_editable: true }, {}, null]) {
      const html = render(product)

      expect(disabled(html, "edit")).toBe(false)
      expect(disabled(html, "delete")).toBe(false)
      expect(disabled(html, "offer")).toBe(false)
    }
  })

  it("never grants what the seat does not hold", () => {
    const html = render({ is_editable: true }, { products: "view", offers: "edit" })

    expect(disabled(html, "edit")).toBe(true)
    expect(disabled(html, "offer")).toBe(false)
  })
})
