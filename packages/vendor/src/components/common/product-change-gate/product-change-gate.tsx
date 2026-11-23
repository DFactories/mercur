import { PropsWithChildren, useMemo } from "react"
import { PermissionsProvider, usePermissions } from "@mercurjs/dashboard-shared"

type ProductChangeGateProps = PropsWithChildren<{
  /** A product, or one of its variants, as the vendor API returns it. */
  product?: { is_editable?: boolean } | null
}>

/**
 * Only the store that made a product, and the operator, change it (owner's
 * decision 13, 2026-11-23); a store the operator lets sell it only offers on
 * it. The API refuses every other write and says which in `is_editable`.
 * Inside this gate the product rights stop at `view`, so each product action
 * turns itself off with the panel's usual tooltip, and offers stay as they are.
 */
export const ProductChangeGate = ({
  product,
  children,
}: ProductChangeGateProps) => {
  const { permissions, isLoading } = usePermissions()
  const capped = useMemo(
    () => permissions && { ...permissions, products: "view" as const },
    [permissions]
  )

  if (product?.is_editable !== false || !permissions?.products) {
    return <>{children}</>
  }

  return (
    <PermissionsProvider permissions={capped} isLoading={isLoading}>
      {children}
    </PermissionsProvider>
  )
}
