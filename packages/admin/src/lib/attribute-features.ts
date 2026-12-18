import config from "virtual:mercur/config"
import { AttributeType } from "@mercurjs/types"

// Mercur 2.5.0 brought these; the marketplace offers none of them until it
// turns each one on through `attributes` in the panel's Vite config.
export const attributeFeatures = {
  variantLevel: config.attributes?.variantLevel === true,
  dateType: config.attributes?.dateType === true,
  valuePattern: config.attributes?.valuePattern === true,
}

export const offeredAttributeTypes = <T extends string>(
  types: readonly T[],
  features: Pick<typeof attributeFeatures, "dateType"> = attributeFeatures
): T[] =>
  types.filter((type) => features.dateType || type !== AttributeType.DATE)
