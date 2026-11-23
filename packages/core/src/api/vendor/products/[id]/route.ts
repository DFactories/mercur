import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import {
  ContainerRegistrationKeys,
  MedusaError,
  promiseAll,
} from "@medusajs/framework/utils"
import { AdditionalData } from "@medusajs/framework/types"
import { updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import { HttpTypes, ProductChangeDTO } from "@mercurjs/types"

import { productEditDeleteProductWorkflow } from "../../../../workflows/product-edit/workflows/product-edit-delete-product"
import { productEditUpdateProductWorkflow } from "../../../../workflows/product-edit/workflows/product-edit-update-product"
import {
  enrichProductAttributes,
  withoutLinkedAttributeValues,
  wrapProductVariantsWithOffers,
} from "../../../utils"
import { validateSellerOrGlobalShippingProfile } from "../../shipping-profiles/helpers"
import {
  enrichProductChangeRequests,
  ensureSellerOwnsProduct,
  getProductIdsCreatedBySellers,
  getSellerOwnedProductIds,
} from "../helpers"
import { VendorUpdateProductType } from "../validators"

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<HttpTypes.VendorProductResponse>
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  const withOffers = req.queryConfig.fields.some((field) =>
    field.includes("variants.offers")
  )
  if (withOffers) {
    req.queryConfig.fields = req.queryConfig.fields.filter(
      (field) => !field.includes("variants.offers")
    )
  }

  const {
    data: [product],
  } = await query.graph({
    entity: "product",
    fields: withoutLinkedAttributeValues(req.queryConfig.fields),
    filters: { id: req.params.id },
  })

  if (!product) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Product with id ${req.params.id} was not found`
    )
  }

  await enrichProductAttributes(req.scope, [product])
  await enrichProductChangeRequests(
    req.scope,
    [product] as Parameters<typeof enrichProductChangeRequests>[1]
  )

  if (withOffers) {
    await wrapProductVariantsWithOffers(
      req.scope,
      [product] as Parameters<typeof wrapProductVariantsWithOffers>[1],
      req.seller_context!.seller_id
    )
  }

  res.json({ product })
}

export const POST = async (
  req: AuthenticatedMedusaRequest<VendorUpdateProductType & AdditionalData>,
  res: MedusaResponse<{ product_change: ProductChangeDTO | null }>
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const sellerId = req.seller_context!.seller_id

  const { additional_data, shipping_profile_id, ...update } = req.validatedBody
  const picksProfile = shipping_profile_id !== undefined

  // AUD-U05: a store picks one of the operator's profiles for a product of its
  // own; one it can only read is refused. Checked before anything is written,
  // applied at once (never queued for review) by Medusa's product update,
  // which dismisses the old link.
  if (picksProfile) {
    await ensureSellerOwnsProduct(req.scope, sellerId, [req.params.id])
    // The operator's allowlist lets a store sell a product another store
    // made, never move it (see getSellerUnpublishedProductIds).
    const [made, storeMade] = await promiseAll([
      getSellerOwnedProductIds(req.scope, sellerId, [req.params.id]),
      getProductIdsCreatedBySellers(req.scope, [req.params.id]),
    ])
    if (!made.length && storeMade.has(req.params.id)) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `Product with id ${req.params.id} was not found`
      )
    }
    await validateSellerOrGlobalShippingProfile(
      req.scope,
      sellerId,
      shipping_profile_id
    )
  }

  let product_change: ProductChangeDTO | null = null
  if (!picksProfile || Object.keys(update).length || additional_data) {
    const { result } = await productEditUpdateProductWorkflow(req.scope).run({
      input: {
        product_id: req.params.id,
        created_by: sellerId,
        update: update as Record<string, unknown>,
        additional_data,
      },
    })

    const {
      data: [staged],
    } = await query.graph({
      entity: "product_change",
      fields: ["*", "actions.*"],
      filters: { id: result.id },
    })
    product_change = staged ?? result
  }

  if (picksProfile) {
    await updateProductsWorkflow(req.scope).run({
      input: { products: [{ id: req.params.id, shipping_profile_id }] },
    })
  }

  res.status(202).json({ product_change })
}

export const DELETE = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<{ product_change: ProductChangeDTO }>
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const sellerId = req.seller_context!.seller_id
  const { result } = await productEditDeleteProductWorkflow(req.scope).run({
    input: {
      product_id: req.params.id,
      created_by: sellerId,
    },
  })

  const {
    data: [product_change],
  } = await query.graph({
    entity: "product_change",
    fields: ["*", "actions.*"],
    filters: { id: result.id },
  })

  res.status(202).json({ product_change: product_change ?? result })
}
