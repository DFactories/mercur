# Claude Progress -- Mercur.js

## Current Verified State

- **Repository root**: `/Users/viktorholik/Desktop/mercur`
- **Current branch**: `feat/extendable-offer-tables-forms`
- **Current version**: `2.2.0-rc.1`
- **Standard startup path**: `bun install && bun run dev`
- **Standard verification path**: `bun run build`, `bun run lint` (oxlint), `bun run test:integration:http -- <pattern>`
- **Highest priority unfinished work**: finalize the lint/tooling refactor (oxlint migration, template-sync removal, meilisearch test removal) currently staged in the working tree, then verify and commit.
- **Current blocker**: none -- working tree has uncommitted refactor (see Session 2 below) that has not yet been verified end-to-end.

## Session — Medusa 2.22.3 upgrade (2026-11-04), branch `chore/medusa-2-22-3`

Every `@medusajs/*` pin moved 2.22.0 → 2.22.3 and every peer range `>=2.22.0` → `>=2.22.3` (packages,
plugins, apps, integration-tests, e2e-tests, root, templates); `@medusajs/ui` stays on 4.2.3. `bun.lock`
refreshed. Release notes 2.22.1–2.22.3 absorbed: 2.22.1 upstreamed the order cross-module count fix
(medusajs/medusa#17471, same helper as ours), so `@medusajs+order@2.21.2-cross-module-count.patch` and the
`@medusajs/order` dev dependency it needed are gone; the four core-flows patches apply unchanged (their
target files are byte-identical in 2.22.3). 2.22.2 dependency round: `BigNumber`/`MathBN` now throw on
invalid input instead of `NaN`, `bodyParser.sizeLimit` typos throw, `@tailwindcss/forms` dropped from
`ui-preset` (nothing here loads it), Medusa admin on vite 7 (our panels run their own vite). 2.22.3 ships
Medusa's own RBAC module behind `Modules.RBAC` with `/admin/users/:id/roles` routes; Mercur keeps its own
roles module and never registers Medusa's, so those two stock routes 500 if called, nothing in our panels
calls them. Gotcha: `bun test src/patches` fails the load-order fixtures with bun+tsx ("Cannot find module
'./cjs/index.cjs'", the nested `@tanstack/react-virtual` the dashboard now pulls); Jest under node (the
`test:unit` path CI uses) is fine.

## Session — Store offers on the Medusa index engine (2026-11-03), branch `feat/index-engine-store-offers`

`GET /store/offers` goes through `api/utils/list-offers.ts` `listOffers()`: `query.index` with seller visibility
(`seller.status = open`, scheduled-closure dates) and `product.status = published` as index filters, `query.graph`
with the previous id-list prefetch when a filter isn't indexed (`q`) or the index is off. The index can only join
across modules through link tables, so `offer_seller` and `offer_product` are now writable links (`isList` on the
offer side) that `createOffersWorkflow` writes next to `offer.seller_id` / `product_id`; migration script
`backfill-offer-links.ts` seeds rows for existing offers after `db:migrate` syncs the tables. `withMercur` passes
`utils/index-schema.ts` (Medusa's product schema + `Offer` + `Seller`) as the index module's `schema` option. Shared
index helpers moved to `api/utils/index-engine.ts`. The detail route checks seller/product visibility from the
database (the index is async). Tests: store `store-offers.spec` 16/16 with `helpers/wait-for-indexed-offers.ts`;
`http/offer` vendor + store specs pass; `order.spec` / `multi-seller-shipping-methods.spec` 500 locally with the
nested-worktree awilix leak, not this change (CI is the source of truth).

Pre-existing, unchanged: the seller visibility rule hides a seller whenever `closed_to` is in the future, even
before `closed_from`, in both `resolveVisibleSellerIds` and `store/sellers/middlewares.ts`.

## Session — Product lists on the Medusa index engine (2026-11-03), branch `feat/index-engine-product-lists`

`GET /admin|/vendor|/store/products` now go through `api/utils/list-products.ts` `listProducts()`. It uses
`query.index` when every filter key and the sort fall in the indexed whitelist, otherwise `query.graph` (categories,
tags, variant options, withDeleted, admin `seller_id`). `count` = `estimate_count`, exact when the page isn't full;
`estimate_count` is also returned. `withMercur` enables `index_engine` and injects `@medusajs/index` (direct dep
of apps/api, integration-tests, templates/basic api). `product_seller` link is `filterable`. Vendor list no longer
scans every seller's `product_seller` rows: visibility is own PRODUCT_ADD ids (draft/proposed), plus published with
no `product_seller` row, plus published `id IN` this seller's own rows. It's passed per engine through
`ProductVisibility`. The detail guard is one product query + the scoped authorship lookup. `has_offer` filters by
`offer.product_id`. New index `IDX_product_change_created_by`. Tests: vendor `product.spec` 17/17 (new graph-fallback
and count cases), admin `product` + `product-publish-and-sku` 26 pass (4 pre-existing skips), store `product/` 18/18,
with deterministic index waits (`helpers/wait-for-indexed-products.ts`). Core tsc green; full `bun run build` not run.

Open risk: sellers created after boot never land in the index (`seller.seller.created` doesn't reach it), so
`sellers.id` filters are unusable. Production needs the Redis event bus for incremental index sync.

Follow-up (same day, same PR #1740): Medusa Caching Module. `withMercur` sets the `caching` flag and registers
`@medusajs/medusa/caching`, using the Redis provider when `projectConfig.redisUrl` is set (dep in apps/api +
template) and in-memory otherwise (tests). `listProducts` takes `cache: { ttl, tags }`, always tags
`Product:list:*` (automatic tags come from rows, so empty pages would otherwise never clear) and caps index-backed
entries at 5s: one event clears the cache and starts the async index sync, so a request in between re-caches the
pre-write state. Store 300s / admin 60s / vendor 60s + `LinkProductSeller:list:*` (link attach only clears that
tag). Invalidation tests: store 22/22, vendor 19/19, admin 26 pass.

Follow-ups (same day, same PR):
- **Exact counts** on admin/vendor via an ids-only index call; it's what `query.index` sends internally, minus
  pagination. Measured cost: 234ms vendor / 33ms admin at 20k.
- **Routing:** plain lists go to `query.graph`; the index is only used for `product_seller` / sales channel / price
  filters.
- **Seller events:** the service overrides now use `@InjectManager` + `@EmitEvents` + `@MedusaContext`, so
  `seller.seller.*` is emitted and sellers reach the index. Deployments need one full index sync.
- **Previously no-op cache calls**, now live:
  - CI caught them (store-offers, offer-region-prices). Each got the link/list tag that actually clears.
  - Membership checks are no longer cached.
- **Open:** tie ordering. `query.index` takes one sort key only, so there's no `id` tiebreak and paging can repeat or
  skip products when `created_at` ties (on main too).

## Session — Extendable offer tables, grid and form fields (2026-10-26), branch `feat/extendable-offer-tables-forms`

Panel extensions can now hide, replace, and add columns and fields beyond list pages, reusing the existing
custom-fields keys (no new config keys). `list` takes an optional `zone` and may be an array; `useExtendableTable`
takes `zone` (default `"list"`). `forms[].fields` keyed by a built-in id overrides it (`null` hides), through the
new `<ExtendableFormField>` and, for spreadsheet tabs, `useExtendableGrid` (cells come from the panel via
`createDataGridExtensionColumn`). Wired on offers: vendor `variants` / `create-catalogue` tables, the create
stock-and-prices grid, the edit drawer; admin `variants` / `inventory` tables. Core: `POST /vendor/offers/batch`
items accept `additional_data`, surfaced on `offersCreated` as `offers_additional_data` keyed by offer id.
Generators emit `listZones`, `listColumnIds`, `formFieldIds`. Tests: registry + grid unit specs (32 pass), SDK type
test, `offer/vendor` integration suites 7/7 (62 tests). `bun run build` green (13/13). Other pages still use
list-only extensions; follow the offer wiring to migrate them.

Follow-up (same day): product create (both panels) takes per-tab added fields, built-in overrides (title, subtitle,
handle, description, media, discountable, category/collection/type, tags; admin also sellers + global availability)
and an extendable variants grid. `POST /vendor|admin/products` variants accept `additional_data`, surfaced on
`productsCreated` as `variants_additional_data` keyed by variant id (the variant batch route still rejects it).
Untabbed `forms` fields now render on the first tab only and never become spreadsheet columns (`exactTab`), which also
fixes the create-offer grid. Vendor offer grids: `edit-price` takes added columns (saved via `offersUpdated`);
`edit-stock`, `pricing`, `inventory-batch` take overrides only (`allowAdd: false`). Vendor offer `inventory` table,
inventory detail `location-levels` / reservations `inventory-item` tables in both panels. Generator follows
`use-*-columns` imports and resolves constant zones. Tests: shared 37, SDK types, variant-sync specs, integration
11 suites (103 pass). Build green.

Unrelated finding, not fixed: the batch route drops `condition_id` when mapping items, though the validator
accepts it and the create form sends it. The admin `ProductCreateAttributeSection` (dimensions) is never rendered.

Follow-up 2: detail-page tables in both panels take `list` blocks: `product` `variants`, `collection` `products`,
`category` `products` (select stays first, actions last; collection/category also merge extension filters). Generator
now follows `@<dir>/` alias column imports, so vendor list pages (product, order, customer, promotion, campaign,
payout, collection) finally get `listColumnIds`. Example configs in `apps/vendor/src/custom-fields` (offer, product,
collection, category) plus an `offersCreated` logging hook in `apps/api`. Generator specs 10/10 per panel, build green.
Known gap (pre-existing, all tables): added list filters render in the menu but their keys are not forwarded to the
API query, because each `use*TableQuery` reads a fixed key list. Not browser-verified.

## Session — Magento integration gaps in core (2026-10-23), branch `fix/magento-integration-gaps`

Running the Magento connector against a live API (see the connector PRs #2–#5) exposed core behaviour the
integration had to work around. Fixed here: `POST /store/carts` now ignores an empty `currency_code` instead of
storing it and failing every later price calculation; the cart completion response lists the order group's child
`orders` with `display_id`, `status` and `seller`; an admin product created or updated as `published` emits
`product.published` (previously only `/confirm` did, so webhook subscribers never saw admin-published products);
`createOffersWorkflow` refuses offers on products restricted to other sellers or rejected
(`validateOfferProductsStep`); `GET /admin/products?sku=` filters variants instead of 500ing on `Product.sku`;
the plugin's event list drops `order.shipment_created`, which nothing emits. Tests: new
`product/admin/product-publish-and-sku.spec.ts`, three cases in `offer/vendor/offer.spec.ts`, one each in
`offer/cart/cart.spec.ts` and `offer/order/order.spec.ts`. `bun run build` green (13/13).

## Session — Magento connector hardening sweep (2026-10-22), branches `feat/magento-external-payment-capture` (this repo) + `feat/checkout-orders-indexer-platform` (magento2-connector)

## Session — Stripe connector (2026-10-22), branch `feat/stripe-connector`, worktree `~/Desktop/mercur-stripe-connector`

Spec: `docs/specs/spec-stripe-connector/` (local, gitignored; `brief.md`, `research.md`, `blueprint.md`, `assert.md`,
`removals.md`, `deltas/D-001…D-012` all `done`). Scheduled payout pipeline in the shape of
Medusa's payment module.
- Core payout module is provider-agnostic: `pop_<identifier>_<id>` registry (`pop_system_default` always),
  ten-method `IPayoutProvider` + `AbstractPayoutProvider`, new models `transfer`, `settlement`, `adjustment`,
  `payout_provider`, `payout_checkpoint`, `payout_job_run`, `payout_notification`, extended `payout_account`/`payout`
  (migration `Migration20261022120000`), `/hooks/payout/[provider]` (+ legacy alias).
- Seven scheduled jobs (`packages/core/src/jobs`), pipeline functions under
  `workflows/payout/pipeline`, pure rules under `workflows/payout/utils` (transfer factory, capture decision,
  settlement builder), workflows for transfer/reversal/payout dispatch, account sync, capture/cancel, operator
  notifications; admin routes for accounts, transfers, settlements, adjustments, jobs, status, captures,
  notifications; vendor `payout-accounts/me`, `transfers`, `settlements`; public onboarding refresh.
- Plugin `packages/plugins/stripe-connector` (`@mercurjs/stripe-connector-plugin`): Stripe payment provider
  (manual capture, order-group metadata) + Stripe Connect payout provider, admin Finance → Stripe (tab per job),
  Settings → Stripe, seller/order widgets, vendor Settings → Stripe. `packages/providers` deleted; docs rewritten.
- Verified: core tsc + build, plugin server/admin/vendor tsc + `dashboard:build`, `bun test` unit specs 35/35
  (core utils + plugin provider), lint clean on touched files, `payouts/vendor/*` 8/10 → racing subscriber removed
  (re-run pending), new `payouts/admin/payout-pipeline.spec.ts` (fixes in progress). Gotchas: integration tests need
  `packages/plugins/magento2-connector` built (test config loads its provider); `bun run test:unit` can't resolve
  `@swc/jest` locally, use `bun test <dirs>`; declaration emit needs an explicit `ReturnWorkflow<>` annotation on
  workflows that return `when()` results (TS2742).
- Open: Stripe test-mode run by hand (assert.md § I); PR to `main`.

## Session — Medusa 2.22.0 upgrade (2026-10-22), branch `chore/medusa-2-22`

Every `@medusajs/*` pin moved 2.21.2 → 2.22.0 and every peer range `>=2.21.0` → `>=2.22.0` (packages,
providers, apps, integration-tests, root, and all three templates — they already tracked the workspace
line at 2.21.2, so they follow it; `@medusajs/ui` keeps its own 4.2.3 line). `bun.lock` refreshed.
Medusa 2.22.0 requires Node 22.22+, so the `engines.node` floor on core, the payout provider, the API
app and the templates is `>=22.22.0`; docs say Node 22.22+. Breaking change absorbed: 2.22.0 made
`refundPaymentWorkflow` replay-safe (medusajs/medusa#16964), which moved the hunk the payment-hooks patch
anchored on. Regenerated as `@medusajs+core-flows@2.22.0-payment-hooks.patch` (range 2.22.0–2.23.0);
the `paymentRefunded` hook now also carries `is_replay` so a ledger can skip a replay the way the credit
line and event are skipped. The other four patches apply unchanged; their ranges extend to 2.23.0.
test-utils dropped the `inApp` option, removed from both `health.spec.ts`. `routes-manifest.json` gained
`/admin/customers/export`. Verified locally: `bun run build`, `bun run lint`, patch unit specs 40/40,
`payment/split-order-payments` + `order/admin/order-payment-status` 16/16. Gotcha: after changing a patch,
rebuild core and `jest --clearCache`, or the transformer replays the old manifest from `.medusa/server`.

## Session — Magento 2 connector, Part A (2026-10-21), branch `feat/magento2-connector`

Spec: `docs/specs/SPEC-003-magento2-connector.md` (local, `in_progress`). Design: Magento keeps
storefront, checkout, payment capture and 1P products; Mercur owns sellers, 3P offers, split orders,
commissions, payouts. Checkout drives a shadow Mercur cart (line items by `offer_id`, per-seller
shipping, `pp_external_external` session, complete).
- New plugin `packages/plugins/magento2-connector` (`@mercurjs/magento2-connector-plugin`):
  `magento_webhook` module (endpoints + signed, retried deliveries), `external` payment provider,
  `/admin/magento/*` routes (webhooks CRUD, deliveries, redeliver, status, external refund), fan-out
  subscriber, retry/prune jobs, admin UI at `/settings/magento` built with `mercurjs dashboard:build`.
- Core: `deleted_at` filter + `with_deleted` forwarding on admin offers/sellers lists; `order_group.metadata`
  (+ migration) copied from `cart.metadata`; `integrations` permission key (core catalog + SDK).
- Verified: turbo build 7/7, plugin admin tsc clean, oxlint clean, integration specs
  `magento2-connector/*` 9/9 and `offer/admin/offer-soft-delete` 1/1. `test:unit` cannot resolve
  `@swc/jest` locally; registry spec left to CI.
- Reviewed with the enterprise `medusa-review` skill (Medusa eslint preset + exemplar diff) and fixed all
  findings: writes go through workflows with compensation and refetch, validation step instead of throw in
  transform, service under `services/` with `IMagentoWebhookModuleService`, generated migration, typed
  responses, strict validators. Gate clean on plugin files; specs 10/10 after the refactor.
- Part B pushed: github.com/mercurjs/magento2-connector (`mercurjs/magento2-connector` Composer package,
  modules Core/Process/Connector/OfferIndexer/Catalog/Settlement/Frontend/GraphQl). Lint + 13 unit tests
  green locally via a static PHP binary in the scratchpad (Homebrew PHP won't build on this macOS). Not
  yet run on a Magento install.
- Next: dashboard Channel column/filter, roles preset once a roles module exists, Magento end-to-end run.

## Session — Core hot-path performance (2026-10-21), branch `perf/core-hot-path-optimizations`, PR #1677

Technique catalog from the Medusa source in `docs/PERFORMANCE.md` (section 4 lists what this branch
applied, section 5 the remaining checklist). Fixed: checkout lock timeout/ttl/retention passed in ms
instead of s; cart lock skipped on the webhook-driven completion path; commission rates loaded once per
checkout via `getCommissionLinesBatch`; vendor single-product scoping no longer scans `product_seller`;
cache opt-in on reference reads; order-group SQL soft-delete joins; composite partial indexes on
order_group/offer/payout/review/commission_rule (+ migrations). Verified locally: core tsc, unit specs
4/4, `commission-rates/admin/(commission-providers|commission-calculation)` 15/15; other suites on CI.
Gotcha: the order module decorates totals only when a top-level total field (e.g. `subtotal`) is
selected, and needs `items.*` to derive line totals. Follow-ups listed in the PR body.

## Session — Dashboard extensions, OS deltas D-001…D-005 (2026-10-20), branch `feat/dashboard-layout-composer`

Spec: `docs/specs/spec-dashboard-extensions/` (local; `docs/specs` is gitignored), `in_progress`. PR #1674.
- `LayoutComposer` (Medusa port, no edit mode) in `@mercurjs/dashboard-shared`; registry gained layouts,
  gates, layered preferences, `getWidgetsForSections`; `resolveRouteOverrides` gives overriding routes
  `renderDefault`. SDK: every virtual module merges ordered layers (`layers.ts`), new `layouts`/`preferences` modules, `defineRouteConfig`/`defineLayoutConfig`/`defineLayoutPreferences`.
- Pilots on the composer: admin product detail, vendor offer detail (existing zone ids kept).
- Verified: SDK vitest 16/16, shared vitest 33/33, panel tsc no new errors vs baseline, admin/vendor/cli
  packages build, both host apps `vite build`. Docs page `references/panel-extensions/layouts.mdx`.
- Next: D-006 (rewrite the remaining 116 compound pages, public `/hooks` + `/components`, peer deps),
  D-007 (CLI emits extension-targets for plugins, typed plugin routes), sidebars as composers.

## Session — Seller ↔ Region assignment (SPEC-001), branch `feat/seller-regions`

Spec: `docs/specs/SPEC-001-seller-regions.md`. New `region_seller` link; `linkSellerRegionsWorkflow`;
seller creation (admin + vendor registration) links `region_ids` or the store default region.
Admin: `POST /admin/sellers/:id/regions`, `POST /admin/regions/:id/sellers`, `GET /admin/sellers?region_id=`,
`seller.regions` on retrieve. Vendor: `/vendor/regions` scoped to assigned regions; offer + shipping-option
prices validated against assigned regions (400). Admin UI: region detail *Sellers* section + add modal,
store detail *Regions* sidebar + add modal, Create Seller regions picker. Vendor UI: offer price grids gain
a column per assigned region (`rules.region_id`); offer pricing sections list region prices.
Verified: `test:integration:http -- "regions|offer-region-prices|shipping-options/vendor|seller/(admin|vendor)/seller"`
(10 suites, 238 tests). `bun run build` see spec Evidence. Not verified in a browser. Uncommitted.
Known pre-existing: admin `validate-translations.spec.ts` fails on `sellers.*` schema keys missing from
`en.json` (unrelated); `bun run lint` tsc noise in untouched files.

## Session — Panel auth collision, branch `fix/panel-auth-session-collision`

Admin and vendor panels shared one API session cookie, so logging in to one logged the other out.
Both panels now keep their JWT in origin-local storage and send `Authorization` (+ `x-seller-id`
for vendor) via `getAuthHeaders` (exported from `@mercurjs/admin` / `@mercurjs/vendor`);
`@mercurjs/client` gained a `headers` option; `POST /vendor/sellers/select` returns `seller_id` and
only writes the session for session-authenticated callers. Host apps + `templates/basic` clients
updated. Verified: `bun run build`, `test:integration:http -- panel-auth` (2/2). Not verified in a
browser. **Open risk**: the messaging block's panel SSE (`EventSource` + `withCredentials`) can't
send a bearer header, so it falls back to polling until it gets a token-exchange flow.
Uncommitted.

## Session — Admin Inventory (MER-139), branch `feat/admin-inventory`

Spec + audit: `docs/specs/spec-3-admin-inventory/`. Implemented (type-clean; deps built; lint
warnings pre-existing only): **D-01** remove admin create-inventory-item flow; **D-04** drop
"Details" suffix; **D-06** Edit Attributes `InlineTip`; **D-12** Manage-Qty warning `InlineTip`;
**D-13** Edit Details flip (Title required / SKU optional); **D-15** toast copy → Figma verbatim +
subtitle; **D-18** Create Reservation warning `InlineTip`. Added all prompt/warning i18n keys and
regenerated the `$schema.json` inventory block (inventory subtree 66/66 parity).

Also done: **D-16** delete item + delete level prompts (verbatim copy, `{{location}}` interp);
**D-17** reservation delete two cases (discriminator `reservation.line_item_id` → unfulfilled-order
"Got it" info prompt vs deletable confirm); **D-19** bulk "Edit stock levels" pre-confirm prompt;
**D-14** adjust-qty empty-quantity message. Schema parity 67/67.

Also done (frontend, build-clean): **D-02** Product + Store columns + reorder (In stock before
Reserved); list now requests `+variants.product.title,+seller.name`. **D-03** filters =
SKU/Store/Location/Height/Width/MID code/Material (dropped Length/Weight/Requires-shipping) +
default sort `title` ascending (**G3b**); `seller_id` flows through the query. **D-14** reservation
required-field messages (schema moved to `buildCreateReservationSchema(t)`). Fixed a pre-existing
`AdminInventoryItemParams`→`AdminInventoryItemsParams` typo.

All touched files type-clean (`tsc --noEmit`); remaining tsc errors are pre-existing
(`@custom-types/*` alias cascade + untouched `inventory-metadata`/`inventory-stock-form`).

**Backend-remaining (needs running API — NOT verifiable in this worktree per project constraints):**
- Admin `inventory-items` route override in `packages/core` so the **Store filter** (`seller_id`
  param) is accepted and the **Store column** seller-link is guaranteed to resolve. (Store column
  may already resolve via global links in `fields`; the `seller_id` filter needs the override.)
- **D-05** Associated-offers sidebar (needs offer reverse-link on the inventory detail contract).
- **D-07** bulk store-ownership gate; **D-08** vendor notifications (subscribers); **D-09/D-10**
  admin location scoping to the item's store.
- **D-11** locations `…` right-align — uses canonical `columnHelper.action`; live visual check.
See `docs/specs/spec-3-admin-inventory/blueprint.md` for the route-override plan.

## Integration test (spin up to verify)

`integration-tests/http/inventory/admin/inventory.spec.ts` — type-clean (only jest-global noise
under standalone tsc, same as every spec). Run later with:
`bun run test:integration:http -- inventory/admin/inventory`. It seeds a seller + offer-backed
inventory item (stock location → shipping → product → offer) and asserts:
1. **Store column** — `GET /admin/inventory-items?fields=+seller.name` resolves the seller link
   (should PASS; validates D-02 Store column).
2. **Product via offer** — offer inventory links to the *offer, not the variant* (memory
   `offer-inventory-not-on-variant`), so `inventory_item.variants` is EMPTY; the product is
   reached through the offer. Test asserts `item.offer?.product?.title`.
3. **seller_id filter** — specifies D-03 backend; expected RED until the core route override lands.

⚠️ **Finding to action:** because offer inventory has no variant link, the current frontend Product
column (`variants?.[0]?.product?.title` in `use-inventory-table-columns.tsx`) will show `-` for
offer items. The list must reach Product through the offer instead. Test #2 confirms the exact
offer field/alias to use (verify `offer` vs `offers` when the suite runs), then update the column +
the list `fields` request accordingly.

Verify: `bun install` done; built `@mercurjs/types|client|dashboard-shared`; `tsc --noEmit`
touched-files clean (remaining errors are pre-existing `@custom-types/*` alias + workspace drift).

## Session — Vendor Campaigns Figma Sync (branch `feat/vendor-campaigns-figma-sync`)

Spec: `docs/specs/spec-1-vendor-campaigns/` (brief / blueprint / assert / deltas).

**Implemented:** D01 list Type column · D02 list Status column · D04 general row order
(Description before Identifier) · D05 configuration expiry warning · D06 merged
Spend+Budget into one Budget card (deleted `campaign-spend/`, updated detail sidebar +
skeleton) · D07 identifier tooltip · D08 no-limit helper text · D09 add-promotions tip
+ plural add toast · D11 create validation (name/identifier required, spend-currency
`refine`, i18n `campaigns.validation.*`) · D12 toast copy aligned to Figma
(non-interpolated, pluralized add/remove; wired missing remove-promotion toasts).

**Backend implemented (previously flagged as gated):**
- **D03 filters (frontend + backend)** — extended
  `packages/core/src/api/vendor/campaigns/validators.ts` (`budget_type` + `status`)
  and translated them in `route.ts` GET into `query.graph` filters (budget.type;
  starts_at/ends_at date ranges with `$or … null` for open-ended = active). Re-wired
  the `useCampaignTableFilters` hook, query passthrough, and list `filters` prop.
- **D08 "Limit usage per" (frontend, backend already supported)** — `Combobox`
  (customer / email / promotion code) in create form-fields (usage-only); schema +
  defaults gained `budget.attribute`; submit sets type `use_by_attribute` when an
  attribute is chosen (mirrors admin). Backend `VendorCreateCampaignBudget` already
  accepts `attribute` and the workflow forwards it — no backend change needed. Detail
  Budget card renders the attribute label.

**Tests:**
- `integration-tests/http/campaigns/vendor/campaigns.spec.ts` extended for D03/D08:
  `budget_type=spend|usage` filtering (+ invalid value → 400), `status=active|
  scheduled|expired` filtering (incl. open-ended = active, scheduled excluded from
  active; + invalid value → 400), and a `use_by_attribute` create with `attribute`
  persisting (D08). Not runnable in a fresh worktree (needs full install + Postgres);
  syntax-verified via TS `transpileModule`. Run in CI / installed checkout:
  `bun run test:integration:http -- campaigns/vendor`.

**Still out of scope:**
- **D12 notification-drawer entry** — backend notification template, out of UI scope.

**Verification:** vendor `tsc --noEmit` (root node_modules symlinked from main) shows
no NEW errors from these changes — remaining campaign errors are pre-existing/
environmental (unbuilt core route-map → `CampaignDTO` vs `AdminCampaign`,
`@custom-types` alias, `DEFAULT_CAMPAIGN_VALUES` enum). `oxlint` on changed files: no
new warnings. Full `bun run lint` + `bun run build` still owed in a fully-installed
checkout / CI (fresh worktree has no install).
- **Active spec**: _(none in progress — pick the highest-priority unfinished
  `docs/specs/SPEC-*.md`)_

## Session Log

### Session 1: 2026-05-11 -- i18n coverage and onboarding extensibility (#919)

**Goal**: Close i18n gaps in admin + vendor, and make seller onboarding extensible.

#### Completed

- Expanded vendor `pl.json` (+425 lines) and `en.json` translation catalogs; updated translation `$schema.json`.
- Added i18n for order fulfillment, payment, summary sections, payouts, and product create/edit flows in `packages/vendor`.
- Made onboarding wizard extensible via `useOnboarding` hook and new dashboard-sdk types/plugin hook.
- Tightened admin + vendor seller validators (`packages/core/src/api/admin/sellers/validators.ts`, `packages/core/src/api/vendor/sellers/validators.ts`).
- Adjusted shared dashboard components: `country-select`, `data-grid-toggleable-number-cell`, payout columns/filters.
- Bumped dashboard-sdk, dashboard-shared, payout-stripe-connect, types, vendor packages.
- 69 files changed, +1673 / -277.

#### Verification

- Merged via PR #919 onto `canary` (commit `a15dc78f`).

### Session 2: 2026-05-12 -- canary patch fixes (canary.1 -> canary.5)

**Goal**: Ship a series of small fixes on top of the i18n PR for the canary.2 -> canary.5 releases.

#### Completed

- `b77c9ce9` fix(vendor): improve PL translations for order statuses and columns.
- `e886d5bd` fix(vendor): correct thumbnail size in order summary.
- `89370c1f` fix(admin): improve PL translations for order statuses and columns.
- `c4912156` fix(vendor): translate commission label in order summary.
- `3c4e9ac5` fix(dashboard-sdk): dedupe `i18next` and `react` in vite `resolve` to fix duplicate-instance hook errors.
- Cut version bumps: `2.1.2-canary.1` -> `2.1.2-canary.5` (chore commits `bfac174c`, `b93fa95c`, `706321fc`, `a005f1c2`, `19779278`).

#### Verification

- Each fix shipped as its own commit on `canary`. No regression report from downstream consumers as of 2026-05-15.

#### Known risks

- The dashboard-sdk dedupe fix changes Vite resolve config -- consumers with custom `vite.config` may need to merge the new resolve aliases when upgrading.

### Session 3: 2026-05-15 (in progress) -- Tooling + repo cleanup

**Goal**: Replace ESLint with oxlint, drop unused tooling/docs/tests, and rewrite CLAUDE.md as a quick-reference doc.

#### Completed (uncommitted)

- Root `package.json`: replaced `eslint` script with `oxlint`; replaced `turbo run test:integration:http` wrapper with a direct call into `integration-tests`; added `oxlint ^1.64.0`; dropped `format` and `check-types` root scripts.
- Added `.oxlintrc.json` at repo root with `typescript`, `react`, `import`, `jsx-a11y` plugins and `correctness=error / suspicious=warn / perf=warn` categories. Disabled `react/react-in-jsx-scope` (obsolete under React 17+ automatic JSX runtime).
- Switched `packages/admin/package.json` and `apps/admin-test/package.json` `lint` scripts from `eslint` to `oxlint`.
- `turbo.json`: `build` outputs now `dist/**` and `.medusa/**` (was `.next/**`); `dev` now depends on `^build`.
- Deleted unused docs: `docs/seller.md`, `docs/seller-members.md`, `docs/subscriptions.md`.
- Deleted unused tooling: `tools/template-sync/check.ts`, `tools/template-sync/config.ts`.
- Removed dead integration tests + middleware: `integration-tests/src/api/admin/meilisearch/route.ts`, `integration-tests/src/api/store/meilisearch/products/search/route.ts`, `integration-tests/src/api/middlewares.ts`; removed `test:integration:meilisearch` script from `integration-tests/package.json`.
- Deleted `AGENTS.md`.
- Rewrote `CLAUDE.md` (~284 -> ~101 lines) as a quick-reference for Claude Code with build/run commands, project structure, working rules, and the standard startup/verification path.
- Added new docs: `docs/ARCHITECTURE.md` (system + layer diagram of the Mercur plugin on top of Medusa), `docs/PRODUCT.md` (product description + audiences + feature list), `packages/core/ARCHITECTURE.md` (core plugin internals).
- `bun.lock` updated to reflect oxlint addition and eslint drop.

#### Verification run

- `bunx oxlint --quiet` (2026-05-15): **0 errors, 1190 warnings** across 4390 files (152 rules, 961ms).
- Still outstanding before this session can be considered done:
  - `bun install` after the lockfile change.
  - `bun run build` across all packages -- confirm the `turbo.json` output path change does not break caching.
  - `bun run test:integration:http -- <pattern>` on at least one suite to confirm the meilisearch test removal did not leave dangling references.
  - Triage the 1190 warnings (`suspicious` + `perf` + style) -- decide which to fix vs. silence in `.oxlintrc.json`.

#### Evidence recorded

- `git status` shows: 17 modified/deleted files + 4 new files (`.oxlintrc.json`, `docs/ARCHITECTURE.md`, `docs/PRODUCT.md`, `packages/core/ARCHITECTURE.md`).
- `git diff --stat HEAD`: 19 files changed, +138 / -1040.

#### Known risks

- **Lint coverage gap**: oxlint does not implement every ESLint rule. Some violations previously caught (e.g. custom plugin rules) may silently pass now. Spot-check the diff against prior `eslint --max-warnings 0` baseline.
- **Turbo cache invalidation**: changing `build.outputs` from `.next/**` to `dist/**, .medusa/**` will invalidate every package's build cache on first run after merge -- expect a slow first CI build.
- **`dev` now depends on `^build`**: this means `bun run dev` will block on upstream builds. Acceptable for the dashboard-sdk dedupe fix to work, but watch DX impact.
- **Removed docs are not yet replaced**: the seller/seller-members/subscriptions pages were deleted but no replacement entry was added to the docs index -- confirm `apps/docs` navigation no longer references them before publishing.

#### Next best action

1. `bun install` to refresh the lockfile cleanly.
2. Triage the 1190 oxlint warnings -- decide bulk-fix (`bunx oxlint --fix`) vs. silencing categories in `.oxlintrc.json`.
3. `bun run build` end-to-end.
4. Run one integration-test suite (e.g. `bun run test:integration:http -- product`) to confirm Jest config still resolves after the meilisearch deletions.
5. Verify `apps/docs/docs.json` does not reference the three deleted markdown files.
6. Once green, commit as one logical change set (suggested: `chore(repo): migrate from eslint to oxlint and drop unused tooling`) plus a separate docs commit for the new ARCHITECTURE/PRODUCT pages.

### Session 4: 2026-05-15 -- drop fulfillment global unique indexes (feature_list#drop-medusa-global-unique-constraints)

**Goal**: Ship the migration script that removes the three Medusa fulfillment indexes blocking multi-vendor seller onboarding.

#### Completed

- New script `packages/core/src/migration-scripts/drop-fulfillment-global-unique-indexes.ts`. Single transaction, three `DROP INDEX IF EXISTS` statements against the PG_CONNECTION knex instance. Targets: `IDX_fulfillment_set_name_unique`, `IDX_shipping_profile_name_unique`, `IDX_service_zone_name_unique`.
- Auto-discovery confirmed: Medusa's `db:migrate:scripts` (medusa/packages/medusa/src/commands/db/run-scripts.ts:52-55) walks `join(plugin.resolve, "migration-scripts")` for every loaded plugin. A plugin's `resolve` is `<pkg>/.medusa/server/src/` (medusa/packages/core/utils/src/common/get-resolved-plugins.ts:86). Run state is tracked in `script_migrations` so each script runs at most once per project; idempotency is still defended at the SQL level via `IF EXISTS`.
- New integration test `integration-tests/http/migrations/drop-fulfillment-global-unique-indexes.spec.ts` covering: index removal, idempotent re-run, two sellers creating same-named shipping profile, two sellers creating same-named fulfillment set + service zone. The test does **not** import the script directly — it instantiates `MigrationScriptsMigrator` from `@medusajs/framework/migrations` and points it at `require.resolve("@mercurjs/core/package.json") → .medusa/server/src/migration-scripts/`, which is the same discovery path Medusa uses in `db:migrate:scripts`. This proves the script is wired in via plugin auto-attach, not via test-only glue.
- Built `packages/core` via `tsc --declaration --outDir .medusa/server`; compiled output at `packages/core/.medusa/server/src/migration-scripts/drop-fulfillment-global-unique-indexes.js` is what Medusa will execute.

#### Known pre-existing build noise

- `packages/core/src/workflows/cart/steps/prepare-adjustments-from-promotion-actions.ts:126` -- `string | undefined` vs `string` mismatch. Unrelated to this feature. Pre-existing on `canary`; do not address in this change set.

#### Verification still owed before commit

- `bun run test:integration:http -- migrations/drop-fulfillment-global-unique-indexes` (needs Postgres + Redis running). Spec asserts: indexes gone, idempotent, two sellers create same-named resources successfully.
- Decide whether to also commit the Session 3 oxlint refactor in the same PR or split.

#### Evidence

- See `feature_list.json` → `drop-medusa-global-unique-constraints.evidence`.

### Session 5: 2026-06-12 -- DESIGN ONLY -- phone (OTP) auth + notification pipeline

> Context note: this and following sessions run on the **private fork** at
> `/Users/aminkhademian/Desktop/AI projects/mercur-fork`, branch `dfactories/2.1.2`
> (publishes to registry.dfactories.ir). Earlier sessions logged the upstream
> `viktorholik/canary` checkout. No code from this feature is written yet.

**Goal**: Agree and durably record the design for phone-number OTP registration/login
(alongside email) using sms.ir, plus an admin page to pick email vs SMS per notification event.

#### Completed (this session)

- Locked 7 decisions with the user (5 product Q&A + 2 architecture rounds). Summary:
  passwordless OTP via sms.ir `/send/verify`; phone login for storefront+vendor only (admin stays email);
  phone = primary/unique identity, email optional; channel choice is global per-event;
  ship OTP + all transactional SMS but gate each event's SMS on a DB `template_id`;
  only `SMSIR_API_KEY` in env; OTP fully separated from the notification pipeline;
  hybrid event catalog (static + boot registry + DB); transactional dispatch on top of `Modules.NOTIFICATION`;
  one orchestrator subscriber → `NotificationIntent` → 5-step `sendNotificationWorkflow` (no subscriber calls notification directly).
- Verified the relevant codebase facts: auth is pure `emailpass`; the only `createNotifications` is the seller
  invitation step; `withMercur` injects modules (e.g. `rbac`); seller account creation runs on `auth_identity_id`.
- Wrote the design record: **`docs/features/phone-auth-and-notifications.md`** (ADR-style: context, decisions,
  architecture, contracts, component map, flows, extension points, phases, risks, verification).
- Registered 4 tracked features in `feature_list.json` (`status: not_started`):
  `smsir-transport` (p2), `phone-otp-auth` (p3), `notification-pipeline` (p4), `admin-notification-settings` (p5).
- Compact handoff added to `session-handoff.md`.

#### Verification

- Documentation phase only — no build/test run. Full plan saved at
  `~/.claude/plans/iridescent-gliding-spindle.md`.

#### Next best action

1. Begin **Phase 0** (see design doc §8 / feature `smsir-transport`): env wiring + `phone_auth` feature flag +
   make `withMercur` register the Auth (`emailpass` + `phone-otp`) and Notification (email + `notification-smsir`) modules.
2. Implement features in priority order 2→3→4→5; each must ship with integration tests (sms.ir client mocked)
   and keep `bun run build` + `bun run lint` green per Definition of Done.

### Session 6: 2026-06-12 -- IMPLEMENTATION -- Phase 1 (sms.ir transport + SMS provider) + OTP module

**Goal**: Begin implementing the approved design — start with the lowest-risk, self-contained layers.

#### Completed (uncommitted)

- **Phase 1 — sms.ir transport + SMS notification provider** (feature `smsir-transport` → `in_progress`):
  - `packages/core/src/providers/smsir/client.ts` — sole HTTP transport to sms.ir. `sendVerify(mobile, templateId, params)` (`POST /send/verify`, `X-API-KEY`); no-op + log when `SMSIR_API_KEY` unset (dev/test safe). Shared by both the OTP path and the notification provider.
  - `packages/core/src/providers/notification-smsir/{service,index}.ts` — `AbstractNotificationProviderService`, `channel: "sms"`, `ModuleProvider(Modules.NOTIFICATION)`. Reads `data.template_id` + `data.parameters` and forwards to the client (intentionally "dumb"; the pipeline decides routing).
  - `packages/core/src/with-mercur.ts` — injects `@medusajs/medusa/notification` (local for email/feed/seller_feed/vendor_feed + smsir for sms) **only if** the consumer hasn't declared their own; added `phone_auth` feature-flag default.
- **Phase 2 groundwork — OTP module** (feature `phone-otp-auth`):
  - `packages/types/src/modules.ts` — added `MercurModules.OTP` + `NOTIFICATION_SETTINGS`; `@mercurjs/types` rebuilt.
  - `packages/core/src/modules/otp/{models/otp-code,service,index}.ts` — `OtpCode` model (hashed, TTL, attempts) + service `requestOtp`/`verifyOtp` (HMAC, expiry, max-attempts, resend cooldown, timing-safe compare). `requestOtp` returns the plaintext to its caller so SMS delivery stays in the auth layer, not the module.
- **Phase 2 — phone OTP auth routes** (feature `phone-otp-auth` → `in_progress`; **no Medusa auth provider** — design §12):
  - `packages/core/src/api/utils/phone-otp.ts` (shared `createRequestOtpHandler`/`createVerifyOtpHandler`) + `api/{vendor,store}/auth/phone/{request-otp,verify-otp}/route.ts`. `request-otp` → `requestOtp` + `smsir.sendVerify(SMSIR_OTP_TEMPLATE_ID)`; `verify-otp` → `verifyOtp` + find/create auth identity (Auth-module CRUD, provider label `phone-otp`, `entity_id=phone`) + public `generateJwtToken` → `{ token }`. Vendor routes added to `api/vendor/middlewares.ts` `unauthenticatedRoutes`; store is public by default.
  - **Refinement** (`docs/features/phone-auth-and-notifications.md` §12): dropped the planned `providers/auth-phone-otp` + `withMercur` Auth-module injection — an auth provider can't reliably resolve the OTP module (module isolation) and the request-step can't return a clean 200 through the generic auth route. emailpass untouched. This retired the main Phase-2 risk.
- **Phase 3 — phone-primary identity (member/seller side)** (still feature `phone-otp-auth`):
  - `modules/seller/models/member.ts`: nullable `phone` (unique where not null) + `email` made nullable (unique where not null). `@mercurjs/types` `MemberDTO`/`CreateMemberDTO`/`UpdateMemberDTO` updated.
  - `SellerModuleService.upsertMembers`: rewritten to key on email **or** phone (find-or-create by either).
  - `POST /vendor/sellers`: `member_email` optional + `member_phone` added; route requires at least one; `createSellerAccountWorkflow` + `upsertMembersStep` carry `member_phone`.
  - Scoping (design §12.3): `seller.email` kept required (store contact); customer create-with-phone deferred to Phase 7 (Medusa customer requires email); migrations deferred to Phase 9. Core `tsc --noEmit` = 0 errors.
- **Phase 4 — notification platform** (feature `notification-pipeline` → `in_progress`; 5 sub-parts, 2 commits):
  - 4.1 types: `@mercurjs/types` notification types (NotificationChannel/Audience, NotificationRecipient, NotificationIntent, NotificationChannelConfigDTO, NotificationEventConfigDTO).
  - 4.2 catalog (`notification/catalog.ts`): hybrid registry + `registerNotificationEvent` + lazy default seeding (order.placed, seller.approved/suspended with `query.graph` resolvers; read-only `auth.otp` system row). `notificationEventKeys()` = routable keys.
  - 4.3 `modules/notification-settings`: `NotificationChannelConfig` (event×channel) + service (`getEffectiveCatalog` merge, `getDeliveryConfig` policy input, `upsertChannelConfigs`).
  - 4.4 `workflows/notification/send-notification.ts`: 4 steps — resolve (fan-out) / plan (capability + template gating) / build (email render, sms param-map) / dispatch via `Modules.NOTIFICATION` with `idempotency_key`.
  - 4.5 `subscribers/notification-orchestrator.ts`: one subscriber bound to `config.event = notificationEventKeys()` → `NotificationIntent` → workflow. No subscriber calls `createNotifications` directly.
  - Commits: foundation `b6943c5` (4.1-4.3); pipeline (4.4-4.5) this session. Core `tsc --noEmit` = 0 errors.

#### Verification

- `@mercurjs/types`: `tsc` build clean.
- `packages/core`: `tsc --noEmit` = **0 errors** (whole package).
- Resolve paths confirmed at runtime: `@medusajs/medusa/notification`, `@medusajs/medusa/notification-local`, `@medusajs/medusa/auth`, `@medusajs/medusa/auth-emailpass`.
- Not yet run: full medusa boot + integration tests (need Postgres/Redis; planned Phase 8). No DB migrations generated yet for the `otp` module.

#### Next best action

Backend of the whole feature is done (Phases 1-4 + 5a, type-clean, 7 commits). Remaining is frontend + tooling/DB:

1. **Make it runnable / verifiable** (recommended before the UIs, which depend on it): run `mercurjs codegen` (so `@mercurjs/client` types include `/admin/notification-settings` + `/vendor|store/auth/phone/*`), generate migrations (`otp`, member `phone`, `notification_channel_config`), and one real `bun run build` + a smoke boot. This unblocks typed dashboard pages and lets us verify end-to-end.
2. **Phase 5b — admin UI**: `packages/admin/src/pages/notification-settings/` (model after `commission-rates`; per-event Email/SMS toggles + `template_id`; OTP row read-only), wired via `get-route-map.tsx`; admin-page-ui/admin-form-ui/admin-ui-review skills. Needs codegen types from step 1.
3. **Phase 6 — vendor UI**: phone tab in `pages/login` + `pages/register` + `useRequestOtp`/`useVerifyOtp` hooks; fa/RTL (تامین‌کننده terminology).
4. **Phase 7** store customer create-with-phone; **Phase 8** integration tests (mock sms.ir) + build; **Phase 9** run migrations.
2. Then Phase 3 (member `phone` field + optional `member_email`), Phase 4 (catalog + settings module + pipeline + orchestrator), Phase 5/6 (admin page + vendor UI).
3. Generate migrations (`otp`, later `notification_settings`) and add integration tests with the sms.ir client mocked.

### Runnable validation: 2026-06-12 (full backend proven end-to-end)

After Phases 1-5a, ran the "make it runnable" step against a local Postgres scratch DB (`mercur_phaseval`, passwordless) + a temporary `apps/api/.env` (gitignored):

- **`bun run build`** = green, **9/9 packages** (incl. core codegen). The regenerated `@mercurjs/client` route map now types the new routes (`notificationSettings`, `auth/phone/{requestOtp,verifyOtp}`) — unblocks the dashboard UIs.
- **Migrations** (hand-written, MikroORM): `Migration20260612090001` (otp_code), `090002` (notification_channel_config), `090003` (member: add `phone`, `email` nullable, scoped unique indexes). `medusa db:migrate` succeeded; all three tables/columns/indexes verified in the DB. NOTE: module `.snapshot` files were NOT updated (a future `medusa db:generate` would re-diff) — acceptable; runtime runs the migration files, not snapshots.
- **Boot**: `medusa develop` → "Server is ready on port: 9000" with the `otp` + `notification_settings` modules, the injected Notification module + `notification-smsir` provider, and the `notification-orchestrator` subscriber all loaded cleanly.
- **End-to-end phone OTP (vendor)**: `request-otp` → `{success:true}` + hashed `otp_code` row + sms.ir client dev-logged the code; `verify-otp` with that code → valid JWT `{ token }` (actor_type member, auth_identity_id set), `provider_identity (phone-otp, entity_id=phone)` created, `otp_code` consumed (not reusable).
- **Endpoints mounted**: `GET /admin/notification-settings` → 401 (mounted + admin-protected); `/store/auth/phone/request-otp` → 400 (Medusa publishable-key gate, i.e. mounted).

Net: the entire feature backend (auth + notification platform) is runtime-verified. Remaining = dashboard UIs (5b admin, 6 vendor), store customer-with-phone (7), and formal Jest integration tests (8). The scratch DB + `apps/api/.env` are local-only (gitignored); the migration files are committed.

### Session 7: 2026-06-13 -- Phases 5-8 (admin UI, vendor UI, store customer, tests) + release to dfactories-mp

**Goal**: Finish the dashboards + storefront backend + tests, publish the fork packages, and deploy into dfactories-mp.

#### Completed

- **Phase 5 — admin notification-settings**: API (`api/admin/notification-settings/*`, commit `19affe3`) + UI page (`packages/admin/src/pages/notification-settings`, route + settings nav + en i18n, commit `c406feb`). Built with the admin-page-ui skill; `turbo build --filter=@mercurjs/admin` 5/5.
- **Phase 6 — vendor phone UI**: `PhoneAuthForm` + `useRequestOtp`/`useVerifyOtp`; Email/Phone tabs on login (`bb3483e`) and register (`324c57d`); register→onboarding threads `member_phone` through `useOnboarding`. fa+en i18n. vendor build 6/6.
- **Phase 7 — store customer**: store `verify-otp` creates/links a phone-only customer (customer.email is nullable; created via Modules.CUSTOMER since createCustomerAccountWorkflow forces email) (`64a427a`).
- **Phase 8 — integration tests**: `http/auth/vendor/phone-otp.spec.ts` (4), `http/auth/store/phone-otp.spec.ts` (2), `http/notification-settings/admin/notification-settings.spec.ts` (4) — all green. OTP code obtained via the OTP module service in-test (no sms.ir mock needed). Repaired the pre-broken `http/auth/vendor/auth.spec.ts` (wrong actor + missing member_email/currency_code) — now passes. 11/11.
- **Release + consumption**: published `@mercurjs/{core,types}@2.1.2-dfactories.12` (`ba3be46`), `@mercurjs/admin@…12` (`65fc8b9`), `@mercurjs/vendor@…12` (`3fc55a1`) via CI. Consumed in dfactories-mp on `develop`: api (`3de64b0`, + db:migrate), admin (`a2f157f`), vendor (`e7b3b54`); Vite caches cleared. SMSIR_API_KEY + SMSIR_OTP_TEMPLATE_ID already set in dfactories-mp/packages/api/.env.

#### Verification

- All new integration suites pass (11 tests). Per-package builds green (admin 5/5, vendor 6/6, core 0 tsc errors).
- Whole feature is deployed in dfactories-mp (backend live + migrated; admin/vendor bundles consumed — restart the dev servers to view).

#### Remaining / notes

- `smsir-transport` + `notification-pipeline` left `in_progress`: real sms.ir send (needs an approved template) and the full event→dispatch flow aren't e2e-tested (only the no-op path + the settings API are).
- sms.ir OTP template parameter name must match `SMSIR_OTP_PARAM_NAME` (default `CODE`).
- dfactories-mp commits are on `develop`, not pushed.

### Session 8: 2026-06-13 -- phone-auth UX fixes + bug fixes (release .13)

**Goal**: Address review feedback on the vendor phone flow.

#### Completed

- **Login/register separation** (`mode` on request-otp, checked before sending an SMS): login + no account -> 404 `PHONE_NOT_REGISTERED`; register + existing account -> `PHONE_ALREADY_REGISTERED`. Omitting `mode` keeps the unified behavior (storefront).
- **Bug 1 fix** (account first created by email, phone saved in profile): verify-otp now links a pre-existing member that already has the phone to the new phone-otp auth identity (member-by-phone, multi-format match `09…/+98…/98…/9…`), so phone login reaches their existing seller(s). store `ensureCustomerForAuthIdentity` likewise reuses an existing customer by phone.
- **"Create store" no longer bounces to login**: login passes the phone to `/store-select`, which forwards it to `/onboarding` (the guard needs email OR phone).
- **Resend code** with a 60s countdown (login + register).
- **Phone-only UI**: login + register render only `PhoneAuthForm` (email forms kept in code, not shown). **Forgot-password link removed** (reset-password page/route untouched).
- **Tests**: added vendor mode tests (login-unregistered 404, register-existing error, verify links existing member via decoded JWT `actor_id`). Existing phone-otp suites still green (6/6 regression).
- **Release**: `@mercurjs/{core,vendor}@2.1.2-dfactories.13` (commit `4739489`) published via CI; consumed in dfactories-mp (`86737be` on develop) — api core.13, apps/vendor + override vendor.13, Vite caches cleared, no new migration. core.13 also carries Phase 7. Restart packages/api + apps/vendor to view.

#### Notes

- If an existing `member.phone` is stored in a format outside the 4 matched variants, bug-1 linking won't match — surface the stored value to extend `phoneVariants`.

## Session 6 — Store phone OTP verification (2026-06-14)

Decision model (from 5 clarifying questions): a phone is **owned** when it's a
member's *login* phone OR a **verified** store phone. Unverified store phones
lock nothing (multiple stores may hold the same one; first to verify wins).
Login identity stays **member.phone only** — a verified store phone is a
verified *contact*, never a login credential. DB is clean, so no legacy/backfill.

#### Completed

- **seller.phone_verified_at** (`model.dateTime().nullable()`) + migration
  `Migration20260613120000` + `SellerDTO`/`UpdateSellerDTO` types + query-config.
- **phone-otp.ts refactor**: `findMemberIdByPhone` is now member-only (login);
  new `isPhoneTaken` = member phone OR verified store phone (registration lock).
  request-otp `register` mode uses `isPhoneTaken`; `login` uses member-only.
- **Store-phone verify routes** (authenticated, seller-scoped via `seller_context`):
  `POST /vendor/sellers/me/phone/{request-otp,verify-otp}`. request-otp
  auto-verifies (no SMS) when the store phone == owner's login phone; errors
  `PHONE_ALREADY_REGISTERED` if owned by another; otherwise sends a code
  (actor_type `seller_phone`). verify-otp re-checks ownership (race) then sets
  `phone_verified_at`.
- **Reset on change**: `POST /vendor/sellers/:id` nulls `phone_verified_at` when
  the store phone changes (server-side; not a client-settable field).
- **Vendor UI**: `store-phone-verification.tsx` — verified/unverified badge +
  verify button + OTP FocusModal (resend + 60s). Wired into store general
  section. Hooks `useRequestSellerPhoneOtp` / `useVerifySellerPhoneOtp`. fa+en i18n.
- **Tests**: `auth/vendor/phone-otp.spec.ts` now **13/13 green** — verified store
  phone locks registration; **unverified does NOT**; store-phone verify with code;
  auto-verify when == login phone; PHONE_ALREADY_REGISTERED when owned by another.
- `bun run build` (types→core→client→vendor) green.

## Session 7 — Register name + phone-first store contact (2026-06-14)

#### Completed

- **Register collects first/last name again**: `PhoneAuthForm` gained optional
  `extraFields` (ReactNode shown on step 1) + `beforeRequest` (gate) props;
  register renders name inputs there, validates, and stores them in the register
  draft → onboarding lands them on the seller member (member already had the
  fields; no backend change for this part).
- **Phone-first store contact**: `seller.email` is now **nullable**
  (`Migration20260614120000`); `SellerDTO`/`CreateSellerDTO.email` optional;
  `CreateSellerAccount` validator email optional. Store info forms (onboarding
  `store-step` + settings `edit-store-form`) now require **phone** and make
  **email optional**; `useOnboarding` sends `email || undefined`. fa+en
  `*.validation.phoneRequired` added.
- `bun run build` (types→core→client→vendor) green; `auth/vendor` tests 14/14.
- Released `@mercurjs/{core,vendor}@2.1.2-dfactories.16`.

## Session 8 — Vendor/admin batch: invites by phone, docs, avatar, polish (2026-06-14)

Ten-item batch (all built; `bun run build` 7/7 green). Released
`@mercurjs/{core,vendor,admin}@2.1.2-dfactories.17`.

#### Completed

- **#1+#10 Invite by phone (OTP-native)**: `MemberInvite` gained `phone` (email
  nullable) + migration; invite forms (vendor + admin) collect phone+role;
  `VendorInviteMember`/`AdminInviteSellerMember` require phone. On phone OTP
  **verify**, pending invites for that phone are auto-accepted (member created +
  joined seller(s) with role); request-otp `login` passes if a pending invite
  exists. `member_invite.created` registered in the notification catalog (SMS
  only) with an array-payload resolver → routes the invite SMS (params:
  seller_name, role). Orchestrator now try/catches (a notification failure never
  breaks the domain op).
- **#6 Avatar**: `member.photo` (+migration, DTOs, upsert, `VendorUpdateMember`)
  + FileUpload in vendor edit-profile.
- **#7 Store documents**: `professional_details.business_license` +
  `health_permit` (+migration, DTOs, validators vendor+admin). Vendor sidebar
  `StoreDocumentsSection` (below payment) → `documents` RouteDrawer upload
  (image+PDF). Admin professional-details form gained the two URL fields.
- **#2** team list: name + phone columns. **#8** admin members box shows phone.
- **#3** media tip i18n. **#4** handle slug regex (edit-store + onboarding).
  **#5** currency hint reused with IRR guidance. **#9** onboarding success screen
  (+ login button) instead of silent redirect.
- Migrations: `Migration20260614130000` (member.photo, prof-details docs,
  member_invite.phone + index).
- **Fixed a pre-existing route bug**: an already-registered member can create a
  second store without member_email/member_phone.
- Tests: `auth/vendor` 14/14, `notification-settings` 4/4, `seller/vendor` 53/58
  (the 5 failures are **pre-existing** payment-details, red at .16 baseline too —
  verified by stash). Updated 2 seller specs for the new email-optional / phone
  invite behavior.

## Session 9 — Mercur 2.3.1 upgrade, closed out (2026-08-24)

Branch `dfactories/2.3.1`, merged into `develop` and pushed. Published
`@mercurjs/core@2.3.1-dfactories.1`; every other package stayed at
`2.3.1-dfactories.0`.

### What the upgrade carries

- **Merge of upstream `v2.3.1`** (Medusa 2.17.2 → 2.18.0), plus the fork's own
  fixes on top: RTL logical properties in 2.3.1's new UI, 299 Persian keys,
  admin variant-update no longer accepting prices, and an "Advanced" nav section
  for installation-added routes.
- **`fix(commission)`** — commission is charged on `subtotal - discount ×
  marketplaceShare`, floored at 0, where the share comes from the promotion's
  `cost_bearer` (no `promotion_cost` record at all = `marketplace` = commission
  on the post-discount amount). Before this, a seller running a promotion paid
  commission on money the customer never handed over.
- **`fix(store)`** — 2.3.1 dropped the visible-seller filter from
  `/store/products`, which left the cheapest-offer lookup as the only thing
  keeping a suspended or mid-closure producer's price off the catalogue. It now
  scopes to visible sellers.
- **`fix(review)`** — `Migration20260823041742` adds the columns a database that
  ran the reviews REGISTRY BLOCK never gets. Core's create is guarded by
  `if not exists`, so such a database skips it whole and `db:migrate` reports
  success against a table with no `status`.
- **Migration-name guard** — `packages/core/src/modules/migration-names.spec.ts`
  fails the build on a duplicate name, ours or an installed `@medusajs/*`
  module's. It exists because `shipping-option-type-delivery` squatted
  `Migration20260625000000`, the name Medusa 2.18's order module uses, and every
  cart completion then failed with `column t5.metadata does not exist`.

### Verified this session

`bun run build` (12/12), `bun run lint` (0 errors), `bun run test:unit` (15
core + 63 vendor + 1 admin), `bun run scripts/generate-i18n-schema.ts --check`,
and the publish gate `integration-tests/http/dfactories/` — 5 suites, 40 tests,
against local Postgres + Redis.

### Fixed while closing out

- The four regression specs written for this release lived in the domain folders,
  so the publish gate (which runs only `http/dfactories/`) never ran any of them.
  Moved.
- `store-reviews.spec.ts` asserted nothing: the route scopes the list to the
  caller's own reviews and the seeded review was never linked to the customer,
  so every assertion passed against an empty array. It now proves the field
  selection the storefront sends resolves `seller`, and pins `pending` as the
  status a new review is created with.
- The rehearsal script now reports review row counts, the review columns, and how
  many rows sit in the block-era review link tables.

### Also fixed while closing out (2026-08-24, later)

`resolvePromotionCostShares` is now a plain exported function alongside the
workflow step, released as `@mercurjs/core@2.3.1-dfactories.2`. The agent
referral commission in `dfactories-mp` is deducted from the same vendor net as
the platform commission and was still charging a plain post-discount base, so any
`store` or `shared` promotion would have had the two layers billing different
bases for one line while both reported success. The consumer side landed in
`dfactories-mp@a0c65da`.

### SHIPPED — 2026-08-25

Production migrated and all three repos are on `main`. Two things this release
had guarded against in theory turned out to be real on the production database:
`Migration20260625000000` on Medusa's `order` module only ran because the squatted
name was released by hand first (`tax_line_columns` read 4 afterwards), and the
block-era `review` table DID exist, so core's `create table if not exists` was
skipped whole and `Migration20260823041742` is what supplied `status`.

The review link handover was a no-op: `review` had 0 rows — production had never
had a single review — so the back-fill copied nothing. The mechanism still matters
anywhere that has data.

The automated deploy failed first, on `docker compose pull`, at
appleboy/ssh-action's undeclared 10-minute default. `set -e` aborted before the
migrator so nothing was touched; finished by hand on the server, and both deploy
workflows now set `command_timeout: 30m`.

A real cart completion was put through after the deploy and succeeded — which is
the end-to-end proof for the migration-name fix, since checkout is exactly where
`column t5.metadata does not exist` surfaced.

### Still open

- Nobody owns the review moderation queue yet; reviews default to `pending`.
- TECH_DEBT #47 (the server's intermittent ghcr.io TLS path) is unfixed.
- Dropping the empty block-era `*_reviews_review` tables is queued for the next
  `dfactories-mp` deploy — the script exists but is not in the image production
  currently runs, and it was not worth a release of its own.

### Superseded — was open before this shipped

**The production-clone rehearsal is being skipped — decided 2026-08-25.** It had
been recorded as mandatory. `mercur_231_rehearsal` locally is an empty schema
(0 orders, 0 sellers, 0 reviews, 21 MB), so nothing has ever been migrated
against real data: the maintenance window is unmeasured and the review link
handover has never moved a non-zero number of rows. `scripts/rehearse-231-migration.sh`
is still the cheapest way to retire that if a clone appears. The risk acceptance
and the pre-deploy backup that replaces it are written up in
`../dfactories-mp/docs/deploy-2.3.1.md`, which is also where the two one-time
deploy steps live.

## Required Artifacts (status)

- `claude-progress.md` -- this file (updated 2026-06-14, Session 8).
- `feature_list.json` -- present at repo root. Tracks 5 features (1 passing + 4 not_started for phone-auth/notifications).
- `session-handoff.md` -- present at repo root; updated 2026-06-12 with the phone-auth design handoff.
- `docs/features/phone-auth-and-notifications.md` -- design/decision record for the phone-auth + notification work.

## Definition Of Done (reminder)

A change is done only when:

- target behavior is implemented
- `bun run build` and `bun run lint` pass
- a relevant integration test was run (for behavior changes)
- evidence is recorded in this file
- the repo remains restartable from `bun install && bun run dev`

---

## Session 9 (2026-09-05) — shipment evidence on the fulfillment form

**What.** The vendor fulfillment modal now offers an optional video of the
dispatch, uploaded straight to object storage and recorded against the order.

Two of the seven return reasons this marketplace ships — «کسری» and «آسیب حین
حمل» — are claims about what was in the box when it left the factory, and
nothing settles them after the fact. Whichever way an operator rules, one side
is told their account was not believed. A clip of the sealed pallet, the carton
count and the waybill turns that into a question with an answer.

**It warns, it never blocks.** Refusing to let a factory dispatch an order
because an upload failed trades a real sale for a hypothetical dispute. The
consequence lives in the marketplace's returns policy instead — a missing clip
weighs against the producer on exactly those two reasons — which is the only
version of this that makes anyone actually film anything.

**Files**
- `packages/vendor/src/pages/orders/[id]/fulfillment/order-create-fulfillment-form/shipment-evidence-field.tsx` (new)
- `.../order-create-fulfillment-form.tsx` — renders the field; records the key
  AFTER `createOrderFulfillment` succeeds, inside its own `try`, so a failed
  recording can never fail a dispatch
- `packages/vendor/src/i18n/translations/{en,fa}.json` + `$schema.json`
- `.../__tests__/shipment-evidence-field.spec.ts` (new)

**Backend.** The two routes it calls (`POST .../shipment-evidence/upload-url`
and `POST .../shipment-evidence`) live in the consuming project
(`dfactories-mp`), not in core — they own a private bucket and a
`shipment_evidence` module. They are reached through `fetchQuery` rather than
`sdk`, because the fork's generated route map cannot know about a consumer's
custom routes; the single bare `fetch` left in the field is the presigned PUT to
object storage, which is not an API call at all and whose signature credentials
would break. A test asserts both of those facts.

**Evidence**
- `bun run lint` — clean.
- `bun run build` — 12/12 tasks successful.
- `bun run --filter='@mercurjs/vendor' test` — 14 files, 108 tests passing,
  including the new spec and the translation-schema validator (which caught the
  missing `$schema.json` entry first time round).

**Not done / next.** Not published. This needs the usual bump →
push `dfactories/**` → CI publish → bump the exact pin in `dfactories-mp` cycle
before the panel shows it anywhere but a local dev build.

## Session 10 (2026-09-21) — a restricted admin can use the panel, and `seller:read` stops carrying the IBAN

Two holes left open when RBAC enforcement shipped, both reported from the live
deployment and both reproduced before being touched.

### 1. A restricted admin landed on a crash page

Sign-in redirected to `/orders` unconditionally. The route declared no
permission and there was no route-level guard at all — only the sidebar was
filtered — so the order list mounted, asked for `order_group:read`, and threw
on its 403. A correctly configured account looked broken on its first screen,
and any bookmark to a refused URL did the same.

- `components/authentication/route-permission-guard` — pathless, wrapped
  around both layouts' children by `guarded()` in `get-route-map.tsx`, so it
  covers extension routes too. It resolves the requirement through the
  existing `permissionForPath` map, which a consumer already extends with
  `registerNavPermissions` — no per-route `handle.permissions` to keep in step.
- `components/utilities/no-access` — a refusal is not a fault, so it does not
  reuse `ErrorBoundary`. Names the missing permission.
- `routeAccess()` returns `pending` while the permission list loads. The
  sidebar guesses "visible" in that state and must; a route cannot, or the
  page mounts and throws before the answer lands.
- `pages/home` now redirects to the first entry of the operator's own sidebar
  instead of `/orders`, and renders `NoAccess` when there is none. `login` and
  the settings back-link point at `/` so that choice runs in one place.
- `useCoreRoutes` moved to `main-layout/core-routes.tsx` — the sidebar and the
  landing page need the same ordered list, and a second copy would drift. The
  extension-target generator read it from the old path and silently emitted an
  empty `NavItemRegistry`; it now throws instead of shipping one.

### 2. `seller:read` returned a producer's bank details

`seller_payment_details` was split out of `seller` for writes only.
`adminSellerFields` selects `*payment_details`, so every admin role that could
open the store list read every producer's IBAN — including the onboarding
operator role, whose entire point is that money is not its business.

`api/utils/hide-seller-payment-details.ts` drops the field from
`req.queryConfig.fields` unless the caller holds `seller_payment_details:read`,
so the value is never read out of the database. Appended to every entry of
`adminSellersMiddlewares`, so a route added later is covered by default.

Not done with the platform's `RBACFieldFilter`: it is gated behind the
`rbac_filter_fields` feature flag, which a deployment sets globally, and would
then filter relations on every route carrying an `entity` in its query config.

### Verification

- `bun run lint` clean; `bun run build` 12/12.
- Unit: admin 53, core 150, vendor 132, dashboard-shared 35, dashboard-sdk 3.
- `bun run test:integration:http -- --testPathPatterns="seller/"` — 175 passed,
  including the 5 new payment-details cases. With the middleware disabled and
  core rebuilt, 3 of those 5 fail and print the full IBAN, which is the bug.
- Driven in a browser against a real restricted session (`seller:read`,
  `seller:create`, `store:read`): sign-in lands on Stores, `/orders` renders
  the refusal naming `order:read`, and no `order-groups` request is made at
  all. A super admin still lands on Orders.

### Released

`@mercurjs/core 2.3.1-dfactories.24`, `@mercurjs/admin 2.3.1-dfactories.18`.

## Session 11 (2026-09-22) — the same leak on the vendor side

Left open above as "a product decision rather than a patch", then decided:
a store's bank details are for the people who run it.

Three query configs selected the relation by default, not one —
`retrieveVendorSellerQueryConfig` (`*payment_details`, so every seller read AND
every seller write's response) and `retrieveVendorMemberMeQueryConfig`
(`seller.payment_details.*`) on top of the admin config already closed. So every
member of a store read its IBAN whatever their seller role, the
assisted-onboarding operator included.

- `hide-seller-payment-details` now matches a `payment_details` path SEGMENT
  rather than a prefix, which is what reaches the nested vendor shape while
  still not sweeping up a future `payment_details_note`. Applied to
  `vendorSellersMiddlewares` and `vendorMembersMiddlewares` the same way as the
  admin ones.
- It works unchanged on the vendor side because `ensureSellerMiddleware`
  already puts the member's effective SELLER role in `app_metadata.roles` and
  maps an owner to Seller Administration — so an owner is never filtered out of
  their own bank details, and `hasPermission` is asked the same question in
  both panels.
- `SellerRole.ACCOUNTING` gains `seller_payment_details:read`. Its own
  description is "View billing and manage payment information", and it held no
  policy at all, so closing the read would otherwise have taken the details
  away from the one role that exists to look at them. Read only: changing where
  the money goes stays with the owner and Seller Administration.
  `ensureSellerDefaultRoles` runs on every vendor request and only ever adds, so
  existing installs pick the binding up without a migration.

### Verification

- `bun run lint` clean; `bun run build` 12/12; unit suites green (core 150,
  admin 53, vendor 132, shared 35, sdk 3).
- `--testPathPatterns="seller/"` 184 passed, including 9 new vendor cases;
  `--testPathPatterns="http/dfactories/"` 78 passed.
- Both halves shown to matter: with the guard disabled and core rebuilt, 6 of
  the 9 fail and return the IBAN; with the guard on but Accounting's grant
  removed, exactly the Accounting case fails.

### Released

`@mercurjs/core 2.3.1-dfactories.25`.

## Session 12 (2026-09-22) — Accounting may change the bank details, not only read them

Asked for directly after `.25` shipped read-only. `seller_payment_details:update`
reaches exactly one route, `POST /vendor/sellers/:id/payment-details`, and
nothing else in either panel declares that resource — so the grant is bounded
to the thing it names, and a store can put its finances in someone's hands
without making them a full Seller Administration. No readiness step gates bank
details either, and the vendor settings page does no client-side role check, so
the route's policy is the whole control.

Every other seat — Inventory, Orders, Support, the assisted-onboarding
operator — still holds neither half.

### Verification

- `--testPathPatterns="seller/"` 190 passed (6 more than `.25`: Accounting
  writes and reads back, the four other roles get 403, the owner still writes).
- lint clean, build 12/12, unit green (core 150, admin 53, vendor 132,
  shared 35, sdk 3).
- Removing the `update` key and rebuilding fails exactly the "lets Accounting
  change them" case and nothing else.

### Released

`@mercurjs/core 2.3.1-dfactories.26`.

## Session 13 (2026-09-23) — a product created in the vendor panel belongs to its creator

Found by a read-only production audit: of six products, the four oldest had a
`product_seller` row and the two created through `POST /vendor/products` had
none. `createProductsWorkflow` builds that link only from each product's
`seller_ids`; the vendor route passed the seller as `created_by` alone, which
feeds the audit trail and nothing else, and the `.strict()` validator meant no
client could supply it. The route now sets `seller_ids: [sellerId]` from the
session. The body still cannot name an owner.

Consequence worth knowing: `product_seller` is also the restriction allowlist
the vendor product lists read, so a product one seller creates is no longer
listed to other sellers. That is what the older, correctly-linked products
already did.

Found on the way: running more than a dozen suites in one `--runInBand` process
dies at ~2.5 GB (`JavaScript heap out of memory`, exit 134), hidden under the
test-utils connection noise. `test:integration:http` now recycles one serial
worker (`--maxWorkers=1 --workerIdleMemoryLimit=2048`, 6 GB heap). Both noise
lines are traced in `.claude/lessons.md`.

### Verification

- New `http/dfactories/vendor-product-owner.spec.ts` (3 cases): red on the
  unfixed build (no `product_seller` row), green after. It also pins that the
  admin route re-adding the same owner stays harmless — the Crawler importer
  still does that until it drops its workaround.
- 66 suites touching vendor-created products (collections, customer,
  dfactories, inventory, offer, order, payouts, price-lists, product*,
  promotions, reservation*, returns, sales-channels): 63 passed, 3 skipped by
  source, 0 failed — 434 tests. The same run crashed out of heap before the
  script change.
- lint clean, build 12/12, unit green, `release-pins.spec.ts` green,
  `bun install --frozen-lockfile` clean.

### Released

`@mercurjs/core 2.3.1-dfactories.27`.
