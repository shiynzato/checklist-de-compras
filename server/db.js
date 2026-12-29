'use strict';

const { Pool, types } = require('pg');

// Datas (tipo DATE) voltam como texto 'YYYY-MM-DD' em vez de Date com fuso.
types.setTypeParser(1082, (v) => v);

const { seedVersiculos } = require('./versiculos');
const { seedCarandaCompany, seedCarandaCatalog } = require('./empresa-caranda');
const { seedCardapioFichas, seedCaldo1L } = require('./cardapio-fichas');
const { seedSobaVariacoes } = require('./soba-variacoes');
const { seedFamiliasTamanhos } = require('./familias-tamanhos');
const { seedFichasIniciais } = require('./fichas-iniciais');
const { seedCustosElvis2412 } = require('./custos-elvis-24-12');

const SCHEMA = `
-- Banco da mensagem de bom dia: um versículo e uma mensagem de incentivo por dia (gravado ao iniciar)
CREATE TABLE IF NOT EXISTS versiculos_do_dia (
  ref        TEXT PRIMARY KEY,
  posicao    INT NOT NULL,
  livro      TEXT NOT NULL,
  capitulo   INT NOT NULL,
  versiculos TEXT NOT NULL,
  texto      TEXT NOT NULL,
  mensagem   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS companies (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  slug        TEXT NOT NULL UNIQUE,
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- company_id NULL = administrador da plataforma (cadastra empresas)
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  company_id    TEXT REFERENCES companies(id) ON DELETE CASCADE,
  username      TEXT NOT NULL,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('superadmin', 'admin', 'supervisor', 'user')),
  sectors       TEXT NOT NULL DEFAULT '',
  can_buy       BOOLEAN NOT NULL DEFAULT FALSE,
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_company_username
  ON users (COALESCE(company_id, ''), username);

CREATE TABLE IF NOT EXISTS items (
  id               TEXT PRIMARY KEY,
  company_id       TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  sector           TEXT NOT NULL,
  group_name       TEXT NOT NULL DEFAULT '',
  kind             TEXT NOT NULL DEFAULT 'estoque' CHECK (kind IN ('estoque', 'tarefa')),
  name             TEXT NOT NULL,
  minimum          TEXT NOT NULL DEFAULT '',
  days             INTEGER NOT NULL DEFAULT 127,
  assigned_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  sort_order       INTEGER NOT NULL DEFAULT 0,
  active           BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS items_company ON items (company_id, sector, sort_order);

-- Uma linha por item por dia (marcação do checklist)
CREATE TABLE IF NOT EXISTS checks (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  item_id     TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  check_date  DATE NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('tem', 'comprar')),
  qty         TEXT NOT NULL DEFAULT '',
  note        TEXT NOT NULL DEFAULT '',
  checked_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  checked_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  bought      BOOLEAN NOT NULL DEFAULT FALSE,
  bought_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  bought_at   TIMESTAMPTZ,
  UNIQUE (item_id, check_date)
);
CREATE INDEX IF NOT EXISTS checks_company_date ON checks (company_id, check_date);

-- Pedido enviado (WhatsApp) fica marcado; continua na lista até ser comprado
ALTER TABLE checks ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ;

-- Solicitação: vira "confirmada" quando o funcionário revisa e confirma; só então vai ao supervisor
ALTER TABLE checks ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ;
ALTER TABLE checks ADD COLUMN IF NOT EXISTS confirmed_by TEXT REFERENCES users(id) ON DELETE SET NULL;

-- Bancos criados antes do perfil supervisor: amplia a regra de função
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('superadmin', 'admin', 'supervisor', 'user'));

-- Tarefas agendadas (ex.: conferir extintores, limpar banheiro)
CREATE TABLE IF NOT EXISTS tasks (
  id               TEXT PRIMARY KEY,
  company_id       TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  title            TEXT NOT NULL,
  details          TEXT NOT NULL DEFAULT '',
  sector           TEXT,
  assigned_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  start_date       DATE NOT NULL,
  recurrence       TEXT NOT NULL DEFAULT 'none' CHECK (recurrence IN ('none', 'daily', 'weekly', 'monthly', 'period')),
  end_date         DATE, -- data final (só para tarefas por período)
  urgent           BOOLEAN NOT NULL DEFAULT FALSE,
  active           BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tasks_company ON tasks (company_id);

-- Bancos criados antes da tarefa diária: amplia a regra de repetição
ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_recurrence_check;
ALTER TABLE tasks ADD CONSTRAINT tasks_recurrence_check CHECK (recurrence IN ('none', 'daily', 'weekly', 'monthly', 'period'));
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS end_date DATE;
-- Lembrete pessoal: cada pessoa cria para si mesma (ex.: comprar embalagem). Não aparece nos relatórios da equipe
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS personal BOOLEAN NOT NULL DEFAULT FALSE;

-- Recados do dia: o administrador escreve e escolhe por quantos dias aparece (ex.: uma semana, só hoje)
-- Questionários (ex.: cadastro de funcionários e freelancers). O link é público; as respostas só o administrador vê.
CREATE TABLE IF NOT EXISTS forms (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  token       TEXT NOT NULL UNIQUE,
  title       TEXT NOT NULL,
  intro       TEXT NOT NULL DEFAULT '',
  questions   JSONB NOT NULL DEFAULT '[]',
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS form_responses (
  id              TEXT PRIMARY KEY,
  form_id         TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
  company_id      TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  answers         JSONB NOT NULL,
  respondent_name TEXT NOT NULL DEFAULT '',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Chaves de integração (ex.: Muse). Guarda só o hash do token; o token aparece uma única vez, ao criar.
CREATE TABLE IF NOT EXISTS api_keys (
  id           TEXT PRIMARY KEY,
  company_id   TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  token_hash   TEXT NOT NULL UNIQUE,
  scopes       TEXT[] NOT NULL DEFAULT '{}',
  created_by   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  revoked_at   TIMESTAMPTZ
);

-- Notas fiscais e comprovantes de compra: a foto fica no Supabase Storage; aqui, só o registro
CREATE TABLE IF NOT EXISTS notas_compra (
  id           TEXT PRIMARY KEY,
  company_id   TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  mime         TEXT NOT NULL DEFAULT 'image/jpeg',
  size_bytes   INTEGER NOT NULL DEFAULT 0,
  note         TEXT NOT NULL DEFAULT '',
  created_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notas_company ON notas_compra (company_id, created_at);

CREATE TABLE IF NOT EXISTS day_messages (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  text        TEXT NOT NULL,
  start_date  DATE NOT NULL,
  end_date    DATE NOT NULL,
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Catálogo de tarefas: cada ação tem um nome só (evita nomes repetidos)
CREATE TABLE IF NOT EXISTS task_types (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  details     TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS task_types_unique ON task_types (company_id, lower(title));

-- Copia para o catálogo as tarefas que já existiam antes dele (um nome por ação; roda sempre sem duplicar)
INSERT INTO task_types (id, company_id, title, details)
SELECT DISTINCT ON (company_id, lower(title))
       md5(company_id || '|' || lower(title)), company_id, title, details
  FROM tasks
 ORDER BY company_id, lower(title), created_at
ON CONFLICT DO NOTHING;

-- Registro do que aconteceu em cada data de uma tarefa (feito, em andamento, não realizado...)
CREATE TABLE IF NOT EXISTS task_records (
  id            TEXT PRIMARY KEY,
  company_id    TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  task_id       TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  due_date      DATE NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pendente'
                CHECK (status IN ('pendente', 'em_andamento', 'feito', 'nao_realizado')),
  note          TEXT NOT NULL DEFAULT '',
  origin_date   DATE,
  reschedule_to DATE,
  done_by       TEXT REFERENCES users(id) ON DELETE SET NULL,
  done_at       TIMESTAMPTZ,
  UNIQUE (task_id, due_date)
);
CREATE INDEX IF NOT EXISTS task_records_company_date ON task_records (company_id, due_date);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Log de ações dos usuários (não é apagado quando o usuário é removido)
CREATE TABLE IF NOT EXISTS audit_log (
  id          BIGSERIAL PRIMARY KEY,
  company_id  TEXT,
  user_id     TEXT,
  username    TEXT,
  action      TEXT NOT NULL,
  detail      TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_company ON audit_log (company_id, created_at);

-- Endereço e celular do funcionário (celular só com números, com DDD; usado no botão WhatsApp)
ALTER TABLE users ADD COLUMN IF NOT EXISTS address TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '';
-- Horário de trabalho de cada pessoa (ex.: manhã 07:00 às 15:00; tarde 16:00 às 23:00). Vazio = sem horário
ALTER TABLE users ADD COLUMN IF NOT EXISTS shift_in TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS shift_out TEXT NOT NULL DEFAULT '';
-- Permissões do supervisor (o administrador escolhe; o padrão é o mesmo de SUPERVISOR_DEFAULT_PERMS)
ALTER TABLE users ADD COLUMN IF NOT EXISTS perms TEXT NOT NULL DEFAULT 'itens,precos,relatorios,tarefas,avisos,camara';

-- Presença (uso interno do administrador): freelancers e registro de quem esteve na empresa em cada dia
CREATE TABLE IF NOT EXISTS freelancers (
  id              TEXT PRIMARY KEY,
  company_id      TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  phone           TEXT NOT NULL DEFAULT '',
  address         TEXT NOT NULL DEFAULT '',
  default_amount  NUMERIC(10,2) NOT NULL DEFAULT 0,
  notes           TEXT NOT NULL DEFAULT '',
  active          BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Situações da presença: presente, ausente (não estava previsto) e falta (tinha combinado de vir e não veio)
CREATE TABLE IF NOT EXISTS attendance (
  id            TEXT PRIMARY KEY,
  company_id    TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  check_date    DATE NOT NULL,
  person_type   TEXT NOT NULL CHECK (person_type IN ('funcionario', 'freelancer')),
  person_id     TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('presente', 'ausente')),
  amount        NUMERIC(10,2) NOT NULL DEFAULT 0, -- valor do dia (freelancer)
  note          TEXT NOT NULL DEFAULT '',         -- ex.: feriado, domingo, bônus
  marked_by     TEXT REFERENCES users(id) ON DELETE SET NULL,
  marked_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, check_date, person_type, person_id)
);

ALTER TABLE attendance DROP CONSTRAINT IF EXISTS attendance_status_check;
ALTER TABLE attendance ADD CONSTRAINT attendance_status_check CHECK (status IN ('presente', 'ausente', 'falta'));

-- Foto do cadastro (só com autorização; visível só ao administrador)
ALTER TABLE users ADD COLUMN IF NOT EXISTS photo TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS photo_consent_at TIMESTAMPTZ;
ALTER TABLE freelancers ADD COLUMN IF NOT EXISTS photo TEXT NOT NULL DEFAULT '';
ALTER TABLE freelancers ADD COLUMN IF NOT EXISTS photo_consent_at TIMESTAMPTZ;
ALTER TABLE freelancers ADD COLUMN IF NOT EXISTS shift_in TEXT NOT NULL DEFAULT '';
ALTER TABLE freelancers ADD COLUMN IF NOT EXISTS shift_out TEXT NOT NULL DEFAULT '';
-- Horário do dia (entrada e saída) de quem está presente; vazio = usa o horário do cadastro
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS time_in TEXT NOT NULL DEFAULT '';
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS time_out TEXT NOT NULL DEFAULT '';

-- Câmara fria: temperatura (2x ao dia), lotes de produção, contagem diária e manutenção periódica
CREATE TABLE IF NOT EXISTS cold_temps (
  id           TEXT PRIMARY KEY,
  company_id   TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  log_date     DATE NOT NULL,
  period       TEXT NOT NULL CHECK (period IN ('almoco', 'noite')),
  temp         NUMERIC(5,1) NOT NULL,
  note         TEXT NOT NULL DEFAULT '',
  recorded_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  recorded_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, log_date, period)
);

CREATE TABLE IF NOT EXISTS cold_batches (
  id            TEXT PRIMARY KEY,
  company_id    TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  product       TEXT NOT NULL,
  category      TEXT NOT NULL DEFAULT '',
  container     TEXT NOT NULL DEFAULT '',
  lot           TEXT NOT NULL DEFAULT '',
  produced_date DATE NOT NULL,
  expiry_date   DATE NOT NULL,
  qty_produced  INTEGER NOT NULL CHECK (qty_produced > 0),
  qty_current   INTEGER NOT NULL DEFAULT 0 CHECK (qty_current >= 0),
  status        TEXT NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'esgotado', 'descartado')),
  created_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cold_batches_company ON cold_batches (company_id, status, expiry_date);

CREATE TABLE IF NOT EXISTS cold_counts (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  batch_id    TEXT NOT NULL REFERENCES cold_batches(id) ON DELETE CASCADE,
  count_date  DATE NOT NULL,
  qty         INTEGER NOT NULL CHECK (qty >= 0),
  counted_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  counted_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (batch_id, count_date)
);

CREATE TABLE IF NOT EXISTS cold_maintenance (
  id                TEXT PRIMARY KEY,
  company_id        TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  interval_months   INTEGER NOT NULL DEFAULT 3 CHECK (interval_months BETWEEN 1 AND 24),
  last_done         DATE,
  active            BOOLEAN NOT NULL DEFAULT TRUE
);

-- Equipamento de cada manutenção (ex.: Câmara fria, Freezer, Coifa). Registros antigos ficam em "Câmara fria"
ALTER TABLE cold_maintenance ADD COLUMN IF NOT EXISTS equipment TEXT NOT NULL DEFAULT 'Câmara fria';

CREATE TABLE IF NOT EXISTS cold_maintenance_logs (
  id              TEXT PRIMARY KEY,
  maintenance_id  TEXT NOT NULL REFERENCES cold_maintenance(id) ON DELETE CASCADE,
  done_date       DATE NOT NULL,
  done_by         TEXT REFERENCES users(id) ON DELETE SET NULL,
  note            TEXT NOT NULL DEFAULT '',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Avisos que precisam de confirmação de leitura (ex.: ordem ou alteração passada à equipe)
CREATE TABLE IF NOT EXISTS notices (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL DEFAULT '',
  sector      TEXT, -- NULL = todos os funcionários
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notices_company ON notices (company_id, created_at);
-- Destino: todos (sector e user_id vazios), um setor (sector) ou uma pessoa (user_id)
ALTER TABLE notices ADD COLUMN IF NOT EXISTS user_id TEXT REFERENCES users(id) ON DELETE CASCADE;

CREATE TABLE IF NOT EXISTS notice_reads (
  notice_id   TEXT NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (notice_id, user_id)
);

-- Fichas técnicas: produto (ex.: Caldo) e os itens do checklist que ele usa
CREATE TABLE IF NOT EXISTS products (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  yield_text  TEXT NOT NULL DEFAULT '',
  notes       TEXT NOT NULL DEFAULT '',
  recipe_text TEXT NOT NULL DEFAULT '',
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS products_company ON products (company_id);

CREATE TABLE IF NOT EXISTS product_ingredients (
  id          TEXT PRIMARY KEY,
  product_id  TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  item_id     TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  quantity    TEXT NOT NULL DEFAULT '',
  sort_order  INTEGER NOT NULL DEFAULT 0,
  UNIQUE (product_id, item_id)
);

-- Custos e CMV: unidade e custo dos itens; quantidades com unidade nas fichas; preço e CMV dos produtos
ALTER TABLE items ADD COLUMN IF NOT EXISTS unit TEXT NOT NULL DEFAULT 'unidade';
ALTER TABLE items ADD COLUMN IF NOT EXISTS cost NUMERIC(12,4) NOT NULL DEFAULT 0;
-- Categoria na lista de compras (embalagens, mercado, bebidas...). Itens antigos ficam em "mercado".
ALTER TABLE items ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'mercado';
-- Frequência de conferência: diaria (todo dia), semanal (dias da semana em "days"), mensal (dia do mês em month_day)
ALTER TABLE items ADD COLUMN IF NOT EXISTS frequency TEXT NOT NULL DEFAULT 'diaria';
ALTER TABLE items ADD COLUMN IF NOT EXISTS month_day INTEGER;
ALTER TABLE product_ingredients ADD COLUMN IF NOT EXISTS qty_num NUMERIC(12,4) NOT NULL DEFAULT 0;
ALTER TABLE product_ingredients ADD COLUMN IF NOT EXISTS qty_unit TEXT NOT NULL DEFAULT '';
-- Embalagem por porção: pote/tampa/sacola/talher entram no custo de cada pote,
-- fora do rendimento da receita (a receita rende várias porções).
ALTER TABLE product_ingredients ADD COLUMN IF NOT EXISTS per_portion BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE products ADD COLUMN IF NOT EXISTS yield_qty NUMERIC(12,4) NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN IF NOT EXISTS yield_unit TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN IF NOT EXISTS portion_qty NUMERIC(12,4) NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN IF NOT EXISTS portion_unit TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN IF NOT EXISTS cmv_target NUMERIC(6,2) NOT NULL DEFAULT 30;
ALTER TABLE products ADD COLUMN IF NOT EXISTS sale_price NUMERIC(12,2) NOT NULL DEFAULT 0;

-- Controle de estoque: quantidade atual e estoque mínimo por item
ALTER TABLE items ADD COLUMN IF NOT EXISTS stock_qty NUMERIC(12,3) NOT NULL DEFAULT 0;
ALTER TABLE items ADD COLUMN IF NOT EXISTS stock_min NUMERIC(12,3) NOT NULL DEFAULT 0;

-- Histórico de preços pagos por item (para comparar no futuro)
CREATE TABLE IF NOT EXISTS price_history (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  item_id     TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  bought_on   DATE NOT NULL DEFAULT CURRENT_DATE,
  quantity    NUMERIC(12,3) NOT NULL DEFAULT 1,
  unit        TEXT NOT NULL DEFAULT 'unidade',
  unit_price  NUMERIC(12,4) NOT NULL,
  total_price NUMERIC(12,4) NOT NULL DEFAULT 0,
  supplier    TEXT NOT NULL DEFAULT '',
  source      TEXT NOT NULL DEFAULT 'compra',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS price_history_item ON price_history (item_id, bought_on DESC, created_at DESC);

-- Movimentações de estoque (entrada de compra, saída/consumo, ajuste)
CREATE TABLE IF NOT EXISTS stock_moves (
  id            TEXT PRIMARY KEY,
  company_id    TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  item_id       TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('entrada', 'saida', 'ajuste')),
  quantity      NUMERIC(12,3) NOT NULL,
  balance_after NUMERIC(12,3) NOT NULL DEFAULT 0,
  note          TEXT NOT NULL DEFAULT '',
  created_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stock_moves_item ON stock_moves (item_id, created_at DESC);

-- Produção planejada (ex.: produção de amanhã): pratos das fichas com quantidades, um plano por dia.
-- tasks_generated_at/purchases_generated_at marcam que as faltas já viraram tarefas/compras (não duplica).
CREATE TABLE IF NOT EXISTS production_plans (
  id                      TEXT PRIMARY KEY,
  company_id              TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  plan_date               DATE NOT NULL,
  notes                   TEXT NOT NULL DEFAULT '',
  created_by              TEXT REFERENCES users(id) ON DELETE SET NULL,
  tasks_generated_at      TIMESTAMPTZ,
  purchases_generated_at  TIMESTAMPTZ,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, plan_date)
);

-- Apelidos de item: nome como vem na nota do fornecedor -> item do catálogo (ingrediente da ficha).
-- Assim a compra lançada com o nome da nota alimenta o custo do ingrediente certo.
CREATE TABLE IF NOT EXISTS item_aliases (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  item_id     TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  alias       TEXT NOT NULL,
  alias_norm  TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, alias_norm)
);
CREATE INDEX IF NOT EXISTS item_aliases_item ON item_aliases (item_id);

-- Painel de CMV por canal: preço iFood por prato (sale_price = preço WhatsApp/direto)
-- e desconto total do iFood da empresa. 23% é só HIPÓTESE inicial até Elvis confirmar o real.
ALTER TABLE products ADD COLUMN IF NOT EXISTS sale_price_ifood NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS ifood_discount_pct NUMERIC(6,2) NOT NULL DEFAULT 23;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS ifood_discount_confirmed BOOLEAN NOT NULL DEFAULT FALSE;

-- Margem comparativa do mercado (22/12/2026): preço médio do mesmo produto em
-- 15 restaurantes da região com ótima reputação e estabelecidos (nada de quem
-- começou neste ano). Um valor para iFood e outro para WhatsApp/Anota Aí/Saipos.
-- Vazio = aguardando busca; nenhum preço de mercado é inventado.
ALTER TABLE products ADD COLUMN IF NOT EXISTS market_price_ifood NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN IF NOT EXISTS market_price_direto NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN IF NOT EXISTS market_price_source TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN IF NOT EXISTS market_price_sample TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN IF NOT EXISTS market_price_updated_at TIMESTAMPTZ;

-- Observações de mercado por variação (piloto sobá, 24/12/2026): cada linha
-- é uma coleta do produto equivalente num concorrente, com preço normal e
-- promocional separados, data/hora, fonte e critério de equivalência.
-- Média/menor/maior/posição são derivados na leitura (última coleta por
-- concorrente, só preço normal); sem observação = "aguardando busca".
-- Migração idempotente: pode rodar quantas vezes for, sem apagar coleta.
CREATE TABLE IF NOT EXISTS market_observations (
  id                   TEXT PRIMARY KEY,
  company_id           TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  product_id           TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  competitor_name      TEXT NOT NULL,
  competitor_key       TEXT NOT NULL DEFAULT '',
  equivalent_product   TEXT NOT NULL DEFAULT '',
  size_label           TEXT NOT NULL DEFAULT '',
  flavor_label         TEXT NOT NULL DEFAULT '',
  channel              TEXT NOT NULL DEFAULT 'ifood',
  normal_price         NUMERIC(12,2) NOT NULL,
  promo_price          NUMERIC(12,2),
  observed_at          TIMESTAMPTZ NOT NULL,
  source_url           TEXT NOT NULL DEFAULT '',
  equivalence_criteria TEXT NOT NULL DEFAULT '',
  note                 TEXT NOT NULL DEFAULT '',
  created_by           TEXT NOT NULL DEFAULT '',
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS market_obs_company_product
  ON market_observations (company_id, product_id, observed_at DESC);

-- Bônus/opcional sem preço extra (ex.: omelete em dobro do sobá,
-- 24/12/2026): não é sabor nem produto vendável; price 0 é preço
-- definido de bônus, não custo faltante. Quantidade extra por tamanho
-- (P/M/G) para o custo adicional ficar visível quando a preparação
-- tiver custo ligado; sem custo, pendência nomeada, nunca zero.
CREATE TABLE IF NOT EXISTS product_bonuses (
  id              TEXT PRIMARY KEY,
  company_id      TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  family          TEXT NOT NULL DEFAULT '',
  name            TEXT NOT NULL,
  price           NUMERIC(12,2) NOT NULL DEFAULT 0,
  qty_p           NUMERIC(12,4) NOT NULL DEFAULT 0,
  qty_m           NUMERIC(12,4) NOT NULL DEFAULT 0,
  qty_g           NUMERIC(12,4) NOT NULL DEFAULT 0,
  qty_unit        TEXT NOT NULL DEFAULT 'kg',
  ingredient_name TEXT NOT NULL DEFAULT '',
  notes           TEXT NOT NULL DEFAULT '',
  active          BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, family, name)
);

-- Preço médio de mercado (ESTIMATIVA) para ingrediente ainda sem compra registrada.
-- Vale como custo provisório na ficha/painel, sempre marcado como estimativa, e é
-- substituído (limpo) quando a compra real entra. Quem lança é o Muse, com fonte e data.
-- Manipulado x Industrializado x Preparação (24/12/2026, regra do Elvis):
-- produto comprado pronto (água, Coca, bebida, pururuca) não tem fabricação
-- nem receita; fica em visão separada, só com preço de compra, preço de
-- venda, margem e preço ideal por canal. A classificação é explícita no
-- registro (product_kind) e editável na ficha; o backfill abaixo só marca
-- os conhecidos e só onde ainda está vazio — escolha manual nunca é desfeita.
-- margin_target é a margem alvo (%) do industrializado sobre o líquido.
ALTER TABLE products ADD COLUMN IF NOT EXISTS product_kind TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN IF NOT EXISTS margin_target NUMERIC(6,2) NOT NULL DEFAULT 40;
UPDATE products SET product_kind = 'industrializado'
 WHERE product_kind = '' AND lower(name) IN (
   'coca-cola lata 350 ml','coca-cola zero lata 350 ml','fanta lata 350 ml',
   'sprite zero lata 350 ml','schweppes lata 350 ml',
   'água mineral crystal 500 ml','água mineral com gás crystal 500 ml',
   'monster 473 ml','refrigerante pet 2 l (fanta/sprite/kuat)',
   'suco prat''s 900 ml','pururuca tradicional','pururuca limão',
   'refrigerante 2l','refrigerante lata','água mineral 500ml','água mineral 500 ml',
   'monster','suco prats','suco prat''s','pururuca'
 );
UPDATE products SET product_kind = 'preparacao'
 WHERE product_kind = '' AND (lower(name) LIKE 'preparação%' OR lower(name) LIKE 'preparacao%');
UPDATE products SET product_kind = 'manipulado' WHERE product_kind = '';

ALTER TABLE items ADD COLUMN IF NOT EXISTS market_cost NUMERIC(12,4) NOT NULL DEFAULT 0;
ALTER TABLE items ADD COLUMN IF NOT EXISTS market_cost_source TEXT NOT NULL DEFAULT '';
ALTER TABLE items ADD COLUMN IF NOT EXISTS market_cost_updated_at TIMESTAMPTZ;

-- Origem do custo atual do item: quando mudou e de onde veio (compra/fornecedor ou ajuste manual)
ALTER TABLE items ADD COLUMN IF NOT EXISTS cost_updated_at TIMESTAMPTZ;
ALTER TABLE items ADD COLUMN IF NOT EXISTS cost_source TEXT NOT NULL DEFAULT '';

-- Fichas técnicas com sub-receita (24/12/2026): produto -> preparação -> insumo.
-- component_type: receita (insumo), preparacao (sub-produto) ou embalagem
-- (por porção). Exatamente um de item_id/sub_product_id. catalog_key é a
-- chave estável do catálogo de fichas (não muda se o nome for editado).
-- recipe_estimated marca receita provisória/estimada (selo na tela; nunca
-- baixar preço nem subir sem confirmar com a cozinha).
ALTER TABLE products ADD COLUMN IF NOT EXISTS recipe_estimated BOOLEAN NOT NULL DEFAULT FALSE;
-- Receita completa (ingredientes + modo de preparo) da ficha técnica: conteúdo
-- administrativo, só administradores recebem/veem (o corte é no servidor).
ALTER TABLE products ADD COLUMN IF NOT EXISTS recipe_text TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN IF NOT EXISTS catalog_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS products_catalog_key
  ON products (company_id, catalog_key) WHERE catalog_key IS NOT NULL;
ALTER TABLE items ADD COLUMN IF NOT EXISTS catalog_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS items_catalog_key
  ON items (company_id, catalog_key) WHERE catalog_key IS NOT NULL;
ALTER TABLE product_ingredients ADD COLUMN IF NOT EXISTS sub_product_id TEXT
  REFERENCES products(id) ON DELETE CASCADE;
ALTER TABLE product_ingredients ADD COLUMN IF NOT EXISTS component_type TEXT NOT NULL DEFAULT 'receita';
UPDATE product_ingredients SET component_type = 'embalagem'
 WHERE per_portion AND component_type = 'receita';
ALTER TABLE product_ingredients ALTER COLUMN item_id DROP NOT NULL;
ALTER TABLE product_ingredients DROP CONSTRAINT IF EXISTS product_ingredients_product_id_item_id_key;
ALTER TABLE product_ingredients DROP CONSTRAINT IF EXISTS product_ingredients_component_type_check;
ALTER TABLE product_ingredients ADD CONSTRAINT product_ingredients_component_type_check
  CHECK (component_type IN ('receita', 'embalagem', 'preparacao'));
ALTER TABLE product_ingredients DROP CONSTRAINT IF EXISTS product_ingredients_um_componente_check;
ALTER TABLE product_ingredients ADD CONSTRAINT product_ingredients_um_componente_check
  CHECK ((item_id IS NULL) <> (sub_product_id IS NULL));
CREATE UNIQUE INDEX IF NOT EXISTS product_ingredients_item_unico
  ON product_ingredients (product_id, item_id) WHERE item_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS product_ingredients_sub_unico
  ON product_ingredients (product_id, sub_product_id) WHERE sub_product_id IS NOT NULL;
ALTER TABLE product_bonuses ADD COLUMN IF NOT EXISTS preparation_product_id TEXT
  REFERENCES products(id) ON DELETE SET NULL;

-- Preço de referência provisório (24/12/2026): média/referência de mercado
-- datada para canal ainda sem preço nosso. NÃO é preço de venda: só aparece
-- rotulado "provisório" quando o preço atual do canal está vazio, com fonte,
-- data, n e faixa. Lançar o preço real marca superseded_at (histórico fica)
-- e não toca market_observations. Sem fonte equivalente, nenhuma linha.
CREATE TABLE IF NOT EXISTS product_price_references (
  id            TEXT PRIMARY KEY,
  company_id    TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  product_id    TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  channel       TEXT NOT NULL CHECK (channel IN ('direto', 'ifood')),
  price         NUMERIC(12,2) NOT NULL CHECK (price > 0),
  source        TEXT NOT NULL,
  note          TEXT NOT NULL DEFAULT '',
  sample_n      INTEGER,
  price_min     NUMERIC(12,2),
  price_max     NUMERIC(12,2),
  observed_on   DATE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  superseded_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS product_price_ref_ativa
  ON product_price_references (product_id, channel) WHERE superseded_at IS NULL;
CREATE INDEX IF NOT EXISTS product_price_ref_company
  ON product_price_references (company_id, product_id, channel);

-- Financeiro (somente administradores): contas a pagar e a receber, com baixa.
-- paid_at preenchido = pago/recebido. source_ref evita duplicar a mesma conta
-- (semente inicial, compra a prazo). Vencimento pode ficar vazio (ex.: dívida sem data).
CREATE TABLE IF NOT EXISTS financial_entries (
  id             TEXT PRIMARY KEY,
  company_id     TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind           TEXT NOT NULL DEFAULT 'pagar' CHECK (kind IN ('pagar', 'receber')),
  description    TEXT NOT NULL,
  counterpart    TEXT NOT NULL DEFAULT '', -- fornecedor (a pagar) ou cliente (a receber)
  amount         NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  due_date       DATE,
  paid_at        DATE,
  paid_amount    NUMERIC(12,2),
  payment_method TEXT NOT NULL DEFAULT '',
  notes          TEXT NOT NULL DEFAULT '',
  source         TEXT NOT NULL DEFAULT 'manual',
  source_ref     TEXT NOT NULL DEFAULT '',
  created_by     TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS financial_entries_company ON financial_entries (company_id, kind, due_date);
CREATE UNIQUE INDEX IF NOT EXISTS financial_entries_source_ref
  ON financial_entries (company_id, source_ref) WHERE source_ref <> '';

-- Titularidade PF x PJ (pedido de Elvis em 19/12/2026, para ele e Anney lançarem
-- separados): 'pj' = Caldos Caldin, 'pf' = Elvis/família, 'duvidoso' = a classificar.
-- Contas e compras antigas nascem 'pj' (compra de fornecedor da loja é o padrão).
ALTER TABLE financial_entries ADD COLUMN IF NOT EXISTS owner TEXT NOT NULL DEFAULT 'pj'
  CHECK (owner IN ('pj', 'pf', 'duvidoso'));
ALTER TABLE price_history ADD COLUMN IF NOT EXISTS owner TEXT NOT NULL DEFAULT 'pj'
  CHECK (owner IN ('pj', 'pf', 'duvidoso'));

-- Compras por data dentro do Financeiro (somente administradores): compra lançada
-- direto no Financeiro (ex.: compra PF) guarda o dia em que foi comprada, que pode
-- ser diferente do vencimento e do dia da baixa. Compra de item já tem bought_on
-- no price_history; a conta a prazo gerada por ela não entra de novo na lista.
ALTER TABLE financial_entries ADD COLUMN IF NOT EXISTS purchase_date DATE;
CREATE INDEX IF NOT EXISTS price_history_company_day
  ON price_history (company_id, bought_on DESC, created_at DESC);

-- Migrações únicas já aplicadas (para não repetir ajuste manual a cada reinício)
CREATE TABLE IF NOT EXISTS app_migrations (
  name       TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS production_plan_items (
  id          TEXT PRIMARY KEY,
  plan_id     TEXT NOT NULL REFERENCES production_plans(id) ON DELETE CASCADE,
  product_id  TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  quantity    NUMERIC(12,3) NOT NULL CHECK (quantity > 0),
  sort_order  INTEGER NOT NULL DEFAULT 0,
  UNIQUE (plan_id, product_id)
);

-- E-mail de recuperação de senha ("Esqueci minha senha"). Vazio = sem recuperação
-- por e-mail. Único dentro da empresa para o link ir para a pessoa certa.
ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX IF NOT EXISTS users_company_email
  ON users (COALESCE(company_id, ''), lower(email)) WHERE email <> '';

-- Tokens de redefinição de senha: o banco guarda só o hash, validade curta,
-- uso único (used_at preenchido = já usado ou invalidado por um pedido novo)
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS password_resets_user ON password_resets (user_id);

-- Canal do pedido de redefinição: 'email' (link de uso único) ou 'whatsapp'
-- (código de 6 dígitos). attempts conta os códigos errados do canal WhatsApp;
-- ao estourar o limite, o código é invalidado.
ALTER TABLE password_resets ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'email';
ALTER TABLE password_resets ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0;

-- Senha provisória entregue pela administração: no primeiro acesso a pessoa
-- precisa criar a própria senha antes de usar qualquer tela do sistema.
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;

-- CNPJ próprio de cada empresa (Brilhante e Carandá são CNPJs separados).
-- Vazio = ainda não cadastrado; o número é preenchido pela administração da
-- própria empresa, nunca copiado de outra empresa.
ALTER TABLE companies ADD COLUMN IF NOT EXISTS cnpj TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX IF NOT EXISTS companies_cnpj_unique
  ON companies (cnpj) WHERE cnpj <> '';
-- Vendas e repasse por canal/turno/empresa (somente administradores, PJ).
-- Bruto separado do repasse líquido; repasse real do iFood vira conta a
-- receber (financial_entry_id) sem duplicar. Sem líquido informado, a tela
-- mostra estimativa pela hipótese de desconto, marcada.
CREATE TABLE IF NOT EXISTS sales_entries (
  id                 TEXT PRIMARY KEY,
  company_id         TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  sale_date          DATE NOT NULL,
  channel            TEXT NOT NULL CHECK (channel IN ('ifood','anotaai','whatsapp','balcao')),
  shift              TEXT NOT NULL CHECK (shift IN ('almoco','janta')),
  gross_amount       NUMERIC(12,2) NOT NULL CHECK (gross_amount >= 0),
  orders             INTEGER CHECK (orders IS NULL OR orders >= 0),
  net_amount         NUMERIC(12,2) CHECK (net_amount IS NULL OR net_amount >= 0),
  payout_date        DATE,
  notes              TEXT NOT NULL DEFAULT '',
  financial_entry_id TEXT REFERENCES financial_entries(id) ON DELETE SET NULL,
  created_by         TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sales_entries_company_day
  ON sales_entries (company_id, sale_date DESC, channel, shift);
-- Faturamento por plataforma (Saipos/Anota Ai/iFood) e unidade, forma de
-- pagamento, taxas/descontos e origem da importacao. Tudo opcional/aditivo:
-- lancamento antigo continua valido sem preencher nada disso.
ALTER TABLE sales_entries ADD COLUMN IF NOT EXISTS platform TEXT NOT NULL DEFAULT '';
ALTER TABLE sales_entries ADD COLUMN IF NOT EXISTS unit TEXT NOT NULL DEFAULT '';
ALTER TABLE sales_entries ADD COLUMN IF NOT EXISTS payment_method TEXT NOT NULL DEFAULT '';
ALTER TABLE sales_entries ADD COLUMN IF NOT EXISTS fees_amount NUMERIC(12,2) CHECK (fees_amount IS NULL OR fees_amount >= 0);
ALTER TABLE sales_entries ADD COLUMN IF NOT EXISTS discounts_amount NUMERIC(12,2) CHECK (discounts_amount IS NULL OR discounts_amount >= 0);
ALTER TABLE sales_entries ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE sales_entries ADD COLUMN IF NOT EXISTS source_ref TEXT;
ALTER TABLE sales_entries ADD COLUMN IF NOT EXISTS receivable_expected BOOLEAN NOT NULL DEFAULT FALSE;
CREATE UNIQUE INDEX IF NOT EXISTS sales_entries_source_ref_unique
  ON sales_entries (company_id, source_ref) WHERE source_ref IS NOT NULL AND source_ref <> '';
DO $$ BEGIN
  ALTER TABLE sales_entries DROP CONSTRAINT IF EXISTS sales_entries_channel_check;
  ALTER TABLE sales_entries ADD CONSTRAINT sales_entries_channel_check
    CHECK (channel IN ('ifood','anotaai','whatsapp','balcao','saipos','telefone','outro'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Fechamento do dia simples (administradores): marca o dia conferido.
CREATE TABLE IF NOT EXISTS day_closures (
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  close_date DATE NOT NULL,
  closed_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  closed_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  notes      TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (company_id, close_date)
);
-- Fechamento do dia (24/12/2026, pedido do Elvis): quatro fontes por dia,
-- separadas e sem somar duplicado. Saipos = fechamento de caixa (norte do
-- faturamento); iFood tem DUAS contas (Caldin e Ôyakisoba, logins separados),
-- uma linha por conta e por dia; Anota Aí = balcão/direto, que pode já estar
-- dentro do Saipos: o robô de vendas copia o Anota Aí para o Saipos, então o
-- Anota Aí NUNCA soma no consolidado; a linha dele é conferência origem x
-- cópia (venda que o robô não copiou é pendência). Lançamento de balcão no
-- Anota Aí é ocasional: dia sem lançamento é "sem lançamento hoje", não
-- pendência. Campo sem
-- fonte real fica NULL e a tela mostra pendência nomeada, nunca zero.
CREATE TABLE IF NOT EXISTS daily_cash_closings (
  id                       TEXT PRIMARY KEY,
  company_id               TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  close_date               DATE NOT NULL,
  unit                     TEXT NOT NULL DEFAULT '',
  store_label              TEXT NOT NULL DEFAULT '',
  cash_status              TEXT NOT NULL DEFAULT 'nao_lido' CHECK (cash_status IN ('fechado','aberto','sem_movimento','nao_lido')),
  total_amount             NUMERIC(12,2) CHECK (total_amount IS NULL OR total_amount >= 0),
  payments                 JSONB NOT NULL DEFAULT '[]'::jsonb,
  expected_cash            NUMERIC(12,2) CHECK (expected_cash IS NULL OR expected_cash >= 0),
  counted_cash             NUMERIC(12,2) CHECK (counted_cash IS NULL OR counted_cash >= 0),
  withdrawal_amount        NUMERIC(12,2) CHECK (withdrawal_amount IS NULL OR withdrawal_amount >= 0),
  card_machine_status      TEXT NOT NULL DEFAULT 'nao_lido' CHECK (card_machine_status IN ('confrontado','faltando','sem_movimento','nao_lido')),
  card_machine_notes       TEXT NOT NULL DEFAULT '',
  difference_justification TEXT NOT NULL DEFAULT '',
  source                   TEXT NOT NULL DEFAULT 'manual',
  source_ref               TEXT,
  notes                    TEXT NOT NULL DEFAULT '',
  created_by               TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS daily_cash_closings_day ON daily_cash_closings (company_id, close_date DESC);
CREATE UNIQUE INDEX IF NOT EXISTS daily_cash_closings_ref ON daily_cash_closings (company_id, source_ref) WHERE source_ref IS NOT NULL AND source_ref <> '';
CREATE TABLE IF NOT EXISTS daily_ifood_closings (
  id                  TEXT PRIMARY KEY,
  company_id          TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  close_date          DATE NOT NULL,
  account             TEXT NOT NULL CHECK (account IN ('caldin','oyakisoba')),
  store_label         TEXT NOT NULL DEFAULT '',
  read_status         TEXT NOT NULL DEFAULT 'nao_lido' CHECK (read_status IN ('lido','parcial','nao_lido')),
  orders              INTEGER CHECK (orders IS NULL OR orders >= 0),
  gross_amount        NUMERIC(12,2) CHECK (gross_amount IS NULL OR gross_amount >= 0),
  discount_store      NUMERIC(12,2) CHECK (discount_store IS NULL OR discount_store >= 0),
  discount_ifood      NUMERIC(12,2) CHECK (discount_ifood IS NULL OR discount_ifood >= 0),
  bonus_amount        NUMERIC(12,2) CHECK (bonus_amount IS NULL OR bonus_amount >= 0),
  delivery_amount     NUMERIC(12,2) CHECK (delivery_amount IS NULL OR delivery_amount >= 0),
  fees_amount         NUMERIC(12,2) CHECK (fees_amount IS NULL OR fees_amount >= 0),
  promotions_store    NUMERIC(12,2) CHECK (promotions_store IS NULL OR promotions_store >= 0),
  services_amount     NUMERIC(12,2) CHECK (services_amount IS NULL OR services_amount >= 0),
  adjustments_amount  NUMERIC(12,2),
  ifood_pago_discount NUMERIC(12,2) CHECK (ifood_pago_discount IS NULL OR ifood_pago_discount >= 0),
  source              TEXT NOT NULL DEFAULT 'manual',
  source_ref          TEXT,
  notes               TEXT NOT NULL DEFAULT '',
  created_by          TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS daily_ifood_closings_day ON daily_ifood_closings (company_id, close_date DESC, account);
CREATE UNIQUE INDEX IF NOT EXISTS daily_ifood_closings_ref ON daily_ifood_closings (company_id, source_ref) WHERE source_ref IS NOT NULL AND source_ref <> '';
CREATE TABLE IF NOT EXISTS daily_anotaai_closings (
  id              TEXT PRIMARY KEY,
  company_id      TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  close_date      DATE NOT NULL,
  store_label     TEXT NOT NULL DEFAULT '',
  unit            TEXT NOT NULL DEFAULT '',
  read_status     TEXT NOT NULL DEFAULT 'nao_lido' CHECK (read_status IN ('lido','parcial','nao_lido')),
  orders          INTEGER CHECK (orders IS NULL OR orders >= 0),
  gross_amount    NUMERIC(12,2) CHECK (gross_amount IS NULL OR gross_amount >= 0),
  payments        JSONB NOT NULL DEFAULT '[]'::jsonb,
  overlap_status  TEXT NOT NULL DEFAULT 'nao_conferida' CHECK (overlap_status IN ('nao_conferida','sem_sobreposicao','sobreposicao_confirmada')),
  overlap_orders  INTEGER CHECK (overlap_orders IS NULL OR overlap_orders >= 0),
  overlap_amount  NUMERIC(12,2) CHECK (overlap_amount IS NULL OR overlap_amount >= 0),
  source          TEXT NOT NULL DEFAULT 'manual',
  source_ref      TEXT,
  notes           TEXT NOT NULL DEFAULT '',
  created_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE daily_anotaai_closings ADD COLUMN IF NOT EXISTS balcao_status TEXT NOT NULL DEFAULT 'nao_lido';
ALTER TABLE daily_anotaai_closings ADD COLUMN IF NOT EXISTS balcao_orders INTEGER CHECK (balcao_orders IS NULL OR balcao_orders >= 0);
ALTER TABLE daily_anotaai_closings ADD COLUMN IF NOT EXISTS balcao_amount NUMERIC(12,2) CHECK (balcao_amount IS NULL OR balcao_amount >= 0);
ALTER TABLE daily_anotaai_closings ADD COLUMN IF NOT EXISTS robot_status TEXT NOT NULL DEFAULT 'nao_conferido';
ALTER TABLE daily_anotaai_closings ADD COLUMN IF NOT EXISTS robot_missing_orders INTEGER CHECK (robot_missing_orders IS NULL OR robot_missing_orders >= 0);
ALTER TABLE daily_anotaai_closings ADD COLUMN IF NOT EXISTS robot_missing_amount NUMERIC(12,2) CHECK (robot_missing_amount IS NULL OR robot_missing_amount >= 0);
CREATE INDEX IF NOT EXISTS daily_anotaai_closings_day ON daily_anotaai_closings (company_id, close_date DESC);
CREATE UNIQUE INDEX IF NOT EXISTS daily_anotaai_closings_ref ON daily_anotaai_closings (company_id, source_ref) WHERE source_ref IS NOT NULL AND source_ref <> '';
-- Verificações do fechamento de caixa (v2.66.0): caixas marcáveis por dia e
-- por loja (caldin | oyakisoba), persistidas. O veredito do dia só vira
-- "fechado" com cada item aplicável marcado ou com justificativa registrada.
CREATE TABLE IF NOT EXISTS daily_closing_checks (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  close_date  DATE NOT NULL,
  store_key   TEXT NOT NULL CHECK (store_key IN ('caldin','oyakisoba')),
  check_key   TEXT NOT NULL,
  checked     BOOLEAN NOT NULL DEFAULT false,
  justification TEXT NOT NULL DEFAULT '',
  updated_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, close_date, store_key, check_key)
);
CREATE INDEX IF NOT EXISTS daily_closing_checks_day ON daily_closing_checks (company_id, close_date DESC);
-- Mini Metas do dia (v2.68.0, pedido do Elvis em 27/12/2026): o fechamento
-- de caixa do Saipos passa a guardar também os pedidos do dia e a quebra
-- por canal lida na plataforma (iFood, Anota Aí, Totem, Balcão/WhatsApp),
-- para a tela de Mini Metas calcular "fora do iFood" sem chute: total do
-- Saipos menos o canal iFood. Canal sem leitura fica fora da lista (a tela
-- cai para a soma das duas contas do fechamento iFood, rotulando a fonte).
ALTER TABLE daily_cash_closings ADD COLUMN IF NOT EXISTS orders INTEGER CHECK (orders IS NULL OR orders >= 0);
ALTER TABLE daily_cash_closings ADD COLUMN IF NOT EXISTS channels JSONB NOT NULL DEFAULT '[]'::jsonb;
-- Metas do dia e gasto manual com entregas, por empresa e por dia. Sem
-- registro no dia, a tela usa o padrão do Elvis (90 pedidos e R$ 6.000,00
-- de vendas brutas) e o gasto com entregas fica NÃO lançado (NULL), nunca
-- zero escondido: zero só quando lançado como zero.
CREATE TABLE IF NOT EXISTS daily_goals (
  company_id      TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  goal_date       DATE NOT NULL,
  orders_target   INTEGER NOT NULL DEFAULT 90 CHECK (orders_target >= 0),
  revenue_target  NUMERIC(12,2) NOT NULL DEFAULT 6000 CHECK (revenue_target >= 0),
  delivery_expense NUMERIC(12,2) CHECK (delivery_expense IS NULL OR delivery_expense >= 0),
  updated_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, goal_date)
);
-- Mix de canais (v2.69.0, pedido do Elvis em 27/12/2026): o mix também é
-- meta — o iFood pode ser no MÁXIMO 65% das vendas do dia (teto editável
-- por dia na tela de Mini Metas) para a loja não depender demais do canal
-- que fica com a maior taxa. Teto em percentual do valor (0 a 100).
ALTER TABLE daily_goals ADD COLUMN IF NOT EXISTS ifood_max_pct NUMERIC(5,2) NOT NULL DEFAULT 65;
-- Embalagem: teto semanal de gasto definido pelo administrador e contagem
-- física separada do estoque do sistema (contar não muda o estoque; a
-- diferença fica registrada para conferir consumo, perda ou lançamento).
CREATE TABLE IF NOT EXISTS packaging_settings (
  company_id TEXT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  weekly_cap NUMERIC(12,2) CHECK (weekly_cap IS NULL OR weekly_cap >= 0),
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS packaging_counts (
  id           TEXT PRIMARY KEY,
  company_id   TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  count_date   DATE NOT NULL,
  item_id      TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  physical_qty NUMERIC(12,3) NOT NULL CHECK (physical_qty >= 0),
  system_qty   NUMERIC(12,3) NOT NULL DEFAULT 0,
  notes        TEXT NOT NULL DEFAULT '',
  counted_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, count_date, item_id)
);
CREATE INDEX IF NOT EXISTS packaging_counts_company_day
  ON packaging_counts (company_id, count_date DESC);

-- Auditoria de estoque (29/12/2026): contagem física de TODOS os itens de
-- estoque, separada do estoque do sistema; a conciliação compara a contagem
-- com o estoque do sistema no momento da contagem (system_qty).
CREATE TABLE IF NOT EXISTS stock_counts (
  id           TEXT PRIMARY KEY,
  company_id   TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  count_date   DATE NOT NULL,
  item_id      TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  physical_qty NUMERIC(12,3) NOT NULL CHECK (physical_qty >= 0),
  system_qty   NUMERIC(12,3) NOT NULL DEFAULT 0,
  adjusted     BOOLEAN NOT NULL DEFAULT false,
  notes        TEXT NOT NULL DEFAULT '',
  counted_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, count_date, item_id)
);
CREATE INDEX IF NOT EXISTS stock_counts_company_day
  ON stock_counts (company_id, count_date DESC);

-- Livro de Ocorrências (23/12/2026): reclamações e ocorrências com fotos,
-- para futuras reuniões. Leitura, fotos, edição e status só para
-- administradores; funcionário/supervisor apenas relata. Por empresa.
-- source_ref evita duplicar o mesmo caso relançado (ex.: reclamação do iFood).
CREATE TABLE IF NOT EXISTS occurrences (
  id            TEXT PRIMARY KEY,
  company_id    TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  occurred_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  reported_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  reported_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  channel       TEXT NOT NULL DEFAULT 'outro'
                CHECK (channel IN ('ifood','whatsapp','saipos','anotaai','balcao','outro')),
  order_ref     TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL DEFAULT '',
  product       TEXT NOT NULL DEFAULT '',
  category      TEXT NOT NULL DEFAULT 'outro'
                CHECK (category IN ('qualidade','demora','item_faltante','embalagem','atendimento','outro')),
  description   TEXT NOT NULL,
  severity      TEXT NOT NULL DEFAULT 'media'
                CHECK (severity IN ('baixa','media','alta','critica')),
  status        TEXT NOT NULL DEFAULT 'aberta'
                CHECK (status IN ('aberta','em_apuracao','resolvida','arquivada')),
  action_taken  TEXT NOT NULL DEFAULT '',
  responsible   TEXT NOT NULL DEFAULT '',
  due_date      DATE,
  concluded_at  TIMESTAMPTZ,
  amount        NUMERIC(12,2) CHECK (amount IS NULL OR amount >= 0),
  source_ref    TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS occurrences_company
  ON occurrences (company_id, occurred_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS occurrences_source_ref
  ON occurrences (company_id, source_ref) WHERE source_ref <> '';

-- Fotos da ocorrência: bytes no banco (limite validado na API), sem URL
-- pública; só administrador da mesma empresa consegue abrir.
CREATE TABLE IF NOT EXISTS occurrence_photos (
  id            TEXT PRIMARY KEY,
  occurrence_id TEXT NOT NULL REFERENCES occurrences(id) ON DELETE CASCADE,
  company_id    TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  mime          TEXT NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp')),
  data          BYTEA NOT NULL,
  size_bytes    INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 358400),
  sha256        TEXT NOT NULL DEFAULT '',
  created_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS occurrence_photos_occurrence
  ON occurrence_photos (occurrence_id, created_at);

-- Anexos do Financeiro (23/12/2026): comprovante de Pix/pagamento, notinha/
-- nota, boleto e guia guardados junto da conta. Bytes no banco, sem URL
-- pública; só administrador da mesma empresa lista, abre, anexa e exclui.
-- Hash/referência evitam duplicar a mesma imagem na mesma conta.
CREATE TABLE IF NOT EXISTS financial_attachments (
  id         TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  entry_id   TEXT NOT NULL REFERENCES financial_entries(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL DEFAULT 'comprovante'
             CHECK (kind IN ('comprovante','nota','boleto','guia','foto','outro')),
  filename   TEXT NOT NULL DEFAULT '',
  mime       TEXT NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp','application/pdf')),
  data       BYTEA NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 3145728),
  sha256     TEXT NOT NULL DEFAULT '',
  source_ref TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS financial_attachments_entry
  ON financial_attachments (company_id, entry_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS financial_attachments_hash
  ON financial_attachments (entry_id, sha256) WHERE sha256 <> '';
CREATE UNIQUE INDEX IF NOT EXISTS financial_attachments_ref
  ON financial_attachments (entry_id, source_ref) WHERE source_ref <> '';

-- Energia e água (23/12/2026): monitoramento mensal de consumo e custo,
-- por empresa, somente administradores. Um lançamento por tipo e
-- competência; dado desconhecido fica NULL, nunca zero inventado.
CREATE TABLE IF NOT EXISTS utility_readings (
  id                   TEXT PRIMARY KEY,
  company_id           TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind                 TEXT NOT NULL CHECK (kind IN ('energia','agua')),
  competence           TEXT NOT NULL CHECK (competence ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  unit_label           TEXT NOT NULL DEFAULT '',
  consumption          NUMERIC(14,3) CHECK (consumption IS NULL OR consumption >= 0),
  own_injection        NUMERIC(14,3) CHECK (own_injection IS NULL OR own_injection >= 0),
  third_injection      NUMERIC(14,3) CHECK (third_injection IS NULL OR third_injection >= 0),
  accumulated_balance  NUMERIC(14,3) CHECK (accumulated_balance IS NULL OR accumulated_balance >= 0),
  bill_amount          NUMERIC(12,2) CHECK (bill_amount IS NULL OR bill_amount >= 0),
  due_date             DATE,
  paid_status          TEXT NOT NULL DEFAULT 'nao_confirmado'
                       CHECK (paid_status IN ('pago','nao_confirmado','a_vencer')),
  solar_pix_amount     NUMERIC(12,2) CHECK (solar_pix_amount IS NULL OR solar_pix_amount >= 0),
  solar_tariff         NUMERIC(10,4) CHECK (solar_tariff IS NULL OR solar_tariff >= 0),
  total_cost           NUMERIC(12,2) CHECK (total_cost IS NULL OR total_cost >= 0),
  meter_reading        NUMERIC(14,3) CHECK (meter_reading IS NULL OR meter_reading >= 0),
  solar_capacity_kwp   NUMERIC(10,3) CHECK (solar_capacity_kwp IS NULL OR solar_capacity_kwp >= 0),
  estimated            BOOLEAN NOT NULL DEFAULT FALSE,
  notes                TEXT NOT NULL DEFAULT '',
  previous_reading     NUMERIC(14,3) CHECK (previous_reading IS NULL OR previous_reading >= 0),
  current_reading      NUMERIC(14,3) CHECK (current_reading IS NULL OR current_reading >= 0),
  informed_consumption NUMERIC(14,3) CHECK (informed_consumption IS NULL OR informed_consumption >= 0),
  created_by           TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_by           TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, kind, competence)
);
ALTER TABLE utility_readings ADD COLUMN IF NOT EXISTS previous_reading NUMERIC(14,3);
ALTER TABLE utility_readings ADD COLUMN IF NOT EXISTS current_reading NUMERIC(14,3);
ALTER TABLE utility_readings ADD COLUMN IF NOT EXISTS informed_consumption NUMERIC(14,3);
CREATE INDEX IF NOT EXISTS utility_readings_company
  ON utility_readings (company_id, competence DESC, kind);

-- Fatura/comprovante do lançamento de energia/água: bytes no banco, sem URL
-- pública; só administrador da mesma empresa lista, abre, anexa e exclui.
CREATE TABLE IF NOT EXISTS utility_attachments (
  id         TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  reading_id TEXT NOT NULL REFERENCES utility_readings(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL DEFAULT 'fatura'
             CHECK (kind IN ('fatura','comprovante','foto','outro')),
  filename   TEXT NOT NULL DEFAULT '',
  mime       TEXT NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp','application/pdf')),
  data       BYTEA NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 3145728),
  sha256     TEXT NOT NULL DEFAULT '',
  source_ref TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS utility_attachments_reading
  ON utility_attachments (company_id, reading_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS utility_attachments_hash
  ON utility_attachments (reading_id, sha256) WHERE sha256 <> '';
CREATE UNIQUE INDEX IF NOT EXISTS utility_attachments_ref
  ON utility_attachments (reading_id, source_ref) WHERE source_ref <> '';

-- Consumo da equipe (v2.67.0, pedido do Elvis em 27/12/2026): o que cada
-- funcionário pegou para consumo, lançado na hora por Roni/Fabrício (e pelos
-- administradores) numa tela própria e simples. Guarda SÓ a quantidade —
-- sem valor nenhum (decisão expressa do Elvis). Nome do funcionário e do
-- produto ficam copiados na linha (denormalizados) para o histórico não
-- mudar se o cadastro for renomeado depois. No pagamento dos freelancers,
-- o Elvis soma o consumo por pessoa no período (tela de totais, só admin).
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

-- Baixa do consumo da equipe (v2.70.0, pedido do Elvis em 27/12/2026):
-- depois que o pagamento dos funcionários é feito, o administrador dá a
-- baixa: tudo que está em aberto é encerrado de uma vez (as telas atuais
-- voltam a zero, senão o funcionário fica "sempre devendo") e fica
-- guardado no histórico de baixas, com os totais por funcionário do
-- momento da baixa, para consultar quando precisar. Lançamento baixado
-- carrega o settlement_id da baixa; em aberto é settlement_id NULL.
ALTER TABLE staff_consumption ADD COLUMN IF NOT EXISTS settlement_id TEXT;
CREATE TABLE IF NOT EXISTS staff_consumption_settlements (
  id                 TEXT PRIMARY KEY,
  company_id         TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  settled_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  settled_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  settled_by_name    TEXT NOT NULL DEFAULT '',
  period_start       DATE,
  period_end         DATE,
  entries_count      INTEGER NOT NULL DEFAULT 0,
  totals             JSONB NOT NULL DEFAULT '[]',
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS staff_consumption_settlements_company_day
  ON staff_consumption_settlements (company_id, settled_at DESC);
CREATE INDEX IF NOT EXISTS staff_consumption_settlement
  ON staff_consumption (company_id, settlement_id);

-- Histórico de compras (v2.75.0, pedido do Elvis em 29/12/2026): TODA compra
-- realizada organizada num lugar só, dentro da área Compras — data,
-- fornecedor, valor total e os itens linha a linha. Antes as compras viviam
-- espalhadas entre o Financeiro (financial_entries, itens só em texto livre)
-- e as entradas de estoque (stock_moves), e relatório de gasto perdia compra.
-- Registrar uma compra nova grava histórico + conta no Financeiro
-- (financial_entry_id) + estoque/preços das linhas vinculadas, numa
-- transação só (server/compras-historico.js). Total e preços podem ser NULL:
-- dado que falta é pendência visível ("sem total"/"sem preço"), nunca zero.
-- source_ref único por empresa: relançar a mesma compra não duplica.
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

`;

