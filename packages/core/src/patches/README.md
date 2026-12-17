# patches

Unified diffs against Medusa internals that expose no hook, applied at boot.

Shipping these through a package manager is not an option: `templates/basic`
supports bun, yarn, pnpm and npm, whose patch mechanisms are mutually
incompatible (`patchedDependencies` / the `patch:` protocol / `patchedDependencies`
/ nothing native), and none of them reach a marketplace that installed
`@mercurjs/core` into an existing Medusa app.

So the diffs live here and are applied as a side effect of importing
`@mercurjs/core` (or `@mercurjs/core/workflows`), via `register.ts`. They travel
with the package version and arrive on a normal `@mercurjs/core` upgrade.

It has to be the import, not the `withMercur()` call: a config's imports are all
evaluated before any call in it, so a block imported next to `@mercurjs/core` in
`medusa-config.ts` would load core-flows unpatched, and a workflow composed from
unpatched source never gains the hooks a patch adds. Import `@mercurjs/core`
before anything that pulls in core-flows.

## How they are applied

**In memory, never to disk.** A server boot has no business mutating installed
packages, and workers would race each other doing it. `loader.ts` installs a
`.js` loader hook and compiles the patched source in place of the original on
first require. Every patch is registered before `applyMercurPatches` requires a
patched package: a file compiled once from its unpatched source stays unpatched
in whatever composed it, and while the reload below rescues a workflow module,
which re-registers under its id, a step's handler is held by every workflow
composed around it. `load-order.unit.spec.ts` fails when a patched file is first
compiled unpatched.

`@mercurjs/core` is not always the first thing to pull in a target package —
`@medusajs/test-utils` requires `@medusajs/core-flows` before it loads
`medusa-config` — so a patched file may already sit in the require cache with its
unpatched source. Those files (only those files, never the whole package) are
evicted and required again through the hook, and the fresh exports are copied
onto the evicted module's `exports` object: every index above the file
re-exports it through a getter over that object, so without the copy
`require("@medusajs/core-flows")` would keep returning the unpatched workflow.
Anything that already destructured the old value keeps it. A workflow module re-registers
itself under the same id on that second load, and since the reload replays the
same source, replacing the previous definition is the correct outcome: Medusa's
duplicate guard is relaxed for the duration of the reload, because generated step
ids make a second load of the same file compare unequal to the first.

Once every patch is registered, each patched package is required so a failure
shows up next to the patches. A package core cannot resolve is skipped:
`@medusajs/index` is a dependency of `@medusajs/medusa`, not of core, and its
patched file is a migration the migrator requires by path, through the override,
when it runs.

That covers Node's module loader. Jest has its own: it loads modules through its
own registry and never consults `Module._extensions`, so the override cannot fire
under test, and the eviction is skipped there (`JEST_WORKER_ID`): a reload under
Jest compiles no patched source, it only registers second instances of the
workflows and drops the hook handlers bound to the first. Left at that, the
patches are silently inert in every suite while the runtime still reports them
applied — tests would exercise different code than production, which is worse
than not patching at all.

`jest-transformer.ts` closes that gap by applying the same diff at transform
time. Register it ahead of the project transform and let the targeted files
through `transformIgnorePatterns` (see `integration-tests/jest.config.js`):

```js
transform: {
  "node_modules[\\/].*(core-flows[\\/]dist[\\/](cart|order|payment)|order[\\/]dist[\\/]utils)[\\/].*\\.js$":
    "@mercurjs/core/patches/jest-transformer",
  "^.+\\.[jt]s$": ["@swc/jest", { /* ... */ }],
},
transformIgnorePatterns: ["/node_modules/(?!.*(core-flows[\\/]dist[\\/](cart|order|payment)|order[\\/]dist[\\/]utils)[\\/])"],
```

Both paths funnel through `patchSourceForPath`, so a patch means the same thing
in either environment, and `jest-transformer.unit.spec.ts` fails if the test
environment ever stops seeing the core-flows patches. **Any other runner with
its own module registry — vitest, some bundlers — needs the same treatment, or
the patches will not apply there.**

The `@medusajs/index` patch is the one exception. Its target is a migration, and
the patterns above do not route `@medusajs/index` through the transformer, so
suites run that migration unpatched. That is accepted because a suite's
database is new: the index module migrates before the project's own modules
create their tables, and no table of Mercur's or Medusa's matches its pattern, so
its `DROP` has nothing to reach. `index-migration.unit.spec.ts` checks the
transformer's output for that file directly.

Because nothing is written, a patch that a user *also* applied through their own
package manager is detected and skipped rather than treated as a conflict.

## Lifecycle

- **already applied** — every hunk reverses cleanly, so the patch is skipped.
  Someone may have applied the same diff through their own package manager.
- **stale** — a hunk no longer matches its context: boot fails, naming the patch
  and the bug that skipping it would restore.
