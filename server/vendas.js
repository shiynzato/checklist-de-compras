'use strict';

// Vendas e repasse por canal, turno e empresa (somente administradores, PJ).
// Fase de relatórios: registra o que entrou para enxergar lucro; não muda preço.
// Venda bruta fica separada do repasse líquido. Repasse real do iFood informado
// vira conta a receber no Financeiro PJ, sem duplicar; sem repasse informado,
// o líquido é só estimativa pela hipótese de desconto da empresa, marcada.
const crypto = require('crypto');
const { createEntry, parseMoney } = require('./financeiro');

const CHANNELS = { ifood: 'iFood', anotaai: 'Anota Aí', whatsapp: 'WhatsApp', balcao: 'Balcão', saipos: 'Saipos', telefone: 'Telefone', outro: 'Outro' };
const PLATFORMS = { saipos: 'Saipos', anotaai: 'Anota Aí', ifood: 'iFood', manual: 'Manual', outro: 'Outro' };
const UNITS = { brilhante: 'Brilhante', caranda: 'Carandá', oyakisoba: 'Oyakisoba', 'monte-castelo': 'Monte Castelo' };
const SHIFTS = { almoco: 'Almoço', janta: 'Janta' };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const round2 = (n) => Math.round(n * 100) / 100;
function httpErr(status, msg) { const e = new Error(msg); e.status = status; return e; }
const isDate = (s) => DATE_RE.test(String(s || '')) && !Number.isNaN(new Date(`${s}T12:00:00`).getTime());
const dateStr = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v || '').slice(0, 10));

function validateSale(body, today) {
  const b = body || {};
  const date = String(b.data || b.saleDate || b.sale_date || today).slice(0, 10);
  if (!isDate(date)) throw httpErr(400, 'Data da venda inválida (use AAAA-MM-DD)');
  if (date > today) throw httpErr(400, 'Data da venda não pode ser futura');
  const channelRaw = String(b.canal || b.channel || '').trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, '');
  const channel = { ifood: 'ifood', anotaai: 'anotaai', whatsapp: 'whatsapp', balcao: 'balcao', saipos: 'saipos', telefone: 'telefone', outro: 'outro' }[channelRaw];
  if (!channel) throw httpErr(400, 'Canal inválido (iFood, Anota Aí, WhatsApp, balcão, Saipos ou telefone)');
  const shiftRaw = String(b.turno || b.shift || '').trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const shift = { almoco: 'almoco', janta: 'janta', noite: 'janta' }[shiftRaw];
  if (!shift) throw httpErr(400, 'Turno inválido (almoço ou janta)');
  const gross = parseMoney(b.bruto ?? b.valorBruto ?? b.gross ?? b.valor);
  if (gross == null || !(gross >= 0)) throw httpErr(400, 'Informe a venda bruta (zero ou maior)');
  const ordersRaw = b.pedidos ?? b.orders;
  const orders = ordersRaw == null || ordersRaw === '' ? null : Number(ordersRaw);
  if (orders != null && (!Number.isInteger(orders) || orders < 0)) throw httpErr(400, 'Pedidos deve ser um número inteiro (zero ou maior)');
  const net = parseMoney(b.liquido ?? b.repasseLiquido ?? b.net ?? b.repasse);
  if (net != null && !(net >= 0)) throw httpErr(400, 'Repasse líquido inválido');
  if (net != null && net > gross + 0.005) throw httpErr(400, 'Repasse líquido maior que a venda bruta: confira os valores');
  const payoutRaw = b.dataRepasse ?? b.payoutDate ?? b.payout_date ?? null;
  const payoutDate = payoutRaw ? String(payoutRaw).slice(0, 10) : null;
  if (payoutDate && !isDate(payoutDate)) throw httpErr(400, 'Data do repasse inválida (use AAAA-MM-DD)');
  const norm = (x) => String(x || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, '');
  const platformRaw = norm(b.plataforma || b.platform || b.origemPlataforma || '');
  const platform = platformRaw ? ({ saipos: 'saipos', anotaai: 'anotaai', ifood: 'ifood', manual: 'manual', outro: 'outro' }[platformRaw] || null) : '';
  if (platformRaw && !platform) throw httpErr(400, 'Plataforma inválida (Saipos, Anota Aí, iFood ou manual)');
  const unitRaw = String(b.unidade || b.unit || b.loja || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '-');
  const unit = unitRaw ? ({ brilhante: 'brilhante', caranda: 'caranda', oyakisoba: 'oyakisoba', 'monte-castelo': 'monte-castelo', montecastelo: 'monte-castelo' }[unitRaw] || null) : '';
  if (unitRaw && !unit) throw httpErr(400, 'Unidade inválida (Brilhante, Carandá, Oyakisoba ou Monte Castelo)');
  const fees = parseMoney(b.taxas ?? b.fees ?? b.taxa);
  if (fees != null && !(fees >= 0)) throw httpErr(400, 'Taxas inválidas');
  const discounts = parseMoney(b.descontos ?? b.discounts ?? b.desconto);
  if (discounts != null && !(discounts >= 0)) throw httpErr(400, 'Descontos inválidos');
  return {
    date, channel, shift, gross: round2(gross), orders,
    platform: platform || '', unit: unit || '',
    paymentMethod: String(b.formaPagamento || b.paymentMethod || b.pagamento || '').trim().slice(0, 60),
    fees: fees == null ? null : round2(fees),
    discounts: discounts == null ? null : round2(discounts),
    source: String(b.origem || b.source || (platform ? platform : 'manual')).trim().slice(0, 60) || 'manual',
    sourceRef: String(b.referencia || b.sourceRef || b.source_ref || b.idExterno || '').trim().slice(0, 200) || null,
    receivableExpected: !!(b.gerarContaReceber ?? b.receivableExpected ?? false),
    net: net == null ? null : round2(net), payoutDate,
    notes: String(b.observacoes || b.notes || b.observacao || '').trim().slice(0, 500),
  };
}

