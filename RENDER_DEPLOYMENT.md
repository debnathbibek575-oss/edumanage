# Deploying EduManage on Render

This guide explains how to deploy **EduManage (Smart Coaching & Institute Management System)** to **Render** as a unified full-stack Web Service with persistent SQLite storage, automated backups, and WhatsApp Business API notifications.

---

## 1. Prerequisites

- A GitHub repository containing the EduManage source code (make sure `.gitignore` excludes `.env`, `data/`, `dist/`, `node_modules/`, and `*.sqlite` / `*.db` files).
- A [Render](https://render.com) account (a **Starter** or higher Web Service plan is required to attach a **Render Persistent Disk**).
- Node.js **24+** (automatically selected via `.node-version` and `package.json` `engines`).

---

## 2. Option A: Deploy with `render.yaml` (Blueprint)

1. Push your repository to GitHub.
2. In the Render Dashboard, click **New +** → **Blueprint**.
3. Connect your GitHub repository. Render detects `render.yaml` automatically.
4. Enter optional secrets when prompted (`WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`), then click **Apply**.

---

## 3. Option B: Manual Web Service Setup on Render

1. In the Render Dashboard, click **New +** → **Web Service**.
2. Connect your GitHub repository.
3. Configure the service settings:
   - **Runtime**: `Node`
   - **Build Command**:
     ```bash
     npm install --include=dev && npm run build
     ```
     *(Using `--include=dev` ensures Vite, Tailwind CSS, and TypeScript build dependencies install even when `NODE_ENV=production` is set.)*
   - **Start Command**:
     ```bash
     npm start
     ```
   - **Health Check Path**: `/api/health`

---

## 4. Persistent Disk Configuration (Critical for SQLite)

Render's container filesystem is ephemeral across restarts and redeployments. To preserve all teacher accounts, batches, students, attendance, marks, fees, and notification logs:

1. Open your Web Service in Render → **Disks** → **Add Disk**.
2. Set:
   - **Name**: `edumanage-data`
   - **Mount Path**: `/var/data`
   - **Size**: `1 GB` (or larger as needed)
3. Ensure `DATABASE_PATH` is set to `/var/data/edumanage.sqlite` (this is also the automatic default when `NODE_ENV=production`).
4. SQLite WAL files and automatic snapshot backups (`/var/data/backups`) are stored on this persistent disk and survive restarts and redeployments.

---

## 5. Required & Optional Environment Variables

Configure these under **Environment** in your Render Web Service:

| Variable | Required | Recommended Value | Description |
| :--- | :---: | :--- | :--- |
| `NODE_ENV` | Yes | `production` | Enables production logging, secure cookies, and disables public demo credentials. |
| `PORT` | Auto | `3000` (Render injects `PORT`) | Port the Express server binds to. |
| `HOST` | Yes | `0.0.0.0` | Network interface for Express (`0.0.0.0` required by Render). |
| `DATABASE_PATH` | Yes | `/var/data/edumanage.sqlite` | Path to the SQLite database on Render Persistent Disk. |
| `SESSION_SECRET` | Yes | *64+ char random hex string* | Secret used to HMAC-sign HTTP-only session tokens. Generate with `openssl rand -hex 32` or Render's **Generate** button. |
| `ENABLE_DEMO_CREDENTIALS` | No | `false` | Keeps demo login hints and quick-fill buttons hidden in production. |
| `SEED_DEMO_DATA` | No | `false` | Prevents seeding demo accounts into production databases. |
| `WHATSAPP_API_VERSION` | No | `v21.0` | Meta Graph API version for WhatsApp Cloud API. |
| `WHATSAPP_PHONE_NUMBER_ID` | No | *(Your Meta Phone Number ID)* | Meta WhatsApp Business Phone Number ID. |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | No | *(Your Meta WABA ID)* | Optional Meta WhatsApp Business Account ID. |
| `WHATSAPP_ACCESS_TOKEN` | No | *(Your Meta System Access Token)* | Permanent/System User Token for WhatsApp Cloud API. |
| `WHATSAPP_TEMPLATE_NAME` | No | `fee_payment_reminder` | Meta-approved template name for business-initiated fee reminders. |
| `WHATSAPP_TEMPLATE_LANGUAGE` | No | `en` | Meta template language code (e.g., `en`, `en_US`). |
| `WHATSAPP_SAFE_TEST_MODE` | No | `false` | Set `true` to prevent live sends to non-allowlisted guardians during testing. |
| `WHATSAPP_TEST_ALLOWLIST` | No | *(Comma-separated E.164 numbers)* | Allowed test recipient numbers when `WHATSAPP_SAFE_TEST_MODE=true`. |

> **Security Note**: Never commit `.env` files, `SESSION_SECRET`, or WhatsApp tokens to GitHub. In production (`NODE_ENV=production`), public demo login hints and pre-filled demo passwords are disabled—teachers create their own secure accounts via **Teacher Portal → New Teacher Account**.

---

## 6. Configuring WhatsApp Business Platform API

EduManage automatically checks for students with **more than 2 consecutive unpaid months** and sends Meta-approved template reminders to guardians who have **WhatsApp opt-in consent enabled** and valid international E.164 phone numbers (`+<country><number>`), with **duplicate reminder prevention**, **Safe Test Mode**, and **retry support** for failed deliveries.

To enable live Meta WhatsApp delivery:
1. Create a Meta Business App at [developers.facebook.com](https://developers.facebook.com) and add the **WhatsApp** product.
2. Create and get approval for a **Utility** WhatsApp Message Template (default name: `fee_payment_reminder`, language: `en`) with 4 body parameters:
   - `{{1}}`: Student Name & ID
   - `{{2}}`: Pending Fee Amount
   - `{{3}}`: Consecutive Pending Months
   - `{{4}}`: Teacher & Coaching Institute Name
3. Copy your **Phone Number ID** and generate a permanent **System User Access Token** with `whatsapp_business_messaging` permission.
4. Add `WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_ACCESS_TOKEN` in Render's **Environment** tab (or configure them per teacher inside **Fees & WhatsApp → API Settings**).
5. To verify live Meta template delivery safely without messaging real guardians, enable **Safe Test Mode** (`WHATSAPP_SAFE_TEST_MODE=true`) and set `WHATSAPP_TEST_ALLOWLIST` to your own Meta-verified test number.
6. If no credentials are configured, EduManage safely operates in **Sandbox Simulation Mode** and logs simulated reminders without external API calls.

---

## 7. Database Backup & Recovery

EduManage includes built-in backup and recovery tools inside **Reports & Backups**:
1. **SQLite Snapshot**: Uses Node's native `sqlite.backup()` to write a consistent point-in-time snapshot into `/var/data/backups/`.
2. **Download JSON Backup**: Exports all batches, students, attendance, tests, marks, daily performance, routines, notices, fee dues, and payment receipts for your teacher account as a `.json` file you can store off-site.
3. **Restore JSON**: Upload a previously exported `.json` backup to atomically restore your institute records inside a SQLite transaction.

Additionally, configure **Render Disk Snapshots** in your Render Dashboard for automated infrastructure-level backups of `/var/data`.

---

## 8. Post-Deployment Verification Checklist

After Render finishes deploying:
1. Visit `https://<your-service>.onrender.com/api/health` and confirm HTTP `200` with `{"status":"ok","database":"connected"}`.
2. Open `https://<your-service>.onrender.com` and verify the landing page loads with Light/Dark mode toggle.
3. Register a Teacher account under **Teacher Login → New Teacher Account** (confirm demo buttons are hidden).
4. Create a batch, enroll a student, mark attendance, create a test & enter marks, record a fee payment, download a PDF report card, and export Excel analytics.
5. Trigger a manual restart in Render and verify all created records persist from `/var/data/edumanage.sqlite`.
