import { MedusaError } from "@medusajs/framework/utils"
import { SellerRole } from "@mercurjs/types"

export const isSellerRole = (id: unknown) =>
  Object.values<unknown>(SellerRole).includes(id)

/**
 * A seat's role is what the permission layer resolves the member's rights
 * from on every vendor request, so a role id taken as free text could put a
 * role no store holds, an operator's included, on a store's team.
 */
export const assertSellerRoleIds = (roleIds: unknown[]) => {
  const invalid = roleIds.filter((id) => id != null && !isSellerRole(id))
  if (invalid.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Not a seller role: ${invalid.join(", ")}`
    )
  }
}
