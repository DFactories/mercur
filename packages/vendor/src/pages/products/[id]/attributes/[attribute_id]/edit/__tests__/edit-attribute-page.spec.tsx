import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

const read = vi.hoisted(() => ({
  responses: {
    products: {
      product: {
        id: "prod_1",
        status: "published",
        attributes: [
          {
            id: "attr_finish",
            name: "Finish",
            type: "text",
            is_scoped: false,
            values: [{ id: "val_matte", name: "Matte" }],
            all_values: [{ id: "val_matte", name: "Matte" }],
          },
        ],
      },
    },
    product_change: {
      product_change: {
        status: "pending",
        actions: [
          {
            action: "ATTRIBUTE_UPDATE",
            details: { update: { id: "attr_finish", value: "Glossy" } },
          },
        ],
      },
    },
  } as Record<string, unknown>,
  attribute: undefined as unknown,
}))

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock("react-router-dom", () => ({
  useParams: () => ({ id: "prod_1", attribute_id: "attr_finish" }),
}))
vi.mock("@lib/client", () => ({ sdk: {} }))
// The hooks run for real; only the reads they make answer at once, the live
// product and the store's open request each from its own query.
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQuery: ({ queryKey }: { queryKey: readonly unknown[] }) => ({
    data: read.responses[String(queryKey[0])],
    isLoading: false,
    isFetchedAfterMount: true,
    isError: false,
    error: null,
  }),
  useMutation: () => ({ mutateAsync: async () => undefined, isPending: false }),
}))
vi.mock("@mercurjs/dashboard-shared", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  return {
    RouteDrawer: Object.assign(Pass, { Header: Pass, Title: Pass, Description: Pass }),
    EditAttributeForm: ({ attribute }: { attribute: unknown }) => {
      read.attribute = attribute
      return null
    },
    useLinkQuery: (_model: string, fields: string) => ({ fields }),
    isForbidden: () => false,
    SectionNoAccess: () => null,
  }
})

import { Component } from "../index"

/**
 * On a published product the store's edits wait in its open request, and the
 * drawer sends the attribute's value on every save. Opened on the live value,
 * an untouched save, or one that only renames an inline attribute, sent the
 * live value back and replaced the one the store had asked for.
 */
describe("the attribute drawer of a published product", () => {
  it("opens on the value the store's open request asks for", () => {
    renderToStaticMarkup(<Component />)

    expect(read.attribute).toMatchObject({
      id: "attr_finish",
      values: [{ name: "Glossy" }],
    })
  })
})
