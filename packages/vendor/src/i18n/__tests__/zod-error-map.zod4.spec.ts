import { z } from "zod"
import { describe, expect, it, vi } from "vitest"

// oxlint-disable-next-line import/no-unassigned-import
import "./zod-error-map.spec"

// The panel leaves `zod` external, so in production the map is called by the
// host's zod 4, while this repo's root override installs zod 3. The `zod/v4`
// subpath of that zod 3 is zod 4's API: every case of zod-error-map.spec runs
// again under it.
vi.mock("zod", () => vi.importActual("zod/v4"))

describe("the Zod error map under zod 4", () => {
  it("is exercised by zod 4, not zod 3", () => {
    // Without this, a swap that silently failed would re-prove zod 3 only.
    expect(z.string()).toHaveProperty("_zod")
  })
})
