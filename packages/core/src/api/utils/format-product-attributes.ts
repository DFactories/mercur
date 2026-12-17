import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import {
  AttributeScope,
  AttributeType,
  type ProductAttributeDTO,
  type ProductAttributeValueDTO,
  type WrappedProductAttributeDTO,
  type WrappedProductAttributeValueDTO,
} from "@mercurjs/types"

const SELECT_TYPES = new Set<AttributeType>([
  AttributeType.SINGLE_SELECT,
  AttributeType.MULTI_SELECT,
])

const byRank = (
  a: WrappedProductAttributeValueDTO,
  b: WrappedProductAttributeValueDTO,
) => (a.rank ?? 0) - (b.rank ?? 0)

const toValue = (
  v: ProductAttributeValueDTO,
): WrappedProductAttributeValueDTO => ({ id: v.id, name: v.name, rank: v.rank })

<<<<<<< HEAD
/**
 * Only a `multi_select` attribute is mirrored onto a ProductOption, so only that
 * kind can define variants. A dictionary entry such as a `unit` "capacity" may
 * carry `is_variant_axis` as a descriptive hint; reporting it as an axis made
 * the variant forms send it as an option the product does not have, and Medusa
 * refused every save.
 */
const definesVariants = (attribute?: {
  type?: AttributeType | string | null
  is_variant_axis?: boolean | null
}) =>
  !!attribute?.is_variant_axis && attribute?.type === AttributeType.MULTI_SELECT

