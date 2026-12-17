import type { ComponentProps, ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const seen = vi.hoisted(() => ({
  linkStates: [] as unknown[],
  buttons: [] as { label: string; onClick: () => unknown }[],
  location: { state: undefined as unknown },
  update: vi.fn(async (_body: unknown) => undefined),
}))

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock("react-router-dom", () => ({
  Link: ({ state, children }: { state?: unknown; children?: ReactNode }) => {
    seen.linkStates.push(state)
    return <>{children}</>
  },
  useLocation: () => seen.location,
}))
vi.mock("@medusajs/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medusajs/ui")>()),
  usePrompt: () => async () => true,
  IconButton: ({ onClick, children }: { onClick?: () => unknown; children?: ReactNode }) => {
    if (onClick) {
      seen.buttons.push({ label: renderToStaticMarkup(<>{children}</>), onClick })
    }
    return <button>{children}</button>
  },
}))
vi.mock("@mercurjs/dashboard-shared", () => ({
  DisplayExtensionZone: () => null,
  // A seat whose role may change products.
  usePermissionGate: () => ({ denied: false }),
  PermissionAction: ({ children }: { children?: ReactNode }) => <>{children}</>,
}))
vi.mock("@components/common/action-menu", () => ({ ActionMenu: () => null }))
vi.mock("@components/modals", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  return { RouteFocusModal: Object.assign(Pass, { Header: Pass, Body: Pass }) }
})
vi.mock("@hooks/api/products", () => ({
  useUpdateProduct: () => ({ mutateAsync: seen.update, isPending: false }),
  useProductChange: () => ({ product_change: undefined }),
}))

import { withPendingValues } from "@lib/product-change"
import { ProductMediaSection } from "../../_components/product-media-section"
import { ProductMediaGallery } from "../product-media-gallery"

const live = {
  id: "prod_1",
  thumbnail: null,
  images: [
    { id: "img_a", url: "a.png" },
    { id: "img_b", url: "b.png" },
    { id: "img_c", url: "c.png" },
  ],
}

// What the media section's delete of b queues on a published product: the
// server keeps the urls it was sent.
const pending = withPendingValues(live, {
  status: "pending",
  actions: [
    {
      action: "UPDATE",
      details: { field: "images", value: [{ url: "a.png" }, { url: "c.png" }] },
    },
  ],
}) as unknown as ComponentProps<typeof ProductMediaGallery>["product"]

const shownImage = (markup: string) =>
  markup.match(/<img src="([^"]+)" alt="" class="object-fit/)?.[1]

beforeEach(() => {
  seen.linkStates = []
  seen.buttons = []
  seen.location = { state: undefined }
  seen.update.mockClear()
})

describe("the media gallery of a product with an open request", () => {
  it("deletes only the image it shows from the images the request leaves", async () => {
    renderToStaticMarkup(<ProductMediaGallery product={pending} />)

    await seen.buttons
      .find(({ label }) => label.includes("products.media.deleteImageLabel"))!
      .onClick()

    // A kept image keeps its id, so it keeps its variant links.
    expect(seen.update.mock.calls[0][0]).toStrictEqual({
      images: [{ id: "img_c", url: "c.png" }],
      thumbnail: undefined,
    })
  })

  it("deletes only the added image it shows, not the other added one", async () => {
    // Two images the request adds have no id, only their urls.
    const withAdded = withPendingValues(live, {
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
    }) as unknown as ComponentProps<typeof ProductMediaGallery>["product"]
    seen.location = { state: { url: "new-1.png" } }
    const markup = renderToStaticMarkup(<ProductMediaGallery product={withAdded} />)
    expect(markup.match(/shadow-borders-focus/g)).toHaveLength(1)

    await seen.buttons
      .find(({ label }) => label.includes("products.media.deleteImageLabel"))!
      .onClick()

    expect(seen.update.mock.calls[0][0]).toStrictEqual({
      images: [{ id: "img_a", url: "a.png" }, { url: "new-2.png" }],
      thumbnail: undefined,
    })
  })

  it("opens on the image the store clicked on the product page", () => {
    renderToStaticMarkup(<ProductMediaSection product={live} />)
    seen.location = { state: seen.linkStates[2] }

    expect(
      shownImage(renderToStaticMarkup(<ProductMediaGallery product={pending} />))
    ).toBe("c.png")
  })
})
