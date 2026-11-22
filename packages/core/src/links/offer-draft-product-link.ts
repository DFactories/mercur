import { defineLink } from "@medusajs/framework/utils"
import ProductModule from "@medusajs/medusa/product"
import OfferModule from "../modules/offer"

export default defineLink(
  {
    linkable: OfferModule.linkable.offerDraft,
    field: "product_id",
  },
  // Named apart from the offer's own `product`: since upstream made
  // offer ↔ product a writable link, `product` is a field alias of the whole
  // offer service, and a relationship of the same name on any of its entities
  // stops the query engine at boot ("Conflict configuration for service
  // "offer"").
  { linkable: ProductModule.linkable.product, alias: "draft_product" },
  {
    readOnly: true,
  }
)
