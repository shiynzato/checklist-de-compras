'use strict';

// Embalagem com contagem, teto semanal e trava de compra (administradores
// definem o teto e veem valores; a equipe pode contar a quantidade física).
// Contagem física fica separada do estoque do sistema: contar não muda o
// estoque, só mostra a diferença. Ajustar o estoque para a contagem é ação
// separada, só de administrador. Compra de embalagem que estoura o teto da
// semana (segunda a domingo) só registra com aprovação de administrador.
const crypto = require('crypto');
const { parseMoney } = require('./financeiro');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const round2 = (n) => Math.round(n * 100) / 100;
function httpErr(status, msg) { const e = new Error(msg); e.status = status; return e; }
const isDate = (s) => DATE_RE.test(String(s || '')) && !Number.isNaN(new Date(`${s}T12:00:00`).getTime());
const dateStr = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v || '').slice(0, 10));

function weekRange(date) {
  const d = new Date(`${date}T12:00:00Z`);
  const dow = d.getUTCDay(); // 0 domingo
  const monday = new Date(d);
  monday.setUTCDate(d.getUTCDate() - ((dow + 6) % 7));
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  const iso = (x) => x.toISOString().slice(0, 10);
  return { inicio: iso(monday), fim: iso(sunday) };
}

async function getCap(db, companyId) {
  const { rows } = await db.query(
    'SELECT weekly_cap FROM packaging_settings WHERE company_id = $1', [companyId]
  );
  return rows[0] && rows[0].weekly_cap != null ? Number(rows[0].weekly_cap) : null;
}

async function weekSpent(db, companyId, date) {
  const { inicio, fim } = weekRange(date);
  const { rows } = await db.query(
    `SELECT COALESCE(SUM(p.total_price),0) AS total, COUNT(*)::int AS compras
       FROM price_history p JOIN items i ON i.id = p.item_id
      WHERE p.company_id = $1 AND i.category = 'embalagens'
        AND p.bought_on BETWEEN $2 AND $3 AND p.owner = 'pj' AND p.source <> 'custo-embalagem'`,
    [companyId, inicio, fim]
  );
  return { inicio, fim, gasto: round2(Number(rows[0].total)), compras: rows[0].compras };
}

// Trava: chamada antes de registrar a compra de embalagem. Sem teto
// definido, não trava. Com teto, estourar exige aprovação de administrador
// explícita no lançamento (aprovadoAdmin: true) — quem aprova é Elvis/Anney/
// Gustavo, e a compra não entra antes disso.
async function checkPackagingCap(db, { companyId, item, body, total, date }) {
  const categoria = item.category || body.categoria || body.category || '';
  if (categoria !== 'embalagens') return null;
  const cap = await getCap(db, companyId);
  if (cap == null) return null;
  const aprovado = body.aprovadoAdmin === true || body.aprovacaoAdmin === true
    || body.aprovadoAdministrador === true;
  const semana = await weekSpent(db, companyId, date);
  if (total == null) {
    if (!aprovado) {
      throw httpErr(409,
        `Compra de embalagem sem valor total com teto semanal de R$ ${cap.toFixed(2)}: informe o total ou peça aprovação de um administrador (aprovadoAdmin) antes de registrar.`);
    }
    return { teto: cap, ...semana, aprovadoAdmin: true };
  }
  const depois = round2(semana.gasto + total);
  if (depois > cap && !aprovado) {
    throw httpErr(409,
      `Compra de embalagem acima do teto semanal: teto R$ ${cap.toFixed(2)} (${semana.inicio} a ${semana.fim}), já gasto R$ ${semana.gasto.toFixed(2)}, esta compra R$ ${round2(total).toFixed(2)} levaria a R$ ${depois.toFixed(2)}. Peça aprovação de um administrador antes de registrar; com aprovação, relance com aprovadoAdmin: true.`);
  }
  return { teto: cap, ...semana, gastoDepois: depois, aprovadoAdmin: aprovado, acimaDoTeto: depois > cap };
}

