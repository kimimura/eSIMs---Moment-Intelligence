# eSIM Product & Order Management

A back-office service for a travel eSIM reseller. It groups the provider's 570 products into listings for our website, Shopee and Lazada, prices them per channel, buys one eSIM from the provider for every unit ordered, and tracks refunds and profit.

The original brief is in [`pack/`](pack/README.md). My working notes and requirement checklist are in [`docs/TASK-OVERVIEW.md`](docs/TASK-OVERVIEW.md).

All six requirements are implemented: [listing grouping](#listing-grouping), [pricing](#pricing), [orders](#orders), [refunds](#refunds), [profit per order](#profit-per-order) and a [report](#report). Every endpoint is documented and can be tried out in Swagger at **http://localhost:3000/docs**.

## Quick start

Requirements: Node.js 22+, Docker.

```bash
npm install
cp .env.example .env
docker compose up -d          # Postgres 16 on localhost:5434
npx prisma migrate deploy     # create the tables
npm run seed                  # sync the catalogue and build listings for all channels
npm run start:dev             # API on http://localhost:3000, Swagger on /docs
```

| Command | What it does |
|---|---|
| `npm run seed` | Syncs the 570 provider products and builds listings for every channel. Safe to re-run. |
| `npm run listings` | Prints the listing grouping for every channel as Markdown tables |
| `npm test` | Unit tests (no database needed) |
| `npm run test:e2e` | API tests against a separate `esim_test` database, created and migrated automatically |
| `npm run lint` | Lints the code |

| Env var | Used for |
|---|---|
| `DATABASE_URL` | Postgres connection |
| `ADMIN_API_KEY` | `x-admin-key` header on `/admin/*` |
| `WEBSITE_API_KEY` | `x-website-key` header on `/website/*` (our website's backend calls these) |
| `PROVIDER_WEBHOOK_SECRET` | Verifies the provider's webhook signature |
| `SHOPEE_PARTNER_KEY`, `SHOPEE_PUSH_URL` | Verify Shopee push signatures |
| `LAZADA_APP_KEY`, `LAZADA_APP_SECRET` | Verify Lazada push signatures |

In Swagger, click **Authorize** and enter the admin or website key.

Postgres runs on port **5434**, not 5432, so it does not clash with a Postgres already installed on the machine. Change the port in `docker-compose.yml` and `.env` if needed.

### Back-office UI (optional)

A small Next.js admin app in [`web/`](web/) for demoing the flows without Swagger. Run it next to the API:

```bash
cd web
npm install
cp .env.example .env.local    # use the same keys and provider secret as the API's .env
npm run dev                   # http://localhost:3001 (the API must be running on :3000)
```

| Page | What you can do |
|---|---|
| Dashboard | Totals, the profit-by-channel report and the latest orders |
| Listings & prices | Browse each channel's grouping by destination, with variation counts and price ranges; change markup/rate; set per-channel overrides (the 7× rule is enforced); publish Shopee/Lazada listings (stub) |
| Orders | Place a website order through the same endpoint our website calls; see every order's profit; retry stuck purchases |
| Order detail | Each eSIM's status and QR code. **Play the provider**: send a signed "issued", "failed" or "in use" webhook for an eSIM, exactly as the provider would. Re-buy failed eSIMs, refund eSIMs, record provider credits |
| Refunds | Refunds waiting for a provider credit, and recording them |

The admin key and the provider secret stay on the Next.js server; the browser never sees them. Only website orders can be created from the UI, because Shopee and Lazada orders arrive through their push callbacks, which need their real APIs; those flows are covered by the API tests.

## Stack

| Choice | Why |
|---|---|
| **NestJS** (TypeScript) | Modules with dependency injection keep each domain (catalogue, pricing, listings, orders, refunds) in its own service with a clear public interface. |
| **Prisma** | Required by the brief. Typed queries and migrations generated from one schema file. |
| **PostgreSQL** | Unique constraints and transactions do the heavy lifting for idempotency; `DECIMAL` for money; native arrays for country codes. |
| **Zod** | One schema per request body validates the input *and* documents it: Swagger reads the same schema. |
| **Swagger** (`@nestjs/swagger`) | Lets a reviewer or a frontend developer try every endpoint without reading code. |
| **Vitest** | The NestJS 12 default; fast, and runs TypeScript directly. |
| **Docker Compose** | One command gives every reviewer the same database. |

## Project layout

```
src/
  prisma/      database connection
  provider/    provider API client (stub: products/list from the pack file, order/create)
  shopee/      Shopee API client (stub)
  lazada/      Lazada API client (stub)
  catalogue/   syncs provider products into the database
  pricing/     markup + exchange rate settings, default price formula
  listing/     grouping rules, channel limits, publishing, price overrides and price push
  order/       orders, one eSIM per unit, provider purchases, issue results, delivery hand-off
  refund/      refunds and provider credits
  profit/      profit per order and the profit-by-channel report
  delivery/    sends the eSIM to the buyer (stub)
  website/     endpoints our website's backend calls (behind the website key)
  webhook/     provider webhook, Shopee push and Lazada push (each verifies its own signature)
  admin/       admin controllers (behind the admin key)
  common/      API key guards, provider signature, validation schemas, marketplace client interface
  scripts/     seed and print-listings
test/          API tests and test database setup
web/           optional Next.js back-office UI
prisma/        schema and migrations
docs/          listings output and working notes
```

Each domain has one service. A service only touches its own tables; other domains call its public methods. Each kind of caller (admin, our website, the provider, Shopee, Lazada) has its own controller with its own authentication; they all call the same services.

## Data model

![Database diagram with every table and column](docs/data-model.png)

| Table | Holds |
|---|---|
| `ProviderProduct` | The provider catalogue, with our USD cost (`netPriceUsd`) |
| `PricingSetting` | One row: markup (1.5) and USD→MYR rate (4.00), editable |
| `Listing` / `Variation` | Listings per channel. Each variation maps to exactly one provider product and can carry a `priceOverrideMyr` for that channel |
| `Order` / `OrderItem` | Orders from any channel, keyed by the channel's own order ID, with what the buyer paid and what the channel pays us out (`payoutMyr` + where that number came from) |
| `Esim` | **One row per unit bought**: idempotency key, provider order number, ICCID, QR code, status, and the USD cost and exchange rate at purchase |
| `Refund` / `RefundItem` | The buyer's refund amount per refund (keyed by the channel's refund ID), and the provider's credit per eSIM (recorded by an admin, can be 0) |
| `ProviderWebhookEvent` | Every signed provider webhook, raw. An identical delivery is processed once, and unmatched events stay here with an error for review |

Why it is shaped this way:

- **One `Listing` table with a `channel` column.** The three channels have the same shape. Because a variation belongs to one channel, a price override on it is automatically per channel.
- **One `Esim` row per unit, not a quantity on the order item.** Each eSIM has its own provider purchase, QR code, status and refund. Buying 3 creates 3 rows; refunding 1 of 3 touches one row.
- **Duplicates are blocked by the database, not by "check then insert" code**, which two simultaneous requests can both pass:
  - `Order (channel, externalOrderId)`: the same channel order is stored once.
  - `Esim.idempotencyKey`: the same eSIM is bought once, and retries reuse the key.
  - `Esim.providerOrderNo`: a provider result is applied once.
  - `Refund (orderId, externalRefundId)`: the same refund callback is applied once.
  - `RefundItem.esimId`: an eSIM is refunded once.
  - `ProviderWebhookEvent.payloadHash`: an identical webhook delivery is processed once.
  - `Variation (channel, providerProductId)`: a product is listed once per channel.
- **Money is `DECIMAL`, never floating point.** Each eSIM stores its USD cost and the exchange rate at purchase time, so changing the rate later does not rewrite past profit.
- **Old orders survive regrouping.** `OrderItem` keeps its own product code and unit price, so it does not depend on the listing it was bought from.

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

## Orders

### How orders arrive

| Channel | How | Why |
|---|---|---|
| Website | Our website's backend calls `POST /website/orders` after the payment is captured | It is our own system, so a direct call is simplest. Prices are re-checked: if `paidMyr` doesn't match our current prices the order is rejected |
| Shopee | **Push** (`POST /webhooks/shopee`): on an order status push with `READY_TO_SHIP` (paid), we fetch the order with `v2.order.get_order_detail` and the payout with `v2.payment.get_escrow_detail` | Push is near-instant, which matters for a digital product the buyer wants straight away. The push only carries the order number, so the details are fetched |
| Lazada | **Push** (`POST /webhooks/lazada`): on a trade order push with status `pending` (paid), we fetch the items with `/order/items/get` and the payout with `/finance/transaction/details/get` | Same reason. Lazada returns one row per unit, so rows are grouped back into items |

Pushes can be missed, so in production I would add a **polling safety net** (`v2.order.get_order_list` / `/orders/get` by update time, every few minutes) that feeds the same code. Because receiving an order is idempotent, an order seen by both the push and the poll is still bought once.

### From order to delivered eSIM

```
order arrives ──► Order + OrderItems + one Esim per unit (PENDING), each with its own idempotencyKey
              ──► order/create per eSIM ──► ORDERED (provider orderNo saved)
provider webhook eventType 1 ──► ISSUED (ICCID + QR stored on that eSIM) ──► delivered ──► DELIVERED
                             └─► failure code ──► FAILED (code saved, nothing delivered)
refund at any point ──► REFUNDED (never delivered or shown again)
```

### Duplicates and retries

| What can repeat | What stops a second eSIM |
|---|---|
| The same order arrives twice (push retry, push + poll, double click) | Unique `Order (channel, externalOrderId)`. A repeat returns the first order. If the first attempt crashed half-way, the repeat finishes the purchases it left `PENDING`, with the **same** idempotency keys |
| `order/create` times out, or the provider says "busy" / "balance low" | The eSIM stays `PENDING` with its key. `POST /admin/orders/retry` (in production, a scheduled job) re-sends the **same** key, as the provider requires, so the provider never sells a second eSIM |
| The provider rejects for good (product gone, no price) | The eSIM becomes `FAILED`. `POST /admin/esims/:id/rebuy` buys it again with a **new** key, or the buyer is refunded |
| The provider webhook arrives again | Identical bytes: skipped by `ProviderWebhookEvent.payloadHash`. Re-signed with a new timestamp: the eSIM only moves `PENDING/ORDERED → ISSUED` in one conditional update, so only one request wins and delivers |
| Delivery fails | The eSIM stays `ISSUED`; the retry endpoint delivers it later |

### Provider webhook

- The signature is checked before anything else (§7.5 of the provider spec). A wrong signature gets `401`, which the provider treats as a failure and retries.
- **Arrays are flattened like objects, with the index as the path segment**: `data.data.0.iccid`, `data.iccidOrderList.0`. The spec leaves this open. I picked it because it follows the same dot-path rule as nested objects, gives every value a unique, ordered key, and needs no extra separator or JSON encoding. It would be the first thing to confirm with the provider.
- The reply is exactly `{"code":"0000","msg":"success"}`, also for events we can't match. Those are kept in `ProviderWebhookEvent` with an error for review, because retrying them would never help.
- `eventType 5` (order status) is stored on the eSIM as `providerStatus` (`NOTACTIVE`, `INUSE`, ...). Refunds use it to tell whether an eSIM was used.

### Delivery

The QR code (LPA string) is stored on the `Esim` row it belongs to. Delivery is a stub that logs what it would send: an email for website buyers, a message on the order for Shopee/Lazada buyers. Our website's buyer page (`GET /website/orders/:orderId`) shows QR codes of issued eSIMs only.

I deliberately don't pass the buyer's email to the provider's `order/create`: the provider would email the QR code itself, and we could no longer stop a refunded eSIM from being delivered.

## Refunds

### Where refunds come from

| Channel | Trigger | Units refunded | Buyer amount |
|---|---|---|---|
| Website | `POST /website/orders/:orderId/refunds` with the eSIM IDs | The given eSIMs | Given by our website |
| Shopee | Order status push `TO_RETURN` → `v2.returns.get_return_detail`; or `CANCELLED` | Per model in the return; all on cancellation | `refund_amount`; on cancellation, everything not yet refunded |
| Lazada | Reverse order push → reverse order detail; or trade order `canceled` | Per SKU line; all on cancellation | Sum of the line refund amounts; on cancellation, everything not yet refunded |

### The three cases

1. **Before activation.** The eSIM is marked `REFUNDED` and disappears from the buyer's page. The admin asks the provider for a refund by hand, then records the credit, usually the full cost: `PUT /admin/refund-items/:id/provider-credit`.
2. **After a few days of use.** The same, but the provider credits back only part of the cost, or nothing. Whether it was used comes from the provider's status webhook.
3. **Partial refund.** Only the chosen eSIMs are refunded; the others stay `DELIVERED`. When a marketplace says "1 unit of this SKU", the system refunds an eSIM the buyer **hasn't activated** first, because the provider is more likely to credit that one back.

### Rules

- What the **buyer** got back (`Refund.buyerRefundMyr`) and what the **provider** credited us (`RefundItem.providerCreditUsd`) are stored separately. `GET /admin/refunds?awaitingProviderCredit=true` is the admin's to-do list for asking the provider.
- Total refunds can't exceed what the buyer paid, and an eSIM can't be refunded twice.
- A provider credit can't exceed what that eSIM cost. Credits can only be recorded for eSIMs the provider actually sold us.
- The same refund callback arriving twice is applied once (unique channel refund ID per order).
- If a refund lands before the provider has issued the eSIM, the late webhook still stores the ICCID (needed to ask the provider for a credit), but the eSIM is never delivered.

## Profit per order

`GET /admin/orders` (latest 100) and `GET /admin/orders/:id`:

```
profit = received from the channel − refunded to the buyer − eSIM cost + provider credits
```

| Number | Source |
|---|---|
| Received | Website: amount charged minus the payment gateway fee (both sent by our website). Shopee: `escrow_amount` from `v2.payment.get_escrow_detail`. Lazada: sum of the order's finance transactions (item price credit minus commission and other fees) |
| Refunded to the buyer | Sum of the order's refunds |
| eSIM cost | Each eSIM the provider sold us: its USD cost × the USD→MYR rate **saved when it was bought** |
| Provider credits | Each credit in USD × the rate saved on that eSIM, so a credit cancels exactly the cost it refers to |

All amounts are MYR. The provider settles in USD, so costs and credits are converted with the rate in `PricingSetting` at the time of purchase (4.00 by default), not today's rate. Changing the rate later never rewrites past profit.

An order's profit is marked `final: false` while the payout is unknown or a refunded eSIM still has no provider credit recorded.

## Report

`GET /admin/reports/profit-by-channel?from=2026-12-01&to=2027-01-01` gives, per channel: orders, units, refund rate, received, eSIM cost, refunds, provider credits, profit, margin, and how many orders are still provisional.

**Why this one.** The same eSIM sells on three channels with different fees and, likely, different refund behaviour. This answers the question the business actually acts on: *where do we really make money after fees and refunds?* It directly informs the per-channel price overrides from requirement 2 (e.g. raise Shopee prices if its fees and refunds eat the margin), and which channel to push.

## Tests

```bash
npm test            # unit
npm run test:e2e    # API, needs the database container running
```

| Suite | Covers |
|---|---|
| `src/listing/listing-grouping.spec.ts` | On every channel: each product listed exactly once and none dropped; variation and price-range limits respected; one destination and type per listing as a full grid; Unlimited never mixed with capped day passes on marketplaces; the agreed listing counts; regrouping after a provider price jump |
| `src/common/provider-signature.spec.ts` | The provider spec's worked signature example; nested objects and skipped empty values; the array flattening rule |
| `test/pricing.e2e-spec.ts` | Admin key required; invalid settings rejected; publishing is one-time with prices in sync; an override is pushed to Shopee only; an override breaking 7× is rejected and nothing changes; clearing an override restores the default; a markup change re-pushes all 1,139 marketplace prices except the overridden one; a failed push stays pending and succeeds on retry; website overrides contact no marketplace |
| `test/orders.e2e-spec.ts` | One provider purchase per unit, each with its own key; the same order sent twice **at the same moment** and once more creates one order and 2 eSIMs, with provider calls reusing only those 2 keys; paid amount checked against prices; website key required; a timed-out purchase is retried with the **same** key; a definite rejection becomes `FAILED` and is re-bought with a new key; the provider webhook delivers **once** whether it repeats byte for byte or re-signed, concurrently; a failed issue delivers nothing; a forged signature is rejected and stores nothing; an unknown event is acknowledged and kept; status changes are stored; a Shopee paid-order push sent twice creates one order with the escrow payout; a bad Shopee signature is rejected; Lazada one-row-per-unit items are grouped and the payout is the sum of finance transactions |
| `test/refunds.e2e-spec.ts` | **Case 1** (website, before activation): hidden from the buyer, on the admin's credit to-do list, full credit, profit; **case 2** (Shopee return after use): partial buyer refund, credit above cost rejected, partial credit, profit; **case 3** (Lazada, 1 of 3): the unused eSIM is the one refunded, the other 2 stay delivered, a repeated reverse-order push refunds once; repeated website refund ID is a no-op; refunds can't exceed the paid amount or hit the same eSIM twice; an eSIM refunded before it was issued is never delivered but keeps its ICCID; a Shopee cancellation refunds everything, and one for an order we never received is ignored; the profit-by-channel report |

API tests call the real HTTP endpoints against a real Postgres database, because duplicate protection relies on the database's unique constraints, which a mock cannot check. Only the outside world is replaced: the provider, Shopee and Lazada clients and delivery are observed or mocked with spies, and provider webhooks and marketplace pushes are signed by the tests exactly as the senders would sign them.

To check the tests catch real bugs, I broke the code on purpose four times (webhook delivering without the status check, a retry with a fresh key, refunded eSIMs still showing their QR, refunding an already-refunded eSIM) and confirmed a test fails each time.

## Assumptions

- **The provider catalogue is read from `pack/provider-products.json`** through a stub of `products/list` (paged, 100 per page). Swapping in the real HTTP client only changes `src/provider/provider-api.service.ts`.
- **Products missing from a later sync are marked `onSale = false`**, not deleted, because past orders still reference them.
- **All data sizes are in GB**, as in the catalogue.
- **Prices are rounded to 2 decimal places, half up**, after cost × markup × rate.
- **Shopee and Lazada clients are stubs** that log the call they would make (`v2.product.update_price`, `/product/price_quantity/update` in batches of 50 SKUs) and generate IDs locally.
- **Admin endpoints use one shared API key** (`x-admin-key`). A real deployment would use per-admin accounts with an audit trail of price changes.
- **Changing the markup or rate does not re-check Shopee's 7× rule.** Scaling every default price by the same factor keeps ratios unchanged; only listings that mix overrides with default prices could drift. A check before saving the new settings would close this.
- **Shopee and Lazada callbacks follow my reading of their docs, unverified.** No sandbox was available, and I could not open their push documentation from my environment. The signatures (Shopee: HMAC-SHA256 of `url|body` with the partner key; Lazada: HMAC-SHA256 of `app key + body` with the app secret), the push codes (Shopee order status push `3`; Lazada trade order `0`, reverse order `10`) and the response fields used are the first things I would check against a real account. They are isolated in `src/webhook/` and the two API clients.
- **Purchases and delivery run inside the request** that received the order or webhook. That keeps the code easy to follow, and everything left half-done is picked up by the retry endpoint. In production, a message queue would do this in the background (see below).
- **The payout is read when the order arrives.** Shopee's escrow and Lazada's finance transactions can change until the order settles; until a re-sync after settlement exists, treat profit as an estimate.
- **Our website re-checks its price total with us** (`paidMyr`) and tells us its payment gateway fee, so the website payout is exact.
- **Refund amounts on the website are decided by our website**, e.g. full price before activation, a partial amount after use.
- **A `FAILED` eSIM is not refunded automatically.** An admin either re-buys it or refunds the buyer, because the right choice depends on why it failed.

## What I would do next

1. **A message queue for purchases, deliveries and webhooks.** Receive, store, reply; a worker buys, delivers and retries with backoff. The idempotency rules above already make the workers safe to run more than once.
2. **Polling safety net** for Shopee and Lazada orders, and a **scheduled job** for retries and pending price pushes.
3. **Re-sync payouts after settlement** so profit becomes final automatically.
4. **Verify Shopee and Lazada push formats** against a sandbox, and confirm the array signature rule with the provider.
5. **Mark marketplace orders as fulfilled** (Shopee ship order / Lazada ready-to-ship for digital goods) once the eSIM is delivered.
6. **Per-admin accounts and an audit log** for price changes and provider credits.
7. **Grow the back-office UI**: sign-in per admin, filters and paging on orders, and Shopee/Lazada order views once their APIs are connected.
