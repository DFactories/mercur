import { ExecArgs, Logger } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

type PgConnection = {
  transaction: <T>(
    work: (trx: {
      raw: <R>(sql: string) => Promise<{ rows: R[] }>
    }) => Promise<T>
  ) => Promise<T>
}

// Vendor pricing only offers the currencies of the regions a seller is
// assigned to. Sellers created before `region_seller` existed have none, so
// their price grid is empty and a save drops every price. Link each of them to
// the regions that use the seller's own currency; sellers that already have a
// region keep what an operator chose.
export default async function backfillSellerRegions({ container }: ExecArgs) {
  const knex = container.resolve<PgConnection>(
    ContainerRegistrationKeys.PG_CONNECTION
  )
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)

  const { linked, unmatched } = await knex.transaction(async (trx) => {
    const inserted = await trx.raw<{ seller_id: string }>(
      `INSERT INTO "region_seller" (id, region_id, seller_id, created_at, updated_at)
       SELECT 'link_' || replace(gen_random_uuid()::text, '-', ''),
              r.id, s.id, now(), now()
       FROM "seller" s
       JOIN "region" r
         ON lower(r.currency_code) = lower(s.currency_code)
        AND r.deleted_at IS NULL
       WHERE s.deleted_at IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM "region_seller" l
           WHERE l.seller_id = s.id AND l.deleted_at IS NULL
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
      `backfill-seller-regions: ${unmatched.length} seller(s) have no region in their currency and cannot price offers until one is assigned: ${unmatched
        .map((seller) => `${seller.id} (${seller.currency_code})`)
        .join(", ")}`
    )
  }
}
