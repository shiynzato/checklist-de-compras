'use strict';

// Energia e água (pedido de Elvis em 23/12/2026): monitoramento mensal de
// consumo e custo, por empresa, somente para administradores (valores e
// contrato solar são sensíveis). Funcionário/supervisor: 403 na API.
// Dado que Elvis ainda não tem fica vazio (null), nunca vira zero inventado.

const crypto = require('crypto');
const { parseArquivo } = require('./financeiro-anexos');

const KINDS = ['energia', 'agua'];
const KIND_LABEL = { energia: 'Energia', agua: 'Água' };
const PAID_STATUSES = ['pago', 'nao_confirmado', 'a_vencer'];
const MAX_ANEXOS = 10;

function httpErr(status, msg) { const e = new Error(msg); e.status = status; return e; }
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const COMPETENCE_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function isValidDate(s) {
  if (!DATE_RE.test(String(s || ''))) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

// Número opcional: vazio continua null (não inventa zero).
function parseNum(value, label, { max = 99999999, decimals = 3 } = {}) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(String(value).replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > max) throw httpErr(400, `${label} inválido`);
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}
const parseMoney = (v, label) => parseNum(v, label, { max: 9999999, decimals: 2 });

function parseKind(v) {
  const k = text(v, 20).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const aliases = { luz: 'energia', eletrica: 'energia', energisa: 'energia', saneamento: 'agua' };
  const kind = aliases[k] || k;
  if (!KINDS.includes(kind)) throw httpErr(400, 'Tipo inválido (energia ou agua)');
  return kind;
}

function validate(body) {
  const kind = parseKind(body.tipo ?? body.kind);
  const competence = text(body.competencia ?? body.competence, 7);
  if (!COMPETENCE_RE.test(competence)) throw httpErr(400, 'Competência inválida (use AAAA-MM)');
  const dueDate = text(body.vencimento ?? body.dueDate, 10);
  if (dueDate && !isValidDate(dueDate)) throw httpErr(400, 'Vencimento inválido');
  let paidStatus = text(body.situacaoPagamento ?? body.paidStatus ?? body.pagamento, 20).toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '_');
  if (paidStatus === 'nao_pago' || paidStatus === 'pendente' || paidStatus === 'sem_confirmacao') paidStatus = 'nao_confirmado';
  if (body.pago === true) paidStatus = 'pago';
  if (body.pago === false && !paidStatus) paidStatus = 'nao_confirmado';
  if (!paidStatus) paidStatus = 'nao_confirmado';
  if (!PAID_STATUSES.includes(paidStatus)) throw httpErr(400, 'Situação de pagamento inválida (pago, nao_confirmado ou a_vencer)');

  const v = {
    kind,
    competence,
    unitLabel: text(body.unidade ?? body.unitLabel ?? body.instalacao, 120),
    consumption: parseNum(body.consumo ?? body.consumption, 'Consumo'),
    ownInjection: kind === 'energia' ? parseNum(body.injecaoPropria ?? body.ownInjection, 'Injeção própria') : null,
    thirdInjection: kind === 'energia' ? parseNum(body.injecaoTerceiro ?? body.injecaoAndrei ?? body.thirdInjection, 'Injeção de terceiro') : null,
    accumulatedBalance: kind === 'energia' ? parseNum(body.saldoAcumulado ?? body.accumulatedBalance, 'Saldo acumulado') : null,
    billAmount: parseMoney(body.valorFatura ?? body.billAmount, 'Valor da fatura'),
    dueDate: dueDate || null,
    paidStatus,
    solarPixAmount: kind === 'energia' ? parseMoney(body.valorPixSolar ?? body.valorPixAndrei ?? body.solarPixAmount, 'Valor Pix solar') : null,
    solarTariff: kind === 'energia' ? parseNum(body.tarifaSolar ?? body.tarifaAcordo ?? body.solarTariff, 'Tarifa do acordo', { max: 999, decimals: 4 }) : null,
    totalCost: parseMoney(body.custoTotal ?? body.totalCost, 'Custo total'),
    meterReading: parseNum(body.leitura ?? body.meterReading, 'Leitura do medidor'),
    previousReading: kind === 'agua' ? parseNum(body.leituraAnterior ?? body.previousReading, 'Leitura anterior do hidrômetro') : null,
    currentReading: kind === 'agua' ? parseNum(body.leituraAtual ?? body.currentReading, 'Leitura atual do hidrômetro') : null,
    informedConsumption: parseNum(body.consumoInformado ?? body.informedConsumption, 'Consumo informado na fatura'),
    solarCapacityKwp: kind === 'energia' ? parseNum(body.potenciaPaineisKwp ?? body.solarCapacityKwp, 'Potência dos painéis', { max: 9999, decimals: 3 }) : null,
    estimated: body.estimativa === true || body.estimated === true,
    notes: text(body.observacoes ?? body.notes, 4000),
  };
  // Água: consumo é a diferença das leituras do hidrômetro. Leitura atual
  // menor que a anterior é erro de digitação ou troca de medidor: recusa e
  // pede conferência, sem inventar leitura faltante. Se a fatura informar
  // m³ direto, guarda o informado e confere com a diferença (divergência
  // aparece no histórico, sem apagar nenhum dos dois números).
  if (v.kind === 'agua') {
    if (v.previousReading !== null && v.currentReading !== null) {
      if (v.currentReading < v.previousReading) {
        throw httpErr(400, 'Leitura atual menor que a anterior: confira o hidrômetro (troca de medidor ou erro de digitação)');
      }
      const diff = Math.round((v.currentReading - v.previousReading) * 1000) / 1000;
      if (v.informedConsumption === null && v.consumption !== null) v.informedConsumption = v.consumption;
      v.consumption = diff;
      if (v.meterReading === null) v.meterReading = v.currentReading;
    } else if (v.informedConsumption === null) {
      v.informedConsumption = v.consumption;
    }
  }
  // Custo total: se não informado, soma o que é conhecido (fatura + Pix solar).
  // Se nenhum dos dois existe, continua null — sem inventar.
  if (v.totalCost === null && (v.billAmount !== null || v.solarPixAmount !== null)) {
    v.totalCost = Math.round(((v.billAmount || 0) + (v.solarPixAmount || 0)) * 100) / 100;
  }
  return v;
}

