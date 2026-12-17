import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

type CanSelect =
  | boolean
  | ((row: { original: { collection_id?: string | null; is_linkable?: boolean } }) => boolean)

const table = vi.hoisted(() => ({ enableRowSelection: undefined as unknown }))

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock("@mercurjs/dashboard-shared", () => ({
  isForbidden: () => false,
  SectionNoAccess: () => null,
}))
vi.mock("@components/modals/index.ts", () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <>{children}</>
  return {
    RouteFocusModal: Object.assign(Pass, { Form: Pass, Header: Pass, Close: Pass, Body: Pass }),
    useRouteModal: () => ({ handleSuccess: () => undefined }),
  }
})
vi.mock("@components/table/data-table/data-table.tsx", () => ({ _DataTable: () => null }))
vi.mock("@components/utilities/keybound-form/keybound-form.tsx", () => ({
  KeyboundForm: ({ children }: { children?: React.ReactNode }) => <form>{children}</form>,
}))
vi.mock("@hooks/api/collections.tsx", () => ({
  useUpdateCollectionProducts: () => ({ mutateAsync: async () => undefined, isPending: false }),
}))
vi.mock("@hooks/api/products.tsx", () => ({
  useProducts: () => ({ products: [], count: 0, isLoading: false, isError: false }),
}))
vi.mock("@hooks/table/columns/use-product-table-columns.tsx", () => ({ useProductTableColumns: () => [] }))
vi.mock("@hooks/table/filters/use-product-table-filters.tsx", () => ({ useProductTableFilters: () => [] }))
vi.mock("@hooks/table/query/use-product-table-query.tsx", () => ({
  useProductTableQuery: () => ({ searchParams: {}, raw: {} }),
}))
vi.mock("@hooks/use-data-table.tsx", () => ({
  useDataTable: (options: { enableRowSelection: unknown }) => {
    table.enableRowSelection = options.enableRowSelection
    return { table: {} }
  },
}))

import { AddProductsToCollectionForm } from "../add-products-to-collection-form"

// "Select all" ticked the collection's own products too, and sending one the
// store has asked to take out of the collection asked it back in.
describe("adding products to a collection", () => {
  it("leaves the collection's own products out of the selection", () => {
    renderToStaticMarkup(
      <AddProductsToCollectionForm collection={{ id: "pcol_1" } as never} />
    )
    const canSelect = table.enableRowSelection as CanSelect
    const selectable = (collection_id: string | null) =>
      typeof canSelect === "function" ? canSelect({ original: { collection_id } }) : canSelect

    expect({ inCollection: selectable("pcol_1"), elsewhere: selectable("pcol_2"), none: selectable(null) }).toEqual({
      inCollection: false,
      elsewhere: true,
      none: true,
    })
  })
})

// Only the product's own store may put it in a collection; the route answers
// 404 to the others, which failed the whole save.
describe("adding another store's product to a collection", () => {
  it("leaves out the products the store may not link", () => {
    renderToStaticMarkup(
      <AddProductsToCollectionForm collection={{ id: "pcol_1" } as never} />
    )
    const canSelect = table.enableRowSelection as CanSelect
    const selectable = (is_linkable: boolean) =>
      typeof canSelect === "function"
        ? canSelect({ original: { collection_id: null, is_linkable } })
        : canSelect

    expect({ linkable: selectable(true), locked: selectable(false) }).toEqual({
      linkable: true,
      locked: false,
    })
  })
})
