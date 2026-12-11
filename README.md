# Najem AI

Arabic, right-to-left platform for the 149 Najem agents across three companies
(finance and accounting; judicial, legal and compliance; operations and execution).

| Folder | What it is | Runs on |
| --- | --- | --- |
| `backend/` | Laravel 12 API under `/api/v1` (orchestrator, Najem Bot, invoice audit and ledger) | PHP 8.2+ |
| `frontend/` | Next.js 15 (App Router, React 19, Tailwind) site and app, Arabic at `/ar` | Node 20+ |

Laravel 12 is used instead of 11 because Composer blocks every Laravel 11 release
for unpatched security advisories.

## Pages

- `/ar` landing page
- `/ar/workflow` workflow builder: prompt → six-stage pipeline with up to four agents; legal prompts are grounded in the organisation's memory files
- `/ar/invoices/audit` purchase invoice audit: 5% VAT, totals above 50,000 AED go to management on WhatsApp

The browser never sees the API token: `frontend/src/app/api/*` call Laravel from the server.

## Run locally

```powershell
# API on http://127.0.0.1:8000
cd backend
composer install
copy .env.example .env          # set NAJEM_ORCHESTRATOR_TOKEN to a long random value
php artisan key:generate
php artisan migrate
php artisan serve --port=8000

# Site on http://localhost:3000
cd ..\frontend
npm install
copy .env.example .env.local    # same NAJEM_ORCHESTRATOR_TOKEN as the backend
npm run build
npm start
```

## Tests

```powershell
cd backend;  php vendor/phpunit/phpunit/phpunit
cd frontend; npm test; npx tsc --noEmit
```

## Agent skills and automations

- Every agent carries `skills`: ids from the `skills` library in the catalog (28 skills, 2026 UAE
  rules: VAT, e-invoicing, corporate tax, IFRS 18, labour law, PDPL, tenancy, advertiser permit…).
  The core skill `core-method` applies to all. Chat and workflow runs send the agents' skills to the
  model as instructions (`AgentCatalogService::briefLines`).
- A saved workflow has a trigger (`upload`, `message`, `daily`, `weekly`, `monthly`), a channel
  (`whatsapp`, `email`, `both`) and an on/off switch, set in Settings → Saved workflows.
  - **Run now:** `POST /api/workflows/{id}/run`, always available to the owner.
  - **Webhook** (switched-on workflows): `POST /api/hooks/workflows/{token}` with
    `{ "text", "amount_aed", "data" }`, all optional. The 48-character token is the credential.
  - **Schedule** (switched-on daily, weekly or monthly workflows): 08:00 UAE time, run by
    `php artisan najem:run-workflows` every five minutes through Laravel's scheduler. The server
    needs one cron line: `* * * * * cd <backend> && php artisan schedule:run >> /dev/null 2>&1`.
- Each run is masked, stored in `automation_runs`, sent above the workflow's limit to the
  approver on WhatsApp, and reported to the owner. At most `NAJEM_MAX_WORKFLOW_RUNS_PER_DAY`
  runs (default 24) per workflow in 24 hours.

The agent catalog lives in `backend/resources/data/najem-agent-catalog.json`;
`frontend/src/data/` holds a copy, and a frontend test fails if the two differ.
