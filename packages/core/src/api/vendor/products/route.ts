import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys, ProductStatus } from "@medusajs/framework/utils"
import { AdditionalData } from "@medusajs/framework/types"
import { HttpTypes } from "@mercurjs/types"

import {
  createProductsWorkflow,
  type CreateProductsWorkflowInput,
} from "../../../workflows/product/workflows/create-products"
import {
<<<<<<< HEAD
  annotatePendingChanges,
=======
  assertProductAttributesNotInternal,
>>>>>>> origin/upstream/2.5.0-pin
  enrichProductAttributes,
  listProducts,
  withoutLinkedAttributeValues,
  wrapProductVariantsWithOffers,
} from "../../utils"
import { annotateEditableProducts, enrichProductChangeRequests } from "./helpers"
import { VendorCreateProductType, VendorGetProductsParamsType } from "./validators"

export const GET = async (
  req: AuthenticatedMedusaRequest<VendorGetProductsParamsType>,
  res: MedusaResponse<HttpTypes.VendorProductListResponse>
) => {
  const sellerId = req.seller_context!.seller_id

  const withOffers = req.queryConfig.fields.some((field) =>
    field.includes("variants.offers")
  )
  if (withOffers) {
    req.queryConfig.fields = req.queryConfig.fields.filter(
      (field) => !field.includes("variants.offers")
    )
  }

  // Who sees what is already in `filterableFields` (applySellerProductLinkFilter
  // and the `mine` filter), in terms query.graph can answer, so the list never
  // takes upstream's index-side visibility clause.
  const { products, count, estimate_count, offset, limit } = await listProducts<
    HttpTypes.VendorProductListResponse["products"][number]
  >(req.scope, {
    fields: withoutLinkedAttributeValues(req.queryConfig.fields),
    filters: req.filterableFields,
    pagination: req.queryConfig.pagination,
    cache: { ttl: 60, tags: ["LinkProductSeller:list:*"] },
    exactCount: true,
  })

<<<<<<< HEAD
  await enrichProductAttributes(req.scope, products as any[])
  await annotatePendingChanges(req.scope, products as { id: string }[], sellerId)
=======
  await enrichProductAttributes(req.scope, products as any[], {
    hideInternal: true,
  })
>>>>>>> origin/upstream/2.5.0-pin
  await enrichProductChangeRequests(
    req.scope,
    products as Parameters<typeof enrichProductChangeRequests>[1]
  )
  await annotateEditableProducts(req.scope, sellerId, products as { id: string }[])

  if (withOffers) {
    await wrapProductVariantsWithOffers(
      req.scope,
      products as Parameters<typeof wrapProductVariantsWithOffers>[1],
      sellerId
    )
  }

  res.json({ products, count, estimate_count, offset, limit })
}

export const POST = async (
  req: AuthenticatedMedusaRequest<VendorCreateProductType & AdditionalData>,
  res: MedusaResponse<HttpTypes.VendorProductResponse>
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const sellerId = req.seller_context!.seller_id

  const { additional_data, ...payload } = req.validatedBody

<<<<<<< HEAD
  // A created product is a shared master product. No `product_seller` row is
  // written: that link names the store an operator made a product for. The
  // creator is recorded by `created_by` in the change history, which is what
  // keeps an unpublished submission visible to it alone.
=======
  await assertProductAttributesNotInternal(
    req.scope,
    (payload.attributes ?? []).flatMap((ref) => ("id" in ref ? [ref.id] : []))
  )

>>>>>>> origin/upstream/2.5.0-pin
  const productInput = {
    ...payload,
    status: payload.status ?? ProductStatus.PROPOSED,
  } as unknown as CreateProductsWorkflowInput["products"][number]

  const { result } = await createProductsWorkflow(req.scope).run({
    input: {
      products: [productInput],
      created_by: sellerId,
      additional_data,
    },
  })

  const createdId = (result as { id: string }[])[0].id

  const {
    data: [product],
  } = await query.graph({
    entity: "product",
    fields: withoutLinkedAttributeValues(req.queryConfig.fields),
    filters: { id: createdId },
  })

  await enrichProductAttributes(req.scope, [product], {
    hideInternal: true,
  })

  res.status(201).json({ product })
}
