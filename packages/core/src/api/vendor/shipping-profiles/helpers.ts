import { MedusaContainer } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"

export const refetchShippingProfile = async (
  scope: MedusaContainer,
  shippingProfileId: string,
  fields: string[]
) => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const {
    data: [shippingProfile],
  } = await query.graph({
    entity: "shipping_profile",
    filters: { id: shippingProfileId },
    fields,
  })

  return shippingProfile
}

/**
 * The profile a vendor names for a shipping option must exist.
 *
 * Profiles are operator-owned since upstream #1498: there is no seller link
 * left to check, so every profile is the shared kind and the only refusal is a
 * missing (or soft-deleted) one. The name and the `sellerId` argument are kept
 * for the shipping-option routes that call it.
 */
export const validateSellerOrGlobalShippingProfile = async (
  scope: MedusaContainer,
  _sellerId: string,
  shippingProfileId: string
) => {
  const profile = await refetchShippingProfile(scope, shippingProfileId, ["id"])

  if (!profile) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Shipping profile with id: ${shippingProfileId} was not found`
    )
  }
}
