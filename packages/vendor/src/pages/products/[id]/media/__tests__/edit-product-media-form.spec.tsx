import type { ComponentProps, ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({
  boxes: [] as { checked: boolean; onCheckedChange: (value: boolean) => void }[],
  state: [] as unknown[],
  slot: 0,
}))

// A static render keeps no state between renders; this keeps the form's, so a
// test can tick an image, render again and see which images read as ticked.
vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>()
  const useState = (initial?: unknown) => {
    const slot = m.slot++
    if (!(slot in m.state)) {
      m.state[slot] = initial
    }
    return [
      m.state[slot],
      (next: unknown) => {
        m.state[slot] = typeof next === "function" ? next(m.state[slot]) : next
      },
    ]
  }
  return { ...react, useState }
})

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock("react-router-dom", () => ({
  Link: ({ children }: { children?: ReactNode }) => <>{children}</>,
}))
vi.mock("@medusajs/ui", async (importOriginal) => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  return {
    ...(await importOriginal<typeof import("@medusajs/ui")>()),
    Checkbox: (props: { checked: boolean; onCheckedChange: (value: boolean) => void }) => {
      m.boxes.push(props)
      return null
    },
    CommandBar: Object.assign(Pass, {
      Bar: Pass,
      Value: Pass,
      Seperator: () => null,
      Command: () => null,
    }),
  }
})
vi.mock("@components/modals", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  return {
    RouteFocusModal: Object.assign(Pass, {
      Form: Pass,
      Header: Pass,
      Body: Pass,
      Footer: Pass,
      Close: Pass,
    }),
    useRouteModal: () => ({ handleSuccess: () => undefined }),
  }
})
vi.mock("@components/utilities/keybound-form", () => ({
  KeyboundForm: ({ children }: { children?: ReactNode }) => <form>{children}</form>,
}))
vi.mock("@hooks/api/products", () => ({
  useUpdateProduct: () => ({ mutateAsync: async () => undefined, isPending: false }),
}))
vi.mock("@lib/client", () => ({ sdk: {} }))
vi.mock("@components/utilities/i18n/i18n", () => ({
  i18n: { t: (key: string) => key },
}))
vi.mock("../../../common/components/upload-media-form-item", () => ({
  UploadMediaFormItem: () => null,
}))

import { withPendingValues } from "@lib/product-change"
import { EditProductMediaForm } from "../edit-product-media-form"

type Product = ComponentProps<typeof EditProductMediaForm>["product"]

// Two images the store's open request adds: the request knows them by url.
const pending = withPendingValues(
  { id: "prod_1", thumbnail: null, images: [{ id: "img_a", url: "a.png" }] },
  {
    status: "pending",
    actions: [
      {
        action: "UPDATE",
        details: {
          field: "images",
          value: [{ url: "a.png" }, { url: "new-1.png" }, { url: "new-2.png" }],
        },
      },
    ],
  }
) as unknown as Product

const render = () => {
  m.slot = 0
  m.boxes = []
  renderToStaticMarkup(<EditProductMediaForm product={pending} />)
  return m.boxes
}

beforeEach(() => {
  m.state = []
})

describe("the media form of a product with an open request", () => {
  it("ticks only the image the store ticks", () => {
    render()[1].onCheckedChange(true)

    expect(render().map(({ checked }) => checked)).toEqual([false, true, false])
  })
})
