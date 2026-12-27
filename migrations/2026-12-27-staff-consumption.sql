-- Consumo da equipe (v2.67.0) — tabela staff_consumption
--
-- ESTE SQL NÃO PRECISA SER RODADO À MÃO no fluxo normal: a mesma criação
-- está no SCHEMA de server/db.js, que o servidor executa sozinho a cada
-- subida (migrate). Ele só é necessário se alguém quiser criar a tabela
-- ANTES de publicar a v2.67.0 (ex.: direto no SQL Editor do Supabase).
-- É idempotente: pode rodar quantas vezes for, sem apagar nada.

CREATE TABLE IF NOT EXISTS staff_consumption (
  id                  TEXT PRIMARY KEY,
  company_id          TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  consumption_date    DATE NOT NULL,
  employee_user_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
  employee_name       TEXT NOT NULL,
  item_id             TEXT REFERENCES items(id) ON DELETE SET NULL,
  item_name           TEXT NOT NULL,
  item_unit           TEXT NOT NULL DEFAULT 'unidade',
  qty                 NUMERIC(12,3) NOT NULL CHECK (qty > 0),
  launched_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  launched_by_name    TEXT NOT NULL DEFAULT '',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS staff_consumption_company_day
  ON staff_consumption (company_id, consumption_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS staff_consumption_company_employee
  ON staff_consumption (company_id, employee_user_id, consumption_date DESC);
