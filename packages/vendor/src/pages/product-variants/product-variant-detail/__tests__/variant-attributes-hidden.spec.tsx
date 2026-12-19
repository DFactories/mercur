import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const panelConfig = vi.hoisted(() => ({ value: {} as Record<string, unknown> }))

vi.mock("virtual:mercur/config", () => ({
  get default() {
    return panelConfig.value
  },
}))
vi.mock("react-router-dom", () => ({
  useLoaderData: () => undefined,
  useParams: () => ({ id: "prod_1", variant_id: "variant_1" }),
}))
vi.mock("@mercurjs/dashboard-sdk", () => ({
  CORE_LAYOUT_IDS: { SINGLE_COLUMN: "single", TWO_COLUMN: "two" },
}))
vi.mock("@mercurjs/dashboard-shared", () => {
  const LayoutComposer = ({ sections }: { sections: Record<string, ReactNode> }) => (
    <div>{Object.values(sections)}</div>
  )
  LayoutComposer.Entry = ({ children }: { children?: ReactNode }) => <>{children}</>
  return { LayoutComposer }
})
vi.mock("@hooks/api/products", () => ({
  useProductVariant: () => ({
    variant: { id: "variant_1", title: "Small" },
    isLoading: false,
    isError: false,
  }),
}))
vi.mock("@components/common/product-change-gate", () => ({
  ProductChangeGate: ({ children }: { children?: ReactNode }) => <>{children}</>,
}))
vi.mock("@components/common/skeleton", () => ({ TwoColumnPageSkeleton: () => null }))
vi.mock("../loader", () => ({ variantLoader: () => undefined, VARIANT_DETAIL_FIELDS: "" }))
vi.mock("../components/variant-general-section", () => ({
  VariantGeneralSection: () => <section>general</section>,
}))
vi.mock("../components/variant-media-section", () => ({
  VariantMediaSection: () => <section>media</section>,
}))
vi.mock("../components/variant-attribute-section", () => ({
  VariantAttributeSection: () => <section>variant attributes</section>,
}))

const renderPage = async () => {
  vi.resetModules()
  const { ProductVariantDetail } = await import("../product-variant-detail")
  return renderToStaticMarkup(<ProductVariantDetail />)
}

describe("variant page, variant-level attributes (Mercur 2.5.0)", () => {
  beforeEach(() => {
    panelConfig.value = {}
  })

  it("shows no variant attributes section to a store by default", async () => {
    const html = await renderPage()
    expect(html).toContain("general")
    expect(html).toContain("media")
    expect(html).not.toContain("variant attributes")
  })

  it("shows the section once the marketplace turns variant-level attributes on", async () => {
    panelConfig.value = { attributes: { variantLevel: true } }
    expect(await renderPage()).toContain("variant attributes")
  })
})
