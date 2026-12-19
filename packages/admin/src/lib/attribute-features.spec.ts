import { describe, expect, test, vi } from "vitest"
import { AttributeType } from "@mercurjs/types"

vi.mock("virtual:mercur/config", () => ({ default: {} }))

import { attributeFeatures, offeredAttributeTypes } from "./attribute-features"
import { ATTRIBUTE_TYPE_OPTIONS } from "../pages/attributes/attribute-edit/schema"

describe("attribute features added in 2.5.0", () => {
  test("a panel built without the switches offers none of them", () => {
    expect(attributeFeatures).toEqual({
      variantLevel: false,
      dateType: false,
      valuePattern: false,
    })
  })

  test("the operator is not offered the date type until it is turned on", () => {
    expect(offeredAttributeTypes(ATTRIBUTE_TYPE_OPTIONS)).toEqual([
      AttributeType.SINGLE_SELECT,
      AttributeType.MULTI_SELECT,
      AttributeType.UNIT,
      AttributeType.TOGGLE,
      AttributeType.TEXT,
    ])
    expect(
      offeredAttributeTypes(ATTRIBUTE_TYPE_OPTIONS, { dateType: true })
    ).toContain(AttributeType.DATE)
  })
})
