'use strict';

// Estoque e histórico de preços: compra soma ao estoque e atualiza o custo;
// consumo/ajuste subtrai. Tudo que é comprado entra no catálogo (lembrete de recompra).
const crypto = require('crypto');
const { SECTOR_KEYS, PURCHASE_CAT_KEYS, ALL_DAYS } = require('./constants');
const { UNITS, convert } = require('./custos');
const { createEntry, parseOwner } = require('./financeiro');
const { checkPackagingCap } = require('./embalagem');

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

// Nome comparável: minúsculas, sem acentos e com espaços simples ("Pacuzinho  Bovino" = "pacuzinho bovino")
function normalizeName(v) {
  return String(v || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
}

// Apelido: nome como vem na nota do fornecedor apontando para o item do catálogo
async function findByAlias(db, companyId, name) {
  const { rows } = await db.query(
    `SELECT i.* FROM item_aliases a JOIN items i ON i.id = a.item_id
      WHERE a.company_id = $1 AND a.alias_norm = $2 AND i.active LIMIT 1`,
    [companyId, normalizeName(name)]
  );
  return rows[0] || null;
}

async function saveAlias(db, companyId, alias, itemId) {
  const clean = String(alias || '').trim().slice(0, 150);
  if (!clean || !itemId) return null;
  await db.query(
    `INSERT INTO item_aliases (id, company_id, item_id, alias, alias_norm) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (company_id, alias_norm) DO UPDATE SET item_id = EXCLUDED.item_id, alias = EXCLUDED.alias`,
    [crypto.randomUUID(), companyId, itemId, clean, normalizeName(clean)]
  );
  return clean;
}

async function listAliases(db, companyId) {
  const { rows } = await db.query(
    `SELECT a.alias, i.name AS item_name, i.unit FROM item_aliases a JOIN items i ON i.id = a.item_id
      WHERE a.company_id = $1 ORDER BY a.alias`,
    [companyId]
  );
  return rows.map((r) => ({ apelido: r.alias, item: r.item_name, unidade: r.unit }));
}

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
  // Compra com nome da nota ligado a um item do catálogo: {"item":"nome na nota","itemCatalogo":"ingrediente"}
  const destino = String(body.itemCatalogo || body.itemDestino || body.catalogo || '').trim();
  if (destino && normalizeName(destino) !== normalizeName(name)) {
    const alvo = (await findExact(db, companyId, destino)) || (await findByAlias(db, companyId, destino));
    if (!alvo) throw httpErr(404, `Item do catálogo não encontrado: ${destino}`);
    await saveAlias(db, companyId, name, alvo.id);
    return { item: alvo, created: false, viaApelido: name };
  }
  const existing = (await findExact(db, companyId, name)) || (await findByAlias(db, companyId, name));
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
    const { item, created, viaApelido } = await ensureItem(client, companyId, body, { create: body.criarSeNaoExistir !== false });
    if (item.kind === 'tarefa') throw httpErr(400, 'Tarefa não gera compra');
    // Nome na nota diferente do catálogo: guarda o apelido para as próximas compras caírem no mesmo item
    const nomeNota = String(body.itemNota || body.nomeNaNota || body.apelido || '').trim();
    if (nomeNota && normalizeName(nomeNota) !== normalizeName(item.name)) await saveAlias(client, companyId, nomeNota, item.id);
    const qty = parseNum(body.quantidadeNum ?? body.quantidade ?? body.qty) ?? 1;
    if (!(qty > 0)) throw httpErr(400, 'Quantidade da compra inválida');
    let unitPrice = parseNum(body.precoUnitario ?? body.unitPrice);
    let total = parseNum(body.precoTotal ?? body.total ?? body.valor);
    if (unitPrice == null && total != null) unitPrice = total / qty;
    if (total == null && unitPrice != null) total = unitPrice * qty;
    if ((unitPrice != null && unitPrice < 0) || (total != null && total < 0)) throw httpErr(400, 'Preço inválido');
    const supplier = String(body.fornecedor || body.supplier || '').trim().slice(0, 120);
    // Titularidade PF x PJ da compra: padrão PJ (fornecedor da loja); PF/duvidoso só quando informado
    const owner = parseOwner(body.titularidade ?? body.owner ?? body.titular);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(body.data || '') ? body.data : today;
    const unit = UNITS.includes(body.unidade || body.unit) ? (body.unidade || body.unit) : item.unit;
    const stockMin = parseNum(body.estoqueMinimo ?? body.stockMin);
    // Trava de embalagem: acima do teto semanal, só registra com aprovação
    // de administrador explícita; a checagem é antes de mexer em estoque/custo.
    const embalagemTrava = await checkPackagingCap(client, {
      companyId, item, body, total: total == null ? null : round4(total), date,
    });

    const custoOrigem = unitPrice != null && unitPrice > 0
      ? `compra ${date}${supplier ? ` · ${supplier}` : ''}` : null;
    const { rows } = await client.query(
      `UPDATE items SET stock_qty = stock_qty + $2,
              cost = CASE WHEN $3::numeric IS NOT NULL AND $3::numeric > 0 THEN $3::numeric ELSE cost END,
              cost_updated_at = CASE WHEN $3::numeric IS NOT NULL AND $3::numeric > 0 THEN now() ELSE cost_updated_at END,
              cost_source = CASE WHEN $6::text IS NOT NULL THEN $6::text ELSE cost_source END,
              market_cost = CASE WHEN $6::text IS NOT NULL THEN 0 ELSE market_cost END,
              market_cost_source = CASE WHEN $6::text IS NOT NULL THEN '' ELSE market_cost_source END,
              market_cost_updated_at = CASE WHEN $6::text IS NOT NULL THEN NULL ELSE market_cost_updated_at END,
              unit = $4,
              stock_min = CASE WHEN $5::numeric IS NOT NULL THEN $5::numeric ELSE stock_min END
        WHERE id = $1 RETURNING *`,
      [item.id, qty, unitPrice == null ? null : round4(unitPrice), unit, stockMin == null ? null : Math.max(0, stockMin), custoOrigem]
    );
    const updated = rows[0];
    if (unitPrice != null && unitPrice > 0) {
      await client.query(
        `INSERT INTO price_history (id, company_id, item_id, bought_on, quantity, unit, unit_price, total_price, supplier, source, owner)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [crypto.randomUUID(), companyId, item.id, date, qty, unit, round4(unitPrice), round4(total), supplier,
         String(body.origem || 'compra').slice(0, 40), owner]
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
    // Compra a prazo ("a pagar"): vira conta a pagar no Financeiro, sem duplicar
    // (referência determinística da compra; relançar a mesma compra não cria outra conta).
    let contaAPagar = null;
    const aPagar = body.aPagar === true || body.a_pagar === true
      || ['a_pagar', 'a prazo', 'prazo', 'boleto'].includes(String(body.pagamento || body.formaPagamento || '').trim().toLowerCase());
    if (aPagar) {
      if (!(total > 0)) throw httpErr(400, 'Para gerar a conta a pagar, informe o preço total da compra');
      const vencimento = /^\d{4}-\d{2}-\d{2}$/.test(body.vencimento || body.vencimentoConta || '')
        ? (body.vencimento || body.vencimentoConta) : null;
      const ref = String(body.contaRef || body.referenciaConta
        || `compra:${normalizeName(item.name)}:${date}:${round4(total)}:${normalizeName(supplier)}:${qty}`).slice(0, 200);
      const criada = await createEntry(client, {
        companyId, actorId,
        body: {
          tipo: 'pagar',
          descricao: `Compra: ${item.name} (${qty} ${unit})`,
          fornecedor: supplier,
          valor: round4(total),
          vencimento,
          observacoes: String(body.observacaoConta || '').slice(0, 500),
          titularidade: owner,
          origem: 'compra',
          referencia: ref,
        },
      });
      contaAPagar = { id: criada.entry.id, jaExistia: criada.jaExistia, valor: Number(criada.entry.amount), vencimento: criada.entry.due_date || null, titularidade: criada.entry.owner || owner };
    }
    const stats = await priceStats(client, item.id);
    // Fichas que usam este ingrediente: o custo/CMV/margem delas recalcula com o custo novo
    const { rows: fichas } = await client.query(
      `SELECT DISTINCT p.name FROM product_ingredients pi JOIN products p ON p.id = pi.product_id
        WHERE pi.item_id = $1 AND p.company_id = $2 AND p.active ORDER BY p.name`,
      [item.id, companyId]
    );
    await client.query('COMMIT');
    return {
      ...itemSummary(updated, stats), criadoAgora: created, quantidadeComprada: qty,
      viaApelido: viaApelido || (nomeNota && normalizeName(nomeNota) !== normalizeName(item.name) ? nomeNota : null),
      fichasAfetadas: fichas.map((f) => f.name),
      precoUnitario: unitPrice == null ? null : round4(unitPrice),
      precoTotal: total == null ? null : round4(total), fornecedor: supplier,
      data: date, baixaNoPedido: baixas.length > 0, contaAPagar, titularidade: owner, embalagemTrava,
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

// Preço médio de mercado (estimativa) para item sem compra registrada.
// Não mexe no custo real: a ficha usa a estimativa só enquanto não houver compra,
// e a compra real limpa a estimativa. Fonte e data são obrigatórias (nada de preço inventado).
async function setMarketPrice(pool, { companyId, body }) {
  let { item } = await ensureItem(pool, companyId, body, { create: false });
  const unidadePedida = UNITS.includes(body.unidade || body.unit) ? (body.unidade || body.unit) : item.unit;
  if ((body.corrigirUnidade === true || body.unidadeNova) && unidadePedida !== item.unit) {
    await updateItemUnit(pool, { companyId, body: { item: item.name, unidadeNova: body.unidadeNova || unidadePedida } });
    item = (await ensureItem(pool, companyId, { item: item.name }, { create: false })).item;
  }
  const preco = parseNum(body.precoMercado ?? body.precoUnitario ?? body.preco ?? body.valor);
  if (!(preco > 0)) throw httpErr(400, 'Informe o preço médio de mercado (maior que zero)');
  const fonte = String(body.fonte || body.source || '').trim().slice(0, 200);
  if (!fonte) throw httpErr(400, 'Informe a fonte do preço de mercado (onde foi pesquisado)');
  const data = /^\d{4}-\d{2}-\d{2}$/.test(body.data || '') ? body.data : null;
  if (!data) throw httpErr(400, 'Informe a data da pesquisa do preço de mercado (AAAA-MM-DD)');
  const unidade = UNITS.includes(body.unidade || body.unit) ? (body.unidade || body.unit) : item.unit;
  const fator = convert(1, item.unit, unidade);
  if (fator == null) throw httpErr(400, `Unidade do preço (${unidade}) não combina com a unidade do item (${item.unit})`);
  const porUnidadeItem = round4(preco * fator);
  const { rows } = await pool.query(
    `UPDATE items SET market_cost = $2, market_cost_source = $3, market_cost_updated_at = now()
      WHERE id = $1 RETURNING *`,
    [item.id, porUnidadeItem, `mercado (estimativa) · ${fonte} · ${data}`]
  );
  const updated = rows[0];
  const { rows: fichas } = await pool.query(
    `SELECT DISTINCT p.name FROM product_ingredients pi JOIN products p ON p.id = pi.product_id
      WHERE pi.item_id = $1 AND p.company_id = $2 AND p.active ORDER BY p.name`,
    [item.id, companyId]
  );
  return {
    nome: updated.name, unidade: updated.unit,
    custoReal: Number(updated.cost || 0),
    precoMercado: porUnidadeItem, precoMercadoInformado: preco, unidadeInformada: unidade,
    fonte, data, estimativa: !(Number(updated.cost) > 0),
    fichasAfetadas: fichas.map((f) => f.name),
  };
}


// Corrige a unidade de medida de um item (ex.: cadastrado como "unidade" mas comprado por kg).
// Só troca sem conversão quando estoque, mínimo e custos estão zerados; com saldo/custo,
// converte dentro da mesma família e recusa troca entre famílias para não quebrar os números.
async function updateItemUnit(pool, { companyId, body }) {
  const { item } = await ensureItem(pool, companyId, body, { create: false });
  const nova = body.unidadeNova || body.novaUnidade || body.unidade || body.unit;
  if (!UNITS.includes(nova)) throw httpErr(400, `Unidade inválida: ${nova || '(vazia)'}`);
  if (nova === item.unit) return { nome: item.name, unidade: item.unit, unidadeAnterior: item.unit, alterado: false, estoque: Number(item.stock_qty || 0) };
  const fatorQtd = convert(1, item.unit, nova); // quantidade na unidade nova por 1 da antiga
  const temNumeros = Number(item.stock_qty || 0) > 0 || Number(item.stock_min || 0) > 0
    || Number(item.cost || 0) > 0 || Number(item.market_cost || 0) > 0;
  if (fatorQtd == null && temNumeros) {
    throw httpErr(400, `${item.name} tem estoque/custo em ${item.unit}; trocar para ${nova} sem conversão quebraria os números. Zere/ajuste antes ou corrija na tela do item.`);
  }
  const convQtd = (v) => (fatorQtd == null ? Number(v || 0) : round4(Number(v || 0) * fatorQtd));
  const convCusto = (v) => (fatorQtd == null || !(Number(v) > 0) ? Number(v || 0) : round4(Number(v) / fatorQtd));
  const { rows } = await pool.query(
    `UPDATE items SET unit = $2, stock_qty = $3, stock_min = $4, cost = $5, market_cost = $6
      WHERE id = $1 RETURNING *`,
    [item.id, nova, convQtd(item.stock_qty), convQtd(item.stock_min), convCusto(item.cost), convCusto(item.market_cost)]
  );
  const u = rows[0];
  return {
    nome: u.name, unidade: u.unit, unidadeAnterior: item.unit, alterado: true,
    estoque: Number(u.stock_qty || 0), estoqueMinimo: Number(u.stock_min || 0), custo: Number(u.cost || 0),
  };
}

// Custo real de nota antiga: registra o preço que Elvis realmente pagou (data e fornecedor
// da nota) como custo do item e no histórico, SEM fingir compra nova: não soma estoque,
// não gera movimentação de entrada e não dá baixa em pedido. Limpa estimativa de mercado.
async function setHistoricalCost(pool, { companyId, body }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let { item } = await ensureItem(client, companyId, body, { create: false });
    const unidadePreco = UNITS.includes(body.unidade || body.unit) ? (body.unidade || body.unit) : item.unit;
    // Correção de unidade aprovada junto do lançamento (item cadastrado como "unidade", preço por kg)
    if ((body.corrigirUnidade === true || body.unidadeNova) && unidadePreco !== item.unit) {
      await updateItemUnit(client, { companyId, body: { item: item.name, unidadeNova: body.unidadeNova || unidadePreco } });
      item = (await ensureItem(client, companyId, { item: item.name }, { create: false })).item;
    }
    const preco = parseNum(body.precoUnitario ?? body.unitPrice ?? body.preco ?? body.valor);
    if (!(preco > 0)) throw httpErr(400, 'Informe o preço unitário real pago (maior que zero)');
    const data = /^\d{4}-\d{2}-\d{2}$/.test(body.data || '') ? body.data : null;
    if (!data) throw httpErr(400, 'Informe a data da nota (AAAA-MM-DD)');
    const fornecedor = String(body.fornecedor || body.supplier || '').trim().slice(0, 120);
    if (!fornecedor) throw httpErr(400, 'Informe o fornecedor da nota');
    const fator = convert(1, item.unit, unidadePreco);
    if (fator == null) throw httpErr(400, `Unidade do preço (${unidadePreco}) não combina com a unidade do item (${item.unit}); corrija a unidade antes (corrigirUnidade: true)`);
    const porUnidadeItem = round4(preco * fator);
    const qty = parseNum(body.quantidade ?? body.qty) ?? 1;
    if (!(qty > 0)) throw httpErr(400, 'Quantidade da nota inválida');
    const total = parseNum(body.precoTotal ?? body.total) ?? round4(preco * qty);
    const origem = `nota antiga ${data} · ${fornecedor} (custo real, sem entrada de estoque)`;
    const { rows } = await client.query(
      `UPDATE items SET cost = $2, cost_updated_at = now(), cost_source = $3,
              market_cost = 0, market_cost_source = '', market_cost_updated_at = NULL
        WHERE id = $1 RETURNING *`,
      [item.id, porUnidadeItem, origem]
    );
    const updated = rows[0];
    // Histórico idempotente: relançar a mesma nota não duplica o registro
    const { rows: existe } = await client.query(
      `SELECT id FROM price_history WHERE item_id = $1 AND bought_on = $2 AND unit_price = $3 AND supplier = $4 AND source = 'nota-antiga' LIMIT 1`,
      [item.id, data, porUnidadeItem, fornecedor]
    );
    if (!existe[0]) {
      await client.query(
        `INSERT INTO price_history (id, company_id, item_id, bought_on, quantity, unit, unit_price, total_price, supplier, source)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'nota-antiga')`,
        [crypto.randomUUID(), companyId, item.id, data, qty, unidadePreco, porUnidadeItem, round4(total), fornecedor]
      );
    }
    const { rows: fichas } = await client.query(
      `SELECT DISTINCT p.name FROM product_ingredients pi JOIN products p ON p.id = pi.product_id
        WHERE pi.item_id = $1 AND p.company_id = $2 AND p.active ORDER BY p.name`,
      [item.id, companyId]
    );
    await client.query('COMMIT');
    return {
      nome: updated.name, unidade: updated.unit, custo: Number(updated.cost || 0),
      precoUnitario: preco, unidadePreco, data, fornecedor, origem,
      estoque: Number(updated.stock_qty || 0), entradaEstoque: false,
      fichasAfetadas: fichas.map((f) => f.name),
    };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// Custo de embalagem por unidade a partir de compra por caixa/pacote: a compra
// já foi registrada no item de compra (estoque em caixas/pacotes e conta no
// Financeiro). Aqui só liga o custo por unidade ao item usado na ficha técnica,
// para CMV/margem dos canais (iFood e delivery direto) incluírem a embalagem.
// Não soma estoque, não cria compra nem conta: o histórico entra com
// source='custo-embalagem' e fica fora de Compras por data e do gasto semanal
// de embalagem, para não contar a mesma compra duas vezes.
// origem 'informado' (preço que Elvis informou, compra/fornecedor não
// confirmados) vira estimativa marcada (laranja), nunca compra fingida.
async function setPackagingUnitCost(pool, { companyId, body }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { item } = await ensureItem(client, companyId, body, { create: false });
    if (item.unit !== 'unidade') throw httpErr(400, `Item da ficha (${item.name}) está em ${item.unit}, não em unidade; corrija a unidade antes`);
    const precoEmbalagem = parseNum(body.precoEmbalagem ?? body.precoCaixa ?? body.precoPacote);
    const unidades = parseNum(body.unidadesPorEmbalagem ?? body.unidades);
    if (!(precoEmbalagem > 0)) throw httpErr(400, 'Informe o preço da caixa/pacote (maior que zero)');
    if (!(unidades > 0)) throw httpErr(400, 'Informe quantas unidades vêm na caixa/pacote');
    const qtdEmbalagens = parseNum(body.quantidadeEmbalagens ?? body.quantidade) ?? 1;
    if (!(qtdEmbalagens > 0)) throw httpErr(400, 'Quantidade de caixas/pacotes inválida');
    const data = /^\d{4}-\d{2}-\d{2}$/.test(body.data || '') ? body.data : null;
    if (!data) throw httpErr(400, 'Informe a data da compra/preço (AAAA-MM-DD)');
    const fornecedor = String(body.fornecedor || body.supplier || '').trim().slice(0, 120);
    const origemTipo = body.origem === 'informado' ? 'informado' : 'compra';
    if (origemTipo === 'compra' && !fornecedor) throw httpErr(400, 'Informe o fornecedor da compra');
    const custoUnidade = round4(precoEmbalagem / unidades);
    const rotulo = String(body.embalagem || 'caixa/pacote').trim().slice(0, 60);
    let updated; let origem; let estimado = false;
    if (origemTipo === 'informado') {
      estimado = true;
      origem = `preço informado por Elvis em ${data} · ${rotulo} com ${unidades} un a R$ ${precoEmbalagem.toFixed(2)} (compra/fornecedor não confirmados)`;
      const { rows } = await client.query(
        `UPDATE items SET market_cost = $2, market_cost_source = $3, market_cost_updated_at = now()
          WHERE id = $1 RETURNING *`, [item.id, custoUnidade, origem]);
      updated = rows[0];
    } else {
      origem = `compra ${data} · ${fornecedor} · ${rotulo} com ${unidades} un a R$ ${precoEmbalagem.toFixed(2)} (custo por unidade para a ficha, sem duplicar estoque/compra)`;
      const { rows } = await client.query(
        `UPDATE items SET cost = $2, cost_updated_at = now(), cost_source = $3,
                market_cost = 0, market_cost_source = '', market_cost_updated_at = NULL
          WHERE id = $1 RETURNING *`, [item.id, custoUnidade, origem]);
      updated = rows[0];
      const total = round4(precoEmbalagem * qtdEmbalagens);
      const { rows: existe } = await client.query(
        `SELECT id FROM price_history WHERE item_id = $1 AND bought_on = $2 AND unit_price = $3
           AND supplier = $4 AND source = 'custo-embalagem' AND total_price = $5 LIMIT 1`,
        [item.id, data, custoUnidade, fornecedor, total]);
      if (!existe[0]) {
        await client.query(
          `INSERT INTO price_history (id, company_id, item_id, bought_on, quantity, unit, unit_price, total_price, supplier, source)
           VALUES ($1,$2,$3,$4,$5,'unidade',$6,$7,$8,'custo-embalagem')`,
          [crypto.randomUUID(), companyId, item.id, data, unidades * qtdEmbalagens, custoUnidade, total, fornecedor]);
      }
    }
    const { rows: fichas } = await client.query(
      `SELECT DISTINCT p.name FROM product_ingredients pi JOIN products p ON p.id = pi.product_id
        WHERE pi.item_id = $1 AND p.company_id = $2 AND p.active ORDER BY p.name`,
      [item.id, companyId]);
    await client.query('COMMIT');
    return {
      nome: updated.name, unidade: updated.unit, custoUnidade, estimado, origem,
      precoEmbalagem, unidadesPorEmbalagem: unidades, quantidadeEmbalagens: qtdEmbalagens,
      data, fornecedor, estoque: Number(updated.stock_qty || 0), entradaEstoque: false,
      fichasAfetadas: fichas.map((f) => f.name),
    };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}


module.exports = { parseNum, ensureItem, registerPurchase, adjustStock, listStock, priceHistory, priceStats, itemSummary, normalizeName, findByAlias, saveAlias, listAliases, setMarketPrice, updateItemUnit, setHistoricalCost, setPackagingUnitCost };
