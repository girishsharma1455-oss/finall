# Finall — Invoice Email Audit SaaS

Finall is a small SaaS-style admin app that reads invoice emails, extracts invoice data, tracks payments, and runs automated AP audit checks.

## What it does

- **Reads invoice emails** from an IMAP mailbox (or a built-in demo inbox).
- **Extracts invoice fields** (vendor, invoice number, dates, PO, totals, tax, line items, bank details) using a deterministic parser (with optional OpenAI fallback).
- **Stores everything in SQLite** (tenants, users, vendors, emails, attachments, invoices, payments, audit findings).
- **Audits invoices & payments** for:
  - duplicate invoice numbers / duplicate invoice files
  - line-item / tax / total mismatches
  - missing or invalid purchase orders
  - PO vendor/amount mismatches
  - unverified vendors and bank-account changes
  - overdue/unpaid invoices, partial/overpayments
  - unmatched payments, allocation mismatches, duplicate payments
- **Admin panel** (Next.js) to review inbox ingestion, invoices, payments, vendors, and audit findings.

## Tech stack

- **Frontend:** Next.js (App Router) + React + TypeScript (`frontend/`)
- **Backend:** Node.js + Express + TypeScript (`backend/`)
- **Database:** SQLite + Prisma ORM (`backend/prisma/schema.prisma`)
- **Mail ingestion:** `imapflow` + `mailparser` (IMAP) and Gmail API via OAuth 2.0
- **Parsing:** built-in heuristic extractor (+ optional OpenAI extraction fallback)

## Project structure

```text
.
â”œâ”€â”€ backend/                  # API, mail ingestion, audit engine, SQLite
â”‚   â”œâ”€â”€ fixtures/             # Demo invoice emails
â”‚   â”œâ”€â”€ src/
â”‚   â”‚   â”œâ”€â”€ db/               # schema, migrations, seed
â”‚   â”‚   â”œâ”€â”€ routes/           # auth + API routes
â”‚   â”‚   â”œâ”€â”€ services/         # extractor, ingest, mail sync, audit, store
â”‚   â”‚   â””â”€â”€ index.ts          # Express server
â”‚   â”œâ”€â”€ .env.example
â”‚   â””â”€â”€ package.json
â”œâ”€â”€ landing/                  # Public marketing website (separate frontend + backend)
â”‚   â”œâ”€â”€ frontend/             # Next.js landing page (port 3002)
â”‚   â””â”€â”€ backend/              # Express lead-capture API (port 4010)
â”œâ”€â”€ frontend/                 # Next.js admin panel
â”‚   â”œâ”€â”€ src/app/              # admin pages (dashboard/inbox/invoices/payments/vendors/audit)
â”‚   â”œâ”€â”€ .env.example
â”‚   â””â”€â”€ package.json
â””â”€â”€ README.md
```

## Setup

### Prerequisites

- Node.js 22+ (Node 24 recommended)
- npm

### 1) Backend

```bash
cd backend
npm install
cp .env.example .env
npx prisma generate
npx prisma db push
npm run dev
```

Backend runs on `http://localhost:4000`.

Create your first workspace from the Register page (`/register`) or via `POST /api/auth/register`. No demo/seed data is included.

### 2) Frontend

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

Frontend runs on `http://localhost:3000`. If port 3000 is busy, run `npx next dev -p 3001` instead and keep `APP_URL` and `CORS_ORIGINS` in `backend/.env` pointing at port `3001`.

## Using real IMAP email

Set these in `backend/.env` (or connect a mailbox from the Inbox page):

```env
IMAP_HOST=imap.example.com
IMAP_PORT=993
IMAP_USER=ap@yourcompany.com
IMAP_PASSWORD=your-app-password
IMAP_FOLDER=INBOX
```

Then use **Sync mailbox** in the admin panel.

## Connect Gmail (OAuth)

1. Open Google Cloud Console, create/select a project, and enable the **Gmail API**.
2. Configure the Google Auth Platform / OAuth consent screen:
   - **User type:** `External` (works with any Gmail account; add test users while in Testing mode). Use `Internal` only for Google Workspace accounts in your own organization.
   - **Scopes:** `gmail.readonly`, `userinfo.email` (the app does not request `gmail.send`)
   - **Test users:** add the Gmail address(es) you will connect.
3. Create an OAuth client ID of type **Web application** with:
   - Authorized JavaScript origin: `http://localhost:3001` (or `http://localhost:3000` if the frontend runs there)
   - Authorized redirect URI: `http://localhost:4000/api/integrations/gmail/callback`
