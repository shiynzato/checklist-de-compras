'use strict';

// Integrações (ex.: Muse): uma chave de acesso por integração, com permissões só para as áreas escolhidas.
// Escopos: "compras" (pedidos e baixa) e "checklist" (tem / comprar). Nada de usuários, senhas ou questionários.
const crypto = require('crypto');
const { dayBit } = require('./constants');

const SCOPES = ['compras', 'checklist'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function httpErr(status, msg) {
  const e = new Error(msg);
  e.status = status;
  return e;
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function registerIntegrationRoutes(app, { pool, auth, requireRole, requireCompany, audit, todayISO }) {
  // Chave da integração: autentica pelo cabeçalho X-Api-Key e libera só os escopos da chave
  async function apiKeyAuth(req, res, next) {
    const token = String(req.headers['x-api-key'] || '').trim();
    if (!token) throw httpErr(401, 'Chave de integração ausente (cabeçalho X-Api-Key)');
    const { rows } = await pool.query(
      `SELECT k.id, k.name, k.scopes, k.company_id, k.created_by
         FROM api_keys k JOIN users u ON u.id = k.created_by
        WHERE k.token_hash = $1 AND k.revoked_at IS NULL AND u.active`,
      [sha256(token)]
    );
    const k = rows[0];
    if (!k) throw httpErr(401, 'Chave inválida ou revogada');
    pool.query('UPDATE api_keys SET last_used_at = now() WHERE id = $1', [k.id]).catch(() => {});
    req.integration = {
      id: k.id,
      name: k.name,
      scopes: k.scopes || [],
      // Quem registra as ações: a chave aparece nos Registros como "muse:<nome>"
      actor: {
        id: k.created_by,
        username: `muse:${k.name}`,
        name: `${k.name} (integração)`,
        companyId: k.company_id,
        role: 'admin',
      },
    };
    next();
  }

  const needScope = (scope) => (req, res, next) => {
    if (!req.integration.scopes.includes(scope)) throw httpErr(403, `Esta chave não tem permissão de ${scope}`);
    next();
  };

  // ---------- administrador: criar e revogar chaves ----------
  app.get('/api/integrations', auth, requireRole('admin'), async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      `SELECT id, name, scopes, created_at, last_used_at, revoked_at FROM api_keys
        WHERE company_id = $1 ORDER BY created_at DESC`,
      [req.user.companyId]
    );
    res.json({
      scopes: SCOPES,
      integrations: rows.map((r) => ({
        id: r.id, name: r.name, scopes: r.scopes, createdAt: r.created_at,
        lastUsedAt: r.last_used_at, revokedAt: r.revoked_at,
      })),
    });
  });

  app.post('/api/integrations', auth, requireRole('admin'), async (req, res) => {
    requireCompany(req);
    const name = String(req.body.name || '').trim().slice(0, 60);
    if (!name) throw httpErr(400, 'Dê um nome para a integração (ex.: Muse)');
    const scopes = Array.isArray(req.body.scopes) ? req.body.scopes.filter((s) => SCOPES.includes(s)) : [];
    if (!scopes.length) throw httpErr(400, 'Escolha pelo menos uma área: compras ou checklist');
    const token = `ak_${crypto.randomBytes(24).toString('hex')}`;
    await pool.query(
      `INSERT INTO api_keys (id, company_id, name, token_hash, scopes, created_by) VALUES ($1,$2,$3,$4,$5,$6)`,
      [crypto.randomUUID(), req.user.companyId, name, sha256(token), scopes, req.user.id]
    );
    await audit(req.user, 'integracao_criada', `${name}: ${scopes.join(', ')}`);
    // O token aparece só nesta resposta; depois só o hash fica guardado
    res.status(201).json({ token });
  });

  app.delete('/api/integrations/:id', auth, requireRole('admin'), async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      `UPDATE api_keys SET revoked_at = now() WHERE id = $1 AND company_id = $2 AND revoked_at IS NULL RETURNING name`,
      [req.params.id, req.user.companyId]
    );
    if (!rows[0]) throw httpErr(404, 'Integração não encontrada');
    await audit(req.user, 'integracao_revogada', rows[0].name);
    res.json({ ok: true });
  });

  // ---------- integração (chave) ----------
  // Acha o item pelo nome (sem diferenciar maiúsculas e acentos). Se houver mais de um, pede para escolher.
  async function findItem(companyId, value) {
    const text = String(value || '').trim();
    if (!text) throw httpErr(400, 'Informe o item');
    const { rows } = await pool.query(
      `SELECT id, name, kind, sector, frequency, days, month_day FROM items
        WHERE company_id = $1 AND active AND lower(name) = lower($2)`,
      [companyId, text]
    );
    if (rows.length === 1) return rows[0];
    if (rows.length > 1) throw httpErr(400, `Mais de um item com esse nome: ${rows.map((r) => r.name).join(' | ')}`);
    const { rows: parecidos } = await pool.query(
      `SELECT name FROM items WHERE company_id = $1 AND active AND name ILIKE $2 ORDER BY name LIMIT 5`,
      [companyId, `%${text}%`]
    );
    if (!parecidos.length) throw httpErr(404, `Item não encontrado: ${text}`);
    throw httpErr(400, `Item não encontrado com esse nome. Parecidos: ${parecidos.map((r) => r.name).join(' | ')}`);
  }

  // ----- compras -----
  app.get('/api/v1/compras', apiKeyAuth, needScope('compras'), async (req, res) => {
    const { rows } = await pool.query(
      `SELECT x.* FROM (
         SELECT DISTINCT ON (c.item_id)
                c.id AS check_id, c.check_date, c.status, c.qty, c.note, c.bought, c.confirmed_at, c.sent_at,
                i.name, i.sector, i.category, i.active
           FROM checks c JOIN items i ON i.id = c.item_id
          WHERE c.company_id = $1
          ORDER BY c.item_id, c.check_date DESC, c.checked_at DESC
       ) x
        WHERE x.status = 'comprar' AND NOT x.bought AND x.active AND x.confirmed_at IS NOT NULL
        ORDER BY x.sector, x.name`,
      [req.integration.actor.companyId]
    );
    res.json({
      pedidos: rows.map((r) => ({
        checkId: r.check_id, nome: r.name, setor: r.sector, categoria: r.category,
        quantidade: r.qty, observacao: r.note, data: r.check_date,
      })),
    });
  });

  // Lança um pedido de compra já confirmado (quem lança é a integração)
  app.post('/api/v1/compras/pedidos', apiKeyAuth, needScope('compras'), async (req, res) => {
    const actor = req.integration.actor;
    const item = await findItem(actor.companyId, req.body.item);
    if (item.kind === 'tarefa') throw httpErr(400, 'Tarefa não gera compra');
    const date = DATE_RE.test(req.body.data || '') ? req.body.data : todayISO();
    const qty = String(req.body.quantidade || '').slice(0, 80);
    const note = String(req.body.observacao || '').slice(0, 300);
    const { rows: sent } = await pool.query(
      'SELECT 1 FROM checks WHERE item_id = $1 AND check_date = $2 AND confirmed_at IS NOT NULL AND NOT bought',
      [item.id, date]
    );
    if (sent[0]) throw httpErr(409, `${item.name} já está em pedido e ainda não foi comprado`);
    const checkId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO checks (id, company_id, item_id, check_date, status, qty, note, checked_by, checked_at, confirmed_at, confirmed_by)
       VALUES ($1,$2,$3,$4,'comprar',$5,$6,$7,now(),now(),$7)
       ON CONFLICT (item_id, check_date) DO UPDATE SET
         status='comprar', qty=EXCLUDED.qty, note=EXCLUDED.note, bought=FALSE, bought_by=NULL, bought_at=NULL,
         checked_by=EXCLUDED.checked_by, checked_at=now(), confirmed_at=now(), confirmed_by=EXCLUDED.confirmed_by, sent_at=NULL`,
      [checkId, actor.companyId, item.id, date, qty, note, actor.id]
    );
    await audit(actor, 'pedido_integracao', `${item.name}${qty ? ` (${qty})` : ''} em ${date}`);
    res.status(201).json({ ok: true, item: item.name, data: date });
  });

  // Dá baixa (marca como comprado) em um pedido
  app.post('/api/v1/compras/:checkId/comprado', apiKeyAuth, needScope('compras'), async (req, res) => {
    const actor = req.integration.actor;
    const { rows } = await pool.query(
      `UPDATE checks c SET bought = TRUE, bought_by = $3::text, bought_at = now()
         FROM items i
        WHERE c.id = $1 AND c.company_id = $2 AND c.status = 'comprar' AND i.id = c.item_id
        RETURNING i.name`,
      [req.params.checkId, actor.companyId, actor.id]
    );
    if (!rows[0]) throw httpErr(404, 'Pedido não encontrado');
    await audit(actor, 'comprou', rows[0].name);
    res.json({ ok: true, item: rows[0].name });
  });

  // ----- checklist -----
  app.get('/api/v1/checklist', apiKeyAuth, needScope('checklist'), async (req, res) => {
    const date = DATE_RE.test(req.query.data || '') ? req.query.data : todayISO();
    const dom = Number(date.slice(8, 10));
    const lastDom = new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0).getDate();
    const { rows } = await pool.query(
      `SELECT i.id, i.name, i.sector, i.kind, c.status, c.qty, c.note, c.bought
         FROM items i
         LEFT JOIN checks c ON c.item_id = i.id AND c.check_date = $2 AND (c.confirmed_at IS NULL OR c.bought)
        WHERE i.company_id = $1 AND i.active
          AND (i.frequency = 'diaria'
            OR (i.frequency = 'semanal' AND (i.days & $3::int) <> 0)
            OR (i.frequency = 'mensal' AND (i.month_day = $4::int OR (i.month_day > $5::int AND $4::int = $5::int))))
        ORDER BY i.sector, i.sort_order, i.name`,
      [req.integration.actor.companyId, date, dayBit(date), dom, lastDom]
    );
    res.json({
      data: date,
      itens: rows.map((r) => ({
        nome: r.name, setor: r.sector, tipo: r.kind, marcacao: r.status || null,
        quantidade: r.qty || '', observacao: r.note || '', comprado: !!r.bought,
      })),
    });
  });

  // Marca "tem" ou "comprar" (ou limpa com marcacao = null)
  app.put('/api/v1/checklist', apiKeyAuth, needScope('checklist'), async (req, res) => {
    const actor = req.integration.actor;
    const item = await findItem(actor.companyId, req.body.item);
    const date = DATE_RE.test(req.body.data || '') ? req.body.data : todayISO();
    const marcacao = req.body.marcacao === undefined ? null : req.body.marcacao;
    if (marcacao !== null && !['tem', 'comprar'].includes(marcacao)) throw httpErr(400, 'Marcação inválida (use tem, comprar ou null)');
    if (item.kind === 'tarefa' && marcacao === 'comprar') throw httpErr(400, 'Tarefa não gera compra');
    const { rows: sent } = await pool.query(
      'SELECT 1 FROM checks WHERE item_id = $1 AND check_date = $2 AND confirmed_at IS NOT NULL AND NOT bought',
      [item.id, date]
    );
    if (sent[0]) throw httpErr(409, `${item.name} já foi enviado para compra e ainda não foi comprado`);
    if (marcacao === null) {
      await pool.query('DELETE FROM checks WHERE item_id = $1 AND check_date = $2', [item.id, date]);
      await audit(actor, 'desmarcou', `${item.name} (${date})`);
      return res.json({ ok: true });
    }
    const qty = String(req.body.quantidade || '').slice(0, 80);
    const note = String(req.body.observacao || '').slice(0, 300);
    await pool.query(
      `INSERT INTO checks (id, company_id, item_id, check_date, status, qty, note, checked_by, checked_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now())
       ON CONFLICT (item_id, check_date) DO UPDATE SET
         status=EXCLUDED.status, qty=EXCLUDED.qty, note=EXCLUDED.note, bought=FALSE, bought_by=NULL, bought_at=NULL,
         checked_by=EXCLUDED.checked_by, checked_at=now(), confirmed_at=NULL, confirmed_by=NULL, sent_at=NULL`,
      [crypto.randomUUID(), actor.companyId, item.id, date, marcacao, qty, note, actor.id]
    );
    await audit(actor, 'marcou', `${item.name} → ${marcacao} em ${date}`);
    res.json({ ok: true });
  });
}

module.exports = { registerIntegrationRoutes, SCOPES };
