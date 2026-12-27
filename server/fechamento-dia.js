'use strict';

// Fechamento do dia (somente administradores): junta, por dia e por empresa,
// as quatro fontes que o Elvis conferiu em 24/12/2026, SEM somar duplicado:
//   1) Saipos — fechamento de caixa (norte do faturamento diário);
//   2) iFood conta Caldin e 3) iFood conta Ôyakisoba — logins separados, uma
//      linha por conta com o líquido do dia ("o que realmente é nosso");
//   4) Anota Aí — origem das vendas que o robô copia para o Saipos, mais os
//      lançamentos de balcão, que são OCASIONAIS.
// Regras duras:
// - Contrato iFood é full service: a entrega é por conta do iFood. O valor da
//   entrega é coluna informativa e NUNCA entra na fórmula do líquido, nem
//   como receita nossa nem como custo nosso (salvo comprovante em contrário,
//   que vira ajuste lançado à parte).
// - Desconto que a loja arca sai do líquido; desconto que o iFood arca, não.
//   Bônus entra como acréscimo separado.
// - líquido do dia = bruto − desconto da loja − taxas/comissões − promoções e
//   cupons da loja − serviços + bônus + ajustes − descontos do iFood Pago.
//   É o líquido APURADO do dia, não o dinheiro em conta: o iFood fecha a
//   semana no domingo e paga na quarta seguinte.
// - Campo sem fonte real fica nulo e vira pendência nomeada. Nunca zero
//   escondido: zero só quando a fonte diz zero e foi lançado como zero.
// - O robô de vendas entra no Anota Aí e copia as vendas para o Saipos:
//   Anota Aí é ORIGEM e o Saipos já contém a cópia. Regra, não dúvida: o
//   Anota Aí NUNCA soma no consolidado. A linha dele é conferência origem x
//   cópia; venda do Anota Aí que não apareceu no Saipos é a pendência
//   nomeada "robô não copiou".
// - Lançamento de balcão no Anota Aí é ocasional: dia sem lançamento é
//   "sem lançamento hoje", nunca pendência e nunca zero escondido de venda;
//   pendência só quando a leitura do balcão falha/não foi feita.
// - Caixa "em aberto" é qualquer um destes: caixa não fechado, diferença sem
//   justificativa, maquininha sem confronto, uma das contas iFood sem leitura,
//   Anota Aí sem leitura ou cópia do robô não conferida.
const crypto = require('crypto');
const { parseMoney } = require('./financeiro');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const round2 = (n) => Math.round(n * 100) / 100;
function httpErr(status, msg) { const e = new Error(msg); e.status = status; return e; }
const isDate = (s) => DATE_RE.test(String(s || '')) && !Number.isNaN(new Date(`${s}T12:00:00`).getTime());
const dateStr = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v || '').slice(0, 10));
const num = (v) => (v == null ? null : Number(v));

const IFOOD_ACCOUNTS = { caldin: 'iFood Caldin', oyakisoba: 'iFood Ôyakisoba' };
const CASH_STATUS = { fechado: 'Fechado', aberto: 'Aberto', sem_movimento: 'Sem movimento', nao_lido: 'Não lido' };
const CARD_STATUS = { confrontado: 'Cupons confrontados', faltando: 'Faltou confronto da maquininha', sem_movimento: 'Sem movimento na maquininha', nao_lido: 'Confronto não conferido' };
const READ_STATUS = { lido: 'Lido', parcial: 'Leitura parcial', nao_lido: 'Não lido' };
const OVERLAP_STATUS = { nao_conferida: 'Cópia do robô a conferir', conferido: 'Cópia do robô conferida', copia_faltando: 'Robô não copiou tudo' };
const BALCAO_STATUS = { com_lancamento: 'Teve lançamento de balcão', sem_lancamento: 'Sem lançamento hoje', nao_lido: 'Balcão não conferido' };

// Lojas do comparador e das verificações (v2.66.0, regra do Elvis de
// 25/12/2026): Caldin e Ôyakisoba SEMPRE separadas e explícitas, em toda
// tela e relatório — o que serve para uma pode não servir para a outra.
// Consolidado só como visão extra, nunca no lugar das duas.
const STORE_DEFS = { caldin: 'Caldin', oyakisoba: 'Ôyakisoba' };
// Caixas de verificação do fechamento, marcáveis por dia e por loja.
// Item aplicável só conta como resolvido quando marcado OU quando tem
// justificativa registrada (pendência justificada). O Anota Aí não se
// aplica à Ôyakisoba (canal só da Caldin).
const CHECK_DEFS = [
  { key: 'dinheiro_conferido', rotulo: 'Dinheiro contado confere', lojas: ['caldin', 'oyakisoba'] },
  { key: 'maquininha_conferida', rotulo: 'Maquininha conferida', lojas: ['caldin', 'oyakisoba'] },
  { key: 'ifood_batido', rotulo: 'iFood batido', lojas: ['caldin', 'oyakisoba'] },
  { key: 'anotaai_batido', rotulo: 'Anota Aí batido / robô conectado', lojas: ['caldin'] },
  { key: 'pagamentos_identificados', rotulo: 'Pagamentos identificados (sem “pagamento não cadastrado” pendente)', lojas: ['caldin', 'oyakisoba'] },
];

// Atribui um registro a uma loja pelo rótulo livre (loja/unidade). Sem
// identificação, volta null e o comparador mostra pendência nomeada —
// nunca atribui chute nem esconde o registro.
function storeKeyOf(...texts) {
  const t = texts.filter(Boolean).join(' ').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (t.includes('oyak')) return 'oyakisoba';
  if (t.includes('caldin') || t.includes('caldos')) return 'caldin';
  return null;
}

function moneyField(body, keys, label, { required = false } = {}) {
  let raw;
  for (const k of keys) { if (body[k] !== undefined) { raw = body[k]; break; } }
  if (raw === undefined || raw === null || raw === '') {
    if (required) throw httpErr(400, `Informe ${label}`);
    return null;
  }
  const n = parseMoney(raw);
  if (n == null || !(n >= 0)) throw httpErr(400, `${label} inválido`);
  return round2(n);
}

function enumField(value, map, label, fallback) {
  const v = String(value || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s-]+/g, '_');
  if (!v) return fallback;
  if (map[v]) return v;
  throw httpErr(400, `${label} inválido`);
}

function paymentsField(value) {
  if (value == null || value === '') return [];
  let arr = value;
  if (typeof arr === 'string') {
    try { arr = JSON.parse(arr); } catch { throw httpErr(400, 'Formas de pagamento inválidas'); }
  }
  if (!Array.isArray(arr)) throw httpErr(400, 'Formas de pagamento inválidas');
  return arr.map((p) => {
    const valor = parseMoney(p && (p.valor ?? p.amount ?? p.value));
    if (!p || !String(p.forma || p.label || '').trim() || valor == null || !(valor >= 0)) {
      throw httpErr(400, 'Cada forma de pagamento precisa de nome e valor (zero ou maior)');
    }
    return { forma: String(p.forma || p.label).trim().slice(0, 60), valor: round2(valor) };
  });
}

