# Lessons

### React-query options must never land in a detail hook's `query` slot

Detail hooks are `useX(id, query?, options?)` — the second argument is serialised
into the request's **query string**, not passed to `useQuery`. Calling
`useCollection(id, { initialData, enabled })` therefore issues
`GET /admin/collections/:id?initialData[collection][id]=…&enabled=true`, and the
backend validator rejects it with `400 Invalid request: Unrecognized fields:
'initialData, enabled'` — the detail page never loads. Pass `undefined` for the
query: `useCollection(id, undefined, { initialData, enabled })`.

The trap is that TypeScript does not catch it: the `query` parameter is typed
`Omit<InferClientInput<…>, "$id">`, which is permissive enough to swallow an
options object, and the hooks return `{ ...data, ...rest }` so the result type is
loose too. Only a live request reveals the bug.

Not every hook has a `query` slot. `useSalesChannel(id, options?)` and
`useStore(options?)` take options second **on purpose**, and list hooks are
`useX(query?, options?)` where second-arg options are correct. Always read the
hook definition before "fixing" a call site — adding a third argument to a
two-parameter hook is a compile error (`Expected 1-2 arguments, but got 3`).

### The integration suite runs against `.medusa/server`, not `src`

`integration-tests/` boots the app through the workspace package's export map,
which points at `packages/core/.medusa/server` — the compiled output. Editing
`packages/core/src` changes nothing until `bun run build` regenerates it, and
`--no-cache` on jest does not help because the stale code is on disk, not in a
cache.

What makes this expensive is that the evidence lies. The build emits inline
source maps, so every stack trace in the test log names
`packages/core/src/…/foo.ts` and the line numbers match the source you just
edited. It reads exactly like your change is running.

It cost a false green here while proving a regression spec actually gates its
bug: `src` was reverted to the pre-fix version, the spec still passed, and the
log's stack trace still showed the fixed function by name. Rebuilding after the
revert turned it red immediately.

**Any check of the form "does this spec fail without the fix?" has to rebuild
core after touching `src` — both on the way down and on the way back.** The
publish workflow gets this right for free (it runs `bun run build` before the
regression job); local runs do not.

### A step renamed inside `when()` rolls back with no input (Medusa before 2.22.7)

`createStep`'s `.if()`, which `when().then()` calls on every step inside it,
registers the handler built under the step's original name. A step given
`.config({ name })` there runs forward under the new name, but its compensation
looks its input up under the old one and gets `undefined`. Most steps read that
as "nothing to undo": `createRemoteLinkStep` returns early and the links stay.
The workflow error shows only the step that failed, so nothing points here.

It cost 82 live `product_attribute_value_link` rows in production, naming 10
products that failed creates had rolled back (`add-pa-value-links`, 2026-07-30
to 10-13). Fixed upstream in medusajs/medusa#17162, first released in 2.22.7
(2026-11-13); 2.18.0 and 2.22.3 both have it. Until then, a renamed step whose
rollback matters belongs outside `when()` (most steps no-op on an empty list),
or keeps its default name. The other attribute sites (`upd-pa-*`,
`rm-pa-dismiss-value-links`) moved out in `67b974491` (`fix/when-step-rollbacks`).
`payout/workflows/process-payout-for-webhook.ts` keeps its renames: each
webhook runs one step and nothing after it, so there is no rollback to lose.

### A version bump is a two-file change, and a failed publish reads green
`packages/registry` hard-pins `@mercurjs/*` versions, and bun resolves those
names to the workspace packages. Bump `packages/vendor` without moving the pin
and the pin can be satisfied by neither side — not the workspace (its version
moved on), not the registry (the name belongs to the workspace). `bun install`
stops with `No version matching "2.3.1-dfactories.6" found for specifier
"@mercurjs/vendor" (but package exists)` and the publish job dies at **Install**,
before anything is pushed.

Worse is how it reads from outside: the failing Publish job sits beside a green
**Lint** job on the same commit, so `gh run list --branch <b> --limit 1` returns
the sibling and answers `completed success`. Two releases in a row were reported
as published while the registry still held the previous version.

`packages/core/src/release-pins.spec.ts` now fails at the moment of the bump.
And never read a release's outcome from `--limit 1` — name the workflow
(`--workflow "Publish to Dfactories registry"`), or better, ask the registry:
`npm view @mercurjs/vendor versions --json --registry https://registry.dfactories.ir:4873/`.

