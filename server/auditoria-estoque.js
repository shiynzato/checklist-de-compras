'use strict';

// Auditoria de estoque (pedido do Elvis em 29/12/2026): uma tela só para
// visualizar a quantidade de estoque de TODOS os itens e fazer a contagem
// física real. A conciliação compara a contagem com o estoque do sistema no
// momento da contagem (system_qty guardado junto) e mostra a diferença item a
// item e em reais (diferença × custo, só para administradores).
// Contar NÃO muda o estoque do sistema. Ajustar o estoque para a contagem é
// ação separada, só de administrador, e fica registrada como movimento de
// estoque ("Ajuste pela auditoria de estoque de <data>"), rastreável.
const crypto = require('crypto');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const round2 = (n) => Math.round(n * 100) / 100;
const round3 = (n) => Math.round(n * 1000) / 1000;
function httpErr(status, msg) { const e = new Error(msg); e.status = status; return e; }
const isDate = (s) => DATE_RE.test(String(s || '')) && !Number.isNaN(new Date(`${s}T12:00:00`).getTime());
const dateStr = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v || '').slice(0, 10));

async function getStockAudit(db, companyId, { date, today, isAdmin }) {
  const dia = date || today;
  if (!isDate(dia)) throw httpErr(400, 'Data inválida (use AAAA-MM-DD)');
  const { rows: items } = await db.query(
    `SELECT i.id, i.name, i.sector, i.group_name, i.unit, i.cost, i.market_cost, i.stock_qty, i.stock_min,
            c.physical_qty, c.system_qty, c.count_date, c.adjusted
       FROM items i
       LEFT JOIN LATERAL (
         SELECT physical_qty, system_qty, count_date, adjusted FROM stock_counts
          WHERE company_id = $1 AND item_id = i.id AND count_date <= $2
          ORDER BY count_date DESC, created_at DESC LIMIT 1
       ) c ON TRUE
      WHERE i.company_id = $1 AND i.active AND i.kind = 'estoque'
      ORDER BY i.group_name, i.name`,
    [companyId, dia]
  );
  const itens = items.map((i) => {
    const sistema = Number(i.stock_qty || 0);
    const fisica = i.physical_qty == null ? null : Number(i.physical_qty);
    const sistemaNaContagem = i.system_qty == null ? null : Number(i.system_qty);
    const custo = Number(i.cost || 0) > 0 ? Number(i.cost) : Number(i.market_cost || 0);
    // Conciliação: a diferença é da contagem contra o sistema NA HORA da
    // contagem — o estoque pode ter andado depois, e a diferença daquela
    // contagem não muda por causa disso.
    const diferenca = fisica == null ? null : round3(fisica - sistemaNaContagem);
    return {
      itemId: i.id, nome: i.name, setor: i.sector, grupo: i.group_name, unidade: i.unit,
      estoqueSistema: sistema,
      estoqueMinimo: Number(i.stock_min || 0),
      contagemFisica: fisica,
      contagemData: i.count_date ? dateStr(i.count_date) : null,
      sistemaNaContagem,
      contagemAjustada: i.adjusted === true,
      diferenca,
      custo: isAdmin ? (custo > 0 ? custo : null) : null,
      semCusto: !(custo > 0),
      impacto: isAdmin && diferenca != null && custo > 0 ? round2(diferenca * custo) : null,
    };
  });
  const comDiferenca = itens.filter((i) => i.diferenca != null && i.diferenca !== 0);
  return {
    data: dia, hoje: today,
    itens,
    resumo: {
      itens: itens.length,
      contados: itens.filter((i) => i.contagemFisica != null).length,
      comDiferenca: comDiferenca.length,
      semCusto: itens.filter((i) => i.semCusto).length,
      impactoTotal: isAdmin ? round2(comDiferenca.reduce((s, i) => s + (i.impacto || 0), 0)) : null,
    },
  };
}

// Grava a contagem física e o estoque do sistema no momento, sem mudar o
// estoque. Ajuste do estoque para a contagem só com ajustarEstoque=true e
// administrador; o ajuste vira movimento de estoque com a diferença absoluta.
async function saveStockAudit(db, { companyId, actorId, isAdmin, body, today }) {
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
          WHERE id = $1 AND company_id = $2 AND active AND kind = 'estoque'`,
        [itemId, companyId]
      );
      if (!rows[0]) throw httpErr(404, 'Item de estoque não encontrado');
      const item = rows[0];
      const sistema = Number(item.stock_qty || 0);
      const ajustado = ajustar && fisica !== sistema;
      await client.query(
        `INSERT INTO stock_counts
           (id, company_id, count_date, item_id, physical_qty, system_qty, adjusted, notes, counted_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (company_id, count_date, item_id)
         DO UPDATE SET physical_qty = EXCLUDED.physical_qty,
                       system_qty = EXCLUDED.system_qty,
                       adjusted = EXCLUDED.adjusted,
                       notes = EXCLUDED.notes, counted_by = EXCLUDED.counted_by,
                       created_at = now()`,
        [crypto.randomUUID(), companyId, date, itemId, fisica, sistema, ajustado,
         String(x.observacoes || b.observacoes || '').slice(0, 500), actorId || null]
      );
      if (ajustado) {
        await client.query('UPDATE items SET stock_qty = $2 WHERE id = $1', [itemId, fisica]);
        await client.query(
          `INSERT INTO stock_moves (id, company_id, item_id, kind, quantity, balance_after, note, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [crypto.randomUUID(), companyId, itemId, fisica > sistema ? 'entrada' : 'saida',
           Math.abs(round3(fisica - sistema)), fisica,
           `Ajuste pela auditoria de estoque de ${date} (sistema ${sistema}, contado ${fisica})`, actorId || null]
        );
      }
      salvas.push({
        itemId, nome: item.name, unidade: item.unit,
        contagemFisica: fisica, estoqueSistema: sistema,
        diferenca: round3(fisica - sistema),
        estoqueAjustado: ajustado,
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

function registerStockAuditRoutes(app, { pool, auth, requireRole, requireCompany, audit, todayISO }) {
  app.get('/api/estoque/auditoria', auth, async (req, res) => {
    requireCompany(req);
    res.json(await getStockAudit(pool, req.user.companyId, {
      date: req.query.data || req.query.date, today: todayISO(),
      isAdmin: req.user.role === 'admin',
    }));
  });

  app.post('/api/estoque/auditoria/contagem', auth, async (req, res) => {
    requireCompany(req);
    const r = await saveStockAudit(pool, {
      companyId: req.user.companyId, actorId: req.user.id,
      isAdmin: req.user.role === 'admin', body: req.body || {}, today: todayISO(),
    });
    await audit(req.user, 'estoque_auditoria',
      `Auditoria de estoque ${r.data}: ${r.contagens.length} item(ns) contados, ${r.contagens.filter((c) => c.diferenca !== 0).length} com diferença${r.estoqueAjustado ? ' · estoque do sistema ajustado para a contagem' : ' · estoque do sistema sem mudança'}`);
    res.status(201).json({ ok: true, ...r });
  });
}

module.exports = { registerStockAuditRoutes, getStockAudit, saveStockAudit };
