import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const panelConfig = vi.hoisted(() => ({ value: {} as Record<string, unknown> }))

vi.mock("virtual:mercur/config", () => ({
  get default() {
    return panelConfig.value
  },
}))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("@mercurjs/dashboard-shared", () => ({ DisplayExtensionZone: () => null }))
vi.mock("../../../components/common/action-menu", () => ({ ActionMenu: () => null }))
vi.mock("../common/hooks/use-delete-offer-action", () => ({
  useDeleteOfferAction: () => () => undefined,
}))

const offer = {
  id: "offer_1",
  sku: "SKU-1",
  leadtime_to_ship: 3,
  condition_id: "ofcond_new",
  condition: { label: "New" },
  product_variant: { title: "Small", options: [] },
}

const load = async () => {
  vi.resetModules()
  const features = await import("../../../lib/offer-features")
  const { OfferGeneralSection } = await import("../[id]/_components/offer-general-section")
  const { OfferVariantGeneralSection } = await import(
    "../[id]/variants/[offer_id]/_components/offer-variant-general-section"
  )
  return {
    ...features,
    offerPage: () =>
      renderToStaticMarkup(
        <OfferGeneralSection offer={offer as unknown as Parameters<typeof OfferGeneralSection>[0]["offer"]} />
      ),
    variantPage: () => renderToStaticMarkup(<OfferVariantGeneralSection offer={offer} />),
  }
}

describe("offer conditions and lead time in days (Mercur 2.5.0)", () => {
  beforeEach(() => {
    panelConfig.value = {}
  })

  // Each test re-imports the sections after resetModules, which transforms
  // their whole import graph again: over 5s beside the other packages' runs
  // under turbo.
  it("a store neither sees nor sends them by default", { timeout: 30_000 }, async () => {
    const { offerFeatures, offerFeatureFields, offerPage, variantPage } = await load()
    expect(offerFeatures).toEqual({
      conditions: false,
      leadtime: false,
      regionalPrices: false,
    })
    expect(offerFeatureFields({ condition_id: "ofcond_new", leadtime_to_ship: 3 })).toEqual({})
    expect(offerPage()).not.toContain("offers.fields.leadtime")
    expect(variantPage()).not.toContain("offers.fields.condition")
    expect(variantPage()).toContain("SKU-1")
  })

  it("each one comes back once the marketplace turns it on", { timeout: 30_000 }, async () => {
    panelConfig.value = { offers: { conditions: true, leadtime: true } }
    const { offerFeatureFields, offerPage, variantPage } = await load()
    expect(offerFeatureFields({ condition_id: "ofcond_new", leadtime_to_ship: 3 })).toEqual({
      condition_id: "ofcond_new",
      leadtime_to_ship: 3,
    })
    expect(offerFeatureFields({ condition_id: "", leadtime_to_ship: "" })).toEqual({})
    expect(offerPage()).toContain("offers.fields.leadtime")
    expect(variantPage()).toContain("offers.fields.condition")
    expect(variantPage()).toContain("New")
  })
})
