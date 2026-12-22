import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import type { MedusaContainer } from "@medusajs/framework/types"
import { deleteProductsWorkflow } from "@medusajs/medusa/core-flows"
import { AttributeType, MercurModules } from "@mercurjs/types"

import productAttributeValueLink from "../../../links/product-attribute-value-pivot-link"
import { findOfferPriceIds } from "../../offer/steps/soft-delete-offer-prices"
import type OfferModuleService from "../../../modules/offer/service"
import type ProductAttributeModuleService from "../../../modules/product-attribute/service"

type Leftovers = {
  attribute_ids: string[]
  value_ids: string[]
  offer_ids: string[]
  price_ids: string[]
}

const PER_PRODUCT_TYPES = new Set<string>([AttributeType.TEXT, AttributeType.UNIT])

/**
 * What the deleted products owned outside the product module: their
 * product-scoped attributes (values go with them) unless a product that lives
 * on still carries one of the values, the value row a global TEXT/UNIT
 * attribute creates for each product, and offers still live on them with their
 * prices. Select choices and the seeded toggle values belong to their attribute
 * and are never touched.
 */
const findLeftovers = async (
  container: MedusaContainer,
  productIds: string[]
): Promise<Leftovers> => {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  const [{ data: scoped }, { data: links }, { data: offers }] = await Promise.all([
    query.graph({
      entity: "product_attribute",
      fields: ["id"],
      filters: { product_id: productIds },
    }),
    // Medusa's delete has already soft-deleted the product's pivot rows.
    query.graph({
      entity: productAttributeValueLink.entryPoint,
      fields: ["product_attribute_value_id"],
      filters: { product_id: productIds },
      withDeleted: true,
    }),
    // The change pipeline closes a product's offers before deleting it; the
    // product batch route does not, and left them selling a deleted product.
    query.graph({
      entity: "offer",
      fields: ["id"],
      filters: { product_id: productIds },
    }),
  ])

  const linkedValueIds = Array.from(
    new Set(
      (links as { product_attribute_value_id: string }[]).map(
        (l) => l.product_attribute_value_id
      )
    )
  )
  const { data: values } = linkedValueIds.length
    ? await query.graph({
        entity: "product_attribute_value",
        fields: ["id", "attribute.type", "attribute.product_id", "products.id"],
        filters: { id: linkedValueIds },
      })
    : { data: [] }

  const perProduct = (
    values as {
      id: string
      attribute?: { type: string; product_id: string | null } | null
      products?: { id: string }[] | null
    }[]
  ).filter(
    (v) =>
      !!v.attribute &&
      !v.attribute.product_id &&
      PER_PRODUCT_TYPES.has(v.attribute.type) &&
      !(v.products ?? []).length
  )

  const scopedIds = (scoped as { id: string }[]).map((a) => a.id)
  // Read from the values: an attribute never lists its TEXT and UNIT ones.
  const { data: scopedValues } = scopedIds.length
    ? await query.graph({
        entity: "product_attribute_value",
        fields: ["attribute_id", "products.id"],
        filters: { attribute_id: scopedIds },
      })
    : { data: [] }
  const deleted = new Set(productIds)
  const stillUsed = new Set(
    (
      scopedValues as {
        attribute_id: string
        products?: ({ id: string } | undefined)[] | null
      }[]
    )
      .filter((v) => (v.products ?? []).some((p) => !!p && !deleted.has(p.id)))
      .map((v) => v.attribute_id)
  )

  const offerIds = (offers as { id: string }[]).map((o) => o.id)
  return {
    attribute_ids: scopedIds.filter((id) => !stillUsed.has(id)),
    value_ids: perProduct.map((v) => v.id),
    offer_ids: offerIds,
    price_ids: await findOfferPriceIds(container, offerIds),
  }
}

/**
 * Every delete path reaches Medusa's deleteProductsWorkflow — the change
 * pipeline as a step, the product batch route directly — so the rows a product
 * owned outside the product module go with it here.
 */
deleteProductsWorkflow.hooks.productsDeleted(
  async ({ ids }, { container }) => {
    const leftovers = await findLeftovers(container, ids)
    const attributes = container.resolve<ProductAttributeModuleService>(
      MercurModules.PRODUCT_ATTRIBUTE
    )

    if (leftovers.attribute_ids.length) {
      await attributes.softDeleteProductAttributes(leftovers.attribute_ids)
    }
    if (leftovers.value_ids.length) {
      await attributes.softDeleteProductAttributeValues(leftovers.value_ids)
    }
    if (leftovers.offer_ids.length) {
      await container
        .resolve<OfferModuleService>(MercurModules.OFFER)
        .softDeleteOffers(leftovers.offer_ids)
    }
    if (leftovers.price_ids.length) {
      await container.resolve(Modules.PRICING).softDeletePrices(leftovers.price_ids)
    }

    return new StepResponse(void 0, leftovers)
  },
  async (leftovers, { container }) => {
    if (!leftovers) {
      return
    }
    const attributes = container.resolve<ProductAttributeModuleService>(
      MercurModules.PRODUCT_ATTRIBUTE
    )

    if (leftovers.attribute_ids.length) {
      await attributes.restoreProductAttributes(leftovers.attribute_ids)
    }
    if (leftovers.value_ids.length) {
      await attributes.restoreProductAttributeValues(leftovers.value_ids)
    }
    if (leftovers.offer_ids.length) {
      await container
        .resolve<OfferModuleService>(MercurModules.OFFER)
        .restoreOffers(leftovers.offer_ids)
    }
    if (leftovers.price_ids.length) {
      await container.resolve(Modules.PRICING).restorePrices(leftovers.price_ids)
    }
  }
)
