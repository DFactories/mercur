import type { ReactNode } from "react"
import i18n from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { initReactI18next } from "react-i18next"
import { beforeAll, describe, expect, it, vi } from "vitest"

import { PermissionsProvider, usePermissionGate } from "@mercurjs/dashboard-shared"

import fa from "../../../../../i18n/translations/fa.json"

type Row = { id: string; title: string; is_editable?: boolean; is_linkable?: boolean }
type ActionsColumn = { id?: string; cell: (ctx: { row: { original: Row } }) => ReactNode }

const seen = vi.hoisted(() => ({ products: [] as Row[] }))

// Vite's virtual module, which dashboard-shared reads and only a panel build has.
vi.mock("virtual:mercur/config", () => ({ default: {} }))
vi.mock("@mercurjs/dashboard-shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@mercurjs/dashboard-shared")>()),
  useExtendableTable: ({ columns }: { columns: unknown[] }) => ({
    columns,
    filters: [],
  }),
  mergeListFilters: (filters: unknown[]) => filters,
}))
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useLoaderData: () => undefined,
}))
vi.mock("@hooks/api/products", () => ({
  useProducts: () => ({ products: seen.products, count: seen.products.length }),
  useDeleteProduct: () => ({ mutateAsync: vi.fn() }),
}))
vi.mock("@hooks/table/columns/use-product-table-columns", () => ({
  useProductTableColumns: () => [],
}))
vi.mock("@hooks/table/filters/use-product-table-filters", () => ({
  useProductTableFilters: () => [],
}))
vi.mock("@hooks/table/query/use-product-table-query", () => ({
  useProductTableQuery: () => ({ searchParams: {}, raw: {} }),
}))
vi.mock("@hooks/table/use-loader-initial-data", () => ({
  loaderInitialData: () => undefined,
}))
// The table renders each row's action cell; the menu says, per action, what a
// click would be allowed to do.
vi.mock("@hooks/use-data-table", () => ({
  useDataTable: ({ data, columns }: { data: Row[]; columns: ActionsColumn[] }) => ({
    table: { data, columns },
  }),
}))
vi.mock("@components/table/data-table", () => ({
  _DataTable: ({ table }: { table: { data: Row[]; columns: ActionsColumn[] } }) => {
    const actions = table.columns.find((column) => column.id === "actions")!
    return (
      <>
        {table.data.map((row) => (
          <div key={row.id}>{actions.cell({ row: { original: row } })}</div>
        ))}
      </>
    )
  },
}))
type ActionProps = { label: string; permission: string; disabled?: boolean }
const Action = ({ label, permission, disabled }: ActionProps) => {
  const gate = usePermissionGate(permission as never)
  return <span>{`${label} ${gate.allowed && !disabled ? "on" : "off"};`}</span>
}
vi.mock("@components/common/action-menu", () => ({
  ActionMenu: ({
    groups,
  }: {
    groups: { actions: ActionProps[] }[]
  }) =>
    groups
      .flatMap((group) => group.actions)
      .map((action) => <Action key={action.label} {...action} />),
}))

import { ProductListDataTable } from "../product-list-data-table"

beforeAll(async () => {
  await i18n.use(initReactI18next).init({
    lng: "fa",
    resources: { fa: { translation: fa } },
    interpolation: { escapeValue: false },
  })
})

/**
 * Only the store that made a product, and the operator, change it (owner's
 * decision 13); the catalogue a store lists holds products it only offers on
 * too. Their edit and delete were offered on every row and refused by the API.
 */
describe("the product list's row actions", () => {
  it("are off on a product the store may not change, and on for its own", () => {
    seen.products = [
      { id: "prod_own", title: "Own", is_editable: true },
      { id: "prod_theirs", title: "Theirs", is_editable: false },
    ]

    const html = renderToStaticMarkup(
      <PermissionsProvider permissions={{ products: "manage" }}>
        <ProductListDataTable />
      </PermissionsProvider>
    )

    const edit = fa.actions.edit
    const remove = fa.actions.delete
    expect(html).toContain(
      `${edit} on;</span><span>${remove} on;</span></div><div>` +
        `<span>${edit} off;</span><span>${remove} off;`
    )
  })

  it("offer an edit but no removal of a product another store made", () => {
    seen.products = [
      { id: "prod_shared", title: "Shared", is_editable: true, is_linkable: false },
    ]

    const html = renderToStaticMarkup(
      <PermissionsProvider permissions={{ products: "manage" }}>
        <ProductListDataTable />
      </PermissionsProvider>
    )

    expect(html).toContain(
      `<span>${fa.actions.edit} on;</span><span>${fa.actions.delete} off;`
    )
  })
})
