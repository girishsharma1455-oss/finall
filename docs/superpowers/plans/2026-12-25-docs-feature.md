# Docs Feature Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a backend-persisted `/docs` workspace in finall for creating/editing Word-like rich-text docs (TipTap) and Excel-like spreadsheets (FortuneSheet).

**Architecture:** Add a `Document` Prisma model (tenant-scoped, JSON content string) and Express CRUD routes under `/api/docs` with auth+tenant checks, optimistic-concurrency (`updatedAt`) conflict (409), and a 5MB JSON body limit on docs routes only. Frontend adds admin `/docs` list + `/docs/[id]` editor pages using TipTap and FortuneSheet (dynamic, ssr:false), with debounced serialized autosave and leave-page warning.

**Tech Stack:** Next.js/React/TypeScript (finall frontend), Express/Prisma/SQLite (finall backend), `@tiptap/react@^2` + StarterKit/extensions, `@fortune-sheet/react` + `@fortune-sheet/core`.

**Spec:** `docs/superpowers/specs/2026-12-25-remove-admin-pages-design.md` (context) + user-approved design in chat (2026-12-25) with the constraints below.

## Global Constraints

- Backend-persisted per tenant (Prisma/SQLite); no `.env` edits.
- Use TipTap for rich text and FortuneSheet (`@fortune-sheet/react`) for spreadsheet (full-fidelity libs).
- Convert FortuneSheet data to celldata correctly, and verify that values, formulas and formatting survive a reload.
- Reject stale saves with a 409 using `updatedAt`, and show a message without discarding the user's edits.
- Raise the body size limit for the docs routes only, for example to 5 MB.
- Scope every query by `tenantId` and test that another tenant gets a 404.
- Run autosaves one at a time, and save or warn about pending changes when leaving the page.
- Back up the database before `prisma db push`.

## Review Focus

- Stale-save conflict: two tabs / old `updatedAt` must return 409 and UI must keep local edits + show conflict message.
- Tenant isolation: doc id from tenant A requested by tenant B returns 404 (not 200/403 leak).
- Spreadsheet reload fidelity: values, formulas, formatting persist after save -> reload (celldata/data normalized).
- Autosave race: rapid edits do not send concurrent PUTs out of order; final content wins.
- Large doc payload: docs save >100kb works (5MB route limit) while global limit remains unchanged.

---
### Task 1: Backend data model + DB backup + push

**Files:**
- Modify: `finall/backend/prisma/schema.prisma`
- Modify: `finall/backend/src/index.ts` (no body-limit change globally)
- Create: `finall/backend/src/routes/docs.ts`
- Modify: `finall/backend/src/routes/api.ts` or `finall/backend/src/index.ts` (mount)

- [ ] **Step 1:** Back up DB before schema push. Run: `Copy-Item D:\giri\finall\data\ledgerlens.db D:\giri\finall\data\ledgerlens.db.bak-2026-12-25-docs` (only if DB exists). Expected: backup file created.
- [ ] **Step 2:** Add `Document` model to `schema.prisma`: `id String @id`, `tenantId String @map("tenant_id")`, `title String`, `type String` (RICH_TEXT|SPREADSHEET), `content String @default("")`, `createdAt String @map("created_at")`, `updatedAt String @map("updated_at")`, relation `tenant Tenant @relation(fields:[tenantId],references:[id],onDelete:Cascade)`, `@@index([tenantId]) @@map("documents")`; add `documents Document[]` to `Tenant`.
- [ ] **Step 3:** Run `cd D:\giri\finall\backend; $env:DATABASE_URL="file:../data/ledgerlens.db"; npx.cmd prisma db push` and then `npx.cmd prisma generate`. Expected: schema in sync.

### Task 2: Docs API (tenant-scoped, 409 stale save, 5MB limit)

**Files:**
- Create: `finall/backend/src/routes/docs.ts`
- Modify: `finall/backend/src/index.ts`

