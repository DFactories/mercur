import {
  AdminCreatePriceList as MedusaAdminCreatePriceList,
  AdminCreatePriceListPrice as MedusaAdminCreatePriceListPrice,
  AdminUpdatePriceListPrice as MedusaAdminUpdatePriceListPrice,
} from "@medusajs/medusa/api/admin/price-lists/validators"
import { z } from "zod"

// The operator's grid pins its prices to offers (`rules.offer_id`) as the
// vendor's does, so a list price follows the offer's own rule.
const PriceListAmount = z.number().positive()

export const AdminCreatePriceListPrice = MedusaAdminCreatePriceListPrice.extend(
  { amount: PriceListAmount }
)

export const AdminUpdatePriceListPrice = MedusaAdminUpdatePriceListPrice.extend(
  { amount: PriceListAmount.optional() }
)

export const AdminCreatePriceList = MedusaAdminCreatePriceList.extend({
  prices: z.array(AdminCreatePriceListPrice).optional(),
})
