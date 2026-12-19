'use strict';

// Estoque e histórico de preços: compra soma ao estoque e atualiza o custo;
// consumo/ajuste subtrai. Tudo que é comprado entra no catálogo (lembrete de recompra).
const crypto = require('crypto');
const { SECTOR_KEYS, PURCHASE_CAT_KEYS, ALL_DAYS } = require('./constants');
const { UNITS } = require('./custos');

function httpErr(status, msg) { const e = new Error(msg); e.status = status; return e; }

// Aceita número, "12,50", "R$ 12,50" e quantidade em texto ("5 kg", "2 pacotes")
function parseNum(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const m = String(v).replace(/\./g, (d, i, s) => (s.includes(',') ? '' : d)).match(/-?\d+(?:[.,]\d+)?/);
  if (!m) return null;
  const n = Number(m[0].replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
const round4 = (n) => Math.round(n * 10000) / 10000;

async function findExact(db, companyId, name) {
  const { rows } = await db.query(
    `SELECT * FROM items WHERE company_id = $1 AND lower(name) = lower($2) ORDER BY active DESC LIMIT 2`,
    [companyId, name]
  );
  if (rows.length > 1 && rows[0].active && rows[1].active) {
    throw httpErr(400, `Mais de um item com esse nome: ${rows.map((r) => r.name).join(' | ')}`);
  }
  return rows[0] || null;
}

// Acha o item ou cria um novo no catálogo (com setor/categoria/unidade informados ou padrão)
async function ensureItem(db, companyId, body, { create = true } = {}) {
  const name = String(body.item || body.nome || body.name || '').trim().slice(0, 150);
  if (!name) throw httpErr(400, 'Informe o item');
  const existing = await findExact(db, companyId, name);
  if (existing) {
    if (!existing.active) {
      await db.query('UPDATE items SET active = TRUE WHERE id = $1', [existing.id]);
      existing.active = true;
    }
    return { item: existing, created: false };
  }
  if (!create) {
    const { rows } = await db.query(
      `SELECT name FROM items WHERE company_id = $1 AND active AND name ILIKE $2 ORDER BY name LIMIT 5`,
      [companyId, `%${name}%`]
    );
    if (rows.length) throw httpErr(400, `Item não encontrado com esse nome. Parecidos: ${rows.map((r) => r.name).join(' | ')}`);
    throw httpErr(404, `Item não encontrado: ${name}`);
  }
  const sector = SECTOR_KEYS.includes(body.setor || body.sector) ? (body.setor || body.sector) : 'cozinha';
  const category = PURCHASE_CAT_KEYS.includes(body.categoria || body.category) ? (body.categoria || body.category) : 'mercado';
  const unit = UNITS.includes(body.unidade || body.unit) ? (body.unidade || body.unit) : 'unidade';
  const group = String(body.grupo || body.group || '').trim().slice(0, 100);
  const minimum = String(body.minimoTexto || body.minimum || '').trim().slice(0, 100);
  const stockMin = Math.max(0, parseNum(body.estoqueMinimo ?? body.stockMin) || 0);
  const id = crypto.randomUUID();
  const { rows } = await db.query(
    `INSERT INTO items (id, company_id, sector, group_name, kind, name, minimum, days, sort_order, unit, cost, category, frequency, stock_qty, stock_min)
     VALUES ($1,$2,$3,$4,'estoque',$5,$6,$7,
       COALESCE((SELECT MAX(sort_order) + 1 FROM items WHERE company_id = $2), 0), $8, 0, $9, 'diaria', 0, $10)
     RETURNING *`,
    [id, companyId, sector, group, name, minimum, ALL_DAYS, unit, category, stockMin]
  );
  return { item: rows[0], created: true };
}

async function priceStats(db, itemId) {
  const { rows } = await db.query(
    `SELECT COUNT(*)::int AS n, MIN(unit_price) AS menor, MAX(unit_price) AS maior,
            (SELECT unit_price FROM price_history WHERE item_id = $1 ORDER BY bought_on DESC, created_at DESC LIMIT 1) AS ultimo,
            (SELECT bought_on FROM price_history WHERE item_id = $1 ORDER BY bought_on DESC, created_at DESC LIMIT 1) AS ultima_data,
            (SELECT supplier FROM price_history WHERE item_id = $1 ORDER BY bought_on DESC, created_at DESC LIMIT 1) AS ultimo_fornecedor
       FROM price_history WHERE item_id = $1`,
    [itemId]
  );
  const r = rows[0];
  return {
    registros: r.n, menor: r.menor == null ? null : Number(r.menor),
    maior: r.maior == null ? null : Number(r.maior),
    ultimo: r.ultimo == null ? null : Number(r.ultimo),
    ultimaData: r.ultima_data || null, ultimoFornecedor: r.ultimo_fornecedor || '',
  };
}

const itemSummary = (i, stats) => ({
  id: i.id, nome: i.name, setor: i.sector, categoria: i.category, unidade: i.unit,
  custo: Number(i.cost || 0), estoque: Number(i.stock_qty || 0),
  estoqueMinimo: Number(i.stock_min || 0),
  abaixoDoMinimo: Number(i.stock_min || 0) > 0 && Number(i.stock_qty || 0) < Number(i.stock_min || 0),
  precos: stats || null,
});

// Registra uma compra: cria o item se for novo, soma ao estoque, atualiza custo,
// guarda no histórico de preços e dá baixa no pedido pendente quando houver.
async function registerPurchase(pool, { companyId, actorId, body, today }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { item, created } = await ensureItem(client, companyId, body, { create: body.criarSeNaoExistir !== false });
    if (item.kind === 'tarefa') throw httpErr(400, 'Tarefa não gera compra');
    const qty = parseNum(body.quantidadeNum ?? body.quantidade ?? body.qty) ?? 1;
    if (!(qty > 0)) throw httpErr(400, 'Quantidade da compra inválida');
    let unitPrice = parseNum(body.precoUnitario ?? body.unitPrice);
    let total = parseNum(body.precoTotal ?? body.total ?? body.valor);
    if (unitPrice == null && total != null) unitPrice = total / qty;
    if (total == null && unitPrice != null) total = unitPrice * qty;
    if ((unitPrice != null && unitPrice < 0) || (total != null && total < 0)) throw httpErr(400, 'Preço inválido');
    const supplier = String(body.fornecedor || body.supplier || '').trim().slice(0, 120);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(body.data || '') ? body.data : today;
    const unit = UNITS.includes(body.unidade || body.unit) ? (body.unidade || body.unit) : item.unit;
    const stockMin = parseNum(body.estoqueMinimo ?? body.stockMin);

    const { rows } = await client.query(
      `UPDATE items SET stock_qty = stock_qty + $2,
              cost = CASE WHEN $3::numeric IS NOT NULL AND $3::numeric > 0 THEN $3::numeric ELSE cost END,
              unit = $4,
              stock_min = CASE WHEN $5::numeric IS NOT NULL THEN $5::numeric ELSE stock_min END
        WHERE id = $1 RETURNING *`,
      [item.id, qty, unitPrice == null ? null : round4(unitPrice), unit, stockMin == null ? null : Math.max(0, stockMin)]
    );
    const updated = rows[0];
    if (unitPrice != null && unitPrice > 0) {
      await client.query(
        `INSERT INTO price_history (id, company_id, item_id, bought_on, quantity, unit, unit_price, total_price, supplier, source)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [crypto.randomUUID(), companyId, item.id, date, qty, unit, round4(unitPrice), round4(total), supplier,
         String(body.origem || 'compra').slice(0, 40)]
      );
    }
    await client.query(
      `INSERT INTO stock_moves (id, company_id, item_id, kind, quantity, balance_after, note, created_by)
       VALUES ($1,$2,$3,'entrada',$4,$5,$6,$7)`,
      [crypto.randomUUID(), companyId, item.id, qty, updated.stock_qty,
       supplier ? `Compra · ${supplier}` : 'Compra', actorId]
    );
    // Baixa no pedido pendente mais recente deste item, quando houver
    const { rows: baixas } = await client.query(
      `UPDATE checks SET bought = TRUE, bought_by = $3::text, bought_at = now()
        WHERE id = (SELECT id FROM checks WHERE item_id = $1 AND company_id = $2
                      AND status = 'comprar' AND NOT bought
                      ORDER BY check_date DESC, checked_at DESC LIMIT 1)
        RETURNING id`,
      [item.id, companyId, actorId]
    );
    const stats = await priceStats(client, item.id);
    await client.query('COMMIT');
    return {
      ...itemSummary(updated, stats), criadoAgora: created, quantidadeComprada: qty,
      precoUnitario: unitPrice == null ? null : round4(unitPrice),
      precoTotal: total == null ? null : round4(total), fornecedor: supplier,
      data: date, baixaNoPedido: baixas.length > 0,
    };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// Entrada, saída/consumo ou ajuste de estoque (nunca abaixo de zero)
async function adjustStock(pool, { companyId, actorId, body }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { item, created } = await ensureItem(client, companyId, body, { create: body.criarSeNaoExistir === true });
    const tipo = String(body.tipo || body.kind || '').toLowerCase();
    let delta = parseNum(body.delta);
    const qty = parseNum(body.quantidade ?? body.qty);
    let target = parseNum(body.estoque ?? body.saldo ?? body.quantidadeAtual);
    if (delta == null && qty != null) delta = (tipo === 'saida' || tipo === 'consumo' || tipo === 'baixa') ? -Math.abs(qty) : Math.abs(qty);
    if (delta == null && target == null) throw httpErr(400, 'Informe delta, quantidade (com tipo entrada/saida) ou estoque final');
    const { rows } = await client.query(
      `UPDATE items SET stock_qty = GREATEST(0, CASE WHEN $2::numeric IS NOT NULL THEN $2::numeric ELSE stock_qty + $3::numeric END),
              stock_min = CASE WHEN $4::numeric IS NOT NULL THEN $4::numeric ELSE stock_min END
        WHERE id = $1 RETURNING *`,
      [item.id, target == null ? null : Math.max(0, target), delta || 0,
       parseNum(body.estoqueMinimo ?? body.stockMin) == null ? null : Math.max(0, parseNum(body.estoqueMinimo ?? body.stockMin))]
    );
    const updated = rows[0];
    const applied = Number(updated.stock_qty) - Number(item.stock_qty || 0);
    await client.query(
      `INSERT INTO stock_moves (id, company_id, item_id, kind, quantity, balance_after, note, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [crypto.randomUUID(), companyId, item.id, applied >= 0 ? 'entrada' : 'saida', applied,
       updated.stock_qty, String(body.motivo || body.note || 'Ajuste de estoque').slice(0, 200), actorId]
    );
    const stats = await priceStats(client, item.id);
    await client.query('COMMIT');
    return { ...itemSummary(updated, stats), criadoAgora: created, variacao: applied };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

async function listStock(pool, companyId) {
  const { rows } = await pool.query(
    `SELECT i.*,
            (SELECT COUNT(*)::int FROM price_history p WHERE p.item_id = i.id) AS price_n,
            (SELECT MIN(unit_price) FROM price_history p WHERE p.item_id = i.id) AS price_min,
            (SELECT MAX(unit_price) FROM price_history p WHERE p.item_id = i.id) AS price_max,
            (SELECT unit_price FROM price_history p WHERE p.item_id = i.id ORDER BY bought_on DESC, created_at DESC LIMIT 1) AS price_last,
            (SELECT bought_on FROM price_history p WHERE p.item_id = i.id ORDER BY bought_on DESC, created_at DESC LIMIT 1) AS price_last_date,
            (SELECT supplier FROM price_history p WHERE p.item_id = i.id ORDER BY bought_on DESC, created_at DESC LIMIT 1) AS price_last_supplier
       FROM items i WHERE i.company_id = $1 AND i.active AND i.kind = 'estoque'
      ORDER BY i.sector, i.sort_order, i.name`,
    [companyId]
  );
  return rows.map((r) => itemSummary(r, {
    registros: r.price_n, menor: r.price_min == null ? null : Number(r.price_min),
    maior: r.price_max == null ? null : Number(r.price_max),
    ultimo: r.price_last == null ? null : Number(r.price_last),
    ultimaData: r.price_last_date || null, ultimoFornecedor: r.price_last_supplier || '',
  }));
}

async function priceHistory(pool, companyId, itemName, limit = 20) {
  const { item } = await ensureItem(pool, companyId, { item: itemName }, { create: false });
  const { rows } = await pool.query(
    `SELECT bought_on, quantity, unit, unit_price, total_price, supplier, source
       FROM price_history WHERE item_id = $1 ORDER BY bought_on DESC, created_at DESC LIMIT $2`,
    [item.id, Math.min(100, Math.max(1, limit))]
  );
  return {
    item: item.name, unidade: item.unit, custoAtual: Number(item.cost || 0),
    estoque: Number(item.stock_qty || 0),
    historico: rows.map((r) => ({
      data: r.bought_on, quantidade: Number(r.quantity), unidade: r.unit,
      precoUnitario: Number(r.unit_price), precoTotal: Number(r.total_price),
      fornecedor: r.supplier, origem: r.source,
    })),
  };
}

module.exports = { parseNum, ensureItem, registerPurchase, adjustStock, listStock, priceHistory, priceStats, itemSummary };
