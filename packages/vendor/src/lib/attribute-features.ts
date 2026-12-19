import config from "virtual:mercur/config"

// Variant-level attributes came with Mercur 2.5.0; the variant page shows them
// only once the marketplace turns them on through `attributes` in the panel's
// Vite config.
export const attributeFeatures = {
  variantLevel: config.attributes?.variantLevel === true,
}
