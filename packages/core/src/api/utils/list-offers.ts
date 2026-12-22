import {
  ContainerRegistrationKeys,
  isPresent,
  promiseAll,
} from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ProductStatus } from "@mercurjs/types"

import {
  type IndexedShape,
  type Pagination,
  isIndexable,
  isIndexEngineEnabled,
  isOrderIndexable,
  withClause,
} from "./index-engine"
import {
  isSellerVisibleInStore,
  resolveVisibleSellerIds,
  storeSellerVisibilityFilter,
} from "./sellers"

// `q` is left out on purpose, see INDEXED_PRODUCT in list-products.ts.
const INDEXED_OFFER: IndexedShape = {
  id: true,
  seller_id: true,
  product_id: true,
  variant_id: true,
  sku: true,
  condition_id: true,
  created_at: true,
  updated_at: true,
  seller: { id: true, status: true, closed_from: true, closed_to: true },
  product: { id: true, status: true },
}

// query.graph cannot filter on linked-module fields, hence one shape per engine.
export type OfferVisibility = {
  index: Record<string, unknown>
  graph: (filters: Record<string, unknown>) => Promise<Record<string, unknown>>
}

export const getStoreOfferVisibility = (
  scope: MedusaContainer
): OfferVisibility => ({
  index: {
    seller: storeSellerVisibilityFilter(),
    product: { status: ProductStatus.PUBLISHED },
  },
  graph: async (filters) => {
    const query = scope.resolve(ContainerRegistrationKeys.QUERY)
    const requestedProductIds = filters.product_id as
      | string
      | string[]
      | undefined

    const [sellerIds, { data: products }] = await Promise.all([
      resolveVisibleSellerIds(scope),
      query.graph({
        entity: "product",
        fields: ["id"],
        filters: {
          status: ProductStatus.PUBLISHED,
          ...(requestedProductIds ? { id: requestedProductIds } : {}),
        },
      }),
    ])

    return {
      seller_id: sellerIds,
      product_id: products.map((product: { id: string }) => product.id),
    }
  },
})

type ListOffersInput = {
  fields: string[]
  filters?: Record<string, unknown>
  visibility?: OfferVisibility
  pagination?: Pagination
}

type ListOffersResult<T> = {
  offers: T[]
  count: number
  estimate_count?: number
  offset: number
  limit: number
}

export const listOffers = async <T = Record<string, unknown>>(
  scope: MedusaContainer,
  { fields, filters = {}, visibility, pagination }: ListOffersInput
): Promise<ListOffersResult<T>> => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const indexFilters = withClause(
    Object.fromEntries(
      Object.entries(filters).filter(([, value]) => value !== undefined)
    ),
    visibility?.index
  )

  const toGraphFilters = async () =>
    withClause(
      filters,
      visibility ? await visibility.graph(filters) : undefined
    )

  // A product page asks for one product's offers. That is a btree lookup on
  // offer.product_id in the graph, while the index answers it with a DISTINCT
  // over cat_offer joined through the seller and product pivots, which costs
  // hundreds of milliseconds on a 500k-offer catalog. The index stays for
  // unscoped listings, where its filters and pagination earn their keep.
  const keyedByProduct = isPresent(filters.product_id)

  if (
    !keyedByProduct &&
    isIndexEngineEnabled(scope) &&
    isIndexable(indexFilters, INDEXED_OFFER) &&
    isOrderIndexable(pagination?.order, INDEXED_OFFER)
  ) {
    // The index only reports the planner's estimate, 1 for a catalogue of 276
    // offers: a client that pages by `count` stopped at the second page.
    const [{ data, metadata }, { metadata: counted }] = await promiseAll([
      query.index({
        entity: "offer",
        fields,
        filters: indexFilters,
        pagination,
      }),
      toGraphFilters().then((graphFilters) =>
        query.graph({
          entity: "offer",
          fields: ["id"],
          filters: graphFilters,
          pagination: { skip: 0, take: 1 },
        })
      ),
    ])

    const skip = metadata?.skip ?? pagination?.skip ?? 0
    const take = metadata?.take ?? pagination?.take

    return {
      offers: data as T[],
      count: counted?.count ?? 0,
      estimate_count: metadata?.estimate_count ?? 0,
      offset: skip,
      limit: take ?? data.length,
    }
  }

  const { data, metadata } = await query.graph({
    entity: "offer",
    fields,
    filters: await toGraphFilters(),
    pagination,
  })

  return {
    offers: data as T[],
    count: metadata?.count ?? 0,
    offset: metadata?.skip ?? 0,
    limit: metadata?.take ?? 0,
  }
}

type VisibilityOffer = {
  seller?: Parameters<typeof isSellerVisibleInStore>[0] | null
  product?: { status?: string | null } | null
}

// Read from the database, not the index: the index syncs asynchronously and
// must not decide a 404.
export const isOfferVisibleInStore = (offer: VisibilityOffer) =>
  !!offer.seller &&
  isSellerVisibleInStore(offer.seller) &&
  offer.product?.status === ProductStatus.PUBLISHED
