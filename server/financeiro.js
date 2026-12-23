'use strict';

// Financeiro (somente administradores): contas a pagar e a receber, com baixa.
// Funcionário e supervisor não veem a aba nem os valores: todas as rotas da tela
// exigem o papel admin. A integração (Muse) lança conta, dá baixa e lista pendentes.
const crypto = require('crypto');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = ['pagar', 'receber'];
// Titularidade PF x PJ: 'pj' = Caldos Caldin (padrão), 'pf' = Elvis/família,
// 'duvidoso' = ainda sem classificação. Elvis e Anney lançam separados no app.
const OWNERS = ['pj', 'pf', 'duvidoso'];
const OWNER_LABEL = { pj: 'PJ Caldos Caldin', pf: 'PF Elvis', duvidoso: 'Duvidoso' };
function parseOwner(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return 'pj';
  if (['pj', 'juridica', 'jurídica', 'caldin', 'caldos caldin', 'loja', 'empresa'].includes(s)) return 'pj';
  if (['pf', 'fisica', 'física', 'elvis', 'pessoal', 'familia', 'família'].includes(s)) return 'pf';
  if (['duvidoso', 'duvida', 'dúvida', 'a classificar', 'classificar'].includes(s)) return 'duvidoso';
  throw httpErr(400, 'Titularidade inválida (pj, pf ou duvidoso)');
}

function httpErr(status, msg) { const e = new Error(msg); e.status = status; return e; }

function formatCnpj(value) {
  const d = String(value || '').replace(/\D/g, '');
  return d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : '';
}

// Identidade da empresa dona deste financeiro: boletos, contas e relatórios
// lançados aqui pertencem a esta empresa e ao CNPJ cadastrado nela.
async function companyInfo(db, companyId) {
  const { rows } = await db.query('SELECT name, slug, cnpj FROM companies WHERE id = $1', [companyId]);
  const c = rows[0] || {};
  return { nome: c.name || '', codigo: c.slug || '', cnpj: c.cnpj || '', cnpjFormatado: formatCnpj(c.cnpj) };
}

