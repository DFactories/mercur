import { z } from "zod"
import { describe, expect, it } from "vitest"

// oxlint-disable-next-line import/no-unassigned-import
import "./zod-error-map.spec"

// The panel leaves `zod` external, so in production the map is called by the
// host's zod 4. This repo installs zod 4 too: every case of zod-error-map.spec
// runs here under the same major the host calls it with.
describe("the Zod error map under zod 4", () => {
  it("is exercised by zod 4, not zod 3", () => {
    // Without this, a root override back to zod 3 would quietly re-prove zod 3.
    expect(z.string()).toHaveProperty("_zod")
  })
})