### A host route page must never import the package barrel
`src/index.ts` is the panel shell; it imports `virtual:mercur/routes`, which
imports every route page the host defines. A page importing a component from the
barrel therefore closes a cycle onto itself, and the routes module names its
components at module scope — so one side throws `Cannot access 'RouteComponent20'
before initialization`, a variable that appears nowhere in the source.

A production build survives on the bundler's ordering. HMR does not: editing the
page killed the virtual module and left the panel blank until a manual reload.
Deep entries are the fix — `@mercurjs/vendor/inputs` reaches the same component
with no shell behind it (`grep virtual:mercur/routes dist/inputs.js` finds
nothing). Gated host-side in both panels.

### `.optional().transform()` turns an absent key into a written one

A validator field written as

```ts
z.union([z.string(), z.null()]).optional().transform((v) => (v == null ? null : norm(v)))
```

does **not** leave an absent key absent. Zod runs the transform with `undefined`,
so `parse({ name: "Store" })` returns `{ name: "Store", phone: null }` — and
these bodies are PATCH-shaped, spread straight into `updateSellersWorkflow`. The
first version of the phone guard shipped exactly that: every seller update that
did not mention the phone (a closure window, a status change, an `is_premium`
toggle) would have erased the store's number, and `withPhoneVerificationReset`
— which keys off `update.phone === undefined` — would have dropped the SMS
verification with it.