async function getPackaging(db, companyId, { date, today, isAdmin }) {
  const dia = date || today;
  if (!isDate(dia)) throw httpErr(400, 'Data inválida (use AAAA-MM-DD)');
  const cap = await getCap(db, companyId);
  const semana = await weekSpent(db, companyId, dia);
  const { rows: items } = await db.query(
    `SELECT i.id, i.name, i.sector, i.unit, i.cost, i.market_cost, i.stock_qty, i.stock_min,
            c.physical_qty, c.system_qty, c.count_date, c.notes AS count_notes
       FROM items i
       LEFT JOIN LATERAL (
         SELECT physical_qty, system_qty, count_date, notes FROM packaging_counts
          WHERE company_id = $1 AND item_id = i.id AND count_date <= $2
          ORDER BY count_date DESC, created_at DESC LIMIT 1
       ) c ON TRUE
      WHERE i.company_id = $1 AND i.active AND i.category = 'embalagens'
      ORDER BY i.sector, i.name`,
    [companyId, dia]
  );
  const itens = items.map((i) => {
    const sistema = Number(i.stock_qty || 0);
    const fisica = i.physical_qty == null ? null : Number(i.physical_qty);
    return {
      itemId: i.id, nome: i.name, setor: i.sector, unidade: i.unit,
      estoqueSistema: sistema,
      estoqueMinimo: Number(i.stock_min || 0),
      contagemFisica: fisica,
      contagemData: i.count_date ? dateStr(i.count_date) : null,
      diferenca: fisica == null ? null : Math.round((fisica - sistema) * 1000) / 1000,
      custo: isAdmin ? (Number(i.cost || 0) > 0 ? Number(i.cost) : Number(i.market_cost || 0)) : null,
      semCusto: !(Number(i.cost) > 0) && !(Number(i.market_cost) > 0),
    };
  });
  // Consumo por pedido: gasto de embalagem da semana dividido pelos pedidos
  // registrados em Vendas na mesma semana. Sem venda registrada, sem número.
  const { rows: vendas } = await db.query(
    `SELECT COALESCE(SUM(orders),0)::int AS pedidos, COUNT(*)::int AS lancamentos
       FROM sales_entries
      WHERE company_id = $1 AND sale_date BETWEEN $2 AND $3 AND orders IS NOT NULL`,
    [companyId, semana.inicio, semana.fim]
  );
  const pedidos = vendas[0].lancamentos > 0 ? vendas[0].pedidos : null;
  return {
    data: dia, hoje: today,
    semana: { inicio: semana.inicio, fim: semana.fim },
    tetoSemanal: isAdmin ? cap : null,
    gastoSemana: isAdmin ? semana.gasto : null,
    comprasSemana: isAdmin ? semana.compras : null,
    restanteTeto: isAdmin && cap != null ? round2(cap - semana.gasto) : null,
    pctTeto: isAdmin && cap > 0 ? Math.round((semana.gasto / cap) * 1000) / 10 : null,
    acimaDoTeto: isAdmin && cap != null ? semana.gasto > cap : null,
    pedidosSemana: pedidos,
    consumoPorPedido: isAdmin && pedidos > 0 ? round2(semana.gasto / pedidos) : null,
    itens,
    resumo: {
      itens: itens.length,
      contados: itens.filter((i) => i.contagemFisica != null).length,
      comDiferenca: itens.filter((i) => i.diferenca != null && i.diferenca !== 0).length,
      semCusto: itens.filter((i) => i.semCusto).length,
    },
  };
}

