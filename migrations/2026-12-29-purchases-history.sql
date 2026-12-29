-- Histórico de compras (v2.75.0) — tabelas purchases e purchase_items
--
-- ESTE SQL NÃO PRECISA SER RODADO À MÃO no fluxo normal: a mesma criação
-- está no SCHEMA de server/db.js, que o servidor executa sozinho a cada
-- subida (migrate). Ele só é necessário se alguém quiser criar as tabelas
-- ANTES de publicar a v2.75.0 (ex.: direto no SQL Editor do Supabase).
-- É idempotente: pode rodar quantas vezes for, sem apagar nada.
--
-- O backfill das compras antigas (contas de mercadoria do Financeiro e
-- compras pagas registradas no estoque) NÃO está neste SQL: ele roda uma
-- única vez pelo servidor na primeira subida da v2.75.0, guardado em
-- app_migrations ('historico-compras-backfill-v1'), pela função
-- backfillPurchases de server/compras-historico.js — que também é
-- idempotente (source_ref determinístico + índice único por empresa).

CREATE TABLE IF NOT EXISTS purchases (
  id                 TEXT PRIMARY KEY,
  company_id         TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  purchase_date      DATE NOT NULL,
  supplier           TEXT NOT NULL DEFAULT '',
  total              NUMERIC(12,2),
  payment_method     TEXT NOT NULL DEFAULT '',
  paid_at            DATE,
  due_date           DATE,
  source             TEXT NOT NULL DEFAULT 'manual',
  source_ref         TEXT NOT NULL DEFAULT '',
  notes              TEXT NOT NULL DEFAULT '',
  owner              TEXT NOT NULL DEFAULT 'pj' CHECK (owner IN ('pj', 'pf', 'duvidoso')),
  financial_entry_id TEXT REFERENCES financial_entries(id) ON DELETE SET NULL,
  created_by         TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS purchases_source_ref
  ON purchases (company_id, source_ref) WHERE source_ref <> '';
CREATE INDEX IF NOT EXISTS purchases_company_day
  ON purchases (company_id, purchase_date DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS purchase_items (
  id            TEXT PRIMARY KEY,
  purchase_id   TEXT NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  item_id       TEXT REFERENCES items(id) ON DELETE SET NULL,
  name          TEXT NOT NULL,
  quantity      NUMERIC(12,3),
  unit          TEXT NOT NULL DEFAULT 'unidade',
  unit_price    NUMERIC(12,4),
  line_total    NUMERIC(12,2),
  stock_move_id TEXT REFERENCES stock_moves(id) ON DELETE SET NULL,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS purchase_items_purchase
  ON purchase_items (purchase_id, sort_order, created_at);
