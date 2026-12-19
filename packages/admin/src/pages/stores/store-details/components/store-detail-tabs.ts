export const STORE_TABS = [
  "orders",
  "offers",
  "payouts",
  "users",
  "timeOff",
] as const

export type StoreTab = (typeof STORE_TABS)[number]

// The permission each tab's own list needs. A tab whose list the operator may
// not read is not offered: its section throws on the 403, and the orders tab
// is the one that opens first.
const TAB_PERMISSION = {
  orders: "orders",
  offers: "offers",
  payouts: "payouts",
  users: "members",
  timeOff: null,
} as const satisfies Record<StoreTab, string | null>

type TabPermission = NonNullable<(typeof TAB_PERMISSION)[StoreTab]>

export const visibleStoreTabs = (
  canView: (permission: TabPermission) => boolean
): StoreTab[] =>
  STORE_TABS.filter((tab) => {
    const permission = TAB_PERMISSION[tab]
    return !permission || canView(permission)
  })

export const resolveActiveTab = <T extends string>(
  selected: T | null,
  visible: T[]
): T | null =>
  selected && visible.includes(selected) ? selected : (visible[0] ?? null)
