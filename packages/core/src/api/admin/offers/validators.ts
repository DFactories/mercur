import { z } from "zod"
import {
  createFindParams,
  createOperatorMap,
  createSelectParams,
  WithAdditionalData,
} from "@medusajs/medusa/api/utils/validators"
import { booleanString } from "@medusajs/medusa/api/utils/common-validators/common"
import { AdditionalData } from "@medusajs/framework/types"
import { matchText, normalizeMatchText } from "../../utils/match-text"

export type AdminGetOfferParamsType = z.infer<typeof AdminGetOfferParams>
export const AdminGetOfferParams = createSelectParams()

export type AdminGetOffersParamsType = z.infer<typeof AdminGetOffersParams>
export const AdminGetOffersParams = createFindParams({
  offset: 0,
  limit: 50,
}).merge(
  z.object({
    q: z.string().optional(),
    id: z.union([z.string(), z.array(z.string())]).optional(),
    seller_id: z.union([z.string(), z.array(z.string())]).optional(),
    variant_id: z.union([z.string(), z.array(z.string())]).optional(),
    shipping_profile_id: z
      .union([z.string(), z.array(z.string())])
      .optional(),
    sku: z.union([matchText(), z.array(matchText())]).optional(),
    ean: z.union([z.string(), z.array(z.string())]).optional(),
    upc: z.union([z.string(), z.array(z.string())]).optional(),
    condition_id: z.union([z.string(), z.array(z.string())]).optional(),
    group_by_seller: booleanString().optional(),
    status: z.union([z.string(), z.array(z.string())]).optional(),
    category_id: z.union([z.string(), z.array(z.string())]).optional(),
    collection_id: z.union([z.string(), z.array(z.string())]).optional(),
    type_id: z.union([z.string(), z.array(z.string())]).optional(),
    tag_id: z.union([z.string(), z.array(z.string())]).optional(),
    created_at: createOperatorMap().optional(),
    updated_at: createOperatorMap().optional(),
    deleted_at: createOperatorMap().optional(),
  })
)

const AdminOfferPrice = z
  .object({
    // Same rule as `OfferAmount` on the vendor side, and for the same reason:
    // `0` reaches the storefront as a buyable «۰ تومان» that also wins every
    // "cheapest offer" comparison, poisoning the card price, the card MOQ, the
    // search index's sort key and the PDP's default offer.
    //
    // The 2026-08-04 fix closed the vendor route and left this one open, so an
    // operator could still write the amount the panel had been stopped from
    // sending — which matters more now that operators enter prices on a
    // producer's behalf.
    amount: z.number().positive(),
    currency_code: z.string(),
    min_quantity: z.number().int().positive().nullish(),
    max_quantity: z.number().int().positive().nullish(),
    rules: z.record(z.string(), z.string()).optional(),
  })
  .strict()

const AdminOfferStockLevel = z
  .object({
    location_id: z.string(),
    stocked_quantity: z.number().int().min(0),
  })
  .strict()

const AdminOfferInventoryItem = z
  .object({
    title: z.string().min(1).optional(),
    sku: z.string().min(1).transform(normalizeMatchText).optional(),
    required_quantity: z.number().int().positive().default(1),
    stock_levels: z.array(AdminOfferStockLevel).optional(),
  })
  .strict()

const AdminCreateOffersBatchItem = z
  .object({
    sku: z.string().min(1).transform(normalizeMatchText),
    variant_id: z.string(),
    shipping_profile_id: z.string().min(1),
    prices: z.array(AdminOfferPrice).min(1),
    inventory_items: z.array(AdminOfferInventoryItem).min(1),
    ean: z.string().min(1).transform(normalizeMatchText).nullish(),
    upc: z.string().min(1).transform(normalizeMatchText).nullish(),
    leadtime_to_ship: z.number().int().min(0).nullish(),
    condition_id: z.string().min(1).nullish(),
    metadata: z.record(z.string(), z.unknown()).nullish(),
  })
  .strict()

const CreateOffersBatch = z
  .object({
    seller_id: z.string().min(1),
    offers: z.array(AdminCreateOffersBatchItem).min(1).max(100),
  })
  .strict()
export type AdminCreateOffersBatchType = z.infer<typeof CreateOffersBatch> &
  AdditionalData
export const AdminCreateOffersBatch = WithAdditionalData(CreateOffersBatch)

export type AdminGetOfferStatisticsParamsType = z.infer<
  typeof AdminGetOfferStatisticsParams
>
export const AdminGetOfferStatisticsParams = z.object({
  at: z.coerce.date().optional(),
  seller_id: z.union([z.string(), z.array(z.string())]).optional(),
})
