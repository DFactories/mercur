import { MedusaModule } from "@medusajs/framework/modules-sdk"
import { ExecArgs, Logger } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  composeTableName,
  compressName,
} from "@medusajs/framework/utils"
import OrderPayoutLink from "../links/order-payout-link"
import { LegacyPayoutMetadata } from "../workflows/payout/utils/payout-amounts"

type PgConnection = {
  transaction: <T>(
    work: (trx: {
      raw: <R>(sql: string) => Promise<{ rows: R[] }>
    }) => Promise<T>
  ) => Promise<T>
}

const UNATTRIBUTED_LOG_LIMIT = 50

// Same derivation as repoint-inventory-item-sellers: the link sets no table
// name, so @medusajs/link-modules generates one.
const resolveLinkTableName = () => {
  const config = MedusaModule.getJoinerConfig(OrderPayoutLink.serviceName)
  const [primary, foreign] = config?.relationships ?? []

  if (!primary || !foreign) {
    throw new Error(`Link ${OrderPayoutLink.serviceName} is not loaded`)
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

// `createOrderPayoutsWorkflow` finds an order's payout by `payout.order_id` and
// creates a new one when it finds none, or when the one it finds failed or is
// on hold. Payouts created before the column existed got it only from Stripe
// transfer data, and then on the oldest row, which can be a failed attempt
// next to a paid retry. Give each order's `order_id` to its most settled
// payout, read from the order link as well as the payout data, so an order
// paid before the upgrade is never paid again.
export default async function backfillPayoutOrders({ container }: ExecArgs) {
  const knex = container.resolve<PgConnection>(
    ContainerRegistrationKeys.PG_CONNECTION
  )
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  const linkTable = resolveLinkTableName()

  const { moved, duplicated, unattributed } = await knex.transaction(async (trx) => {
    await trx.raw(
      `CREATE TEMP TABLE "payout_order_holder" ON COMMIT DROP AS
       WITH linked AS (
         SELECT l.payout_id, min(l.order_id) AS order_id
         FROM "${linkTable}" l
         WHERE l.deleted_at IS NULL
         GROUP BY l.payout_id
         HAVING count(DISTINCT l.order_id) = 1
       ),
       candidate AS (
         SELECT p.id, p.status, p.created_at, p.order_id AS current_order_id,
                coalesce(
                  p.order_id,
                  linked.order_id,
                  (SELECT o.id FROM "order" o
                   WHERE o.id = coalesce(
                     p.data->>'order_id',
                     p.data->>'transfer_group',
                     p.data->'metadata'->>'order_id'
                   ))
                ) AS order_id
         FROM "payout" p
         LEFT JOIN linked ON linked.payout_id = p.id
         WHERE p.deleted_at IS NULL
       )
       SELECT id, current_order_id, order_id,
              row_number() OVER (
                PARTITION BY order_id
                ORDER BY CASE status
                  WHEN 'paid' THEN 0
                  WHEN 'processing' THEN 1
                  WHEN 'pending' THEN 2
                  WHEN 'on_hold' THEN 3
                  WHEN 'failed' THEN 4
                  ELSE 5
                END, created_at, id
              ) AS position
       FROM candidate
       WHERE order_id IS NOT NULL`
    )

    const cleared = await trx.raw<{ id: string }>(
      `UPDATE "payout" p
       SET order_id = NULL, updated_at = now()
       FROM "payout_order_holder" h
       WHERE h.id = p.id AND h.position > 1 AND p.order_id IS NOT NULL
       RETURNING p.id`
    )

    const duplicates = await trx.raw<{ id: string }>(
      `UPDATE "payout" p
       SET metadata = coalesce(p.metadata, '{}'::jsonb)
             || jsonb_build_object('${LegacyPayoutMetadata.DUPLICATE_OF}', h.order_id),
           updated_at = now()
       FROM "payout_order_holder" h
       WHERE h.id = p.id AND h.position > 1
       RETURNING p.id`
    )

    const assigned = await trx.raw<{ id: string }>(
      `UPDATE "payout" p
       SET order_id = h.order_id, updated_at = now()
       FROM "payout_order_holder" h
       WHERE h.id = p.id AND h.position = 1
         AND p.order_id IS DISTINCT FROM h.order_id
       RETURNING p.id`
    )

    const missing = await trx.raw<{ id: string }>(
      `UPDATE "payout" p
       SET metadata = coalesce(p.metadata, '{}'::jsonb)
             || jsonb_build_object('${LegacyPayoutMetadata.UNATTRIBUTED}', true),
           updated_at = now()
       WHERE p.deleted_at IS NULL
         AND p.order_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM "payout_order_holder" h WHERE h.id = p.id)
       RETURNING p.id, p.created_at`
    )

    return {
      moved: cleared.rows.length + assigned.rows.length,
      duplicated: duplicates.rows.length,
      unattributed: (missing.rows as Array<{ id: string; created_at: Date }>)
        .sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at) || a.id.localeCompare(b.id))
        .map((row) => row.id),
    }
  })

  logger.info(
    `backfill-payout-orders: updated order_id on ${moved} payout(s), marked ${duplicated} further payout(s) of an already settled order`
  )

  if (unattributed.length) {
    logger.warn(
      `backfill-payout-orders: ${unattributed.length} payout(s) name no order. Until each names its order (linkLegacyPayoutOrderWorkflow), createOrderPayoutsWorkflow skips its seller's orders placed before it and they cannot be retried: ${unattributed
        .slice(0, UNATTRIBUTED_LOG_LIMIT)
        .join(", ")}${unattributed.length > UNATTRIBUTED_LOG_LIMIT ? ", …" : ""}`
    )
  }
}
