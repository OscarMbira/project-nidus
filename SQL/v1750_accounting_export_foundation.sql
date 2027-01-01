-- =============================================================================
-- v1750 — v1374 Accounting export (module 9 of v1363): foundation (Platform public + Simulator sim)
-- PRD: projectprd/v1374_accounting_export_PRD.md · Plan: projectplan/v1374_accounting_export_plan.md
--
-- Adds:
--   * public.accounting_settings — system defaults (Admin v292 writes them) + organisation read intervals (A12)
--   * ledger connections (A6), tokens (Platform only, encrypted by the ledger-connect Edge Function), the ledger's
--     own lists (accounts, tax rates, tracking), mappings per connection (A3), project ledger settings (A6a),
--     client → ledger contact links (A5), records sent to a ledger (A4), export batches (A9)
--   * columns on cost_actuals (From ledger, A7) and client_payments (from the ledger, A8)
--   * Simulator practice ledger tables (A10): contacts, documents, payments, spend
-- "scope_id" is the organisation (public) or the learner's sign-in id (sim), like Simulator billing (user_id).
-- Provider values are data only (rule 26): 'xero', 'sage_bca', 'file' (no live connection), 'practice' (Simulator).
-- New tables: RLS on, no client grants, service_role granted; every read and write goes through the ae_*
-- functions (v1751). Idempotent. Run first.
-- =============================================================================

