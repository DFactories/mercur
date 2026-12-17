import { Heading } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { useParams, useSearchParams } from "react-router-dom"

import { RouteDrawer } from "@components/modals"
import { useProduct, usePendingProductVariant } from "@hooks/api/products"
import { ProductEditVariantForm } from "./components/product-edit-variant-form"

export const ProductVariantEdit = () => {
  const { t } = useTranslation()
  const { id, product_id, variant_id } = useParams()
  const productId = product_id || id
  const [URLSearchParms] = useSearchParams()
  const searchVariantId = URLSearchParms.get("variant_id")

  const { variant, isPending, isError, error } = usePendingProductVariant(
    productId!,
    variant_id || searchVariantId!,
    {
      fields:
        "+options.id,+options.value,+options.option.id,+options.option.title",
    },
  )

  const {
    product,
    isPending: isProductPending,
    isError: isProductError,
    error: productError,
  } = useProduct(
    variant?.product_id!,
    {
      fields: "-variants",
    },
    {
      enabled: !!variant?.product_id,
    },
  )

  const ready = !isPending && !!variant && !isProductPending && !!product

  if (isError) {
    throw error
  }

  if (isProductError) {
    throw productError
  }

  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <RouteDrawer.Title asChild>
          <Heading>{t("products.variant.edit.header")}</Heading>
        </RouteDrawer.Title>
      </RouteDrawer.Header>
      {ready && <ProductEditVariantForm variant={variant} product={product} />}
    </RouteDrawer>
  )
}