- **out of range** — the copy this project resolves is outside the patch's
  `compatible` range: boot fails with the installed version. Incidental copies in
  a shared package-manager store are skipped rather than fatal.
- **applied** — one log line per patch, with the number of copies touched, at
  `debug` through Medusa's logger. The default `LOG_LEVEL` (`http`) hides it;
  run with `LOG_LEVEL=debug` to see it in the console or in `LOG_FILE`.

The diff's own context is the real guard: if upstream moves the code, the hunk
stops matching and boot fails with the patch name and the bug it corrects. The
`compatible` range in `manifest.ts` only turns a known-incompatible bump into a
clearer message than a failed hunk.

## Adding a patch

1. Copy the target package's file out of `node_modules`, edit it, and
   `git diff --no-index` the pair. Paths in the patch are relative to the package
   root (`dist/...`).
2. Name the file `<package>@<version-generated-from>.patch`, with `/` in the
   package name written as `+`. A second patch to the same package adds a topic:
   `<package>@<version>-<topic>.patch`.
3. Add an entry to `PATCHES` in `manifest.ts`.
4. Mark each change with a `// MERCUR:` comment saying *why*. Someone reading the
   patched file in `node_modules` while debugging needs that. The marker goes on
   the hunk that carries the change; a hunk that only serves it has none: the
   `.d.ts` hunks that type a new hook (delivery, payment hooks), and the first
   hunk of the seller-promotion-scope patch (the `seller.id` field and the two
   `let`s that the marked hunk below it uses). The `@medusajs/index` hunk has
   none either: the line it changes is SQL inside a template literal, where `//`
   is not a comment but part of the statement sent to Postgres. Its why is the
   manifest's `reason`, which the boot error and the skip warning print.

`bun run test:unit` covers every patch in the manifest: that it still applies to
each in-range copy, that it reverses cleanly, and that a drifted context is
refused rather than relocated. That suite is the drift gate — run it on every
Medusa bump.

Keep patches small. A large one means the change belongs in a Mercur workflow or
upstream in Medusa, not here.

## Escape hatch

```bash
MERCUR_DISABLED_PATCHES="@medusajs+core-flows@2.18.0.patch" medusa develop
```

Comma separated. It is read from the process environment when `@mercurjs/core`
is imported, so it must be set before `medusa-config.ts` is evaluated — a `.env`
loaded by `loadEnv()` inside the config is too late. The older
`projectConfig.mercur.disabledPatches` is read after the patches are applied, so
listing a patch only there fails the boot with a pointer to the variable.

Skipping a patch restores the upstream bug it corrects; the reason is logged.

## Current patches

- **`@medusajs+core-flows@2.18.0.patch`** — disables the orphan-profile cleanup in
  `refreshCartShippingMethodsWorkflow`. Upstream deletes a shipping method whose
  profile is not required by any cart item, deriving that set from each item's
  master product; in Mercur the shipping profile belongs to the offer (the
  product link is one-to-one and the first offerer wins it), so in a
  multi-seller cart holding a co-sold product every other seller's method is
  judged orphaned and checkout fails. See
  https://github.com/mercurjs/mercur/issues/1442.

  The cleanup is disabled rather than re-derived from the offer because the
  offer is not present on the cart this workflow receives: `refreshCartItems`
  refetches with a field list it captured by reference at module-load time, so
  adding a field to that list no longer reaches the already-composed workflow.

  A genuinely orphaned method is dropped by Mercur's own cart flows instead:
  every cart refresh removes the method of a seller with no items left
  (`removeOrphanSellerShippingMethods`, from `refreshCartItemsWorkflow`'s
  `setPricingContext` hook), and completion refuses one that got past it
  (`validateSellerCartShippingStep`). Both are pinned in
  `integration-tests/http/offer/cart/multi-seller-shipping-methods.spec.ts`.

