# Najem AI

Arabic, right-to-left platform for the 149 Najem agents across three companies
(finance and accounting; judicial, legal and compliance; operations and execution).

| Folder | What it is | Runs on |
| --- | --- | --- |
| `backend/` | Laravel 12 API under `/api/v1` (orchestrator, uae-court proxy, invoice audit and ledger) | PHP 8.2+ |
| `frontend/` | Next.js 15 (App Router, React 19, Tailwind) site and app, Arabic at `/ar` | Node 20+ |

Laravel 12 is used instead of 11 because Composer blocks every Laravel 11 release
for unpatched security advisories.

## Pages

- `/ar` landing page
- `/ar/workflow` workflow builder: prompt → six-stage pipeline with up to four agents; legal prompts run on the local `uae-court` model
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

The agent catalog lives in `backend/resources/data/najem-agent-catalog.json`;
`frontend/src/data/` holds a copy, and a frontend test fails if the two differ.
