import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  ProductChangeActionType,
  ProductChangeDTO,
  ProductChangeStatus,
} from "@mercurjs/types"

import { isUnpublishedProductStatus } from "../../../workflows/product-edit/steps/prepare-product-edit"
import {
  collapseProductChangeActions,
  type CollapsibleProductChangeAction,
} from "../../../workflows/product-edit/utils/collapse-product-change-actions"
import { productEditUpdateProductWorkflow } from "../../../workflows/product-edit/workflows/product-edit-update-product"
import { ensureSellerOwnsProduct, getProductIdsSellerMayLink } from "./helpers"

export type ProductLinkBatch = { add: string[]; remove: string[] }

type LinkField = "categories" | "collection_id"

type LinkedProduct = {
  id: string
  status: string
  collection_id?: string | null
  categories?: { id: string }[] | null
}

const categoryIds = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.map((v) => (typeof v === "string" ? v : (v as { id: string }).id))
    : []

/**
 * Writes a store's category or collection links on its own products. An
 * unpublished product's link is written at once through `applyDirect`; a
 * published master's is filed as a change request for the operator, like any
 * other edit (owner, 2026-12-14): commission can follow the category or the
 * collection, so the change reaches every store that offers on the master.
 *
 * A published product's link is read as the store's own open request leaves
 * it, so a second change joins the first instead of replacing it. A published
 * product already in place skips the maker check, since naming a link that is
 * there changes nothing; every other id is checked, so another store's draft
 * stays out of reach. Adds already in place and removes of a link the product
 * does not have write nothing. On a product the store may link they still go
 * through the save, which settles them under the product's lock: this read is
 * taken before it, while a confirm may be moving the product.
 */
export const changeProductLinks = async (
  scope: MedusaContainer,
  sellerId: string,
  field: LinkField,
  targetId: string,
  batch: Partial<ProductLinkBatch>,
  applyDirect: (direct: ProductLinkBatch) => Promise<unknown>
): Promise<ProductChangeDTO[]> => {
  const add = batch.add ?? []
  const remove = batch.remove ?? []
  const ids = Array.from(new Set([...add, ...remove]))
  if (!ids.length) {
    return []
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const [{ data: products }, { data: pending }] = await Promise.all([
    query.graph({
      entity: "product",
      fields: ["id", "status", "collection_id", "categories.id"],
      filters: { id: ids },
    }),
    query.graph({
      entity: "product_change",
      fields: [
        "product_id",
        "actions.id",
        "actions.product_id",
        "actions.action",
        "actions.details",
        "actions.ordering",
        "actions.created_at",
      ],
      filters: {
        product_id: ids,
        created_by: sellerId,
        status: ProductChangeStatus.PENDING,
      },
    }),
  ])

  const requested = new Map<string, unknown>()
  for (const change of pending as {
    product_id: string
    actions?: CollapsibleProductChangeAction[] | null
  }[]) {
    const update = collapseProductChangeActions(change.actions ?? []).find(
      (a) =>
        a.action === ProductChangeActionType.UPDATE &&
        a.details?.field === field
    )
    if (update) {
      requested.set(change.product_id, update.details?.value)
    }
  }

  const byId = new Map(
    (products as LinkedProduct[]).map((product) => [product.id, product])
  )
  const isPublished = (id: string) => {
    const status = byId.get(id)?.status
    return !!status && !isUnpublishedProductStatus(status)
  }
  const linkOf = (id: string): string[] | string | null => {
    const product = byId.get(id)
    const live =
      field === "categories"
        ? categoryIds(product?.categories)
        : product?.collection_id ?? null
    if (!isPublished(id) || !requested.has(id)) {
      return live
    }
    const value = requested.get(id)
    return field === "categories"
      ? categoryIds(value)
      : (value as string | null) ?? null
  }
  const isLinked = (id: string) => {
    const link = linkOf(id)
    return Array.isArray(link) ? link.includes(targetId) : link === targetId
  }

  const toAdd = add.filter((id) => !isLinked(id))
  const toRemove = remove.filter((id) => isLinked(id))

  await ensureSellerOwnsProduct(scope, sellerId, [
    ...add.filter((id) => !isLinked(id) || !isPublished(id)),
    ...remove,
  ])

  const direct = {
    add: toAdd.filter((id) => !isPublished(id)),
    remove: toRemove.filter((id) => !isPublished(id)),
  }
  if (direct.add.length || direct.remove.length) {
    await applyDirect(direct)
  }

  const mayLink = await getProductIdsSellerMayLink(
    scope,
    sellerId,
    ids.filter(isPublished)
  )
  const inPlace = ids.filter(
    (id) =>
      mayLink.has(id) && !toAdd.includes(id) && !toRemove.includes(id)
  )

  const changes: ProductChangeDTO[] = []
  for (const id of new Set([
    ...[...toAdd, ...toRemove].filter(isPublished),
    ...inPlace,
  ])) {
    const link = linkOf(id)
    const settling = inPlace.includes(id)
    const removing = toRemove.includes(id)
    // Added back to a category it is live in, the product keeps all its live
    // categories, which takes the queued move back.
    const live = categoryIds(byId.get(id)?.categories)
    const added = live.includes(targetId) ? live : [targetId]
    const update =
      field === "categories"
        ? {
            categories: (toAdd.includes(id) ? added : (link as string[]))
              .filter((categoryId) => !removing || categoryId !== targetId)
              .map((categoryId) => ({ id: categoryId })),
          }
        : {
            collection_id: settling
              ? (link as string | null)
              : removing
                ? null
                : targetId,
          }

    const { result } = await productEditUpdateProductWorkflow(scope).run({
      input: { product_id: id, created_by: sellerId, update },
    })
    // A link that was in place and still is leaves no request to report.
    if (!settling || result.status !== ProductChangeStatus.CANCELED) {
      changes.push(result)
    }
  }

  return changes
}
