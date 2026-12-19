import config from "virtual:mercur/config"

// Offer conditions and the lead time in days came with Mercur 2.5.0; sellers
// see neither until the marketplace turns it on through `offers` in the
// panel's Vite config.
export const offerFeatures = {
  conditions: config.offers?.conditions === true,
  leadtime: config.offers?.leadtime === true,
}

/**
 * The condition and lead time a new offer is created with. Both are left out
 * while their feature is off, so the offer gets neither, as before 2.5.0.
 */
export const offerFeatureFields = (
  row: { condition_id?: string; leadtime_to_ship?: number | "" },
  features: typeof offerFeatures = offerFeatures
): { condition_id?: string; leadtime_to_ship?: number } => ({
  ...(features.conditions && row.condition_id
    ? { condition_id: row.condition_id }
    : {}),
  ...(features.leadtime &&
  row.leadtime_to_ship !== "" &&
  row.leadtime_to_ship !== undefined
    ? { leadtime_to_ship: Number(row.leadtime_to_ship) }
    : {}),
})
