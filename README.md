# Roomwise API

Backend for Roomwise — a step-by-step renovation cost configurator: catalog,
styles, pricing formulas and coefficients stored in the database, saved
calculations, and an admin panel.

## Stack

- NestJS 11 (Express adapter), TypeScript 5
- PostgreSQL 17 via Prisma 7 (`@prisma/adapter-pg`)
- zod 4 + `nestjs-zod` for validation, `@nestjs/swagger` for OpenAPI
- Cloudinary for image storage
- pnpm workspaces (`apps/api`, `packages/*`)
- Biome 2 for linting and formatting
- Vitest 4 for testing
- lefthook + commitlint for git hooks and Conventional Commits

## Architecture and modules

The application lives in `apps/api/src` as a single NestJS app with modules
kept behind clear boundaries — a module never reads another module's tables
directly, only through its exported service.

- **`config`** — `env.ts` validates all environment variables with zod at
  startup and fails fast with a list of what's missing or invalid.
- **`common/prisma`** — `PrismaService`, a lazily-connecting `PrismaClient`
  wired to `@prisma/adapter-pg`.
- **`common/http`** — the shared error envelope (`{ error: { code, params,
  fields } }`), the exception filter that maps validation and throttling
  errors onto it, and the machine error codes.
- **`common/i18n`** — the `{ en, uk }` localized text schema, language
  resolution from `?lang`, and the check that blocks publishing content
  missing a translation.
- **`common/concurrency`** — optimistic concurrency: every editable entity
  carries a `revision`, and a stale one is rejected with `409
  STALE_REVISION`.
- **`common/pagination`** — the shared `page` / `pageSize` query schema and
  response envelope.
- **`common/throttling`** — the demo-account write and upload limiters
  (`DemoWriteThrottlerGuard`), on top of the global `@nestjs/throttler` rate
  limit.
- **`common/maintenance`** — the maintenance task registry and the
  `POST /internal/maintenance/run` endpoint that the scheduled workflow
  calls (see below).
- **`modules/auth`** — admin login and session handling: bcrypt password
  checks, account lockout after repeated failures, a JWT session id in an
  httpOnly cookie, the global admin guard, and the `@Public` /
  `@DenyDemo` decorators.
- **`modules/catalog`** — the catalog domain, split into sub-modules that
  the `catalog.module.ts` wires together:
  - `public` — the public, read-only catalog API used by the configurator
    (styles, room types, categories, products, engineering, options),
    cached per language for 30 seconds.
  - `room-types`, `categories`, `material-types`, `products`, `styles`,
    `engineering`, `options` — the admin CRUD for each entity, with the
    publish-time checks (translations, images, prices) described in the
    spec.
  - `images` — multipart upload, file-signature validation, and the
    Cloudinary integration.
  - `dataset` — upsert/replace of the demo dataset, shared by the seed
    script and the sandbox reset.
- **`modules/sandbox`** — orchestrates the public demo account: computing
  the next reset time, the daily reset transaction across catalog (and
  later pricing) data, and catching up on a missed reset.