function channelsField(value) {
  if (value == null || value === '') return [];
  let arr = value;
  if (typeof arr === 'string') {
    try { arr = JSON.parse(arr); } catch { throw httpErr(400, 'Canais do Saipos inválidos'); }
  }
  if (!Array.isArray(arr)) throw httpErr(400, 'Canais do Saipos inválidos');
  return arr.map((c) => {
    const canal = String((c && (c.canal ?? c.nome ?? c.name ?? c.channel)) || '').trim();
    if (!canal) throw httpErr(400, 'Cada canal do Saipos precisa de nome');
    const pedidosRaw = c.pedidos ?? c.orders;
    const pedidos = pedidosRaw == null || pedidosRaw === '' ? null : Number(pedidosRaw);
    if (pedidos != null && (!Number.isInteger(pedidos) || pedidos < 0)) {
      throw httpErr(400, `Pedidos do canal ${canal} deve ser um número inteiro (zero ou maior)`);
    }
    const valor = parseMoney(c.valor ?? c.amount ?? c.value);
    if (valor == null || !(valor >= 0)) throw httpErr(400, `Valor do canal ${canal} inválido`);
    return { canal: canal.slice(0, 60), pedidos, valor: round2(valor) };
  });
}

function baseFields(body, today) {
  const date = String(body.data || body.closeDate || body.close_date || today).slice(0, 10);
  if (!isDate(date)) throw httpErr(400, 'Data inválida (use AAAA-MM-DD)');
  if (date > today) throw httpErr(400, 'Data do fechamento não pode ser futura');
  return {
    date,
    source: String(body.origem || body.source || 'manual').trim().slice(0, 60) || 'manual',
    sourceRef: String(body.referencia || body.sourceRef || body.source_ref || '').trim().slice(0, 200) || null,
    notes: String(body.observacoes || body.notes || '').trim().slice(0, 1000),
  };
}

function validateCash(body, today) {
  const b = baseFields(body, today);
  const pedidosRaw = body.pedidos ?? body.orders;
  const orders = pedidosRaw == null || pedidosRaw === '' ? null : Number(pedidosRaw);
  if (orders != null && (!Number.isInteger(orders) || orders < 0)) throw httpErr(400, 'Pedidos do dia deve ser um número inteiro (zero ou maior)');
  return {
    ...b,
    orders,
    channels: channelsField(body.canais ?? body.channels),
    unit: String(body.unidade || body.unit || '').trim().slice(0, 60),
    storeLabel: String(body.loja || body.storeLabel || '').trim().slice(0, 120),
    cashStatus: enumField(body.statusCaixa || body.cashStatus, CASH_STATUS, 'Situação do caixa', 'nao_lido'),
    total: moneyField(body, ['total', 'totalAmount', 'total_amount'], 'total apurado do caixa'),
    payments: paymentsField(body.formas || body.payments),
    expectedCash: moneyField(body, ['dinheiroEsperado', 'expectedCash'], 'dinheiro esperado'),
    countedCash: moneyField(body, ['dinheiroContado', 'countedCash'], 'dinheiro contado'),
    withdrawal: moneyField(body, ['sangria', 'withdrawal'], 'sangria'),
    cardMachineStatus: enumField(body.statusMaquininha || body.cardMachineStatus, CARD_STATUS, 'Situação da maquininha', 'nao_lido'),
    cardMachineNotes: String(body.obsMaquininha || body.cardMachineNotes || '').trim().slice(0, 500),
    differenceJustification: String(body.justificativaDiferenca || body.differenceJustification || '').trim().slice(0, 500),
  };
}