The transform has to hand `undefined` back unchanged, and the refine has to allow
it. Caught only because `optionalIranMobileField` was probed directly; nothing in
the regression suite asserted a field it never touches, which is precisely why
that class of bug is silent. Both a unit test (`phone.spec.ts`, "leaves an absent
field absent") and an HTTP one ("does not touch the phone when the update never
mentions it") now stand on it.

### A phone number is a credential here, and it has exactly two guards

Every account on this marketplace is opened by an SMS code, so a number that
cannot receive one is not a typo — it is an account nobody can ever sign in to.
A landline at registration took the sign-up and then locked the producer out.

The guard is `packages/core/src/api/utils/phone.ts` on the backend and
`@mercurjs/dashboard-shared`'s `lib/phone.ts` in the panels. Nothing else may
re-implement either: four hand-rolled copies of the normalizer existed before
this, and all four ignored Persian digits — the ۰۹… a Persian keyboard produces
was called invalid by the very form asking for it. `src/__tests__/phone-guard.spec.ts`
in both panels fails on a new `^09\d{9}$`, a new `normalizePhone`, or a `phone:`
zod field that is not the shared schema (address and staff-profile phones are
allowlisted there — a landline is a real number for a delivery contact).

And the phone field is only half of an operator's ability to fix an account: the
store and customer edit drawers demanded an email, which a phone-registered
account does not have, so neither could be saved at all. Keep both optional.

Three different phone numbers live in this system and only two of them are
credentials:

| field            | what it is                        | changing it must also…            |
| ---------------- | --------------------------------- | --------------------------------- |
| `member.phone`   | the vendor panel's sign-in number | move the phone-OTP identity       |
| `customer.phone` | the storefront's sign-in number   | move the phone-OTP identity       |
| `seller.phone`   | the store's public contact        | clear `phone_verified_at`         |

`utils/phone-login-identity.ts` does the first two (`POST /admin/members/:id/phone`,
`POST /admin/customers/:id/phone`) and `withPhoneVerificationReset` the third.
Writing the profile field alone is the bug that looks like a fix: the panel shows
the new number while the old one still opens the account.

### Two lines of noise in every integration log, and the crash that hides behind them

Every spec in `integration-tests/` logs a run of

    Connection Error: Connection ended unexpectedly      (knex/lib/logger.js:42)

between tests. It is not a database fault. `@medusajs/test-utils` 2.18 resets
the database between tests by restoring it from a template, and to do that
`medusa-test-runner-utils/postgres-template.js:65` runs `pg_terminate_backend`
on every connection the app under test holds; the app's knex pool logs each one
it loses. Test-harness behaviour, nothing in this repo triggers it, no hook to
silence it — upstream would have to drain the pool before terminating.

The other line,

    DeprecationWarning: Calling client.query() when the client is already
    executing a query is deprecated and will be removed in pg@9.0

traces (`--trace-deprecation`) to `knex/lib/execution/transaction.js:380` under
`@mikro-orm/knex/AbstractSqlConnection.js:227`: queries issued concurrently on one
transaction's client. It is how the framework's ORM layer runs, not something a
route here does, and it becomes a real failure only when pg 9 lands.

The trap is that both bury the line that matters. A run of many suites through
the old `--runInBand` script died with `FATAL ERROR: ... JavaScript heap out of
memory` and exit 134 at ~2.5 GB — every suite boots a full Medusa app in the same
process and nothing is reclaimed — and the log above the crash was nothing but
these two messages. The script now runs `--maxWorkers=1
--workerIdleMemoryLimit=2048` with a 6 GB heap: still serial, which the
per-suite database needs, but in a worker Jest recycles when it grows. dfactories-mp
hit and fixed the identical crash in its own suite (`b7e8bbe`).

### The integration runner turns SSL on for any database host but the word `localhost`

`@medusajs/test-utils` (`medusa-test-runner-utils/config.js`) sets
`databaseDriverOptions.connection.ssl` whenever the client URL does not contain
the string `localhost`. Pointing `DB_HOST` at `127.0.0.1` (to reach a throwaway
`postgres:16-alpine` container instead of Postgres.app on :5432) therefore asks
a server without SSL for SSL. The pool logs `Pg connection failed ... {}`
(the real error stringifies to `{}`), knex waits for its 60 s acquire timeout,
and every test fails with `Exceeded timeout of 120000 ms for a hook`. Use
`DB_HOST=localhost` with the container's port; the database the runner creates
appears on the container, never on :5432.

### `product_seller` names the maker, not who may sell

Since the owner's rule of 2026-12-14 every store may see and offer on every
published product. A `product_seller` row only names the store(s) an operator
made a product for: they see it while unpublished, and they (with the operator)
are the only stores that may file a change to it once published. A product a
store made itself through `POST /vendor/products` has no row at all since core
`.31`. So the link must never decide reads or offers: a vendor read that trims
"the store's products" by `product_seller` alone misses everything the store
made and every published product (the vendor collection list counted none of
them until `wrapCollectionsWithProducts` moved onto
`getProductIdsAccessibleToSeller`). Reads and offers use that helper as is;
product write routes pass `{ toChange: true }` (through
`ensureSellerCanAccessProduct`), and category, collection and sales-channel
link writes use `ensureSellerOwnsProduct`. Since the owner's decision of
2026-12-14 a category or collection link on a published master is filed as a
change request (`changeProductLinks`); only an unpublished product's is
written at once.

Only an approved (published) master reaches the other stores, and approval
is the operator's only while `MEDUSA_FF_PRODUCT_REQUEST` is on: with it off,
`POST /vendor/products` takes `status: "published"` and `submit` publishes at
once, so a store puts its own product in front of every other store. Check
the flag before reasoning about who sees what. A maker may not take a
product off a sales channel while another store sells it
(`resolveOfferedRemovals`, the same 400 as deleting it): the host's wishlist
lists only a channel's products.

### The shared test env turns the review queue off

`integration-tests/.env.test` sets `MEDUSA_FF_PRODUCT_REQUEST=false`, while
production runs the flag's default (on). With it off, every vendor edit to a
published product is confirmed as it is filed, so a spec that asserts "this
waits for the operator" passes or fails for the wrong reason. Such a spec sets
`process.env.MEDUSA_FF_PRODUCT_REQUEST = "true"` on its first line, before
any import.

### An edit to a published product is read against the store's own open request

`productEditUpdateProductWorkflow` compares each sent field with the value the
store's open request already holds (live where it holds none), and records
`previous_value` as live. A field sent back with its live value is therefore
recorded, and collapse drops it as taken back; a request left with nothing is
canceled in `stageProductChangeWorkflow`. Before this, a value equal to live
was skipped, so a store could never take a queued change back, and a save that
changed nothing opened an empty request.

The vendor panel's edit forms send every field, not just the touched ones. So
they open on `usePendingProduct` (live with the open request on top, both read
fresh): a form opened on live values would send the untouched fields back as
"set to live" and undo the store's earlier queued edits. A new form that saves
through `POST /vendor/products/:id` must do the same, and core and vendor must
ship together.

Variant edits (`productEditUpdateVariantsWorkflow`) work the same way, per
variant: a field is read against the request's `VARIANT_UPDATE` for that
variant, `options` compare as maps, and `images` is a delta that collapse nets
across saves and drops when it nets to nothing. The variant edit, media and
metadata routes open on `usePendingProductVariant`; the media form's delta must
be taken from the pending selection, or un-ticking a pending image sends an
empty delta the server can never net away. The diff must also load every field
a form sends: `thumbnail` was missing, so a resent thumbnail was always queued
and a cleared one (`null`) was silently lost.
