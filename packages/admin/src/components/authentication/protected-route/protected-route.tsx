import { Spinner } from "@medusajs/icons";
import { type PropsWithChildren, useMemo } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useMe } from "../../../hooks/api/users";
import type { Permission, UserPolicy } from "@mercurjs/dashboard-sdk";
import { PermissionsProvider as SharedPermissionsProvider } from "@mercurjs/dashboard-shared";
import {
  PermissionsProvider,
  usePermissions,
} from "../../../providers/permissions-provider";
import { SearchProvider } from "../../../providers/search-provider";
import { SidebarProvider } from "../../../providers/sidebar-provider";

/**
 * Upstream's guards (`PermissionGuard`, the shared `RoutePermissionGuard`)
 * read the shared provider; the sidebar and the path guard read ours. This
 * feeds the shared one from ours, so one request answers both and they cannot
 * disagree. A failed request hides nothing in either: `isRbacEnabled: false`
 * is the shared provider's "every check passes".
 */
const SharedPermissions = ({ children }: PropsWithChildren) => {
  const { permissions, isLoading, isUnavailable } = usePermissions();

  const policy: UserPolicy = useMemo(
    () => ({ permissions: permissions as Permission[] }),
    [permissions],
  );

  return (
    <SharedPermissionsProvider
      policy={policy}
      isLoading={isLoading}
      isRbacEnabled={!isUnavailable}
    >
      {children}
    </SharedPermissionsProvider>
  );
};

export const ProtectedRoute = () => {
  /**
   * The route's loader has already asked, and every loader below waited for
   * the answer. A failure is that answer; refetching it on mount was the
   * second 401 a signed-out deep link logged.
   */
  const { user, isLoading } = useMe(undefined, { retryOnMount: false });
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner className="text-ui-fg-interactive animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return (
    // Inside the `user` guard above on purpose: the permissions request is
    // authenticated, so firing it before we know there is a session would 401
    // on every visit to the login page.
    <PermissionsProvider>
      <SharedPermissions>
        <SidebarProvider>
          <SearchProvider>
            <Outlet />
          </SearchProvider>
        </SidebarProvider>
      </SharedPermissions>
    </PermissionsProvider>
  );
};