export function wrapProductWithProductAttributes(products: any[]): void {
=======
export type EnrichProductAttributesOptions = {
  /**
   * Drop internal (admin-only) attributes from the wrapped `attributes` and
   * from the raw `product_attribute_values` / `scoped_attributes` arrays that
   * also reach the response. Used by the vendor and store surfaces.
   */
  hideInternal?: boolean
}

const isInternalAttribute = (
  attribute: Pick<ProductAttributeDTO, "is_internal"> | null | undefined,
): boolean => !!attribute?.is_internal

export function wrapProductWithProductAttributes(
  products: any[],
  options: EnrichProductAttributesOptions = {},
): void {
>>>>>>> origin/upstream/2.5.0-pin
  if (!products?.length) return

  for (const product of products) {
    if (!product) continue

    const attrsById = new Map<string, WrappedProductAttributeDTO>()

    if (Array.isArray(product.product_attribute_values)) {
      product.product_attribute_values =
        product.product_attribute_values.filter(Boolean)
    }

    if (options.hideInternal) {
      if (Array.isArray(product.scoped_attributes)) {
        product.scoped_attributes = product.scoped_attributes.filter(
          (scoped: ProductAttributeDTO) => !isInternalAttribute(scoped),
        )
        for (const scoped of product.scoped_attributes) {
          delete scoped.is_internal
        }
      }
      if (Array.isArray(product.product_attribute_values)) {
        product.product_attribute_values =
          product.product_attribute_values.filter(
            (value: ProductAttributeValueDTO) =>
              !isInternalAttribute(value.attribute),
          )
        for (const value of product.product_attribute_values) {
          if (value.attribute) {
            delete value.attribute.is_internal
          }
        }
      }
    }

    const scopedAttributes: ProductAttributeDTO[] =
      product.scoped_attributes ?? []

    for (const scoped of scopedAttributes) {
      attrsById.set(scoped.id, {
        id: scoped.id,
        name: scoped.name,
        handle: scoped.handle ?? null,
        type: scoped.type,
<<<<<<< HEAD
        is_variant_axis: definesVariants(scoped),
=======
        scope: scoped.scope ?? AttributeScope.PRODUCT,
        is_variant_axis: !!scoped.is_variant_axis,
>>>>>>> origin/upstream/2.5.0-pin
        is_required: !!scoped.is_required,
        is_internal: !!scoped.is_internal,
        rank: scoped.rank,
        is_scoped: true,
        all_values: (scoped.values ?? []).map(toValue),
        values: [],
      })
    }

    // A link to a deleted value row reads back as an empty entry, which every
    // reader of the raw links (the storefront's among them) would trip on.
    if (product.product_attribute_values) {
      product.product_attribute_values =
        product.product_attribute_values.filter(Boolean)
    }
    const linkedValues: ProductAttributeValueDTO[] =
      product.product_attribute_values ?? []

    for (const value of linkedValues) {
      const attributeId = value.attribute?.id ?? value.attribute_id
      if (!attributeId) continue

      let entry = attrsById.get(attributeId)
      if (!entry) {
        const attribute = value.attribute
        entry = {
          id: attributeId,
          name: attribute?.name,
          handle: attribute?.handle ?? null,
          type: attribute?.type,
<<<<<<< HEAD
          is_variant_axis: definesVariants(attribute),
=======
          scope: attribute?.scope ?? AttributeScope.PRODUCT,
          is_variant_axis: !!attribute?.is_variant_axis,
>>>>>>> origin/upstream/2.5.0-pin
          is_required: !!attribute?.is_required,
          is_internal: !!attribute?.is_internal,
          rank: attribute?.rank,
          is_scoped: false,
          all_values: (attribute?.values ?? []).map(toValue),
          values: [],
        }
        attrsById.set(attributeId, entry)
      }

      entry.values.push({
        id: value.id,
        name: value.name ?? "",
        rank: value.rank,
      })
    }

    for (const entry of attrsById.values()) {
      entry.all_values.sort(byRank)
      entry.values.sort(byRank)
    }

    product.attributes = [...attrsById.values()].sort(
      (a, b) => (a.rank ?? 0) - (b.rank ?? 0),
    )
  }
}

const LINKED_ATTRIBUTE_VALUES = "product_attribute_values.attribute.values"

/**
 * Drops `product_attribute_values.attribute.values*` from a product read.
 *
 * The remote joiner fetches that cross-link 2-hop populate and then returns it
 * empty, so it cost a `product_attribute_value` scan on every product read for
 * nothing; `enrichProductAttributes` resolves those values instead.
 */
export const withoutLinkedAttributeValues = (fields: string[]): string[] =>
  fields.filter((field) => !field.includes(LINKED_ATTRIBUTE_VALUES))

/**
 * A global (non-scoped) attribute's full value set is resolved here, for every
 * product in the page at once, with one `product_attribute_value` read.
 */
// The attribute catalog changes with configuration, not with traffic.
const ATTRIBUTE_VALUES_CACHE_TTL = 3600

export async function enrichProductAttributes(
  scope: MedusaContainer,
  products: any[],
  options: EnrichProductAttributesOptions = {},
): Promise<void> {
  wrapProductWithProductAttributes(products, options)
  if (!products?.length) return

  const missingIds = new Set<string>()
  for (const product of products) {
    for (const attr of (product?.attributes ??
      []) as WrappedProductAttributeDTO[]) {
      if (SELECT_TYPES.has(attr.type as AttributeType) && !attr.all_values?.length) {
        missingIds.add(attr.id)
      }
    }
  }
  if (!missingIds.size) return

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
<<<<<<< HEAD
  const { data } = await query.graph({
    entity: "product_attribute_value",
    fields: ["id", "name", "rank", "attribute_id"],
    filters: { attribute_id: Array.from(missingIds) },
  })
=======
  const { data } = await query.graph(
    {
      entity: "product_attribute",
      fields: ["id", "values.id", "values.name", "values.rank"],
      filters: { id: Array.from(missingIds).sort() },
    },
    {
      cache: {
        enable: true,
        ttl: ATTRIBUTE_VALUES_CACHE_TTL,
        tags: ["ProductAttribute:list:*", "ProductAttributeValue:list:*"],
        computeAutomaticTags: true,
      },
    },
  )
>>>>>>> origin/upstream/2.5.0-pin

  const valuesById = new Map<string, WrappedProductAttributeValueDTO[]>()
  for (const value of (data ?? []) as ProductAttributeValueDTO[]) {
    if (!value.attribute_id) continue
    const list = valuesById.get(value.attribute_id) ?? []
    list.push(toValue(value))
    valuesById.set(value.attribute_id, list)
  }
  for (const list of valuesById.values()) {
    list.sort(byRank)
  }

  for (const product of products) {
    for (const attr of (product?.attributes ??
      []) as WrappedProductAttributeDTO[]) {
      if (!attr.all_values?.length) {
        const full = valuesById.get(attr.id)
        if (full?.length) {
          attr.all_values = full
        }
      }
    }
  }
}

type VariantAttributeJoinRow = {
  variant_id: string
  value?: (ProductAttributeValueDTO & { attribute?: ProductAttributeDTO }) | null
}

const VARIANT_ATTRIBUTE_VALUE_FIELDS = [
  "variant_id",
  "value.id",
  "value.name",
  "value.rank",
  "value.attribute_id",
  "value.attribute.id",
  "value.attribute.name",
  "value.attribute.handle",
  "value.attribute.type",
  "value.attribute.scope",
  "value.attribute.is_variant_axis",
  "value.attribute.is_required",
  "value.attribute.is_internal",
  "value.attribute.rank",
  "value.attribute.values.id",
  "value.attribute.values.name",
  "value.attribute.values.rank",
]

/**
 * Variant-level attribute values live on `product_variant_attribute_value`
 * join rows inside the product-attribute module. There is no module link to
 * the stock variant, so the rows are read in-module per variant id and merged
 * into `variant.attributes` with the same shape products get.
 */
export async function enrichVariantAttributes(
  scope: MedusaContainer,
  variants: any[],
  options: EnrichProductAttributesOptions = {},
): Promise<void> {
  const targets = (variants ?? []).filter((v) => v?.id)
  if (!targets.length) return

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product_variant_attribute_value",
    fields: VARIANT_ATTRIBUTE_VALUE_FIELDS,
    filters: { variant_id: targets.map((v) => v.id as string) },
  })

  const valuesByVariant = new Map<string, ProductAttributeValueDTO[]>()
  for (const row of (data ?? []) as VariantAttributeJoinRow[]) {
    if (!row.value?.attribute) continue
    const list = valuesByVariant.get(row.variant_id) ?? []
    list.push(row.value)
    valuesByVariant.set(row.variant_id, list)
  }

  for (const variant of targets) {
    variant.product_attribute_values = valuesByVariant.get(variant.id) ?? []
  }

  await enrichProductAttributes(scope, targets, options)

  for (const variant of targets) {
    delete variant.product_attribute_values
  }
}

/**
 * Enriches every variant nested under the given products.
 */
export async function enrichProductVariantAttributes(
  scope: MedusaContainer,
  products: any[],
  options: EnrichProductAttributesOptions = {},
): Promise<void> {
  const variants = (products ?? []).flatMap((p) =>
    Array.isArray(p?.variants) ? p.variants : [],
  )
  await enrichVariantAttributes(scope, variants, options)
}