function saleJson(r, descontoPct, descontoConfirmado) {
  const gross = Number(r.gross_amount);
  const net = r.net_amount == null ? null : Number(r.net_amount);
  const estimado = net == null && r.channel === 'ifood'
    ? round2(gross * (1 - descontoPct / 100)) : null;
  return {
    id: r.id,
    data: dateStr(r.sale_date),
    canal: r.channel,
    canalRotulo: CHANNELS[r.channel] || r.channel,
    turno: r.shift,
    turnoRotulo: SHIFTS[r.shift] || r.shift,
    bruto: gross,
    pedidos: r.orders == null ? null : Number(r.orders),
    ticketMedio: r.orders > 0 ? round2(gross / Number(r.orders)) : null,
    liquido: net,
    liquidoEstimado: estimado,
    liquidoEstimadoHipótese: estimado != null && !descontoConfirmado,
    descontoRealPct: net != null && gross > 0 ? Math.round((1 - net / gross) * 1000) / 10 : null,
    dataRepasse: r.payout_date ? dateStr(r.payout_date) : null,
    contaReceberId: r.financial_entry_id || null,
    plataforma: r.platform || '', plataformaRotulo: PLATFORMS[r.platform] || r.platform || '',
    unidade: r.unit || '', unidadeRotulo: UNITS[r.unit] || r.unit || '',
    formaPagamento: r.payment_method || '',
    taxas: r.fees_amount == null ? null : Number(r.fees_amount),
    descontos: r.discounts_amount == null ? null : Number(r.discounts_amount),
    origem: r.source || 'manual', referencia: r.source_ref || null,
    observacoes: r.notes || '',
    criadoEm: r.created_at,
  };
}

// Repasse real do iFood -> conta a receber PJ, uma só por venda (referência
// determinística). Editar o líquido atualiza a conta ainda não recebida;
// apagar o líquido apaga a conta ainda não recebida. Conta já recebida nunca
// é apagada nem alterada por aqui.
async function syncReceivable(db, { companyId, actorId, sale }) {
  const ref = `repasse-${sale.platform || sale.channel}:venda:${sale.id}`;
  const { rows: existe } = await db.query(
    'SELECT * FROM financial_entries WHERE company_id = $1 AND source_ref = $2 LIMIT 1',
    [companyId, ref]
  );
  const atual = existe[0] || null;
  const deveExistir = (sale.channel === 'ifood' || sale.receivable_expected) && sale.net_amount != null && Number(sale.net_amount) > 0;
  if (!deveExistir) {
    if (atual && !atual.paid_at) {
      await db.query('DELETE FROM financial_entries WHERE id = $1', [atual.id]);
      await db.query('UPDATE sales_entries SET financial_entry_id = NULL WHERE id = $1', [sale.id]);
      return null;
    }
    return atual ? atual.id : null;
  }
  if (!atual) {
    const criada = await createEntry(db, {
      companyId, actorId,
      body: {
        tipo: 'receber', cliente: PLATFORMS[sale.platform] || CHANNELS[sale.channel] || 'Repasse',
        descricao: `Repasse ${PLATFORMS[sale.platform] || CHANNELS[sale.channel] || ''} · venda de ${dateStr(sale.sale_date)} (${SHIFTS[sale.shift] || sale.shift})`,
        valor: Number(sale.net_amount),
        vencimento: sale.payout_date ? dateStr(sale.payout_date) : null,
        titularidade: 'pj', origem: `repasse-${sale.platform || sale.channel}`, referencia: ref,
        observacoes: `Venda bruta R$ ${Number(sale.gross_amount).toFixed(2)} · repasse líquido informado`,
      },
    });
    await db.query('UPDATE sales_entries SET financial_entry_id = $2 WHERE id = $1', [sale.id, criada.entry.id]);
    return criada.entry.id;
  }
  if (!atual.paid_at) {
    await db.query(
      `UPDATE financial_entries SET amount = $2, due_date = $3, updated_at = now()
        WHERE id = $1 AND paid_at IS NULL`,
      [atual.id, Number(sale.net_amount), sale.payout_date ? dateStr(sale.payout_date) : null]
    );
  }
  await db.query('UPDATE sales_entries SET financial_entry_id = $2 WHERE id = $1', [sale.id, atual.id]);
  return atual.id;
}

