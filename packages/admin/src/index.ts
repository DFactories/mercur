export { default } from './app'

// Reusable form components
export { TabbedForm, useTabbedForm, defineTabMeta } from './components/tabbed-form'
export type { TabDefinition } from './components/tabbed-form'
export { Form } from './components/common/form'
export { SwitchBox } from './components/common/switch-box'
export { FileUpload } from './components/common/file-upload'
export type { FileType, FileUploadProps } from './components/common/file-upload'
export { ChipInput } from './components/inputs/chip-input'

// Table components
export { _DataTable as DataTable } from './components/table/data-table'
export type { Filter } from './components/table/data-table'
export { useDataTable } from './hooks/use-data-table'

// Page layout components
export { SingleColumnPage } from './components/layout/pages/single-column-page'
export { ActionMenu } from './components/common/action-menu'
export { Notifications } from './components/layout/notifications/notifications'

// Product constants
export { PRODUCT_DETAIL_FIELDS, PRODUCT_DETAIL_QUERY } from './pages/products/constants'

// RBAC — sidebar filtering.
//
// A marketplace's own screens arrive through the menu-item system, so this
// package sees a path and a label and nothing else. `registerNavPermissions`
// is how a consumer says which permission each of its paths needs; without it
// on the public surface the whole filter is unreachable from outside.
export {
  registerNavPermissions,
  permissionForPath,
  isNavItemVisible,
} from './lib/nav-permissions'
export { usePermissions } from './providers/permissions-provider'
export { useMyPermissions } from './hooks/api/permissions'

// Permissions (RBAC), upstream's shared layer. Its `usePermissions` is not
// re-exported: that name is the hook above. Import the shared one from
// `@mercurjs/dashboard-shared`.
export {
  PermissionGuard,
  PermissionsProvider,
  PermissionsRequirement,
  PermissionsRequirementsProvider,
  RequiredPermissionsSection,
  RoutePermissionGuard,
  useRegisterPermissions,
  useRequiredPermissions,
  useResourcePermissions,
} from '@mercurjs/dashboard-shared'
export type {
  PermissionGuardProps,
  PermissionsRequirementProps,
} from '@mercurjs/dashboard-shared'
export type {
  Permission,
  PermissionOperation,
  PermissionRequirement,
  PermissionResource,
  RouteHandle,
  UserPolicy,
} from '@mercurjs/dashboard-sdk'
