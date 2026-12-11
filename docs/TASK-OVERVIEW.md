# Task Overview: eSIM Product & Order Management

Plain-language summary of the take-home assignment in `./pack`.

- **Hard requirements:** JavaScript/TypeScript, Prisma ORM, README.md
- **Repo:** https://github.com/kimimura/eSIMs---Moment-Intelligence.git
- **Due:** Monday, Dec 14, 9:00 AM (reply to the HR email)

---

## 1. The business

A small shop that **resells travel eSIMs** (a digital SIM: scan a QR code, get mobile data abroad).

- They **don't make eSIMs**. They buy each one from a supplier (the "provider") the moment a customer pays.
- They sell on **3 channels**: their own website, Shopee and Lazada.
- The provider charges in **USD**. The shop sells in **MYR**.

```
Customer pays on Website / Shopee / Lazada
        ↓
Our system receives the order
        ↓
Our system buys 1 eSIM per unit from the provider
        ↓
Provider replies later (webhook) with the QR code
        ↓
Our system stores it and delivers it to the customer
```

**We build the back-office system in the middle.**

## 2. The two product types

| Type | Code | Example |
|---|---|---|
| Day pass | `DAILY_PACK` | 1GB **per day** for 5 days (resets daily, some are unlimited) |
| Data plan | `DATA_PACK` | 10GB **total**, use within 7 days |

The provider has **570 products** across 5 destinations: China, Thailand, Singapore, Vietnam, Hong Kong & Macau.

---

## 3. The 6 requirements

### Req 1: Group products into listings (MOST IMPORTANT)

570 separate products can't be shown as 570 shop items. We group them like a T-shirt listing with Size × Colour options:

> **"China Daily Data"** → *Data*: 1GB / 2GB / 3GB × *Days*: 1 / 3 / 5 / 7

- Each combination (e.g. 2GB × 5 days) is a **variation** (SKU).
- Each variation maps to **exactly one** provider product.
- Group by **country** + **type** (day pass vs data plan).

Each marketplace limits how big one listing can be:

| Rule | Shopee | Lazada | Website |
|---|---|---|---|
| Max option types (tiers), e.g. Data and Days | 2 | 2 | no limit |
| Max variations per listing | 50 | 60 | no limit |
| Most expensive ÷ cheapest in one listing | ≤ 7× | no limit | no limit |

So China might need **4 listings on Shopee** but fewer on Lazada. We decide the grouping for **every destination on every platform** and **explain why**. Dropping products is allowed if justified.

Reference example from the brief (China on Shopee, partial):

| Listing | Tier 1 | Tier 2 | Variations | Price range (MYR) |
|---|---|---|---|---|
| China Daily 1GB/2GB/3GB, 4–12 Days | Data: 1, 2, 3GB | Days: 4–10, 12 | 24 | 17.28 – 113.88 (6.6×) |
| China Unlimited Data, 3–20 Days | Data: Unlimited | Days: 3–10, 12, 15, 20 | 11 | 54.84 – 351.00 (6.4×) |
| China Data Plan 1–5GB, 3–30 Days | Days: 3, 5, 7, 10, 15, 30 | Data: 1, 3, 5GB | 18 | 7.32 – 31.44 (4.3×) |
| China Data Plan 10–50GB, 3–30 Days | Days: 3, 5, 7, 10, 15, 30 | Data: 10, 20, 30, 50GB | 24 | 43.92 – 230.40 (5.2×) |

### Req 2: Pricing

- Default selling price = cost (USD) × **1.5** × **4.00** (USD → MYR). Markup and rate must be **configurable**.
- Admin can set a custom price per variation **per channel** (Shopee RM 20, website RM 18, etc.).
- When a Shopee/Lazada price changes, **push it to the platform**.

### Req 3: Incoming orders

- Receive orders from all 3 channels (webhook and/or polling; our choice, explain it). Website = a simple API endpoint.
- **One eSIM per unit**: 3 of the same plan = 3 separate provider purchases (`order/create`).
- The provider is **asynchronous**: ordering only returns an `orderNo`. The QR code arrives **later** through a webhook (`eventType = 1`), as either success or failure.
- **Idempotency (no duplicates)**: the same order or the same webhook arriving twice must **not** buy or deliver a second eSIM.
- Store the QR code / LPA string against the order item it belongs to. Delivery can be a stub.

### Req 4: Refunds

Can come from Shopee, Lazada (callbacks) or the website. Must handle:

1. **Before activation**: customer cancels before installing.
2. **After a few days of use**: provider won't refund the full cost.
3. **Partial**: order has 3 eSIMs, only 1 refunded; the other 2 stay active.

- The provider has **no refund API**. An admin asks them manually, then records how much the provider credited back (can be 0).
- For each refund, keep **two separate amounts**: what the **customer** got back and what the **provider** credited back.
- A refunded eSIM must never be delivered or shown again.

### Req 5: Profit per order

```
Profit = what we actually received from the channel
       − what the eSIMs cost us
       ± refund adjustments
```

- "What we received" is **not** the selling price: Shopee and Lazada take fees.
  - Shopee → **escrow amount**
  - Lazada → **finance transactions**
- State where each number comes from and which currency / exchange rate is used.

### Req 6: Reporting

At least one report (profit by day/channel/country, best sellers, refund rate…). Explain why we picked it.

---

## 4. Provider API (key points)

