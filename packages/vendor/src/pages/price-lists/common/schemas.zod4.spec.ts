import { describe, expect, it, vi } from "vitest"

import { PriceListUpdateOffersSchema } from "./schemas"
// oxlint-disable-next-line import/no-unassigned-import
import "./schemas.spec"

// The panel leaves `zod` external, so in production these forms are parsed by
// the host's zod 4, while this repo's root override installs zod 3. The
// `zod/v4` subpath of that zod 3 is zod 4's API: every case of schemas.spec
// runs again under it.
vi.mock("zod", () => vi.importActual("zod/v4"))

describe("the price-list forms under zod 4", () => {
  it("are built by zod 4, not zod 3", () => {
    // Without this, a swap that silently failed would re-prove zod 3 only.
    expect(PriceListUpdateOffersSchema).toHaveProperty("_zod")
  })
})
