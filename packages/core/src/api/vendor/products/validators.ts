import { z } from "zod"
import { MercurFeatureFlags, ProductStatus } from "@mercurjs/types"
import {
  createFindParams,
  createOperatorMap,
  createSelectParams,
  WithAdditionalData,
} from "@medusajs/medusa/api/utils/validators"
import {
  applyAndAndOrOperators,
  booleanString,
} from "@medusajs/medusa/api/utils/common-validators/common"
import { AdditionalData, OperatorMap } from "@medusajs/framework/types"
import { FeatureFlag, isPresent } from "@medusajs/framework/utils"
import {
  matchScalar,
  matchText,
  matchTextRecord,
  normalizeMatchText,
} from "../../utils/match-text"
import { sanitizeNullableRichText } from "../../../utils/sanitize-rich-text"

const statusEnum = z.nativeEnum(ProductStatus)

const VendorGetProductsParamsFields = z.object({
  q: z.string().optional(),
  id: z.union([z.string(), z.array(z.string())]).optional(),
  title: z.string().optional(),
  handle: z.string().optional(),
  status: statusEnum.array().optional(),
  collection_id: z.union([z.string(), z.array(z.string())]).optional(),
  type_id: z.union([z.string(), z.array(z.string())]).optional(),
  category_id: z.union([z.string(), z.array(z.string())]).optional(),
  tag_id: z.union([z.string(), z.array(z.string())]).optional(),
  sku: matchText().optional(),
  ean: matchText().optional(),
  upc: matchText().optional(),
  barcode: matchText().optional(),
  created_at: createOperatorMap().optional(),
  updated_at: createOperatorMap().optional(),
  deleted_at: createOperatorMap().optional(),
  has_offer: booleanString().optional(),
  has_pending_change: booleanString().optional(),
  mine: booleanString().optional(),
})

export type VendorGetProductsParamsType = z.infer<typeof VendorGetProductsParams>
export const VendorGetProductsParams = createFindParams({
  offset: 0,
  limit: 50,
})
  .merge(VendorGetProductsParamsFields)
  .merge(applyAndAndOrOperators(VendorGetProductsParamsFields))
  .transform((data) => {
    const res = { ...data } as Record<string, unknown>

    if (isPresent(data.tag_id)) {
      res.tags = { id: data.tag_id as string[] }
      delete res.tag_id
    }

    if (isPresent(data.category_id)) {
      res.categories = { id: data.category_id as OperatorMap<string> }
      delete res.category_id
    }

    return res
  })

export type VendorGetProductParamsType = z.infer<typeof VendorGetProductParams>
export const VendorGetProductParams = createSelectParams()

const IdAssociation = z.object({ id: z.string() })

const CreateProductVariant = z
  .object({
    title: z.string(),
    sku: matchText().optional(),
    ean: matchText().optional(),
    upc: matchText().optional(),
    isbn: matchText().optional(),
    asin: matchText().optional(),
    gtin: matchText().optional(),
    barcode: matchText().optional(),
    hs_code: z.string().optional(),
    mid_code: z.string().optional(),
    variant_rank: z.number().optional(),
    weight: z.number().optional(),
    length: z.number().optional(),
    height: z.number().optional(),
    width: z.number().optional(),
    origin_country: z.string().optional(),
    material: z.string().optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
    options: matchTextRecord().optional(),
  })
  .strict()

const UpdateProductVariant = z
  .object({
    id: z.string().optional(),
    title: z.string().optional(),
    sku: matchText().nullish(),
    ean: matchText().nullish(),
    upc: matchText().nullish(),
    isbn: matchText().nullish(),
    asin: matchText().nullish(),
    gtin: matchText().nullish(),
    barcode: matchText().nullish(),
    hs_code: z.string().nullish(),
    mid_code: z.string().nullish(),
    thumbnail: z.string().nullish(),
    variant_rank: z.number().optional(),
    weight: z.number().nullish(),
    length: z.number().nullish(),
    height: z.number().nullish(),
    width: z.number().nullish(),
    origin_country: z.string().nullish(),
    material: z.string().nullish(),
    metadata: z.record(z.string(), z.unknown()).nullish(),
    options: matchTextRecord().optional(),
  })
  .strict()

const AttributeTypeEnum = z.enum([
  "single_select",
  "multi_select",
  "text",
  "toggle",
  "unit",
  "date",
])

const AttributeScalar = matchScalar()
const UnifiedProductAttributeInput = z.union([
  z
    .object({
      id: z.string(),
      value_ids: z.array(z.string()).optional(),
      value: AttributeScalar.optional(),
    })
    .strict(),
  z
    .object({
      title: z.string().min(1).transform(normalizeMatchText),
      type: AttributeTypeEnum.optional(),
      values: z.array(matchText()).optional(),
      value: AttributeScalar.optional(),
      is_variant_axis: z.boolean().optional(),
      is_filterable: z.boolean().optional(),
      is_required: z.boolean().optional(),
      description: z.string().nullish(),
      metadata: z.record(z.string(), z.unknown()).nullish(),
    })
    .strict(),
])

