import { createStep } from "@medusajs/framework/workflows-sdk"
import { MedusaError, ProductStatus } from "@medusajs/framework/utils"

export const validateOfferProductsStepId = "validate-offer-products"

export type ValidateOfferProductsStepInput = {
  offers: { seller_id: string; variant_id: string }[]
  variants: {
    id: string
    product?: { id: string; status?: string } | null
  }[]
}

/**
 * A rejected product cannot be offered by anyone. The product–seller link is
 * not checked here: it names the store a product was made for and does not
 * limit who offers on a published master. Which unpublished products a store
 * may reach is decided by the vendor routes (`ensureSellerCanOfferOnVariants`).
 */
export const validateOfferProductsStep = createStep(
  validateOfferProductsStepId,
  async ({ offers, variants }: ValidateOfferProductsStepInput) => {
    const productByVariant = new Map(
      variants.map((variant) => [variant.id, variant.product ?? null])
    )

    for (const offer of offers) {
      const product = productByVariant.get(offer.variant_id)
      if (product?.status === ProductStatus.REJECTED) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Product ${product.id} was rejected and cannot be offered`
        )
      }
    }
  }
)
