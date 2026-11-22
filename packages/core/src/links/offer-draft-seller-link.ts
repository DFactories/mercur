import { defineLink } from "@medusajs/framework/utils"
import SellerModule from "../modules/seller"
import OfferModule from "../modules/offer"

export default defineLink(
  {
    linkable: OfferModule.linkable.offerDraft,
    field: "seller_id",
  },
  // Named apart from the offer's own `seller`: since upstream made
  // offer ↔ seller a writable link, `seller` is a field alias of the whole
  // offer service, and a relationship of the same name on any of its entities
  // stops the query engine at boot ("Conflict configuration for service
  // "offer"").
  { linkable: SellerModule.linkable.seller, alias: "draft_seller" },
  {
    readOnly: true,
  }
)