function validateIfood(body, today) {
  const b = baseFields(body, today);
  const contaRaw = String(body.conta || body.account || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const account = { caldin: 'caldin', oyakisoba: 'oyakisoba' }[contaRaw];
  if (!account) throw httpErr(400, 'Conta iFood inválida (caldin ou oyakisoba)');
  const pedidosRaw = body.pedidos ?? body.orders;
  const orders = pedidosRaw == null || pedidosRaw === '' ? null : Number(pedidosRaw);
  if (orders != null && (!Number.isInteger(orders) || orders < 0)) throw httpErr(400, 'Pedidos deve ser um número inteiro (zero ou maior)');
  const f = (keys, label) => moneyField(body, keys, label);
  return {
    ...b, account, orders,
    storeLabel: String(body.loja || body.storeLabel || '').trim().slice(0, 120),
    readStatus: enumField(body.statusLeitura || body.readStatus, READ_STATUS, 'Situação da leitura', 'nao_lido'),
    gross: f(['bruto', 'gross', 'grossAmount'], 'valor bruto'),
    discountStore: f(['descontoLoja', 'discountStore'], 'desconto arcado pela loja'),
    discountIfood: f(['descontoIfood', 'discountIfood'], 'desconto arcado pelo iFood'),
    bonus: f(['bonus'], 'bônus'),
    delivery: f(['entrega', 'delivery'], 'valor da entrega (informativo)'),
    fees: f(['taxas', 'fees'], 'taxas e comissões'),
    promotionsStore: f(['promocoesLoja', 'promotionsStore'], 'promoções e cupons da loja'),
    services: f(['servicos', 'services'], 'serviços'),
    adjustments: moneyField(body, ['ajustes', 'adjustments'], 'ajustes'),
    ifoodPagoDiscount: f(['descontoIfoodPago', 'ifoodPagoDiscount'], 'descontos do iFood Pago'),
  };
}

function validateAnotaai(body, today) {
  const b = baseFields(body, today);
  const intField = (v, label) => {
    const n = v == null || v === '' ? null : Number(v);
    if (n != null && (!Number.isInteger(n) || n < 0)) throw httpErr(400, `${label} inválido`);
    return n;
  };
  return {
    ...b,
    orders: intField(body.pedidos ?? body.orders, 'Pedidos'),
    storeLabel: String(body.loja || body.storeLabel || '').trim().slice(0, 120),
    unit: String(body.unidade || body.unit || '').trim().slice(0, 60),
    readStatus: enumField(body.statusLeitura || body.readStatus, READ_STATUS, 'Situação da leitura', 'nao_lido'),
    gross: moneyField(body, ['total', 'bruto', 'gross'], 'total do Anota Aí'),
    payments: paymentsField(body.formas || body.payments),
    robotStatus: enumField(body.statusRobo || body.robotStatus, OVERLAP_STATUS, 'Situação da cópia do robô', 'nao_conferido'),
    robotMissingOrders: intField(body.pedidosNaoCopiados ?? body.robotMissingOrders, 'Pedidos não copiados'),
    robotMissingAmount: moneyField(body, ['valorNaoCopiado', 'robotMissingAmount'], 'valor não copiado pelo robô'),
    balcaoStatus: enumField(body.statusBalcao || body.balcaoStatus, BALCAO_STATUS, 'Situação do balcão', 'nao_lido'),
    balcaoOrders: intField(body.pedidosBalcao ?? body.balcaoOrders, 'Pedidos de balcão'),
    balcaoAmount: moneyField(body, ['valorBalcao', 'balcaoAmount'], 'valor de balcão'),
  };
}

// ---------- leitura / cálculo ----------

function cashJson(r) {
  const payments = Array.isArray(r.payments) ? r.payments : [];
  const expected = num(r.expected_cash); const counted = num(r.counted_cash);
  const diferenca = expected != null && counted != null ? round2(counted - expected) : null;
  const pendencias = [];
  const rotulo = r.store_label || r.unit || 'Saipos';
  if (r.cash_status === 'nao_lido') pendencias.push(`Saipos (${rotulo}): fechamento de caixa não lido`);
  if (r.cash_status === 'aberto') pendencias.push(`Saipos (${rotulo}): caixa em aberto, ainda não fechado`);
  if (diferenca == null && r.cash_status === 'fechado') pendencias.push(`Saipos (${rotulo}): dinheiro esperado x contado não informado`);
  if (diferenca != null && diferenca !== 0 && !String(r.difference_justification || '').trim()) {
    pendencias.push(`Saipos (${rotulo}): diferença de caixa de R$ ${diferenca.toFixed(2).replace('.', ',')} sem justificativa`);
  }
  if (r.card_machine_status === 'faltando') pendencias.push(`Saipos (${rotulo}): faltou o confronto dos cupons da maquininha`);
  if (r.card_machine_status === 'nao_lido') pendencias.push(`Saipos (${rotulo}): confronto da maquininha não conferido`);
  if (r.total_amount == null && r.cash_status !== 'sem_movimento') pendencias.push(`Saipos (${rotulo}): total apurado não informado`);
  return {
    id: r.id, tipo: 'saipos', data: dateStr(r.close_date),
    unidade: r.unit || '', loja: r.store_label || '',
    statusCaixa: r.cash_status, statusCaixaRotulo: CASH_STATUS[r.cash_status] || r.cash_status,
    total: num(r.total_amount),
    pedidos: r.orders == null ? null : Number(r.orders),
    canais: (Array.isArray(r.channels) ? r.channels : []).map((c) => ({
      canal: String(c.canal || ''), pedidos: c.pedidos == null ? null : Number(c.pedidos), valor: Number(c.valor),
    })),
    formas: payments.map((p) => ({ forma: p.forma, valor: Number(p.valor) })),
    somaFormas: payments.length ? round2(payments.reduce((s, p) => s + Number(p.valor || 0), 0)) : null,
    dinheiroEsperado: expected, dinheiroContado: counted, diferenca,
    sangria: num(r.withdrawal_amount),
    statusMaquininha: r.card_machine_status, statusMaquininhaRotulo: CARD_STATUS[r.card_machine_status] || r.card_machine_status,
    obsMaquininha: r.card_machine_notes || '', justificativaDiferenca: r.difference_justification || '',
    origem: r.source || 'manual', referencia: r.source_ref || null, observacoes: r.notes || '',
    pendencias,
  };
}

const IFOOD_COMPONENTS = [
  ['discount_store', 'desconto arcado pela loja'],
  ['fees_amount', 'taxas e comissões'],
  ['promotions_store', 'promoções e cupons da loja'],
  ['services_amount', 'serviços'],
  ['bonus_amount', 'bônus'],
  ['adjustments_amount', 'ajustes'],
  ['ifood_pago_discount', 'descontos do iFood Pago'],
];

function ifoodNet(r) {
  if (r.read_status === 'nao_lido' || r.gross_amount == null) return { liquido: null, faltantes: ['valor bruto'] };
  const faltantes = IFOOD_COMPONENTS.filter(([k]) => r[k] == null).map(([, l]) => l);
  if (faltantes.length) return { liquido: null, faltantes };
  const liquido = round2(Number(r.gross_amount) - Number(r.discount_store) - Number(r.fees_amount)
    - Number(r.promotions_store) - Number(r.services_amount) + Number(r.bonus_amount)
    + Number(r.adjustments_amount) - Number(r.ifood_pago_discount));
  return { liquido, faltantes: [] };
}

function ifoodJson(r) {
  const { liquido, faltantes } = ifoodNet(r);
  const rotulo = IFOOD_ACCOUNTS[r.account] || r.account;
  const pendencias = [];
  if (r.read_status === 'nao_lido') pendencias.push(`${rotulo}: conta não lida neste dia`);
  else if (r.read_status === 'parcial') pendencias.push(`${rotulo}: leitura parcial`);
  if (liquido == null && r.read_status !== 'nao_lido') {
    pendencias.push(`${rotulo}: líquido não calculado, falta ${faltantes.join(', ')} (entrega é informativa e não entra na conta)`);
  }
  return {
    id: r.id, tipo: 'ifood', data: dateStr(r.close_date),
    conta: r.account, contaRotulo: rotulo, loja: r.store_label || '',
    statusLeitura: r.read_status, statusLeituraRotulo: READ_STATUS[r.read_status] || r.read_status,
    pedidos: r.orders == null ? null : Number(r.orders),
    bruto: num(r.gross_amount),
    descontoLoja: num(r.discount_store), descontoIfood: num(r.discount_ifood),
    bonus: num(r.bonus_amount),
    entrega: num(r.delivery_amount), entregaInformativa: true,
    taxas: num(r.fees_amount), promocoesLoja: num(r.promotions_store), servicos: num(r.services_amount),
    ajustes: num(r.adjustments_amount), descontoIfoodPago: num(r.ifood_pago_discount),
    liquido, componentesFaltantes: faltantes,
    origem: r.source || 'manual', referencia: r.source_ref || null, observacoes: r.notes || '',
    pendencias,
  };
}

function anotaJson(r) {
  const gross = num(r.gross_amount);
  const pendencias = [];
  const rotulo = r.store_label || r.unit || 'Anota Aí';
  if (r.read_status === 'nao_lido') pendencias.push(`Anota Aí (${rotulo}): leitura do dia não feita`);
  else if (r.read_status === 'parcial') pendencias.push(`Anota Aí (${rotulo}): leitura parcial`);
  // Robô: Anota Aí é origem, Saipos é cópia. Nunca soma no consolidado.
  if (r.read_status !== 'nao_lido') {
    if (r.robot_status === 'copia_faltando') {
      const qtd = r.robot_missing_orders != null ? `${Number(r.robot_missing_orders)} pedido(s)` : 'pedido(s)';
      const val = r.robot_missing_amount != null ? ` · R$ ${Number(r.robot_missing_amount).toFixed(2).replace('.', ',')}` : '';
      pendencias.push(`Anota Aí (${rotulo}): robô não copiou ${qtd}${val} para o Saipos`);
    } else if (r.robot_status !== 'conferido') {
      pendencias.push(`Anota Aí (${rotulo}): conferência da cópia do robô (origem x Saipos) não feita`);
    }
  }
  // Balcão é ocasional: sem lançamento é situação normal, não pendência.
  if (r.balcao_status === 'nao_lido' && r.read_status !== 'nao_lido') {
    pendencias.push(`Anota Aí (${rotulo}): leitura do balcão falhou/não foi feita`);
  }
  return {
    id: r.id, tipo: 'anotaai', data: dateStr(r.close_date),
    loja: r.store_label || '', unidade: r.unit || '',
    statusLeitura: r.read_status, statusLeituraRotulo: READ_STATUS[r.read_status] || r.read_status,
    pedidos: r.orders == null ? null : Number(r.orders), total: gross,
    formas: (Array.isArray(r.payments) ? r.payments : []).map((p) => ({ forma: p.forma, valor: Number(p.valor) })),
    statusRobo: r.robot_status, statusRoboRotulo: OVERLAP_STATUS[r.robot_status] || r.robot_status,
    pedidosNaoCopiados: r.robot_missing_orders == null ? null : Number(r.robot_missing_orders),
    valorNaoCopiado: num(r.robot_missing_amount),
    statusBalcao: r.balcao_status, statusBalcaoRotulo: BALCAO_STATUS[r.balcao_status] || r.balcao_status,
    pedidosBalcao: r.balcao_orders == null ? null : Number(r.balcao_orders),
    valorBalcao: num(r.balcao_amount),
    incluidoNoConsolidado: 0,
    regraConsolidado: 'Nunca soma: o robô copia as vendas do Anota Aí para o Saipos, que já contém a cópia',
    origem: r.source || 'manual', referencia: r.source_ref || null, observacoes: r.notes || '',
    pendencias,
  };
}

// ---------- comparador por loja (v2.66.0) ----------
// O caixa do Saipos é a REFERÊNCIA oficial do fechamento: é nele que os
// recepcionistas se baseiam para entregar o fechamento da noite. O
// comparador bate as outras fontes contra ele, loja por loja, e nomeia a
// pendência quando algo não bate. O Anota Aí NUNCA soma ao Saipos (o robô
// copia Anota Aí → Saipos); a diferença dele é o que o robô não copiou.
function buildComparador(caixas, ifoods, anotas) {
  const soma = (list, campo) => (list.some((x) => x[campo] != null)
    ? round2(list.reduce((s, x) => s + (x[campo] || 0), 0)) : null);
  const lojas = {};
  const pendencias = [];
  const naoAtribuidos = caixas.filter((c) => !storeKeyOf(c.loja, c.unidade));
  for (const c of naoAtribuidos) {
    pendencias.push(`Comparador: fechamento de caixa “${c.loja || c.unidade || 'Saipos'}” sem loja identificada no rótulo — não atribuído a Caldin nem a Ôyakisoba`);
  }
  for (const key of Object.keys(STORE_DEFS)) {
    const rotulo = STORE_DEFS[key];
    const meusCaixas = caixas.filter((c) => storeKeyOf(c.loja, c.unidade) === key);
    const saiposTotal = soma(meusCaixas, 'total');
    const formasCompletas = meusCaixas.length > 0 && meusCaixas.every((c) => c.somaFormas != null);
    const formasTotal = formasCompletas ? round2(meusCaixas.reduce((s, c) => s + c.somaFormas, 0)) : null;
    const diferencaFormas = saiposTotal != null && formasTotal != null ? round2(saiposTotal - formasTotal) : null;
    if (diferencaFormas != null && diferencaFormas !== 0) {
      pendencias.push(`Comparador (${rotulo}): formas de pagamento do Saipos somam ${formasTotal.toFixed(2).replace('.', ',')}, diferente do total ${saiposTotal.toFixed(2).replace('.', ',')} (diferença de ${diferencaFormas.toFixed(2).replace('.', ',')})`);
    }
    const difs = meusCaixas.filter((c) => c.diferenca != null);
    const diferencaDinheiro = difs.length ? round2(difs.reduce((s, c) => s + c.diferenca, 0)) : null;

    // Anota Aí: só existe na Caldin. Na Ôyakisoba, não se aplica.
    let anota = { aplicavel: key === 'caldin', total: null, diferencaRobo: null, statusRobo: null, status: 'nao_se_aplica' };
    if (key === 'caldin') {
      const meus = anotas.filter((a) => storeKeyOf(a.loja, a.unidade) !== 'oyakisoba');
      anota.total = soma(meus, 'total');
      const faltando = meus.filter((a) => a.statusRobo === 'copia_faltando');
      anota.diferencaRobo = faltando.length
        ? (faltando.some((a) => a.valorNaoCopiado != null) ? round2(faltando.reduce((s, a) => s + (a.valorNaoCopiado || 0), 0)) : null)
        : (meus.length && meus.every((a) => a.statusRobo === 'conferido') ? 0 : null);
      anota.statusRobo = meus.length ? meus.map((a) => a.statusRobo).join(',') : null;
      anota.status = !meus.length || meus.some((a) => a.statusLeitura === 'nao_lido') ? 'nao_lido'
        : anota.diferencaRobo == null ? 'pendente' : anota.diferencaRobo === 0 ? 'batido' : 'diferenca';
    }

    const f = ifoods.find((x) => x.conta === key) || null;
    const retencaoIfood = f && f.bruto != null && f.liquido != null ? round2(f.bruto - f.liquido) : null;
    const ifood = {
      conta: key, contaRotulo: IFOOD_ACCOUNTS[key],
      pedidos: f ? f.pedidos : null, bruto: f ? f.bruto : null, liquido: f ? f.liquido : null,
      retencao: retencaoIfood,
      status: !f || f.statusLeitura === 'nao_lido' ? 'nao_lido' : f.liquido == null ? 'pendente' : 'batido',
    };

    const saipos = {
      referencia: true,
      total: saiposTotal, formasTotal, diferencaFormas, diferencaDinheiro,
      registros: meusCaixas.length,
      status: !meusCaixas.length ? 'nao_lido'
        : meusCaixas.some((c) => c.statusCaixa === 'nao_lido' || c.statusCaixa === 'aberto') ? 'pendente'
        : (diferencaFormas != null && diferencaFormas !== 0) || (diferencaDinheiro != null && diferencaDinheiro !== 0 && difs.some((c) => !c.justificativaDiferenca)) ? 'diferenca'
        : 'batido',
    };
    const fontes = [saipos.status, ifood.status, ...(anota.aplicavel ? [anota.status] : [])];
    lojas[key] = {
      loja: key, lojaRotulo: rotulo, saipos, anotaai: anota, ifood,
      veredito: fontes.every((s) => s === 'batido') ? 'batido' : 'com_pendencias',
    };
  }
  return { lojas, naoAtribuidos: naoAtribuidos.length, pendencias };
}

// ---------- verificações do fechamento (v2.66.0) ----------
async function loadChecks(db, companyId, date) {
  const { rows } = await db.query(
    'SELECT * FROM daily_closing_checks WHERE company_id = $1 AND close_date = $2 ORDER BY store_key, check_key',
    [companyId, date]);
  const porLoja = {};
  for (const key of Object.keys(STORE_DEFS)) {
    porLoja[key] = CHECK_DEFS.filter((d) => d.lojas.includes(key)).map((d) => {
      const r = rows.find((x) => x.store_key === key && x.check_key === d.key);
      return {
        item: d.key, rotulo: d.rotulo,
        marcado: r ? !!r.checked : false,
        justificativa: r ? (r.justification || '') : '',
        atualizadoEm: r ? r.updated_at : null,
      };
    });
  }
  return porLoja;
}

function checksPendencias(verificacoes) {
  const out = [];
  for (const [key, itens] of Object.entries(verificacoes)) {
    const faltam = itens.filter((i) => !i.marcado && !String(i.justificativa || '').trim());
    if (faltam.length) {
      out.push(`Verificação do fechamento (${STORE_DEFS[key]}): faltam marcar ou justificar: ${faltam.map((i) => i.rotulo).join('; ')}`);
    }
  }
  return out;
}

async function saveCheck(db, { companyId, actorId, body, today }) {
  const date = String(body.data || body.date || '').slice(0, 10);
  if (!isDate(date)) throw httpErr(400, 'Data inválida (use AAAA-MM-DD)');
  if (date > today) throw httpErr(400, 'Data da verificação não pode ser futura');
  const loja = String(body.loja || body.storeKey || '').trim().toLowerCase();
  if (!STORE_DEFS[loja]) throw httpErr(400, 'Loja inválida (caldin ou oyakisoba)');
  const def = CHECK_DEFS.find((d) => d.key === String(body.item || body.checkKey || '').trim());
  if (!def || !def.lojas.includes(loja)) throw httpErr(400, 'Item de verificação inválido para esta loja');
  const marcado = body.marcado === true || body.checked === true || body.marcado === 'true';
  const justificativa = String(body.justificativa || body.justification || '').trim().slice(0, 500);
  const { rows } = await db.query(
    `INSERT INTO daily_closing_checks (id, company_id, close_date, store_key, check_key, checked, justification, updated_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (company_id, close_date, store_key, check_key)
     DO UPDATE SET checked = EXCLUDED.checked, justification = EXCLUDED.justification,
                   updated_by = EXCLUDED.updated_by, updated_at = now()
     RETURNING *`,
    [crypto.randomUUID(), companyId, date, loja, def.key, marcado, justificativa, actorId || null]);
  return rows[0];
}

// ---------- mini metas do dia (v2.68.0) ----------
// Metas do Elvis: 90 pedidos e R$ 6.000,00 de vendas brutas por dia, como
// padrão quando o dia não tem registro próprio em daily_goals. A tela de
// Mini Metas mostra quanto FALTA para bater cada meta, o que passou FORA
// do iFood (total do Saipos − canal iFood) e o gasto com entregas do dia.
// Sem fonte real, o campo fica null e a tela nomeia a pendência — nunca
// zero escondido.
const GOAL_DEFAULTS = { ordersTarget: 90, revenueTarget: 6000, ifoodMaxPct: 65 };

function goalJson(r) {
  if (!r) {
    return {
      registrada: false,
      metaPedidos: GOAL_DEFAULTS.ordersTarget,
      metaVendas: GOAL_DEFAULTS.revenueTarget,
      ifoodMaxPct: GOAL_DEFAULTS.ifoodMaxPct,
      gastoEntregasManual: null,
    };
  }
  return {
    registrada: true,
    metaPedidos: Number(r.orders_target),
    metaVendas: num(r.revenue_target),
    ifoodMaxPct: num(r.ifood_max_pct) ?? GOAL_DEFAULTS.ifoodMaxPct,
    gastoEntregasManual: num(r.delivery_expense),
  };
}

async function loadGoal(db, companyId, date) {
  const { rows } = await db.query(
    'SELECT * FROM daily_goals WHERE company_id = $1 AND goal_date = $2',
    [companyId, date]);
  return rows[0] || null;
}

// Salva as metas do dia (e o gasto manual com entregas). Campo não enviado
// mantém o valor já registrado (ou o padrão); gastoEntregas vazio/null
// limpa para "não lançado" — nunca vira zero escondido.
async function saveGoal(db, { companyId, actorId, body, today }) {
  const date = String(body.data || body.date || today).slice(0, 10);
  if (!isDate(date)) throw httpErr(400, 'Data inválida (use AAAA-MM-DD)');
  if (date > today) throw httpErr(400, 'Data das metas não pode ser futura');
  const atual = await loadGoal(db, companyId, date);
  const base = goalJson(atual);

  let ordersTarget = base.metaPedidos;
  const rawPedidos = body.metaPedidos ?? body.ordersTarget ?? body.orders_target;
  if (rawPedidos !== undefined) {
    const n = Number(rawPedidos);
    if (!Number.isInteger(n) || n < 0) throw httpErr(400, 'Meta de pedidos inválida (número inteiro, zero ou maior)');
    ordersTarget = n;
  }
  let revenueTarget = base.metaVendas;
  const rawVendas = body.metaVendas ?? body.revenueTarget ?? body.revenue_target;
  if (rawVendas !== undefined) {
    const n = parseMoney(rawVendas);
    if (n == null || !(n >= 0)) throw httpErr(400, 'Meta de vendas inválida');
    revenueTarget = round2(n);
  }
  // Teto do iFood no mix (v2.69.0): percentual de 0 a 100. Campo não
  // enviado mantém o teto já registrado (ou o padrão de 65%).
  let ifoodMaxPct = base.ifoodMaxPct;
  const rawTeto = body.ifoodMaxPct ?? body.ifood_max_pct;
  if (rawTeto !== undefined) {
    const n = Number(String(rawTeto).replace(',', '.'));
    if (!Number.isFinite(n) || n < 0 || n > 100) throw httpErr(400, 'Teto do iFood inválido (percentual de 0 a 100)');
    ifoodMaxPct = round2(n);
  }
  let deliveryExpense = base.gastoEntregasManual;
  // null explícito é significativo aqui (limpa para "não lançado"), então a
  // presença do campo é testada com !== undefined, nunca com ??.
  const rawGasto = body.gastoEntregas !== undefined ? body.gastoEntregas
    : body.deliveryExpense !== undefined ? body.deliveryExpense
    : body.delivery_expense;
  if (rawGasto !== undefined) {
    if (rawGasto === null || rawGasto === '') deliveryExpense = null;
    else {
      const n = parseMoney(rawGasto);
      if (n == null || !(n >= 0)) throw httpErr(400, 'Gasto com entregas inválido');
      deliveryExpense = round2(n);
    }
  }
  const { rows } = await db.query(
    `INSERT INTO daily_goals (company_id, goal_date, orders_target, revenue_target, delivery_expense, ifood_max_pct, updated_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (company_id, goal_date)
     DO UPDATE SET orders_target = EXCLUDED.orders_target, revenue_target = EXCLUDED.revenue_target,
                   delivery_expense = EXCLUDED.delivery_expense, ifood_max_pct = EXCLUDED.ifood_max_pct,
                   updated_by = EXCLUDED.updated_by,
                   updated_at = now()
     RETURNING *`,
    [companyId, date, ordersTarget, revenueTarget, deliveryExpense, ifoodMaxPct, actorId || null]);
  return rows[0];
}

const canalEhIfood = (nome) => String(nome || '').trim().toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '') === 'ifood';

