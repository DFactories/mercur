import { ProductChangeActionDTO, ProductChangeActionType } from "@mercurjs/types"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, test, vi } from "vitest"

import { ProductChangePanel, ProductChangeResolvers } from "./product-change-panel"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

const value = (name: string) => ({ id: name, name })

test("shows the selection a request leaves behind, whatever the product holds by now", () => {
  const html = renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <ProductChangePanel
        actions={[
          {
            id: "act_1",
            product_id: "prod_1",
            action: ProductChangeActionType.ATTRIBUTE_UPDATE,
            details: {
              update: { id: "attr_1", value_ids: ["Black"] },
              previous_value: { attribute_id: "attr_1", value_ids: ["White"], value: null },
            },
          } as unknown as ProductChangeActionDTO,
        ]}
        product={{
          id: "prod_1",
          attributes: [
            {
              id: "attr_1",
              name: "Colour",
              values: [value("Red")],
              all_values: ["White", "Black", "Red"].map(value),
            },
          ],
        }}
        resolvers={{} as ProductChangeResolvers}
      />
    </QueryClientProvider>
  )

  expect(html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|")).toContain(
    "|Colour / |Red| → Black|"
  )
})