- [ ] **Step 1:** Create `docsRouter` (Express Router) with `requireAuth` on all routes. Use `express.json({limit:'5mb'})` only on this router (or per-route) — do NOT raise global limit.
- [ ] **Step 2:** Implement handlers:
  - `GET /` list `{items:[{id,title,type,updatedAt,createdAt}]}` where `tenantId=auth.tenantId`.
  - `POST /` body `{title,type}` validate type in RICH_TEXT|SPREADSHEET; create with default content (`RICH_TEXT` => JSON doc `{"type":"doc","content":[{"type":"paragraph"}]}`, `SPREADSHEET` => JSON string of one default sheet with celldata) and now timestamps.
  - `GET /:id` findFirst by `{id, tenantId}`; 404 if missing.
  - `PUT /:id` body `{title?,content?,updatedAt}` require `updatedAt` (client's last seen). Load by `{id,tenantId}` 404 if missing; if stored.updatedAt !== body.updatedAt return 409 `{error:{code:"conflict",message:"Document changed elsewhere. Reload to see latest, or copy your edits before retrying."},current:{id,title,type,content,updatedAt}}`. Else update with new `updatedAt=nowISO()`.
  - `DELETE /:id` deleteMany by `{id,tenantId}`; 404 if count 0.
- [ ] **Step 3:** Mount: `app.use('/api/docs', express.json({ limit: '5mb' }), docsRouter);` (and keep global 10mb? actually global is 10mb already; requirement says "raise for docs routes only, for example to 5 MB" - set docs to 5mb explicitly and lower global? simplest: set global to 1mb and docs to 5mb; or keep global as-is but ensure docs has 5mb. To satisfy "raise for docs routes only" set global to `1mb` and docs router to `5mb`). Apply carefully.
- [ ] **Step 4:** Manual API verify with node/fetch or PowerShell: create doc, get, stale PUT => 409, wrong-tenant simulation (second tenant) => 404. Expected: all pass.

### Task 3: Frontend deps + nav + docs list page

**Files:**
- Modify: `finall/frontend/package.json` (install deps)
- Modify: `finall/frontend/src/app/(admin)/layout.tsx`
- Create: `finall/frontend/src/app/(admin)/docs/page.tsx`

- [ ] **Step 1:** Install deps in `finall/frontend`: `npm.cmd install @tiptap/react @tiptap/pm @tiptap/starter-kit @tiptap/extension-underline @tiptap/extension-link @tiptap/extension-text-align @tiptap/extension-highlight @tiptap/extension-placeholder @tiptap/extension-table @tiptap/extension-table-row @tiptap/extension-table-header @tiptap/extension-table-cell @fortune-sheet/react @fortune-sheet/core`.
- [ ] **Step 2:** Add NAV item `{ href: '/docs', label: 'Docs', icon: '<doc icon path>' }`.
- [ ] **Step 3:** Build docs list page: fetch `GET /api/docs`; show table/cards with title/type/updatedAt; buttons New Document / New Spreadsheet call `POST /api/docs` then `router.push(/docs/${id})`; delete with confirm. Handle loading/error/empty.

### Task 4: Rich text editor (TipTap)

**Files:**
- Create: `finall/frontend/src/components/docs/RichTextEditor.tsx`

- [ ] **Step 1:** Client component using `useEditor` + `EditorContent` from `@tiptap/react`, `StarterKit`. Extensions: StarterKit, Underline, Link, TextAlign (headings+paragraphs), Highlight, Placeholder, Table/TableRow/TableHeader/TableCell.
- [ ] **Step 2:** Props: `content` (JSON string/object), `onChange(jsonString)`. Parse content safely; on `editor.on('update')` emit `JSON.stringify(editor.getJSON())`.
- [ ] **Step 3:** Toolbar with bold/italic/underline/strike, headings, lists, blockquote, code block, link, table insert, undo/redo; active states via `editor.isActive`.
- [ ] **Step 4:** Style with existing app classes/plain CSS (no new design system).

### Task 5: Spreadsheet editor (FortuneSheet) + celldata fidelity

**Files:**
- Create: `finall/frontend/src/components/docs/SpreadsheetEditor.tsx`
- Create: `finall/frontend/src/app/(admin)/docs/[id]/page.tsx`

- [ ] **Step 1:** SpreadsheetEditor client component; `dynamic(() => import('./SpreadsheetEditorInner') ,{ssr:false})` or internal dynamic for Workbook. Props: `content` (JSON string of Sheet[]), `onChange(jsonString)`.
- [ ] **Step 2:** Parse sheets; pass to `<Workbook ref data={sheets} onChange={onChange} />`. On change, normalize each sheet so celldata is correct: if sheet has `data` matrix but missing/stale `celldata`, build celldata from `data` (iterate rows/cells, include cells with non-null v/m/ct/f/bg/fc/bl/it/fs etc.); preserve formulas (`f`), formatted value (`m`), raw value (`v`), and style fields. Save as `JSON.stringify(normalizedSheets)` using `ref.current?.getAllSheets()` when available.
- [ ] **Step 3:** Verify reload fidelity manually: enter value, formula (`=SUM(A1:A2)`), bold/background formatting; save; reload page; confirm all survive.

### Task 6: Doc editor page (autosave serialization + conflict + leave warning)

**Files:**
- Create: `finall/frontend/src/app/(admin)/docs/[id]/page.tsx`

- [ ] **Step 1:** Load doc via `GET /api/docs/:id`. State: doc, title, content, lastSavedUpdatedAt, dirty, saving, conflictMsg.
- [ ] **Step 2:** Autosave: debounce (e.g. 1500ms) on content/title change; serialize saves with an in-flight queue (one PUT at a time; if dirty changed while saving, run one more save after). Send `{title,content,updatedAt:lastSavedUpdatedAt}`. On success update `lastSavedUpdatedAt` from response. On 409 set `conflictMsg` and DO NOT overwrite local content/title; keep dirty so user can copy/retry after reload.
- [ ] **Step 3:** Manual Save button uses same serialized save function.
- [ ] **Step 4:** `beforeunload` warns when dirty or save in flight; on in-app navigation (Next router) show confirm/warn if dirty. Flush pending save on unmount best-effort? (not guaranteed on tab close; warning covers it).
- [ ] **Step 5:** Show save status (Saving/Saved/Conflict).

### Task 7: Verify end-to-end

- [ ] **Step 1:** Typecheck/build: `cd finall/frontend; npm.cmd run build` (or at least `npx.cmd tsc --noEmit`); backend `npm.cmd run -s build` if script exists else `npx.cmd tsc --noEmit`.
- [ ] **Step 2:** Run backend+frontend, create RICH_TEXT doc, edit, reload, confirm persists.
- [ ] **Step 3:** Create SPREADSHEET doc, enter values + formula + formatting, save, reload, confirm survives.
- [ ] **Step 4:** Stale save test: open same doc in two tabs, save tab A, then save tab B => 409 message, tab B edits remain.
- [ ] **Step 5:** Tenant isolation test: create doc as tenant A, request with tenant B token => 404.

## Notes

- FortuneSheet is DOM-based; never render on server.
- Keep JSON content as strings in DB; parse/stringify at edges.
- Use existing `api()` helper from `src/lib/api.ts` for authed requests.