// Monta o bloco das Mini Metas a partir das fontes já carregadas do dia.
// pedidos/vendas do Saipos: soma dos fechamentos de caixa (null quando
// nenhuma fonte informou — pendência nomeada na tela, nunca zero).
// iFood: primeiro tenta o canal iFood dos canais do Saipos; sem canais,
// cai para a soma das duas contas do fechamento iFood, com a fonte
// rotulada. Fora do iFood = total do Saipos − iFood (só quando os dois
// lados existem). Mix de canais = % do iFood x % dos outros canais (valor
// e pedidos), com o teto-meta do iFood do dia (v2.69.0).
function buildMiniMetas({ date, caixas, ifoods, faturamentoSaipos, goalRow }) {
  const metas = goalJson(goalRow);
  const somaNull = (list, campo) => (list.some((x) => x[campo] != null)
    ? round2(list.reduce((s, x) => s + (x[campo] || 0), 0)) : null);
  const pedidosSaipos = (() => {
    const com = caixas.filter((c) => c.pedidos != null);
    return com.length ? com.reduce((s, c) => s + c.pedidos, 0) : null;
  })();

  const canaisMap = new Map();
  for (const c of caixas) {
    for (const ch of c.canais || []) {
      const chave = ch.canal.toLowerCase();
      const atual = canaisMap.get(chave) || { canal: ch.canal, pedidos: null, valor: 0 };
      atual.valor = round2(atual.valor + Number(ch.valor || 0));
      if (ch.pedidos != null) atual.pedidos = (atual.pedidos || 0) + ch.pedidos;
      canaisMap.set(chave, atual);
    }
  }
  const canaisSaipos = [...canaisMap.values()];

  let ifood = { pedidos: null, valor: null, fonte: null };
  const canalIfood = canaisSaipos.find((c) => canalEhIfood(c.canal));
  if (canalIfood) {
    ifood = { pedidos: canalIfood.pedidos, valor: canalIfood.valor, fonte: 'saipos' };
  } else if (ifoods.length) {
    const p = somaNull(ifoods, 'pedidos');
    const v = somaNull(ifoods, 'bruto');
    if (p != null || v != null) ifood = { pedidos: p, valor: v, fonte: 'fechamento_ifood' };
  }
  const foraIfood = {
    pedidos: pedidosSaipos != null && ifood.pedidos != null ? pedidosSaipos - ifood.pedidos : null,
    valor: faturamentoSaipos != null && ifood.valor != null ? round2(faturamentoSaipos - ifood.valor) : null,
  };

  // Mix de canais (v2.69.0, pedido do Elvis em 27/12/2026): quantos % das
  // vendas são iFood e quantos % são outros canais — pela MESMA fonte do
  // iFood usada acima (canal iFood dos canais do Saipos ou, sem canais, a
  // soma das duas contas do fechamento iFood). O mix também é META: o
  // iFood tem um teto (ifoodMaxPct do dia, padrão 65%) e o status é pelo
  // VALOR. Sem os dois lados (total do Saipos e parte do iFood) o
  // percentual fica null — pendência nomeada na tela, nunca zero escondido.
  const round1 = (n) => Math.round(n * 10) / 10;
  const pctDe = (parte, total) => (parte != null && total != null && total > 0
    ? round1((parte / total) * 100) : null);
  const pctIfoodValor = pctDe(ifood.valor, faturamentoSaipos);
  const pctIfoodPedidos = pctDe(ifood.pedidos, pedidosSaipos);
  const mix = {
    pctIfoodValor,
    pctOutrosValor: pctIfoodValor != null ? round1(100 - pctIfoodValor) : null,
    pctIfoodPedidos,
    pctOutrosPedidos: pctIfoodPedidos != null ? round1(100 - pctIfoodPedidos) : null,
    ifoodMaxPct: metas.ifoodMaxPct,
    status: pctIfoodValor == null ? null : (pctIfoodValor <= metas.ifoodMaxPct ? 'dentro' : 'acima'),
  };

  // Gasto com entregas: o que o fechamento iFood registrou como entrega
  // (informativo) + o gasto manual do dia (motoboy/direto), quando lançado.
  const entregaIfood = somaNull(ifoods, 'entrega');
  const partes = [entregaIfood, metas.gastoEntregasManual].filter((v) => v != null);
  const gastoEntregas = {
    ifood: entregaIfood,
    manual: metas.gastoEntregasManual,
    total: partes.length ? round2(partes.reduce((s, v) => s + v, 0)) : null,
  };

  return {
    data: date,
    ...metas,
    pedidosSaipos,
    vendasSaipos: faturamentoSaipos,
    canaisSaipos,
    ifood,
    foraIfood,
    mix,
    gastoEntregas,
    faltaPedidos: pedidosSaipos != null ? Math.max(0, metas.metaPedidos - pedidosSaipos) : null,
    faltaVendas: faturamentoSaipos != null ? round2(Math.max(0, metas.metaVendas - faturamentoSaipos)) : null,
  };
}

