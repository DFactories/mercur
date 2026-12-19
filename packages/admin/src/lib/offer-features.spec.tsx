import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, test, vi } from "vitest"

const panelConfig = vi.hoisted(() => ({ value: {} as Record<string, unknown> }))

vi.mock("virtual:mercur/config", () => ({
  get default() {
    return panelConfig.value
  },
}))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

const offer = {
  shipping_profile: { id: "sp_1", name: "Default", type: "default" },
  leadtime_to_ship: 3,
} as Parameters<
  typeof import("../pages/offers/[id]/variants/[offer_id]/_components/offer-variant-shipping-section").OfferVariantShippingSection
>[0]["offer"]

const load = async () => {
  vi.resetModules()
  const { offerFeatures } = await import("./offer-features")
  const { OfferVariantShippingSection } = await import(
    "../pages/offers/[id]/variants/[offer_id]/_components/offer-variant-shipping-section"
  )
  return {
    offerFeatures,
    shipping: () => renderToStaticMarkup(<OfferVariantShippingSection offer={offer} />),
  }
}

describe("offer conditions and lead time in days (Mercur 2.5.0)", () => {
  beforeEach(() => {
    panelConfig.value = {}
  })

  // Each test re-imports the section after resetModules, which transforms
  // its whole import graph again: about 2s alone, over 5s beside the other
  // packages' runs under turbo.
  test("a panel built without the switch shows neither", { timeout: 30_000 }, async () => {
    const { offerFeatures, shipping } = await load()
    expect(offerFeatures).toEqual({ conditions: false, leadtime: false })
    expect(shipping()).toContain("Default")
    expect(shipping()).not.toContain("offers.fields.leadtime")
  })

  test("the lead time comes back once the marketplace turns it on", { timeout: 30_000 }, async () => {
    panelConfig.value = { offers: { leadtime: true } }
    const { offerFeatures, shipping } = await load()
    expect(offerFeatures).toEqual({ conditions: false, leadtime: true })
    expect(shipping()).toContain("offers.fields.leadtime")
  })
})
