import {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaResponse,
} from "@medusajs/framework"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"
import { SellerContext } from "../../types/seller-context"

const SELLER_ID_HEADER = "x-seller-id"

export async function ensureSellerMiddleware(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) {
  let sellerId = req.get(SELLER_ID_HEADER) || req.session?.seller_id

  if (!sellerId) {
    return next(
      new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `${SELLER_ID_HEADER} header is required for vendor routes`
      )
    )
  }

  const memberId = req.auth_context.actor_id
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  // Not cached: an authorization read must reflect a removed member or a
  // suspended seller on the very next request, not after a TTL.
  const { data: sellerMembers } = await query.graph({
    entity: "seller_member",
    // `role_id` and `is_owner` are READ by the permission resolver (through
    // `resolvePermissionsMiddleware`), so they have to be selected here.
    // Leaving one out does not error — `query.graph` returns exactly what it
    // is asked for, so the owner bypass would silently read `undefined`, take
    // the non-owner branch, and lock an owner whose role is not Seller
    // Administration out of their own store. The guard is the spec next to
    // this file, which asserts on this list rather than on a mock.
    fields: ["id", "seller_id", "member_id", "role_id", "is_owner", "seller.*"],
    filters: {
      seller_id: sellerId,
      member_id: memberId,
    },
  })

  if (!sellerMembers.length) {
    return next(
      new MedusaError(
        MedusaError.Types.FORBIDDEN,
        "You are not a member of this seller account"
      )
    )
  }

  const sellerMember = sellerMembers[0]

  // Upstream (#1739) refuses every vendor request of a suspended or terminated
  // seller here. Not taken: such a store must still read everything and write
  // its way back (profile, documents, the reinstatement request, existing
  // orders), and the project enforces that rule in its own middleware on
  // `/vendor/*`. A blanket refusal here would close the way back.

  req.seller_context = {
    seller_id: sellerId,
    seller_member: sellerMember,
    currency_code: sellerMember.seller.currency_code,
  } as SellerContext

  next()
}
