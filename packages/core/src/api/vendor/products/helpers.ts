import {
  ContainerRegistrationKeys,
  MedusaError,
  promiseAll,
} from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ProductChangeActionType, ProductStatus } from "@mercurjs/types"

export const getSellerOwnedProductIds = async (
  scope: MedusaContainer,
<<<<<<< HEAD
  sellerId: string,
  productIds?: string[]
=======
  sellerId: string | string[]
>>>>>>> origin/dfactories/2.3.1
): Promise<string[]> => {
  if (productIds && !productIds.length) {
    return []
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data: actions } = await query.graph({
    entity: "product_change_action",
    fields: ["product_id"],
    filters: {
      action: ProductChangeActionType.PRODUCT_ADD,
      product_change: { created_by: sellerId },
      ...(productIds ? { product_id: productIds } : {}),
    },
  })

  return actions.map((action) => action.product_id)
}

/**
 * A store's products as the operator sees them: the ones it created and the
 * ones an operator made for it (`product_seller`). The link alone misses
 * everything the store made itself.
 */
export const getSellerProductIds = async (
  scope: MedusaContainer,
  sellerId: string | string[]
): Promise<string[]> => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const [owned, { data: links }] = await promiseAll([
    getSellerOwnedProductIds(scope, sellerId),
    query.graph({
      entity: "product_seller",
      fields: ["product_id"],
      filters: { seller_id: sellerId },
    }),
  ])

  const allowlisted = (links as { product_id?: string | null }[]).map(
    (link) => link.product_id
  )
  return Array.from(
    new Set([...owned, ...allowlisted].filter((id): id is string => !!id))
  )
}

/**
 * The subset of `productIds` some STORE created — its `PRODUCT_ADD` change was
 * filed by a seller id. The rest were made by an operator (an admin user id on
 * the change) or by a script that filed no change at all.
 */
export const getProductIdsCreatedBySellers = async (
  scope: MedusaContainer,
  productIds: string[]
): Promise<Set<string>> => {
  if (!productIds.length) {
    return new Set()
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data: actions } = await query.graph({
    entity: "product_change_action",
    fields: ["product_id", "product_change.created_by"],
    filters: {
      action: ProductChangeActionType.PRODUCT_ADD,
      product_id: productIds,
    },
  })

  const rows = actions as {
    product_id?: string | null
    product_change?: { created_by?: string | null } | null
  }[]
  const creators = Array.from(
    new Set(
      rows
        .map((row) => row.product_change?.created_by)
        .filter((id): id is string => !!id)
    )
  )
  if (!creators.length) {
    return new Set()
  }

  const { data: sellers } = await query.graph({
    entity: "seller",
    fields: ["id"],
    filters: { id: creators },
  })
  const sellerIds = new Set((sellers as { id: string }[]).map((s) => s.id))

  return new Set(
    rows
      .filter(
        (row) =>
          !!row.product_id &&
          sellerIds.has(row.product_change?.created_by ?? "")
      )
      .map((row) => row.product_id as string)
  )
}

/**
 * Products whose unpublished life this seller sees: the ones it created
 * (attribution), and the ones an operator created FOR it — an admin
 * `POST /admin/products` with `seller_ids` names the store in `product_seller`
 * while the attribution is the admin's own user id.
 *
 * Only the second half is new. Without it the supplier importer, which signs in
 * as an admin and creates a producer's catalogue as drafts for that store, left
 * every one of them invisible to the store it was made for: the admin saw them,
 * the producer saw an empty list (reported from production, 2026-10-04). The
 * caller still narrows the result to {@link CREATOR_VISIBLE_STATUSES}; once
 * published, every store sees the product.
 *
 * An assignment never reaches a product ANOTHER store created. An unpublished
 * product is edited and deleted directly, so an operator assigning store B to
 * store A's product (which then went back to draft, or was rejected) would
 * otherwise hand B the power to rewrite or delete A's submission.
 */
