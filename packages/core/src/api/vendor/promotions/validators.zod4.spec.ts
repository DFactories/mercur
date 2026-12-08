import {
  ApplicationMethodTargetType,
  ApplicationMethodType,
  PromotionType,
} from "@medusajs/framework/utils"
import { describe, expect, it, vi } from "vitest"

import { VendorCreatePromotion, VendorUpdatePromotion } from "./validators"

// The host runs this plugin on zod 4.2.0, while this repo's root override
// installs zod 3. The `zod/v4` subpath of that zod 3 is zod 4's API.
vi.mock("zod", () => vi.importActual("zod/v4"))

const additional_data = { source: "import" }

describe("a vendor promotion's additional_data under zod 4", () => {
  it("is parsed by zod 4, not zod 3", () => {
    // Without this, a swap that silently failed would re-prove zod 3 only.
    expect(VendorCreatePromotion).toHaveProperty("_zod")
  })

  it("is accepted on create", () => {
    const result = VendorCreatePromotion.safeParse({
      code: "SALE10",
      type: PromotionType.STANDARD,
      application_method: {
        value: 10,
        type: ApplicationMethodType.PERCENTAGE,
        target_type: ApplicationMethodTargetType.ITEMS,
        allocation: "across",
      },
      additional_data,
    })

    expect(result.error?.issues).toBeUndefined()
    expect(result.data?.additional_data).toEqual(additional_data)
  })

  it("is accepted on update", () => {
    const result = VendorUpdatePromotion.safeParse({ additional_data })

    expect(result.error?.issues).toBeUndefined()
    expect(result.data?.additional_data).toEqual(additional_data)
  })
})
