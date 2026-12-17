import { describe, expect, it } from "vitest"

import { PermissionMap, SellerRole } from "@mercurjs/types"

import { satisfiesRight } from "../../../permissions"
import { DEFAULT_SELLER_ROLES } from "../../permissions/seller-roles"

/**
 * The assisted-onboarding operator role, and the things it must not have.
 *
 * Assisted onboarding puts an internal operator on a producer's real store to
 * fill it in for them. Before this role the operator was given Seller
 * Administration, because filling in the store profile requires it, and that
 * role can also change the bank details and change who else has access.
 *
 * This spec pins the permission shape the resolver hands the seat.
 */

const grantOf = (id: SellerRole) => {
  const grant = DEFAULT_SELLER_ROLES[id]
  expect(grant, `no role definition for ${id}`).toBeDefined()
  return grant
}

const mapOf = (id: SellerRole): PermissionMap => {
  const grant = grantOf(id)
  expect(grant).not.toBe("*")
  return grant as PermissionMap
}

describe("assisted onboarding operator role", () => {
  it("is defined, and not as a wildcard", () => {
    // `"*"` is how Seller Administration is granted. Using it here would hand
    // back every permission there is, the ones below included, and the role
    // would be Administration with a different name.
    const grant = grantOf(SellerRole.ASSISTED_OPERATOR)

    expect(grant).not.toBe("*")
    expect(typeof grant).toBe("object")
  })

  it("can read and update the store, because filling it in is the job", () => {
    const map = mapOf(SellerRole.ASSISTED_OPERATOR)

    expect(satisfiesRight(map.store, "view")).toBe(true)
    expect(satisfiesRight(map.store, "edit")).toBe(true)
  })

  it("cannot touch the bank details", () => {
    // Only meaningful because bank details are their own key: while the
    // payment-details route asked for the store's own right, "can type a
    // postal code" and "can change where the money goes" were one permission.
    const map = mapOf(SellerRole.ASSISTED_OPERATOR)

    expect(satisfiesRight(map.seller_payment_details, "view")).toBe(false)
    expect(satisfiesRight(map.seller_payment_details, "edit")).toBe(false)
  })

  it("can see the team but cannot change it", () => {
    const map = mapOf(SellerRole.ASSISTED_OPERATOR)

    expect(satisfiesRight(map.members, "view")).toBe(true)
    expect(satisfiesRight(map.members, "edit")).toBe(false)
  })

  it("leaves Seller Administration a wildcard", () => {
    // The split of bank details into their own key must not have quietly
    // taken them from the owner's role: an owner holds Seller Administration,
    // so a regression here locks a producer out of their own bank details.
    expect(grantOf(SellerRole.SELLER_ADMINISTRATION)).toBe("*")
  })
})