-- ── 1. Settings (system row account_id IS NULL; organisation rows hold only the read times) ──
CREATE TABLE IF NOT EXISTS public.accounting_settings (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id          UUID REFERENCES public.accounts(id) ON DELETE CASCADE,
  payment_read_hours  INTEGER NOT NULL DEFAULT 4 CHECK (payment_read_hours BETWEEN 1 AND 24),
  spend_read_hour     INTEGER NOT NULL DEFAULT 2 CHECK (spend_read_hour BETWEEN 0 AND 23),
  max_retries         INTEGER NOT NULL DEFAULT 5 CHECK (max_retries BETWEEN 1 AND 10),
  updated_by          UUID,
  updated_by_admin    UUID,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_accounting_settings_account ON public.accounting_settings (account_id) WHERE account_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_accounting_settings_system ON public.accounting_settings ((account_id IS NULL)) WHERE account_id IS NULL;
INSERT INTO public.accounting_settings (account_id)
SELECT NULL WHERE NOT EXISTS (SELECT 1 FROM public.accounting_settings WHERE account_id IS NULL);

-- ── 2. Ledger connections (A6) ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.ledger_connections (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_id              UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  connection_reference  TEXT NOT NULL DEFAULT '',
  name                  TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  provider              TEXT NOT NULL CHECK (provider IN ('xero', 'sage_bca', 'file')),
  status                TEXT NOT NULL DEFAULT 'connected' CHECK (status IN ('pending', 'connected', 'needs_reconnect', 'removed')),
  is_default            BOOLEAN NOT NULL DEFAULT FALSE,
  ledger_org_id         TEXT,
  ledger_org_name       TEXT,
  base_currency         TEXT,
  last_payment_read_at  TIMESTAMPTZ,
  last_spend_read_at    TIMESTAMPTZ,
  last_lists_at         TIMESTAMPTZ,
  last_error            TEXT,
  created_by            UUID,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by            UUID,
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  removed_at            TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS sim.ledger_connections (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_id              UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  connection_reference  TEXT NOT NULL DEFAULT '',
  name                  TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  provider              TEXT NOT NULL CHECK (provider IN ('practice')),
  status                TEXT NOT NULL DEFAULT 'connected' CHECK (status IN ('pending', 'connected', 'needs_reconnect', 'removed')),
  is_default            BOOLEAN NOT NULL DEFAULT FALSE,
  ledger_org_id         TEXT,
  ledger_org_name       TEXT,
  base_currency         TEXT,
  last_payment_read_at  TIMESTAMPTZ,
  last_spend_read_at    TIMESTAMPTZ,
  last_lists_at         TIMESTAMPTZ,
  last_error            TEXT,
  created_by            UUID,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by            UUID,
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  removed_at            TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_connections_default ON public.ledger_connections (scope_id) WHERE is_default AND status <> 'removed';
CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_connections_name ON public.ledger_connections (scope_id, lower(btrim(name))) WHERE status <> 'removed';
CREATE UNIQUE INDEX IF NOT EXISTS uq_sim_ledger_connections_default ON sim.ledger_connections (scope_id) WHERE is_default AND status <> 'removed';
CREATE UNIQUE INDEX IF NOT EXISTS uq_sim_ledger_connections_name ON sim.ledger_connections (scope_id, lower(btrim(name))) WHERE status <> 'removed';

-- Sign-in tokens (Platform only). token_box is ciphertext made by the ledger-connect Edge Function with the
-- LEDGER_TOKEN_KEY secret; the database never sees the plain token.
CREATE TABLE IF NOT EXISTS public.ledger_connection_tokens (
  connection_id  UUID PRIMARY KEY REFERENCES public.ledger_connections(id) ON DELETE CASCADE,
  token_box      TEXT NOT NULL,
  expires_at     TIMESTAMPTZ,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One-time sign-in states (Platform only): who started connecting, for which organisation, valid 15 minutes.
CREATE TABLE IF NOT EXISTS public.ledger_connect_states (
  state          TEXT PRIMARY KEY,
  connection_id  UUID NOT NULL REFERENCES public.ledger_connections(id) ON DELETE CASCADE,
  auth_user_id   UUID NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at     TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '15 minutes',
  used_at        TIMESTAMPTZ
);

-- ── 3. The ledger's own lists (for the mapping pickers) ─────────────────────
CREATE TABLE IF NOT EXISTS public.ledger_lists (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id  UUID NOT NULL REFERENCES public.ledger_connections(id) ON DELETE CASCADE,
  list_kind      TEXT NOT NULL CHECK (list_kind IN ('account', 'tax_rate', 'tracking')),
  code           TEXT NOT NULL,
  name           TEXT NOT NULL,
  extra          JSONB NOT NULL DEFAULT '{}'::jsonb,
  fetched_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_ledger_lists UNIQUE (connection_id, list_kind, code)
);
CREATE TABLE IF NOT EXISTS sim.ledger_lists (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id  UUID NOT NULL REFERENCES sim.ledger_connections(id) ON DELETE CASCADE,
  list_kind      TEXT NOT NULL CHECK (list_kind IN ('account', 'tax_rate', 'tracking')),
  code           TEXT NOT NULL,
  name           TEXT NOT NULL,
  extra          JSONB NOT NULL DEFAULT '{}'::jsonb,
  fetched_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sim_ledger_lists UNIQUE (connection_id, list_kind, code)
);

-- ── 4. Mappings per connection (A3) ──────────────────────────────────────────
-- kind tax_code: nidus_key = tax code id; line_type: 'time' | 'expense' | 'schedule' | 'manual';
-- journal_debit / journal_credit: nidus_key = 'journal' (internal-client invoices, D2 of v1353).
CREATE TABLE IF NOT EXISTS public.ledger_mappings (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id  UUID NOT NULL REFERENCES public.ledger_connections(id) ON DELETE CASCADE,
  kind           TEXT NOT NULL CHECK (kind IN ('tax_code', 'line_type', 'journal_debit', 'journal_credit')),
  nidus_key      TEXT NOT NULL,
  ledger_code    TEXT NOT NULL CHECK (char_length(btrim(ledger_code)) BETWEEN 1 AND 120),
  updated_by     UUID,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_ledger_mappings UNIQUE (connection_id, kind, nidus_key)
);
CREATE TABLE IF NOT EXISTS sim.ledger_mappings (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id  UUID NOT NULL REFERENCES sim.ledger_connections(id) ON DELETE CASCADE,
  kind           TEXT NOT NULL CHECK (kind IN ('tax_code', 'line_type', 'journal_debit', 'journal_credit')),
  nidus_key      TEXT NOT NULL,
  ledger_code    TEXT NOT NULL CHECK (char_length(btrim(ledger_code)) BETWEEN 1 AND 120),
  updated_by     UUID,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sim_ledger_mappings UNIQUE (connection_id, kind, nidus_key)
);

-- ── 5. Project ledger settings (A3, A6a) ────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.project_ledger_settings (
  project_id                UUID PRIMARY KEY REFERENCES public.projects(id) ON DELETE CASCADE,
  connection_id             UUID REFERENCES public.ledger_connections(id) ON DELETE SET NULL,
  tracking_code             TEXT CHECK (tracking_code IS NULL OR char_length(tracking_code) <= 200),
  revenue_account_override  TEXT CHECK (revenue_account_override IS NULL OR char_length(revenue_account_override) <= 120),
  updated_by                UUID,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS sim.project_ledger_settings (
  project_id                UUID PRIMARY KEY REFERENCES sim.practice_projects(id) ON DELETE CASCADE,
  connection_id             UUID REFERENCES sim.ledger_connections(id) ON DELETE SET NULL,
  tracking_code             TEXT CHECK (tracking_code IS NULL OR char_length(tracking_code) <= 200),
  revenue_account_override  TEXT CHECK (revenue_account_override IS NULL OR char_length(revenue_account_override) <= 120),
  updated_by                UUID,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── 6. Client → ledger contact (A5) ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.client_ledger_links (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id            UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  connection_id        UUID NOT NULL REFERENCES public.ledger_connections(id) ON DELETE CASCADE,
  ledger_contact_id    TEXT NOT NULL,
  ledger_contact_name  TEXT,
  linked_by            UUID,
  linked_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_client_ledger_links UNIQUE (client_id, connection_id)
);
CREATE TABLE IF NOT EXISTS sim.client_ledger_links (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id            UUID NOT NULL REFERENCES sim.clients(id) ON DELETE CASCADE,
  connection_id        UUID NOT NULL REFERENCES sim.ledger_connections(id) ON DELETE CASCADE,
  ledger_contact_id    TEXT NOT NULL,
  ledger_contact_name  TEXT,
  linked_by            UUID,
  linked_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sim_client_ledger_links UNIQUE (client_id, connection_id)
);

-- ── 7. Records sent to a ledger (A4) ────────────────────────────────────────
-- source_kind / source_id: the Nidus invoice or credit note; record_kind: what the ledger receives
-- (an internal-client invoice or its credit note goes as a journal). One row per ledger + source → never twice.
CREATE TABLE IF NOT EXISTS public.accounting_records (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_id                UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  connection_id           UUID NOT NULL REFERENCES public.ledger_connections(id) ON DELETE CASCADE,
  source_kind             TEXT NOT NULL CHECK (source_kind IN ('invoice', 'credit_note')),
  source_id               UUID NOT NULL,
  record_kind             TEXT NOT NULL CHECK (record_kind IN ('invoice', 'credit_note', 'journal')),
  record_reference        TEXT,
  project_id              UUID,
  client_id               UUID,
  invoice_id              UUID,
  status                  TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'sent', 'failed')),
  attempts                INTEGER NOT NULL DEFAULT 0,
  failure_code            TEXT,
  failure_message         TEXT,
  failure_detail          JSONB,
  ledger_document_id      TEXT,
  ledger_document_number  TEXT,
  org_currency            TEXT,
  net_org                 NUMERIC(18,2),
  tax_org                 NUMERIC(18,2),
  gross_org               NUMERIC(18,2),
  queued_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at                 TIMESTAMPTZ,
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_accounting_records UNIQUE (connection_id, source_kind, source_id)
);
CREATE TABLE IF NOT EXISTS sim.accounting_records (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_id                UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  connection_id           UUID NOT NULL REFERENCES sim.ledger_connections(id) ON DELETE CASCADE,
  source_kind             TEXT NOT NULL CHECK (source_kind IN ('invoice', 'credit_note')),
  source_id               UUID NOT NULL,
  record_kind             TEXT NOT NULL CHECK (record_kind IN ('invoice', 'credit_note', 'journal')),
  record_reference        TEXT,
  project_id              UUID,
  client_id               UUID,
  invoice_id              UUID,
  status                  TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'sent', 'failed')),
  attempts                INTEGER NOT NULL DEFAULT 0,
  failure_code            TEXT,
  failure_message         TEXT,
  failure_detail          JSONB,
  ledger_document_id      TEXT,
  ledger_document_number  TEXT,
  org_currency            TEXT,
  net_org                 NUMERIC(18,2),
  tax_org                 NUMERIC(18,2),
  gross_org               NUMERIC(18,2),
  queued_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at                 TIMESTAMPTZ,
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sim_accounting_records UNIQUE (connection_id, source_kind, source_id)
);
CREATE INDEX IF NOT EXISTS idx_accounting_records_scope ON public.accounting_records (scope_id, status, queued_at DESC);
CREATE INDEX IF NOT EXISTS idx_accounting_records_invoice ON public.accounting_records (invoice_id);
CREATE INDEX IF NOT EXISTS idx_sim_accounting_records_scope ON sim.accounting_records (scope_id, status, queued_at DESC);
CREATE INDEX IF NOT EXISTS idx_sim_accounting_records_invoice ON sim.accounting_records (invoice_id);

-- ── 8. Export batches (A9) ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.accounting_export_batches (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_id          UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  batch_reference   TEXT NOT NULL DEFAULT '',
  date_from         DATE NOT NULL,
  date_to           DATE NOT NULL,
  project_id        UUID,
  include_exported  BOOLEAN NOT NULL DEFAULT FALSE,
  file_format       TEXT NOT NULL CHECK (file_format IN ('csv', 'xlsx', 'json')),
  row_count         INTEGER NOT NULL DEFAULT 0,
  document_count    INTEGER NOT NULL DEFAULT 0,
  created_by        UUID,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT accounting_export_batches_dates CHECK (date_to >= date_from)
);
CREATE TABLE IF NOT EXISTS sim.accounting_export_batches (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_id          UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  batch_reference   TEXT NOT NULL DEFAULT '',
  date_from         DATE NOT NULL,
  date_to           DATE NOT NULL,
  project_id        UUID,
  include_exported  BOOLEAN NOT NULL DEFAULT FALSE,
  file_format       TEXT NOT NULL CHECK (file_format IN ('csv', 'xlsx', 'json')),
  row_count         INTEGER NOT NULL DEFAULT 0,
  document_count    INTEGER NOT NULL DEFAULT 0,
  created_by        UUID,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT sim_accounting_export_batches_dates CHECK (date_to >= date_from)
);
CREATE TABLE IF NOT EXISTS public.accounting_export_batch_items (
  batch_id     UUID NOT NULL REFERENCES public.accounting_export_batches(id) ON DELETE CASCADE,
  source_kind  TEXT NOT NULL CHECK (source_kind IN ('invoice', 'credit_note')),
  source_id    UUID NOT NULL,
  PRIMARY KEY (batch_id, source_kind, source_id)
);
CREATE TABLE IF NOT EXISTS sim.accounting_export_batch_items (
  batch_id     UUID NOT NULL REFERENCES sim.accounting_export_batches(id) ON DELETE CASCADE,
  source_kind  TEXT NOT NULL CHECK (source_kind IN ('invoice', 'credit_note')),
  source_id    UUID NOT NULL,
  PRIMARY KEY (batch_id, source_kind, source_id)
);
CREATE INDEX IF NOT EXISTS idx_accounting_export_items_source ON public.accounting_export_batch_items (source_kind, source_id);
CREATE INDEX IF NOT EXISTS idx_sim_accounting_export_items_source ON sim.accounting_export_batch_items (source_kind, source_id);
CREATE INDEX IF NOT EXISTS idx_accounting_export_batches_scope ON public.accounting_export_batches (scope_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sim_accounting_export_batches_scope ON sim.accounting_export_batches (scope_id, created_at DESC);

-- ── 9. From the ledger: actual costs (A7) and payments (A8) ─────────────────
ALTER TABLE public.cost_actuals ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE public.cost_actuals ADD COLUMN IF NOT EXISTS ledger_connection_id UUID;
ALTER TABLE public.cost_actuals ADD COLUMN IF NOT EXISTS ledger_item_id TEXT;
ALTER TABLE public.cost_actuals ADD COLUMN IF NOT EXISTS ledger_account_name TEXT;
ALTER TABLE public.cost_actuals ADD COLUMN IF NOT EXISTS ledger_read_at TIMESTAMPTZ;
ALTER TABLE sim.cost_actuals ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE sim.cost_actuals ADD COLUMN IF NOT EXISTS ledger_connection_id UUID;
ALTER TABLE sim.cost_actuals ADD COLUMN IF NOT EXISTS ledger_item_id TEXT;
ALTER TABLE sim.cost_actuals ADD COLUMN IF NOT EXISTS ledger_account_name TEXT;
ALTER TABLE sim.cost_actuals ADD COLUMN IF NOT EXISTS ledger_read_at TIMESTAMPTZ;
DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cost_actuals_source_v1374' AND conrelid = 'public.cost_actuals'::regclass) THEN
    ALTER TABLE public.cost_actuals ADD CONSTRAINT cost_actuals_source_v1374 CHECK (source IN ('manual', 'ledger'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cost_actuals_source_v1374' AND conrelid = 'sim.cost_actuals'::regclass) THEN
    ALTER TABLE sim.cost_actuals ADD CONSTRAINT cost_actuals_source_v1374 CHECK (source IN ('manual', 'ledger'));
  END IF;
END $do$;
CREATE UNIQUE INDEX IF NOT EXISTS uq_cost_actuals_ledger_item ON public.cost_actuals (ledger_connection_id, ledger_item_id) WHERE ledger_item_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sim_cost_actuals_ledger_item ON sim.cost_actuals (ledger_connection_id, ledger_item_id) WHERE ledger_item_id IS NOT NULL;

ALTER TABLE public.client_payments ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE public.client_payments ADD COLUMN IF NOT EXISTS ledger_connection_id UUID;
ALTER TABLE public.client_payments ADD COLUMN IF NOT EXISTS ledger_payment_id TEXT;
ALTER TABLE sim.client_payments ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE sim.client_payments ADD COLUMN IF NOT EXISTS ledger_connection_id UUID;
ALTER TABLE sim.client_payments ADD COLUMN IF NOT EXISTS ledger_payment_id TEXT;
DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'client_payments_source_v1374' AND conrelid = 'public.client_payments'::regclass) THEN
    ALTER TABLE public.client_payments ADD CONSTRAINT client_payments_source_v1374 CHECK (source IN ('manual', 'ledger'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'client_payments_source_v1374' AND conrelid = 'sim.client_payments'::regclass) THEN
    ALTER TABLE sim.client_payments ADD CONSTRAINT client_payments_source_v1374 CHECK (source IN ('manual', 'ledger'));
  END IF;
END $do$;
CREATE UNIQUE INDEX IF NOT EXISTS uq_client_payments_ledger ON public.client_payments (ledger_connection_id, ledger_payment_id) WHERE ledger_payment_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sim_client_payments_ledger ON sim.client_payments (ledger_connection_id, ledger_payment_id) WHERE ledger_payment_id IS NOT NULL;

-- ── 10. Simulator practice ledger (A10) ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS sim.ae_practice_contacts (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id  UUID NOT NULL REFERENCES sim.ledger_connections(id) ON DELETE CASCADE,
  name           TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS sim.ae_practice_documents (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id  UUID NOT NULL REFERENCES sim.ledger_connections(id) ON DELETE CASCADE,
  record_id      UUID NOT NULL REFERENCES sim.accounting_records(id) ON DELETE CASCADE,
  kind           TEXT NOT NULL CHECK (kind IN ('invoice', 'credit_note', 'journal')),
  number         TEXT NOT NULL,
  contact_id     UUID REFERENCES sim.ae_practice_contacts(id) ON DELETE SET NULL,
  document_date  DATE NOT NULL,
  total          NUMERIC(18,2) NOT NULL DEFAULT 0,
  currency       TEXT NOT NULL DEFAULT 'USD',
  lines          JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_ae_practice_documents_record UNIQUE (record_id)
);
CREATE TABLE IF NOT EXISTS sim.ae_practice_payments (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id  UUID NOT NULL REFERENCES sim.ledger_connections(id) ON DELETE CASCADE,
  document_id    UUID NOT NULL REFERENCES sim.ae_practice_documents(id) ON DELETE CASCADE,
  paid_on        DATE NOT NULL,
  amount         NUMERIC(18,2) NOT NULL CHECK (amount > 0),
  reference      TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS sim.ae_practice_spend (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id  UUID NOT NULL REFERENCES sim.ledger_connections(id) ON DELETE CASCADE,
  tracking_code  TEXT NOT NULL,
  account_name   TEXT NOT NULL,
  spent_on       DATE NOT NULL,
  amount         NUMERIC(18,2) NOT NULL CHECK (amount > 0),
  description    TEXT,
  is_deleted     BOOLEAN NOT NULL DEFAULT FALSE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ae_practice_docs_conn ON sim.ae_practice_documents (connection_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ae_practice_spend_conn ON sim.ae_practice_spend (connection_id, tracking_code);

-- ── 11. RLS on, no client access; the server (worker, Edge Functions) uses the service role ──
ALTER TABLE public.accounting_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.ledger_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_connection_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_connect_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.ledger_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.ledger_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_ledger_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.project_ledger_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_ledger_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.client_ledger_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.accounting_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_export_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.accounting_export_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_export_batch_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.accounting_export_batch_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.ae_practice_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.ae_practice_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.ae_practice_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim.ae_practice_spend ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.accounting_settings FROM anon, authenticated;
REVOKE ALL ON public.ledger_connections FROM anon, authenticated;
REVOKE ALL ON sim.ledger_connections FROM anon, authenticated;
REVOKE ALL ON public.ledger_connection_tokens FROM anon, authenticated;
REVOKE ALL ON public.ledger_connect_states FROM anon, authenticated;
REVOKE ALL ON public.ledger_lists FROM anon, authenticated;
REVOKE ALL ON sim.ledger_lists FROM anon, authenticated;
REVOKE ALL ON public.ledger_mappings FROM anon, authenticated;
REVOKE ALL ON sim.ledger_mappings FROM anon, authenticated;
REVOKE ALL ON public.project_ledger_settings FROM anon, authenticated;
REVOKE ALL ON sim.project_ledger_settings FROM anon, authenticated;
REVOKE ALL ON public.client_ledger_links FROM anon, authenticated;
REVOKE ALL ON sim.client_ledger_links FROM anon, authenticated;
REVOKE ALL ON public.accounting_records FROM anon, authenticated;
REVOKE ALL ON sim.accounting_records FROM anon, authenticated;
REVOKE ALL ON public.accounting_export_batches FROM anon, authenticated;
REVOKE ALL ON sim.accounting_export_batches FROM anon, authenticated;
REVOKE ALL ON public.accounting_export_batch_items FROM anon, authenticated;
REVOKE ALL ON sim.accounting_export_batch_items FROM anon, authenticated;
REVOKE ALL ON sim.ae_practice_contacts FROM anon, authenticated;
REVOKE ALL ON sim.ae_practice_documents FROM anon, authenticated;
REVOKE ALL ON sim.ae_practice_payments FROM anon, authenticated;
REVOKE ALL ON sim.ae_practice_spend FROM anon, authenticated;

GRANT ALL ON public.accounting_settings, public.ledger_connections, public.ledger_connection_tokens, public.ledger_connect_states,
             public.ledger_lists, public.ledger_mappings, public.project_ledger_settings, public.client_ledger_links,
             public.accounting_records, public.accounting_export_batches, public.accounting_export_batch_items TO service_role;
GRANT ALL ON sim.ledger_connections, sim.ledger_lists, sim.ledger_mappings, sim.project_ledger_settings, sim.client_ledger_links,
             sim.accounting_records, sim.accounting_export_batches, sim.accounting_export_batch_items,
             sim.ae_practice_contacts, sim.ae_practice_documents, sim.ae_practice_payments, sim.ae_practice_spend TO service_role;

-- ── 12. Display IDs (rules 16.1 / 16.2; Admin rules LCON / AEXB (Simulator SLCN / SAEB) seeded by Admin SQL v292) ──
DROP TRIGGER IF EXISTS trg_ledger_connections_display_id ON public.ledger_connections;
CREATE TRIGGER trg_ledger_connections_display_id
  AFTER INSERT ON public.ledger_connections
  FOR EACH ROW EXECUTE FUNCTION public.trg_apply_admin_display_id('public.ledger_connections', 'connection_reference');
DROP TRIGGER IF EXISTS trg_sim_ledger_connections_display_id ON sim.ledger_connections;
CREATE TRIGGER trg_sim_ledger_connections_display_id
  AFTER INSERT ON sim.ledger_connections
  FOR EACH ROW EXECUTE FUNCTION sim.trg_apply_admin_display_id('sim.ledger_connections', 'connection_reference');
DROP TRIGGER IF EXISTS trg_accounting_export_batches_display_id ON public.accounting_export_batches;
CREATE TRIGGER trg_accounting_export_batches_display_id
  AFTER INSERT ON public.accounting_export_batches
  FOR EACH ROW EXECUTE FUNCTION public.trg_apply_admin_display_id('public.accounting_export_batches', 'batch_reference');
DROP TRIGGER IF EXISTS trg_sim_accounting_export_batches_display_id ON sim.accounting_export_batches;
CREATE TRIGGER trg_sim_accounting_export_batches_display_id
  AFTER INSERT ON sim.accounting_export_batches
  FOR EACH ROW EXECUTE FUNCTION sim.trg_apply_admin_display_id('sim.accounting_export_batches', 'batch_reference');

-- ── 13. Registry ─────────────────────────────────────────────────────────────
INSERT INTO public.database_tables (table_name, table_description, is_system_table, is_active)
VALUES
  ('accounting_settings', 'Accounting export: system defaults and organisation read times (payments every N hours, spend daily, retries) — v1374', true, true),
  ('ledger_connections', 'Accounting export: an organisation''s connections to accounting ledgers (or the file export) — v1374', false, true),
  ('sim.ledger_connections', 'Simulator accounting export: the learner''s practice ledger connection — v1374', false, true),
  ('ledger_connection_tokens', 'Accounting export: encrypted sign-in tokens of ledger connections (server only) — v1374', true, true),
  ('ledger_connect_states', 'Accounting export: one-time sign-in states while connecting a ledger (server only) — v1374', true, true),
  ('ledger_lists', 'Accounting export: accounts, tax rates and tracking codes read from a connected ledger — v1374', true, true),
  ('sim.ledger_lists', 'Simulator accounting export: practice ledger accounts, tax rates and tracking codes — v1374', true, true),
  ('ledger_mappings', 'Accounting export: tax code, line type and journal account mapping per ledger connection — v1374', false, true),
  ('sim.ledger_mappings', 'Simulator accounting export: practice ledger mapping — v1374', false, true),
  ('project_ledger_settings', 'Accounting export: a project''s ledger, tracking code and revenue account override — v1374', false, true),
  ('sim.project_ledger_settings', 'Simulator accounting export: a practice project''s ledger settings — v1374', false, true),
  ('client_ledger_links', 'Accounting export: which ledger contact each client is — v1374', false, true),
  ('sim.client_ledger_links', 'Simulator accounting export: practice ledger contact of each practice client — v1374', false, true),
  ('accounting_records', 'Accounting export: invoices, credit notes and journals sent to a ledger (waiting / sent / failed) — v1374', false, true),
  ('sim.accounting_records', 'Simulator accounting export: records sent to the practice ledger — v1374', false, true),
  ('accounting_export_batches', 'Accounting export: export files downloaded (who, when, dates, format) — v1374', false, true),
  ('sim.accounting_export_batches', 'Simulator accounting export: practice export files — v1374', false, true),
  ('accounting_export_batch_items', 'Accounting export: which invoices and credit notes each export file held — v1374', true, true),
  ('sim.accounting_export_batch_items', 'Simulator accounting export: documents in each practice export file — v1374', true, true),
  ('sim.ae_practice_contacts', 'Simulator practice ledger: customer contacts — v1374', false, true),
  ('sim.ae_practice_documents', 'Simulator practice ledger: invoices, credit notes and journals received — v1374', false, true),
  ('sim.ae_practice_payments', 'Simulator practice ledger: payments the learner records — v1374', false, true),
  ('sim.ae_practice_spend', 'Simulator practice ledger: project spend the learner posts — v1374', false, true)
ON CONFLICT (table_name) DO UPDATE SET
  table_description = EXCLUDED.table_description,
  is_system_table = EXCLUDED.is_system_table,
  updated_at = NOW();

-- Check: system settings row, new columns.
SELECT (SELECT count(*) FROM public.accounting_settings WHERE account_id IS NULL) AS settings_rows,
       (SELECT count(*) FROM information_schema.columns WHERE table_schema IN ('public', 'sim') AND table_name = 'cost_actuals' AND column_name = 'source') AS cost_source_columns,
       (SELECT count(*) FROM information_schema.columns WHERE table_schema IN ('public', 'sim') AND table_name = 'client_payments' AND column_name = 'source') AS payment_source_columns;

DO $$ BEGIN RAISE NOTICE 'v1750_accounting_export_foundation.sql completed'; END $$;