async function companyDiscount(db, companyId) {
  const { rows } = await db.query(
    'SELECT name, slug, cnpj, ifood_discount_pct, ifood_discount_confirmed FROM companies WHERE id = $1',
    [companyId]
  );
  const c = rows[0] || {};
  return {
    empresa: { nome: c.name || '', codigo: c.slug || '', cnpj: c.cnpj || '' },
    descontoPct: Number(c.ifood_discount_pct ?? 23),
    descontoConfirmado: !!c.ifood_discount_confirmed,
  };
}

async function listSales(db, companyId, { date, today }) {
  const dia = date || today;
  if (!isDate(dia)) throw httpErr(400, 'Data inválida (use AAAA-MM-DD)');
  const { empresa, descontoPct, descontoConfirmado } = await companyDiscount(db, companyId);
  const { rows } = await db.query(
    `SELECT * FROM sales_entries WHERE company_id = $1 AND sale_date = $2
      ORDER BY shift, channel, created_at`,
    [companyId, dia]
  );
  const vendas = rows.map((r) => saleJson(r, descontoPct, descontoConfirmado));
  const soma = (list, campo) => round2(list.reduce((s, v) => s + (Number(v[campo]) || 0), 0));
  const grupo = (chave, rotulos) => Object.fromEntries(Object.keys(rotulos).map((k) => {
    const list = vendas.filter((v) => v[chave] === k);
    return [k, {
      rotulo: rotulos[k], lancamentos: list.length,
      bruto: soma(list, 'bruto'),
      pedidos: list.some((v) => v.pedidos != null) ? list.reduce((s, v) => s + (v.pedidos || 0), 0) : null,
      liquidoInformado: soma(list.filter((v) => v.liquido != null), 'liquido'),
      liquidoEstimado: soma(list.filter((v) => v.liquidoEstimado != null), 'liquidoEstimado'),
    }];
  }));
  const { rows: fech } = await db.query(
    `SELECT dc.closed_at, dc.notes, u.name AS closed_by_name
       FROM day_closures dc LEFT JOIN users u ON u.id = dc.closed_by
      WHERE dc.company_id = $1 AND dc.close_date = $2`,
    [companyId, dia]
  );
  const pedidosTotal = vendas.some((v) => v.pedidos != null)
    ? vendas.reduce((s, v) => s + (v.pedidos || 0), 0) : null;
  const brutoTotal = soma(vendas, 'bruto');
  return {
    empresa, data: dia, hoje: today,
    ifoodDescontoPct: descontoPct,
    ifoodDescontoConfirmado: descontoConfirmado,
    avisoDesconto: descontoConfirmado ? ''
      : `Líquido do iFood sem repasse informado é estimativa pela hipótese de ${String(descontoPct).replace('.', ',')}% — informe o repasse real para virar número confirmado e conta a receber.`,
    vendas,
    totais: {
      bruto: brutoTotal,
      pedidos: pedidosTotal,
      ticketMedio: pedidosTotal > 0 ? round2(brutoTotal / pedidosTotal) : null,
      liquidoInformado: soma(vendas.filter((v) => v.liquido != null), 'liquido'),
      liquidoEstimado: soma(vendas.filter((v) => v.liquidoEstimado != null), 'liquidoEstimado'),
      lancamentos: vendas.length,
      taxas: soma(vendas.filter((v) => v.taxas != null), 'taxas'),
      descontos: soma(vendas.filter((v) => v.descontos != null), 'descontos'),
    },
    porCanal: grupo('canal', CHANNELS),
    porPlataforma: grupo('plataforma', PLATFORMS),
    porUnidade: grupo('unidade', UNITS),
    porTurno: grupo('turno', SHIFTS),
    fechamento: fech[0] ? {
      fechado: true, fechadoEm: fech[0].closed_at,
      fechadoPor: fech[0].closed_by_name || '', observacoes: fech[0].notes || '',
    } : { fechado: false },
  };
}

