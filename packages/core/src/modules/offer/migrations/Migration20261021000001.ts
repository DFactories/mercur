import { Migration } from "@medusajs/framework/mikro-orm/migrations"

<<<<<<<< HEAD:packages/core/src/modules/offer/migrations/Migration20261021000001.ts
// Upstream ships this as Migration20261021000000, the name four other modules
// also use (upstream issue #1757). Medusa records migrations by class name
// alone, so only the first of the five would ever run. Renamed here; the
// statements are idempotent, so an upstream rename later does no harm.
export class Migration20261021000001 extends Migration {
========
export class Migration20261021000000Offer extends Migration {
>>>>>>>> origin/upstream/2.5.0-pin:packages/core/src/modules/offer/migrations/Migration20261021000000Offer.ts
  override async up(): Promise<void> {
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_offer_seller_id_created_at" ON "offer" ("seller_id", "created_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_offer_product_id_seller_id_created_at" ON "offer" ("product_id", "seller_id", "created_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`DROP INDEX IF EXISTS "IDX_offer_seller_id_created_at";`)
    this.addSql(`DROP INDEX IF EXISTS "IDX_offer_product_id_seller_id_created_at";`)
  }
}
