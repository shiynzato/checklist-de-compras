'use strict';

const crypto = require('crypto');
const path = require('path');
const express = require('express');
const { hashPassword, verifyPassword, newToken, tokenHash } = require('./auth');
const {
  SECTORS,
  SECTOR_KEYS,
  KINDS,
  PURCHASE_CATEGORIES,
  PURCHASE_CAT_KEYS,
  FREQUENCIES,
  ALL_DAYS,
  dayBit,
  daysToMask,
  maskToDays,
} = require('./constants');
const { TEMPLATE } = require('./template');
const { registerTaskRoutes, todayISO: todayBrasilia } = require('./tasks');
const { dayNumber } = require('./versiculos');
const { registerFormRoutes } = require('./questionarios');
const { registerIntegrationRoutes } = require('./integracoes');
const { registerNotaRoutes, createSupabaseStorage } = require('./notas');
const { CHANGELOG } = require('./changelog');
const { registerFichaRoutes } = require('./fichas');
const { registerMercadoRoutes } = require('./mercado');
const { registerProducaoRoutes } = require('./producao');
const { registerNoticeRoutes } = require('./avisos');
const { registerPresencaRoutes, readPhoto, cleanTime } = require('./presenca');
const { registerCamaraRoutes } = require('./camara');
const { registerFinanceiroRoutes, entryJson } = require('./financeiro');
const { registerFinanceiroAnexoRoutes } = require('./financeiro-anexos');
const { registerVendasRoutes } = require('./vendas');
const { registerFechamentoDiaRoutes } = require('./fechamento-dia');
const { registerConsumoEquipeRoutes } = require('./consumo-equipe');
const { registerComprasHistoricoRoutes } = require('./compras-historico');
const { registerVariacaoPrecosRoutes } = require('./variacao-precos');
const { registerEmbalagemRoutes } = require('./embalagem');
const { registerStockAuditRoutes } = require('./auditoria-estoque');
const { createMailer } = require('./mailer');
const { createWhatsAppSender } = require('./whatsapp');
const { registerSenhaRoutes, cleanEmail } = require('./senha');
const { registerOcorrenciaRoutes } = require('./ocorrencias');
const { registerUtilidadeRoutes } = require('./utilidades');
const { UNITS } = require('./custos');
const { adjustStock, registerPurchase, parseNum } = require('./estoque');
const { parsePerms, cleanPerms, hasPerm } = require('./permissions');
const { version: APP_VERSION } = require('../package.json');

// Admin e supervisor veem tudo da empresa; supervisor não gerencia usuários nem registros
const SEES_ALL = ['admin', 'supervisor'];

const SESSION_DAYS = 30;

// Proteção contra tentativas repetidas de senha (por endereço + empresa + usuário)
const LOGIN_MAX_FAILURES = 8;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const loginFailures = new Map();
function loginBlocked(key) {
  const f = loginFailures.get(key);
  if (!f) return false;
  if (Date.now() > f.until) {
    loginFailures.delete(key);
    return false;
  }
  return f.count >= LOGIN_MAX_FAILURES;
}
function loginFailed(key) {
  const now = Date.now();
  const f = loginFailures.get(key);
  if (!f || now > f.until) loginFailures.set(key, { count: 1, until: now + LOGIN_WINDOW_MS });
  else f.count += 1;
}
const USERNAME_RE = /^[a-z0-9._-]{2,30}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const newId = () => crypto.randomUUID();

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function isValidDate(s) {
  return DATE_RE.test(String(s || '')) && !Number.isNaN(new Date(`${s}T12:00:00`).getTime());
}

// CNPJ da empresa: guarda só os 14 dígitos; vazio significa ainda não
// cadastrado. Valida os dígitos verificadores para não gravar número errado.
function cleanCnpj(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length !== 14 || /^(\d)\1{13}$/.test(digits)) {
    throw httpError(400, 'CNPJ inválido: confira os 14 números');
  }
  const check = (length) => {
    let sum = 0;
    let weight = length - 7;
    for (let i = 0; i < length; i++) {
      sum += Number(digits[i]) * weight--;
      if (weight < 2) weight = 9;
    }
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  if (check(12) !== Number(digits[12]) || check(13) !== Number(digits[13])) {
    throw httpError(400, 'CNPJ inválido: confira os números digitados');
  }
  return digits;
}

function formatCnpj(value) {
  const d = String(value || '').replace(/\D/g, '');
  return d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : '';
}

// "Hoje" no fuso de Brasília (o servidor na nuvem roda em UTC)
function todayISO() {
  return todayBrasilia();
}

function parseSectors(text) {
  return String(text || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => SECTOR_KEYS.includes(s));
}

function publicUser(u) {
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    role: u.role,
    companyId: u.company_id ?? u.companyId ?? null,
    companyName: u.company_name ?? u.companyName ?? null,
    companySlug: u.company_slug ?? u.companySlug ?? null,
    companyCnpj: u.company_cnpj ?? u.companyCnpj ?? '',
    companyCnpjFormatado: formatCnpj(u.company_cnpj ?? u.companyCnpj ?? ''),
    sectors: Array.isArray(u.sectors) ? u.sectors : parseSectors(u.sectors),
    canBuy: u.role === 'admin' || !!(u.can_buy ?? u.canBuy),
    perms: Array.isArray(u.perms) ? u.perms : parsePerms(u.perms),
    email: u.email || '',
    mustChangePassword: !!(u.must_change_password ?? u.mustChangePassword),
  };
}