4. Copy the client credentials into `backend/.env`:
   ```env
   GOOGLE_CLIENT_ID=your-client-id
   GOOGLE_CLIENT_SECRET=your-client-secret
   GOOGLE_REDIRECT_URI=http://localhost:4000/api/integrations/gmail/callback
   APP_URL=http://localhost:3001
   CORS_ORIGINS=http://localhost:3000,http://localhost:3001
   ```
5. Restart the backend, open **Inbox**, click **Connect Gmail**, approve access, then click **Sync mailbox** to ingest recent inbox emails.

## Going to production (public Gmail OAuth)

In **Testing** mode only accounts listed under **Test users** can connect (max 100). To let any Google user connect, deploy the app and complete Google OAuth verification.

### 1. Deploy the app on a public HTTPS domain
- Deploy the backend (Express + SQLite) with a persistent disk for `backend/data/` and `STORAGE_DIR`, e.g. Render/Railway/Fly.io or a VPS behind HTTPS. Note its API origin, e.g. `https://api.your-domain.com`.
- Deploy the frontend (Next.js) on Vercel or similar at e.g. `https://app.your-domain.com` with `NEXT_PUBLIC_API_URL=https://api.your-domain.com/api`.
- Backend production env:
  ```env
  NODE_ENV=production
  PORT=4000
  JWT_SECRET=<long random secret>
  DATABASE_URL="file:../data/ledgerlens.db"
  CORS_ORIGINS=https://app.your-domain.com
  APP_URL=https://app.your-domain.com
  GOOGLE_CLIENT_ID=...
  GOOGLE_CLIENT_SECRET=...
  GOOGLE_REDIRECT_URI=https://api.your-domain.com/api/integrations/gmail/callback
  ```
- Run `npx prisma migrate deploy` (or `prisma db push`) and `npm run build` on the backend.

### 2. Update the Google Cloud OAuth app
- **Google Auth Platform → Branding**
  - App name, support email, app logo, app domain `app.your-domain.com`, privacy policy `https://app.your-domain.com/privacy`, terms `https://app.your-domain.com/terms`, authorized domains `your-domain.com`.
  - Replace the placeholder company/contact details in `frontend/src/app/privacy/page.tsx` and `terms/page.tsx` first.
- **Clients → your Web client**
  - Authorized JavaScript origin: `https://app.your-domain.com`
  - Authorized redirect URI: `https://api.your-domain.com/api/integrations/gmail/callback`
  - Keep a separate dev client (or extra localhost URIs) for local development.
- **Data Access** — confirm scopes: `gmail.readonly`, `userinfo.email` only.
- **Audience → Publish app** to move from Testing to Production.
- **Verification:** submit for Google OAuth verification. `gmail.readonly` is a **restricted scope**, so expect to provide scope justification, a demo video, verified domain ownership, and possibly a third-party CASA security assessment. Until verified, apps are limited to 100 users and show an “unverified app” warning.

### 3. Production checklist
- Use a strong `JWT_SECRET` and HTTPS everywhere; keep `.env` out of version control.
- Back up the SQLite database and attachment storage, or migrate to a managed database for multi-instance deployments.
- Disconnect Gmail removes stored OAuth tokens; encourage users to revoke access from their Google Account if desired.
- If you do not want to go through Google verification, keep Gmail OAuth for test users and offer IMAP (app password) or invoice upload for everyone else.

## API overview

- `POST /api/auth/register` / `POST /api/auth/login` / `GET /api/auth/me`
- `GET /api/dashboard`
- `POST /api/mailboxes/sync` â€” sync the connected Gmail or IMAP mailbox
- `GET /api/integrations/gmail/connect` â€” start Gmail OAuth (returns `{ url }`)
- `GET /api/integrations/gmail/callback` â€” Gmail OAuth redirect URI
- `POST /api/integrations/gmail/disconnect` â€” disconnect a Gmail mailbox
- `POST /api/invoices/upload` â€” upload and extract an invoice file
- `GET /api/invoices`, `GET /api/invoices/:id`, `PATCH /api/invoices/:id/status`
- `GET /api/payments`, `POST /api/payments`, `POST /api/payments/:id/allocate`
- `GET /api/vendors`, `POST /api/vendors`
- `POST /api/audit/run`, `GET /api/audit/findings`, `GET /api/audit/runs`

## Notes

- Money is stored as integer cents to avoid floating point errors.
- No demo/seed data is included; create the first workspace from `/register`.
- For production use, move secrets to a secret manager, add RBAC/SSO, use a managed DB, add background job queues, and harden email parsing/sandboxing.

