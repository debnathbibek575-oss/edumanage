# Deploying EduManage to Netlify

EduManage has been adapted to run seamlessly on **Netlify** using:

- **Netlify CDN (`dist/`)** for the React + TypeScript frontend
- **Netlify Functions (`netlify/functions/api.ts`)** wrapping the Express 5 backend via `serverless-http` (including binary MIME support for PDF Report Cards and Excel `.xlsx` exports)
- **Netlify Scheduled Functions (`netlify/functions/whatsapp-cron.ts`)** for hourly WhatsApp overdue fee checks (`0 * * * *`)
- **Turso (libSQL over HTTPS via `@libsql/client/web`)** for persistent serverless relational database storage (with automatic fallback to local `node:sqlite` for local development & tests)

---

## Architecture Overview on Netlify

```
Browser (React SPA)
   │
   ├── GET /*                 ──▶ Netlify Static CDN (dist/index.html)
   ├── ALL /api/*             ──▶ netlify/functions/api.ts (Express + serverless-http)
   └── Hourly Cron (0 * * * *)──▶ netlify/functions/whatsapp-cron.ts
                                         │
                                         ▼
                              Turso Cloud DB (libSQL / SQLite)
                              via TURSO_DATABASE_URL + TURSO_AUTH_TOKEN
```

> **Important:** Netlify Functions have an ephemeral `/tmp` filesystem that resets across cold starts. To keep teachers, students, attendance, marks, fees, notices, and logs persistent online, configure **Turso** (free tier includes generous database storage & row reads).

---

## Step 1: Create a Free Turso Database

1. Sign up at [https://turso.tech](https://turso.tech) and install/use the Turso dashboard or CLI.
2. Create a database (e.g., `edumanage-prod`).
3. Copy the **Database URL** (starts with `libsql://...`) -> save as `TURSO_DATABASE_URL`.
4. Generate a **Database Auth Token** -> save as `TURSO_AUTH_TOKEN`.

EduManage automatically creates all tables and indexes on first request to Turso — no manual SQL migration step is required.

---

## Step 2: Configure Environment Variables in Netlify

In **Netlify Dashboard -> Site configuration -> Environment variables**, add:

| Variable | Required | Value / Notes |
| --- | --- | --- |
| `NODE_ENV` | Yes | `production` |
| `TURSO_DATABASE_URL` | Yes (for persistence) | `libsql://your-db-org.turso.io` |
| `TURSO_AUTH_TOKEN` | Yes (with Turso) | Your Turso database auth token |
| `SESSION_SECRET` | **Yes** | Strong random 64-char hex string (`openssl rand -hex 32`) |
| `SEED_DEMO_DATA` | Optional | Set `true` for initial demo deploy (HR showcase), or `false` for clean coaching institute signup |
| `ENABLE_DEMO_CREDENTIALS` | Optional | Keep `false` in real institute production |
| `WHATSAPP_API_VERSION` | Optional | `v21.0` |
| `WHATSAPP_PHONE_NUMBER_ID` | Optional | Meta Cloud API Phone Number ID |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | Optional | Meta WhatsApp Business Account ID |
| `WHATSAPP_ACCESS_TOKEN` | Optional | Meta Permanent System User Token (kept secret on server only) |
| `WHATSAPP_TEMPLATE_NAME` | Optional | Approved template name (default: `fee_payment_reminder`) |
| `WHATSAPP_TEMPLATE_LANGUAGE` | Optional | Language code (default: `en`) |
| `WHATSAPP_SAFE_TEST_MODE` | Optional | `true` to restrict live WhatsApp sends to allowlisted test phones only |
| `WHATSAPP_TEST_ALLOWLIST` | Optional | Comma-separated E.164 test phone numbers |

---

## Step 3: Build & Redirect Configuration (`netlify.toml`)

Already configured in [`netlify.toml`](./netlify.toml):

- **Build command:** `npm run build`
- **Publish directory:** `dist`
- **Functions directory:** `netlify/functions`
- **Bundler:** `esbuild` with `external_node_modules = ["pdfkit", "exceljs", "@libsql/client"]` (preserves PDFKit `.afm` font metrics and ExcelJS runtime assets)
- **API Rewrite:** `/api/* -> /.netlify/functions/api/:splat` (`status = 200`, `force = true`)
- **SPA Fallback:** `/* -> /index.html` (`status = 200`)

---

## Step 4: Deploy to Netlify

1. Push your repository to GitHub (make sure `.env` and `data/` remain gitignored).
2. In Netlify, choose **Add new site -> Import an existing project** and select your repository.
3. Netlify automatically detects `netlify.toml`.
4. Add the environment variables from Step 2 before clicking **Deploy site** (or redeploy after setting them).

---

## Step 5: Verify the Live Deployment

1. Open `https://<your-site>.netlify.app/api/health`.
   Confirm `"status": "ok"`, `"database": "connected"`, `"databaseMode": "turso"`, and `"persistent": true`.
2. Log in as a teacher (or register a new coaching account), create a batch/student, record attendance & fees, and download a PDF Report Card and Excel Analytics export.
3. Re-check after a page refresh to confirm records persist in Turso.

---

## Notes on Free Hosting Tier & Backups

- **Scheduled Function (`whatsapp-cron.ts`)**: Runs hourly (`0 * * * *`) on deployed Netlify production sites to evaluate overdue fee reminders (`consecutiveUnpaidMonths >= 1`). Note: Netlify only invokes Scheduled Functions on **published production deploys** (not local dev unless invoked via Netlify CLI).
- **Database Backups on Netlify**: Use **JSON Export Backup** & **Restore JSON** inside the Teacher Backup section (works in both Turso and local SQLite modes), plus Turso's built-in point-in-time recovery. Local `.db` SQLite snapshot downloads apply only to self-hosted/Render local SQLite mode.
- **Function Timeouts**: Netlify synchronous functions allow ~10s–26s per request, which easily accommodates API queries, PDF generation, Excel exports, and Meta WhatsApp Cloud API dispatches.