<<<<<<< HEAD
- **`@medusajs+core-flows@2.22.0-payment-hooks.patch`** — adds the
  `paymentCaptured` and `paymentRefunded` hooks to `capturePaymentWorkflow` and
  `refundPaymentWorkflow`, which end in an event and expose no hook, unlike
  `createOrderWorkflow` and `cancelOrderWorkflow`. A ledger that must record
  every capture and refund inside the movement's own transaction, with
  compensation, needs them; the event fires after commit. The refund hook carries
  `is_replay`: a replay moved no funds. The same patch lets `refundPaymentWorkflow`
  take an `order_id` for a payment whose collection is not linked to an order (a
  cart's, shared by its orders while `split_order_payments` is off): upstream finds
  the order through that link only and refuses everything else, and an unresolved
  id would have queried orders unfiltered. Such a refund's order transaction is the
  caller's to book (`refundOrderPaymentWorkflow`), as `capturePaymentWorkflow`
  leaves an unlinked capture's. A canceled order gets no refund credit line: the
  credit line is an order change, which a canceled order refuses, and upstream
  writes it after the money has moved; such an order's cancel refunded nothing,
  so its refund comes after the cancel. It lives in this patch because the loader
  keeps one patched source per file: a second patch on `refund-payment.js` would
  drop the first.

- **`@medusajs+core-flows@2.21.2-seller-promotion-scope.patch`** — scopes
  `prepareAdjustmentsFromPromotionActionsStep` to the promotion's seller. The
  promotion module computes adjustments for the whole cart and every cart refresh
  goes through this step, so without it a seller's promotion lands on other
  sellers' line items and shipping methods. A promotion with no seller link is
  the platform's and still discounts anything. See GHSA-w4vq-6jvh-cfpg.

- **`@medusajs+core-flows@2.20.1-delivery-hook.patch`** — adds the
  `fulfillmentDelivered` hook to `markOrderFulfillmentAsDeliveredWorkflow`.
  Delivery is where a marketplace releases the seller's money from pending to
  payable, and that release must run in the delivery's own transaction, with
  compensation.

- **`@medusajs+core-flows@2.22.3-line-offer-price.patch`** — prices each cart
=======
- **`@medusajs+core-flows@2.18.0-line-offer-price.patch`** — prices each cart
>>>>>>> origin/dfactories/2.3.1
  line with its own offer. The offers of a variant share its price set and are
  told apart by an `offer_id` rule; `getVariantsAndItemsWithPrices` builds every
  line's context from one base, and the refresh's `setPricingContext` hook
  (`workflows/cart/hooks/set-pricing-context.ts`) puts every offer of the cart in
  it, so on each refresh all lines of a variant sold by two offers took the
  cheaper offer's price (the pricing module orders matching prices by amount).
<<<<<<< HEAD
  The line's offer comes from `offer_id` or `metadata.offer_id`,
  both set by the store's add-to-cart route; a line with neither keeps the
  shared context. Medusa's line update replaces the metadata with the client's,
  so the store's line update writes the line's own offer back into it
  (`api/store/carts/middlewares.ts`). The patch covers a forced refresh only: a
  quantity change is priced by the update hook, which names the line's own
  offer. Pinned in `integration-tests/http/offer/cart/cart.spec.ts`.

- **`@medusajs+index@2.22.3.patch`** — `Migration20250515161913` means to drop
  the index module's own old tables, `LIKE 'cat\_%'`, but in its JS template
  literal `\_` is just `_`, so Postgres receives `cat_%`, where `_` matches any
  character: the first `db:migrate` that meets the index module drops, CASCADE,
  every public table outside its own list whose name starts with "cat" and goes
  on (a project's `category_*` tables). The patch doubles the backslash. Its hunk
  has no marker and Jest does not see it (both above).

Each is removable once Medusa ships the equivalent fix or hook.
=======
  The line's offer comes from `offer_id` or `metadata.offer_id`, both set by the
  store's add-to-cart route; a line with neither keeps the shared context.
  Medusa's line update replaces the metadata with the client's, so the store's
  line update writes the line's own offer back into it
  (`api/store/carts/middlewares.ts`). The patch covers a forced refresh only: a
  quantity change is priced by the update hook, which names the line's own
  offer. Pinned in `integration-tests/http/dfactories/cart-shared-variant-prices.spec.ts`.

- **`@medusajs+core-flows@2.18.0-seller-promotion-scope.patch`** — scopes
  `prepareAdjustmentsFromPromotionActionsStep` to the promotion's seller. The
  promotion module computes adjustments for the whole cart and every cart refresh
  goes through this step (`refreshCartItemsWorkflow` → `updateCartPromotionsWorkflow`),
  so without it a seller's promotion lands on other sellers' line items and
  shipping methods: on any cart change for a promotion code, and from the start
  for an automatic promotion. A promotion with no seller link is the platform's
  and still discounts anything. A line is linked to its offer only at the end of
  the refresh that adds it (`hooks/before-refreshing-payment-collection.ts`), so
  until then its seller is read from the `metadata.offer_id` the store's
  add-to-cart route wrote, which is what that hook links; without it a store's
  automatic promotion skipped the line just added until the next cart change.
  The hunks of dfactories/2.4.1's 2.21.2 patch plus that fallback. A target the
  step cannot tie to a store gets no store promotion: an order line of an order
  edit, claim or exchange carrying promotions over, or of a draft order, is not
  a cart `line_item`. The split checkout drops any other store's adjustment a
  line or shipping method still carries (`complete-cart-with-split-orders.ts`).
  Pinned in `integration-tests/http/dfactories/seller-promotion-scope.spec.ts`.
  See GHSA-w4vq-6jvh-cfpg.

Removable once the equivalent fixes land upstream in Medusa.
>>>>>>> origin/dfactories/2.3.1
