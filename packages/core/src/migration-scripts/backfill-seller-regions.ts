import { MedusaModule } from "@medusajs/framework/modules-sdk"
import { ExecArgs, Logger } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  composeTableName,
  compressName,
} from "@medusajs/framework/utils"
import OfferPriceLink from "../links/offer-price-link"

type PgConnection = {
  transaction: <T>(
    work: (trx: {
      raw: <R>(sql: string) => Promise<{ rows: R[] }>
    }) => Promise<T>
  ) => Promise<T>
}

// Same derivation as repoint-inventory-item-sellers: the link sets no table
// name, so @medusajs/link-modules generates one.
const resolveOfferPriceTableName = () => {
  const config = MedusaModule.getJoinerConfig(OfferPriceLink.serviceName)
  const [primary, foreign] = config?.relationships ?? []

  if (!primary || !foreign) {
    throw new Error(`Link ${OfferPriceLink.serviceName} is not loaded`)
  }

  return compressName(
    config.databaseConfig?.tableName ??
      composeTableName(
        primary.serviceName,
        primary.foreignKey,
        foreign.serviceName,
        foreign.foreignKey
      ).toLowerCase()
  )
}

// Vendor pricing only offers the currencies of the regions a seller is
// assigned to. Sellers created before `region_seller` existed have none, so
// their price grid is empty and a save drops every price. Link each of them to
// the regions of its own currency and of every currency its offers are
// already priced in, so no existing price falls outside the grid; sellers that
// already have a region keep what an operator chose.
export default async function backfillSellerRegions({ container }: ExecArgs) {
  const knex = container.resolve<PgConnection>(
    ContainerRegistrationKeys.PG_CONNECTION
  )
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  const offerPriceTable = resolveOfferPriceTableName()

  const { linked, unmatched } = await knex.transaction(async (trx) => {
    const inserted = await trx.raw<{ seller_id: string }>(
      `WITH seller_currency AS (
         SELECT s.id AS seller_id, lower(s.currency_code) AS currency_code
         FROM "seller" s
         WHERE s.deleted_at IS NULL
         UNION
         SELECT o.seller_id, lower(p.currency_code)
         FROM "offer" o
         JOIN "${offerPriceTable}" op ON op.offer_id = o.id AND op.deleted_at IS NULL
         JOIN "price" p ON p.id = op.price_id AND p.deleted_at IS NULL
         JOIN "seller" s ON s.id = o.seller_id AND s.deleted_at IS NULL
         WHERE o.deleted_at IS NULL
       )
       INSERT INTO "region_seller" (id, region_id, seller_id, created_at, updated_at)
       SELECT 'link_' || replace(gen_random_uuid()::text, '-', ''),
              r.id, sc.seller_id, now(), now()
       FROM seller_currency sc
       JOIN "region" r
         ON lower(r.currency_code) = sc.currency_code
        AND r.deleted_at IS NULL
       WHERE NOT EXISTS (
         SELECT 1 FROM "region_seller" l
         WHERE l.seller_id = sc.seller_id AND l.deleted_at IS NULL
       )
       ON CONFLICT (region_id, seller_id)
       DO UPDATE SET deleted_at = NULL, updated_at = now()
       RETURNING seller_id`
    )

    const missing = await trx.raw<{ id: string; currency_code: string }>(
      `SELECT s.id, s.currency_code
       FROM "seller" s
       WHERE s.deleted_at IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM "region_seller" l
           WHERE l.seller_id = s.id AND l.deleted_at IS NULL
         )
       ORDER BY s.id`
    )

    return {
      linked: new Set(inserted.rows.map((row) => row.seller_id)).size,
      unmatched: missing.rows,
    }
  })

  logger.info(`backfill-seller-regions: linked ${linked} seller(s) to regions`)

  if (unmatched.length) {
    logger.warn(
      `backfill-seller-regions: ${unmatched.length} seller(s) have no region in any currency they use and cannot price offers until one is assigned: ${unmatched
        .map((seller) => `${seller.id} (${seller.currency_code})`)
        .join(", ")}`
    )
  }
}
