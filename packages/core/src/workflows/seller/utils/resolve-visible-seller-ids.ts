import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { SellerStatus } from "@mercurjs/types"

<<<<<<< HEAD
import { sellerVisibilityFilters } from "../../../api/utils/sellers"
=======
import { sellerNotClosedFilter } from "../../../utils/seller-closure"
>>>>>>> origin/upstream/2.5.0-pin

/**
 * Sellers whose offers may be added to a cart and checked out. Unlike the
 * storefront listing, a seller awaiting approval is not blocked here: its
 * catalog is already reachable and the operator gate is on the payout side.
 */
export const resolveOrderableSellerIds = async (
  scope: MedusaContainer,
  sellerIds?: string[]
): Promise<string[]> => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const now = new Date(Math.floor(Date.now() / 60_000) * 60_000)

  const { data: sellers } = await query.graph({
    entity: "seller",
    fields: ["id"],
    filters: {
      ...(sellerIds ? { id: sellerIds } : {}),
      status: { $nin: [SellerStatus.SUSPENDED, SellerStatus.TERMINATED] },
<<<<<<< HEAD
      // The storefront's clause: closed only while the window contains now.
      // Upstream's two-part version matches no store that saved both dates.
      $and: [{ $or: sellerVisibilityFilters(now).$or }],
=======
      $and: [sellerNotClosedFilter(now)],
>>>>>>> origin/upstream/2.5.0-pin
    },
  }, {
    cache: {
      enable: true,
      // An empty result carries no automatic tags, so without the list tag it
      // would survive the next seller approval until its TTL.
      tags: ["Seller:list:*"],
      computeAutomaticTags: true,
    },
  })

  return sellers.map((s: { id: string }) => s.id)
}