| Topic | What matters |
|---|---|
| Auth | `POST /oauth/token` → token valid 24h. Cache it; refresh on expiry or code `2003`. |
| Catalogue | `products/list`, paginated, no change feed → poll to sync. |
| Buy | `order/create`: **one call = one eSIM**. Send our `channelOrderNo` + an `idempotencyKey` (UUID). Retry with the **same** key on timeout. |
| Result | Arrives via webhook `eventType = 1` (success has ICCID + QR; failure has a non-`0000` code). |
| Other webhooks | `eventType = 4` profile status (installed, etc.), `eventType = 5` order status (in use, expired…). |
| Webhook rules | Reply within 10s with `{"code":"0000","msg":"success"}`, even for unknown orders. Events **can repeat** → must be idempotent. |
| Signature | Flatten body (dot paths), skip `sign`/empty values, build `key+value` strings, sort, join, `md5(secret + joined + secret)`. **Array flattening is unspecified: we choose a rule and explain it.** |
| Refunds | No API. Manual. |
| Out of scope | Renewal, top-ups, SMS eSIM. |

---

## 5. What we hand in

A Git repo with a **README.md** covering:

- [x] Why we chose the framework, database and libraries
- [x] Database structure (diagram or Prisma schema walkthrough) and **why** it's shaped that way
- [x] **Listing grouping** for Shopee, Lazada and the website: listings, variations, how they meet each platform's limits (a generated table or a script that prints it)
- [x] How to start from a clean machine (env vars, migrations, seed)
- [x] How to run tests and what they cover (encouraged, especially orders & refunds)
- [x] Assumptions + what we'd do next with more time

A UI is **optional**. A clear API + seed data + scripts/tests that walk through the scenarios is enough. No real credentials: stubs and mocks are welcome.

## 6. Requirements checklist

### Hard requirements
- [x] JavaScript or TypeScript
- [x] Prisma ORM (any Prisma-supported database)
- [x] README.md in the repo

### Req 1: Catalogue & listings
- [x] Import all 570 products from `provider-products.json`
- [x] Group by **country** + **type** (day pass / data plan)
- [x] Each variation maps to exactly **one** provider product
- [x] Shopee listings: ≤ 2 tiers, ≤ 50 variations, price range ≤ 7×
- [x] Lazada listings: ≤ 2 tiers, ≤ 60 variations
- [x] Website listings: free grouping, but reasonable
- [x] Cover **all 5 destinations** (China, Thailand, Singapore, Vietnam, HK & Macau) on **all 3 channels**
- [x] Any dropped products are listed with the reason (none dropped: all 570 sold on every channel)
- [x] Grouping output as a generated table or a script that prints it
- [x] Grouping reasoning written up in the README

### Req 2: Pricing
- [x] Default price = cost × markup × FX rate (1.5 and 4.00 by default), stored in `PricingSetting`
- [x] Markup and FX rate are configurable (`PUT /admin/pricing`)
- [x] Admin can override the price per variation **per channel** (`PUT /admin/variations/:id/price`)
- [x] Shopee/Lazada price changes are pushed to the platform (stub OK), with retry

### Req 3: Incoming orders
- [x] Website: API endpoint to place an order
- [x] Shopee: receive orders (webhook and/or polling; choice explained)
- [x] Lazada: receive orders (webhook and/or polling; choice explained)
- [x] Orders with multiple items, items with quantity > 1
- [x] One provider `order/create` per **unit**
- [x] `idempotencyKey` per unit, reused on retry
- [x] Provider webhook `eventType = 1`: handle **success**
- [x] Provider webhook `eventType = 1`: handle **failure**
- [x] Webhook signature verified; array-flattening rule chosen and explained
- [x] Webhook always replies `{"code":"0000","msg":"success"}` within 10s (replies after processing inline; not timed under load, a queue is the next step)
- [x] Same channel order arriving twice → no second eSIM bought
- [x] Same provider webhook arriving twice → no second eSIM delivered
- [x] QR code / LPA string stored against its order item (unit)
- [x] eSIM delivered to the buyer (stub OK)

### Req 4: Refunds
- [x] Refund requests from Shopee, Lazada and the website
- [x] Case 1: refund **before activation**
- [x] Case 2: refund **after some days of use** (partial provider credit)
- [x] Case 3: **partial refund** (1 of 3 eSIMs; other 2 stay active)
- [x] Admin records provider credit manually (can be 0)
- [x] Buyer refund amount and provider credit stored **separately**
- [x] Refunded eSIM is never delivered or shown again

### Req 5: Profit per order
- [x] Profit = channel payout − eSIM cost ± refund adjustments
- [x] Shopee payout source: escrow amount
- [x] Lazada payout source: finance transactions
- [x] Website payout source stated (e.g. payment gateway net)
- [x] Currency and exchange rate used are stated

### Req 6: Reporting
- [x] At least one analytical report
- [x] Reason for picking it explained

### Tests (strongly encouraged)
- [x] Order handling: one eSIM per unit
- [x] Idempotency: duplicate order and duplicate webhook
- [x] Provider failure path
- [x] Each of the 3 refund cases
- [x] Grouping respects platform limits

### README deliverables
See section 5.

---

## 7. How they grade (in order of weight)

1. **Listing grouping + reasoning behind it**
2. **Data model**
3. **Correctness of order handling, idempotency and refunds**
4. **Code clarity and tests**
5. **The README**

> In short: less "build an app", more **"show us you think like a business engineer"**, which matches the JD (understand the business, propose trade-offs, design schemas that reflect real processes).
