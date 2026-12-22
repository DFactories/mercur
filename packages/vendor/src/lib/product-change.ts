/**
 * What a product edit's response says happened, and the one refusal the panel
 * has to recognise.
 *
 * Whether an edit waits for an operator is decided by the server per product
 * — a product that is not published yet is edited directly, a published one
 * is queued — so the panel reads the answer instead of guessing from the
 * PRODUCT_REQUEST flag. Guessing told a producer editing a draft "your request
 * awaits approval" for a change that was already live.
 */

type ProductChangeResponseLike =
  | {
      product_change?: { status?: string | null } | null
      product_changes?: { status?: string | null }[] | null
    }
  | null
  | undefined

/**
 * True when the edit was queued for an operator rather than applied. A
 * category or collection change answers with one request per published
 * product it touched.
 */
export const isQueuedForReview = (response: ProductChangeResponseLike) =>
  response?.product_change?.status === "pending" ||
  !!response?.product_changes?.some((change) => change.status === "pending")

/**
 * False where the API says this store may not change the product: it was
 * made for another store, which the store only offers on (`is_editable`).
 * Without the flag, as on a product just created, the actions stay.
 */
export const canChangeProduct = (product: object | null | undefined) =>
  !(product && "is_editable" in product && product.is_editable === false)

/**
 * False where the API says this store may not add the product to, or take it
 * out of, a category or collection (`is_linkable`): only its maker may, even
 * where any store may ask for a change to it.
 */
export const canLinkProduct = (product: object | null | undefined) =>
  !(product && "is_linkable" in product && product.is_linkable === false)

/**
 * False where the store may not ask for the product to be deleted: a change
 * to another store's product may be requested, its removal only by its maker.
 */
export const canDeleteProduct = (product: object | null | undefined) =>
  canChangeProduct(product) && canLinkProduct(product)

type PendingChangeLike =
  | {
      status?: string | null
      actions?:
        | { action: string; details?: Record<string, unknown> | null }[]
        | null
    }
  | null
  | undefined

/**
 * The product as the store's open request would leave it, read from the
 * request's preview (one entry per field). Edit forms start from this: they
 * send every field back, and the server takes a field equal to the requested
 * value as untouched and one equal to the live value as taken back.
 */
export const withPendingValues = <P extends object>(
  product: P,
  change: PendingChangeLike
): P => {
  if (change?.status !== "pending") {
    return product
  }
  const requested: Record<string, unknown> = {}
  for (const { action, details } of change.actions ?? []) {
    if (action === "UPDATE" && typeof details?.field === "string") {
      requested[details.field] = details.value
    }
  }
  if (Array.isArray(requested.images)) {
    // A request keeps images as they were sent: often urls only, and once in a
    // while with an upload's made-up id. A queued image takes its live id back,
    // so the next save keeps it and its variant links; any other gets none.
    const liveIds = new Map(
      (("images" in product && Array.isArray(product.images)
        ? product.images
        : []) as { id: string; url: string }[]).map(({ id, url }) => [url, id])
    )
    requested.images = (requested.images as { url: string }[]).map(({ url }) => {
      const id = liveIds.get(url)
      return id ? { id, url } : { url }
    })
  }
  return { ...product, ...requested }
}

/**
 * The images a deletion on the product page leaves. The page shows the live
 * images, but the save replaces the whole list, so it starts from the list
 * the store's open request would leave and keeps an image the request adds.
 */
export const imagesAfterDelete = (
  product: { images?: { id?: string; url: string }[] | null },
  change: PendingChangeLike,
  deletedUrls: string[]
) =>
  (withPendingValues(product, change).images ?? [])
    .filter(({ url }) => !deletedUrls.includes(url))
    .map(({ id, url }) => (id ? { id, url } : { url }))

type ImageLinks = { id: string; variants?: { id: string }[] | null }

/**
 * The variant as the store's open request would leave it, for the same reason
 * as withPendingValues: its pending fields on top, the pending options map as
 * the option rows the edit form reads, and the pending image delta applied to
 * which product images link to it, so the media form's next delta is taken
 * from what the store sees.
 */
