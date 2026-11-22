export type PermissionRight = "view" | "edit" | "manage"

export const PERMISSION_RIGHTS: readonly PermissionRight[] = [
  "view",
  "edit",
  "manage",
]

export const PERMISSION_RIGHT_RANK: Record<PermissionRight, number> = {
  view: 1,
  edit: 2,
  manage: 3,
}

export type PermissionSurface = "admin" | "vendor"

export interface PermissionRequirement {
  key: string
  right: PermissionRight
}

export interface PermissionDefinition {
  key: string
  group: string
  surface: PermissionSurface[]
  rights: PermissionRight[]
  requires?: PermissionRequirement[]
  label?: string
  description?: string
}

export type PermissionMap = Record<string, PermissionRight>

export interface PermissionActor {
  actor_type: string
  actor_id: string
  surface: PermissionSurface
  seller_id?: string
  seller_member_id?: string
  /**
   * The actor's role ids: a member's role in the selected store, an admin's
   * roles from the token claim or the auth identity (`app_metadata.roles`).
   */
  roles?: string[]
  /** The member owns the selected store. An owner is never role-restricted. */
  is_owner?: boolean
}

/** What a role grants: every permission, or a right per permission key. */
export type RoleGrant = "*" | PermissionMap

export interface PermissionsModuleOptions {
  /** Admin role id → grant. Defaults to `{ role_super_admin: "*" }`. */
  admin_roles?: Record<string, RoleGrant>
  /** Seller role id → grant. Defaults to the built-in seller roles. */
  seller_roles?: Record<string, RoleGrant>
}

/**
 * Implemented by the service of the module registered under
 * `PERMISSIONS_MODULE` in the Medusa config. Core ships one
 * (`@mercurjs/core/modules/permissions`); a project replaces it, or passes it
 * options, with its own entry under that key.
 */
export interface IPermissionResolver {
  resolvePermissions(
    actor: PermissionActor,
    catalog: PermissionDefinition[]
  ): Promise<PermissionMap>
}

export const PERMISSIONS_MODULE = "permissions"

export const MISSING_PERMISSION_CODE = "MISSING_PERMISSION"
