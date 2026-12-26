# Remove Admin Pages (finall frontend)

## Intent
User requested removing these admin pages from finall: `/audit`, `/vendors`, `/payments`, `/invoices` (including `/invoices/[id]`), `/inbox`, `/dashboard`.

## Scope
- Frontend only (`D:\giri\finall\frontend`). No backend/API/DB/auth changes.
- Delete route folders: `src/app/(admin)/audit`, `dashboard`, `inbox`, `invoices`, `payments`, `vendors`.
- Remove the 6 nav entries from `src/app/(admin)/layout.tsx`.
- Add a minimal admin home at `src/app/(admin)/page.tsx` so logged-in users have a landing.
- Update redirects in `src/app/page.tsx`, `src/app/login/page.tsx`, `src/app/register/page.tsx` to point to `/` (admin home) instead of `/dashboard`.

## Non-goals
- No copy rewrite of terms/privacy/marketing text.
- No backend route removal.

## Approved
User confirmed "yes, do it" with the proposed minimal admin-home landing.
