import config from "virtual:mercur/config"

// Offer conditions and the lead time in days came with Mercur 2.5.0; the
// operator sees neither until the marketplace turns it on through `offers` in
// the panel's Vite config.
export const offerFeatures = {
  conditions: config.offers?.conditions === true,
  leadtime: config.offers?.leadtime === true,
}
