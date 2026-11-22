import {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaResponse,
} from "@medusajs/framework"
import { ConfigModule } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  IPermissionResolver,
  MISSING_PERMISSION_CODE,
  PERMISSIONS_MODULE,
  PermissionActor,
  PermissionMap,
  PermissionRequirement,
  PermissionRight,
  PermissionSurface,
} from "@mercurjs/types"

import {
  getPermissionCatalog,
  grantAll,
  satisfiesRight,
  validatePermissionCatalog,
} from "../../permissions"

declare module "express" {
  interface Request {
    permissions?: PermissionMap
    permissions_enforced?: boolean
    required_permissions?: PermissionRequirement[]
  }
}

export function isPermissionsModuleEnabled(config: ConfigModule): boolean {
  const modules = config.modules as Record<string, unknown> | undefined
  const entry = modules?.[PERMISSIONS_MODULE]

  if (!entry) {
    return false
  }

  return !(typeof entry === "object" && "disable" in entry && entry.disable)
}

function getResolver(
  req: AuthenticatedMedusaRequest
): IPermissionResolver | undefined {
  const config = req.scope.resolve<ConfigModule>(
    ContainerRegistrationKeys.CONFIG_MODULE
  )

  if (!isPermissionsModuleEnabled(config)) {
    return undefined
  }

  return req.scope.resolve<IPermissionResolver>(PERMISSIONS_MODULE)
}

/**
 * An admin's role ids, as stored on the auth identity's `app_metadata.roles`.
 *
 * Medusa's login copies the identity's whole `app_metadata` into the token, and
 * the session keeps that copy, so a `roles` claim is what was stored when the
 * admin signed in. Trusting it would let a role that was taken away, or the
 * token of an admin who was removed, keep working until the token or session
 * ends. The claim is therefore never read: the stored value is the answer, and
 * a token whose identity is gone, has no `roles`, or is no longer this user's
 * has none.
 */
async function resolveAdminRoles(
  req: AuthenticatedMedusaRequest
): Promise<string[]> {
  const authIdentityId = req.auth_context?.auth_identity_id
  if (!authIdentityId) {
    return []
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  // Not cached: a role taken away must stop working on the very next request.
  const { data } = await query.graph({
    entity: "auth_identity",
    fields: ["id", "app_metadata"],
    filters: { id: authIdentityId },
  })
  const stored = data[0]?.app_metadata

  // Removing a user keeps its identity when it carries anything besides the
  // user id (the roles do), with `user_id` cleared. The roles were the user's:
  // they answer for nobody else, and not for one that is gone.
  if (!stored || stored.user_id !== req.auth_context.actor_id) {
    return []
  }

  return Array.isArray(stored.roles) ? (stored.roles as string[]) : []
}

let catalogValidated = false

export function resolvePermissionsMiddleware(surface: PermissionSurface) {
  return async (
    req: AuthenticatedMedusaRequest,
    _res: MedusaResponse,
    next: MedusaNextFunction
  ) => {
    const catalog = getPermissionCatalog()
    if (!catalogValidated) {
      validatePermissionCatalog(catalog)
      catalogValidated = true
    }
    const resolver = getResolver(req)
    const actorId = req.auth_context?.actor_id

    // Nobody signed in: a public route, nothing to enforce against.
    if (!actorId) {
      req.permissions = grantAll(catalog)
      req.permissions_enforced = false
      return next()
    }

    // Upstream grants everything when no resolver is registered. This fork
    // ships one, so a missing or disabled resolver refuses instead of opening
    // every guard.
    if (!resolver) {
      req.permissions = {}
      req.permissions_enforced = true
      return next()
    }

    try {
      const sellerMember = req.seller_context?.seller_member
      const actor: PermissionActor = {
        actor_type: req.auth_context.actor_type,
        actor_id: actorId,
        surface,
        seller_id: req.seller_context?.seller_id,
        seller_member_id: sellerMember?.id,
        // `ensureSellerMiddleware` has already loaded the seat, so the
        // resolver needs no query of its own.
        roles:
          surface === "vendor"
            ? sellerMember?.role_id
              ? [sellerMember.role_id]
              : []
            : await resolveAdminRoles(req),
        is_owner: sellerMember?.is_owner,
      }

      req.permissions = await resolver.resolvePermissions(actor, catalog)
      req.permissions_enforced = true
      next()
    } catch (error) {
      next(error)
    }
  }
}

export const REQUIRED_PERMISSION = Symbol.for("mercur:required-permission")

export function requirePermission(key: string, right: PermissionRight) {
  const middleware = (
    req: AuthenticatedMedusaRequest,
    res: MedusaResponse,
    next: MedusaNextFunction
  ) => {
    req.required_permissions ??= []
    req.required_permissions.push({ key, right })

    // Routes reached before the resolving middleware (public or pre-seller
    // routes) have nothing to enforce against.
    if (!req.permissions_enforced) {
      return next()
    }

    if (satisfiesRight(req.permissions?.[key], right)) {
      return next()
    }

    res.status(403).json({
      type: "not_allowed",
      code: MISSING_PERMISSION_CODE,
      message: `Missing required permission: ${key}:${right}`,
      permission: key,
      right,
    })
  }

  return Object.assign(middleware, {
    [REQUIRED_PERMISSION]: { key, right } as PermissionRequirement,
  })
}

/**
 * Passes when the actor holds any one of the requirements. For routes shared
 * by several domains, e.g. uploads used by both products and the store profile.
 */
export function requireAnyPermission(requirements: PermissionRequirement[]) {
  const middleware = (
    req: AuthenticatedMedusaRequest,
    res: MedusaResponse,
    next: MedusaNextFunction
  ) => {
    req.required_permissions ??= []
    req.required_permissions.push(...requirements)

    if (!req.permissions_enforced) {
      return next()
    }

    if (
      requirements.some(({ key, right }) =>
        satisfiesRight(req.permissions?.[key], right)
      )
    ) {
      return next()
    }

    const [{ key, right }] = requirements

    res.status(403).json({
      type: "not_allowed",
      code: MISSING_PERMISSION_CODE,
      message: `Missing required permission: ${requirements
        .map((requirement) => `${requirement.key}:${requirement.right}`)
        .join(" or ")}`,
      permission: key,
      right,
    })
  }

  return Object.assign(middleware, {
    [REQUIRED_PERMISSION]: requirements[0],
  })
}

export const PERMISSIONS_FIELD = "permissions"

/**
 * `permissions` is a virtual field: pull it out of the query config before it
 * reaches `query.graph`, and report whether the client asked for it.
 */
export function takePermissionsField(req: AuthenticatedMedusaRequest): boolean {
  const fields = req.queryConfig?.fields ?? []
  const requested = fields.includes(PERMISSIONS_FIELD)

  if (requested) {
    req.queryConfig.fields = fields.filter((field) => field !== PERMISSIONS_FIELD)
  }

  return requested
}

export function attachPermissions<T extends object>(
  req: AuthenticatedMedusaRequest,
  entity: T,
  requested: boolean
): T & { permissions?: PermissionMap } {
  if (!requested || !req.permissions_enforced || !req.permissions) {
    return entity
  }
  return { ...entity, permissions: req.permissions }
}
