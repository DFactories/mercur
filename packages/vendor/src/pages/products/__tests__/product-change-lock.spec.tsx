import { Fragment, type ReactNode } from "react"
import { TooltipProvider } from "@medusajs/ui"
import { flexRender, type Table } from "@tanstack/react-table"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  Trans: () => null,
}))
vi.mock("react-router-dom", () => ({
  Link: ({ children, to }: { children?: ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
  useNavigate: () => () => undefined,
  useSearchParams: () => [new URLSearchParams(), () => undefined],
}))
vi.mock("@mercurjs/dashboard-shared", () => ({
  DisplayExtensionZone: () => null,
  DisplayField: () => null,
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
vi.mock("@hooks/api/products", () => {
  const mutation = () => ({ mutateAsync: async () => undefined, isPending: false })
  return {
    useDeleteProduct: mutation,
    useSubmitProductForReview: mutation,
    useUpdateProduct: mutation,
    useDeleteVariant: mutation,
    useDeleteVariantLazy: mutation,
    useUpdateProductVariant: mutation,
    useProductVariants: () => ({
      variants: [{ id: "variant_01", title: "Red", sku: null, options: [] }],
      count: 1,
      isLoading: false,
      isError: false,
    }),
  }
})
vi.mock("@hooks/api/sales-channels", () => ({
  useSalesChannels: () => ({ count: 1 }),
}))

import { ProductGeneralSection } from "../[id]/_components/product-general-section"
import { ProductMediaSection } from "../[id]/_components/product-media-section"
import { ProductOrganizationSection } from "../[id]/_components/product-organization-section"
import { ProductSalesChannelSection } from "../[id]/_components/product-sales-channel-section"
import { ProductShippingProfileSection } from "../[id]/_components/product-shipping-profile-section"
import { ProductVariantSection } from "../[id]/_components/product-variant-section"
import { VariantGeneralSection } from "../../product-variants/product-variant-detail/components/variant-general-section"
import { VariantMediaSection } from "../../product-variants/product-variant-detail/components/variant-media-section"

const product = (is_editable: boolean) => ({
  id: "prod_01",
  title: "Cup",
  status: "draft",
  is_editable,
  images: [],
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
  images: [],
  thumbnail: null,
  inventory_items: [],
  is_editable,
})

type Props = { product: never; variant: never }
const sections: [string, (is_editable: boolean) => ReactNode][] = [
  ["product general", (e) => <ProductGeneralSection {...({ product: product(e) } as Props)} />],
  ["product media", (e) => <ProductMediaSection product={product(e)} />],
  ["product organization", (e) => <ProductOrganizationSection {...({ product: product(e) } as Props)} />],
  ["product variants", (e) => <ProductVariantSection {...({ product: product(e) } as Props)} />],
  ["product sales channels", (e) => <ProductSalesChannelSection product={product(e)} />],
  ["product shipping profile", (e) => <ProductShippingProfileSection product={product(e)} />],
  ["variant general", (e) => <VariantGeneralSection {...({ variant: variant(e) } as Props)} />],
  ["variant media", (e) => <VariantMediaSection {...({ variant: variant(e) } as Props)} />],
]

/** The product actions a section offers, each on or off, and its write links. */
const controls = (node: ReactNode) => {
  const html = renderToStaticMarkup(<TooltipProvider>{node}</TooltipProvider>)
  return [
    ...[...html.matchAll(/<li>([^<]*)<\/li>/g)].map((match) => match[1]),
    ...[...html.matchAll(/href="([^"]*)"/g)].map((match) => `link ${match[1]}`),
    ...(html.includes("product-submit-for-review-button") ? ["submit for review"] : []),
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