// Cria o modelo padrão dentro de uma empresa (usa uma transação do cliente)
async function insertTemplate(client, companyId) {
  let order = 0;
  for (const it of TEMPLATE) {
    await client.query(
      `INSERT INTO items (id, company_id, sector, group_name, kind, name, minimum, days, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [newId(), companyId, it.sector, it.group, it.kind, it.name, it.minimum, ALL_DAYS, order++]
    );
  }
}

// Monta o filtro de quais itens o usuário enxerga:
// admin vê tudo; demais veem os itens do(s) setor(es) dele + os itens personalizados para ele.
function visibility(user, params, alias = 'i') {
  if (SEES_ALL.includes(user.role)) return 'TRUE';
  params.push(user.id);
  const pUser = params.length;
  params.push(user.sectors);
  const pSectors = params.length;
  return `(${alias}.assigned_user_id = $${pUser} OR (${alias}.assigned_user_id IS NULL AND ${alias}.sector = ANY($${pSectors}::text[])))`;
}

function createApp({ pool, mailer = createMailer(), whatsapp = createWhatsAppSender(), storage = createSupabaseStorage() }) {
  const app = express();
  // Foto comprimida no celular pode chegar a ~400 KB em base64; o limite precisa cobrir isso
  app.set('trust proxy', 1); // o Render fica na frente do app: o endereço real vem no cabeçalho do proxy
  // Ocorrência pode trazer até 4 fotos comprimidas; limite maior só nessas rotas
  app.use(['/api/ocorrencias', '/api/v1/ocorrencias'], express.json({ limit: '3mb' }));
  // Anexo do Financeiro (foto comprimida ou PDF de até 3 MB em base64)
  app.use(['/api/admin/financeiro', '/api/v1/financeiro', '/api/admin/utilidades', '/api/v1/utilidades'], express.json({ limit: '5mb' }));
  // Notas de compra: foto reduzida no celular (até ~1,5 MB em base64)
  app.use(['/api/notas'], express.json({ limit: '3mb' }));
  app.use(express.json({ limit: '600kb' }));
  app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));

  // ---------- helpers de auth / log ----------
  async function auth(req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) throw httpError(401, 'Não autenticado');
    const { rows } = await pool.query(
      `SELECT u.id, u.company_id, u.username, u.name, u.role, u.sectors, u.can_buy, u.active, u.perms, u.email,
              u.must_change_password, c.name AS company_name, c.slug AS company_slug, c.cnpj AS company_cnpj, c.active AS company_active
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         LEFT JOIN companies c ON c.id = u.company_id
        WHERE s.token_hash = $1 AND s.expires_at > now()`,
      [tokenHash(token)]
    );
    const r = rows[0];
    if (!r || !r.active || (r.company_id && !r.company_active)) {
      throw httpError(401, 'Sessão expirada. Entre novamente.');
    }
    req.user = {
      id: r.id,
      companyId: r.company_id,
      username: r.username,
      name: r.name,
      role: r.role,
      sectors: parseSectors(r.sectors),
      canBuy: r.role === 'admin' || !!r.can_buy,
      perms: parsePerms(r.perms),
      email: r.email || '',
      mustChangePassword: !!r.must_change_password,
      companyName: r.company_name,
      companySlug: r.company_slug,
      companyCnpj: r.company_cnpj || '',
      token,
    };
    // Senha provisória: só libera ver a própria conta, trocar a senha e sair.
    // Todo o resto (checklist, financeiro, usuários, relatórios) fica bloqueado
    // até a pessoa criar a senha dela.
    if (req.user.mustChangePassword && !['/api/me', '/api/me/password', '/api/logout'].includes(req.path)) {
      throw httpError(403, 'Troque a senha provisória para continuar');
    }
    next();
  }

  const requireRole = (...roles) => (req, res, next) =>
    roles.includes(req.user.role) ? next() : next(httpError(403, 'Sem permissão para esta ação'));

  // Permissão específica (admin tem todas; supervisor só as que o administrador liberou)
  const requirePerm = (key) => (req, res, next) =>
    hasPerm(req.user, key) ? next() : next(httpError(403, 'Sem permissão para esta ação'));

  const requireCompany = (req) => {
    if (!req.user.companyId) throw httpError(403, 'Esta área é só para empresas');
  };

  async function audit(user, action, detail = '') {
    await pool.query(
      `INSERT INTO audit_log (company_id, user_id, username, action, detail) VALUES ($1,$2,$3,$4,$5)`,
      [user.companyId ?? null, user.id ?? null, user.username ?? null, action, String(detail).slice(0, 500)]
    );
  }

  // ---------- saúde / sessão ----------
  app.get('/api/health', (req, res) => res.json({ ok: true }));

  // Lista pública para a tela de entrada: só nome e código das empresas ativas
  app.get('/api/companies', async (req, res) => {
    const { rows } = await pool.query('SELECT name, slug FROM companies WHERE active ORDER BY name');
    // passwordRecovery: a tela de entrada só oferece "Esqueci minha senha" com
    // envio de e-mail configurado no servidor; sem isso, avisa honestamente.
    // whatsappRecovery: idem para o código de recuperação por WhatsApp.
    res.json({
      companies: rows,
      version: APP_VERSION,
      passwordRecovery: !!mailer.configured,
      whatsappRecovery: !!whatsapp.configured,
    });
  });

  app.post('/api/login', async (req, res) => {
    const company = String(req.body.company || '').trim().toLowerCase();
    const username = String(req.body.username || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (!username || !password) throw httpError(400, 'Informe usuário e senha');
    const key = `${req.ip}|${company}|${username}`;
    if (loginBlocked(key)) {
      throw httpError(429, 'Muitas tentativas de entrada. Aguarde 15 minutos e tente de novo.');
    }

    const { rows } = await pool.query(
      `SELECT u.*, c.active AS company_active, c.name AS company_name, c.slug AS company_slug, c.cnpj AS company_cnpj
         FROM users u
         LEFT JOIN companies c ON c.id = u.company_id
        WHERE u.username = $1${company ? ' AND c.slug = $2' : ''}`,
      company ? [username, company] : [username]
    );
    // Sem empresa escolhida (ex.: a lista de empresas não carregou na tela e ficou
    // "Administrador da plataforma" selecionado), o usuário da loja entra direto na
    // empresa dele: vale a senha conferida e precisa haver um único cadastro válido.
    // Se a senha for do administrador da plataforma, ele continua entrando na plataforma.
    let u = null;
    if (company) {
      const r = rows[0];
      if (r && verifyPassword(password, r.password_hash) && r.active && (!r.company_id || r.company_active)) u = r;
    } else {
      const valid = rows.filter(
        (r) => r.active && (!r.company_id || r.company_active) && verifyPassword(password, r.password_hash)
      );
      const platform = valid.filter((r) => !r.company_id);
      const companyUsers = valid.filter((r) => r.company_id);
      if (platform.length === 1) u = platform[0];
      else if (!platform.length && companyUsers.length === 1) u = companyUsers[0];
    }
    if (!u) {
      loginFailed(key);
      throw httpError(401, 'Empresa, usuário ou senha inválidos');
    }
    loginFailures.delete(key);

    await pool.query('DELETE FROM sessions WHERE expires_at < now()');
    const token = newToken();
    await pool.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1,$2,$3)', [
      tokenHash(token),
      u.id,
      new Date(Date.now() + SESSION_DAYS * 864e5),
    ]);
    const user = publicUser({ ...u, company_name: u.company_name });
    await audit({ id: u.id, companyId: u.company_id, username: u.username }, 'login');
    res.json({ token, user });
  });

  app.post('/api/logout', auth, async (req, res) => {
    await pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(req.user.token)]);
    await audit(req.user, 'logout');
    res.json({ ok: true });
  });

  app.get('/api/me', auth, (req, res) => {
    res.json({ user: publicUser({ ...req.user, companyId: req.user.companyId }) });
  });

  app.post('/api/me/password', auth, async (req, res) => {
    const current = String(req.body.current || '');
    const next = String(req.body.new || '');
    if (next.length < 6) throw httpError(400, 'A nova senha precisa ter pelo menos 6 caracteres');
    const { rows } = await pool.query('SELECT password_hash, must_change_password FROM users WHERE id = $1', [req.user.id]);
    // Administrador já logado troca a própria senha sem digitar a antiga
    // (pedido do Elvis: admin dentro do sistema nunca fica trancado fora).
    // Funcionário/supervisor continuam confirmando com a senha atual.
    const adminSemAntiga = ['admin', 'superadmin'].includes(req.user.role) && !current;
    if (!adminSemAntiga && !verifyPassword(current, rows[0].password_hash)) throw httpError(400, 'Senha atual incorreta');
    if (rows[0].must_change_password && next === current) {
      throw httpError(400, 'Crie uma senha diferente da provisória');
    }
    await pool.query(
      'UPDATE users SET password_hash = $1, must_change_password = FALSE WHERE id = $2',
      [hashPassword(next), req.user.id]
    );
    // Outras sessões abertas com a senha antiga são encerradas; esta continua.
    await pool.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [req.user.id, tokenHash(req.user.token)]);
    await pool.query('UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [req.user.id]);
    await audit(req.user, 'senha_alterada', adminSemAntiga ? 'Administrador trocou a própria senha sem digitar a antiga' : '');
    res.json({ ok: true });
  });

  // ---------- checklist do dia ----------
  app.get('/api/checklist', auth, async (req, res) => {
    requireCompany(req);
    const date = isValidDate(req.query.date) ? req.query.date : todayISO();
    const sector = req.query.sector ? String(req.query.sector) : null;
    if (sector && !SECTOR_KEYS.includes(sector)) throw httpError(400, 'Setor inválido');

    const params = [req.user.companyId, date];
    const vis = visibility(req.user, params);
    params.push(sector);
    const sectorSql = `($${params.length}::text IS NULL OR i.sector = $${params.length})`;

    // Só aparece o que é devido nesta data: diário sempre; semanal nos dias escolhidos; mensal no dia do mês
    const dom = Number(date.slice(8, 10));
    const lastDom = new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0).getDate();
    params.push(dayBit(date), dom, lastDom);
    const pDow = params.length - 2;
    const pDom = params.length - 1;
    const pLast = params.length;
    const dueSql = `(i.frequency = 'diaria'
      OR (i.frequency = 'semanal' AND (i.days & $${pDow}::int) <> 0)
      OR (i.frequency = 'mensal' AND (i.month_day = $${pDom}::int OR (i.month_day > $${pLast}::int AND $${pDom}::int = $${pLast}::int))))`;

    const { rows } = await pool.query(
      `SELECT i.id, i.sector, i.group_name, i.kind, i.name, i.minimum,
              (i.assigned_user_id IS NOT NULL) AS personal,
              c.id AS check_id, c.status, c.qty, c.note, c.checked_at, c.bought, c.confirmed_at, u.name AS checked_by_name
         FROM items i
         LEFT JOIN checks c ON c.item_id = i.id AND c.check_date = $2
         LEFT JOIN users u ON u.id = c.checked_by
        WHERE i.company_id = $1 AND i.active
          AND ${vis} AND ${sectorSql} AND ${dueSql}
        ORDER BY i.sector, i.sort_order, i.name`,
      params
    );

    res.json({
      date,
      sectors: SEES_ALL.includes(req.user.role) ? SECTORS : SECTORS.filter((s) => req.user.sectors.includes(s.key)),
      items: rows.map((r) => ({
        id: r.id,
        sector: r.sector,
        group: r.group_name,
        kind: r.kind,
        name: r.name,
        minimum: r.minimum,
        personal: r.personal,
        status: r.status,
        checkId: r.check_id,
        qty: r.qty,
        note: r.note,
        checkedBy: r.checked_by_name,
        checkedAt: r.checked_at,
        bought: r.bought,
        confirmed: !!r.confirmed_at,
      })),
    });
  });

  // Marca TEM / COMPRAR (ou FEITO para tarefas). status = null limpa a marcação.
  app.put('/api/checks', auth, async (req, res) => {
    requireCompany(req);
    const { itemId, date, status = null } = req.body;
    const qty = String(req.body.qty || '').slice(0, 80);
    const note = String(req.body.note || '').slice(0, 300);
    if (!isValidDate(date)) throw httpError(400, 'Data inválida');
    if (status !== null && !['tem', 'comprar'].includes(status)) throw httpError(400, 'Status inválido');

    const params = [itemId, req.user.companyId];
    const vis = visibility(req.user, params);
    const { rows } = await pool.query(
      `SELECT i.id, i.name, i.kind FROM items i
        WHERE i.id = $1 AND i.company_id = $2 AND i.active AND ${vis}`,
      params
    );
    const item = rows[0];
    if (!item) throw httpError(404, 'Item não encontrado para este usuário');
    if (item.kind === 'tarefa' && status === 'comprar') throw httpError(400, 'Tarefa não gera compra');

    // Pedido já enviado ao supervisor (e ainda não comprado) não pode ser alterado pelo checklist
    const { rows: sent } = await pool.query(
      'SELECT 1 FROM checks WHERE item_id = $1 AND check_date = $2 AND confirmed_at IS NOT NULL AND NOT bought',
      [itemId, date]
    );
    if (sent[0]) {
      throw httpError(409, 'Este item já foi enviado ao supervisor e ainda não foi comprado. Aguarde a compra ou marque em outro dia.');
    }

    if (status === null) {
      await pool.query('DELETE FROM checks WHERE item_id = $1 AND check_date = $2', [itemId, date]);
      await audit(req.user, 'desmarcou', `${item.name} (${date})`);
      return res.json({ ok: true });
    }

    await pool.query(
      `INSERT INTO checks (id, company_id, item_id, check_date, status, qty, note, checked_by, checked_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now())
       ON CONFLICT (item_id, check_date) DO UPDATE SET
         bought     = FALSE, -- uma nova marcação é um novo pedido, ainda não comprado
         bought_by  = NULL,
         bought_at  = NULL,
         status     = EXCLUDED.status,
         qty        = EXCLUDED.qty,
         note       = EXCLUDED.note,
         checked_by = EXCLUDED.checked_by,
         checked_at = now(),
         confirmed_at = NULL, -- qualquer alteração precisa ser confirmada de novo
         confirmed_by = NULL,
         sent_at      = NULL`,
      [newId(), req.user.companyId, itemId, date, status, qty, note, req.user.id]
    );
    const label = status === 'tem' ? (item.kind === 'tarefa' ? 'feito' : 'tem') : 'comprar';
    await audit(req.user, 'marcou', `${item.name} → ${label}${qty ? ` (${qty})` : ''} em ${date}`);
    res.json({ ok: true });
  });

  // ---------- pedido de compras ----------
  // Lista = último registro de cada item que está "comprar" e ainda não foi comprado.
  app.get('/api/purchases', auth, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      `SELECT x.* FROM (
         SELECT DISTINCT ON (c.item_id)
                c.id AS check_id, c.item_id, c.check_date, c.status, c.qty, c.note,
                c.checked_at, c.bought, c.sent_at, c.confirmed_at, i.name, i.group_name, i.sector, i.category, i.minimum, i.active,
                u.name AS requested_by
           FROM checks c
           JOIN items i ON i.id = c.item_id
           LEFT JOIN users u ON u.id = c.checked_by
          WHERE c.company_id = $1
          ORDER BY c.item_id, c.check_date DESC, c.checked_at DESC
       ) x
        WHERE x.status = 'comprar' AND NOT x.bought AND x.active AND x.confirmed_at IS NOT NULL
        ORDER BY x.sector, x.group_name, x.name`,
      [req.user.companyId]
    );
    res.json({ purchases: rows.map(purchaseRow), categories: PURCHASE_CATEGORIES });
  });

  // Descartar: o pedido é cancelado (não será comprado). Some da lista e o checklist volta limpo para o item.
  app.delete('/api/purchases/:checkId', auth, async (req, res) => {
    requireCompany(req);
    if (!req.user.canBuy) throw httpError(403, 'Você não tem permissão para descartar pedidos');
    const { rows } = await pool.query(
      `DELETE FROM checks c USING items i
        WHERE c.item_id = i.id AND c.id = $1 AND c.company_id = $2 AND c.status = 'comprar' AND NOT c.bought
        RETURNING i.name`,
      [req.params.checkId, req.user.companyId]
    );
    if (!rows[0]) throw httpError(404, 'Pedido não encontrado');
    await audit(req.user, 'pedido_descartado', rows[0].name);
    res.json({ ok: true });
  });

  // Comprados recentes (últimos 7 dias): ficam aqui até a pessoa desfazer, para não confundir o próximo pedido
  app.get('/api/purchases/bought', auth, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      `SELECT x.* FROM (
         SELECT DISTINCT ON (c.item_id)
                c.id AS check_id, c.item_id, c.check_date, c.status, c.qty, c.note, c.bought, c.bought_at,
                c.checked_at, i.name, i.group_name, i.sector, i.category, i.active,
                u.name AS requested_by, bu.name AS bought_by_name
           FROM checks c
           JOIN items i ON i.id = c.item_id
           LEFT JOIN users u ON u.id = c.checked_by
           LEFT JOIN users bu ON bu.id = c.bought_by
          WHERE c.company_id = $1
          ORDER BY c.item_id, c.check_date DESC, c.checked_at DESC
       ) x
        WHERE x.status = 'comprar' AND x.bought AND x.bought_at >= now() - interval '7 days'
        ORDER BY x.bought_at DESC`,
      [req.user.companyId]
    );
    res.json({
      bought: rows.map((r) => ({
        ...purchaseRow(r),
        boughtAt: r.bought_at,
        boughtBy: r.bought_by_name || null,
      })),
    });
  });

  const purchaseRow = (r) => ({
    checkId: r.check_id,
    itemId: r.item_id,
    sector: r.sector,
    category: r.category || 'mercado',
    group: r.group_name,
    name: r.name,
    minimum: r.minimum,
    qty: r.qty,
    note: r.note,
    date: r.check_date,
    requestedBy: r.requested_by,
    requestedAt: r.checked_at,
    sentAt: r.sent_at,
  });

  // ---------- solicitação: rascunho até o funcionário confirmar ----------
  // Rascunho = itens marcados "Comprar" por mim e ainda não confirmados
  app.get('/api/requests/draft', auth, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      `SELECT c.id AS check_id, c.check_date, c.qty, c.note, i.name, i.sector
         FROM checks c JOIN items i ON i.id = c.item_id
        WHERE c.company_id = $1 AND c.checked_by = $2 AND c.status = 'comprar'
          AND c.confirmed_at IS NULL AND NOT c.bought AND i.active
        ORDER BY c.check_date, i.sector, i.name`,
      [req.user.companyId, req.user.id]
    );
    res.json({
      drafts: rows.map((r) => ({
        checkId: r.check_id, date: r.check_date, qty: r.qty, note: r.note, name: r.name, sector: r.sector,
      })),
    });
  });

  // Confirmação: envia ao supervisor tudo o que eu marquei como "Comprar" e ainda não foi confirmado
  app.post('/api/requests/confirm', auth, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      `UPDATE checks SET confirmed_at = now(), confirmed_by = $2
        WHERE company_id = $1 AND checked_by = $2 AND status = 'comprar'
          AND confirmed_at IS NULL AND NOT bought
        RETURNING id`,
      [req.user.companyId, req.user.id]
    );
    if (!rows.length) throw httpError(400, 'Não há solicitações para confirmar');
    await audit(req.user, 'solicitacao_confirmada', `${rows.length} item(ns)`);
    res.json({ ok: true, count: rows.length });
  });

  // Retorno para o setor que pediu: o que já foi comprado e o que ficou pendente (últimos dias)
  app.get('/api/requests/feedback', auth, async (req, res) => {
    requireCompany(req);
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 7, 1), 60);
    const start = new Date(`${todayBrasilia()}T00:00:00Z`);
    start.setUTCDate(start.getUTCDate() - days);
    const params = [req.user.companyId, start.toISOString().slice(0, 10)];
    let sectorSql = 'TRUE';
    if (!SEES_ALL.includes(req.user.role)) {
      params.push(req.user.sectors);
      sectorSql = `i.sector = ANY($${params.length}::text[])`;
    }
    const { rows } = await pool.query(
      `SELECT c.id AS check_id, c.check_date, c.qty, c.note, c.confirmed_at, c.bought, c.bought_at, i.name, i.sector, bu.name AS bought_by
         FROM checks c
         JOIN items i ON i.id = c.item_id
         LEFT JOIN users bu ON bu.id = c.bought_by
        WHERE c.company_id = $1 AND c.status = 'comprar' AND c.confirmed_at IS NOT NULL
          AND c.check_date >= $2::date AND i.active AND ${sectorSql}
        ORDER BY c.confirmed_at DESC`,
      params
    );
    const map = (r) => ({
      checkId: r.check_id,
      name: r.name,
      sector: r.sector,
      qty: r.qty,
      note: r.note,
      date: r.check_date,
      boughtAt: r.bought_at,
      boughtBy: r.bought_by,
    });
    res.json({
      days,
      bought: rows.filter((r) => r.bought).map(map),
      pending: rows.filter((r) => !r.bought).map(map),
    });
  });

  // Confirma o envio da lista (o botão abre o WhatsApp; aqui fica o registro)
  app.post('/api/purchases/send', auth, async (req, res) => {
    requireCompany(req);
    if (!req.user.canBuy) throw httpError(403, 'Você não tem permissão para enviar pedidos de compra');
    const { rows } = await pool.query(
      `SELECT x.check_id FROM (
         SELECT DISTINCT ON (c.item_id) c.id AS check_id, c.status, c.bought, c.confirmed_at, i.active
           FROM checks c JOIN items i ON i.id = c.item_id
          WHERE c.company_id = $1
          ORDER BY c.item_id, c.check_date DESC, c.checked_at DESC
       ) x WHERE x.status = 'comprar' AND NOT x.bought AND x.active AND x.confirmed_at IS NOT NULL`,
      [req.user.companyId]
    );
    if (!rows.length) throw httpError(400, 'Não há itens para enviar');
    await pool.query('UPDATE checks SET sent_at = now() WHERE id = ANY($1::text[])', [rows.map((r) => r.check_id)]);
    await audit(req.user, 'pedido_enviado', `${rows.length} item(ns)`);
    res.json({ ok: true, count: rows.length });
  });

  // ---------- edição da lista de compras (v2.71.0) ----------
  // Modo "✏️ Editar" da tela Compras: separar por tipo, excluir e incluir.
  // Quem edita é quem cuida das compras (mesma permissão de dar baixa/descartar:
  // canBuy). Excluir da lista reusa o DELETE /api/purchases/:checkId acima
  // (descartar: sai da lista sem marcar como comprado e sem apagar o item).

  // Catálogo para o modo Editar: itens ativos de estoque da empresa (tarefa não
  // gera compra), os tipos (group_name) já usados no cadastro e as unidades.
  app.get('/api/purchases/catalogo', auth, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      `SELECT id, name, unit, group_name, sector FROM items
        WHERE company_id = $1 AND active AND kind = 'estoque'
        ORDER BY lower(name)`,
      [req.user.companyId]
    );
    const groups = [...new Set(rows.map((r) => String(r.group_name || '').trim()).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }));
    res.json({
      items: rows.map((r) => ({
        id: r.id, name: r.name, unit: r.unit || 'unidade', group: r.group_name || '', sector: r.sector,
      })),
      groups,
      units: UNITS,
      sectors: SECTORS,
    });
  });

  // Inclui o item na lista de compras de hoje JÁ confirmado: é a lista de quem
  // compra, então o item entra direto (o PUT /api/checks criaria só um rascunho
  // do checklist, que não aparece na lista). Mesmo upsert do PUT /api/checks,
  // com confirmed_at preenchido e a baixa desfeita (incluir de novo = novo pedido).
  async function includeInPurchases(req, item, qty, note) {
    const { rows } = await pool.query(
      `INSERT INTO checks (id, company_id, item_id, check_date, status, qty, note, checked_by, checked_at, confirmed_at, confirmed_by)
       VALUES ($1,$2,$3,$4,'comprar',$5,$6,$7,now(),now(),$7)
       ON CONFLICT (item_id, check_date) DO UPDATE SET
         bought       = FALSE,
         bought_by    = NULL,
         bought_at    = NULL,
         status       = 'comprar',
         qty          = EXCLUDED.qty,
         note         = EXCLUDED.note,
         checked_by   = EXCLUDED.checked_by,
         checked_at   = now(),
         confirmed_at = now(),
         confirmed_by = EXCLUDED.confirmed_by,
         sent_at      = NULL
       RETURNING id`,
      [newId(), req.user.companyId, item.id, todayBrasilia(), qty, note, req.user.id]
    );
    return rows[0].id;
  }

  app.post('/api/purchases/incluir', auth, async (req, res) => {
    requireCompany(req);
    if (!req.user.canBuy) throw httpError(403, 'Você não tem permissão para editar a lista de compras');
    const qty = String(req.body.qty || '').slice(0, 80);
    const note = String(req.body.note || '').slice(0, 300);
    const { rows } = await pool.query(
      'SELECT id, name, kind FROM items WHERE id = $1 AND company_id = $2 AND active',
      [req.body.itemId, req.user.companyId]
    );
    const item = rows[0];
    if (!item) throw httpError(404, 'Item não encontrado');
    if (item.kind === 'tarefa') throw httpError(400, 'Tarefa não gera compra');
    const checkId = await includeInPurchases(req, item, qty, note);
    await audit(req.user, 'pedido_incluido', item.name);
    res.status(201).json({ ok: true, checkId });
  });

  // Troca o tipo (group_name) do item: persiste no cadastro do item, então a
  // lista, o checklist e a tela Itens passam a mostrar o tipo novo.
  app.put('/api/purchases/item/:itemId/grupo', auth, async (req, res) => {
    requireCompany(req);
    if (!req.user.canBuy) throw httpError(403, 'Você não tem permissão para editar a lista de compras');
    const group = String(req.body.group || '').trim().slice(0, 100);
    const { rows } = await pool.query(
      'UPDATE items SET group_name = $1 WHERE id = $2 AND company_id = $3 RETURNING name',
      [group, req.params.itemId, req.user.companyId]
    );
    if (!rows[0]) throw httpError(404, 'Item não encontrado');
    await audit(req.user, 'item_tipo_alterado', `${rows[0].name} → ${group || 'Sem tipo'}`);
    res.json({ ok: true });
  });

  // Cria um item novo no cadastro (mesma validação e mesmo INSERT de
  // POST /api/admin/items, sem custo) e já o inclui na lista de compras.
  // Setor: o informado, se válido; senão Cozinha (o item pode ser ajustado
  // depois na tela Itens por quem tem a permissão de itens).
  app.post('/api/purchases/item', auth, async (req, res) => {
    requireCompany(req);
    if (!req.user.canBuy) throw httpError(403, 'Você não tem permissão para editar a lista de compras');
    const v = await validateItem(req.user.companyId, {
      sector: SECTOR_KEYS.includes(req.body.sector) ? req.body.sector : 'cozinha',
      kind: 'estoque',
      name: req.body.name,
      group: req.body.group,
      unit: req.body.unit,
      category: 'mercado',
      frequency: 'diaria',
      days: [],
    });
    const { rows } = await pool.query(
      `INSERT INTO items (id, company_id, sector, group_name, kind, name, minimum, days, assigned_user_id, sort_order, unit, cost, category, frequency, month_day, stock_qty, stock_min, cost_updated_at, cost_source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,
         COALESCE((SELECT MAX(sort_order) + 1 FROM items WHERE company_id = $2), 0), $10, COALESCE($11::numeric, 0), $12, $13, $14, COALESCE($15::numeric,0), COALESCE($16::numeric,0),
         CASE WHEN COALESCE($11::numeric,0) > 0 THEN now() END,
         CASE WHEN COALESCE($11::numeric,0) > 0 THEN 'ajuste manual' ELSE '' END)
       RETURNING id`,
      [newId(), req.user.companyId, v.sector, v.group, v.kind, v.name, v.minimum, v.days, v.assignedUserId, v.unit, null, v.category, v.frequency, v.monthDay, null, null]
    );
    const item = { id: rows[0].id, name: v.name };
    await audit(req.user, 'item_criado', v.name);
    const qty = String(req.body.qty || '').slice(0, 80);
    const note = String(req.body.note || '').slice(0, 300);
    const checkId = await includeInPurchases(req, item, qty, note);
    await audit(req.user, 'pedido_incluido', v.name);
    res.status(201).json({ id: item.id, checkId });
  });

  app.post('/api/purchases/:checkId', auth, async (req, res) => {
    requireCompany(req);
    if (!req.user.canBuy) throw httpError(403, 'Você não tem permissão para dar baixa nas compras');
    const bought = req.body.bought !== false;
    const { rows } = await pool.query(
      `SELECT i.name FROM checks c JOIN items i ON i.id = c.item_id
        WHERE c.id = $1 AND c.company_id = $2 AND c.status = 'comprar'`,
      [req.params.checkId, req.user.companyId]
    );
    if (!rows[0]) throw httpError(404, 'Pedido não encontrado');
    await pool.query(
      `UPDATE checks SET bought = $1,
                         bought_by = CASE WHEN $1 THEN $2::text ELSE NULL END,
                         bought_at = CASE WHEN $1 THEN now() ELSE NULL END
        WHERE id = $3`,
      [bought, req.user.id, req.params.checkId]
    );
    await audit(req.user, bought ? 'comprou' : 'desfez_compra', rows[0].name);
    res.json({ ok: true });
  });

  // ---------- administração da empresa ----------
  const itemRow = (r) => ({
    id: r.id,
    sector: r.sector,
    group: r.group_name,
    kind: r.kind,
    name: r.name,
    minimum: r.minimum,
    days: maskToDays(r.days),
    assignedUserId: r.assigned_user_id,
    assignedUserName: r.assigned_user_name,
    sortOrder: r.sort_order,
    active: r.active,
    unit: r.unit || 'unidade',
    cost: Number(r.cost || 0),
    marketCost: Number(r.market_cost || 0),
    marketCostSource: r.market_cost_source || '',
    custoEstimado: !(Number(r.cost) > 0) && Number(r.market_cost) > 0,
    category: r.category || 'mercado',
    frequency: r.frequency || 'diaria',
    monthDay: r.month_day || null,
    stockQty: Number(r.stock_qty || 0),
    stockMin: Number(r.stock_min || 0),
    belowMin: Number(r.stock_min || 0) > 0 && Number(r.stock_qty || 0) < Number(r.stock_min || 0),
    priceHistory: r.price_n ? {
      registros: r.price_n,
      menor: r.price_min == null ? null : Number(r.price_min),
      maior: r.price_max == null ? null : Number(r.price_max),
      ultimo: r.price_last == null ? null : Number(r.price_last),
      ultimaData: r.price_last_date || null,
      ultimoFornecedor: r.price_last_supplier || '',
      recentes: r.price_recent || [],
    } : null,
  });

  async function validateItem(companyId, body) {
    const sector = String(body.sector || '');
    const kind = String(body.kind || 'estoque');
    const name = String(body.name || '').trim().slice(0, 150);
    const group = String(body.group || '').trim().slice(0, 100);
    const minimum = String(body.minimum || '').trim().slice(0, 100);
    const days = Array.isArray(body.days) ? body.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [];
    const assignedUserId = body.assignedUserId || null;
    if (!SECTOR_KEYS.includes(sector)) throw httpError(400, 'Setor inválido');
    if (!KINDS.includes(kind)) throw httpError(400, 'Tipo inválido');
    if (!name) throw httpError(400, 'Informe o nome do item');
    const category = String(body.category || 'mercado');
    if (!PURCHASE_CAT_KEYS.includes(category)) throw httpError(400, 'Categoria inválida');
    const frequency = String(body.frequency || 'diaria');
    if (!FREQUENCIES.includes(frequency)) throw httpError(400, 'Frequência inválida');
    if (frequency === 'semanal' && !days.length) throw httpError(400, 'Escolha os dias da semana em que este item é conferido');
    const monthDay = frequency === 'mensal' ? Number(body.monthDay) : null;
    if (frequency === 'mensal' && !(Number.isInteger(monthDay) && monthDay >= 1 && monthDay <= 31)) {
      throw httpError(400, 'Informe o dia do mês (de 1 a 31)');
    }
    if (assignedUserId) {
      const { rows } = await pool.query(
        'SELECT 1 FROM users WHERE id = $1 AND company_id = $2 AND role IN (\'admin\',\'supervisor\',\'user\')',
        [assignedUserId, companyId]
      );
      if (!rows[0]) throw httpError(400, 'Funcionário inválido');
    }
    // Unidade de medida e custo por unidade (para calcular o CMV das fichas)
    const unit = body.unit ? String(body.unit) : 'unidade';
    const cost = body.cost === '' || body.cost == null ? 0 : Number(body.cost);
    if (!UNITS.includes(unit)) throw httpError(400, 'Unidade de medida inválida');
    if (!(cost >= 0) || cost > 999999) throw httpError(400, 'Custo inválido');
    // Sem dias da semana escolhidos, o item aparece todos os dias
    const stockQty = body.stockQty === '' || body.stockQty == null ? null : Number(body.stockQty);
    const stockMin = body.stockMin === '' || body.stockMin == null ? null : Number(body.stockMin);
    if ((stockQty != null && !(stockQty >= 0)) || (stockMin != null && !(stockMin >= 0))) throw httpError(400, 'Estoque inválido');
    return {
      sector, kind, name, group, minimum, days: days.length ? daysToMask(days) : ALL_DAYS,
      assignedUserId, unit, category, frequency, monthDay, cost: Math.round(cost * 10000) / 10000,
      stockQty, stockMin,
    };
  }

  app.get('/api/admin/items', auth, requirePerm('itens'), async (req, res) => {
    const { rows } = await pool.query(
      `SELECT i.*, u.name AS assigned_user_name,
              (SELECT COUNT(*)::int FROM price_history p WHERE p.item_id = i.id) AS price_n,
              (SELECT MIN(unit_price) FROM price_history p WHERE p.item_id = i.id) AS price_min,
              (SELECT MAX(unit_price) FROM price_history p WHERE p.item_id = i.id) AS price_max,
              (SELECT unit_price FROM price_history p WHERE p.item_id = i.id ORDER BY bought_on DESC, created_at DESC LIMIT 1) AS price_last,
              (SELECT bought_on FROM price_history p WHERE p.item_id = i.id ORDER BY bought_on DESC, created_at DESC LIMIT 1) AS price_last_date,
              (SELECT supplier FROM price_history p WHERE p.item_id = i.id ORDER BY bought_on DESC, created_at DESC LIMIT 1) AS price_last_supplier,
              (SELECT COALESCE(json_agg(x ORDER BY x.bought_on DESC, x.created_at DESC), '[]'::json) FROM (
                 SELECT bought_on, quantity, unit_price, supplier, created_at FROM price_history
                  WHERE item_id = i.id ORDER BY bought_on DESC, created_at DESC LIMIT 8) x) AS price_recent
         FROM items i LEFT JOIN users u ON u.id = i.assigned_user_id
        WHERE i.company_id = $1
        ORDER BY i.sector, i.sort_order, i.name`,
      [req.user.companyId]
    );
    // Custo dos itens só para quem tem a permissão de preços
    const precos = hasPerm(req.user, 'precos');
    res.json({
      items: rows.map((r) => {
        const o = itemRow(r);
        if (!precos) { delete o.cost; delete o.marketCost; delete o.marketCostSource; delete o.custoEstimado; delete o.priceHistory; }
        return o;
      }),
      sectors: SECTORS,
      categories: PURCHASE_CATEGORIES,
    });
  });

  app.post('/api/admin/items', auth, requirePerm('itens'), async (req, res) => {
    const v = await validateItem(req.user.companyId, req.body);
    const { rows } = await pool.query(
      `INSERT INTO items (id, company_id, sector, group_name, kind, name, minimum, days, assigned_user_id, sort_order, unit, cost, category, frequency, month_day, stock_qty, stock_min, cost_updated_at, cost_source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,
         COALESCE((SELECT MAX(sort_order) + 1 FROM items WHERE company_id = $2), 0), $10, COALESCE($11::numeric, 0), $12, $13, $14, COALESCE($15::numeric,0), COALESCE($16::numeric,0),
         CASE WHEN COALESCE($11::numeric,0) > 0 THEN now() END,
         CASE WHEN COALESCE($11::numeric,0) > 0 THEN 'ajuste manual' ELSE '' END)
       RETURNING id`,
      // Sem a permissão de preços, o custo não é gravado (fica 0 em item novo)
      [newId(), req.user.companyId, v.sector, v.group, v.kind, v.name, v.minimum, v.days, v.assignedUserId, v.unit, hasPerm(req.user, 'precos') ? v.cost : null, v.category, v.frequency, v.monthDay, v.stockQty, v.stockMin]
    );
    await audit(req.user, 'item_criado', v.name);
    res.status(201).json({ id: rows[0].id });
  });

  app.put('/api/admin/items/:id', auth, requirePerm('itens'), async (req, res) => {
    const v = await validateItem(req.user.companyId, req.body);
    const active = req.body.active !== false;
    const { rowCount } = await pool.query(
      `UPDATE items SET sector=$1, group_name=$2, kind=$3, name=$4, minimum=$5, days=$6,
                        assigned_user_id=$7, active=$8, unit=$11, cost=COALESCE($12::numeric, cost),
                        cost_updated_at=CASE WHEN $12::numeric IS NOT NULL AND $12::numeric <> cost THEN now() ELSE cost_updated_at END,
                        cost_source=CASE WHEN $12::numeric IS NOT NULL AND $12::numeric <> cost THEN 'ajuste manual' ELSE cost_source END,
                        category=$13,
                        frequency=$14, month_day=$15,
                        stock_qty=COALESCE($16::numeric, stock_qty), stock_min=COALESCE($17::numeric, stock_min)
        WHERE id=$9 AND company_id=$10`,
      // Sem a permissão de preços, o custo atual é mantido
      [v.sector, v.group, v.kind, v.name, v.minimum, v.days, v.assignedUserId, active, req.params.id, req.user.companyId, v.unit, hasPerm(req.user, 'precos') ? v.cost : null, v.category, v.frequency, v.monthDay, v.stockQty, v.stockMin]
    );
    if (!rowCount) throw httpError(404, 'Item não encontrado');
    await audit(req.user, active ? 'item_editado' : 'item_desativado', v.name);
    res.json({ ok: true });
  });


  // Ajuste rápido de estoque (+/− na lista de itens)
  app.post('/api/admin/items/:id/estoque', auth, requirePerm('itens'), async (req, res) => {
    const { rows } = await pool.query('SELECT name FROM items WHERE id = $1 AND company_id = $2', [req.params.id, req.user.companyId]);
    if (!rows[0]) throw httpError(404, 'Item não encontrado');
    const r = await adjustStock(pool, {
      companyId: req.user.companyId, actorId: req.user.id,
      body: { item: rows[0].name, delta: req.body.delta, estoque: req.body.estoque, estoqueMinimo: req.body.estoqueMinimo, motivo: req.body.motivo },
    });
    await audit(req.user, 'estoque_ajuste', `${r.nome}: ${r.variacao >= 0 ? '+' : ''}${r.variacao} → ${r.estoque} ${r.unidade}`);
    res.json({ ok: true, ...r });
  });

  // Registra compra pela tela: soma ao estoque, atualiza custo e guarda o preço
  app.post('/api/admin/items/:id/compra', auth, requirePerm('itens'), async (req, res) => {
    const { rows } = await pool.query('SELECT name FROM items WHERE id = $1 AND company_id = $2', [req.params.id, req.user.companyId]);
    if (!rows[0]) throw httpError(404, 'Item não encontrado');
    const body = { ...req.body, item: rows[0].name, origem: 'tela' };
    if (!hasPerm(req.user, 'precos')) { delete body.precoTotal; delete body.precoUnitario; delete body.total; }
    const r = await registerPurchase(pool, { companyId: req.user.companyId, actorId: req.user.id, body, today: todayISO() });
    await audit(req.user, 'compra_registrada', `${r.nome}: ${r.quantidadeComprada} ${r.unidade}`);
    res.status(201).json({ ok: true, ...r });
  });

  // Exclui o item. Se ele faz parte de alguma ficha técnica, não apaga (primeiro tire da ficha).
  app.delete('/api/admin/items/:id', auth, requirePerm('itens'), async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query('SELECT name FROM items WHERE id = $1 AND company_id = $2', [
      req.params.id,
      req.user.companyId,
    ]);
    if (!rows[0]) throw httpError(404, 'Item não encontrado');
    const { rows: used } = await pool.query(
      `SELECT p.name FROM product_ingredients pi JOIN products p ON p.id = pi.product_id WHERE pi.item_id = $1 LIMIT 1`,
      [req.params.id]
    );
    if (used[0]) {
      throw httpError(409, `Este item está na ficha "${used[0].name}". Tire-o da ficha antes de excluir (ou desative o item).`);
    }
    await pool.query('DELETE FROM items WHERE id = $1 AND company_id = $2', [req.params.id, req.user.companyId]);
    await audit(req.user, 'item_excluido', rows[0].name);
    res.json({ ok: true });
  });

  // Usuários da empresa
  const userRow = (r) => ({
    id: r.id,
    username: r.username,
    name: r.name,
    role: r.role,
    sectors: parseSectors(r.sectors),
    canBuy: r.can_buy,
    perms: parsePerms(r.perms),
    active: r.active,
    address: r.address || '',
    phone: r.phone || '',
    email: r.email || '',
    shiftIn: r.shift_in || '',
    shiftOut: r.shift_out || '',
    hasPhoto: !!r.has_photo,
  });

  // Supervisor pode ver a lista (para atribuir tarefas), mas só o administrador cria ou edita usuários
  app.get('/api/admin/users', auth, requireRole(...SEES_ALL), async (req, res) => {
    const { rows } = await pool.query(
      `SELECT id, username, name, role, sectors, can_buy, perms, active, address, phone, email, shift_in, shift_out, (photo <> '') AS has_photo
         FROM users WHERE company_id = $1 AND role IN ('admin','supervisor','user') ORDER BY name`,
      [req.user.companyId]
    );
    res.json({ users: rows.map(userRow) });
  });

  function validateUser(body, { creating }) {
    const name = String(body.name || '').trim().slice(0, 100);
    const role = ['admin', 'supervisor'].includes(body.role) ? body.role : 'user';
    const sectors = Array.isArray(body.sectors) ? body.sectors.filter((s) => SECTOR_KEYS.includes(s)) : [];
    const canBuy = !!body.canBuy;
    const address = String(body.address || '').trim().slice(0, 200);
    const email = cleanEmail(body.email); // e-mail de recuperação de senha (opcional)
    // Celular só com números (DDD + número). Vazio é permitido.
    const phone = String(body.phone || '').replace(/\D/g, '');
    if (!name) throw httpError(400, 'Informe o nome');
    if (phone && (phone.length < 10 || phone.length > 13)) {
      throw httpError(400, 'Celular inválido: informe o DDD e o número (ex.: 11 91234-5678)');
    }
    const photo = readPhoto(body);
    const shiftIn = cleanTime(body.shiftIn);
    const shiftOut = cleanTime(body.shiftOut);
    // Só supervisor tem permissões escolhidas; administrador tem tudo e funcionário nenhuma
    const perms = role === 'supervisor' ? cleanPerms(body.perms).join(',') : '';
    const out = { name, role, sectors: sectors.join(','), canBuy, address, phone, email, shiftIn, shiftOut, photo, perms };
    if (creating) {
      out.username = String(body.username || '').trim().toLowerCase();
      if (!USERNAME_RE.test(out.username)) {
        throw httpError(400, 'Usuário: use de 2 a 30 letras minúsculas, números, ponto, traço ou _');
      }
    }
    if (body.password !== undefined && body.password !== '') {
      if (String(body.password).length < 6) throw httpError(400, 'A senha precisa ter pelo menos 6 caracteres');
      out.passwordHash = hashPassword(String(body.password));
    } else if (creating) {
      throw httpError(400, 'Informe a senha inicial');
    }
    return out;
  }

  app.post('/api/admin/users', auth, requireRole('admin'), async (req, res) => {
    const v = validateUser(req.body, { creating: true });
    try {
      const { rows } = await pool.query(
        `INSERT INTO users (id, company_id, username, name, password_hash, role, sectors, can_buy, address, phone, shift_in, shift_out, photo, photo_consent_at, perms, email)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13, CASE WHEN $13 = '' THEN NULL ELSE now() END, $14, $15) RETURNING id`,
        [newId(), req.user.companyId, v.username, v.name, v.passwordHash, v.role, v.sectors, v.canBuy, v.address, v.phone, v.shiftIn, v.shiftOut, v.photo.photo, v.perms, v.email]
      );
      await audit(req.user, 'usuario_criado', v.username);
      res.status(201).json({ id: rows[0].id });
    } catch (err) {
      if (err.code === '23505') {
        throw httpError(409, err.constraint === 'users_company_email'
          ? 'Este e-mail já está cadastrado para outra pessoa nesta empresa'
          : 'Já existe um usuário com esse nome nesta empresa');
      }
      throw err;
    }
  });

  app.put('/api/admin/users/:id', auth, requireRole('admin'), async (req, res) => {
    const isSelf = req.params.id === req.user.id;
    const active = req.body.active !== false;
    const v = validateUser(req.body, { creating: false });
    if (isSelf && (!active || v.role !== 'admin')) {
      throw httpError(400, 'Você não pode desativar nem remover o próprio acesso de administrador');
    }
    let rowCount;
    try {
      ({ rowCount } = await pool.query(
        `UPDATE users SET name=$1, role=$2, sectors=$3, can_buy=$4, active=$5,
                          password_hash = COALESCE($6, password_hash),
                          must_change_password = CASE WHEN $6 IS NULL THEN must_change_password ELSE TRUE END,
                          address = $9, phone = $10,
                          shift_in = $13, shift_out = $14,
                          photo = CASE WHEN $11 THEN $12 ELSE photo END,
                          photo_consent_at = CASE WHEN $11 THEN (CASE WHEN $12 = '' THEN NULL ELSE now() END) ELSE photo_consent_at END,
                          perms = $15, email = $16
          WHERE id=$7 AND company_id=$8 AND role IN ('admin','supervisor','user')`,
        [v.name, v.role, v.sectors, v.canBuy, active, v.passwordHash || null, req.params.id, req.user.companyId, v.address, v.phone, v.photo.set, v.photo.photo, v.shiftIn, v.shiftOut, v.perms, v.email]
      ));
    } catch (err) {
      if (err.code === '23505') throw httpError(409, 'Este e-mail já está cadastrado para outra pessoa nesta empresa');
      throw err;
    }
    if (!rowCount) throw httpError(404, 'Usuário não encontrado');
    if (v.passwordHash) {
      await pool.query('DELETE FROM sessions WHERE user_id = $1', [req.params.id]);
    }
    await audit(req.user, 'usuario_editado', v.name);
    res.json({ ok: true });
  });

  // Administrador logado redefine a senha de qualquer usuário da SUA empresa,
  // sem digitar a senha antiga da pessoa nem a própria. A senha definida é
  // provisória: a pessoa entra com ela e o sistema obriga a criar a dela.
  // Sessões e links de recuperação antigos da pessoa são encerrados.
  // Redefinindo a própria senha, ela já vale como definitiva e a sessão
  // atual continua aberta (admin nunca se tranca fora por esta tela).
  app.post('/api/admin/users/:id/reset-password', auth, requireRole('admin'), async (req, res) => {
    requireCompany(req);
    const password = String(req.body.password || '');
    if (password.length < 6) throw httpError(400, 'A senha provisória precisa ter pelo menos 6 caracteres');
    const isSelf = req.params.id === req.user.id;
    const { rows } = await pool.query(
      `UPDATE users SET password_hash = $1, must_change_password = $2
        WHERE id = $3 AND company_id = $4 AND role IN ('admin','supervisor','user')
        RETURNING username, name`,
      [hashPassword(password), !isSelf, req.params.id, req.user.companyId]
    );
    if (!rows[0]) throw httpError(404, 'Usuário não encontrado nesta empresa');
    if (isSelf) {
      await pool.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [req.params.id, tokenHash(req.user.token)]);
    } else {
      await pool.query('DELETE FROM sessions WHERE user_id = $1', [req.params.id]);
    }
    await pool.query('UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [req.params.id]);
    await audit(req.user, 'senha_redefinida_admin', `${rows[0].username} (${rows[0].name})${isSelf ? ' — própria senha' : ' — senha provisória, troca obrigatória no próximo acesso'}`);
    res.json({ ok: true, username: rows[0].username, self: isSelf, mustChangePassword: !isSelf });
  });

  // Estado da recuperação de senha para o administrador enxergar na tela
  // (só diz se está ativa e por qual provedor; nunca expõe chave/senha).
  // Os campos de e-mail ficam como sempre foram; o WhatsApp vai na chave irmã
  // `whatsapp`, sem quebrar quem já consome os campos atuais.
  app.get('/api/admin/password-recovery', auth, requireRole('admin'), async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE email <> '')::int AS com_email,
              count(*) FILTER (WHERE phone <> '')::int AS com_phone
         FROM users WHERE company_id = $1 AND active AND role IN ('admin','supervisor','user')`,
      [req.user.companyId]
    );
    res.json({
      configured: !!mailer.configured,
      provider: mailer.configured ? (mailer.kind || 'email') : null,
      users: rows[0].total,
      usersWithEmail: rows[0].com_email,
      whatsapp: {
        configured: !!whatsapp.configured,
        provider: whatsapp.configured ? (whatsapp.kind || 'whatsapp') : null,
        usersWithPhone: rows[0].com_phone,
      },
    });
  });

  // Registros (log) da empresa
  app.get('/api/admin/logs', auth, requireRole('admin'), async (req, res) => {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 200, 1), 1000);
    const { rows } = await pool.query(
      `SELECT id, username, action, detail, created_at FROM audit_log
        WHERE company_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2`,
      [req.user.companyId, limit]
    );
    res.json({ logs: rows.map((r) => ({ id: r.id, username: r.username, action: r.action, detail: r.detail, at: r.created_at })) });
  });

  // Dados da própria empresa (administrador): nome, código e CNPJ próprio.
  // É este CNPJ que identifica financeiro, boletos e relatórios desta empresa;
  // ele nunca é copiado de outra empresa.
  app.get('/api/admin/company', auth, requireRole('admin'), async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      'SELECT id, name, slug, cnpj, active FROM companies WHERE id = $1',
      [req.user.companyId]
    );
    if (!rows[0]) throw httpError(404, 'Empresa não encontrada');
    res.json({ company: { ...rows[0], cnpjFormatado: formatCnpj(rows[0].cnpj) } });
  });

  app.put('/api/admin/company', auth, requireRole('admin'), async (req, res) => {
    requireCompany(req);
    const cnpj = cleanCnpj(req.body.cnpj);
    let rows;
    try {
      ({ rows } = await pool.query(
        'UPDATE companies SET cnpj = $2 WHERE id = $1 RETURNING id, name, slug, cnpj, active',
        [req.user.companyId, cnpj]
      ));
    } catch (err) {
      if (err.code === '23505') throw httpError(409, 'Este CNPJ já está cadastrado em outra empresa');
      throw err;
    }
    if (!rows[0]) throw httpError(404, 'Empresa não encontrada');
    await audit(req.user, 'empresa_cnpj_alterado', cnpj ? `CNPJ ${formatCnpj(cnpj)}` : 'CNPJ removido');
    res.json({ ok: true, company: { ...rows[0], cnpjFormatado: formatCnpj(rows[0].cnpj) } });
  });

  // ---------- administração da plataforma (superadmin) ----------
  app.get('/api/platform/companies', auth, requireRole('superadmin'), async (req, res) => {
    const { rows } = await pool.query(
      `SELECT c.id, c.name, c.slug, c.cnpj, c.active,
              (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id)::int AS users,
              (SELECT COUNT(*) FROM items i WHERE i.company_id = c.id AND i.active)::int AS items
         FROM companies c ORDER BY c.name`
    );
    res.json({ companies: rows.map((c) => ({ ...c, cnpjFormatado: formatCnpj(c.cnpj) })) });
  });

  app.post('/api/platform/companies', auth, requireRole('superadmin'), async (req, res) => {
    const name = String(req.body.name || '').trim().slice(0, 100);
    const slug = String(req.body.slug || '').trim().toLowerCase();
    const adminUsername = String(req.body.adminUsername || '').trim().toLowerCase();
    const adminName = String(req.body.adminName || '').trim().slice(0, 100);
    const adminPassword = String(req.body.adminPassword || '');
    const useTemplate = req.body.useTemplate !== false;
    const cnpj = cleanCnpj(req.body.cnpj);
    if (!name) throw httpError(400, 'Informe o nome da empresa');
    if (!/^[a-z0-9-]{2,40}$/.test(slug)) throw httpError(400, 'Código da empresa: use de 2 a 40 letras minúsculas, números ou hífen (ex.: caldin)');
    if (!USERNAME_RE.test(adminUsername)) throw httpError(400, 'Usuário do administrador inválido');
    if (!adminName) throw httpError(400, 'Informe o nome do administrador');
    if (adminPassword.length < 6) throw httpError(400, 'A senha do administrador precisa ter pelo menos 6 caracteres');

    const companyId = newId();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('INSERT INTO companies (id, name, slug, cnpj) VALUES ($1,$2,$3,$4)', [companyId, name, slug, cnpj]);
      await client.query(
        `INSERT INTO users (id, company_id, username, name, password_hash, role, sectors, can_buy)
         VALUES ($1,$2,$3,$4,$5,'admin','cozinha,recepcao',TRUE)`,
        [newId(), companyId, adminUsername, adminName, hashPassword(adminPassword)]
      );
      if (useTemplate) await insertTemplate(client, companyId);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      if (err.code === '23505') throw httpError(409, err.constraint === 'companies_cnpj_unique' ? 'Este CNPJ já está cadastrado em outra empresa' : 'Já existe uma empresa com esse código');
      throw err;
    } finally {
      client.release(); // libera antes do log, para não segurar a conexão
    }
    await audit(req.user, 'empresa_criada', `${name} (${slug})`);
    res.status(201).json({ id: companyId });
  });

  app.put('/api/platform/companies/:id', auth, requireRole('superadmin'), async (req, res) => {
    const hasCnpj = Object.prototype.hasOwnProperty.call(req.body || {}, 'cnpj');
    const cnpj = hasCnpj ? cleanCnpj(req.body.cnpj) : null;
    let rows;
    try {
      ({ rows } = await pool.query(
        `UPDATE companies
            SET active = CASE WHEN $2::boolean IS NULL THEN active ELSE $2 END,
                cnpj = CASE WHEN $3::text IS NULL THEN cnpj ELSE $3 END
          WHERE id = $1
          RETURNING id, name, slug, cnpj, active`,
        [req.params.id, typeof req.body.active === 'boolean' ? req.body.active : null, cnpj]
      ));
    } catch (err) {
      if (err.code === '23505') throw httpError(409, 'Este CNPJ já está cadastrado em outra empresa');
      throw err;
    }
    if (!rows[0]) throw httpError(404, 'Empresa não encontrada');
    if (hasCnpj) await audit(req.user, 'empresa_cnpj_alterado', `${rows[0].name}: ${cnpj ? formatCnpj(cnpj) : 'CNPJ removido'}`);
    if (typeof req.body.active === 'boolean') {
      await audit(req.user, req.body.active === false ? 'empresa_desativada' : 'empresa_ativada', req.params.id);
    }
    res.json({ ok: true, company: { ...rows[0], cnpjFormatado: formatCnpj(rows[0].cnpj) } });
  });

  // Redefine a senha de um usuário de uma empresa (ex.: admin que esqueceu a senha)
  app.post('/api/platform/companies/:id/reset-password', auth, requireRole('superadmin'), async (req, res) => {
    const username = String(req.body.username || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (password.length < 6) throw httpError(400, 'A senha precisa ter pelo menos 6 caracteres');
    const { rowCount } = await pool.query(
      `UPDATE users SET password_hash = $1, must_change_password = TRUE WHERE company_id = $2 AND username = $3`,
      [hashPassword(password), req.params.id, username]
    );
    if (!rowCount) throw httpError(404, 'Usuário não encontrado nesta empresa');
    await pool.query(
      `DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE company_id = $1 AND username = $2)`,
      [req.params.id, username]
    );
    await audit(req.user, 'senha_redefinida_plataforma', `${username} (empresa ${req.params.id})`);
    res.json({ ok: true });
  });

  // ---------- câmara fria: temperatura, lotes, contagem, manutenção e alertas ----------
  registerCamaraRoutes(app, { pool, auth, requireRole, requirePerm, requireCompany, audit });

  // ---------- presença (somente administrador) ----------
  registerPresencaRoutes(app, { pool, auth, requireRole, requirePerm, requireCompany, audit });

  // ---------- avisos com confirmação de leitura ----------
  registerNoticeRoutes(app, { pool, auth, requireRole, requirePerm, requireCompany, audit });

  // ---------- fichas técnicas e produção planejada ----------
  registerFichaRoutes(app, { pool, auth, requireRole, requirePerm, requireCompany, audit });
  registerMercadoRoutes(app, { pool, auth, requirePerm, requireCompany, audit });
  registerProducaoRoutes(app, { pool, auth, requirePerm, requireCompany, audit });

  // ---------- financeiro (somente administradores): contas a pagar e a receber ----------
  registerFinanceiroRoutes(app, { pool, auth, requireRole, requireCompany, audit, todayISO });
  registerFinanceiroAnexoRoutes(app, { pool, auth, requireRole, requireCompany, audit, todayISO, entryJson });
  registerVendasRoutes(app, { pool, auth, requireRole, requireCompany, audit, todayISO });
  registerFechamentoDiaRoutes(app, { pool, auth, requireRole, requireCompany, audit, todayISO });
  registerConsumoEquipeRoutes(app, { pool, auth, requireRole, requireCompany, audit, todayISO });
  // Histórico de compras (v2.75.0): toda compra realizada organizada na área
  // Compras — só administradores (tem valores, igual ao Financeiro).
  registerComprasHistoricoRoutes(app, { pool, auth, requireRole, requireCompany, audit, todayISO });
  // Variação de preços e CMV (v2.77.0): série de compras por item + CMV
  // atual dos produtos afetados — só administradores (tem valores).
  registerVariacaoPrecosRoutes(app, { pool, auth, requireRole, requireCompany });
  registerEmbalagemRoutes(app, { pool, auth, requireRole, requireCompany, audit, todayISO });
  registerStockAuditRoutes(app, { pool, auth, requireRole, requireCompany, audit, todayISO });

  // ---------- livro de ocorrências (leitura só administradores) ----------
  registerOcorrenciaRoutes(app, { pool, auth, requireRole, requireCompany, audit });

  // ---------- energia e água (somente administradores) ----------
  registerUtilidadeRoutes(app, { pool, auth, requireRole, requireCompany, audit });

  // ---------- recuperação de senha ("Esqueci minha senha"): e-mail e WhatsApp ----------
  registerSenhaRoutes(app, { pool, auth, audit, mailer, whatsapp });

  // ---------- aba Sobre (administrador): versão e histórico de alterações ----------
  app.get('/api/about', auth, requireRole('admin'), (req, res) => {
    res.json({ version: APP_VERSION, changelog: CHANGELOG });
  });

  // ---------- tarefas, alertas e relatórios ----------
  registerTaskRoutes(app, { pool, auth, requireRole, requirePerm, requireCompany, audit });
  registerFormRoutes(app, { pool, auth, requireRole, requireCompany, audit });
  registerIntegrationRoutes(app, { pool, auth, requireRole, requireCompany, audit, todayISO });
  registerNotaRoutes(app, { pool, auth, requireRole, requireCompany, audit, storage });

  // Mensagem de bom dia: versículo e incentivo do dia, lidos do banco (um diferente por dia)
  app.get('/api/bom-dia', auth, async (req, res) => {
    const date = isValidDate(req.query.date) ? req.query.date : todayISO();
    const { rows } = await pool.query(
      'SELECT livro, capitulo, versiculos, texto, mensagem FROM versiculos_do_dia ORDER BY posicao'
    );
    if (!rows.length) return res.json({ date, ref: null });
    const n = rows.length;
    const v = rows[((dayNumber(date) % n) + n) % n];
    res.json({
      date,
      ref: `${v.livro} ${v.capitulo}:${v.versiculos}`,
      livro: v.livro,
      capitulo: v.capitulo,
      versiculos: v.versiculos,
      texto: v.texto,
      mensagem: v.mensagem,
    });
  });

  // ---------- erros ----------
  app.use((req, res) => res.status(404).json({ error: 'Não encontrado' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Dados inválidos (JSON)' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Os dados enviados são grandes demais' });
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Erro interno do servidor' });
  });

  return app;
}

module.exports = { createApp, insertTemplate, todayISO };
