import {
  IPermissionResolver,
  PERMISSION_RIGHT_RANK,
  PermissionActor,
  PermissionDefinition,
  PermissionMap,
  PermissionsModuleOptions,
  RoleGrant,
} from "@mercurjs/types"

import { grantAll } from "../../permissions/registry"
import { DEFAULT_SELLER_ROLES } from "./seller-roles"

export const SUPER_ADMIN_ROLE_ID = "role_super_admin"

/**
 * What an actor may do, from the roles they hold.
 *
 * Roles are ids with a grant each, given as module options: the seller roles
 * default to the built-in ones, the admin roles to the super admin alone. It
 * reads nothing from the database; the middleware hands it the role ids.
 */
export default class PermissionsModuleService implements IPermissionResolver {
  protected readonly adminRoles_: Record<string, RoleGrant>
  protected readonly sellerRoles_: Record<string, RoleGrant>

  constructor(_container: unknown, options: PermissionsModuleOptions = {}) {
    this.adminRoles_ = options.admin_roles ?? { [SUPER_ADMIN_ROLE_ID]: "*" }
    this.sellerRoles_ = options.seller_roles ?? DEFAULT_SELLER_ROLES
  }

  async resolvePermissions(
    actor: PermissionActor,
    catalog: PermissionDefinition[]
  ): Promise<PermissionMap> {
    const everything = grantAll(
      catalog.filter((definition) => definition.surface.includes(actor.surface))
    )

    // The owner is the account, so the owner is never role-restricted.
    //
    // Everything else treats ownership as a bypass: `validate-not-owner`
    // refuses to change an owner's role, `validate-remove-seller-member`
    // refuses to remove their seat. Ownership and role are assigned
    // independently — both invite paths write `is_owner: owners.length === 0`
    // alongside `role_id: invite.role_id` — so the first person invited to a
    // store that has no owner yet becomes the owner carrying whatever role the
    // invite named. Invite them as anything but Seller Administration and,
    // without this, they own a store whose settings they cannot open, with no
    // way back: their role cannot be changed, because they are the owner.
    if (actor.surface === "vendor" && actor.is_owner) {
      return everything
    }

    const roles = actor.surface === "vendor" ? this.sellerRoles_ : this.adminRoles_
    const granted: PermissionMap = {}

    // No role, or a role nobody defined, grants nothing: the actor is refused,
    // never promoted.
    for (const roleId of actor.roles ?? []) {
      const grant = roles[roleId]
      if (!grant) {
        continue
      }

      for (const [key, right] of Object.entries(
        grant === "*" ? everything : grant
      )) {
        // A key the surface does not have is skipped, and a right is capped at
        // the highest the permission defines.
        if (!(key in everything)) {
          continue
        }
        const capped =
          PERMISSION_RIGHT_RANK[right] > PERMISSION_RIGHT_RANK[everything[key]]
            ? everything[key]
            : right
        if (
          !granted[key] ||
          PERMISSION_RIGHT_RANK[capped] > PERMISSION_RIGHT_RANK[granted[key]]
        ) {
          granted[key] = capped
        }
      }
    }

    return granted
  }
}
