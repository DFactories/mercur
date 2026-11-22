import { z } from "zod"
import {
  createFindParams,
  createOperatorMap,
  createSelectParams,
  WithAdditionalData,
} from "@medusajs/medusa/api/utils/validators"
import { AdditionalData } from "@medusajs/framework/types"
import { matchText, normalizeMatchText } from "../../utils/match-text"

export type VendorGetOfferParamsType = z.infer<typeof VendorGetOfferParams>
export const VendorGetOfferParams = createSelectParams()

export const VendorGetOffersParamsFields = z
  .object({
    q: z.string().optional(),
    id: z.union([z.string(), z.array(z.string())]).optional(),
    variant_id: z.union([z.string(), z.array(z.string())]).optional(),
    product_id: z.union([z.string(), z.array(z.string())]).optional(),
    shipping_profile_id: z
      .union([z.string(), z.array(z.string())])
      .optional(),
    sku: z.union([matchText(), z.array(matchText())]).optional(),
    ean: z.union([z.string(), z.array(z.string())]).optional(),
    upc: z.union([z.string(), z.array(z.string())]).optional(),
    condition_id: z.union([z.string(), z.array(z.string())]).optional(),
    created_at: createOperatorMap().optional(),
    updated_at: createOperatorMap().optional(),
  })
  .strict()

export type VendorGetOffersParamsType = z.infer<typeof VendorGetOffersParams>
export const VendorGetOffersParams = createFindParams({
  offset: 0,
  limit: 50,
}).merge(VendorGetOffersParamsFields)

const VendorOfferStockLevel = z
  .object({
    location_id: z.string(),
    stocked_quantity: z.number().int().min(0),
  })
  .strict()

const VendorOfferInventoryItem = z
  .object({
    title: z.string().min(1).optional(),
    sku: z.string().min(1).transform(normalizeMatchText).optional(),
    required_quantity: z.number().int().positive().default(1),
    stock_levels: z.array(VendorOfferStockLevel).optional(),
  })
  .strict()

// An offer's price must be a real amount. `0` is what the panel used to send
// for a row the producer left blank, and it reaches the storefront as a
// buyable «۰ تومان» that also wins every "cheapest" comparison in the catalogue.
const OfferAmount = z.number().positive()

const VendorOfferPrice = z
  .object({
    amount: OfferAmount,
    currency_code: z.string(),
    min_quantity: z.number().int().positive().nullish(),
    max_quantity: z.number().int().positive().nullish(),
    rules: z.record(z.string(), z.string()).optional(),
  })
  .strict()

const VendorOfferUpsertPrice = z
  .object({
    id: z.string().optional(),
    amount: OfferAmount,
    currency_code: z.string(),
    min_quantity: z.number().int().positive().nullish(),
    max_quantity: z.number().int().positive().nullish(),
    rules: z.record(z.string(), z.string()).optional(),
  })
  .strict()

type LadderPrice = {
  amount: number
  currency_code: string
  min_quantity?: number | null
  max_quantity?: number | null
  rules?: Record<string, string>
}

/**
 * The pricing module charges the CHEAPEST price a quantity is eligible for.
 * A price dearer than one that is still eligible at its own minimum quantity
 * is shown in every price table and never charged, so it is refused here.
 */
const neverRises = (prices: LadderPrice[]) => {
  const scope = (p: LadderPrice) =>
    JSON.stringify([
      p.currency_code.toLowerCase(),
      Object.entries(p.rules ?? {}).sort(),
    ])
  return !prices.some((dear) =>
    prices.some(
      (cheap) =>
        cheap.amount < dear.amount &&
        (cheap.min_quantity ?? 1) <= (dear.min_quantity ?? 1) &&
        (cheap.max_quantity ?? Infinity) >= (dear.min_quantity ?? 1) &&
        scope(cheap) === scope(dear)
    )
  )
}

const RISING_LADDER =
  "A larger quantity cannot cost more per unit than a smaller one: the cart charges the cheapest price the quantity reaches, so the dearer one would never apply"