export const withPendingVariantValues = <V extends { id: string }>(
  variant: V,
  change: PendingChangeLike
): V => {
  const update =
    change?.status === "pending"
      ? change.actions?.find(
          ({ action, details }) =>
            action === "VARIANT_UPDATE" && details?.variant_id === variant.id
        )
      : undefined
  if (!update) {
    return variant
  }
  const { options, images, ...fields } = (update.details?.fields ?? {}) as {
    options?: Record<string, string>
    images?: { add?: string[]; remove?: string[] }
  } & Record<string, unknown>
  const pending: Record<string, unknown> = { ...variant, ...fields }
  if (options) {
    pending.options = Object.entries(options).map(([title, value]) => ({
      value,
      option: { title },
    }))
  }
  const product = (pending.product ?? null) as {
    images?: ImageLinks[] | null
  } | null
  if (images && product?.images) {
    pending.product = {
      ...product,
      images: product.images.map((image) => {
        const others = (image.variants ?? []).filter((v) => v.id !== variant.id)
        const linked =
          images.add?.includes(image.id) ||
          (others.length < (image.variants ?? []).length &&
            !images.remove?.includes(image.id))
        return {
          ...image,
          variants: linked ? [...others, { id: variant.id }] : others,
        }
      }),
    }
  }
  return pending as V
}

type AttributeValueLike = { id: string; name: string }

type AttributeLike = {
  id: string
  name?: string | null
  is_scoped?: boolean | null
  values?: AttributeValueLike[] | null
  all_values?: AttributeValueLike[] | null
}

type AttributeEdit = {
  id?: string
  title?: string
  value?: string | number | boolean
  value_ids?: string[]
  add?: (string | { value: string })[]
  remove?: string[]
}

/**
 * The product's attributes as the store's open request would leave them, for
 * the same reason as withPendingValues: the attribute drawer sends a value, or
 * a select's whole selection, on every save. The request's add, then its
 * update, are applied in the server's order. A removal alone leaves the
 * attribute shown, since a later save of it takes the removal back. The values
 * an inline attribute's request adds or removes stay as live has them: the
 * drawer sends those as changes from what it shows, so none is lost, and adds
 * values by name, so a removed value hidden here could only come back as a new
 * one.
 */
export const withPendingAttributes = <
  P extends { attributes?: AttributeLike[] | null },
>(
  product: P,
  change: PendingChangeLike
): P => {
  if (change?.status !== "pending" || !product.attributes) {
    return product
  }
  const adds = new Map<string, AttributeEdit>()
  const updates = new Map<string, AttributeEdit>()
  for (const { action, details } of change.actions ?? []) {
    if (action === "ATTRIBUTE_ADD") {
      const attribute = details?.attribute as AttributeEdit | undefined
      if (attribute?.id) {
        adds.set(attribute.id, attribute)
      }
    } else if (action === "ATTRIBUTE_UPDATE") {
      const update = details?.update as AttributeEdit | undefined
      if (update?.id) {
        updates.set(update.id, update)
      }
    }
  }
  if (!adds.size && !updates.size) {
    return product
  }
  return {
    ...product,
    attributes: product.attributes.map((attribute) => {
      const add = adds.get(attribute.id)
      const update = updates.get(attribute.id)
      if (!add && !update) {
        return attribute
      }
      const known = attribute.all_values ?? []
      // A text or unit value is created on confirm, so it has no id yet.
      const scalar = (value: string | number | boolean) => {
        const name = String(value)
        return [known.find((v) => v.name === name) ?? { id: "", name }]
      }
      let values = attribute.values ?? []
      if (add) {
        values =
          add.value !== undefined
            ? scalar(add.value)
            : known.filter(({ id }) => add.value_ids?.includes(id))
      }
      if (update?.value !== undefined) {
        values = scalar(update.value)
      }
      if (update?.value_ids) {
        values = known.filter(({ id }) => update.value_ids?.includes(id))
      }
      if (!attribute.is_scoped) {
        const removed = update?.remove ?? []
        const added = known.filter(
          ({ id }) =>
            update?.add?.includes(id) && !values.some((v) => v.id === id)
        )
        values = [...values.filter(({ id }) => !removed.includes(id)), ...added]
      }
      return { ...attribute, name: update?.title ?? attribute.name, values }
    }),
  }
}

/** Statuses a producer may send in for review: never submitted, or sent back. */
export const canSubmitForReview = (status?: string | null) =>
  status === "draft" || status === "rejected"

/**
 * The backend's refusal while a published product already has a request
 * awaiting review. Must match `PENDING_PRODUCT_CHANGE_ERROR_MESSAGE` in
 * `@mercurjs/core` (product-edit/steps/validate-no-pending-product-change).
 */
export const PENDING_PRODUCT_CHANGE_ERROR_MESSAGE =
  "There is already an active update request for this product. Only one request can be active at a time."

/** Translation key the API error translator maps that refusal to. */
export const PENDING_PRODUCT_CHANGE_ERROR_KEY = "products.edits.errors.pendingRequest"