function createPool(connectionString, { max = 10 } = {}) {
  if (!connectionString) throw new Error('Defina DATABASE_URL (string de conexão do Postgres na nuvem)');
  const local = /localhost|127\.0\.0\.1/.test(connectionString);
  const ssl = process.env.DATABASE_SSL === 'false' || local ? false : { rejectUnauthorized: false };
  return new Pool({ connectionString, ssl, max });
}

async function migrate(pool) {
  await pool.query(SCHEMA);
  // Separação PF x PJ: as contas atuais são da loja (PJ), exceto a do Fabrício
  // (R$ 50), que Elvis ainda não classificou: fica como Duvidoso até ele decidir.
  // Uma vez só: se ele reclassificar depois, a escolha dele não é desfeita.
  const { rows: feita } = await pool.query(
    "SELECT 1 FROM app_migrations WHERE name = 'titularidade-fabricio-duvidoso'"
  );
  if (!feita.length) {
    await pool.query(
      `UPDATE financial_entries SET owner = 'duvidoso', updated_at = now()
        WHERE owner = 'pj' AND amount = 50
          AND (counterpart ILIKE '%fabr%' OR description ILIKE '%fabr%')`
    );
    await pool.query(
      "INSERT INTO app_migrations (name) VALUES ('titularidade-fabricio-duvidoso') ON CONFLICT DO NOTHING"
    );
  }
  // Empresa 002 (Caldos Caldin Carandá): criação única e isolada da Brilhante,
  // com Gustavo, Elvis e Anney administradores. Sem a empresa 1 no banco
  // (ex.: instalação nova/teste), nada é criado.
  await seedCarandaCompany(pool);
  await seedCarandaCatalog(pool);
  // Produtos do cardápio iFood nas fichas técnicas das duas empresas, com
  // embalagem por porção no CMV (migração única, sem apagar ficha existente).
  await seedCardapioFichas(pool);
  await seedCaldo1L(pool);
  await seedSobaVariacoes(pool);
  await seedFamiliasTamanhos(pool);
  await seedFichasIniciais(pool);
  await seedCustosElvis2412(pool);
  await seedVersiculos(pool);
  // Histórico de compras (v2.75.0): backfill único e idempotente — transforma
  // as compras que já existiam (contas de mercadoria do Financeiro e compras
  // pagas registradas no estoque) em purchases/purchase_items, sem apagar nem
  // alterar financeiro/estoque. A guarda em app_migrations faz rodar uma vez
  // só; a função em si também é idempotente (source_ref determinístico).
  const { rows: bfFeito } = await pool.query(
    "SELECT 1 FROM app_migrations WHERE name = 'historico-compras-backfill-v1'"
  );
  if (!bfFeito.length) {
    const { backfillPurchases } = require('./compras-historico');
    await backfillPurchases(pool);
    await pool.query(
      "INSERT INTO app_migrations (name) VALUES ('historico-compras-backfill-v1') ON CONFLICT DO NOTHING"
    );
  }
}

module.exports = { createPool, migrate };
