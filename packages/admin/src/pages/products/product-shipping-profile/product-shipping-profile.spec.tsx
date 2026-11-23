import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

const seen = vi.hoisted(() => ({ fields: undefined as string | undefined }))

vi.mock("react-router-dom", () => ({ useParams: () => ({ id: "prod_1" }) }))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("../../../hooks/api/products", () => ({
  useProduct: (_id: string, query?: { fields?: string }) => {
    seen.fields = query?.fields
    return { product: undefined, isLoading: true }
  },
}))
vi.mock("../../../components/modals", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  return { RouteDrawer: Object.assign(Pass, { Header: Pass, Title: Pass }) }
})
vi.mock("./components/product-organization-form", () => ({
  ProductShippingProfileForm: () => null,
}))

import { ProductShippingProfile } from "./product-shipping-profile"

/**
 * The operator's twin of the producer's drawer (AUD-U05). Its picker starts on
 * `product.shipping_profile`; a product read without that relation opened on
 * an empty picker, and saving it untouched sent `shipping_profile_id: null`,
 * which Medusa's product update reads as "take the product off its profile".
 */
describe("ProductShippingProfile", () => {
  it("reads the product's current profile for the picker", () => {
    renderToStaticMarkup(<ProductShippingProfile />)

    expect(seen.fields?.split(",")).toContain("*shipping_profile")
  })
})
