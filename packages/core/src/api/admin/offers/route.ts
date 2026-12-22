import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, useCache } from "@medusajs/framework/utils"

import { AdminGetOffersParamsType } from "./validators"

const ROW_RELATION = /^(product|seller)\./

/**
 * A grouped row of a store that has only drafts carries its newest draft's id.
 * The offer's product and store are links stored per offer, so such a row has
 * neither: they are read from the draft.
 */
const nameDraftRows = async (
  scope: MedusaContainer,
  rows: Record<string, unknown>[],
  fields: string[]
) => {
  const relations = fields.filter((field) => ROW_RELATION.test(field))
  const bare = rows.filter((row) => !row.product && !row.seller)
  if (!relations.length || !bare.length) {
    return
  }
  const { data: drafts } = await scope
    .resolve(ContainerRegistrationKeys.QUERY)
    .graph({
      entity: "offer_draft",
      fields: ["id", ...relations.map((field) => `draft_${field}`)],
      filters: { id: bare.map((row) => row.id as string) },
    })
  const draftById = new Map(drafts.map((draft) => [draft.id, draft]))
  for (const row of bare) {
    const draft = draftById.get(row.id as string)
    if (draft?.draft_product) {
      row.product = draft.draft_product
    }
    if (draft?.draft_seller) {
      row.seller = draft.draft_seller
    }
  }
}

export const GET = async (
  req: AuthenticatedMedusaRequest<AdminGetOffersParamsType>,
  res: MedusaResponse
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  const filters = req.filterableFields
  const withDeleted = req.queryConfig.withDeleted || "deleted_at" in filters

  const list = async () => {
    const page = await query.graph({
      entity: "offer",
      fields: req.queryConfig.fields,
      filters,
      pagination: req.queryConfig.pagination,
      withDeleted,
    })
    if (filters.group_by_seller) {
      await nameDraftRows(req.scope, page.data, req.queryConfig.fields)
    }
    return page
  }

  // The grouped table counts one row per seller and product, a scan of every
  // offer; a page is held for a minute, and any offer write clears it.
  const { data: offers, metadata } = filters.group_by_seller
    ? await useCache(list, {
        enable: true,
        key: ["mercur:admin-offers", filters, req.queryConfig.fields, req.queryConfig.pagination, withDeleted],
        tags: ["Offer:list:*"],
        ttl: 60,
        container: req.scope,
      })
    : await list()

  res.json({
    offers,
    count: metadata?.count ?? 0,
    offset: metadata?.skip ?? 0,
    limit: metadata?.take ?? 0,
  })
}
