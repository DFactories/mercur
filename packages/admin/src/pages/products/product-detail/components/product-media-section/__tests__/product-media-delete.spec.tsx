import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({
  update: vi.fn(async (_body: unknown, _options?: unknown) => undefined),
  buttons: [] as { label: string; onClick: () => unknown }[],
  boxes: [] as { onCheckedChange: () => void }[],
  commands: {} as Record<string, () => unknown>,
  state: [] as unknown[],
  slot: 0,
}))

// A static render keeps no state between renders; this keeps the section's
// selection, so a test can tick an image, render again and delete it.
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
  useLocation: () => ({ state: undefined }),
}))
vi.mock("@medusajs/ui", async (importOriginal) => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  return {
    ...(await importOriginal<typeof import("@medusajs/ui")>()),
    Tooltip: Pass,
    usePrompt: () => async () => true,
    IconButton: ({ onClick, children }: { onClick?: () => unknown; children?: ReactNode }) => {
      if (onClick) {
        m.buttons.push({ label: renderToStaticMarkup(<>{children}</>), onClick })
      }
      return null
    },
    Checkbox: (props: { onCheckedChange: () => void }) => {
      m.boxes.push(props)
      return null
    },
    CommandBar: Object.assign(Pass, {
      Bar: Pass,
      Value: Pass,
      Seperator: () => null,
      Command: ({ label, action }: { label: string; action: () => unknown }) => {
        m.commands[label] = action
        return null
      },
    }),
  }
})
vi.mock("@mercurjs/dashboard-shared", () => ({
  DisplayExtensionZone: () => null,
  // An operator who may edit products.
  usePermissionGate: () => ({ denied: false }),
  PermissionAction: ({ children }: { children?: ReactNode }) => <>{children}</>,
}))
vi.mock("../../../../../../components/common/action-menu", () => ({ ActionMenu: () => null }))
vi.mock("../../../../../../components/modals", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  return { RouteFocusModal: Object.assign(Pass, { Header: Pass, Body: Pass }) }
})
vi.mock("../../../../../../hooks/api/products", () => ({
  useUpdateProduct: () => ({ mutateAsync: m.update, isPending: false }),
}))

import { ProductMediaGallery } from "../../../../product-media/components/product-media-gallery"
import { ProductMediaSection } from "../product-media-section"

type Product = Parameters<typeof ProductMediaSection>[0]["product"]

const product = {
  id: "prod_1",
  thumbnail: null,
  images: [
    { id: "img_a", url: "a.png" },
    { id: "img_b", url: "b.png" },
    { id: "img_c", url: "c.png" },
  ],
} as unknown as Product

const render = (node: ReactNode) => {
  m.slot = 0
  m.buttons = []
  m.boxes = []
  m.commands = {}
  renderToStaticMarkup(<>{node}</>)
}

beforeEach(() => {
  m.state = []
  m.update.mockClear()
})

/**
 * Review, 2026-12-15: a delete sent the images it kept as urls only, and the
 * product was given them again under new ids, without their variant links.
 */
describe("an image deleted from the admin product pages", () => {
  it("leaves the other images under their own ids, from the section", async () => {
    render(<ProductMediaSection product={product} />)
    m.boxes[1].onCheckedChange()
    render(<ProductMediaSection product={product} />)
    await m.commands["actions.delete"]()

    expect(m.update.mock.calls[0][0]).toStrictEqual({
      images: [
        { id: "img_a", url: "a.png" },
        { id: "img_c", url: "c.png" },
      ],
      thumbnail: undefined,
    })
  })

  it("leaves the other images under their own ids, from the gallery", async () => {
    render(<ProductMediaGallery product={product} />)
    await m.buttons
      .find(({ label }) => label.includes("products.media.deleteImageLabel"))!
      .onClick()

    expect(m.update.mock.calls[0][0]).toStrictEqual({
      images: [
        { id: "img_b", url: "b.png" },
        { id: "img_c", url: "c.png" },
      ],
      thumbnail: undefined,
    })
  })
})