export const getSellerUnpublishedProductIds = async (
  scope: MedusaContainer,
  sellerId: string
): Promise<string[]> => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const [owned, { data: links }] = await promiseAll([
    getSellerOwnedProductIds(scope, sellerId),
    query.graph({
      entity: "product_seller",
      fields: ["product_id"],
      filters: { seller_id: sellerId },
    }),
  ])

  const assigned = Array.from(
    new Set(
      (links as { product_id?: string | null }[])
        .map((link) => link.product_id)
        .filter((id): id is string => !!id)
    )
  )
  const storeMade = await getProductIdsCreatedBySellers(scope, assigned)

  const ids = new Set<string>(owned)
  for (const id of assigned) {
    if (!storeMade.has(id)) {
      ids.add(id)
    }
  }
  return Array.from(ids)
}

const productNotFound = (productId: string) =>
  new MedusaError(
    MedusaError.Types.NOT_FOUND,
    `Product with id ${productId} was not found`
  )

/**
<<<<<<< HEAD
 * Product ids that are restricted (have at least one `product_seller` row) but
 * NOT assigned to this seller — i.e. restricted to other sellers, so they must
 * be hidden from this seller's product list. Pass `productIds` to scope the
 * check to a known set; without it only the rows of other sellers are read.
=======
 * Refuses, as not found, every product in `productIds` this seller may not
 * link to a category, collection or sales channel. A store changes the
 * products it made, and the ones an operator made for it alone (assisted
 * onboarding). A sales-channel link is written at once; a category or
 * collection link on a published product is filed for review (see
 * `changeProductLinks`). Every store may offer on a published product, but a product
 * another store made, or one an operator assigned to several stores or to
 * none, is changed by its maker and the operator only (owner's decision,
 * 2026-11-23).
>>>>>>> origin/dfactories/2.3.1
 */
