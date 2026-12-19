import { Migration } from "@medusajs/framework/mikro-orm/migrations"

// Migration20260908010000 adds the column as NOT NULL DEFAULT 2, which stamps a
// two-day lead time on every seller that exists at upgrade time while sellers
// created afterwards get none. Creating it nullable first turns that statement
// into a no-op, so existing sellers keep no lead time until one is set.
export class Migration20260908005000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `ALTER TABLE "seller" ADD COLUMN IF NOT EXISTS "default_leadtime_to_ship" integer NULL;`,
    )
  }

  override async down(): Promise<void> {}
}
