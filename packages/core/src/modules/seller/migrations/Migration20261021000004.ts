import { Migration } from "@medusajs/framework/mikro-orm/migrations"

// Upstream ships this as Migration20261021000000, the name four other modules
// also use (upstream issue #1757). Medusa records migrations by class name
// alone, so only the first of the five would ever run. Renamed here; the
// statements are idempotent, so an upstream rename later does no harm.
export class Migration20261021000004 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_order_group_cart_id" ON "order_group" ("cart_id") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_order_group_customer_id_created_at" ON "order_group" ("customer_id", "created_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_order_group_created_at" ON "order_group" ("created_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`DROP INDEX IF EXISTS "IDX_order_group_cart_id";`)
    this.addSql(`DROP INDEX IF EXISTS "IDX_order_group_customer_id_created_at";`)
    this.addSql(`DROP INDEX IF EXISTS "IDX_order_group_created_at";`)
  }
}