const numOrNull = (v) => (v === null || v === undefined ? null : Number(v));

function rowJson(r) {
  const consumption = numOrNull(r.consumption);
  const totalCost = numOrNull(r.total_cost);
  return {
    id: r.id,
    tipo: r.kind,
    tipoRotulo: KIND_LABEL[r.kind] || r.kind,
    competencia: r.competence,
    unidade: r.unit_label || '',
    consumo: consumption,
    unidadeConsumo: r.kind === 'energia' ? 'kWh' : 'm³',
    injecaoPropria: numOrNull(r.own_injection),
    injecaoTerceiro: numOrNull(r.third_injection),
    saldoAcumulado: numOrNull(r.accumulated_balance),
    valorFatura: numOrNull(r.bill_amount),
    vencimento: r.due_date ? String(r.due_date).slice(0, 10) : null,
    situacaoPagamento: r.paid_status,
    valorPixSolar: numOrNull(r.solar_pix_amount),
    tarifaSolar: numOrNull(r.solar_tariff),
    custoTotal: totalCost,
    custoPorUnidade: consumption && totalCost !== null
      ? Math.round((totalCost / consumption) * 10000) / 10000
      : null,
    leitura: numOrNull(r.meter_reading),
    leituraAnterior: numOrNull(r.previous_reading),
    leituraAtual: numOrNull(r.current_reading),
    consumoInformado: numOrNull(r.informed_consumption),
    divergenciaConsumo: (r.previous_reading !== null && r.previous_reading !== undefined
      && r.current_reading !== null && r.current_reading !== undefined
      && r.informed_consumption !== null && r.informed_consumption !== undefined)
      ? Math.round((Number(r.informed_consumption) - (Number(r.current_reading) - Number(r.previous_reading))) * 1000) / 1000
      : null,
    potenciaPaineisKwp: numOrNull(r.solar_capacity_kwp),
    estimativa: !!r.estimated,
    observacoes: r.notes || '',
    anexos: Number(r.attachment_count || 0),
    criadoEm: r.created_at,
    atualizadoEm: r.updated_at,
  };
}

const SELECT = `
  SELECT u.*,
         (SELECT count(*) FROM utility_attachments a WHERE a.reading_id = u.id) AS attachment_count
    FROM utility_readings u`;

