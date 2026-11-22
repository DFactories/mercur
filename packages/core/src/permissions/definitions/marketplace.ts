import { defineMercurPermissions } from "../registry"

/**
 * Permissions for what exists only in this fork. Kept in one file, apart from
 * upstream's definitions, so a merge never has to reconcile the two.
 */
export const marketplacePermissions = defineMercurPermissions([
  // A store set up to sell a product before it has a price. Its own key:
  // `offers` alone does not show an operator the drafts.
  { key: "offer_drafts", group: "offers", surface: ["admin"], rights: ["view", "edit", "manage"], requires: [{ key: "offers", right: "view" }] },
  { key: "shipping_templates", group: "fulfillment", surface: ["admin"], rights: ["view", "edit"] },
  { key: "notification_settings", group: "notifications", surface: ["admin"], rights: ["view", "edit"] },
  // Upstream's key, widened to the vendor surface: each member keeps their own
  // read state of the store's feed.
  { key: "notifications", group: "notifications", surface: ["admin", "vendor"], rights: ["view", "edit"] },
  // Bank details are not part of the store profile: whoever may type a postal
  // code must not thereby be able to read or change where the money goes.
  { key: "seller_payment_details", group: "sellers", surface: ["admin", "vendor"], rights: ["view", "edit"] },
])
