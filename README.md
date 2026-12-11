# eSIM Product & Order Management

A back-office service for a travel eSIM reseller. It groups the provider's 570 products into listings for our website, Shopee and Lazada, prices them per channel, buys one eSIM from the provider for every unit ordered, and tracks refunds and profit.

The original brief is in [`pack/`](pack/README.md). My working notes and requirement checklist are in [`docs/TASK-OVERVIEW.md`](docs/TASK-OVERVIEW.md).

## Status

| Requirement | Status |
|---|---|
| 1. Catalogue and listings | Done |
| 2. Pricing | Done |
| 3. Incoming orders | To do |
| 4. Refunds | To do |
| 5. Profit per order | To do |
| 6. Reporting | To do |

## Quick start

Requirements: Node.js 22+, Docker.

```bash
npm install
cp .env.example .env
docker compose up -d          # Postgres 16 on localhost:5434
npx prisma migrate deploy     # create the tables
npm run seed                  # sync the catalogue and build listings for all channels
npm run start:dev             # API on http://localhost:3000
```

| Command | What it does |
|---|---|
| `npm run seed` | Syncs the 570 provider products and builds listings for every channel. Safe to re-run. |
| `npm run listings` | Prints the listing grouping for every channel as Markdown tables |
| `npm test` | Unit tests (no database needed) |
| `npm run test:e2e` | API tests against a separate `esim_test` database, created and migrated automatically |
| `npm run lint` | Lints the code |

Admin endpoints need the `x-admin-key` header, matching `ADMIN_API_KEY` in `.env`.

Postgres runs on port **5434**, not 5432, so it does not clash with a Postgres already installed on the machine. Change the port in `docker-compose.yml` and `.env` if needed.

## Stack

| Choice | Why |
|---|---|
| **NestJS** (TypeScript) | Modules with dependency injection keep each domain (catalogue, pricing, listings, orders, refunds) in its own service with a clear public interface. |
| **Prisma** | Required by the brief. Typed queries and migrations generated from one schema file. |
| **PostgreSQL** | Unique constraints and transactions do the heavy lifting for idempotency; `DECIMAL` for money; native arrays for country codes. |
| **Vitest** | The NestJS 12 default; fast, and runs TypeScript directly. |
| **Docker Compose** | One command gives every reviewer the same database. |

## Project layout

```
src/
  prisma/      database connection
  provider/    provider API client (stub: serves pack/provider-products.json as products/list would)
  shopee/      Shopee API client (stub)
  lazada/      Lazada API client (stub)
  catalogue/   syncs provider products into the database
  pricing/     markup + exchange rate settings, default price formula
  listing/     grouping rules, channel limits, publishing, price overrides and price push
  admin/       admin controllers (behind the admin key)
  common/      shared guard, validation schemas, marketplace client interface
  scripts/     seed and print-listings
test/          API tests and test database setup
prisma/        schema and migrations
docs/          listings output and working notes
```

Each domain has one service. A service only touches its own tables; other domains call its public methods.

## Data model

```mermaid
erDiagram
  ProviderProduct ||--o{ Variation : "sold as"
  Listing ||--|{ Variation : has
  Order ||--|{ OrderItem : has
  OrderItem }o--o| Variation : "bought from"
  OrderItem }o--|| ProviderProduct : "snapshot of"
  OrderItem ||--|{ Esim : "one per unit"
  Order ||--o{ Refund : has
  Refund ||--|{ RefundItem : covers
  RefundItem |o--|| Esim : refunds
  PricingSetting
  ProviderWebhookEvent
```

| Table | Holds |
|---|---|
| `ProviderProduct` | The provider catalogue, with our USD cost (`netPriceUsd`) |
| `PricingSetting` | One row: markup (1.5) and USD→MYR rate (4.00), editable |
| `Listing` / `Variation` | Listings per channel. Each variation maps to exactly one provider product and can carry a `priceOverrideMyr` for that channel |
| `Order` / `OrderItem` | Orders from any channel, keyed by the channel's own order ID |
| `Esim` | **One row per unit bought**: idempotency key, provider order number, ICCID, QR code, status, and the USD cost and exchange rate at purchase |
| `Refund` / `RefundItem` | The buyer's refund amount per refund, and the provider's credit per eSIM (recorded by an admin, can be 0) |
| `ProviderWebhookEvent` | Raw provider webhooks, stored before processing so we can reply within the 10-second limit |

