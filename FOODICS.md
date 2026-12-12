# Foodics point of sale

Najem reads a cafe's or restaurant's closed Foodics orders as sales and output VAT. It only reads;
it never creates or changes anything in Foodics.

## What it does

- **Account page:** a "Foodics" card. Link opens Foodics' consent page and comes back to
  `/api/integrations/foodics/callback`. Disconnect deletes the token and the kept sales.
- **On linking:** a queued job reads the last 100 business days (`SyncFoodicsSales`), one
  `foodics_daily_sales` row per day: closed orders, sales before VAT, output VAT, total, in fils.
- **Every night at 04:30:** `najem:foodics-sync` reads the last three days again, to catch late
  closes.
- **Najem Bot:** the tool `my_sales_summary(from, to)` is offered only to an account with a link.
  - Kept days are read from Najem's copy.
  - Today and up to three days not yet final are read live.
  - Any other day is queued and reported as missing, so the answer says the figures are
    incomplete.

## Rules taken from the Foodics API

- **API:** v5, at `https://api.foodics.com/v5`. Sandbox: `api-sandbox.foodics.com` (set
  `FOODICS_SANDBOX=true`).
- **Token:** it does not expire. The business can revoke it in its Foodics console.
- **Rate limit:** 90 requests a minute per token. A run of reads pauses `FOODICS_PAUSE_MS`
  (700 ms) before every request after the first, across pages and days.
- **Queue:** one `SyncFoodicsSales` job reads at most 7 days or for 6 minutes, then queues the
  rest. Its timeout (540 s) stays under the worker's `--timeout` (600 s) and the queue's
  `retry_after` (660 s), so a job is never run twice at once. A day is read up to 200 pages
  (10,000 orders).
- **Orders:** `GET /orders`, 50 a page. Najem pages with `sort=reference` and
  `filter[reference_after]`, because `page=` stops after 10 pages.
- **Filters:** `filter[business_date]=<day>` and `filter[status]=4`. Status 4 is Closed.
- **Amounts:** total = `total_price`, which includes VAT. VAT = the sum of the order's
  `taxes[].pivot.amount`. Sales before VAT = total − VAT.

## Not verified yet (check in the Foodics sandbox before a customer relies on it)

- **Returns:** returned orders (status 5) and voids are not counted. If Foodics keeps the
  original as Closed, a refund is not deducted. The tool says so in its note.
- **Order taxes:** this assumes the order-level `taxes` array holds the whole order's VAT,
  including charges.
- **Business name:** read from `GET /whoami` (`data.business.name`). If that fails, the
  card shows no name and the link still works.

## To switch it on

1. **Register the app (the owner's step).** Ask Foodics for a production app, at
   support@foodics.com:
   - scope: read orders (`orders.list`) and `general.read`;
   - redirect URL: `https://najemai.ae/api/integrations/foodics/callback`.

   Ask for a sandbox account too, to test.
2. **Add the keys (the owner adds them, nobody else).** Put these in the server `.env`, then run
   `php artisan config:cache`:
   ```
   FOODICS_CLIENT_ID=
   FOODICS_CLIENT_SECRET=
   ```
3. **Deploy.** Run `php artisan migrate` (tables `foodics_connections` and `foodics_daily_sales`).
   The queue worker and the scheduler must be running, as they already are for other jobs.