export type VendorCreateProductType = z.infer<typeof CreateProduct> &
  AdditionalData
const CreateProduct = z
  .object({
    title: z.string().trim().min(1),
    subtitle: z.string().optional(),
    description: z.string().optional().transform(sanitizeNullableRichText),
    status: statusEnum.optional(),
    is_giftcard: booleanString().optional().default(false),
    discountable: booleanString().optional().default(true),
    images: z.array(z.object({ url: z.string() })).optional(),
    thumbnail: z.string().optional(),
    handle: z.string().optional(),
    external_id: z.string().optional(),
    type_id: z.string().optional(),
    collection_id: z.string().optional(),
    categories: z.array(IdAssociation).optional(),
    tags: z.array(IdAssociation).optional(),
    options: z
      .array(z.object({ title: matchText(), values: z.array(matchText()) }))
      .optional(),
    attributes: z.array(UnifiedProductAttributeInput).optional(),
    variants: z
      .array(
        CreateProductVariant.extend({
          additional_data: z.record(z.string(), z.unknown()).optional(),
        })
      )
      .optional(),
    weight: z.number().optional(),
    length: z.number().optional(),
    height: z.number().optional(),
    width: z.number().optional(),
    hs_code: z.string().optional(),
    mid_code: z.string().optional(),
    origin_country: z.string().optional(),
    material: z.string().optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
  })
  .strict()
export const VendorCreateProduct = WithAdditionalData(CreateProduct, (schema) =>
  // `WithAdditionalData`'s modifyCallback is typed to return a `ZodObject`
  // (Medusa 2.16 moved its framework zod to v4); `.superRefine` yields a
  // `ZodEffects`. The schema object is still a valid validator at runtime
  // (it exposes `.parse`), so bridge the v3/v4 instance mismatch here.
  schema.superRefine((data, ctx) => {
    if (
      data.status !== undefined &&
      FeatureFlag.isFeatureEnabled(MercurFeatureFlags.PRODUCT_REQUEST) &&
      data.status !== ProductStatus.DRAFT &&
      data.status !== ProductStatus.PROPOSED
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["status"],
        message: `When the product request flow is enabled, status must be one of: ${ProductStatus.DRAFT}, ${ProductStatus.PROPOSED}.`,
      })
    }
  }) as unknown as typeof CreateProduct
)

export type VendorUpdateProductType = z.infer<typeof UpdateProduct> &
  AdditionalData
const UpdateProduct = z
  .object({
    title: z.string().trim().min(1).optional(),
    subtitle: z.string().nullish(),
    // Optional outside the transform too: zod 4 types a transform's output
    // key as required, and the panels type this route's body from the output.
    description: z
      .string()
      .nullish()
      .transform(sanitizeNullableRichText)
      .optional(),
    discountable: booleanString().optional(),
    is_giftcard: booleanString().optional(),
    images: z
      .array(z.object({ id: z.string().optional(), url: z.string() }))
      .optional(),
    thumbnail: z.string().nullish(),
    handle: z.string().nullish(),
    external_id: z.string().nullish(),
    type_id: z.string().nullish(),
    collection_id: z.string().nullish(),
    categories: z.array(IdAssociation).optional(),
    tags: z.array(IdAssociation).optional(),
    options: z
      .array(z.object({ title: matchText(), values: z.array(matchText()) }))
      .optional(),
    variants: z.array(UpdateProductVariant).optional(),
    weight: z.number().nullish(),
    length: z.number().nullish(),
    height: z.number().nullish(),
    width: z.number().nullish(),
    hs_code: z.string().nullish(),
    mid_code: z.string().nullish(),
    origin_country: z.string().nullish(),
    material: z.string().nullish(),
    metadata: z.record(z.string(), z.unknown()).nullish(),
    // One of the operator's profiles, picked; never cleared (AUD-U05). The
    // route applies it at once instead of staging it as a change.
    shipping_profile_id: z.string().min(1).optional(),
  })
  .strict()
export const VendorUpdateProduct = WithAdditionalData(UpdateProduct)

const VendorGetProductVariantsParamsFields = z.object({
  q: z.string().optional(),
  manage_inventory: booleanString().optional(),
  allow_backorder: booleanString().optional(),
  created_at: createOperatorMap().optional(),
  updated_at: createOperatorMap().optional(),
})

export type VendorGetProductVariantsParamsType = z.infer<
  typeof VendorGetProductVariantsParams
>
export const VendorGetProductVariantsParams = createFindParams({
  offset: 0,
  limit: 50,
})
  .merge(VendorGetProductVariantsParamsFields)
  .merge(applyAndAndOrOperators(VendorGetProductVariantsParamsFields))

export type VendorGetProductVariantParamsType = z.infer<
  typeof VendorGetProductVariantParams
>
export const VendorGetProductVariantParams = createSelectParams()

