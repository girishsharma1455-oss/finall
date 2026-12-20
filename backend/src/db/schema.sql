PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- ============================================================
-- Tenancy & auth
-- ============================================================
CREATE TABLE IF NOT EXISTS tenants (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  slug        TEXT NOT NULL UNIQUE,
  plan        TEXT NOT NULL DEFAULT 'trial',
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'admin',
  created_at    TEXT NOT NULL
);

-- ============================================================
-- Vendor master
-- ============================================================
CREATE TABLE IF NOT EXISTS vendors (
  id              TEXT PRIMARY KEY,
  tenant_id       TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  tax_id          TEXT,
  email           TEXT,
  bank_name       TEXT,
  bank_account    TEXT,
  currency        TEXT NOT NULL DEFAULT 'USD',
  status          TEXT NOT NULL DEFAULT 'active', -- active | unverified | blocked
  notes           TEXT,
  created_at      TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_vendors_tenant_name ON vendors(tenant_id, normalized_name);

-- ============================================================
-- Purchase orders (the "order" leg of a 3-way match)
-- ============================================================
CREATE TABLE IF NOT EXISTS purchase_orders (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  po_number   TEXT NOT NULL,
  vendor_id   TEXT REFERENCES vendors(id) ON DELETE SET NULL,
  currency    TEXT NOT NULL DEFAULT 'USD',
  subtotal_cents INTEGER NOT NULL DEFAULT 0,
  tax_cents      INTEGER NOT NULL DEFAULT 0,
  total_cents    INTEGER NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'open', -- open | closed | cancelled
  issued_at   TEXT NOT NULL,
  notes       TEXT,
  created_at  TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_po_tenant_number ON purchase_orders(tenant_id, po_number);

CREATE TABLE IF NOT EXISTS po_lines (
  id            TEXT PRIMARY KEY,
  po_id         TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  line_no       INTEGER NOT NULL,
  description   TEXT NOT NULL,
  quantity      REAL NOT NULL DEFAULT 1,
  unit_price_cents INTEGER NOT NULL DEFAULT 0,
  amount_cents     INTEGER NOT NULL DEFAULT 0
);

-- ============================================================
-- Mailboxes & raw email
-- ============================================================
CREATE TABLE IF NOT EXISTS mailboxes (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  address       TEXT NOT NULL,
  provider      TEXT NOT NULL DEFAULT 'imap',
  imap_host     TEXT,
  imap_port     INTEGER DEFAULT 993,
  imap_user     TEXT,
  imap_password TEXT,
  folder        TEXT DEFAULT 'INBOX',
  status        TEXT NOT NULL DEFAULT 'active',
  last_synced_at TEXT,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS emails (
  id               TEXT PRIMARY KEY,
  tenant_id        TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  mailbox_id       TEXT REFERENCES mailboxes(id) ON DELETE SET NULL,
  message_id       TEXT NOT NULL,
  from_address     TEXT NOT NULL,
  from_name        TEXT,
  to_address       TEXT,
  subject          TEXT NOT NULL,
  received_at      TEXT NOT NULL,
  body_text        TEXT,
  attachment_count INTEGER NOT NULL DEFAULT 0,
  has_invoice      INTEGER NOT NULL DEFAULT 0,
  raw_sha256       TEXT,
  status           TEXT NOT NULL DEFAULT 'received', -- received | processed | skipped | error
  error            TEXT,
  processed_at     TEXT,
  created_at       TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_emails_tenant_message ON emails(tenant_id, message_id);
CREATE INDEX IF NOT EXISTS ix_emails_tenant_received ON emails(tenant_id, received_at DESC);

CREATE TABLE IF NOT EXISTS attachments (
  id           TEXT PRIMARY KEY,
  tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email_id     TEXT NOT NULL REFERENCES emails(id) ON DELETE CASCADE,
  filename     TEXT NOT NULL,
  mime_type    TEXT NOT NULL,
  size_bytes   INTEGER NOT NULL DEFAULT 0,
  storage_path TEXT,
  sha256       TEXT NOT NULL,
  kind         TEXT NOT NULL DEFAULT 'other', -- invoice | receipt | other
  text_content TEXT,
  created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_attachments_email ON attachments(email_id);
CREATE INDEX IF NOT EXISTS ix_attachments_sha ON attachments(tenant_id, sha256);

-- ============================================================
-- Invoices
-- ============================================================
CREATE TABLE IF NOT EXISTS invoices (
  id             TEXT PRIMARY KEY,
  tenant_id      TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  vendor_id      TEXT REFERENCES vendors(id) ON DELETE SET NULL,
  email_id       TEXT REFERENCES emails(id) ON DELETE SET NULL,
  attachment_id  TEXT REFERENCES attachments(id) ON DELETE SET NULL,
  invoice_number TEXT,
  issue_date     TEXT,
  due_date       TEXT,
  currency       TEXT NOT NULL DEFAULT 'USD',
  subtotal_cents INTEGER NOT NULL DEFAULT 0,
  tax_cents      INTEGER NOT NULL DEFAULT 0,
  total_cents    INTEGER NOT NULL DEFAULT 0,
  po_number      TEXT,
  bank_account   TEXT,
  status         TEXT NOT NULL DEFAULT 'pending', -- pending | approved | scheduled | paid | disputed | void
  confidence     REAL NOT NULL DEFAULT 0,
  source         TEXT NOT NULL DEFAULT 'email',
  extraction_json TEXT,
  created_at     TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_invoices_tenant_vendor_number
  ON invoices(tenant_id, vendor_id, invoice_number) WHERE invoice_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_invoices_tenant_status ON invoices(tenant_id, status);
CREATE INDEX IF NOT EXISTS ix_invoices_tenant_due ON invoices(tenant_id, due_date);
CREATE INDEX IF NOT EXISTS ix_invoices_vendor ON invoices(vendor_id);

CREATE TABLE IF NOT EXISTS invoice_lines (
  id              TEXT PRIMARY KEY,
  invoice_id      TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  line_no         INTEGER NOT NULL,
  description     TEXT NOT NULL,
  quantity        REAL NOT NULL DEFAULT 1,
  unit_price_cents INTEGER NOT NULL DEFAULT 0,
  tax_rate        REAL,
  amount_cents    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_invoice_lines_invoice ON invoice_lines(invoice_id);

-- ============================================================
-- Payments & allocation
-- ============================================================
CREATE TABLE IF NOT EXISTS payments (
  id             TEXT PRIMARY KEY,
  tenant_id      TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  vendor_id      TEXT REFERENCES vendors(id) ON DELETE SET NULL,
  paid_at        TEXT NOT NULL,
  amount_cents   INTEGER NOT NULL,
  currency       TEXT NOT NULL DEFAULT 'USD',
  method         TEXT NOT NULL DEFAULT 'ach', -- ach | wire | card | check | other
  reference      TEXT,
  bank_reference TEXT,
  memo           TEXT,
  source         TEXT NOT NULL DEFAULT 'bank', -- bank | manual | erp
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_payments_tenant_paid ON payments(tenant_id, paid_at DESC);
CREATE INDEX IF NOT EXISTS ix_payments_vendor ON payments(vendor_id);

CREATE TABLE IF NOT EXISTS payment_allocations (
  id         TEXT PRIMARY KEY,
  tenant_id  TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  payment_id TEXT NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_alloc_payment ON payment_allocations(payment_id);
CREATE INDEX IF NOT EXISTS ix_alloc_invoice ON payment_allocations(invoice_id);

-- ============================================================
-- Audit
-- ============================================================
CREATE TABLE IF NOT EXISTS audit_runs (
  id               TEXT PRIMARY KEY,
  tenant_id        TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  trigger          TEXT NOT NULL DEFAULT 'manual', -- manual | scheduled | ingest
  started_at       TEXT NOT NULL,
  finished_at      TEXT,
  duration_ms      INTEGER,
  invoices_scanned INTEGER NOT NULL DEFAULT 0,
  payments_scanned INTEGER NOT NULL DEFAULT 0,
  findings_count   INTEGER NOT NULL DEFAULT 0,
  at_risk_cents    INTEGER NOT NULL DEFAULT 0,
  status           TEXT NOT NULL DEFAULT 'running',
  summary_json     TEXT
);
CREATE INDEX IF NOT EXISTS ix_audit_runs_tenant ON audit_runs(tenant_id, started_at DESC);

CREATE TABLE IF NOT EXISTS findings (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  audit_run_id  TEXT REFERENCES audit_runs(id) ON DELETE SET NULL,
  rule_code     TEXT NOT NULL,
  severity      TEXT NOT NULL, -- critical | high | medium | low
  entity_type   TEXT NOT NULL, -- invoice | payment | vendor | email
  entity_id     TEXT NOT NULL,
  entity_label  TEXT,
  title         TEXT NOT NULL,
  detail        TEXT NOT NULL,
  amount_impact_cents INTEGER NOT NULL DEFAULT 0,
  currency      TEXT NOT NULL DEFAULT 'USD',
  status        TEXT NOT NULL DEFAULT 'open', -- open | acknowledged | resolved | false_positive
  metadata_json TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at  TEXT NOT NULL,
  resolved_at   TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_findings_open
  ON findings(tenant_id, rule_code, entity_type, entity_id) WHERE status IN ('open','acknowledged');
CREATE INDEX IF NOT EXISTS ix_findings_tenant_status ON findings(tenant_id, status, severity);

-- ============================================================
-- Audit trail of everything the system did
-- ============================================================
CREATE TABLE IF NOT EXISTS events (
  id         TEXT PRIMARY KEY,
  tenant_id  TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  message    TEXT NOT NULL,
  entity_type TEXT,
  entity_id  TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_events_tenant ON events(tenant_id, created_at DESC);
