/**
 * A category or collection a store adds a product to or takes it out of,
 * through POST /vendor/product-categories/:id/products or
 * /vendor/collections/:id/products.
 */
export type ProductLinkIntent = {
  field: "categories" | "collection_id"
  target_id: string
  remove: boolean
}

const linkedIds = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.map((v) => (typeof v === "string" ? v : (v as { id: string }).id))
    : []

/**
 * The value a link call saves, read as the store's open request leaves the
 * product (`requested`, the request's value for each field it changes) over
 * the live product (`current`). An add moves the product to that category
 * alone, unless it is live there: then it keeps its live categories, which
 * takes a queued move back.
 */
export const productLinkUpdate = (
  { field, target_id, remove }: ProductLinkIntent,
  current: Record<string, unknown>,
  requested: Map<string, unknown>
): Record<string, unknown> => {
  if (field === "collection_id") {
    const linked = requested.has(field)
      ? requested.get(field) ?? null
      : current.collection_id ?? null
    return {
      collection_id: !remove ? target_id : linked === target_id ? null : linked,
    }
  }

  const live = linkedIds(current.categories)
  const linked = requested.has(field) ? linkedIds(requested.get(field)) : live
  const categories = remove
    ? linked.filter((id) => id !== target_id)
    : linked.includes(target_id)
      ? linked
      : live.includes(target_id)
        ? live
        : [target_id]
  return { categories: categories.map((id) => ({ id })) }
}
