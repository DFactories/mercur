import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

const form = vi.hoisted(() => ({
  submit: undefined as undefined | ((data: { product_ids: string[] }) => Promise<void>),
  mutate: vi.fn(async () => undefined),
  enableRowSelection: undefined as unknown,
}))

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock("@mercurjs/dashboard-shared", () => ({
  isForbidden: () => false,
  SectionNoAccess: () => null,
}))
vi.mock("react-hook-form", () => ({
  useForm: () => ({
    control: {},
    formState: { errors: {} },
    setValue: () => undefined,
    handleSubmit: (fn: (data: { product_ids: string[] }) => Promise<void>) => {
      form.submit = fn
      return () => undefined
    },
  }),
}))
vi.mock("@components/modals", () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <>{children}</>
  return {
    RouteFocusModal: Object.assign(Pass, { Form: Pass, Header: Pass, Close: Pass, Body: Pass }),
    useRouteModal: () => ({ handleSuccess: () => undefined }),
  }
})
vi.mock("@components/table/data-table", () => ({ _DataTable: () => null }))
vi.mock("@components/utilities/keybound-form", () => ({
  KeyboundForm: ({ children }: { children?: React.ReactNode }) => <form>{children}</form>,
}))
vi.mock("@hooks/api/categories", () => ({
  useUpdateProductCategoryProducts: () => ({ mutateAsync: form.mutate, isPending: false }),
}))
vi.mock("@hooks/api/products", () => ({
  useProducts: () => ({ products: [], count: 0, isPending: false, isError: false }),
}))
vi.mock("@hooks/table/columns/use-product-table-columns", () => ({ useProductTableColumns: () => [] }))
vi.mock("@hooks/table/filters/use-product-table-filters", () => ({ useProductTableFilters: () => [] }))
vi.mock("@hooks/table/query/use-product-table-query", () => ({
  useProductTableQuery: () => ({ searchParams: {}, raw: {} }),
}))
vi.mock("@hooks/use-data-table", () => ({
  useDataTable: (options: { enableRowSelection: unknown }) => {
    form.enableRowSelection = options.enableRowSelection
    return { table: {} }
  },
}))

import { EditCategoryProductsForm } from "../edit-category-products-form"

// The category's products are ticked when the form opens. Sent again, one the
// store has asked to move elsewhere was asked back into the category, which
// withdrew the move, and another store's product failed the whole save.
describe("adding products to a category", () => {
  it("sends only the products the store ticked", async () => {
    renderToStaticMarkup(
      <EditCategoryProductsForm categoryId="pcat_1" products={[{ id: "prod_in" }]} />
    )

    await form.submit?.({ product_ids: ["prod_in", "prod_new"] })

    expect(form.mutate).toHaveBeenCalledWith({ add: ["prod_new"] }, expect.anything())
  })
})

// Only the product's own store may put it in a category; the route answers 404
// to the others, which failed the whole save.
describe("adding another store's product to a category", () => {
  it("leaves out the category's products and the products the store may not link", () => {
    renderToStaticMarkup(
      <EditCategoryProductsForm categoryId="pcat_1" products={[{ id: "prod_in" }]} />
    )
    const canSelect = form.enableRowSelection as
      | boolean
      | ((row: { original: { id: string; is_linkable?: boolean } }) => boolean)
    const selectable = (id: string, is_linkable: boolean) =>
      typeof canSelect === "function" ? canSelect({ original: { id, is_linkable } }) : canSelect

    expect({
      inCategory: selectable("prod_in", true),
      linkable: selectable("prod_new", true),
      locked: selectable("prod_other", false),
    }).toEqual({ inCategory: false, linkable: true, locked: false })
  })
})
