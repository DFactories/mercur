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
  return { ...product, ...requested }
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