export type VendorAddProductVariantType = z.infer<typeof VendorAddProductVariant>
export const VendorAddProductVariant = z
  .object({
    title: z.string(),
    sku: matchText().optional(),
    ean: matchText().optional(),
    upc: matchText().optional(),
    isbn: matchText().optional(),
    asin: matchText().optional(),
    gtin: matchText().optional(),
    barcode: matchText().optional(),
    hs_code: z.string().optional(),
    mid_code: z.string().optional(),
    variant_rank: z.number().optional(),
    weight: z.number().optional(),
    length: z.number().optional(),
    height: z.number().optional(),
    width: z.number().optional(),
    origin_country: z.string().optional(),
    material: z.string().optional(),
    allow_backorder: z.boolean().optional(),
    manage_inventory: z.boolean().optional(),
    thumbnail: z.string().optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
    options: matchTextRecord().optional(),
  })
  .strict()

export type VendorUpdateProductVariantType = z.infer<
  typeof VendorUpdateProductVariant
>
export const VendorUpdateProductVariant = z
  .object({
    title: z.string().optional(),
    sku: matchText().nullish(),
    ean: matchText().nullish(),
    upc: matchText().nullish(),
    isbn: matchText().nullish(),
    asin: matchText().nullish(),
    gtin: matchText().nullish(),
    barcode: matchText().nullish(),
    hs_code: z.string().nullish(),
    mid_code: z.string().nullish(),
    thumbnail: z.string().nullish(),
    variant_rank: z.number().optional(),
    weight: z.number().nullish(),
    length: z.number().nullish(),
    height: z.number().nullish(),
    width: z.number().nullish(),
    origin_country: z.string().nullish(),
    material: z.string().nullish(),
    allow_backorder: z.boolean().optional(),
    manage_inventory: z.boolean().optional(),
    metadata: z.record(z.string(), z.unknown()).nullish(),
    options: matchTextRecord().optional(),
    images: z
      .object({
        add: z.array(z.string()).optional(),
        remove: z.array(z.string()).optional(),
      })
      .optional(),
  })
  .strict()

const CancelProductChange = z
  .object({
    internal_note: z.string().optional(),
  })
  .strict()

export type VendorCancelProductChangeType = z.infer<
  typeof CancelProductChange
> &
  AdditionalData
export const VendorCancelProductChange = WithAdditionalData(CancelProductChange)

const VendorBatchAttributeScalar = matchScalar()
const VendorBatchAttributeAdd = z.union([
  z
    .object({
      id: z.string(),
      value_ids: z.array(z.string()).optional(),
      value: VendorBatchAttributeScalar.optional(),
    })
    .strict(),
  z
    .object({
      title: z.string().min(1).transform(normalizeMatchText),
      type: AttributeTypeEnum.optional(),
      values: z.array(matchText()).optional(),
      value: VendorBatchAttributeScalar.optional(),
      is_variant_axis: z.boolean().optional(),
      is_filterable: z.boolean().optional(),
      is_required: z.boolean().optional(),
      description: z.string().nullish(),
      metadata: z.record(z.string(), z.unknown()).nullish(),
    })
    .strict()
    .refine(
      (v) => !v.is_variant_axis || (v.type ?? "multi_select") === "multi_select",
      {
        message: "is_variant_axis is only allowed on multi_select attributes",
        path: ["is_variant_axis"],
      },
    )
    .refine(
      (v) =>
        v.is_variant_axis ||
        v.type !== undefined ||
        typeof v.value === "boolean",
      {
        message: "inline non-axis attributes require an explicit type",
        path: ["type"],
      },
    ),
])
const VendorBatchAttributeUpdate = z
  .object({
    id: z.string(),
    title: matchText().optional(),
    add: z
      .array(z.union([matchText(), z.object({ value: matchText() }).strict()]))
      .optional(),
    remove: z.array(z.string()).optional(),
    value_ids: z.array(z.string()).optional(),
    value: VendorBatchAttributeScalar.optional(),
  })
  .strict()
  .refine((v) => !v.value_ids || (!v.add && !v.remove), {
    message:
      "value_ids replaces the whole selection and cannot be combined with add or remove",
    path: ["value_ids"],
  })

export type VendorBatchProductAttributesType = z.infer<
  typeof VendorBatchProductAttributes
>
export const VendorBatchProductAttributes = z
  .object({
    add: z.array(VendorBatchAttributeAdd).optional(),
    remove: z.array(z.string()).optional(),
    update: z.array(VendorBatchAttributeUpdate).optional(),
  })
  .strict()

const VendorBatchVariantAttributeAdd = z
  .object({
    id: z.string(),
    value_ids: z.array(z.string()).optional(),
    value: VendorBatchAttributeScalar.optional(),
  })
  .strict()

export type VendorBatchVariantAttributesType = z.infer<
  typeof VendorBatchVariantAttributes
>
export const VendorBatchVariantAttributes = z
  .object({
    add: z.array(VendorBatchVariantAttributeAdd).optional(),
    remove: z.array(z.string()).optional(),
    update: z.array(VendorBatchAttributeUpdate).optional(),
  })
  .strict()
