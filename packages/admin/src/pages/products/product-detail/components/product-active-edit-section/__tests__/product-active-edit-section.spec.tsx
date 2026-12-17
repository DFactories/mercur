import type { ComponentProps, ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

type Prompt = { open: boolean; onConfirm: (note: string | undefined) => Promise<void> }

const m = vi.hoisted(() => ({
  confirm: vi.fn(),
  reject: vi.fn(),
  refetch: vi.fn(),
  toastError: vi.fn(),
  changeId: "pc_1",
  revision: 3,
  prompts: [] as Prompt[],
  buttons: {} as Record<string, () => void>,
  state: [] as unknown[],
  slot: 0,
}))

// A static render keeps no state between renders; this keeps the section's,
// so a test can click, render again and see what the operator would.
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
        m.state[slot] = next
      },
    ]
  }
  return { ...react, useState }
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("@medusajs/ui", () => ({
  Button: ({ onClick, "data-testid": testId }: { onClick: () => void; "data-testid": string }) => {
    m.buttons[testId] = onClick
    return null
  },
  Text: () => null,
  toast: { success: vi.fn(), error: m.toastError },
}))

vi.mock("@mercurjs/dashboard-shared", () => ({
  ProductChangePanel: ({ footer }: { footer: ReactNode }) => <>{footer}</>,
  // An operator whose role reviews products: the review buttons are offered.
  usePermissions: () => ({ can: () => true }),
  PermissionAction: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

vi.mock("@components/common/confirm-prompt", () => ({
  ConfirmPrompt: (props: Prompt) => {
    m.prompts.push(props)
    return null
  },
}))

vi.mock("@hooks/api/products", () => ({
  useProductChange: () => ({
    product_change: { id: m.changeId, status: "pending", actions: [] },
    revision: m.revision,
    isError: false,
    refetch: m.refetch,
  }),
  useConfirmProductChange: (id: string) => ({
    mutateAsync: (body: unknown) => m.confirm(id, body),
    isPending: false,
  }),
  useRejectProductChange: (id: string) => ({
    mutateAsync: (body: unknown) => m.reject(id, body),
    isPending: false,
  }),
}))

vi.mock("@hooks/api/sellers", () => ({
  useSeller: () => ({ seller: undefined }),
}))

vi.mock("@lib/client", () => ({ sdk: {} }))

import { ProductActiveEditSection } from "../product-active-edit-section"

type Product = ComponentProps<typeof ProductActiveEditSection>["product"]

// The first prompt confirms, the second declines.
const render = () => {
  m.slot = 0
  m.prompts.length = 0
  renderToStaticMarkup(
    <ProductActiveEditSection
      product={{ id: "prod_1", title: "Shown" } as unknown as Product}
    />,
  )
  const [confirm, decline] = m.prompts
  return { confirm, decline }
}

const open = (button: "confirm" | "reject") => {
  render()
  m.buttons[`product-active-edit-${button}-button`]()
  return render()
}

/**
 * Review, 2026-12-15: a store's save landed between the operator opening a
 * request and confirming it, and the confirm applied the save unseen.
 */
describe("ProductActiveEditSection", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.state = []
    m.changeId = "pc_1"
    m.revision = 3
  })

  it("confirms and declines the request as the operator was shown it", async () => {
    await open("confirm").confirm.onConfirm("looks right")
    await open("reject").decline.onConfirm("no")

    expect(m.confirm).toHaveBeenCalledWith("pc_1", { internal_note: "looks right", revision: 3 })
    expect(m.reject).toHaveBeenCalledWith("pc_1", { reason: "no", revision: 3 })
  })

  it("checks the request as it was when the prompt opened, not as refetched since", async () => {
    open("confirm")
    m.revision = 4
    await render().confirm.onConfirm(undefined)

    m.revision = 3
    open("reject")
    m.revision = 4
    await render().decline.onConfirm(undefined)

    expect(m.confirm).toHaveBeenCalledWith("pc_1", { internal_note: undefined, revision: 3 })
    expect(m.reject).toHaveBeenCalledWith("pc_1", { reason: undefined, revision: 3 })
  })

  // Several stores may hold a request on one product, and the page shows one.
  it("reviews the request the prompt opened on, even when another one shows since", async () => {
    open("confirm")
    m.changeId = "pc_2"
    await render().confirm.onConfirm(undefined)

    m.changeId = "pc_1"
    open("reject")
    m.changeId = "pc_2"
    await render().decline.onConfirm(undefined)

    expect(m.confirm).toHaveBeenCalledWith("pc_1", { internal_note: undefined, revision: 3 })
    expect(m.reject).toHaveBeenCalledWith("pc_1", { reason: undefined, revision: 3 })
  })

  it("closes the prompt and shows the request again when a review is refused", async () => {
    m.confirm.mockRejectedValueOnce(new Error("changed since review"))
    m.reject.mockRejectedValueOnce(new Error("changed since review"))

    const { confirm } = open("confirm")
    expect(confirm.open).toBe(true)
    await confirm.onConfirm(undefined)
    expect(render().confirm.open).toBe(false)

    const { decline } = open("reject")
    expect(decline.open).toBe(true)
    await decline.onConfirm(undefined)
    expect(render().decline.open).toBe(false)

    expect(m.toastError).toHaveBeenCalledWith("changed since review")
    expect(m.refetch).toHaveBeenCalledTimes(2)
  })
})