- **`modules/cuts`** — construction cuts: it owns the `layer_templates` and
  `compatibility_rules` tables, with their admin endpoints, the dataset
  upsert/replace shared by the seed script and the sandbox reset, and the
  read of both tables for the pricing payload. It reads other modules only
  through their services (catalog for category and material type checks,
  pricing for base rule checks). Pricing, in turn, asks it which templates
  reference a rule. See [Construction cuts](#construction-cuts).
- **`modules/elements`** — renovation elements: it owns the `element_types`,
  `element_default_sets` and `element_settings` tables, serves them as
  `GET /public/elements`, edits them in the admin panel, applies their
  dataset in the seed and lays out the rooms of a saved snapshot. It reads
  room types only through the catalog service. See
  [Renovation elements](#renovation-elements).
- **`modules/projects`** — saved calculations and leads: immutable calculation
  snapshots and their versions, the `Idempotency-Key` handling for public
  writes, the lead inbox for the admin panel (with masking for the demo
  account), the editable retention settings, and the lead retention task.
  See [Saved calculations and leads](#saved-calculations-and-leads).
- **`modules/health`** — `GET /api/v1/health`, always `200`, used as the
  Render health check and to detect whether the database has woken up.

## Pricing model

Estimates are computed by [`@roomwise/calc-engine`](packages/calc-engine/README.md)
from one data set that the API publishes. That README describes the
renovation scope, the line components and the surface preparation in detail;
this section covers what the API stores and serves.

**Renovation scope.** A calculation is either `FULL` or `PARTIAL` (the
`Scope` enum). `FULL` estimates the whole apartment: it has a base cost,
priced engineering package items and material lines. `PARTIAL` estimates
only the selected rooms and surfaces, with no base and no package items, and
adds labor and surface preparation to each material line.

**Base cost from rules.** There is no table of base rates per square meter.
The base of a `FULL` estimate is built from `OBJECT` pricing rules marked
`baseComponent`, whose formulas use the room volumes, `finishLevel`
(`ROUGH`, `PRE_FINISH` or `LIVED_IN`), `scope` and coefficients.

**Pricing rules.** A rule has a `level`: `OBJECT`, `CATEGORY`,
`MATERIAL_TYPE` or `SURFACE`. A `SURFACE` rule prices the preparation of one
surface (`FLOOR`, `WALLS` or `CEILING`) and is unique per surface. Every
rule has a `costFormula`; category and material type rules may also have a
`laborFormula`. Formulas read rates as `coef.<key>`.

**Line components.** A material line is the sum of its components:
`MATERIAL`, `LABOR`, `PREP` and `ACCESSORY`. Accessories are accompanying
materials of a product line, such as laminate underlay or tile glue. Each
one is a coefficient in the `MATERIAL_EXTRA` group, and the component
records the `coefficientKey` it came from. When several categories share one
surface, the preparation is counted once and the other lines point at the
first one through `sharedWithCategoryId`.

**Coefficients.** A coefficient has a `key`, a localized `name` and `unit`,
a `value` and a `group` (`LABOR`, `PREPARATION`, `ROUGH_MATERIAL`,
`ENGINEERING` or `MATERIAL_EXTRA`). The admin panel
(`/api/v1/admin/pricing/coefficients`) can edit the name, value and group.
A rate is stored once, so changing it applies everywhere it is used: in rule
formulas, in accessories and in option prices.

**Options.** An option is priced either by a fixed `priceCents` or by
`priceCoefficientKeys`, a list of coefficients whose values are summed into
the unit price; exactly one of the two is set. `scopes` lists the renovation
scopes in which the option is available (both by default); in any other
scope the option's line fails with `OPTION_SCOPE_NOT_ALLOWED`.

**Limits.** The pricing limits cover the total area, the room count and the
room sides and height. `missingAreaHintSqm` is the threshold of the
`ROOMS_AREA_BELOW_TOTAL` warning in a `FULL` estimate: when the rooms add up
to less than the total area by more than this many square meters, the
configurator can tell the visitor how much is missing.

**Public payload.** `GET /api/v1/public/pricing-data` returns everything the
engine needs in one response: the exchange rate, limits, coefficients,
accessories, rules, room types, categories, material types, products,
package items and options. A content hash is its `version` and `ETag`; it
answers `304` to `If-None-Match` and is cached for 30 seconds. The API
rebuilds it when the catalog, the coefficients or the exchange rate change.
The web app passes this payload to `estimate`, so the payload shape and the
engine version that validates it have to match (see
[Releasing a pricing-data change](#releasing-a-pricing-data-change)).

## Saved calculations and leads

A visitor can save an estimate and get a link to it, recalculate it later, and
leave a request that references it. All public routes live under
`/api/v1/public`; texts follow `?lang=`.

| Route | Description |
| --- | --- |
| `POST /calculations` | Save a configuration as version 1 of a new calculation; returns the version and its `publicId` |
| `GET /calculations/{publicId}` | Latest version of a calculation |
| `GET /calculations/{publicId}/versions/{number}` | A specific version (a stable link) |
| `POST /calculations/{publicId}/versions` | Recalculate: body `{ basedOnVersion }` re-prices that version's configuration as a new version |
| `GET /leads/form-settings` | Retention period and the localized notice shown on the lead form |
| `POST /leads` | Submit a request for a saved version, or for an unsaved draft (saved together with the lead) |

**Snapshots.** Saving stores the configuration together with everything that
was shown: product names, prices, coefficients, the exchange rate, line items
and totals. A version is never changed afterwards — a database trigger rejects
updates — so an old link keeps showing the old numbers even if the catalog or
prices change. A recalculation always creates a new version; the previous one
is untouched, and every version lists its siblings.

**Price status on read.** Each read re-prices the stored configuration against
the current data and reports `priceStatus`: whether the total changed, the
saved and current totals, the difference in cents, and any products that are no
longer available. Nothing is written back. Saving with a stale
`clientPricingVersion` also returns a `priceDifference` between the total the
client displayed and the saved one.

**Expiry.** Every version gets an `expiresAt` of `calculationValidityDays`
(admin setting, default 14) after it was created. An expired version is still
readable and is marked `expired`; the client offers a recalculation.

**Idempotency.** `POST /calculations`, `POST /calculations/{publicId}/versions`
and `POST /leads` require an `Idempotency-Key` header (a UUID per user
action). A missing key is `428 IDEMPOTENCY_KEY_REQUIRED`; the same key with a
different body is `422 IDEMPOTENCY_KEY_REUSED`; a repeat with the same key and
body returns the original result instead of creating a second record. Keys are
kept for 24 hours.

**Leads.** A lead stores the contact details (a phone number is required and
validated, email and comment are optional), the consent text with its
timestamp, the locale, and whether the calculation had already expired when it
was submitted. Public routes never return lead data back; the response only
carries a `leadNumber`. A hidden `website` field works as a honeypot: when it
is filled, the API responds with a normal-looking `201` and a number but stores
nothing.

**Rate limits.** Per client IP, per hour: 20 saves and recalculations
together, 5 leads. Exceeding them returns `429 RATE_LIMITED`. See
[Client IP behind proxies](#client-ip-behind-proxies).

**Admin.** Leads are managed under `/api/v1/admin/leads`: a paginated list
(newest first, optional `status` filter; spam is hidden unless filtered for),
a detail view with the full calculation, status changes (`NEW`, `IN_PROGRESS`,
`DONE`, `REJECTED`, `SPAM`) with a recorded history, internal notes, and
deletion. Status changes use the shared `revision` check. The retention
period, the calculation validity period, and the lead form notice are edited
with `GET`/`PATCH /api/v1/admin/projects/settings`; the notice must contain
the `{days}` placeholder in both languages.

**Retention.** Leads are deleted automatically once they are older than
`leadRetentionDays` (default 30), together with their status history and
notes. The calculation a lead referenced is kept, so its link keeps working.
See [Scheduled maintenance](#scheduled-maintenance).

## Construction cuts

A cut splits the priced estimate lines of a room into construction layers
(floor, walls, ceiling) and checks them against compatibility rules. The
computation lives in [`@roomwise/calc-engine`](packages/calc-engine/README.md)
(`cuts()` and `cardTags()`); the API stores the templates and rules, serves
them in the pricing payload and edits them in the admin panel. The sum of a
room's `NEW` and `PROBLEM` layers equals its estimate lines to the cent.

**Layer templates.** A template (`layer_templates`, module `modules/cuts`)
describes the layers of one construction: a `surface` (`FLOOR`, `WALLS` or
`CEILING`), an optional `categoryId` or `materialTypeId` (never both), a
localized `name`, a `status` and 1 to 12 `layers`. The demo dataset is in
`apps/api/src/modules/cuts/dataset/data/layer-templates.ts`. There is at most
one published template per surface and category, per surface and material
type, and one generic template per surface (no category, no material type);
the database enforces it with partial unique indexes, and publishing a second
one fails with `TEMPLATE_TARGET_TAKEN`.

For a selection the engine takes the template of the surface by the product's
material type first, then by the selection's category, then the generic one.

A layer has a `key`, a localized `name`, a `hatch` material (wood, glue,
cable, screed, concrete, plaster, putty, paint, tile, gypsum, insulation,
pipe, air, membrane, brick), a `role` (`LAYER` or `INSERT`) and a `binding`
that ties it to the estimate:

- `FINISH` — the product itself; its thickness comes from the product's
  `thicknessMm`, so the layer carries no `thicknessMm`, `existingFrom` or
  `when`.
- `BASE` with a `ruleId` — a layer paid by that `baseComponent` pricing rule.
- `PREP`, optionally with a `ruleId` — the surface preparation. In a full
  renovation a `PREP` layer with a `ruleId` is included in that base rule
  like a `BASE` layer; in a partial one it still claims the preparation.
- `ACCESSORY` with a `coefficientKey` — an accessory of the product line.
- `OPTION` with an `optionId` — a layer that exists only where the option
  applies.
- `NONE` — a layer with no price (for example air).

Every layer other than `FINISH` needs `thicknessMm` (0.1 to 200).
`existingFrom` lists the finish levels at which the layer is already there,
and `when` limits the layer to rooms with (`heatedFloor: true`) or without
(`heatedFloor: false`) a heated floor, or to rooms where an option applies
(`optionId`).

A layer's status in the cut is one of `NEW`, `INCLUDED`, `EXISTING` and
`PROBLEM`. A layer bound to a base rule is `INCLUDED` in a full renovation
where the estimate has that rule's line, and `EXISTING` where the rule
charges nothing. Otherwise it is `EXISTING` when the configuration's finish
level is in `existingFrom` (and always for `BASE` layers in a partial
renovation), and `NEW` when not. A finish layer is `PROBLEM` when a
compatibility rule fired for it; its price does not change.

**Admin endpoints.** All require an admin session and change the pricing
payload cache (see below).

| Endpoint | Description |
| --- | --- |
| `GET /api/v1/admin/cuts/layer-templates`, `GET .../:id` | List (optional `surface` filter) and read templates |
| `POST /api/v1/admin/cuts/layer-templates` | Create; `422` for an unknown category, material type or rule |
| `PATCH /api/v1/admin/cuts/layer-templates/:id` | Update; `409 STALE_REVISION` on a stale `revision` |
| `POST /api/v1/admin/cuts/layer-templates/:id/status` | Publish or unpublish; `422` `TEMPLATE_TARGET_TAKEN` or `TRANSLATION_MISSING` |
| `DELETE /api/v1/admin/cuts/layer-templates/:id` | Delete; `409 TEMPLATE_PUBLISHED` for a published template |
| `GET`, `POST /api/v1/admin/cuts/compatibility-rules`, `GET`, `PATCH`, `DELETE .../:id` | Read and edit rules; `409 KEY_TAKEN` for a duplicate `key` |
| `PUT /api/v1/admin/cuts/compatibility-rules/order` | Reorder rules (`sortOrder`) |

A pricing rule that a layer template refers to through `BASE` or `PREP`
bindings cannot be deleted, nor can its `baseComponent` flag be cleared:
`DELETE /api/v1/admin/pricing/rules/:id` and the update answer `409
RULE_REFERENCED_BY_LAYER_TEMPLATE`, with the template ids in `params`.

**Compatibility rules.** A rule (`compatibility_rules`) has a unique `key`,
a `severity`, a `subject` (a `surface`, optionally narrowed to a category or
a material type), a `context`, a `requires` condition, a localized `message`
(`title`, `text`, `suggestion`), a `tag` (`ok` and `bad` texts), an `enabled`
flag and a `sortOrder`.

- `requires` checks one attribute of the product: `heatedFloorCompatible` or
  `moistureResistant` (boolean, `equals`) or `maxWeightKgSqm` (number,
  `max`). `moistureResistant` and `maxWeightKgSqm` live in the product's
  `compatAttributes` (JSON); `heatedFloorCompatible` is the product column of
  the same name. A product without the attribute is skipped by the rule.
- `context` narrows where the rule applies: `heatedFloor` (rooms with a
  heated floor), `roomTypeCodes`, `layerKeys` (the construction has an active
  layer with one of the keys), `surfaceLayerKeys` (any construction of the
  same surface in the room, including the checked one, has such a layer) and
  `optionIds`.
- `severity: PROBLEM` marks the finish layer `PROBLEM` and adds a numbered
  remark with the messages of all fired rules, ordered by `sortOrder`, then
  `key`; the remark offers a `replacement`, the available product of the
  same category that passes the rules and changes the estimate the least,
  with the change in `deltaCents`. `severity: HINT` only adds an entry to
  `hints`.
- Product cards get tags from the rules of severity `PROBLEM` (`cardTags()`,
  the `tag.ok` or `tag.bad` text).

**Surface preparation.** A material type has `surfacePrep`: `FULL` (default;
the finish needs plaster and putty), `PUTTY` (putty only) or `NONE` (no
preparation). The engine splits the preparation of a surface into a plaster
part and a putty part, reported as `PREP` components with `prepPart`
`PLASTER` or `PUTTY`, and in a partial renovation divides it between the
constructions of the surface by area share. Rule formulas see the share
through `plasterArea` and `puttyArea` (surface rules) and the object
variables `roomsPlasterWallArea`, `roomsPuttyWallArea`,
`roomsPlasterCeilingArea` and `roomsPuttyCeilingArea`.

**Pricing payload.** `GET /api/v1/public/pricing-data` also carries the
published layer templates, the enabled compatibility rules and, per product,
`thicknessMm` and `attributes`. These keys are optional for the engine, so a
payload without them still parses.

## Renovation elements

Elements are the doors, windows, arches, balcony blocks, skirting, casings and
window sills of a room. They are drawn on the room plan and do not change the
estimate. The layout is computed by
[`@roomwise/calc-engine`](packages/calc-engine/README.md) (`layoutRoom()` and
`resolveRoomElements()`); the API stores the element catalog, serves it and
edits it in the admin panel.

**Catalog.** An element type (`element_types`) has a `kind`, a localized
`name`, `widthMm` and `heightMm` ranges (`min`, `default`, `max`), `depthMm`,
`bottomMm`, optional placement `constraints` and an `enabled` flag. A default
set (`element_default_sets`) lists the types and quantities a new room of a
room type starts with. `element_settings` holds the wall thickness of the plan
(120 mm by default). The demo dataset is in
`apps/api/src/modules/elements/dataset/data`.

**Public API.** `GET /api/v1/public/elements` returns the enabled types, the
default sets of the existing room types (without disabled types) and the
settings. A content hash is its `version` and `ETag`, and the response is
cached for 30 seconds, like the catalog.

**Admin API.** `GET /admin/elements/types`, `GET` and `PATCH
/admin/elements/types/{id}`, `GET /admin/elements/default-sets`, `PUT
/admin/elements/default-sets/{roomTypeId}`, and `GET` and `PATCH
/admin/elements/settings`. Writes check `revision` and are denied for the demo
account.

**Snapshots.** Saving a calculation stores the layout of every room, the wall
thickness and the names of the element types used (snapshot schema v4). A
recalculation keeps the elements of the version it is based on, so the plan of
a saved calculation does not change when the element catalog does.

## Scripts

Run from the repository root unless noted.

| Command | Description |
| --- | --- |
| `pnpm lint` | Biome check across the workspace |
| `pnpm format` | Biome check with `--write` across the workspace |
| `pnpm typecheck` | Typecheck `packages/calc-engine`, then `apps/api` |
| `pnpm test` | Run unit tests (Vitest) |
| `pnpm build` | Build `packages/calc-engine`, then `apps/api` |
| `pnpm --filter api test:e2e` | Run end-to-end tests against Postgres |
| `pnpm --filter api start:dev` | Run the API with hot reload |
| `pnpm --filter api start:prod` | Run the built app (`dist/main.js`) |
| `pnpm --filter api prisma:generate` | Generate the Prisma client |
| `pnpm --filter api prisma:migrate` | Create/apply a dev migration |
| `pnpm --filter api exec prisma migrate deploy --config prisma.config.ts` | Apply pending migrations without creating new ones (used in CI and deploys) |
| `pnpm --filter api db:seed` | Upsert the demo dataset (idempotent) |
| `pnpm --filter api seed:images` | Upload demo dataset images to Cloudinary |
| `pnpm --filter api admin:create --login <login>` | Create an administrator (password read from stdin) |
| `pnpm --filter api sandbox:due` | Make the sandbox reset due now, for local verification |
| `pnpm --filter api openapi:generate` | Regenerate `apps/api/openapi.json` |
| `pnpm --filter api openapi:check` | Fail if `openapi.json` is out of date |

`sandbox:due` only runs against a local `DATABASE_URL` (it refuses anything
else) and won't be picked up by an already-running server until it's
restarted, since the sandbox schedule caches `nextResetAt` in memory.

## Environment variables

Validated by `apps/api/src/config/env.ts` at startup; the process exits with
a list of missing or invalid variables if validation fails. `.env.example`
lists every key without values.

| Variable | Required | Default | Meaning |
| --- | --- | --- | --- |
| `NODE_ENV` | No | `development` | `development`, `test`, or `production` |
| `DATABASE_URL` | Yes | — | Pooled PostgreSQL connection string, used at runtime |
| `DIRECT_URL` | Yes | — | Direct (non-pooled) PostgreSQL connection string, used by Prisma CLI/migrations |
| `JWT_SECRET` | Yes | — | Secret for signing admin session JWTs, at least 32 characters |
| `CORS_ORIGIN` | Yes | — | Comma-separated list of allowed origins |
| `CLOUDINARY_URL` | Yes | — | Cloudinary URL (`cloudinary://key:secret@cloud_name`) for image storage |
| `SENTRY_DSN` | No | — (disabled) | Sentry DSN; error tracking is off when unset |
| `MAINTENANCE_TOKEN` | Yes | — | Shared secret for `POST /internal/maintenance/run`, at least 32 characters |
| `DEMO_ADMIN_LOGIN` | Yes | — | Login for the public sandbox demo admin account |
| `DEMO_ADMIN_PASSWORD` | Yes | — | Password for the demo admin account, at least 12 characters |
| `SANDBOX_RESET_TIME` | Yes | — | Daily sandbox reset time, `HH:mm` |
| `SANDBOX_TIMEZONE` | Yes | — | IANA timezone the reset time is interpreted in |
| `PORT` | No | `3000` | Port the HTTP server listens on |
| `TRUST_PROXY_HOPS` | No | `1` | Number of trusted reverse-proxy hops in front of the app (affects `X-Forwarded-For` parsing); `3` on Render, see [Client IP behind proxies](#client-ip-behind-proxies) |
| `API_PROXY_SECRET` | No | — (disabled) | Shared secret the web app sends in `x-roomwise-proxy-secret` so `x-vercel-forwarded-for` is trusted; at least 32 characters, must equal the web app's `API_PROXY_SECRET` on Vercel |
| `NBU_API_URL` | No | `https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange` | Base URL of the National Bank of Ukraine exchange-rate API |

## Local setup

```bash
pnpm install
docker compose up -d
```

Copy `apps/api/.env.example` to `apps/api/.env` and fill it in. To match
`docker-compose.yml`, use:

```
DATABASE_URL=postgresql://roomwise:roomwise@localhost:5432/roomwise
DIRECT_URL=postgresql://roomwise:roomwise@localhost:5432/roomwise
```

Then:

```bash
pnpm --filter api prisma:generate
pnpm --filter api exec prisma migrate deploy --config prisma.config.ts
pnpm --filter api db:seed
pnpm --filter api admin:create --login owner
pnpm --filter api start:dev
```

`admin:create` reads the password from stdin. Administrators are created
only this way; the API has no public registration.

The app runs at `http://localhost:3000` (or your `PORT`), under the
`/api/v1` prefix.

### Tests

Unit tests run against mocked dependencies:

```bash
pnpm test
```

End-to-end tests run against a real Postgres database whose name must end
with `_test` — this is enforced so a misconfigured `DATABASE_URL` can never
point end-to-end tests at real data:

```bash
docker compose exec postgres createdb -U roomwise roomwise_test
DATABASE_URL=postgresql://roomwise:roomwise@localhost:5432/roomwise_test \
DIRECT_URL=postgresql://roomwise:roomwise@localhost:5432/roomwise_test \
pnpm --filter api test:e2e
```

## OpenAPI

The OpenAPI document is generated from the same zod schemas used for
request/response validation and is committed at `apps/api/openapi.json`; CI
fails if it's out of date (`pnpm --filter api openapi:check`). Regenerate it
with `pnpm --filter api openapi:generate` after changing any DTO.

Interactive docs are served at `/api/docs` (Swagger UI) — outside of
`NODE_ENV=production`, where the docs route is not mounted at all.

## Deployment

### Render

`render.yaml` at the repository root defines a single free web service
(`runtime: node`). The build step installs dependencies, generates the
Prisma client, builds the app, and applies pending migrations before the
new version goes live:

```
pnpm install --frozen-lockfile --prod=false
pnpm --filter api prisma:generate
pnpm build
pnpm --filter api exec prisma migrate deploy --config prisma.config.ts
```

`--prod=false` is required: Render sets `NODE_ENV=production` for the build
too, and pnpm treats that as an implicit `--prod` unless overridden, which
would skip `devDependencies` — and `@nestjs/cli`, `prisma`, and `typescript`
(needed to build and migrate) are all devDependencies of `apps/api`.

The start command runs the built app (`pnpm --filter api run start:prod`,
i.e. `node dist/main.js`), and `healthCheckPath` is `/api/v1/health`. Auto
deploy watches the `main` branch — `develop` is where day-to-day work
happens; only what's merged into `main` (a release) gets deployed.

Render assigns its own `PORT` and the app already reads it from the
environment, so `PORT` isn't set in `render.yaml`. Secrets and
environment-specific values are declared with `sync: false` and filled in
once in the Render dashboard, never committed.

The pinned pnpm version (`packageManager` in the root `package.json`) is
expected to be picked up by Render automatically from that field together
with `pnpm-lock.yaml`, the same way it already resolves the Node version
from `.nvmrc`/`engines`. This should be confirmed on the first deploy build
log; if the wrong pnpm version is used, avoid reflexively adding `corepack
enable` to the build command — Render's Node image ships pnpm at a fixed,
read-only path, and `corepack enable` trying to replace it is a known
source of build failures on Render.

#### Client IP behind proxies

Per-IP rate limits (estimates, saves, leads) key on the client address, so
`req.ip` has to be the visitor and not a proxy. Measured on production
(2026-10-26), the `X-Forwarded-For` header the app receives is:

- direct to Render: `<client>, <cloudflare>, <render internal 10.x>`
- through the Vercel rewrite: `<client>, <vercel egress>, <cloudflare>, <render internal 10.x>`

Express counts trusted hops from the right, so `TRUST_PROXY_HOPS=3` in
`render.yaml` yields `<client>` on the direct path. Entries a caller supplies
are kept at the left of the header, so 3 is not spoofable, while a higher value
would let clients pick their own IP and bypass the limits.

On the Vercel path the same value yields the Vercel egress address, shared by
all visitors. Vercel overwrites `x-vercel-forwarded-for` with the real client
IP, but a caller reaching Render directly can send any value in that header. The
app therefore trusts it only when the request also carries
`x-roomwise-proxy-secret` equal to `API_PROXY_SECRET`, which the web app's
`proxy.ts` adds to every `/api/*` request before the rewrite. Without a matching
secret the header is ignored and `req.ip` is used. The secret is required in
production and redacted from logs.

To re-verify after a hosting change, send a request with an `x-request-id`
header, find that request in the Render logs and read
`req.headers.x-forwarded-for`. Count the entries after the client address and
update `TRUST_PROXY_HOPS` if the number changed.

### Database: Neon

PostgreSQL runs on Neon, with separate branches for `dev` and `prod`.
`DATABASE_URL` is the pooled connection string (used at runtime),
`DIRECT_URL` is the direct one (used by Prisma CLI for migrations).

### First deploy

The Render build only runs migrations — it doesn't seed data, since
`tsx` (used to run the seed and admin-creation scripts) is a
devDependency, not something the running service needs. After the first
deploy, run once from a local checkout with the Neon `prod` branch's
`DATABASE_URL`/`DIRECT_URL` (plus `CLOUDINARY_URL`, `DEMO_ADMIN_LOGIN`,
`DEMO_ADMIN_PASSWORD`) set to the production values:

```bash
pnpm --filter api db:seed
pnpm --filter api seed:images
pnpm --filter api admin:create --login owner
```

Render never runs the seed, on the first deploy or later. `db:seed`
(`apps/api/prisma/seed/seed.ts`) is always a manual step against the Neon
`prod` branch. It applies the catalog dataset, then the pricing dataset,
then the cuts dataset, then the elements dataset, each in its own
transaction, and ensures the demo admin. It is safe to repeat, but it does overwrite data that was edited in the admin panel:

- Catalog: the entities in the dataset (room types, material types,
  categories, products, styles, engineering package items, options and
  their images) are matched by id and all their fields are overwritten.
  Their product images, attributes, style default materials and option room
  types are deleted and inserted again. Entities that are not in the
  dataset are left alone.
- Coefficients: an existing coefficient keeps its stored `value`, so rates
  changed in the admin panel survive. Its name, unit and group are
  refreshed from the dataset. New keys are created with the dataset value.
- Pricing rules: matched by target (the id for `OBJECT` rules, the surface
  for `SURFACE` rules, the category and material type otherwise). The
  formulas and all other fields are overwritten by the dataset, and rules
  that do not exist yet are created.
- Pricing limits: overwritten by the dataset.
- Cuts: a layer template is matched by its target (surface, category,
  material type), taking the published template of that target over the id,
  and a compatibility rule by `key` (then by id). Both are overwritten by
  the dataset, including their `revision`. Templates and rules that are not
  in the dataset are left alone.
- Elements: element types are matched by `kind`, default sets by room type,
  settings by their single row. A row edited in the admin panel is skipped,
  so admin changes survive; the rest is overwritten by the dataset. Default
  sets of room types that do not exist yet are skipped.

The order matters. The database has no foreign keys from layer templates to
categories, material types or pricing rules, but the dataset refers to their
ids: the layers of a template bind to base pricing rules, and its target is a
category or a material type. Catalog and pricing have to be in place before
the cuts dataset, which is why `db:seed` applies them in that order. The elements
dataset goes last: its default sets refer to room types by code. The seed
also writes `surfacePrep` of material types and `thicknessMm` and
`compatAttributes` of products, as part of the catalog dataset.

### Releasing a pricing-data change

When the shape of `GET /api/v1/public/pricing-data` changes, the API and the
web app have to ship in one window: the deployed web app pins
`@roomwise/calc-engine`, so it is built for the old payload shape and the
new one is built for the new engine.

1. Merge `develop` into `main` in this repository. Render builds the service
   and applies the migrations (`prisma migrate deploy`), including the
   construction cuts tables and the `surfacePrep` column of material types.
2. Right after that, run `pnpm --filter api db:seed --without-demo-admin`
   against the Neon `prod` branch, so the new rules, limits, coefficients,
   layer templates, compatibility rules and element types land. Catalog,
   pricing, cuts and elements are applied in this order; do not seed the cuts dataset by itself before
   the catalog and pricing data it refers to exist. Never seed production
   without the flag: the demo admin step resets the production demo login
   to the credentials of the local `.env`.
3. Immediately release `develop` into `main` in `roomwise-web` (Vercel).
4. Check that `GET /api/v1/public/pricing-data` on production contains
   `missingAreaHintSqm` in `limits`, then run an estimate in both scopes,
   `FULL` and `PARTIAL`, on the production site. Check that
   `GET /api/v1/public/elements` returns the element types and the default
   sets, and that a saved calculation shows the room plan.

The API keeps the pricing payload in memory. Changes made through the API
(catalog, coefficients, pricing rules, layer templates, compatibility rules,
the exchange rate) drop it, but the seed runs outside the service and does
not. If `pricing-data` was requested between the deploy and the seed, restart
the Render service after the seed to drop the stale copy; this applies to
the cuts data as well, since the first request after the deploy would
otherwise serve a payload without the templates and rules.

Before the real release, try the seed on a Neon branch created from `prod`
and compare the coefficient values before and after: they must not change
for existing keys.

### Scheduled maintenance

Render's free plan sleeps the service after 15 minutes of inactivity, so an
in-process scheduler wouldn't fire reliably. Instead,
`.github/workflows/maintenance.yml` runs on a daily schedule (and can be
triggered manually) and calls `POST /api/v1/internal/maintenance/run`,
which wakes the service and runs any due maintenance task. It needs:

- a repository secret `MAINTENANCE_TOKEN`, matching the value configured on
  the Render service;
- a repository variable `API_URL`, the deployed API's base URL.

Tasks:

| Task | Runs when | What it does |
| --- | --- | --- |
| Sandbox reset | The daily reset time has passed | Resets the catalog to the seed dataset (see [Sandbox demo access](#sandbox-demo-access)) |
| `exchange-rate-refresh` | The NBU rate has not been fetched successfully today (Kyiv date) and no attempt was made in the last hour | Fetches the USD/UAH rate from the NBU and stores it |
| `lead-retention` | Never run, or last run more than 20 hours ago | Deletes leads older than `leadRetentionDays`, with their status history and notes |
| `idempotency-keys-cleanup` | Every run | Deletes idempotency keys older than 24 hours |

## Sandbox demo access

The admin panel is browsable with a public demo account so portfolio
visitors can try it without asking for credentials. The login and password
come from `DEMO_ADMIN_LOGIN` / `DEMO_ADMIN_PASSWORD`.

The demo account has full write access to the catalog, but with limits:
**60 writes and 10 image uploads per hour**. Every day at `SANDBOX_RESET_TIME`
(in the `SANDBOX_TIMEZONE` timezone), the catalog is atomically reset back
to the seed dataset — any changes made by demo visitors are discarded.
Administrator accounts and sessions are never touched by a reset, and
neither are saved calculations, leads, or the projects settings.

The demo account cannot change its own password or manage other
administrators, change the projects settings, or change the lead inbox (set
a status, add a note, delete a lead) — all of these are rejected with
`403 DEMO_FORBIDDEN`.

The demo account can read leads, but personal data is masked: the name,
phone, and email are shown only as a few leading or trailing characters
(for example `O•••`, `+380•••67`), the comment, consent text, and notes are
hidden, and the attached calculation hides its public id and custom room
names. Such responses carry `masked: true`.

Image credits for the seed dataset are listed in
[`apps/api/prisma/seed/ASSETS.md`](apps/api/prisma/seed/ASSETS.md).
