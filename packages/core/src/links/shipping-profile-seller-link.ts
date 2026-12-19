import { defineLink } from "@medusajs/framework/utils"
import FulfillmentModule from "@medusajs/medusa/fulfillment"
import SellerModule from "../modules/seller"

// Shipping profiles are operator-owned (#1498) and no route writes this link.
// It stays defined so databases from the 2.3 line keep tracking its table,
// which records the store that made each profile (the input of the profile
// mapping). Without it `db:migrate` plans to drop that table and stops at an
// interactive prompt before the new link tables and the migration scripts.
export default defineLink(
  { linkable: FulfillmentModule.linkable.shippingProfile, isList: true },
  SellerModule.linkable.seller
)
