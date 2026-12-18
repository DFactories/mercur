import { Fragment, type ReactNode } from "react"
import { TooltipProvider } from "@medusajs/ui"
import { flexRender, type Table } from "@tanstack/react-table"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

const listed = vi.hoisted(() => ({ is_editable: true, is_linkable: true }))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  Trans: () => null,
}))
vi.mock("react-router-dom", () => ({
  Link: ({ children, to }: { children?: ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
  useLoaderData: () => undefined,
  useNavigate: () => () => undefined,
  useSearchParams: () => [new URLSearchParams(), () => undefined],
}))
vi.mock("@mercurjs/dashboard-shared", () => ({
  DisplayExtensionZone: () => null,
  DisplayField: () => null,
  ProductAttributeSection: ({ readOnly }: { readOnly?: boolean }) => (
    <ul>
      <li>{`attribute actions ${readOnly ? "off" : "on"}`}</li>
    </ul>
  ),
  useExtendableTable: <T,>({ columns }: { columns: T[] }) => ({
    columns,
    filters: [],
  }),
  mergeListFilters: <T,>(base: T[]) => base,
  // A seat whose role may change products: only the store lock is in play.
  PermissionAction: ({ children }: { children?: ReactNode }) => <>{children}</>,
  usePermissionGate: () => ({ denied: false }),
  useCan: () => true,
  usePermissions: () => ({ permissions: null, isLoading: false, can: () => true }),
  PermissionsProvider: ({ children }: { children?: ReactNode }) => <>{children}</>,
}))
vi.mock("@components/common/action-menu", () => ({
  ActionMenu: ({
    groups,
  }: {
    groups: { actions: { label: string; disabled?: boolean }[] }[]
  }) => (
    <ul>
      {groups
        .flatMap((group) => group.actions)
        .map((action) => (
          <li key={action.label}>{`${action.label} ${action.disabled ? "off" : "on"}`}</li>
        ))}
    </ul>
  ),
}))
vi.mock("@components/table/data-table", () => ({
  _DataTable: ({ table }: { table: Table<unknown> }) => (
    <div>
      {table.getRowModel().rows.flatMap((row) =>
        row.getVisibleCells().map((cell) => (
          <Fragment key={cell.id}>
            {flexRender(cell.column.columnDef.cell, cell.getContext())}
          </Fragment>
        ))
      )}
    </div>
  ),
}))
vi.mock("@hooks/api", () => ({
  useProductAttributes: () => ({ product_attributes: [] }),
}))
vi.mock("@hooks/api/products", () => {
  const mutation = () => ({ mutateAsync: async () => undefined, isPending: false })
  return {
    useBatchProductAttributes: mutation,
    useDeleteProduct: mutation,
    useSubmitProductForReview: mutation,
    useUpdateProduct: mutation,
    useDeleteVariant: mutation,
    useDeleteVariantLazy: mutation,
    useUpdateProductVariant: mutation,
    useProductChange: () => ({ product_change: null }),
    useProducts: () => ({
      products: [
        {
          id: "prod_01",
          title: "Cup",
          is_editable: listed.is_editable,
          is_linkable: listed.is_linkable,
        },
      ],
      count: 1,
      isLoading: false,
      isError: false,
    }),
    useProductVariants: () => ({
      variants: [{ id: "variant_01", title: "Red", sku: null, options: [] }],
      count: 1,
      isLoading: false,
      isError: false,
    }),
  }
})
vi.mock("@hooks/api/collections", () => ({
  useUpdateCollectionProducts: () => ({ mutateAsync: async () => undefined }),
}))
vi.mock("@hooks/api/sales-channels", () => ({
  useSalesChannels: () => ({ count: 1 }),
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

import { CollectionProductSection } from "../../collections/[id]/_components/collection-product-section"
import { ProductAttributeSection } from "../[id]/_components/product-attribute-section"
import { ProductGeneralSection } from "../[id]/_components/product-general-section"
import { ProductMediaSection } from "../[id]/_components/product-media-section"
import { ProductOrganizationSection } from "../[id]/_components/product-organization-section"
import { ProductSalesChannelSection } from "../[id]/_components/product-sales-channel-section"
import { ProductShippingProfileSection } from "../[id]/_components/product-shipping-profile-section"
import { ProductVariantSection } from "../[id]/_components/product-variant-section"
import { ProductListDataTable } from "../_components/product-list-table"
import { VariantGeneralSection } from "../../product-variants/product-variant-detail/components/variant-general-section"
import { VariantMediaSection } from "../../product-variants/product-variant-detail/components/variant-media-section"

const product = (is_editable: boolean) => ({
  id: "prod_01",
  title: "Cup",
  status: "draft",
  is_editable,
  images: [{ id: "img_01", url: "cup.jpg" }],
  thumbnail: null,
  options: [],
  attributes: [],
  tags: [],
  categories: [],
  collection: null,
  type: null,
  sales_channels: [],
  shipping_profile: null,
  metadata: {},
})

const variant = (is_editable: boolean) => ({
  id: "variant_01",
  product_id: "prod_01",
  title: "Red",
  sku: null,
  options: [],
  images: [{ id: "img_01", url: "cup.jpg", variants: [{ id: "variant_01" }] }],
  thumbnail: null,
  inventory_items: [],
  is_editable,
})

const listedAs = (is_editable: boolean, node: ReactNode, is_linkable = is_editable) => {
  listed.is_editable = is_editable
  listed.is_linkable = is_linkable
  return node
}

type Props = { product: never; variant: never; collection: never }
const sections: [string, (is_editable: boolean) => ReactNode][] = [
  ["product general", (e) => <ProductGeneralSection {...({ product: product(e) } as Props)} />],
  ["product media", (e) => <ProductMediaSection product={product(e)} />],
  [
    "empty product media",
    (e) => <ProductMediaSection product={{ ...product(e), images: [] }} />,
  ],
  ["product attributes", (e) => <ProductAttributeSection product={product(e)} />],
  ["product organization", (e) => <ProductOrganizationSection {...({ product: product(e) } as Props)} />],
  ["product variants", (e) => <ProductVariantSection {...({ product: product(e) } as Props)} />],
  ["product sales channels", (e) => <ProductSalesChannelSection product={product(e)} />],
  ["product shipping profile", (e) => <ProductShippingProfileSection product={product(e)} />],
  ["variant general", (e) => <VariantGeneralSection {...({ variant: variant(e) } as Props)} />],
  ["variant media", (e) => <VariantMediaSection {...({ variant: variant(e) } as Props)} />],
  [
    "empty variant media",
    (e) => <VariantMediaSection {...({ variant: { ...variant(e), images: [] } } as Props)} />,
  ],
  ["product list", (e) => listedAs(e, <ProductListDataTable />)],
  [
    "collection products",
    (e) => listedAs(e, <CollectionProductSection {...({ collection: { id: "pcol_01" } } as Props)} />),
  ],
]

/**
 * The product actions a section offers, each on or off, its write links and
 * its row checkboxes.
 */
const controls = (node: ReactNode) => {
  const html = renderToStaticMarkup(<TooltipProvider>{node}</TooltipProvider>)
  return [
    ...[...html.matchAll(/<li>([^<]*)<\/li>/g)].map((match) => match[1]),
    // Anchors only: React 19 adds a `<link rel="preload">` for every image.
    ...[...html.matchAll(/<a [^>]*href="([^"]*)"/g)].map((match) => `link ${match[1]}`),
    ...[...html.matchAll(/<button[^>]*role="checkbox"[^>]*>/g)].map(
      (match) => `select ${/ disabled=""/.test(match[0]) ? "off" : "on"}`
    ),
    ...[...html.matchAll(/<button[^>]*data-testid="product-submit-for-review-button"[^>]*>/g)].map(
      (match) => `submit for review ${/ disabled=""/.test(match[0]) ? "off" : "on"}`
    ),
  ]
}

/**
 * A store that only offers on a master another store's product was made for
 * may not change it: the API refuses every product write with a 404 and says
 * so in `is_editable`. Before this, the panel offered the store every edit
 * and delete, each of which failed.
 */
describe.each(sections)("the %s section", (_name, render) => {
  it("offers no change to a product the store may not change", () => {
    const shown = controls(render(false))

    expect(shown.filter((control) => !control.endsWith(" off"))).toEqual([])
  })

  it("keeps every action for a product the store may change", () => {
    const shown = controls(render(true))

    expect(shown.length).toBeGreaterThan(0)
    expect(shown.filter((control) => control.endsWith(" off"))).toEqual([])
  })
})

/**
 * Any store may ask to change a product another store made, but the link
 * routes let only the product's own store put it in a collection or take it
 * out, and answer 404 to the others.
 */
describe("the collection products section", () => {
  it("offers no link change to a product the store may change but not link", () => {
    const shown = controls(
      listedAs(
        true,
        <CollectionProductSection {...({ collection: { id: "pcol_01" } } as Props)} />,
        false
      )
    )

    expect(shown).toEqual(["actions.edit on", "actions.remove off", "select off"])
  })
})