// Aceita número, "1.234,56", "R$ 685,84"
function parseMoney(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const m = String(v).replace(/\./g, (d, i, s) => (s.includes(',') ? '' : d)).match(/-?\d+(?:[.,]\d+)?/);
  if (!m) return null;
  const n = Number(m[0].replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
const round2 = (n) => Math.round(n * 100) / 100;

function isValidDate(s) {
  return DATE_RE.test(String(s || '')) && !Number.isNaN(new Date(`${s}T12:00:00`).getTime());
}

// Situação calculada: pago/recebido, vencido, vence hoje, a vencer ou sem vencimento
function entryStatus(r, today) {
  if (r.paid_at) return r.kind === 'receber' ? 'recebido' : 'pago';
  if (!r.due_date) return 'sem_vencimento';
  if (r.due_date < today) return 'vencido';
  if (r.due_date === today) return 'vence_hoje';
  return 'a_vencer';
}

function entryJson(r, today) {
  return {
    id: r.id,
    tipo: r.kind,
    descricao: r.description,
    contraparte: r.counterpart || '',
    valor: Number(r.amount),
    vencimento: r.due_date || null,
    situacao: entryStatus(r, today),
    pagoEm: r.paid_at || null,
    valorPago: r.paid_amount == null ? null : Number(r.paid_amount),
    formaPagamento: r.payment_method || '',
    observacoes: r.notes || '',
    origem: r.source || 'manual',
    compra: ['compra', 'compra-manual'].includes(r.source),
    dataCompra: r.purchase_date || null,
    titularidade: OWNERS.includes(r.owner) ? r.owner : 'pj',
    titularidadeRotulo: OWNER_LABEL[OWNERS.includes(r.owner) ? r.owner : 'pj'],
    criadoEm: r.created_at,
    anexos: Number(r.anexo_count || 0),
  };
}

// Valida e normaliza o corpo (aceita campos em português e em inglês)
function validateEntry(body, { partial = false } = {}) {
  const kindRaw = String(body.tipo || body.kind || 'pagar').trim().toLowerCase();
  const kind = kindRaw === 'receber' || kindRaw === 'receivable' ? 'receber' : 'pagar';
  if (!KINDS.includes(kind)) throw httpErr(400, 'Tipo inválido (pagar ou receber)');
  const description = String(body.descricao || body.description || body.titulo || '').trim().slice(0, 200);
  const counterpart = String(body.contraparte || body.fornecedor || body.cliente || body.counterpart || body.supplier || '').trim().slice(0, 150);
  const amount = parseMoney(body.valor ?? body.amount);
  if (!partial && !description && !counterpart) throw httpErr(400, 'Informe a descrição ou o fornecedor/cliente da conta');
  if (amount == null || !(amount > 0) || amount > 99999999) throw httpErr(400, 'Informe o valor da conta (maior que zero)');
  const dueRaw = body.vencimento ?? body.dueDate ?? body.due_date ?? null;
  const dueDate = dueRaw ? String(dueRaw).slice(0, 10) : null;
  if (dueDate && !isValidDate(dueDate)) throw httpErr(400, 'Vencimento inválido (use AAAA-MM-DD)');
  const paidRaw = body.pagoEm ?? body.dataPagamento ?? body.paidAt ?? null;
  const paidAt = paidRaw ? String(paidRaw).slice(0, 10) : null;
  if (paidAt && !isValidDate(paidAt)) throw httpErr(400, 'Data do pagamento inválida (use AAAA-MM-DD)');
  const paidAmount = parseMoney(body.valorPago ?? body.paidAmount);
  if (paidAmount != null && !(paidAmount > 0)) throw httpErr(400, 'Valor pago inválido');
  // Compra lançada direto no Financeiro (ex.: compra PF da farmácia): marca
  // própria para aparecer em "Compras por data" no dia da compra, sem depender
  // do vencimento nem da baixa. Compra de item usa origem 'compra' (estoque.js).
  const compraRaw = body.compra ?? body.ehCompra ?? body.isPurchase;
  const ehCompra = compraRaw === true || compraRaw === 'true' || compraRaw === 'sim'
    || String(body.origem || body.source || '').trim().toLowerCase() === 'compra-manual';
  const compraDateRaw = body.dataCompra ?? body.compraEm ?? body.purchaseDate ?? body.purchase_date ?? null;
  const purchaseDate = compraDateRaw ? String(compraDateRaw).slice(0, 10) : (ehCompra ? paidAt : null);
  if (purchaseDate && !isValidDate(purchaseDate)) throw httpErr(400, 'Data da compra inválida (use AAAA-MM-DD)');
  return {
    kind,
    description: description || counterpart,
    counterpart,
    amount: round2(amount),
    dueDate,
    paidAt,
    paidAmount: paidAt ? round2(paidAmount ?? amount) : null,
    paymentMethod: String(body.formaPagamento || body.paymentMethod || '').trim().slice(0, 60),
    notes: String(body.observacoes || body.notes || body.observacao || '').trim().slice(0, 500),
    source: ehCompra ? 'compra-manual'
      : (String(body.origem || body.source || 'manual').trim().slice(0, 40) || 'manual'),
    purchaseDate,
    sourceRef: String(body.referencia || body.sourceRef || body.ref || '').trim().slice(0, 200),
    owner: parseOwner(body.titularidade ?? body.owner ?? body.titular),
  };
}

// Cria a conta. Com referência (sourceRef), relançar a mesma conta não duplica:
// devolve a existente com jaExistia=true (semente e compra a prazo usam isso).
async function createEntry(db, { companyId, actorId, body }) {
  const v = validateEntry(body);
  if (v.sourceRef) {
    const { rows: existe } = await db.query(
      'SELECT * FROM financial_entries WHERE company_id = $1 AND source_ref = $2 LIMIT 1',
      [companyId, v.sourceRef]
    );
    if (existe[0]) return { entry: existe[0], jaExistia: true };
  }
  const { rows } = await db.query(
    `INSERT INTO financial_entries
       (id, company_id, kind, description, counterpart, amount, due_date, paid_at, paid_amount,
        payment_method, notes, source, source_ref, created_by, owner, purchase_date)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
     ON CONFLICT (company_id, source_ref) WHERE source_ref <> '' DO NOTHING
     RETURNING *`,
    [crypto.randomUUID(), companyId, v.kind, v.description, v.counterpart, v.amount, v.dueDate,
     v.paidAt, v.paidAmount, v.paymentMethod, v.notes, v.source, v.sourceRef, actorId || null, v.owner,
     v.purchaseDate]
  );
  if (rows[0]) return { entry: rows[0], jaExistia: false };
  const { rows: existe } = await db.query(
    'SELECT * FROM financial_entries WHERE company_id = $1 AND source_ref = $2 LIMIT 1',
    [companyId, v.sourceRef]
  );
  return { entry: existe[0], jaExistia: true };
}

async function getEntry(db, companyId, id) {
  const { rows } = await db.query(
    'SELECT * FROM financial_entries WHERE id = $1 AND company_id = $2', [id, companyId]
  );
  if (!rows[0]) throw httpErr(404, 'Conta não encontrada');
  return rows[0];
}

const temCampo = (body, chaves) => chaves.some((k) => Object.prototype.hasOwnProperty.call(body || {}, k));

// Edição de conta já lançada (tela do admin e integração): só muda o campo que vier
// no corpo — descrição, contraparte/fornecedor, valor, vencimento (null limpa a data),
// titularidade, tipo e observações. A baixa (pago_em, valor pago, forma) NUNCA é tocada
// aqui: baixar e desfazer baixa são fluxos próprios, então editar não apaga o histórico.
async function updateEntry(db, { companyId, id, body }) {
  const antes = await getEntry(db, companyId, id);
  const b = body || {};
  const merged = {
    tipo: temCampo(b, ['tipo', 'kind']) ? (b.tipo ?? b.kind) : antes.kind,
    descricao: temCampo(b, ['descricao', 'description', 'titulo'])
      ? (b.descricao ?? b.description ?? b.titulo) : antes.description,
    contraparte: temCampo(b, ['contraparte', 'fornecedor', 'cliente', 'counterpart', 'supplier'])
      ? (b.contraparte ?? b.fornecedor ?? b.cliente ?? b.counterpart ?? b.supplier) : (antes.counterpart || ''),
    valor: temCampo(b, ['valor', 'amount']) ? (b.valor ?? b.amount) : Number(antes.amount),
    vencimento: temCampo(b, ['vencimento', 'dueDate', 'due_date'])
      ? (b.vencimento ?? b.dueDate ?? b.due_date) : antes.due_date,
    observacoes: temCampo(b, ['observacoes', 'notes', 'observacao'])
      ? (b.observacoes ?? b.notes ?? b.observacao) : (antes.notes || ''),
    titularidade: temCampo(b, ['titularidade', 'owner', 'titular'])
      ? (b.titularidade ?? b.owner ?? b.titular) : (antes.owner || 'pj'),
    // Marca de compra só muda se vier no corpo; conta gerada por compra de item
    // (origem 'compra') continua sendo ela mesma, para não duplicar no dia.
    compra: antes.source === 'compra' ? false
      : temCampo(b, ['compra', 'ehCompra', 'isPurchase'])
        ? (b.compra ?? b.ehCompra ?? b.isPurchase)
        : antes.source === 'compra-manual',
    origem: antes.source === 'compra' ? 'compra' : undefined,
    dataCompra: temCampo(b, ['dataCompra', 'compraEm', 'purchaseDate', 'purchase_date'])
      ? (b.dataCompra ?? b.compraEm ?? b.purchaseDate ?? b.purchase_date)
      : antes.purchase_date,
  };
  const v = validateEntry(merged);
  const source = antes.source === 'compra' ? 'compra'
    : v.source === 'compra-manual' ? 'compra-manual'
      : temCampo(b, ['compra', 'ehCompra', 'isPurchase']) && antes.source === 'compra-manual' ? 'manual'
        : antes.source;
  const { rows } = await db.query(
    `UPDATE financial_entries
        SET kind=$3, description=$4, counterpart=$5, amount=$6, due_date=$7,
            notes=$8, owner=$9, source=$10, purchase_date=$11, updated_at=now()
      WHERE id=$1 AND company_id=$2 RETURNING *`,
    [id, companyId, v.kind, v.description, v.counterpart, v.amount, v.dueDate, v.notes, v.owner,
     source, source === 'compra-manual' ? v.purchaseDate : antes.purchase_date]
  );
  return { antes, entry: rows[0] };
}

// Texto curto das mudanças para os Registros: "Comercial Jaidi -> Comercial Daiji"
function editAuditText(antes, depois) {
  const mudancas = [];
  const campo = (rotuloCampo, a, d) => { if (String(a ?? '') !== String(d ?? '')) mudancas.push(`${rotuloCampo}: ${a || '—'} -> ${d || '—'}`); };
  campo('fornecedor/cliente', antes.counterpart, depois.counterpart);
  campo('descrição', antes.description, depois.description);
  if (Number(antes.amount) !== Number(depois.amount)) {
    mudancas.push(`valor: R$ ${Number(antes.amount).toFixed(2)} -> R$ ${Number(depois.amount).toFixed(2)}`);
  }
  campo('vencimento', antes.due_date, depois.due_date);
  campo('titularidade', OWNER_LABEL[antes.owner] || antes.owner, OWNER_LABEL[depois.owner] || depois.owner);
  campo('tipo', antes.kind, depois.kind);
  const base = `${depois.counterpart || depois.description} R$ ${Number(depois.amount).toFixed(2)}`;
  return mudancas.length ? `${base} (${mudancas.join('; ')})` : `${base} (sem mudança)`;
}

// Acha a conta pendente pelo id ou pela descrição/fornecedor (para o Muse dar baixa
// quando Elvis disser "paguei a SPAL"): exige uma única pendente que combine.
async function findPendingEntry(db, companyId, ref, valor) {
  const text = String(ref || '').trim();
  if (!text) throw httpErr(400, 'Informe qual conta (id, fornecedor ou descrição)');
  const byId = await db.query(
    'SELECT * FROM financial_entries WHERE id = $1 AND company_id = $2', [text, companyId]
  );
  if (byId.rows[0]) return byId.rows[0];
  const { rows } = await db.query(
    `SELECT * FROM financial_entries
      WHERE company_id = $1 AND paid_at IS NULL
        AND (lower(counterpart) = lower($2) OR lower(description) = lower($2)
             OR counterpart ILIKE $3 OR description ILIKE $3)
      ORDER BY due_date NULLS LAST, created_at`,
    [companyId, text, `%${text}%`]
  );
  if (!rows.length) throw httpErr(404, `Nenhuma conta pendente encontrada para: ${text}`);
  const valorNum = parseMoney(valor);
  if (rows.length > 1 && valorNum != null) {
    const doValor = rows.filter((r) => Math.abs(Number(r.amount) - valorNum) < 0.005);
    if (doValor.length === 1) return doValor[0];
  }
  if (rows.length > 1) {
    const lista = rows.map((r) => `${r.counterpart || r.description} R$ ${Number(r.amount).toFixed(2)}${r.due_date ? ` vence ${r.due_date}` : ''} (id ${r.id})`).join(' | ');
    throw httpErr(400, `Mais de uma conta pendente combina com "${text}": ${lista}. Informe o id ou o valor.`);
  }
  return rows[0];
}

// Lista com filtros e totais. Filtros: tipo (pagar/receber), situacao
// (pendentes/vencidos/a_vencer/pagos/todos), busca (texto), mes (AAAA-MM do vencimento).
async function listEntries(db, companyId, { today, tipo, situacao, busca, mes, titularidade } = {}) {
  const { rows } = await db.query(
    `SELECT e.*, (SELECT count(*) FROM financial_attachments a WHERE a.entry_id = e.id) AS anexo_count
       FROM financial_entries e WHERE e.company_id = $1
      ORDER BY e.paid_at IS NOT NULL, e.due_date NULLS LAST, e.created_at`,
    [companyId]
  );
  const all = rows.map((r) => entryJson(r, today));
  const mesAtual = today.slice(0, 7);
  const soma = (list, campo = 'valor') => round2(list.reduce((s, e) => s + (e[campo] ?? e.valor), 0));
  const pendentes = all.filter((e) => !e.pagoEm);
  const totais = {
    aPagar: soma(pendentes.filter((e) => e.tipo === 'pagar')),
    aPagarQtd: pendentes.filter((e) => e.tipo === 'pagar').length,
    vencidoPagar: soma(pendentes.filter((e) => e.tipo === 'pagar' && e.situacao === 'vencido')),
    vencidoPagarQtd: pendentes.filter((e) => e.tipo === 'pagar' && e.situacao === 'vencido').length,
    aReceber: soma(pendentes.filter((e) => e.tipo === 'receber')),
    aReceberQtd: pendentes.filter((e) => e.tipo === 'receber').length,
    vencidoReceber: soma(pendentes.filter((e) => e.tipo === 'receber' && e.situacao === 'vencido')),
    pagoMes: soma(all.filter((e) => e.tipo === 'pagar' && e.pagoEm && e.pagoEm.startsWith(mesAtual)), 'valorPago'),
    recebidoMes: soma(all.filter((e) => e.tipo === 'receber' && e.pagoEm && e.pagoEm.startsWith(mesAtual)), 'valorPago'),
    mes: mesAtual,
    // Totais separados PF x PJ (e Duvidoso), para Elvis e Anney enxergarem cada lado
    porTitularidade: Object.fromEntries(OWNERS.map((owner) => {
      const doDono = all.filter((e) => e.titularidade === owner);
      const pend = doDono.filter((e) => !e.pagoEm);
      return [owner, {
        rotulo: OWNER_LABEL[owner],
        aPagar: soma(pend.filter((e) => e.tipo === 'pagar')),
        aPagarQtd: pend.filter((e) => e.tipo === 'pagar').length,
        vencidoPagar: soma(pend.filter((e) => e.tipo === 'pagar' && e.situacao === 'vencido')),
        aReceber: soma(pend.filter((e) => e.tipo === 'receber')),
        pagoMes: soma(doDono.filter((e) => e.tipo === 'pagar' && e.pagoEm && e.pagoEm.startsWith(mesAtual)), 'valorPago'),
        recebidoMes: soma(doDono.filter((e) => e.tipo === 'receber' && e.pagoEm && e.pagoEm.startsWith(mesAtual)), 'valorPago'),
      }];
    })),
  };
  let list = all;
  if (tipo === 'pagar' || tipo === 'receber') list = list.filter((e) => e.tipo === tipo);
  if (OWNERS.includes(String(titularidade || '').toLowerCase())) {
    list = list.filter((e) => e.titularidade === String(titularidade).toLowerCase());
  }
  const sit = String(situacao || 'todos').toLowerCase();
  if (sit === 'pendentes') list = list.filter((e) => !e.pagoEm);
  else if (sit === 'vencidos') list = list.filter((e) => e.situacao === 'vencido');
  else if (sit === 'a_vencer') list = list.filter((e) => ['a_vencer', 'vence_hoje', 'sem_vencimento'].includes(e.situacao));
  else if (sit === 'pagos') list = list.filter((e) => !!e.pagoEm);
  if (mes && /^\d{4}-\d{2}$/.test(mes)) list = list.filter((e) => (e.vencimento || '').startsWith(mes));
  const q = String(busca || '').trim().toLowerCase();
  if (q) list = list.filter((e) => `${e.descricao} ${e.contraparte}`.toLowerCase().includes(q));
  return { empresa: await companyInfo(db, companyId), contas: list, totais, hoje: today };
}

// Compras por data (dentro do Financeiro, só administradores): tudo que foi
// comprado no dia, item por item, separado PJ/PF/Duvidoso, com total do dia.
// Junta as duas fontes que já existem, sem apagar nem mudar valor de nada:
// 1) compra de item registrada (price_history.bought_on = dia da compra);
// 2) compra lançada direto no Financeiro (origem 'compra-manual', dia em
//    purchase_date; sem data própria, vale o dia do lançamento).
// A conta a prazo gerada pela compra de item (origem 'compra') NÃO entra de
// novo: o item já está na lista pela fonte 1. Lançamentos antigos do
// Financeiro sem a marca de compra (ex.: compras PF lançadas pela integração
// antes desta tela) entram pelo dia do lançamento, menos o que claramente não
// é compra (boleto, mensalidade, marketing, assinatura, imposto, saldo...).
const NAO_COMPRA = [
  'boleto', 'mensalidade', 'marketing', 'assinatura', 'streaming', 'aluguel',
  'imposto', 'tributo', 'salario', 'salário', 'saldo restante', 'nota promissoria',
  'nota promissória', 'divida', 'dívida', 'conta de gas', 'conta de gás',
  'conta de energia', 'conta de agua', 'conta de água', 'consorcio', 'consórcio',
];
const normTxt = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();

async function listPurchasesByDay(db, companyId, { date, de, ate, inicio, fim, today } = {}) {
  // Período (23/12/2026, pedido do Elvis): data início e data fim, sem
  // deslizar dia a dia. Sem período, vale o dia único de antes (data/hoje).
  const dia = de || inicio || date || ate || fim || today;
  const diaFim = ate || fim || date || de || inicio || today;
  if (!isValidDate(dia) || !isValidDate(diaFim)) throw httpErr(400, 'Data inválida (use AAAA-MM-DD)');
  if (dia > diaFim) throw httpErr(400, 'A data inicial está maior que a data final. Confira as datas.');
  const { rows: itens } = await db.query(
    `SELECT p.id, p.quantity, p.unit, p.unit_price, p.total_price, p.supplier,
            p.source, p.owner, p.created_at, p.bought_on::text AS bought_on,
            i.name AS item_name, i.sector
       FROM price_history p JOIN items i ON i.id = p.item_id
      WHERE p.company_id = $1 AND p.bought_on BETWEEN $2 AND $3 AND p.source <> 'custo-embalagem'
      ORDER BY p.bought_on DESC, p.created_at, p.supplier, i.name`,
    [companyId, dia, diaFim]
  );
  const compras = itens.map((r) => ({
    id: `item:${r.id}`,
    item: r.item_name,
    descricao: r.source === 'nota-antiga' ? 'Compra de nota antiga (custo real registrado)' : '',
    fornecedor: r.supplier || '',
    quantidade: Number(r.quantity),
    unidade: r.unit || 'unidade',
    precoUnitario: Number(r.unit_price),
    valor: round2(Number(r.total_price)),
    titularidade: OWNERS.includes(r.owner) ? r.owner : 'pj',
    titularidadeRotulo: OWNER_LABEL[OWNERS.includes(r.owner) ? r.owner : 'pj'],
    origem: r.source || 'compra',
    situacao: 'registrada',
    vencimento: null,
    pagoEm: null,
    dataCompra: r.bought_on,
    criadoEm: r.created_at,
  }));
  const { rows: contas } = await db.query(
    `SELECT financial_entries.*,
              COALESCE(purchase_date,
                       CASE WHEN source = 'compra-manual' AND paid_at IS NOT NULL THEN paid_at END,
                       (created_at AT TIME ZONE 'America/Campo_Grande')::date)::text AS compra_dia,
              (SELECT count(*) FROM financial_attachments a WHERE a.entry_id = financial_entries.id) AS anexo_count
       FROM financial_entries
      WHERE company_id = $1 AND kind = 'pagar' AND source <> 'compra'
        AND COALESCE(purchase_date,
                     CASE WHEN source = 'compra-manual' AND paid_at IS NOT NULL THEN paid_at END,
                     (created_at AT TIME ZONE 'America/Campo_Grande')::date) BETWEEN $2::date AND $3::date
      ORDER BY compra_dia DESC, created_at`,
    [companyId, dia, diaFim]
  );
  for (const r of contas) {
    const marcada = r.source === 'compra-manual';
    if (!marcada) {
      if (!['integracao', 'manual'].includes(r.source)) continue;
      const texto = normTxt(`${r.description} ${r.counterpart}`);
      if (NAO_COMPRA.some((k) => texto.includes(normTxt(k)))) continue;
      // Mesma compra já listada como item (mesmo fornecedor, valor e
      // titularidade no dia): não duplica.
      const dup = compras.some((c) => c.dataCompra === r.compra_dia && c.titularidade === (r.owner || 'pj')
        && Math.abs(c.valor - Number(r.amount)) < 0.005
        && normTxt(c.fornecedor) && normTxt(c.fornecedor) === normTxt(r.counterpart));
      if (dup) continue;
    }
    compras.push({
      id: `conta:${r.id}`,
      item: r.description || r.counterpart,
      descricao: r.notes || '',
      fornecedor: r.counterpart || '',
      quantidade: null,
      unidade: '',
      precoUnitario: null,
      valor: round2(Number(r.amount)),
      titularidade: OWNERS.includes(r.owner) ? r.owner : 'pj',
      titularidadeRotulo: OWNER_LABEL[OWNERS.includes(r.owner) ? r.owner : 'pj'],
      origem: r.source || 'manual',
      situacao: r.paid_at ? 'pago' : 'a_pagar',
      vencimento: r.due_date || null,
      pagoEm: r.paid_at || null,
      formaPagamento: r.payment_method || '',
      contaId: r.id,
      anexos: Number(r.anexo_count || 0),
      dataCompra: r.compra_dia,
      criadoEm: r.created_at,
    });
  }
  const ordem = { pj: 0, pf: 1, duvidoso: 2 };
  compras.sort((a, b) => String(b.dataCompra).localeCompare(String(a.dataCompra))
    || (ordem[a.titularidade] - ordem[b.titularidade])
    || String(a.criadoEm).localeCompare(String(b.criadoEm))
    || a.item.localeCompare(b.item, 'pt-BR'));
  // Agrupado por dia (mais recente primeiro), com total de cada dia.
  const dias = [...new Set(compras.map((c) => c.dataCompra))].sort().reverse().map((data) => {
    const doDia = compras.filter((c) => c.dataCompra === data);
    return {
      data,
      total: round2(doDia.reduce((soma, c) => soma + c.valor, 0)),
      qtd: doDia.length,
      porTitularidade: Object.fromEntries(OWNERS.map((owner) => {
        const doDono = doDia.filter((c) => c.titularidade === owner);
        return [owner, { rotulo: OWNER_LABEL[owner], total: round2(doDono.reduce((soma, c) => soma + c.valor, 0)), qtd: doDono.length }];
      })),
    };
  });
  const porTitularidade = Object.fromEntries(OWNERS.map((owner) => {
    const doDono = compras.filter((c) => c.titularidade === owner);
    return [owner, {
      rotulo: OWNER_LABEL[owner],
      total: round2(doDono.reduce((s, c) => s + c.valor, 0)),
      qtd: doDono.length,
    }];
  }));
  return {
    empresa: await companyInfo(db, companyId),
    data: dia,
    de: dia,
    ate: diaFim,
    hoje: today,
    compras,
    dias,
    totais: {
      total: round2(compras.reduce((s, c) => s + c.valor, 0)),
      qtd: compras.length,
      porTitularidade,
    },
  };
}

// Baixa: marca pago/recebido com data (padrão hoje), valor pago e forma de pagamento
async function settleEntry(db, { companyId, id, body, today }) {
  const atual = await getEntry(db, companyId, id);
  if (atual.paid_at) throw httpErr(409, `Esta conta já tem baixa em ${atual.paid_at}. Desfaça a baixa antes de baixar de novo.`);
  const paidAt = String(body.pagoEm || body.dataPagamento || body.data || today).slice(0, 10);
  if (!isValidDate(paidAt)) throw httpErr(400, 'Data do pagamento inválida (use AAAA-MM-DD)');
  const paidAmount = parseMoney(body.valorPago ?? body.valor ?? body.paidAmount);
  if (paidAmount != null && !(paidAmount > 0)) throw httpErr(400, 'Valor pago inválido');
  const { rows } = await db.query(
    `UPDATE financial_entries
        SET paid_at = $3, paid_amount = $4, payment_method = $5, updated_at = now()
      WHERE id = $1 AND company_id = $2 RETURNING *`,
    [id, companyId, paidAt, round2(paidAmount ?? Number(atual.amount)),
     String(body.formaPagamento || body.forma || body.paymentMethod || '').trim().slice(0, 60)]
  );
  return rows[0];
}

async function unsettleEntry(db, { companyId, id }) {
  const atual = await getEntry(db, companyId, id);
  if (!atual.paid_at) throw httpErr(409, 'Esta conta ainda não tem baixa');
  const { rows } = await db.query(
    `UPDATE financial_entries
        SET paid_at = NULL, paid_amount = NULL, payment_method = '', updated_at = now()
      WHERE id = $1 AND company_id = $2 RETURNING *`,
    [id, companyId]
  );
  return rows[0];
}

const rotulo = (e) => `${e.counterpart || e.description} R$ ${Number(e.amount).toFixed(2)}`;

// Rotas da tela: SOMENTE administrador (Elvis e Anney). Supervisor e funcionário: 403.
function registerFinanceiroRoutes(app, { pool, auth, requireRole, requireCompany, audit, todayISO }) {
  const adminOnly = [auth, requireRole('admin')];

  app.get('/api/admin/financeiro', ...adminOnly, async (req, res) => {
    requireCompany(req);
    res.json(await listEntries(pool, req.user.companyId, {
      today: todayISO(), tipo: req.query.tipo, situacao: req.query.situacao,
      busca: req.query.busca, mes: req.query.mes, titularidade: req.query.titularidade,
    }));
  });

  // Compras por data, dentro do Financeiro: só administrador, igual ao resto.
  app.get('/api/admin/financeiro/compras-dia', ...adminOnly, async (req, res) => {
    requireCompany(req);
    res.json(await listPurchasesByDay(pool, req.user.companyId, {
      date: req.query.data || req.query.date,
      de: req.query.de, ate: req.query.ate, inicio: req.query.inicio, fim: req.query.fim,
      today: todayISO(),
    }));
  });

  app.post('/api/admin/financeiro', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const { entry, jaExistia } = await createEntry(pool, {
      companyId: req.user.companyId, actorId: req.user.id, body: req.body,
    });
    if (!jaExistia) await audit(req.user, 'conta_criada', `${entry.kind === 'receber' ? 'A receber' : 'A pagar'}: ${rotulo(entry)}${entry.due_date ? ` · vence ${entry.due_date}` : ''}`);
    res.status(jaExistia ? 200 : 201).json({ ok: true, jaExistia, conta: entryJson(entry, todayISO()) });
  });

  // Editar conta lançada (✎ na tela): parcial, sem tocar na baixa já dada
  app.put('/api/admin/financeiro/:id', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const { antes, entry } = await updateEntry(pool, {
      companyId: req.user.companyId, id: req.params.id, body: req.body || {},
    });
    await audit(req.user, 'conta_editada', editAuditText(antes, entry));
    res.json({ ok: true, conta: entryJson(entry, todayISO()) });
  });

  app.post('/api/admin/financeiro/:id/baixa', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const entry = await settleEntry(pool, {
      companyId: req.user.companyId, id: req.params.id, body: req.body || {}, today: todayISO(),
    });
    await audit(req.user, 'conta_baixa', `${entry.kind === 'receber' ? 'Recebido' : 'Pago'}: ${rotulo(entry)} em ${entry.paid_at}`);
    res.json({ ok: true, conta: entryJson(entry, todayISO()) });
  });

  app.post('/api/admin/financeiro/:id/desfazer-baixa', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const entry = await unsettleEntry(pool, { companyId: req.user.companyId, id: req.params.id });
    await audit(req.user, 'conta_baixa_desfeita', rotulo(entry));
    res.json({ ok: true, conta: entryJson(entry, todayISO()) });
  });

  app.delete('/api/admin/financeiro/:id', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const entry = await getEntry(pool, req.user.companyId, req.params.id);
    await pool.query('DELETE FROM financial_entries WHERE id = $1 AND company_id = $2',
      [req.params.id, req.user.companyId]);
    await audit(req.user, 'conta_excluida', rotulo(entry));
    res.json({ ok: true });
  });
}

module.exports = {
  registerFinanceiroRoutes, createEntry, updateEntry, editAuditText, listEntries, listPurchasesByDay, settleEntry, unsettleEntry,
  findPendingEntry, entryJson, validateEntry, parseMoney, parseOwner, OWNERS, OWNER_LABEL,
};