function variation(current, previous) {
  if (current === null || current === undefined || !previous) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function decorate(rows) {
  const list = rows.map(rowJson);
  for (const kind of KINDS) {
    const series = list.filter((r) => r.tipo === kind)
      .sort((a, b) => a.competencia.localeCompare(b.competencia));
    series.forEach((r, i) => {
      const prev = series[i - 1] || null;
      r.variacaoConsumoPct = prev ? variation(r.consumo, prev.consumo) : null;
      r.variacaoCustoPct = prev ? variation(r.custoTotal, prev.custoTotal) : null;
      const prior = series.slice(Math.max(0, i - 6), i);
      const avg = (field) => {
        const vals = prior.map((x) => x[field]).filter((x) => x !== null && x !== undefined);
        return vals.length ? vals.reduce((s, x) => s + x, 0) / vals.length : null;
      };
      r.mediaConsumoMesesAnteriores = avg('consumo');
      r.mediaCustoMesesAnteriores = avg('custoTotal');
      r.alertaConsumo = r.variacaoConsumoPct !== null && r.variacaoConsumoPct > 20;
      r.alertaCusto = r.variacaoCustoPct !== null && r.variacaoCustoPct > 20;
    });
  }
  return list.sort((a, b) => b.competencia.localeCompare(a.competencia) || a.tipo.localeCompare(b.tipo));
}

function summarize(list) {
  const resumo = {};
  for (const kind of KINDS) {
    const series = list.filter((r) => r.tipo === kind)
      .sort((a, b) => b.competencia.localeCompare(a.competencia));
    const atual = series[0] || null;
    const anterior = series[1] || null;
    resumo[kind] = {
      atual,
      anterior,
      mediaConsumoUltimosMeses: atual ? atual.mediaConsumoMesesAnteriores : null,
      mediaCustoUltimosMeses: atual ? atual.mediaCustoMesesAnteriores : null,
      mesesLancados: series.length,
    };
  }
  const competencias = [...new Set(list.map((r) => r.competencia))].sort().reverse();
  const ultima = competencias[0] || null;
  const doMes = ultima ? list.filter((r) => r.competencia === ultima) : [];
  resumo.ultimaCompetencia = ultima;
  resumo.custoTotalUltimaCompetencia = doMes.some((r) => r.custoTotal !== null)
    ? Math.round(doMes.reduce((s, r) => s + (r.custoTotal || 0), 0) * 100) / 100
    : null;
  return resumo;
}

async function listReadings(pool, companyId, query = {}) {
  const params = [companyId];
  const where = ['u.company_id = $1'];
  if (query.tipo || query.kind) {
    params.push(parseKind(query.tipo ?? query.kind));
    where.push(`u.kind = $${params.length}`);
  }
  const comp = text(query.competencia ?? query.competence, 7);
  if (comp) {
    if (!COMPETENCE_RE.test(comp)) throw httpErr(400, 'Competência inválida (use AAAA-MM)');
    params.push(comp);
    where.push(`u.competence = $${params.length}`);
  }
  const { rows } = await pool.query(
    `${SELECT} WHERE ${where.join(' AND ')} ORDER BY u.competence DESC, u.kind LIMIT 500`,
    params
  );
  const lancamentos = decorate(rows);
  return { lancamentos, resumo: summarize(lancamentos) };
}

// Lança/atualiza o mês: idempotente por empresa + tipo + competência.
async function upsertReading(pool, actor, body, audit) {
  const v = validate(body || {});
  const { rows } = await pool.query(
    `INSERT INTO utility_readings
       (id, company_id, kind, competence, unit_label, consumption, own_injection,
        third_injection, accumulated_balance, bill_amount, due_date, paid_status,
        solar_pix_amount, solar_tariff, total_cost, meter_reading,
        solar_capacity_kwp, estimated, notes, previous_reading, current_reading,
        informed_consumption, created_by, updated_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$23)
     ON CONFLICT (company_id, kind, competence) DO UPDATE SET
       unit_label = EXCLUDED.unit_label,
       consumption = EXCLUDED.consumption,
       own_injection = EXCLUDED.own_injection,
       third_injection = EXCLUDED.third_injection,
       accumulated_balance = EXCLUDED.accumulated_balance,
       bill_amount = EXCLUDED.bill_amount,
       due_date = EXCLUDED.due_date,
       paid_status = EXCLUDED.paid_status,
       solar_pix_amount = EXCLUDED.solar_pix_amount,
       solar_tariff = EXCLUDED.solar_tariff,
       total_cost = EXCLUDED.total_cost,
       meter_reading = EXCLUDED.meter_reading,
       solar_capacity_kwp = EXCLUDED.solar_capacity_kwp,
       estimated = EXCLUDED.estimated,
       notes = EXCLUDED.notes,
       previous_reading = EXCLUDED.previous_reading,
       current_reading = EXCLUDED.current_reading,
       informed_consumption = EXCLUDED.informed_consumption,
       updated_by = EXCLUDED.updated_by,
       updated_at = now()
     RETURNING id, (xmax = 0) AS inserted`,
    [crypto.randomUUID(), actor.companyId, v.kind, v.competence, v.unitLabel, v.consumption,
     v.ownInjection, v.thirdInjection, v.accumulatedBalance, v.billAmount, v.dueDate,
     v.paidStatus, v.solarPixAmount, v.solarTariff, v.totalCost, v.meterReading,
     v.solarCapacityKwp, v.estimated, v.notes, v.previousReading, v.currentReading,
     v.informedConsumption, actor.id || null]
  );
  const inserted = !!rows[0].inserted;
  if (audit) {
    await audit(actor, inserted ? 'utilidade_lancada' : 'utilidade_atualizada',
      `${KIND_LABEL[v.kind]} ${v.competence}${v.consumption !== null ? ` · ${v.consumption} ${v.kind === 'energia' ? 'kWh' : 'm³'}` : ''}${v.totalCost !== null ? ` · R$ ${v.totalCost.toFixed(2)}` : ''}`);
  }
  const all = await listReadings(pool, actor.companyId, {});
  const lancamento = all.lancamentos.find((r) => r.id === rows[0].id) || null;
  return { lancamento, jaExistia: !inserted };
}

async function findReading(pool, companyId, id) {
  const { rows } = await pool.query(`${SELECT} WHERE u.id = $1 AND u.company_id = $2`, [id, companyId]);
  if (!rows[0]) throw httpErr(404, 'Lançamento não encontrado nesta empresa');
  return rows[0];
}

function anexoJson(r) {
  return {
    id: r.id,
    lancamentoId: r.reading_id,
    tipo: r.kind,
    nome: r.filename || '',
    mime: r.mime,
    tamanho: Number(r.size_bytes),
    referencia: r.source_ref || '',
    criadoEm: r.created_at,
  };
}

async function listAnexos(pool, companyId, readingId) {
  await findReading(pool, companyId, readingId);
  const { rows } = await pool.query(
    `SELECT id, reading_id, kind, filename, mime, size_bytes, source_ref, created_at
       FROM utility_attachments
      WHERE company_id = $1 AND reading_id = $2
      ORDER BY created_at, id`,
    [companyId, readingId]
  );
  return rows.map(anexoJson);
}

async function addAnexo(pool, { companyId, actorId, readingId, body }) {
  await findReading(pool, companyId, readingId);
  const kind = text(body.tipo ?? body.kind, 30).toLowerCase() || 'fatura';
  if (!['fatura', 'comprovante', 'foto', 'outro'].includes(kind)) {
    throw httpErr(400, 'Tipo de anexo inválido (fatura, comprovante, foto ou outro)');
  }
  const arquivo = parseArquivo(body.arquivo ?? body.file ?? body.dataUrl ?? body.anexo);
  const filename = text(body.nome ?? body.filename, 160) ||
    `${kind}${arquivo.mime === 'application/pdf' ? '.pdf' : '.jpg'}`;
  const sourceRef = text(body.referencia ?? body.sourceRef ?? body.ref, 200);
  const { rows: existing } = await pool.query(
    `SELECT id, reading_id, kind, filename, mime, size_bytes, source_ref, created_at
       FROM utility_attachments
      WHERE company_id = $1 AND reading_id = $2
        AND (sha256 = $3 OR ($4 <> '' AND source_ref = $4))
      LIMIT 1`,
    [companyId, readingId, arquivo.sha256, sourceRef]
  );
  if (existing[0]) return { anexo: anexoJson(existing[0]), jaExistia: true };
  const { rows: count } = await pool.query(
    'SELECT count(*)::int AS n FROM utility_attachments WHERE company_id = $1 AND reading_id = $2',
    [companyId, readingId]
  );
  if (count[0].n >= MAX_ANEXOS) throw httpErr(400, `No máximo ${MAX_ANEXOS} anexos por lançamento`);
  const { rows } = await pool.query(
    `INSERT INTO utility_attachments
       (id, company_id, reading_id, kind, filename, mime, data, size_bytes, sha256, source_ref, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     ON CONFLICT DO NOTHING
     RETURNING id, reading_id, kind, filename, mime, size_bytes, source_ref, created_at`,
    [crypto.randomUUID(), companyId, readingId, kind, filename, arquivo.mime, arquivo.data,
     arquivo.size, arquivo.sha256, sourceRef, actorId || null]
  );
  if (rows[0]) return { anexo: anexoJson(rows[0]), jaExistia: false };
  const { rows: again } = await pool.query(
    `SELECT id, reading_id, kind, filename, mime, size_bytes, source_ref, created_at
       FROM utility_attachments
      WHERE company_id = $1 AND reading_id = $2
        AND (sha256 = $3 OR ($4 <> '' AND source_ref = $4))
      LIMIT 1`,
    [companyId, readingId, arquivo.sha256, sourceRef]
  );
  return { anexo: anexoJson(again[0]), jaExistia: true };
}

function registerUtilidadeRoutes(app, { pool, auth, requireRole, requireCompany, audit }) {
  const adminOnly = [auth, requireRole('admin')];

  app.get('/api/admin/utilidades', ...adminOnly, async (req, res) => {
    requireCompany(req);
    res.json(await listReadings(pool, req.user.companyId, req.query));
  });

  app.post('/api/admin/utilidades', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const { lancamento, jaExistia } = await upsertReading(pool, req.user, req.body || {}, audit);
    res.status(jaExistia ? 200 : 201).json({ ok: true, jaExistia, lancamento });
  });

  app.put('/api/admin/utilidades/:id', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const current = await findReading(pool, req.user.companyId, req.params.id);
    const body = { ...(req.body || {}), tipo: current.kind, competencia: current.competence };
    const { lancamento } = await upsertReading(pool, req.user, body, audit);
    res.json({ ok: true, lancamento });
  });

  app.delete('/api/admin/utilidades/:id', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      'DELETE FROM utility_readings WHERE id = $1 AND company_id = $2 RETURNING kind, competence',
      [req.params.id, req.user.companyId]
    );
    if (!rows[0]) throw httpErr(404, 'Lançamento não encontrado nesta empresa');
    await audit(req.user, 'utilidade_excluida', `${KIND_LABEL[rows[0].kind]} ${rows[0].competence}`);
    res.json({ ok: true });
  });

  app.get('/api/admin/utilidades/:id/anexos', ...adminOnly, async (req, res) => {
    requireCompany(req);
    res.json({ lancamentoId: req.params.id, anexos: await listAnexos(pool, req.user.companyId, req.params.id) });
  });

  app.post('/api/admin/utilidades/:id/anexos', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const { anexo, jaExistia } = await addAnexo(pool, {
      companyId: req.user.companyId, actorId: req.user.id,
      readingId: req.params.id, body: req.body || {},
    });
    if (!jaExistia) await audit(req.user, 'utilidade_anexo', `${anexo.tipo} anexado em lançamento de energia/água`);
    res.status(jaExistia ? 200 : 201).json({ ok: true, jaExistia, anexo });
  });

  app.get('/api/admin/utilidades/:id/anexos/:anexoId', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      `SELECT id, reading_id, kind, filename, mime, data, size_bytes, source_ref, created_at
         FROM utility_attachments
        WHERE company_id = $1 AND reading_id = $2 AND id = $3`,
      [req.user.companyId, req.params.id, req.params.anexoId]
    );
    if (!rows[0]) throw httpErr(404, 'Anexo não encontrado');
    const r = rows[0];
    res.set('Cache-Control', 'no-store');
    res.json({ anexo: { ...anexoJson(r), arquivo: `data:${r.mime};base64,${Buffer.from(r.data).toString('base64')}` } });
  });

  app.delete('/api/admin/utilidades/:id/anexos/:anexoId', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      `DELETE FROM utility_attachments
        WHERE company_id = $1 AND reading_id = $2 AND id = $3
        RETURNING id`,
      [req.user.companyId, req.params.id, req.params.anexoId]
    );
    if (!rows[0]) throw httpErr(404, 'Anexo não encontrado');
    await audit(req.user, 'utilidade_anexo_excluido', 'Anexo de energia/água excluído');
    res.json({ ok: true });
  });
}

module.exports = {
  registerUtilidadeRoutes,
  listReadings,
  upsertReading,
  addAnexo,
  listAnexos,
  validate,
  KINDS,
  KIND_LABEL,
};