Why it is shaped this way:

- **One `Listing` table with a `channel` column.** The three channels have the same shape. Because a variation belongs to one channel, a price override on it is automatically per channel.
- **One `Esim` row per unit, not a quantity on the order item.** Each eSIM has its own provider purchase, QR code, status and refund. Buying 3 creates 3 rows; refunding 1 of 3 touches one row.
- **Duplicates are blocked by the database, not by "check then insert" code**, which two simultaneous requests can both pass:
  - `Order (channel, externalOrderId)`: the same channel order is stored once.
  - `Esim.idempotencyKey`: the same eSIM is bought once, and retries reuse the key.
  - `Esim.providerOrderNo`: a provider result is applied once.
  - `RefundItem.esimId`: an eSIM is refunded once.
  - `Variation (channel, providerProductId)`: a product is listed once per channel.
- **Money is `DECIMAL`, never floating point.** Each eSIM stores its USD cost and the exchange rate at purchase time, so changing the rate later does not rewrite past profit.
- **Old orders survive regrouping.** `OrderItem` keeps its own product and unit price, so it does not depend on the listing it was bought from.

## Listing grouping

**Result: all 570 products are listed on every channel, none dropped.**

| Channel | Limits | Listings | Largest listing | Widest price range |
|---|---|---|---|---|
| Shopee | 2 tiers, ≤ 50 variations, price range ≤ 7× | **35** | 48 variations | 6.9× |
| Lazada | 2 tiers, ≤ 60 variations | **16** | 60 variations | n/a |
| Website | none | **10** | 120 variations | n/a |

The full tables (every listing, its variations and price range) are in **[docs/listings.md](docs/listings.md)**, a saved copy of `npm run listings` output.

### What the data looks like

- Every destination + type is a complete grid: day passes are 4 data options × 15 day options (Hong Kong & Macau: × 30, every day from 1 to 30); data plans are 7 sizes × 6 durations.
- Prices inside one group spread **20–80×**. On Shopee, the 7× price rule, not the 50-variation limit, is what forces the splits.

### Options considered

| Option | How | Why not / why |
|---|---|---|
| A. Fewest listings | An algorithm packs products into as few listings as possible | Mixes Unlimited with 1GB in one listing, day ranges look arbitrary |
| **B. Product rules, then fewest listings** ✅ | Fixed rules say what belongs together; the algorithm picks the day ranges within those rules | Listings read like a real shop, still 35 on Shopee (same as A), and they regroup automatically when prices change |
| C. Hand-picked template | Same day ranges for every country, typed in by hand and checked by a script | Breaks silently when the provider changes a price, and needs a person to re-plan |

### The rules (option B)

1. One family per **destination + type** (day pass / data plan), as the brief asks.
2. On Shopee and Lazada, **Unlimited day passes get their own listing**, separate from 1/2/3GB per day. They are a different product to a buyer and would make the listing's price range misleading. Hong Kong & Macau's **100GB/day** counts as unlimited here; the provider's own product code calls it `Unlimited`.
3. Within a family, the algorithm cuts the data sizes and days into **contiguous blocks**, so each listing is a full *Data × Days* grid (every combination exists). It tries every way of cutting the sizes and, for each, finds the fewest day ranges that fit the channel's variation and price limits. The plan with the fewest listings wins.
4. The website has no limits, so it gets one listing per destination + type.

Because the grouping is computed from the current catalogue and prices, a provider price change regroups automatically and stays within the limits. A test changes one price fivefold and checks Shopee still passes.

### Notes and edge cases

