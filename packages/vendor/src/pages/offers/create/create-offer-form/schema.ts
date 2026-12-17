import { z } from "zod"

import { castNumber } from "../../../../lib/cast-number"
import { optionalFloat } from "../../../../lib/validation"

const VariantRowSchema = z.object({
  variant_id: z.string().min(1),
  product_id: z.string().min(1),
  product_title: z.string(),
  variant_title: z.string(),
  product_thumbnail: z.string().nullish(),
  variant_sku: z.string().nullish(),
  include: z.boolean().default(true),
  already_offered: z.boolean().optional(),
  sku: z.string().max(64).default(""),
  shipping_profile_id: z.string().default(""),
  condition_id: z.string().default(""),
  leadtime_to_ship: z
    .union([z.coerce.number().int().min(0), z.literal("")])
    .default(""),
  prices: z.record(z.string(), optionalFloat).default({}),
  region_prices: z.record(z.string(), optionalFloat).default({}),
  inventory: z
    .record(
      z.string(),
      z.object({
        checked: z.boolean().default(false),
        quantity: z.union([z.coerce.number().min(0), z.literal("")]).default(""),
        disabledToggle: z.boolean().optional(),
      }),
    )
    .default({}),
  additional_data: z.record(z.string(), z.unknown()).optional(),
})

export type OfferVariantRow = z.infer<typeof VariantRowSchema>

export const CreateOfferSchema = z.object({
  // The catalogue tab selects whole products (SPEC-009); the stock &
  // prices tab fans them out to their variants.
  selected_product_ids: z.array(z.string().min(1)).min(1),
  variants: z.array(VariantRowSchema).min(1),
})

export type CreateOfferFormValues = z.infer<typeof CreateOfferSchema>

/** Ids of the stock & prices grid's own columns, overridable through `forms`. */
export const GRID_COLUMN_IDS = [
  "title",
  "sku",
  "shipping_profile",
  "condition",
  "leadtime_to_ship",
  "stock_locations",
]

/** `CreateOfferSchema` with each row's custom-field `additional_data` shape. */
export const buildCreateOfferSchema = (
  rowAdditionalData: z.ZodObject<Record<string, z.ZodTypeAny>>,
) =>
  CreateOfferSchema.extend({
    variants: z
      .array(
        VariantRowSchema.extend({
          additional_data: rowAdditionalData.partial().optional(),
        }),
      )
      .min(1),
  })

const numericOrZero = (v: number | string | undefined | null): number => {
  if (v === "" || v === null || v === undefined) return 0
  return castNumber(v) || 0
}

/**
 * A master product lists every variant any producer makes, and one producer
 * rarely makes them all. Only the rows a producer keeps ticked are validated
 * and sent; a variant it already sells on starts unticked, so the form does
 * not open a second offer on it.
 */
export const isRowOffered = (row: OfferVariantRow): boolean =>
  row.include !== false && !row.already_offered

/**
 * Does this row carry a real price, in a currency of the store's regions or
 * for one region?
 *
 * The submit path used to coerce a blank field to `0` so the backend's
 * "at least one price" rule was satisfied — which is how a producer who priced
 * one variant of three shipped two 0-rial offers. The storefront then read
 * those as the cheapest price in the catalogue and printed «۰ تومان» on every
 * card. An unpriced offer cannot be sold, so the row is rejected here instead.
 */
export const variantRowHasPrice = (
  row: OfferVariantRow,
  currencyCodes: string[],
): boolean =>
  currencyCodes.some((code) => numericOrZero(row.prices?.[code]) > 0) ||
  Object.values(row.region_prices ?? {}).some((v) => numericOrZero(v) > 0)
<<<<<<< HEAD
=======

// SKU and a configured default shipping profile are prefilled, so they can't
// signal intent.
export const variantRowHasPartialInput = (
  row: OfferVariantRow,
  defaultShippingProfileId?: string,
): boolean =>
  (!!row.shipping_profile_id &&
    row.shipping_profile_id !== defaultShippingProfileId) ||
  Object.values(row.inventory ?? {}).some((v) => v.checked)
>>>>>>> origin/upstream/2.5.0-pin