async function getClosing(db, companyId, date) {
  if (!isDate(date)) throw httpErr(400, 'Data inválida (use AAAA-MM-DD)');
  const [cash, ifood, anota, goalRow] = await Promise.all([
    db.query('SELECT * FROM daily_cash_closings WHERE company_id = $1 AND close_date = $2 ORDER BY unit, store_label, created_at', [companyId, date]),
    db.query('SELECT * FROM daily_ifood_closings WHERE company_id = $1 AND close_date = $2 ORDER BY account', [companyId, date]),
    db.query('SELECT * FROM daily_anotaai_closings WHERE company_id = $1 AND close_date = $2 ORDER BY store_label, created_at', [companyId, date]),
    loadGoal(db, companyId, date),
  ]);
  // Última atualização do dia: o maior updated_at entre todas as fontes
  // (caixa, iFood, Anota Aí e metas) — a tela de Mini Metas mostra a hora
  // para o Elvis saber se o número que está vendo é o de agora.
  const ultimaAtualizacao = [...cash.rows, ...ifood.rows, ...anota.rows, ...(goalRow ? [goalRow] : [])]
    .map((r) => r.updated_at).filter(Boolean)
    .reduce((max, v) => (max == null || new Date(v) > new Date(max) ? v : max), null);
  const caixas = cash.rows.map(cashJson);
  const ifoods = ifood.rows.map(ifoodJson);
  const anotas = anota.rows.map(anotaJson);
  const pendencias = [];
  if (!caixas.length) pendencias.push('Saipos: nenhum fechamento de caixa registrado neste dia');
  if (!anotas.length) pendencias.push('Anota Aí: leitura do dia não registrada (origem das vendas e balcão)');
  for (const conta of Object.keys(IFOOD_ACCOUNTS)) {
    if (!ifoods.some((f) => f.conta === conta)) pendencias.push(`${IFOOD_ACCOUNTS[conta]}: conta não lida neste dia`);
  }
  for (const c of caixas) pendencias.push(...c.pendencias);
  for (const f of ifoods) pendencias.push(...f.pendencias);
  for (const a of anotas) pendencias.push(...a.pendencias);

  // Comparador por loja (Saipos = referência) e caixas de verificação:
  // o dia só vira "fechado" com as fontes batidas E cada verificação
  // aplicável marcada ou justificada (regra do Elvis, 25/12/2026).
  const comparador = buildComparador(caixas, ifoods, anotas);
  pendencias.push(...comparador.pendencias);
  const verificacoes = await loadChecks(db, companyId, date);
  pendencias.push(...checksPendencias(verificacoes));

  const somaNull = (list, campo) => (list.some((x) => x[campo] != null)
    ? round2(list.reduce((s, x) => s + (x[campo] || 0), 0)) : null);
  const faturamentoSaipos = somaNull(caixas, 'total');
  // Consolidado = Saipos, e só. O Anota Aí nunca soma (o robô copia as
  // vendas dele para o Saipos) e o líquido do iFood também não (os pedidos
  // do iFood já passam pelo caixa do Saipos).
  const faturamentoConsolidado = faturamentoSaipos;
  const liquidos = ifoods.map((f) => f.liquido);
  const nossoLiquidoIfood = Object.keys(IFOOD_ACCOUNTS).every((c) => ifoods.some((f) => f.conta === c && f.liquido != null))
    ? round2(liquidos.reduce((s, v) => s + (v || 0), 0)) : null;
  const diferencas = caixas.filter((c) => c.diferenca != null && c.diferenca !== 0);
  const veredito = pendencias.length === 0 ? 'fechado' : 'em_aberto';
  return {
    data: date,
    veredito,
    vereditoRotulo: veredito === 'fechado'
      ? 'Dia fechado: caixa conferido, maquininha confrontada, fontes batidas no comparador e verificações marcadas ou justificadas'
      : 'Dia em aberto: ver as pendências abaixo',
    faturamentoSaipos,
    faturamentoConsolidado,
    consolidadoCompleto: faturamentoSaipos != null,
    consolidadoRessalva: 'Anota Aí nunca soma no consolidado: o robô copia as vendas dele para o Saipos',
    nossoLiquidoIfood,
    nossoLiquidoIfoodCompleto: nossoLiquidoIfood != null,
    diferencasCaixa: diferencas.map((c) => ({ loja: c.loja || c.unidade || 'Saipos', diferenca: c.diferenca, justificada: !!c.justificativaDiferenca })),
    pendencias,
    miniMetas: buildMiniMetas({ date, caixas, ifoods, faturamentoSaipos, goalRow }),
    ultimaAtualizacao,
    comparador: comparador.lojas,
    comparadorPendencias: comparador.pendencias,
    verificacoes,
    saipos: caixas, ifood: ifoods, anotaai: anotas,
    formulas: {
      ifoodLiquido: 'bruto − desconto da loja − taxas/comissões − promoções e cupons da loja − serviços + bônus + ajustes − descontos do iFood Pago (entrega fora da conta: contrato full service, entrega é do iFood)',
      consolidado: 'faturamento consolidado = faturamento do Saipos (norte do dia). O Anota Aí NUNCA soma: o robô de vendas copia as vendas dele para o Saipos. O líquido do iFood também NÃO soma, porque os pedidos do iFood já passam pelo caixa do Saipos',
    },
  };
}