- **Hong Kong & Macau 100GB/day** is shown as "100GB/Day", not "Unlimited", because that is what the product name and description promise.
- **China 1GB data plan: 5 days (USD 1.46) costs more than 7 days (USD 1.40).** Kept as the provider prices it rather than silently dropped; an admin can override the price per channel.
- **Some Shopee listings are small** (e.g. "Vietnam Day Pass Unlimited, 1–3 Days", 3 variations). Merging them would break the 7× price rule.
- **Thailand and Singapore have identical prices** for all 102 products in the catalogue, so their listings mirror each other.
- **Published listings are not regrouped.** Rebuilding a channel is refused once any of its listings has a Shopee/Lazada item ID, because regrouping would orphan live marketplace items.

## Pricing

**Price of a variation** = its `priceOverrideMyr` if an admin set one, otherwise `round(cost USD × markup × USD→MYR rate, 2)`. Markup and rate live in `PricingSetting` (defaults 1.5 and 4.00).

| Endpoint | What it does |
|---|---|
| `GET /admin/pricing` | Current markup and rate |
| `PUT /admin/pricing` `{ "markup": "1.6", "usdToMyr": "4.10" }` | Changes them, then pushes every changed marketplace price |
| `GET /admin/listings/:channel` | Listings with each variation's current price, override and whether it is waiting to be pushed |
| `POST /admin/listings/:channel/publish` | Publishes unpublished Shopee/Lazada listings (stub: returns item and SKU IDs) |
| `PUT /admin/variations/:id/price` `{ "priceMyr": "12.50" }` | Sets an override for that variation on its channel; `null` clears it. Pushed straight away on Shopee/Lazada |
| `POST /admin/prices/:channel/push` | Retries any prices still waiting to be pushed |

Money is sent and returned as decimal strings (`"12.50"`), never JSON numbers, so no precision is lost.

**How price changes reach Shopee and Lazada.** Each variation stores the last price pushed to the marketplace (`syncedPriceMyr`). Anything whose current price differs from it is waiting to be pushed. After every change (override, markup, rate), the system pushes all waiting prices, one call per marketplace item. If a call fails, those variations simply stay waiting and the retry endpoint (or a scheduled job) catches them up. Nothing is lost if the server crashes mid-way, and pushing twice is harmless.

**Shopee's 7× rule applies to overrides too.** An override that would stretch a Shopee listing's price range past 7× is rejected with the resulting ratio, before anything is saved or sent. Shopee would reject it anyway.

## Tests

```bash
npm test            # unit
npm run test:e2e    # API, needs the database container running
```

| Suite | Covers |
|---|---|
| `src/listing/listing-grouping.spec.ts` | On every channel: each product listed exactly once and none dropped; variation and price-range limits respected; one destination and type per listing as a full grid; Unlimited never mixed with capped day passes on marketplaces; the agreed listing counts; regrouping after a provider price jump |
| `test/pricing.e2e-spec.ts` | Admin key required; invalid settings rejected; publishing is one-time with prices in sync; an override is pushed to Shopee only; an override breaking 7× is rejected and nothing changes; clearing an override restores the default; a markup change re-pushes all 1,139 marketplace prices except the overridden one; a failed push stays pending and succeeds on retry; website overrides contact no marketplace |

API tests call the real HTTP endpoints against a real Postgres database, because duplicate protection relies on the database's unique constraints, which a mock cannot check. Only the Shopee and Lazada clients are observed with spies.

Order handling, idempotency and refund tests will be added with those features.

## Assumptions

- **The provider catalogue is read from `pack/provider-products.json`** through a stub of `products/list` (paged, 100 per page). Swapping in the real HTTP client only changes `src/provider/provider-api.service.ts`.
- **Products missing from a later sync are marked `onSale = false`**, not deleted, because past orders still reference them.
- **All data sizes are in GB**, as in the catalogue.
- **Prices are rounded to 2 decimal places, half up**, after cost × markup × rate.
- **Shopee and Lazada clients are stubs** that log the call they would make (`v2.product.update_price`, `/product/price_quantity/update` in batches of 50 SKUs) and generate IDs locally.
- **Admin endpoints use one shared API key** (`x-admin-key`). A real deployment would use per-admin accounts with an audit trail of price changes.
- **Changing the markup or rate does not re-check Shopee's 7× rule.** Scaling every default price by the same factor keeps ratios unchanged; only listings that mix overrides with default prices could drift. A check before saving the new settings would close this.
