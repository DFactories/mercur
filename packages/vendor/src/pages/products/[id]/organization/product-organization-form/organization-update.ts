export type ProductOrganizationValues = {
  type_id: string | null
  collection_id: string | null
  category_id?: string
  tag_ids: string[]
}

/**
 * The fields the store changed in the organize drawer, and only those. The
 * drawer shows one category where a product may have several, so a field
 * sent back untouched could still empty what the drawer does not show.
 */
export const organizationUpdate = (
  before: ProductOrganizationValues,
  after: ProductOrganizationValues
) => {
  const changed = (field: keyof ProductOrganizationValues) =>
    field === "tag_ids"
      ? [...before.tag_ids].sort().join() !== [...after.tag_ids].sort().join()
      : (before[field] || null) !== (after[field] || null)

  return {
    ...(changed("type_id") && { type_id: after.type_id || null }),
    ...(changed("collection_id") && {
      collection_id: after.collection_id || null,
    }),
    ...(changed("category_id") && {
      categories: after.category_id ? [{ id: after.category_id }] : [],
    }),
    ...(changed("tag_ids") && {
      tags: after.tag_ids.map((id) => ({ id })),
    }),
  }
}