async function createSale(db, { companyId, actorId, body, today }) {
  const v = validateSale(body, today);
  // Idempotente por referencia de origem: reimportar o mesmo fechamento
  // (ex.: saipos:2026-12-20:brilhante:janta) atualiza, nunca duplica.
  if (v.sourceRef) {
    const { rows: existe } = await db.query(
      'SELECT id FROM sales_entries WHERE company_id = $1 AND source_ref = $2 LIMIT 1',
      [companyId, v.sourceRef]);
    if (existe[0]) {
      const venda = await updateSale(db, { companyId, actorId, id: existe[0].id, body, today });
      return { ...venda, jaExistia: true, atualizado: true };
    }
  }
  const id = crypto.randomUUID();
  const { rows } = await db.query(
    `INSERT INTO sales_entries
       (id, company_id, sale_date, channel, shift, gross_amount, orders, net_amount, payout_date, notes, created_by,
        platform, unit, payment_method, fees_amount, discounts_amount, source, source_ref, receivable_expected)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING *`,
    [id, companyId, v.date, v.channel, v.shift, v.gross, v.orders, v.net, v.payoutDate, v.notes, actorId || null,
     v.platform, v.unit, v.paymentMethod, v.fees, v.discounts, v.source, v.sourceRef, v.receivableExpected]
  );
  await syncReceivable(db, { companyId, actorId, sale: rows[0] });
  const { rows: final } = await db.query('SELECT * FROM sales_entries WHERE id = $1', [id]);
  const { descontoPct, descontoConfirmado } = await companyDiscount(db, companyId);
  return saleJson(final[0], descontoPct, descontoConfirmado);
}

async function updateSale(db, { companyId, actorId, id, body, today }) {
  const { rows: atualRows } = await db.query(
    'SELECT * FROM sales_entries WHERE id = $1 AND company_id = $2', [id, companyId]
  );
  if (!atualRows[0]) throw httpErr(404, 'Lançamento de venda não encontrado');
  const a = atualRows[0];
  const merged = {
    data: body.data ?? dateStr(a.sale_date),
    canal: body.canal ?? a.channel,
    turno: body.turno ?? a.shift,
    bruto: body.bruto ?? Number(a.gross_amount),
    pedidos: body.pedidos === undefined ? a.orders : body.pedidos,
    liquido: body.liquido === undefined ? (a.net_amount == null ? null : Number(a.net_amount)) : body.liquido,
    dataRepasse: body.dataRepasse === undefined ? (a.payout_date ? dateStr(a.payout_date) : null) : body.dataRepasse,
    observacoes: body.observacoes ?? a.notes,
    plataforma: body.plataforma ?? a.platform ?? '',
    unidade: body.unidade ?? a.unit ?? '',
    formaPagamento: body.formaPagamento ?? a.payment_method ?? '',
    taxas: body.taxas === undefined ? (a.fees_amount == null ? null : Number(a.fees_amount)) : body.taxas,
    descontos: body.descontos === undefined ? (a.discounts_amount == null ? null : Number(a.discounts_amount)) : body.descontos,
    origem: body.origem ?? a.source ?? 'manual',
    referencia: body.referencia ?? a.source_ref ?? null,
    gerarContaReceber: body.gerarContaReceber ?? a.receivable_expected ?? false,
  };
  const v = validateSale(merged, today);
  const { rows } = await db.query(
    `UPDATE sales_entries SET sale_date=$3, channel=$4, shift=$5, gross_amount=$6,
            orders=$7, net_amount=$8, payout_date=$9, notes=$10, platform=$11, unit=$12,
            payment_method=$13, fees_amount=$14, discounts_amount=$15, source=$16,
            source_ref=$17, receivable_expected=$18, updated_at=now()
      WHERE id=$1 AND company_id=$2 RETURNING *`,
    [id, companyId, v.date, v.channel, v.shift, v.gross, v.orders, v.net, v.payoutDate, v.notes,
     v.platform, v.unit, v.paymentMethod, v.fees, v.discounts, v.source, v.sourceRef, v.receivableExpected]
  );
  await syncReceivable(db, { companyId, actorId, sale: rows[0] });
  const { rows: final } = await db.query('SELECT * FROM sales_entries WHERE id = $1', [id]);
  const { descontoPct, descontoConfirmado } = await companyDiscount(db, companyId);
  return saleJson(final[0], descontoPct, descontoConfirmado);
}

