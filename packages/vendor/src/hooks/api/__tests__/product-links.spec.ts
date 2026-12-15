import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("../../../lib/client", () => ({ sdk: {} }))
// The hooks only build the options they hand to useMutation; read them back without React.
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useMutation: (options: unknown) => options,
}))

import { queryClient } from "../../../lib/query-client"
import { useUpdateProductCategoryProducts } from "../categories"
import { useUpdateCollectionProducts } from "../collections"
import { productChangeQueryKeys } from "../products"

const pendingPanel = productChangeQueryKeys.detail("prod_1")

afterEach(() => queryClient.clear())

// A link change on a published master is queued as the store's request,
// which the product page's pending panel reads from this cache.
describe.each([
  ["a category", () => useUpdateProductCategoryProducts("pcat_1")],
  ["a collection", () => useUpdateCollectionProducts("pcol_1")],
])("adding products to %s", (_, hook) => {
  it("drops the cached pending requests of products", async () => {
    queryClient.setQueryData(pendingPanel, { product_change: null })
    const { onSuccess } = hook() as unknown as {
      onSuccess: (...args: unknown[]) => unknown
    }

    await onSuccess({ product_changes: [] }, { add: ["prod_1"] }, undefined)

    expect(queryClient.getQueryState(pendingPanel)?.isInvalidated).toBe(true)
  })
})
