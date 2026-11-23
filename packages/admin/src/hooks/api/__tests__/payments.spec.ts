import { describe, expect, it, vi } from "vitest"

const refund = vi.hoisted(() => vi.fn())

vi.mock("../../../lib/client", () => ({
  sdk: { admin: { payments: { $id: { refund: { mutate: refund } } } } },
}))
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  // The options the hook builds, so the request can be made without React.
  useMutation: (options: unknown) => options,
}))

import { useRefundPayment } from "../payments"

/**
 * A store checkout's payment pays every order of the cart and is linked to
 * none of them, so the backend refunds the order the page names, up to what
 * that order was paid. Without the order the refund was refused.
 */
describe("useRefundPayment", () => {
  it("names the order the refund is for", async () => {
    const { mutationFn } = useRefundPayment("order_1", "pay_1") as unknown as {
      mutationFn: (payload: { amount: number }) => Promise<unknown>
    }

    await mutationFn({ amount: 100 })

    expect(refund).toHaveBeenCalledWith({
      $id: "pay_1",
      order_id: "order_1",
      amount: 100,
    })
  })
})
