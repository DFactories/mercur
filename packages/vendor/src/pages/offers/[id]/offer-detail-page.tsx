import { useLoaderData, useParams } from "react-router-dom"

import { Container } from "@medusajs/ui"
import { CORE_LAYOUT_IDS } from "@mercurjs/dashboard-sdk"
import {
  isForbidden,
  LayoutComposer,
  SectionNoAccess,
  useLinkQuery,
} from "@mercurjs/dashboard-shared"

import { TwoColumnPageSkeleton } from "../../../components/common/skeleton"
import { useOffers } from "../../../hooks/api/offers"
import { useProduct } from "../../../hooks/api/products"
import { ProductMediaSection } from "../../products/[id]/_components/product-media-section"
import { OFFER_PRODUCT_DETAIL_FIELDS } from "../common/constants"
import { OfferProduct } from "../common/types"
import { OfferDetailGeneralSection } from "./_components/offer-detail-general-section"
import { OfferVariantsSection } from "./_components/offer-variants-section"
import { OfferAssociatedProductSection } from "./_components/offer-associated-product-section"
import { loader } from "./loader"

export const OfferDetailPage = () => {
  const { id } = useParams()
  const initialData = useLoaderData() as Awaited<ReturnType<typeof loader>>
  const query = useLinkQuery("offer", OFFER_PRODUCT_DETAIL_FIELDS)

  const { product, isLoading, isError, error } = useProduct(id!, query, {
    initialData,
  })

  // An offer whose variant was removed from the product is no longer wrapped
  // under any variant, so the table above would never show it — yet it still
  // holds its SKU and stays on the store. Listed so its seller can delete it.
  const { offers: productOffers } = useOffers(
    { product_id: id!, fields: "id,sku,variant_id,created_at,updated_at" },
    { enabled: !!product },
  )

  if (isError) {
    if (isForbidden(error)) {
      return (
        <Container className="p-0">
          <SectionNoAccess />
        </Container>
      )
    }
    throw error
  }

  if (isLoading || !product) {
    return <TwoColumnPageSkeleton mainSections={3} sidebarSections={1} />
  }

  const typed = product as OfferProduct
  const liveVariantIds = new Set((typed.variants ?? []).map((v) => v.id))
  const removedVariantOffers = (productOffers ?? []).filter(
    (offer) => !liveVariantIds.has(offer.variant_id),
  )

  return (
    <LayoutComposer
      widgetsZonePrefix="offers.detail"
      preferredLayoutId={CORE_LAYOUT_IDS.TWO_COLUMN}
      data={typed}
      sections={{
        main: (
          <>
            <LayoutComposer.Entry id="OfferDetailGeneralSection">
              <OfferDetailGeneralSection product={typed} />
            </LayoutComposer.Entry>
            <LayoutComposer.Entry id="ProductMediaSection">
              <ProductMediaSection product={typed} readOnly />
            </LayoutComposer.Entry>
            <LayoutComposer.Entry id="OfferVariantsSection">
              <OfferVariantsSection
                variants={typed.variants}
                removedVariantOffers={removedVariantOffers}
                thumbnail={typed.thumbnail}
              />
            </LayoutComposer.Entry>
          </>
        ),
        side: (
          <LayoutComposer.Entry id="OfferAssociatedProductSection">
            <OfferAssociatedProductSection product={typed} />
          </LayoutComposer.Entry>
        ),
      }}
    />
  )
}

export const Component = OfferDetailPage