export const ensureSellerOwnsProduct = async (
  scope: MedusaContainer,
  sellerId: string,
<<<<<<< HEAD
  productIds?: string[]
): Promise<string[]> => {
  if (productIds && !productIds.length) {
    return []
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const productScope = productIds ? { product_id: productIds } : {}

  const [{ data: otherSellerLinks }, { data: ownLinks }] = await promiseAll([
    query.graph({
      entity: "product_seller",
      fields: ["product_id"],
      filters: { seller_id: { $ne: sellerId }, ...productScope },
    }),
    query.graph({
      entity: "product_seller",
      fields: ["product_id"],
      filters: { seller_id: sellerId, ...productScope },
    }),
  ])

  const assigned = new Set(
    (ownLinks as { product_id: string | null }[]).map((link) => link.product_id)
  )
  const restricted = new Set<string>()
  for (const link of otherSellerLinks as { product_id: string | null }[]) {
    if (link.product_id && !assigned.has(link.product_id)) {
      restricted.add(link.product_id)
    }
  }

  return Array.from(restricted)
}

/**
 * The subset of `productIds` this seller may change (owner's decision 13,
 * 2026-11-23): the products it made, and an operator-made product the operator
 * assigned to it alone (assisted onboarding). `product_seller` is the selling
 * allowlist, so a store the operator added to another store's product only
 * offers on it, and an operator-made product shared by several stores, or by
 * all (no allowlist), is the operator's alone to change.
 */
export const getProductIdsChangeableBySeller = async (
=======
  productIds: string[]
): Promise<void> => {
  const linkable = await getProductIdsSellerMayLink(scope, sellerId, productIds)
  const missingProductId = productIds.find((id) => !linkable.has(id))
  if (missingProductId) {
    throw productNotFound(missingProductId)
  }
}

/**
 * The subset of `productIds` this seller may link to a category, collection
 * or sales channel: the rule {@link ensureSellerOwnsProduct} enforces.
 */
export const getProductIdsSellerMayLink = async (
>>>>>>> origin/dfactories/2.3.1
  scope: MedusaContainer,
  sellerId: string,
  productIds: string[]
): Promise<Set<string>> => {
  if (!productIds.length) {
    return new Set()
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

<<<<<<< HEAD
  const [made, storeMade, { data: links }] = await promiseAll([
    getSellerOwnedProductIds(scope, sellerId, productIds),
    getProductIdsCreatedBySellers(scope, productIds),
=======
  const [{ data: links }, { data: authored }, storeMade] = await promiseAll([
>>>>>>> origin/dfactories/2.3.1
    query.graph({
      entity: "product_seller",
      fields: ["product_id", "seller_id"],
      filters: { product_id: productIds },
<<<<<<< HEAD
=======
    }),
    query.graph({
      entity: "product_change_action",
      fields: ["product_id"],
      filters: {
        action: ProductChangeActionType.PRODUCT_ADD,
        product_id: productIds,
        product_change: { created_by: sellerId },
      },
>>>>>>> origin/dfactories/2.3.1
    }),
    getProductIdsCreatedBySellers(scope, productIds),
  ])

<<<<<<< HEAD
=======
  const made = new Set(
    (authored as { product_id?: string | null }[]).map((row) => row.product_id)
  )
>>>>>>> origin/dfactories/2.3.1
  const allowlists = new Map<string, Set<string>>()
  for (const link of links as {
    product_id?: string | null
    seller_id?: string | null
  }[]) {
<<<<<<< HEAD
    if (link.product_id && link.seller_id) {
      const sellers = allowlists.get(link.product_id) ?? new Set<string>()
      sellers.add(link.seller_id)
      allowlists.set(link.product_id, sellers)
=======
    if (!link.product_id || !link.seller_id) {
      continue
>>>>>>> origin/dfactories/2.3.1
    }
    const sellers = allowlists.get(link.product_id) ?? new Set<string>()
    sellers.add(link.seller_id)
    allowlists.set(link.product_id, sellers)
  }
<<<<<<< HEAD

  const changeable = new Set(made)
  for (const id of productIds) {
    const allowlist = allowlists.get(id)
    if (!storeMade.has(id) && allowlist?.size === 1 && allowlist.has(sellerId)) {
      changeable.add(id)
    }
  }
  return changeable
}
=======
>>>>>>> origin/dfactories/2.3.1

  return new Set(
    productIds.filter((id) => {
      if (made.has(id)) {
        return true
      }
      const allowlist = allowlists.get(id)
      return (
        !storeMade.has(id) && allowlist?.size === 1 && allowlist.has(sellerId)
      )
    })
  )
<<<<<<< HEAD

/**
 * Refuses a write to a product the seller may not change
 * ({@link getProductIdsChangeableBySeller}) with the same 404 as a product it
 * cannot see.
 */
export const ensureSellerCanChangeProducts = async (
  scope: MedusaContainer,
  sellerId: string,
  productIds: string[]
): Promise<void> => {
  const changeable = await getProductIdsChangeableBySeller(
    scope,
    sellerId,
    productIds
  )
  const refused = productIds.find((id) => !changeable.has(id))

  if (refused) {
    throw productNotFound(refused)
  }
}

/**
 * Sets `is_editable` on each product: whether this seller may change it. The
 * vendor panel turns a product's actions off where it is false.
 */
export const annotateEditableProducts = async (
  scope: MedusaContainer,
  sellerId: string,
  products: { id: string; is_editable?: boolean }[]
): Promise<void> => {
  const changeable = await getProductIdsChangeableBySeller(
    scope,
    sellerId,
    products.map((product) => product.id)
  )
  for (const product of products) {
    product.is_editable = changeable.has(product.id)
  }
=======
>>>>>>> origin/dfactories/2.3.1
}

/**
 * The statuses in which creator attribution — or an operator's assignment —
 * decides who sees a product.
 *
 * Attribution exists so a seller sees its own not-yet-published submissions;
 * it carries no rights once the product is published, when every store sees
 * it and may offer on it (upstream #1552). `rejected` stays with its creator
 * here, unlike upstream, because a rejected product is edited and resubmitted.
 * See {@link getSellerUnpublishedProductIds} for who counts as its seller.
 */
export const CREATOR_VISIBLE_STATUSES: ProductStatus[] = [
  ProductStatus.DRAFT,
  ProductStatus.PROPOSED,
  ProductStatus.REJECTED,
]

/**
 * The subset of `productIds` a seller may reach — exactly what
 * `GET /vendor/products` lists to it: its own unpublished submissions and the
 * unpublished products an operator created for it, plus every published
 * product (owner's rule, 2026-12-14). Reading and offering follow it, so they
 * never disagree with the list.
 *
 * `toChange` is the rule for filing a change: a published product an operator
 * made for other stores (`product_seller`) stays theirs and the operator's to
 * change, as before the rule. Every store may still offer on it.
 */
export const getProductIdsAccessibleToSeller = async (
  scope: MedusaContainer,
  sellerId: string,
  productIds: string[],
  { toChange = false }: { toChange?: boolean } = {}
): Promise<Set<string>> => {
  const accessible = new Set<string>()
  if (!productIds.length) {
    return accessible
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const [{ data: products }, { data: links }, { data: authored }] =
    await promiseAll([
      query.graph({
        entity: "product",
        fields: ["id", "status"],
        filters: { id: productIds },
      }),
      query.graph({
        entity: "product_seller",
        fields: ["product_id", "seller_id"],
        filters: { product_id: productIds },
      }),
      query.graph({
        entity: "product_change_action",
        fields: ["product_id"],
        filters: {
          action: ProductChangeActionType.PRODUCT_ADD,
          product_id: productIds,
          product_change: { created_by: sellerId },
        },
      }),
    ])

  const createdBySeller = new Set(
    (authored as { product_id?: string | null }[])
      .map((row) => row.product_id)
      .filter((id): id is string => !!id)
  )

  const allowlists = new Map<string, Set<string>>()
  for (const link of links as {
    product_id?: string | null
    seller_id?: string | null
  }[]) {
    if (!link.product_id || !link.seller_id) {
      continue
    }
    const sellers = allowlists.get(link.product_id) ?? new Set<string>()
    sellers.add(link.seller_id)
    allowlists.set(link.product_id, sellers)
  }

  // Unpublished products assigned to this seller that it did not create: the
  // assignment reaches them only when no store made them (see
  // getSellerUnpublishedProductIds).
  const assignedUnpublished = (products as { id: string; status: string }[])
    .filter(
      (p) =>
        p.status !== ProductStatus.PUBLISHED &&
        !createdBySeller.has(p.id) &&
        !!allowlists.get(p.id)?.has(sellerId)
    )
    .map((p) => p.id)
  const storeMade = await getProductIdsCreatedBySellers(
    scope,
    assignedUnpublished
  )

  for (const product of products as { id: string; status: string }[]) {
    if (product.status === ProductStatus.PUBLISHED) {
      const madeFor = allowlists.get(product.id)
      if (!toChange || !madeFor || madeFor.has(sellerId)) {
        accessible.add(product.id)
      }
      continue
    }

    const madeForSeller =
      !!allowlists.get(product.id)?.has(sellerId) && !storeMade.has(product.id)
    if (
      (createdBySeller.has(product.id) || madeForSeller) &&
      CREATOR_VISIBLE_STATUSES.includes(product.status as ProductStatus)
    ) {
      accessible.add(product.id)
    }
  }

  return accessible
}

/**
 * Sets `is_editable` on each product: whether this seller may file a change
 * to it, the rule the product's write routes apply (`toChange` above). Sets
 * `is_linkable`: whether it may add the product to, or take it out of, a
 * category or collection, the rule the link routes apply
 * ({@link ensureSellerOwnsProduct}). The two differ: any store may ask to
 * change a product another store made, but only its maker links it. The
 * vendor panel turns the product's actions off where they are false.
 */
export const annotateEditableProducts = async (
  scope: MedusaContainer,
  sellerId: string,
  products: { id: string; is_editable?: boolean; is_linkable?: boolean }[]
): Promise<void> => {
  const ids = products.map((product) => product.id)
  const [changeable, linkable] = await promiseAll([
    getProductIdsAccessibleToSeller(scope, sellerId, ids, { toChange: true }),
    getProductIdsSellerMayLink(scope, sellerId, ids),
  ])
  for (const product of products) {
    product.is_editable = changeable.has(product.id)
    product.is_linkable = linkable.has(product.id)
  }
}

/**
 * Which product a seller may reach under `/vendor/products/:id` — to read it,
 * or with `toChange` to file a change against it. See
 * {@link getProductIdsAccessibleToSeller}; everything else answers 404.
 *
 * Reaching a published master product it did not create lets a seller REQUEST
 * a change (the shared catalog is edited that way, and the request waits for
 * an operator), unless an operator made it for other stores. What it can
 * never reach is another store's unpublished product: those are the ones
 * edited and deleted directly, and the routes used to accept any id — one
 * store could delete another's draft.
 */
export const ensureSellerCanAccessProduct = async (
  scope: MedusaContainer,
  sellerId: string,
  productId: string,
  options?: { toChange?: boolean }
): Promise<void> => {
  const accessible = await getProductIdsAccessibleToSeller(
    scope,
    sellerId,
    [productId],
    options
  )

  if (!accessible.has(productId)) {
    throw productNotFound(productId)
  }
}

/**
 * A seller may open an offer only on a variant of a product it can reach:
 * any published product, or an unpublished one of its own.
 *
 * Until this check the offer routes took any `variant_id`, so a store could
 * sell on another store's unpublished draft. A variant that does not exist and
 * a variant the seller may not see answer the same 404, so the check reveals
 * nothing about either.
 */
export const ensureSellerCanOfferOnVariants = async (
  scope: MedusaContainer,
  sellerId: string,
  variantIds: string[]
): Promise<void> => {
  const ids = Array.from(new Set(variantIds.filter(Boolean)))
  if (!ids.length) {
    return
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: variants } = await query.graph({
    entity: "product_variant",
    fields: ["id", "product_id"],
    filters: { id: ids },
  })

  const productIdByVariant = new Map(
    (variants as { id: string; product_id?: string | null }[]).map((v) => [
      v.id,
      v.product_id ?? null,
    ])
  )

  const accessible = await getProductIdsAccessibleToSeller(
    scope,
    sellerId,
    Array.from(
      new Set(
        Array.from(productIdByVariant.values()).filter(
          (id): id is string => !!id
        )
      )
    )
  )

  const refused = ids.find((id) => {
    const productId = productIdByVariant.get(id)
    return !productId || !accessible.has(productId)
  })

  if (refused) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Product variant with id ${refused} was not found`
    )
  }
}

type ChangeRequestCandidate = {
  id: string
  product_id: string
  message: string | null
  requested_at: string | Date
}

/**
 * Attaches the operator's open change request to each product. A request
 * stays open while it is the most recent change on the product: the next
 * change, whoever writes it, closes it.
 */
export const enrichProductChangeRequests = async (
  scope: MedusaContainer,
  products: Array<{ id: string; change_request?: unknown }>
): Promise<void> => {
  for (const product of products) {
    product.change_request = null
  }
  if (!products.length) {
    return
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const productIds = products.map((product) => product.id)

  const { data: requestActions } = await query.graph({
    entity: "product_change_action",
    fields: [
      "product_id",
      "product_change.id",
      "product_change.external_note",
      "product_change.created_at",
    ],
    filters: {
      action: ProductChangeActionType.CHANGE_REQUESTED,
      product_id: productIds,
    },
  })

  const candidates = new Map<string, ChangeRequestCandidate>()
  for (const action of requestActions as Array<{
    product_id: string
    product_change?: {
      id: string
      external_note: string | null
      created_at: string | Date
    } | null
  }>) {
    const change = action.product_change
    if (!change) {
      continue
    }
    const current = candidates.get(action.product_id)
    if (
      !current ||
      new Date(change.created_at) > new Date(current.requested_at)
    ) {
      candidates.set(action.product_id, {
        id: change.id,
        product_id: action.product_id,
        message: change.external_note,
        requested_at: change.created_at,
      })
    }
  }

  if (!candidates.size) {
    return
  }

  const earliest = Array.from(candidates.values()).reduce(
    (min, c) => (new Date(c.requested_at) < min ? new Date(c.requested_at) : min),
    new Date(8640000000000000)
  )

  const { data: laterChanges } = await query.graph({
    entity: "product_change",
    fields: ["product_id", "created_at"],
    filters: {
      product_id: Array.from(candidates.keys()),
      created_at: { $gt: earliest },
    },
  })

  for (const change of laterChanges as Array<{
    product_id: string
    created_at: string | Date
  }>) {
    const candidate = candidates.get(change.product_id)
    if (
      candidate &&
      new Date(change.created_at) > new Date(candidate.requested_at)
    ) {
      candidates.delete(change.product_id)
    }
  }

  for (const product of products) {
    const candidate = candidates.get(product.id)
    if (candidate) {
      product.change_request = {
        id: candidate.id,
        message: candidate.message,
        requested_at: candidate.requested_at,
      }
    }
  }
}
