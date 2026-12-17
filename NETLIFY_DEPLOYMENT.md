# Deploying EduManage (Netlify Frontend + Render Backend + Turso DB)

EduManage uses a clean split-hosting production architecture:

- **Frontend (Netlify Static CDN)**: React + TypeScript + Tailwind built into `dist/` via `npm run build` (`NODE_VERSION = "24"` in `netlify.toml`, SPA fallback `/* -> /index.html`). No Netlify Functions are required.
- **Backend (Render Web Service)**: Express 5 API (`server/index.ts` via `npm start`) listening on `process.env.PORT` (`0.0.0.0`), handling authentication, CORS, PDF Report Cards, Excel exports, and the hourly WhatsApp scheduler.
- **Production Database (Turso libSQL)**: Connected over HTTPS via `@libsql/client/web` using `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`. Local VS Code development continues using Node 24 SQLite (`data/edumanage.db`).

---

## Step 1: Create a Free Turso Database

1. Sign up at [https://turso.tech](https://turso.tech) and create a database (e.g. `edumanage-prod`).
2. Copy the **Database URL** (`libsql://...`) → `TURSO_DATABASE_URL`.
3. Create a **Database Auth Token** → `TURSO_AUTH_TOKEN`.

EduManage automatically creates all tables and indexes on startup.

---

## Step 2: Deploy the Express Backend to Render

1. Push your branch/repo to GitHub.
2. In **Render Dashboard**, create a **New Web Service** (or Blueprint from `render.yaml`) connected to your GitHub repo:
   - **Build Command:** `npm install --include=dev && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
3. Add Render Environment Variables:
   - `NODE_ENV` = `production`
   - `HOST` = `0.0.0.0`
   - `SESSION_SECRET` = strong random string (at least 32 chars, e.g. `openssl rand -hex 32`)
   - `TURSO_DATABASE_URL` = `libsql://your-db.turso.io`
   - `TURSO_AUTH_TOKEN` = your Turso auth token
   - `CORS_ORIGIN` = `https://your-site.netlify.app` *(update once Netlify URL is created)*
   - `ENABLE_DEMO_CREDENTIALS` = `false` *(or `true` temporarily for demo showcase if `NODE_ENV` allows; use `SEED_DEMO_DATA=true` once if you want sample teachers/students seeded)*
   - Optional WhatsApp Cloud API vars: `WHATSAPP_API_VERSION`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANGUAGE`, `WHATSAPP_SAFE_TEST_MODE`, `WHATSAPP_TEST_ALLOWLIST`.
4. Copy your live Render URL (for example, `https://edumanage-api.onrender.com`).

---

## Step 3: Deploy the React Frontend to Netlify

1. In **Netlify Dashboard → Add new site → Import an existing project**, select your GitHub repo.
2. Netlify reads `netlify.toml` automatically:
   - **Build command:** `npm run build`
   - **Publish directory:** `dist`
3. Under **Site configuration → Environment variables**, add:
   - `VITE_API_BASE_URL` = `https://your-render-service.onrender.com` *(exact Render backend URL, no trailing slash)*
4. Deploy the site and copy your Netlify URL (for example, `https://your-site.netlify.app`).
5. Go back to **Render → Environment Variables**, set `CORS_ORIGIN` = `https://your-site.netlify.app` (no trailing slash), and redeploy/restart Render.

---

## Step 4: Verify Production End-to-End

1. Open `https://your-render-service.onrender.com/api/health`:
   Confirm `"status": "ok"`, `"database": "connected"`, `"databaseMode": "turso"`, and `"persistent": true`.
2. Open `https://your-site.netlify.app`:
   - Test Teacher/Student registration or login.
   - Refresh the page and confirm the session stays active.
   - Create a student/fee payment, refresh, and confirm persistence in Turso.
   - Download a PDF Report Card and an Excel export.