async function listHistory(db, companyId, days = 31) {
  const { rows } = await db.query(
    `SELECT DISTINCT close_date FROM (
       SELECT close_date FROM daily_cash_closings WHERE company_id = $1
       UNION SELECT close_date FROM daily_ifood_closings WHERE company_id = $1
       UNION SELECT close_date FROM daily_anotaai_closings WHERE company_id = $1
     ) d ORDER BY close_date DESC LIMIT $2`,
    [companyId, days]
  );
  const out = [];
  for (const r of rows) {
    const c = await getClosing(db, companyId, dateStr(r.close_date));
    out.push({
      data: c.data, veredito: c.veredito,
      faturamentoSaipos: c.faturamentoSaipos, faturamentoConsolidado: c.faturamentoConsolidado,
      nossoLiquidoIfood: c.nossoLiquidoIfood, pendencias: c.pendencias.length,
    });
  }
  return out;
}

// ---------- escrita (manual estruturada; importação automática é integração futura) ----------

async function upsertByRef(db, table, companyId, v, insertSql, insertParams, updateSql, updateParams) {
  if (v.sourceRef) {
    const { rows } = await db.query(`SELECT id FROM ${table} WHERE company_id = $1 AND source_ref = $2 LIMIT 1`, [companyId, v.sourceRef]);
    if (rows[0]) {
      const { rows: upd } = await db.query(updateSql, updateParams(rows[0].id));
      return { row: upd[0], jaExistia: true };
    }
  }
  const { rows } = await db.query(insertSql, insertParams(crypto.randomUUID()));
  return { row: rows[0], jaExistia: false };
}

