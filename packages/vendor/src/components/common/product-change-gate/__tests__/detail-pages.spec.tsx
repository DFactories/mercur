import type { ReactNode } from "react"
import { TooltipProvider } from "@medusajs/ui"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { PermissionsProvider } from "@mercurjs/dashboard-shared"

const seen = vi.hoisted(() => ({
  product: null as null | { id: string; is_editable?: boolean },
}))

const Pass = vi.hoisted(
  () =>
    ({ children }: { children?: ReactNode }) =>
      children
)

// Vite's virtual module, which dashboard-shared reads and only a panel build has.
vi.mock("virtual:mercur/config", () => ({ default: {} }))
// Every section either page shows, core or a host's widget, is laid out by
// the composer, so a probe in its place sees what each of them would.
vi.mock("@mercurjs/dashboard-shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@mercurjs/dashboard-shared")>()
  const Probe = () => {
    const gate = actual.usePermissionGate("products:edit")
    return <span>{`products:edit ${gate.allowed ? "on" : "off"}`}</span>
  }
  return {
    ...actual,
    WidgetZone: Pass,
    useLinkQuery: () => ({}),
    LayoutComposer: Object.assign(Probe, { Entry: Pass }),
  }
})
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useLoaderData: () => undefined,
  useParams: () => ({ id: "prod_01", variant_id: "variant_01" }),
}))
vi.mock("@hooks/api", () => ({
  useProduct: () => ({ product: seen.product, isLoading: false }),
}))
vi.mock("@hooks/api/products", () => ({
  useProductVariant: () => ({ variant: seen.product, isLoading: false }),
}))
vi.mock("@components/layout/pages", () => ({
  TwoColumnPage: Object.assign(Pass, { Main: Pass, Sidebar: Pass }),
  SingleColumnPage: Pass,
}))
vi.mock("@pages/products/[id]/loader", () => ({ loader: vi.fn() }))
vi.mock("@pages/product-variants/product-variant-detail/loader", () => ({
  variantLoader: vi.fn(),
  VARIANT_DETAIL_FIELDS: "",
}))

import { ProductDetailPage } from "@pages/products/[id]/product-detail-page"
import { ProductVariantDetail } from "@pages/product-variants/product-variant-detail/product-variant-detail"

const render = (page: ReactNode) =>
  renderToStaticMarkup(
    <TooltipProvider>
      <PermissionsProvider permissions={{ products: "manage", offers: "manage" }}>
        {page}
      </PermissionsProvider>
    </TooltipProvider>
  )

/**
 * A store the operator lets sell another store's product, or one of several
 * stores an operator-made product is shared by, only offers on it (owner's
 * decision 13). The API refuses its every product write, so neither detail
 * page may offer one: everything they render, a host's own widgets included,
 * sits inside the product's gate.
 */
describe.each([
  ["product", () => <ProductDetailPage />],
  ["variant", () => <ProductVariantDetail />],
] as const)("the %s detail page", (_name, page) => {
  it("turns product actions off where the API says the store may not change it", () => {
    seen.product = { id: "prod_01", is_editable: false }

    expect(render(page())).toContain("products:edit off")
  })

  it("leaves them on for a product the store may change", () => {
    seen.product = { id: "prod_01", is_editable: true }

    expect(render(page())).toContain("products:edit on")
  })
})