async function deleteSale(db, { companyId, id }) {
  const { rows } = await db.query(
    'SELECT * FROM sales_entries WHERE id = $1 AND company_id = $2', [id, companyId]
  );
  if (!rows[0]) throw httpErr(404, 'Lançamento de venda não encontrado');
  const sale = rows[0];
  // Conta a receber já recebida é histórico: não apaga junto com a venda.
  if (sale.financial_entry_id) {
    const { rows: conta } = await db.query(
      'SELECT paid_at FROM financial_entries WHERE id = $1', [sale.financial_entry_id]
    );
    if (conta[0] && conta[0].paid_at) {
      throw httpErr(409, 'Este repasse já foi recebido no Financeiro. Desfaça a baixa lá antes de excluir a venda.');
    }
    await db.query('DELETE FROM financial_entries WHERE id = $1 AND paid_at IS NULL', [sale.financial_entry_id]);
  }
  await db.query('DELETE FROM sales_entries WHERE id = $1 AND company_id = $2', [id, companyId]);
  return sale;
}

function registerVendasRoutes(app, { pool, auth, requireRole, requireCompany, audit, todayISO }) {
  const adminOnly = [auth, requireRole('admin')];
  const rotulo = (v) => `${v.canalRotulo} ${v.turnoRotulo} ${v.data}: bruto R$ ${v.bruto.toFixed(2)}${v.liquido != null ? ` · líquido R$ ${v.liquido.toFixed(2)}` : ''}`;

  app.get('/api/admin/vendas', ...adminOnly, async (req, res) => {
    requireCompany(req);
    res.json(await listSales(pool, req.user.companyId, {
      date: req.query.data || req.query.date, today: todayISO(),
    }));
  });

  app.post('/api/admin/vendas', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const venda = await createSale(pool, {
      companyId: req.user.companyId, actorId: req.user.id, body: req.body || {}, today: todayISO(),
    });
    await audit(req.user, 'venda_registrada', rotulo(venda));
    res.status(201).json({ ok: true, venda });
  });

  app.put('/api/admin/vendas/:id', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const venda = await updateSale(pool, {
      companyId: req.user.companyId, actorId: req.user.id, id: req.params.id, body: req.body || {}, today: todayISO(),
    });
    await audit(req.user, 'venda_editada', rotulo(venda));
    res.json({ ok: true, venda });
  });

app.delete('/api/admin/vendas/fechamento', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const date = String(req.query.data || todayISO()).slice(0, 10);
    if (!isDate(date)) throw httpErr(400, 'Data inválida (use AAAA-MM-DD)');
    await pool.query('DELETE FROM day_closures WHERE company_id = $1 AND close_date = $2',
      [req.user.companyId, date]);
    await audit(req.user, 'dia_reaberto', `Reabertura do dia ${date}`);
    res.json(await listSales(pool, req.user.companyId, { date, today: todayISO() }));
  });

  app.delete('/api/admin/vendas/:id', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const sale = await deleteSale(pool, { companyId: req.user.companyId, id: req.params.id });
    await audit(req.user, 'venda_excluida', `${CHANNELS[sale.channel]} ${dateStr(sale.sale_date)} bruto R$ ${Number(sale.gross_amount).toFixed(2)}`);
    res.json({ ok: true });
  });

  // Fechamento do dia simples: marca o dia como fechado (não trava edição;
  // serve para administradores saberem que o dia já foi conferido).
  app.post('/api/admin/vendas/fechamento', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const date = String(req.body.data || todayISO()).slice(0, 10);
    if (!isDate(date)) throw httpErr(400, 'Data inválida (use AAAA-MM-DD)');
    await pool.query(
      `INSERT INTO day_closures (company_id, close_date, closed_by, notes)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (company_id, close_date)
       DO UPDATE SET closed_by = EXCLUDED.closed_by, closed_at = now(), notes = EXCLUDED.notes`,
      [req.user.companyId, date, req.user.id, String(req.body.observacoes || '').slice(0, 500)]
    );
    await audit(req.user, 'dia_fechado', `Fechamento do dia ${date}`);
    res.json(await listSales(pool, req.user.companyId, { date, today: todayISO() }));
  });

}

module.exports = { registerVendasRoutes, listSales, createSale, updateSale, deleteSale, validateSale, CHANNELS, SHIFTS, PLATFORMS, UNITS };