async function saveCash(db, { companyId, actorId, body, today, id = null }) {
  const v = validateCash(body, today);
  const params = (rid) => [rid, companyId, v.date, v.unit, v.storeLabel, v.cashStatus, v.total,
    JSON.stringify(v.payments), v.expectedCash, v.countedCash, v.withdrawal, v.cardMachineStatus,
    v.cardMachineNotes, v.differenceJustification, v.source, v.sourceRef, v.notes,
    v.orders, JSON.stringify(v.channels), actorId || null];
  const updSql = (where) =>
    `UPDATE daily_cash_closings SET close_date=$3, unit=$4, store_label=$5, cash_status=$6, total_amount=$7,
            payments=$8, expected_cash=$9, counted_cash=$10, withdrawal_amount=$11, card_machine_status=$12,
            card_machine_notes=$13, difference_justification=$14, source=$15, source_ref=$16, notes=$17,
            orders=$18, channels=$19, updated_at=now()
      WHERE ${where} RETURNING *`;
  const updParams = (rid) => params(rid).slice(0, 19);
  if (id) {
    const { rows } = await db.query(updSql('id=$1 AND company_id=$2'), updParams(id));
    if (!rows[0]) throw httpErr(404, 'Fechamento de caixa não encontrado');
    return { row: rows[0], jaExistia: true };
  }
  return upsertByRef(db, 'daily_cash_closings', companyId, v,
    `INSERT INTO daily_cash_closings (id, company_id, close_date, unit, store_label, cash_status, total_amount,
        payments, expected_cash, counted_cash, withdrawal_amount, card_machine_status, card_machine_notes,
        difference_justification, source, source_ref, notes, orders, channels, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING *`,
    params,
    updSql('id=$1 AND company_id=$2'),
    (rid) => params(rid).slice(0, 19));
}

async function saveIfood(db, { companyId, actorId, body, today, id = null }) {
  const v = validateIfood(body, today);
  const vals = [v.date, v.account, v.storeLabel, v.readStatus, v.orders, v.gross, v.discountStore, v.discountIfood,
    v.bonus, v.delivery, v.fees, v.promotionsStore, v.services, v.adjustments, v.ifoodPagoDiscount, v.source, v.sourceRef, v.notes];
  if (id) {
    const { rows } = await db.query(
      `UPDATE daily_ifood_closings SET close_date=$3, account=$4, store_label=$5, read_status=$6, orders=$7,
              gross_amount=$8, discount_store=$9, discount_ifood=$10, bonus_amount=$11, delivery_amount=$12,
              fees_amount=$13, promotions_store=$14, services_amount=$15, adjustments_amount=$16,
              ifood_pago_discount=$17, source=$18, source_ref=$19, notes=$20, updated_at=now()
        WHERE id=$1 AND company_id=$2 RETURNING *`,
      [id, companyId, ...vals]);
    if (!rows[0]) throw httpErr(404, 'Fechamento iFood não encontrado');
    return { row: rows[0], jaExistia: true };
  }
  return upsertByRef(db, 'daily_ifood_closings', companyId, v,
    `INSERT INTO daily_ifood_closings (id, company_id, close_date, account, store_label, read_status, orders,
        gross_amount, discount_store, discount_ifood, bonus_amount, delivery_amount, fees_amount,
        promotions_store, services_amount, adjustments_amount, ifood_pago_discount, source, source_ref, notes, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) RETURNING *`,
    (rid) => [rid, companyId, ...vals, actorId || null],
    `UPDATE daily_ifood_closings SET close_date=$3, account=$4, store_label=$5, read_status=$6, orders=$7,
            gross_amount=$8, discount_store=$9, discount_ifood=$10, bonus_amount=$11, delivery_amount=$12,
            fees_amount=$13, promotions_store=$14, services_amount=$15, adjustments_amount=$16,
            ifood_pago_discount=$17, source=$18, source_ref=$19, notes=$20, updated_at=now()
      WHERE id=$1 AND company_id=$2 RETURNING *`,
    (rid) => [rid, companyId, ...vals]);
}

