import type { Permission } from "@mercurjs/dashboard-sdk"

import { ROUTE_PERMISSIONS } from "./permissions/route-permissions"

/**
 * Which permission a sidebar entry requires, by path.
 *
 * ## This is a courtesy, never a control
 *
 * Hiding a nav item is a convenience for the operator; the server 403 is what
 * actually stops anything. Every entry here must ALSO be enforced by a
 * `requirePermission` on the route. A path that is hidden but not enforced is
 * a lie, and a path that is enforced but not hidden is merely untidy. Only the
 * first is a bug.
 *
 * That asymmetry is also why an unmapped path defaults to VISIBLE. Guessing a
 * permission from a path would hide screens nobody meant to hide, and the cost
 * of showing one too many is a 403 the operator can understand.
 *
 * ## Consumers extend it rather than editing it
 *
 * The panel's own routes come from `ROUTE_PERMISSIONS`, the map the route
 * handles are held to. A marketplace built on this package adds its own
 * screens through the menu-item system, and their paths are not knowable here
 * — `registerNavPermissions` is how it contributes them, from its app entry,
 * before the sidebar first renders.
 *
 * `/settings/profile` and `/settings` are deliberately ABSENT and must stay
 * that way: the first is the operator's own account, the second the container
 * it lives in.
 */
type Required = Permission | Permission[]
type HasPermission = (permission: Permission) => boolean

const registered: Record<string, Required> = {
  ...ROUTE_PERMISSIONS,
  // A page of this fork; upstream's map does not know it.
  "/settings/notifications": "notification_settings:view",
  // In the sidebar since v2.4.1; upstream's map has only its parent.
  "/payout-accounts": "payouts:view",
}

/**
 * Contribute nav permissions for screens this package does not know about.
 *
 * A value is `key:right` (`payouts:view`), or a list when every one of them is
 * needed. Call it once, from the app entry, before the sidebar renders. Later
 * calls merge, so a consumer may also override one of the defaults above.
 */
export function registerNavPermissions(
  // Plain strings: a consumer's own keys are not in this package's key type.
  map: Record<string, string | string[]>
): void {
  // The old `resource:operation` form never matches a granted right, so its
  // path would be refused to everyone, super admins included. Say so at boot.
  for (const [path, required] of Object.entries(map)) {
    for (const permission of [required].flat()) {
      if (!/:(view|edit|manage)$/.test(permission)) {
        throw new Error(
          `registerNavPermissions: "${permission}" (${path}) is not key:right, with right one of view, edit, manage`
        )
      }
    }
  }

  Object.assign(registered, map)
}

/** Exposed for tests; not part of the panel's runtime contract. */
export function getNavPermissions(): Record<string, Required> {
  return { ...registered }
}

/**
 * The permission a path requires, or `null` when it requires none.
 *
 * Longest match wins, so `/orders/drafts` inherits `/orders` unless it was
 * mapped separately.
 */
export function permissionForPath(to: string): Required | null {
  if (registered[to]) {
    return registered[to]
  }

  let best: string | null = null
  for (const path of Object.keys(registered)) {
    if (to === path || to.startsWith(`${path}/`)) {
      if (!best || path.length > best.length) {
        best = path
      }
    }
  }

  return best ? registered[best] : null
}

/** Whether a path's own permissions, if it has any, are all held. */
export function canOpenPath(
  to: string,
  hasPermission: HasPermission
): boolean {
  const required = permissionForPath(to)
  return !required || [required].flat().every(hasPermission)
}

/**
 * Whether a nav entry should be shown.
 *
 * A parent stays visible when any of its children is permitted, even if the
 * parent's own screen is not — otherwise granting collections alone would hide
 * Products and take Collections down with it.
 */
export function isNavItemVisible(
  item: { to: string; items?: { to: string }[] },
  hasPermission: HasPermission
): boolean {
  if (canOpenPath(item.to, hasPermission)) {
    return true
  }

  return (item.items ?? []).some((child) => canOpenPath(child.to, hasPermission))
}

export type RouteAccess = "allow" | "deny" | "pending"

/**
 * Whether the operator may open `pathname`.
 *
 * `pending` exists because a route cannot guess while permissions are unknown:
 * mounting the page fires its queries, and a list that 403s throws during
 * render, which is an error page rather than a refusal. So the route waits.
 */
export function routeAccess(input: {
  pathname: string
  hasPermission: HasPermission
  isLoading: boolean
}): RouteAccess {
  if (!permissionForPath(input.pathname)) {
    return "allow"
  }

  if (input.isLoading) {
    return "pending"
  }

  return canOpenPath(input.pathname, input.hasPermission) ? "allow" : "deny"
}

/**
 * The first entry in a nav list the operator can actually open.
 *
 * Used to land somebody somewhere that works instead of on the platform's
 * default screen, which for a narrow role is a 403. Children count: a parent
 * that is shown for the sake of one child is not itself a place to land.
 */
export function firstReachablePath(
  items: { to: string; items?: { to: string }[] }[],
  hasPermission: HasPermission
): string | null {
  for (const item of items) {
    if (canOpenPath(item.to, hasPermission)) {
      return item.to
    }

    const child = (item.items ?? []).find((entry) =>
      canOpenPath(entry.to, hasPermission)
    )

    if (child) {
      return child.to
    }
  }

  return null
}