const CreateOffer = z
  .object({
    sku: z.string().min(1).transform(normalizeMatchText),
    variant_id: z.string(),
    shipping_profile_id: z.string().min(1),
    inventory_items: z.array(VendorOfferInventoryItem).min(1),
    prices: z.array(VendorOfferPrice).min(1).refine(neverRises, RISING_LADDER),
    ean: z.string().min(1).transform(normalizeMatchText).nullish(),
    upc: z.string().min(1).transform(normalizeMatchText).nullish(),
    manage_inventory: z.boolean().optional(),
    allow_backorder: z.boolean().optional(),
    leadtime_to_ship: z.number().int().min(0).nullish(),
    condition_id: z.string().min(1).nullish(),
    metadata: z.record(z.string(), z.unknown()).nullish(),
  })
  .strict()

export type VendorCreateOfferType = z.infer<typeof CreateOffer> & AdditionalData
export const VendorCreateOffer = WithAdditionalData(CreateOffer)

const UpdateOffer = z
  .object({
    sku: z.string().min(1).transform(normalizeMatchText).optional(),
    shipping_profile_id: z.string().min(1).optional(),
    manage_inventory: z.boolean().optional(),
    allow_backorder: z.boolean().optional(),
    leadtime_to_ship: z.number().int().min(0).nullish(),
    condition_id: z.string().min(1).nullish(),
    metadata: z.record(z.string(), z.unknown()).nullish(),
    prices: z
      .array(VendorOfferUpsertPrice)
      .refine(neverRises, RISING_LADDER)
      .optional(),
  })
  .strict()

export type VendorUpdateOfferType = z.infer<typeof UpdateOffer> & AdditionalData
export const VendorUpdateOffer = WithAdditionalData(UpdateOffer)

const VendorBatchInventoryItemCreate = z
  .object({
    inventory_item_id: z.string(),
    required_quantity: z.number().int().positive().default(1),
  })
  .strict()

const VendorBatchInventoryItemUpdate = z
  .object({
    inventory_item_id: z.string(),
    required_quantity: z.number().int().positive(),
  })
  .strict()

const BatchOfferInventoryItems = z
  .object({
    create: z.array(VendorBatchInventoryItemCreate).optional(),
    update: z.array(VendorBatchInventoryItemUpdate).optional(),
    delete: z.array(z.string()).optional(),
  })
  .strict()

export type VendorBatchOfferInventoryItemsType = z.infer<
  typeof BatchOfferInventoryItems
> &
  AdditionalData
export const VendorBatchOfferInventoryItems = WithAdditionalData(
  BatchOfferInventoryItems
)

const VendorCreateOffersBatchItem = z
  .object({
    sku: z.string().min(1).transform(normalizeMatchText),
    variant_id: z.string(),
    shipping_profile_id: z.string().min(1),
    prices: z.array(VendorOfferPrice).min(1).refine(neverRises, RISING_LADDER),
    inventory_items: z.array(VendorOfferInventoryItem).min(1),
    ean: z.string().min(1).transform(normalizeMatchText).nullish(),
    upc: z.string().min(1).transform(normalizeMatchText).nullish(),
    manage_inventory: z.boolean().optional(),
    allow_backorder: z.boolean().optional(),
    leadtime_to_ship: z.number().int().min(0).nullish(),
    condition_id: z.string().min(1).nullish(),
    metadata: z.record(z.string(), z.unknown()).nullish(),
    additional_data: z.record(z.string(), z.unknown()).optional(),
  })
  .strict()

/**
 * The create-offer form sends every ticked row in one request. A producer
 * pricing a whole catalogue on a call ticks well over 100 rows, and the old
 * cap of 100 refused the lot (prod, 2026-10-14) — after the prices were typed.
 * Keep this in step with `VENDOR_OFFERS_BATCH_BODY_LIMIT` in the middlewares.
 */
export const VENDOR_OFFERS_BATCH_MAX = 500

const CreateOffersBatch = z
  .object({
    offers: z
      .array(VendorCreateOffersBatchItem)
      .min(1)
      .max(VENDOR_OFFERS_BATCH_MAX),
  })
  .strict()

export type VendorCreateOffersBatchType = z.infer<
  typeof CreateOffersBatch
> &
  AdditionalData
export const VendorCreateOffersBatch = WithAdditionalData(CreateOffersBatch)