async function setCap(db, companyId, capRaw, actorId) {
  const cap = capRaw == null || capRaw === '' ? null : parseMoney(capRaw);
  if (cap != null && !(cap >= 0)) throw httpErr(400, 'Teto semanal inválido');
  await db.query(
    `INSERT INTO packaging_settings (company_id, weekly_cap, updated_by, updated_at)
     VALUES ($1,$2,$3,now())
     ON CONFLICT (company_id) DO UPDATE
       SET weekly_cap = EXCLUDED.weekly_cap, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [companyId, cap == null ? null : round2(cap), actorId || null]
  );
  return cap == null ? null : round2(cap);
}

// Contagem física: grava a quantidade contada e o estoque do sistema no
// momento, sem mudar o estoque. Ajuste do estoque para a contagem só com
// ajustarEstoque=true e administrador.
async function saveCounts(db, { companyId, actorId, isAdmin, body, today }) {
  const b = body || {};
  const date = String(b.data || b.date || today).slice(0, 10);
  if (!isDate(date)) throw httpErr(400, 'Data da contagem inválida (use AAAA-MM-DD)');
  if (date > today) throw httpErr(400, 'Data da contagem não pode ser futura');
  const list = Array.isArray(b.contagens) ? b.contagens : Array.isArray(b.itens) ? b.itens : [];
  if (!list.length) throw httpErr(400, 'Informe pelo menos uma contagem');
  const ajustar = b.ajustarEstoque === true;
  if (ajustar && !isAdmin) throw httpErr(403, 'Ajustar o estoque do sistema para a contagem é só para administradores');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const salvas = [];
    for (const x of list) {
      const itemId = String(x.itemId || x.id || '');
      const fisicaRaw = x.quantidadeFisica ?? x.fisica ?? x.quantidade;
      if (fisicaRaw == null || fisicaRaw === '') continue;
      const fisica = Number(String(fisicaRaw).replace(',', '.'));
      if (!Number.isFinite(fisica) || fisica < 0) throw httpErr(400, 'Quantidade contada inválida');
      const { rows } = await client.query(
        `SELECT id, name, unit, stock_qty FROM items
          WHERE id = $1 AND company_id = $2 AND active AND category = 'embalagens'`,
        [itemId, companyId]
      );
      if (!rows[0]) throw httpErr(404, 'Item de embalagem não encontrado');
      const item = rows[0];
      const sistema = Number(item.stock_qty || 0);
      await client.query(
        `INSERT INTO packaging_counts
           (id, company_id, count_date, item_id, physical_qty, system_qty, notes, counted_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (company_id, count_date, item_id)
         DO UPDATE SET physical_qty = EXCLUDED.physical_qty,
                       system_qty = EXCLUDED.system_qty,
                       notes = EXCLUDED.notes, counted_by = EXCLUDED.counted_by,
                       created_at = now()`,
        [crypto.randomUUID(), companyId, date, itemId, fisica, sistema,
         String(x.observacoes || b.observacoes || '').slice(0, 500), actorId || null]
      );
      if (ajustar && fisica !== sistema) {
        await client.query('UPDATE items SET stock_qty = $2 WHERE id = $1', [itemId, fisica]);
        await client.query(
          `INSERT INTO stock_moves (id, company_id, item_id, kind, quantity, balance_after, note, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [crypto.randomUUID(), companyId, itemId, fisica >= sistema ? 'entrada' : 'saida',
           Math.round((fisica - sistema) * 1000) / 1000, fisica,
           `Ajuste pela contagem física de embalagem de ${date}`, actorId || null]
        );
      }
      salvas.push({
        itemId, nome: item.name, unidade: item.unit,
        contagemFisica: fisica, estoqueSistema: sistema,
        diferenca: Math.round((fisica - sistema) * 1000) / 1000,
        estoqueAjustado: ajustar && fisica !== sistema,
      });
    }
    if (!salvas.length) throw httpErr(400, 'Informe pelo menos uma contagem com quantidade');
    await client.query('COMMIT');
    return { data: date, contagens: salvas, estoqueAjustado: ajustar };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

function registerEmbalagemRoutes(app, { pool, auth, requireRole, requireCompany, audit, todayISO }) {
  app.get('/api/embalagem', auth, async (req, res) => {
    requireCompany(req);
    res.json(await getPackaging(pool, req.user.companyId, {
      date: req.query.data || req.query.date, today: todayISO(),
      isAdmin: req.user.role === 'admin',
    }));
  });

  app.put('/api/admin/embalagem/teto', auth, requireRole('admin'), async (req, res) => {
    requireCompany(req);
    const cap = await setCap(pool, req.user.companyId,
      req.body.tetoSemanal ?? req.body.teto ?? req.body.weeklyCap, req.user.id);
    await audit(req.user, 'embalagem_teto', cap == null ? 'Teto semanal de embalagem removido' : `Teto semanal de embalagem: R$ ${cap.toFixed(2)}`);
    res.json({
      ok: true, tetoSemanal: cap,
      embalagem: await getPackaging(pool, req.user.companyId, { today: todayISO(), isAdmin: true }),
    });
  });

  app.post('/api/embalagem/contagem', auth, async (req, res) => {
    requireCompany(req);
    const r = await saveCounts(pool, {
      companyId: req.user.companyId, actorId: req.user.id,
      isAdmin: req.user.role === 'admin', body: req.body || {}, today: todayISO(),
    });
    await audit(req.user, 'embalagem_contagem',
      `Contagem física de embalagem ${r.data}: ${r.contagens.length} item(ns)${r.estoqueAjustado ? ' · estoque do sistema ajustado' : ' · estoque do sistema sem mudança'}`);
    res.status(201).json({ ok: true, ...r });
  });
}

module.exports = {
  registerEmbalagemRoutes, getPackaging, setCap, saveCounts,
  checkPackagingCap, weekRange, weekSpent, getCap,
};
