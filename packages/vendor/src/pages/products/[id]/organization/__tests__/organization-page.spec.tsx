import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

const read = vi.hoisted(() => ({ query: undefined as unknown }))

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock("react-router-dom", () => ({ useParams: () => ({ id: "prod_1" }) }))
vi.mock("@components/modals", () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <>{children}</>
  return { RouteDrawer: Object.assign(Pass, { Header: Pass, Title: Pass }) }
})
vi.mock("@hooks/api/products", () => ({
  usePendingProduct: (_id: string, query: unknown) => {
    read.query = query
    return { product: undefined, isLoading: true, isError: false, error: null }
  },
}))
vi.mock("../product-organization-form", () => ({ ProductOrganizationForm: () => null }))

import { Component } from "../index"

describe("the organize drawer", () => {
  it("loads the product's tags, which its form shows and sends", () => {
    renderToStaticMarkup(<Component />)

    expect(String((read.query as { fields?: string })?.fields).split(",")).toEqual(
      expect.arrayContaining(["*categories", "*tags"])
    )
  })
})
