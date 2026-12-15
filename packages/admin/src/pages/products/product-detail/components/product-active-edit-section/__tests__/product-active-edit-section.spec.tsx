import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({
  confirm: vi.fn(),
  reject: vi.fn(),
  refetch: vi.fn(),
  toastError: vi.fn(),
  prompts: [] as { onConfirm: (note: string | undefined) => Promise<void> }[],
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("@medusajs/ui", () => ({
  Button: () => null,
  Text: () => null,
  toast: { success: vi.fn(), error: m.toastError },
}))

vi.mock("@mercurjs/dashboard-shared", () => ({
  ProductChangePanel: () => null,
}))

vi.mock("@components/common/confirm-prompt", () => ({
  ConfirmPrompt: (props: { onConfirm: (note: string | undefined) => Promise<void> }) => {
    m.prompts.push(props)
    return null
  },
}))

vi.mock("@hooks/api/products", () => ({
  useProductChange: () => ({
    product_change: { id: "pc_1", status: "pending", actions: [] },
    revision: 3,
    isError: false,
    refetch: m.refetch,
  }),
  useConfirmProductChange: () => ({ mutateAsync: m.confirm, isPending: false }),
  useRejectProductChange: () => ({ mutateAsync: m.reject, isPending: false }),
}))

vi.mock("@hooks/api/sellers", () => ({
  useSeller: () => ({ seller: undefined }),
}))

vi.mock("@lib/client", () => ({ sdk: {} }))

import { ProductActiveEditSection } from "../product-active-edit-section"

type Product = ComponentProps<typeof ProductActiveEditSection>["product"]

// The first prompt confirms, the second declines.
const prompts = () => {
  m.prompts.length = 0
  renderToStaticMarkup(
    <ProductActiveEditSection
      product={{ id: "prod_1", title: "Shown" } as unknown as Product}
    />,
  )
  const [confirm, decline] = m.prompts
  return { confirm, decline }
}

/**
 * Review, 2026-12-15: a store's save landed between the operator opening a
 * request and confirming it, and the confirm applied the save unseen.
 */
describe("ProductActiveEditSection", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("confirms and declines the request as the operator was shown it", async () => {
    const { confirm, decline } = prompts()

    await confirm.onConfirm("looks right")
    await decline.onConfirm("no")

    expect(m.confirm).toHaveBeenCalledWith({ internal_note: "looks right", revision: 3 })
    expect(m.reject).toHaveBeenCalledWith({ reason: "no", revision: 3 })
  })

  it("shows the request again when a review is refused", async () => {
    m.confirm.mockRejectedValueOnce(new Error("changed since review"))
    m.reject.mockRejectedValueOnce(new Error("changed since review"))
    const { confirm, decline } = prompts()

    await confirm.onConfirm(undefined)
    await decline.onConfirm(undefined)

    expect(m.toastError).toHaveBeenCalledWith("changed since review")
    expect(m.refetch).toHaveBeenCalledTimes(2)
  })
})
