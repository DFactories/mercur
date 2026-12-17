import { Migration } from "@medusajs/framework/mikro-orm/migrations"

<<<<<<<< HEAD:packages/core/src/modules/review/migrations/Migration20261021000003.ts
// Upstream ships this as Migration20261021000000, the name four other modules
// also use (upstream issue #1757). Medusa records migrations by class name
// alone, so only the first of the five would ever run. Renamed here; the
// statements are idempotent, so an upstream rename later does no harm.
export class Migration20261021000003 extends Migration {
========
export class Migration20261021000000Review extends Migration {
>>>>>>>> origin/upstream/2.5.0-pin:packages/core/src/modules/review/migrations/Migration20261021000000Review.ts
  override async up(): Promise<void> {
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_review_reference_status_created_at" ON "review" ("reference", "status", "created_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`DROP INDEX IF EXISTS "IDX_review_reference_status_created_at";`)
  }
}