async function saveAnotaai(db, { companyId, actorId, body, today, id = null }) {
  const v = validateAnotaai(body, today);
  const vals = [v.date, v.storeLabel, v.unit, v.readStatus, v.orders, v.gross, JSON.stringify(v.payments),
    v.robotStatus, v.robotMissingOrders, v.robotMissingAmount,
    v.balcaoStatus, v.balcaoOrders, v.balcaoAmount, v.source, v.sourceRef, v.notes];
  const upd = `SET close_date=$3, store_label=$4, unit=$5, read_status=$6, orders=$7,
              gross_amount=$8, payments=$9, robot_status=$10, robot_missing_orders=$11, robot_missing_amount=$12,
              balcao_status=$13, balcao_orders=$14, balcao_amount=$15,
              source=$16, source_ref=$17, notes=$18, updated_at=now()`;
  if (id) {
    const { rows } = await db.query(
      `UPDATE daily_anotaai_closings ${upd} WHERE id=$1 AND company_id=$2 RETURNING *`,
      [id, companyId, ...vals]);
    if (!rows[0]) throw httpErr(404, 'Fechamento Anota Aí não encontrado');
    return { row: rows[0], jaExistia: true };
  }
  return upsertByRef(db, 'daily_anotaai_closings', companyId, v,
    `INSERT INTO daily_anotaai_closings (id, company_id, close_date, store_label, unit, read_status, orders,
        gross_amount, payments, robot_status, robot_missing_orders, robot_missing_amount,
        balcao_status, balcao_orders, balcao_amount, source, source_ref, notes, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING *`,
    (rid) => [rid, companyId, ...vals, actorId || null],
    `UPDATE daily_anotaai_closings ${upd} WHERE id=$1 AND company_id=$2 RETURNING *`,
    (rid) => [rid, companyId, ...vals]);
}

function registerFechamentoDiaRoutes(app, { pool, auth, requireRole, requireCompany, audit, todayISO }) {
  const adminOnly = [auth, requireRole('admin')];
  const tipos = {
    caixa: { table: 'daily_cash_closings', save: saveCash, json: cashJson, rotulo: 'Fechamento de caixa (Saipos)' },
    ifood: { table: 'daily_ifood_closings', save: saveIfood, json: ifoodJson, rotulo: 'Fechamento iFood' },
    anotaai: { table: 'daily_anotaai_closings', save: saveAnotaai, json: anotaJson, rotulo: 'Fechamento Anota Aí' },
  };

  app.get('/api/admin/fechamento-dia', ...adminOnly, async (req, res) => {
    requireCompany(req);
    res.json(await getClosing(pool, req.user.companyId, String(req.query.data || todayISO()).slice(0, 10)));
  });

  // Mini Metas (v2.68.0): salva as metas do dia (pedidos e vendas brutas) e
  // o gasto manual com entregas. Sem registro, o dia usa o padrão 90/6000.
  // v2.69.0: salva também o teto do iFood no mix (ifoodMaxPct, padrão 65%).
  app.post('/api/admin/mini-metas', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const row = await saveGoal(pool, {
      companyId: req.user.companyId, actorId: req.user.id, body: req.body || {}, today: todayISO(),
    });
    await audit(req.user, 'mini_metas_salvas', `Mini metas ${dateStr(row.goal_date)}: ${row.orders_target} pedidos · R$ ${Number(row.revenue_target).toFixed(2)} · teto iFood ${Number(row.ifood_max_pct)}%${row.delivery_expense != null ? ` · entregas R$ ${Number(row.delivery_expense).toFixed(2)}` : ''}`);
    res.json({ ok: true, metas: { data: dateStr(row.goal_date), ...goalJson(row) } });
  });

  app.post('/api/admin/fechamento-dia/verificacoes', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const row = await saveCheck(pool, {
      companyId: req.user.companyId, actorId: req.user.id, body: req.body || {}, today: todayISO(),
    });
    await audit(req.user, 'fechamento_dia_verificacao', `Verificação ${row.store_key}/${row.check_key} em ${dateStr(row.close_date)}: ${row.checked ? 'marcada' : 'desmarcada'}${row.justification ? ' (com justificativa)' : ''}`);
    res.json({ ok: true, verificacao: { loja: row.store_key, item: row.check_key, marcado: !!row.checked, justificativa: row.justification || '' } });
  });

  app.get('/api/admin/fechamento-dia/historico', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const dias = Math.min(62, Math.max(1, Number(req.query.dias) || 31));
    res.json({ historico: await listHistory(pool, req.user.companyId, dias) });
  });

  for (const [tipo, cfg] of Object.entries(tipos)) {
    app.post(`/api/admin/fechamento-dia/${tipo}`, ...adminOnly, async (req, res) => {
      requireCompany(req);
      const { row, jaExistia } = await cfg.save(pool, {
        companyId: req.user.companyId, actorId: req.user.id, body: req.body || {}, today: todayISO(),
      });
      await audit(req.user, 'fechamento_dia_registrado', `${cfg.rotulo} ${dateStr(row.close_date)}${jaExistia ? ' (atualizado)' : ''}`);
      res.status(jaExistia ? 200 : 201).json({ ok: true, registro: cfg.json(row), jaExistia });
    });
    app.put(`/api/admin/fechamento-dia/${tipo}/:id`, ...adminOnly, async (req, res) => {
      requireCompany(req);
      const { row } = await cfg.save(pool, {
        companyId: req.user.companyId, actorId: req.user.id, body: req.body || {}, today: todayISO(), id: req.params.id,
      });
      await audit(req.user, 'fechamento_dia_editado', `${cfg.rotulo} ${dateStr(row.close_date)}`);
      res.json({ ok: true, registro: cfg.json(row) });
    });
    app.delete(`/api/admin/fechamento-dia/${tipo}/:id`, ...adminOnly, async (req, res) => {
      requireCompany(req);
      const { rows } = await pool.query(
        `DELETE FROM ${cfg.table} WHERE id = $1 AND company_id = $2 RETURNING close_date`,
        [req.params.id, req.user.companyId]);
      if (!rows[0]) throw httpErr(404, 'Registro não encontrado');
      await audit(req.user, 'fechamento_dia_excluido', `${cfg.rotulo} ${dateStr(rows[0].close_date)}`);
      res.json({ ok: true });
    });
  }
}

module.exports = {
  registerFechamentoDiaRoutes, getClosing, listHistory,
  saveCash, saveIfood, saveAnotaai, saveCheck, loadChecks, buildComparador, storeKeyOf,
  saveGoal, loadGoal, goalJson, buildMiniMetas, GOAL_DEFAULTS,
  validateCash, validateIfood, validateAnotaai, cashJson, ifoodJson, anotaJson, ifoodNet,
  IFOOD_ACCOUNTS, CASH_STATUS, CARD_STATUS, READ_STATUS, OVERLAP_STATUS, BALCAO_STATUS,
  STORE_DEFS, CHECK_DEFS,
};
