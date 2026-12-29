'use strict';

// Histórico de compras (v2.75.0, pedido do Elvis em 29/12/2026): TODA compra
// realizada fica organizada num lugar só, dentro da área Compras — com data,
// fornecedor, valor total e os itens comprados linha a linha (nome,
// quantidade, unidade, preço unitário e valor da linha).
//
// Por que nasceu: as compras viviam espalhadas — a conta no Financeiro
// (financial_entries, com os itens só como texto livre nas observações) e a
// entrada de estoque (stock_moves). Um relatório de gastos chegou a perder
// compras por isso, e o Elvis cobrou: "toda vez que faço uma compra cria no
// item compras uma organização de todas as compras realizadas, com data,
// valor e o que foi cada item comprado".
//
// Como funciona:
// - Tabelas purchases (a compra) e purchase_items (as linhas), criadas no
//   SCHEMA de server/db.js e no SQL de migrations/2026-12-29-purchases-history.sql.
// - Registrar uma compra (tela/integração) grava TUDO junto, numa transação
//   só: o histórico (purchases + purchase_items), a conta no Financeiro
//   (financial_entries, origem 'compra-historico') e, para cada linha ligada
//   a um item do catálogo, a entrada de estoque (stock_moves), o histórico
//   de preços (price_history) e a atualização de saldo/custo do item —
//   mesmo caminho da compra avulsa de estoque.js, sem duplicar a conta na
//   tela "Compras por data" (que lê o price_history e ignora a origem
//   'compra-historico' nas contas, como já faz com as demais origens que
//   não são 'integracao'/'manual').
// - Dado que falta NUNCA vira zero: linha sem preço guarda NULL e a tela
//   mostra a pendência "⚠ sem preço"; compra sem total guarda NULL e
//   aparece como "⚠ sem total" (e, sem total, nenhuma conta é criada no
//   Financeiro — conta exige valor; a pendência fica nomeada no histórico).
// - Relançar com a mesma referência (source_ref) não duplica: devolve a
//   compra existente com jaExistia=true, sem tocar em financeiro/estoque.
// - Empresas sempre separadas: tudo é filtrado por company_id, e a
//   titularidade (pj/pf/duvidoso) é copiada da conta, como no Financeiro.
// - Valores são coisa de administrador: as rotas da tela exigem papel admin
//   (igual ao Financeiro); na integração, o escopo é o de "compras".
const crypto = require('crypto');
const { createEntry, parseMoney, parseOwner } = require('./financeiro');
const { ensureItem, findByAlias, normalizeName } = require('./estoque');
const { UNITS } = require('./custos');
const { checkPackagingCap } = require('./embalagem');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function httpErr(status, msg) { const e = new Error(msg); e.status = status; return e; }
const isDate = (s) => DATE_RE.test(String(s || '')) && !Number.isNaN(new Date(`${s}T12:00:00`).getTime());
const dateStr = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v || '').slice(0, 10));
const round2 = (n) => Math.round(n * 100) / 100;
const round4 = (n) => Math.round(n * 10000) / 10000;
const norm = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');

// Quantidade: número maior que zero, aceita "2", "2.5" e "2,5" (mesma regra
// do consumo da equipe). Sem quantidade informada, devolve null — a linha
// fica sem quantidade, nunca com quantidade inventada.
function parseQty(raw) {
  if (raw == null || raw === '') return null;
  const n = Number(String(raw).trim().replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) throw httpErr(400, 'Quantidade deve ser um número maior que zero');
  return Math.round(n * 1000) / 1000;
}

function parsePeriod(query, today) {
  const mesInicio = `${today.slice(0, 8)}01`;
  const de = String(query.de || query.from || mesInicio).slice(0, 10);
  const ate = String(query.ate || query.to || query.de || today).slice(0, 10);
  if (!isDate(de) || !isDate(ate)) throw httpErr(400, 'Período inválido (use AAAA-MM-DD)');
  if (de > ate) throw httpErr(400, 'Data inicial maior que a data final');
  return { de, ate };
}

function itemJson(r) {
  const unitPrice = r.unit_price == null ? null : Number(r.unit_price);
  const lineTotal = r.line_total == null ? null : Number(r.line_total);
  return {
    id: r.id,
    itemId: r.item_id || null,
    item: r.name,
    quantidade: r.quantity == null ? null : Number(r.quantity),
    unidade: r.unit || 'unidade',
    precoUnitario: unitPrice,
    valorLinha: lineTotal,
    // Pendência visível: linha sem preço não é linha de R$ 0,00.
    semPreco: unitPrice == null && lineTotal == null,
  };
}

function purchaseJson(r, itens) {
  const total = r.total == null ? null : Number(r.total);
  return {
    id: r.id,
    data: dateStr(r.purchase_date),
    fornecedor: r.supplier || '',
    total,
    semTotal: total == null,
    formaPagamento: r.payment_method || '',
    pagoEm: r.paid_at ? dateStr(r.paid_at) : null,
    vencimento: r.due_date ? dateStr(r.due_date) : null,
    situacao: r.paid_at ? 'pago' : 'a_pagar',
    origem: r.source || 'manual',
    referencia: r.source_ref || '',
    observacoes: r.notes || '',
    titularidade: r.owner || 'pj',
    contaId: r.financial_entry_id || null,
    criadoEm: r.created_at,
    itens: (itens || []).map(itemJson),
  };
}

async function getPurchase(db, companyId, id) {
  const { rows } = await db.query(
    'SELECT * FROM purchases WHERE id = $1 AND company_id = $2', [id, companyId]);
  if (!rows[0]) throw httpErr(404, 'Compra não encontrada');
  const { rows: itens } = await db.query(
    'SELECT * FROM purchase_items WHERE purchase_id = $1 ORDER BY sort_order, created_at', [id]);
  return purchaseJson(rows[0], itens);
}

// Lista do período com os itens de cada compra, agrupada por dia (mais
// recente primeiro), e os totais que a tela mostra no topo: hoje, últimos
// 7 dias, mês atual e o período filtrado — sempre da empresa logada.
// Total de compra sem total lançado não entra na soma (fica contado em
// semTotal, para a pendência aparecer em vez de um número menor fingido).
async function listPurchases(db, companyId, { de, ate, today }) {
  const { rows } = await db.query(
    `SELECT * FROM purchases
      WHERE company_id = $1 AND purchase_date BETWEEN $2 AND $3
      ORDER BY purchase_date DESC, created_at DESC`,
    [companyId, de, ate]);
  const ids = rows.map((r) => r.id);
  const itensPorCompra = new Map(ids.map((id) => [id, []]));
  if (ids.length) {
    const { rows: itens } = await db.query(
      'SELECT * FROM purchase_items WHERE purchase_id = ANY($1) ORDER BY sort_order, created_at',
      [ids]);
    for (const it of itens) itensPorCompra.get(it.purchase_id)?.push(it);
  }
  const compras = rows.map((r) => purchaseJson(r, itensPorCompra.get(r.id)));

  // Totais do topo: independentes do período filtrado (hoje/7 dias/mês são
  // sempre em relação a hoje), calculados sobre TODAS as compras da empresa.
  const { rows: tot } = await db.query(
    `SELECT
       COALESCE(SUM(total) FILTER (WHERE purchase_date = $2), 0) AS hoje_valor,
       COUNT(*) FILTER (WHERE purchase_date = $2) AS hoje_qtd,
       COUNT(*) FILTER (WHERE purchase_date = $2 AND total IS NULL) AS hoje_sem,
       COALESCE(SUM(total) FILTER (WHERE purchase_date BETWEEN $3 AND $2), 0) AS sete_valor,
       COUNT(*) FILTER (WHERE purchase_date BETWEEN $3 AND $2) AS sete_qtd,
       COUNT(*) FILTER (WHERE purchase_date BETWEEN $3 AND $2 AND total IS NULL) AS sete_sem,
       COALESCE(SUM(total) FILTER (WHERE purchase_date BETWEEN $4 AND $2), 0) AS mes_valor,
       COUNT(*) FILTER (WHERE purchase_date BETWEEN $4 AND $2) AS mes_qtd,
       COUNT(*) FILTER (WHERE purchase_date BETWEEN $4 AND $2 AND total IS NULL) AS mes_sem
     FROM purchases WHERE company_id = $1`,
    [companyId, today, addDays(today, -6), `${today.slice(0, 8)}01`]);
  const t = tot[0] || {};
  const bucket = (valor, qtd, sem) => ({ valor: round2(Number(valor || 0)), qtd: Number(qtd || 0), semTotal: Number(sem || 0) });
  const periodoValor = round2(compras.reduce((s, c) => s + (c.total || 0), 0));

  const dias = [...new Set(compras.map((c) => c.data))].sort().reverse().map((data) => {
    const doDia = compras.filter((c) => c.data === data);
    return {
      data,
      total: round2(doDia.reduce((s, c) => s + (c.total || 0), 0)),
      qtd: doDia.length,
      semTotal: doDia.filter((c) => c.semTotal).length,
      compras: doDia,
    };
  });
  return {
    de, ate, hoje: today,
    totais: {
      hoje: bucket(t.hoje_valor, t.hoje_qtd, t.hoje_sem),
      seteDias: bucket(t.sete_valor, t.sete_qtd, t.sete_sem),
      mes: bucket(t.mes_valor, t.mes_qtd, t.mes_sem),
      periodo: { valor: periodoValor, qtd: compras.length, semTotal: compras.filter((c) => c.semTotal).length },
    },
    dias,
    compras,
  };
}

function addDays(iso, delta) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

// Resolve a linha da compra: item do catálogo (por id, ou pelo nome — cria
// se não existir, salvo criarItem=false explícito na linha) ou linha livre
// (nome solto, sem mexer no estoque). Nome que bate com item do catálogo
// (exato ou apelido da nota) vincula sozinho, mesmo como linha "nome".
async function resolveLineItem(db, companyId, linha) {
  const itemId = String(linha.itemId || linha.item_id || '').trim();
  if (itemId) {
    const { rows } = await db.query(
      'SELECT * FROM items WHERE id = $1 AND company_id = $2', [itemId, companyId]);
    if (!rows[0]) throw httpErr(400, 'Item da linha não encontrado nesta empresa');
    if (rows[0].kind === 'tarefa') throw httpErr(400, 'Tarefa não entra em compra');
    return rows[0];
  }
  const nomeCatalogo = String(linha.item || '').trim();
  if (nomeCatalogo) {
    const { item } = await ensureItem(db, companyId, { item: nomeCatalogo, unidade: linha.unidade || linha.unit },
      { create: linha.criarItem !== false && linha.criarSeNaoExistir !== false });
    if (item.kind === 'tarefa') throw httpErr(400, 'Tarefa não gera compra');
    return item;
  }
  const nomeLivre = String(linha.nome || linha.name || linha.descricao || '').trim();
  if (!nomeLivre) throw httpErr(400, 'Cada item da compra precisa de um nome (item do catálogo ou nome livre)');
  // Nome livre que já é item do catálogo (ou apelido de nota): vincula.
  const { rows } = await db.query(
    'SELECT * FROM items WHERE company_id = $1 AND lower(name) = lower($2) AND active ORDER BY active DESC LIMIT 1',
    [companyId, nomeLivre]);
  const existente = rows[0] || (await findByAlias(db, companyId, nomeLivre));
  if (existente && existente.kind !== 'tarefa') return existente;
  if (linha.criarItem === true) {
    const { item } = await ensureItem(db, companyId, { item: nomeLivre, unidade: linha.unidade || linha.unit });
    if (item.kind === 'tarefa') throw httpErr(400, 'Tarefa não gera compra');
    return item;
  }
  return null; // linha livre, sem vínculo com o catálogo
}

// Registra uma compra inteira numa transação só: histórico + financeiro +
// estoque/preços das linhas vinculadas. Com referência (referencia/
// sourceRef), relançar a mesma compra devolve a existente sem duplicar
// nada (jaExistia=true).
async function createPurchase(pool, { companyId, actorId, body, today }) {
  const b = body || {};
  const date = String(b.data || b.purchaseDate || b.purchase_date || today).slice(0, 10);
  if (!isDate(date)) throw httpErr(400, 'Data da compra inválida (use AAAA-MM-DD)');
  const supplier = String(b.fornecedor || b.supplier || '').trim().slice(0, 150);
  if (!supplier) throw httpErr(400, 'Informe o fornecedor da compra');
  const sourceRef = String(b.referencia || b.sourceRef || b.ref || '').trim().slice(0, 200);
  const owner = parseOwner(b.titularidade ?? b.owner ?? b.titular);
  const paymentMethod = String(b.formaPagamento || b.paymentMethod || '').trim().slice(0, 60);
  const notes = String(b.observacoes || b.notes || '').trim().slice(0, 1000);
  const linhasBrutas = Array.isArray(b.itens || b.items) ? (b.itens || b.items) : [];
  if (!linhasBrutas.length && parseMoney(b.total ?? b.valorTotal ?? b.valor) == null) {
    throw httpErr(400, 'Informe os itens da compra ou o valor total');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (sourceRef) {
      const { rows: ja } = await client.query(
        'SELECT * FROM purchases WHERE company_id = $1 AND source_ref = $2 LIMIT 1',
        [companyId, sourceRef]);
      if (ja[0]) {
        await client.query('COMMIT');
        const { rows: itens } = await client.query(
          'SELECT * FROM purchase_items WHERE purchase_id = $1 ORDER BY sort_order, created_at', [ja[0].id]);
        return { purchase: purchaseJson(ja[0], itens), jaExistia: true };
      }
    }

    // Linhas: resolve item, quantidade e preços (unitário/total se completam
    // um pelo outro; sem nenhum dos dois, a linha fica sem preço — pendência).
    const linhas = [];
    for (const [idx, lb] of linhasBrutas.entries()) {
      const item = await resolveLineItem(client, companyId, lb || {});
      const qty = parseQty(lb.quantidade ?? lb.qty ?? lb.quantity);
      let unitPrice = parseMoney(lb.precoUnitario ?? lb.unitPrice);
      let lineTotal = parseMoney(lb.precoTotal ?? lb.valorLinha ?? lb.lineTotal ?? lb.total);
      if (unitPrice == null && lineTotal != null && qty) unitPrice = round4(lineTotal / qty);
      if (lineTotal == null && unitPrice != null && qty) lineTotal = round2(unitPrice * qty);
      if (unitPrice != null && unitPrice < 0) throw httpErr(400, 'Preço unitário inválido');
      if (lineTotal != null && lineTotal < 0) throw httpErr(400, 'Valor da linha inválido');
      const unit = UNITS.includes(lb.unidade || lb.unit) ? (lb.unidade || lb.unit)
        : (item ? item.unit : String(lb.unidade || lb.unit || 'unidade').trim().slice(0, 30) || 'unidade');
      linhas.push({
        item,
        nome: item ? item.name : String(lb.nome || lb.name || lb.descricao || '').trim().slice(0, 200),
        qty, unit, unitPrice, lineTotal, sort: idx,
      });
    }

    // Total: o informado manda; sem ele, soma das linhas — mas só se TODAS
    // tiverem valor (senão o total ficaria menor fingindo ser o total).
    let total = parseMoney(b.total ?? b.valorTotal ?? b.valor);
    if (total == null && linhas.length && linhas.every((l) => l.lineTotal != null)) {
      total = round2(linhas.reduce((s, l) => s + l.lineTotal, 0));
    }
    if (total != null && !(total >= 0)) throw httpErr(400, 'Valor total inválido');

    // Pagamento: pagoEm informado = pago naquele dia; aPagar ou vencimento
    // sem pagoEm = conta aberta; sem nada, compra à vista paga no dia.
    const paidRaw = b.pagoEm ?? b.dataPagamento ?? b.paidAt ?? null;
    let paidAt = paidRaw ? String(paidRaw).slice(0, 10) : null;
    if (paidAt && !isDate(paidAt)) throw httpErr(400, 'Data do pagamento inválida (use AAAA-MM-DD)');
    const dueRaw = b.vencimento ?? b.dueDate ?? b.due_date ?? null;
    const dueDate = dueRaw ? String(dueRaw).slice(0, 10) : null;
    if (dueDate && !isDate(dueDate)) throw httpErr(400, 'Vencimento inválido (use AAAA-MM-DD)');
    const aPagar = b.aPagar === true || b.a_pagar === true
      || ['a_pagar', 'a prazo', 'prazo', 'boleto'].includes(String(b.pagamento || '').trim().toLowerCase());
    if (!paidAt && !aPagar && !dueDate) paidAt = date;

    const purchaseId = crypto.randomUUID();

    // Financeiro: uma conta só para a compra inteira (nunca uma por linha).
    // Sem total conhecido, não há conta — a pendência fica no histórico.
    let entry = null;
    if (total != null && total > 0) {
      const criada = await createEntry(client, {
        companyId, actorId,
        body: {
          tipo: 'pagar',
          descricao: `Compra: ${supplier}`,
          fornecedor: supplier,
          valor: total,
          vencimento: dueDate,
          pagoEm: paidAt,
          valorPago: paidAt ? total : null,
          formaPagamento: paymentMethod,
          observacoes: notes,
          titularidade: owner,
          origem: 'compra-historico',
          referencia: sourceRef || `compra-hist:${purchaseId}`,
          dataCompra: date,
        },
      });
      entry = criada.entry;
    }

    const { rows: inserted } = await client.query(
      `INSERT INTO purchases
         (id, company_id, purchase_date, supplier, total, payment_method, paid_at,
          due_date, source, source_ref, notes, owner, financial_entry_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'historico',$9,$10,$11,$12,$13)
       ON CONFLICT (company_id, source_ref) WHERE source_ref <> '' DO NOTHING
       RETURNING *`,
      [purchaseId, companyId, date, supplier, total, paymentMethod, paidAt, dueDate,
       sourceRef, notes, owner, entry ? entry.id : null, actorId || null]);
    if (!inserted[0]) {
      // Corrida com a mesma referência: devolve a que entrou primeiro.
      // Lê pelo MESMO client: pedir outra conexão ao pool aqui travaria
      // quando o pool tem uma conexão só (ambiente de teste, max: 1).
      await client.query('ROLLBACK');
      const { rows: existente } = await client.query(
        'SELECT * FROM purchases WHERE company_id = $1 AND source_ref = $2 LIMIT 1',
        [companyId, sourceRef]);
      const { rows: itens } = await client.query(
        'SELECT * FROM purchase_items WHERE purchase_id = $1 ORDER BY sort_order, created_at', [existente[0].id]);
      return { purchase: purchaseJson(existente[0], itens), jaExistia: true };
    }

    // Estoque e preços das linhas vinculadas + gravação das linhas.
    for (const l of linhas) {
      let moveId = null;
      if (l.item) {
        if (!(l.qty > 0)) throw httpErr(400, `Informe a quantidade de ${l.item.name} para lançar no estoque`);
        // Mesma trava da compra avulsa: embalagem acima do teto semanal
        // exige aprovação de administrador explícita no lançamento.
        await checkPackagingCap(client, {
          companyId, item: l.item, body: b, total: l.lineTotal, date,
        });
        const custoOrigem = l.unitPrice != null && l.unitPrice > 0
          ? `compra ${date}${supplier ? ` · ${supplier}` : ''}` : null;
        const { rows: upd } = await client.query(
          `UPDATE items SET stock_qty = stock_qty + $2,
                  cost = CASE WHEN $3::numeric IS NOT NULL AND $3::numeric > 0 THEN $3::numeric ELSE cost END,
                  cost_updated_at = CASE WHEN $3::numeric IS NOT NULL AND $3::numeric > 0 THEN now() ELSE cost_updated_at END,
                  cost_source = CASE WHEN $5::text IS NOT NULL THEN $5::text ELSE cost_source END,
                  market_cost = CASE WHEN $5::text IS NOT NULL THEN 0 ELSE market_cost END,
                  market_cost_source = CASE WHEN $5::text IS NOT NULL THEN '' ELSE market_cost_source END,
                  market_cost_updated_at = CASE WHEN $5::text IS NOT NULL THEN NULL ELSE market_cost_updated_at END,
                  unit = $4
            WHERE id = $1 RETURNING *`,
          [l.item.id, l.qty, l.unitPrice == null ? null : round4(l.unitPrice), l.unit, custoOrigem]);
        if (l.unitPrice != null && l.unitPrice > 0) {
          await client.query(
            `INSERT INTO price_history (id, company_id, item_id, bought_on, quantity, unit, unit_price, total_price, supplier, source, owner)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'compra',$10)`,
            [crypto.randomUUID(), companyId, l.item.id, date, l.qty, l.unit,
             round4(l.unitPrice), round4(l.lineTotal ?? l.unitPrice * l.qty), supplier, owner]);
        }
        moveId = crypto.randomUUID();
        await client.query(
          `INSERT INTO stock_moves (id, company_id, item_id, kind, quantity, balance_after, note, created_by)
           VALUES ($1,$2,$3,'entrada',$4,$5,$6,$7)`,
          [moveId, companyId, l.item.id, l.qty, upd[0].stock_qty,
           supplier ? `Compra · ${supplier}` : 'Compra', actorId]);
        // Baixa no pedido pendente mais recente deste item, como na compra avulsa
        await client.query(
          `UPDATE checks SET bought = TRUE, bought_by = $3::text, bought_at = now()
            WHERE id = (SELECT id FROM checks WHERE item_id = $1 AND company_id = $2
                          AND status = 'comprar' AND NOT bought
                          ORDER BY check_date DESC, checked_at DESC LIMIT 1)`,
          [l.item.id, companyId, actorId]);
      }
      await client.query(
        `INSERT INTO purchase_items
           (id, purchase_id, item_id, name, quantity, unit, unit_price, line_total, stock_move_id, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [crypto.randomUUID(), purchaseId, l.item ? l.item.id : null, l.nome,
         l.qty, l.unit, l.unitPrice == null ? null : round4(l.unitPrice),
         l.lineTotal == null ? null : round2(l.lineTotal), moveId, l.sort]);
    }

    await client.query('COMMIT');
    // Pelo mesmo client (pool de 1 conexão nos testes travaria com pool.query)
    const { rows: itens } = await client.query(
      'SELECT * FROM purchase_items WHERE purchase_id = $1 ORDER BY sort_order, created_at', [purchaseId]);
    return { purchase: purchaseJson(inserted[0], itens), jaExistia: false };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// ---------------------------------------------------------------------------
// Backfill (migração única, chamada por server/db.js na subida e guardada
// em app_migrations): transforma o que já existia em purchases/purchase_items
// sem apagar nem alterar financeiro/estoque — só LÊ financial_entries,
// price_history e stock_moves e escreve nas tabelas novas. Idempotente:
// cada compra nasce com source_ref determinístico e o índice único
// (company_id, source_ref) impede duplicar; rodar de novo não cria nada.
//
// O que é "compra de mercadoria" (kind='pagar'):
// - origem 'compra' ou 'compra-manual': é compra por construção;
// - origem 'manual' ou 'integracao': entra se o texto (descrição +
//   contraparte) NÃO bater na lista de exclusões abaixo — contas que não
//   são compra de mercadoria (boleto/conta de consumo, imposto, empréstimo,
//   pagamento de pessoa/equipe, serviço, assinatura, marketing...).
// A lista espelha e amplia a NAO_COMPRA de listPurchasesByDay
// (server/financeiro.js), que já separava compra de conta na tela antiga.
// Itens da compra:
// 1) entradas de estoque (stock_moves 'entrada') do mesmo dia cuja
//    observação nomeia o fornecedor ("Compra · <fornecedor>", formato do
//    registerPurchase e dos lançamentos do Muse) — cada movimento vai para
//    UMA compra só: quando duas compras do mesmo fornecedor disputam o
//    movimento, ganha a cuja descrição mais combina com a observação;
// 2) sem movimento casado, uma linha única com a descrição da conta, com
//    quantidade/preço quando dá para ler do texto ("4 caixas de..."), e o
//    valor da linha = total da conta; sem leitura possível, linha só com o
//    nome e preços NULL (pendência visível, nunca zero).
// Compras registradas direto no estoque (registerPurchase pago à vista não
// gera conta) entram pelo price_history (origem 'compra'), agrupadas por
// dia+fornecedor+titularidade — pulando os grupos já representados por uma
// conta de origem 'compra' (a mesma compra não entra duas vezes).
// ---------------------------------------------------------------------------
const NAO_COMPRA_BACKFILL = [
  'boleto', 'mensalidade', 'assinatura', 'streaming', 'aluguel', 'aluguer',
  'imposto', 'tributo', 'darf', 'cofins', 'irpj', 'csll', 'pis', 'inss', 'fgts', 'gps',
  'salario', 'salário', 'folha de pagamento', 'ferias', 'férias', 'rescisao', 'rescisão',
  'saldo restante', 'nota promissoria', 'nota promissória', 'divida', 'dívida',
  'emprestimo', 'empréstimo', 'financiamento', 'parcela do emprestimo', 'parcela do empréstimo',
  'juros', 'multa', 'taxa de', 'anuidade', 'fatura do cartao', 'fatura do cartão',
  'conta de gas', 'conta de gás', 'conta de energia', 'conta de agua', 'conta de água',
  'energia eletrica', 'energia elétrica', 'consorcio', 'consórcio', 'seguro',
  'internet', 'telefone', 'celular', 'plano de saude', 'plano de saúde',
  'contabilidade', 'contador', 'honorario', 'honorário', 'advogad',
  'marketing', 'propaganda', 'anuncio', 'anúncio', 'veiculacao', 'veiculação',
  'sistema saipos', 'saipos', 'anota ai', 'software', 'hospedagem de site',
  'combustivel', 'combustível', 'gasolina', 'diesel', 'etanol',
  'manutencao', 'manutenção', 'conserto', 'reparo', 'instalacao', 'instalação',
  'motoboy', 'entregador', 'freelancer', 'freela', 'diaria de', 'diária de',
  'ajuda de custo', 'vale transporte', 'vale refeicao', 'vale refeição',
  'servico de', 'serviço de', 'prestacao de servico', 'prestação de serviço',
  'ifood pago', 'repasse', 'tarifa',
];
const STOP_TOKENS = new Set(['comercial', 'distribuidora', 'de', 'da', 'do', 'das', 'dos', 'e',
  'ltda', 'sa', 's/a', 'me', 'epp', 'industria', 'indústria', 'brasileira', 'bebidas',
  'alimentos', 'comercio', 'comércio', 'pj', 'caldin', 'oyakisoba']);

function supplierTokens(counterpart) {
  return norm(counterpart).split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !STOP_TOKENS.has(t));
}

function isPurchaseEntry(r) {
  if (r.kind !== 'pagar') return false;
  if (r.source === 'compra' || r.source === 'compra-manual') return true;
  if (!['manual', 'integracao'].includes(r.source)) return false;
  const texto = norm(`${r.description} ${r.counterpart || ''}`);
  return !NAO_COMPRA_BACKFILL.some((k) => texto.includes(norm(k)));
}

// Lê "4 caixas de macarrão..." / "12 kg de camarão..." do começo da descrição
const QTY_RE = /^(\d+(?:[.,]\d+)?)\s*(kg|g|l|ml|un|unidade|unidades|cx|caixa|caixas|pct|pacote|pacotes|maco|maço|macos|lata|latas|garrafa|garrafas|peca|pecas|peça|peças)\b/i;
function parseLeadingQty(description) {
  const m = String(description || '').trim().match(QTY_RE);
  if (!m) return null;
  return { qty: Math.round(Number(m[1].replace(',', '.')) * 1000) / 1000, unit: m[2].toLowerCase() };
}

async function backfillPurchases(db) {
  const resumo = { comprasCriadas: 0, jaExistiam: 0, linhasCriadas: 0, contasIgnoradas: 0, gruposEstoque: 0 };
  const { rows: companies } = await db.query('SELECT id FROM companies');
  for (const { id: companyId } of companies) {
    // ---- passo 1: contas do Financeiro que são compra de mercadoria ----
    const { rows: entries } = await db.query(
      `SELECT *, COALESCE(purchase_date, paid_at,
              (created_at AT TIME ZONE 'America/Campo_Grande')::date)::text AS dia
         FROM financial_entries WHERE company_id = $1 AND kind = 'pagar'
        ORDER BY created_at ASC`,
      [companyId]);
    const comprasEntries = [];
    for (const r of entries) {
      if (isPurchaseEntry(r)) comprasEntries.push(r);
      else resumo.contasIgnoradas += 1;
    }

    // Movimentos de entrada dos dias dessas compras, para casar os itens
    const dias = [...new Set(comprasEntries.map((r) => r.dia))];
    const movesPorDia = new Map();
    if (dias.length) {
      const { rows: moves } = await db.query(
        `SELECT m.*, i.name AS item_name, i.unit AS item_unit,
                (m.created_at AT TIME ZONE 'America/Campo_Grande')::date::text AS dia
           FROM stock_moves m JOIN items i ON i.id = m.item_id
          WHERE m.company_id = $1 AND m.kind = 'entrada'
            AND (m.created_at AT TIME ZONE 'America/Campo_Grande')::date = ANY($2::date[])
          ORDER BY m.created_at ASC`,
        [companyId, dias]);
      for (const m of moves) {
        if (!movesPorDia.has(m.dia)) movesPorDia.set(m.dia, []);
        movesPorDia.get(m.dia).push(m);
      }
    }
    // Cada movimento vai para UMA compra: a de descrição mais parecida com
    // a observação do movimento (desempate: a conta mais antiga).
    const movesDaCompra = new Map(); // entryId -> [moves]
    const usados = new Set();
    for (const [dia, moves] of movesPorDia) {
      const candidatas = comprasEntries.filter((r) => r.dia === dia);
      for (const m of moves) {
        const notaNorm = norm(m.note);
        const elegiveis = candidatas.filter((r) => {
          const toks = supplierTokens(r.counterpart || '');
          return toks.length && toks.some((t) => notaNorm.includes(t));
        });
        if (!elegiveis.length) continue;
        const overlap = (txt) => norm(txt).split(/[^a-z0-9]+/)
          .filter((t) => t.length >= 4 && !STOP_TOKENS.has(t) && notaNorm.includes(t)).length;
        elegiveis.sort((a, b) => overlap(b.description) - overlap(a.description)
          || String(a.created_at).localeCompare(String(b.created_at)));
        const dona = elegiveis[0];
        if (!movesDaCompra.has(dona.id)) movesDaCompra.set(dona.id, []);
        movesDaCompra.get(dona.id).push(m);
        usados.add(m.id);
      }
    }

    for (const r of comprasEntries) {
      const sourceRef = r.source_ref ? `fin:${r.source_ref}` : `fin:${r.id}`;
      const { rows: ja } = await db.query(
        'SELECT id FROM purchases WHERE company_id = $1 AND source_ref = $2 LIMIT 1',
        [companyId, sourceRef]);
      if (ja[0]) { resumo.jaExistiam += 1; continue; }
      const purchaseId = crypto.randomUUID();
      const { rows: inserted } = await db.query(
        `INSERT INTO purchases
           (id, company_id, purchase_date, supplier, total, payment_method, paid_at,
            due_date, source, source_ref, notes, owner, financial_entry_id, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'backfill',$9,$10,$11,$12,$13)
         ON CONFLICT (company_id, source_ref) WHERE source_ref <> '' DO NOTHING
         RETURNING id`,
        [purchaseId, companyId, r.dia, r.counterpart || '', Number(r.amount),
         r.payment_method || '', r.paid_at ? dateStr(r.paid_at) : null,
         r.due_date ? dateStr(r.due_date) : null, sourceRef, r.notes || '',
         r.owner || 'pj', r.id, r.created_by || null]);
      if (!inserted[0]) { resumo.jaExistiam += 1; continue; }
      resumo.comprasCriadas += 1;

      const moves = movesDaCompra.get(r.id) || [];
      let sort = 0;
      if (moves.length) {
        for (const m of moves) {
          // Preço do item naquele dia, pelo histórico de preços (se houver)
          const { rows: ph } = await db.query(
            `SELECT unit_price FROM price_history
              WHERE item_id = $1 AND bought_on = $2::date
              ORDER BY created_at DESC LIMIT 1`,
            [m.item_id, r.dia]);
          const unitPrice = ph[0] ? Number(ph[0].unit_price) : null;
          const qty = Number(m.quantity);
          await db.query(
            `INSERT INTO purchase_items
               (id, purchase_id, item_id, name, quantity, unit, unit_price, line_total, stock_move_id, sort_order)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
            [crypto.randomUUID(), purchaseId, m.item_id, m.item_name, qty,
             m.item_unit || 'unidade', unitPrice,
             unitPrice != null ? round2(qty * unitPrice) : null, m.id, sort++]);
          resumo.linhasCriadas += 1;
        }
      } else {
        // Sem movimento casado: linha única com a descrição da conta.
        const lead = parseLeadingQty(r.description);
        await db.query(
          `INSERT INTO purchase_items
             (id, purchase_id, item_id, name, quantity, unit, unit_price, line_total, stock_move_id, sort_order)
           VALUES ($1,$2,NULL,$3,$4,$5,$6,$7,NULL,0)`,
          [crypto.randomUUID(), purchaseId, r.description,
           lead ? lead.qty : null, lead ? lead.unit : 'unidade',
           lead ? round4(Number(r.amount) / lead.qty) : null, Number(r.amount)]);
        resumo.linhasCriadas += 1;
      }
    }

    // ---- passo 2: compras pagas registradas direto no estoque ----
    const { rows: phRows } = await db.query(
      `SELECT * FROM price_history
        WHERE company_id = $1 AND source = 'compra'
        ORDER BY bought_on ASC, created_at ASC`,
      [companyId]);
    const grupos = new Map();
    for (const r of phRows) {
      const key = `${dateStr(r.bought_on)}|${norm(r.supplier || '')}|${r.owner || 'pj'}`;
      if (!grupos.has(key)) grupos.set(key, []);
      grupos.get(key).push(r);
    }
    // Compras de origem 'compra' (a prazo) já viraram compra no passo 1:
    // o grupo do price_history é a mesma compra, não entra de novo.
    const contasCompra = comprasEntries.filter((r) => r.source === 'compra');
    for (const [key, rows] of grupos) {
      const [dia, fornecedorNorm] = key.split('|');
      const totalGrupo = round2(rows.reduce((s, r) => s + Number(r.total_price || 0), 0));
      const representada = contasCompra.some((r) => r.dia === dia
        && norm(r.counterpart || '') === fornecedorNorm
        && Math.abs(Number(r.amount) - totalGrupo) < 0.01);
      if (representada) continue;
      const hash = crypto.createHash('sha256')
        .update(rows.map((r) => r.id).sort().join(',')).digest('hex').slice(0, 32);
      const sourceRef = `ph:${hash}`;
      const { rows: ja } = await db.query(
        'SELECT id FROM purchases WHERE company_id = $1 AND source_ref = $2 LIMIT 1',
        [companyId, sourceRef]);
      if (ja[0]) { resumo.jaExistiam += 1; continue; }
      const purchaseId = crypto.randomUUID();
      const { rows: inserted } = await db.query(
        `INSERT INTO purchases
           (id, company_id, purchase_date, supplier, total, payment_method, paid_at,
            due_date, source, source_ref, notes, owner, financial_entry_id, created_by)
         VALUES ($1,$2,$3,$4,$5,'',$6,NULL,'backfill',$7,$8,$9,NULL,NULL)
         ON CONFLICT (company_id, source_ref) WHERE source_ref <> '' DO NOTHING
         RETURNING id`,
        [purchaseId, companyId, dia, rows[0].supplier || '', totalGrupo, dia, sourceRef,
         'Compra registrada no estoque (histórico de preços) antes de o histórico de compras existir',
         rows[0].owner || 'pj']);
      if (!inserted[0]) { resumo.jaExistiam += 1; continue; }
      resumo.comprasCriadas += 1;
      resumo.gruposEstoque += 1;
      let sort = 0;
      for (const r of rows) {
        const { rows: item } = await db.query('SELECT name FROM items WHERE id = $1', [r.item_id]);
        await db.query(
          `INSERT INTO purchase_items
             (id, purchase_id, item_id, name, quantity, unit, unit_price, line_total, stock_move_id, sort_order)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NULL,$9)`,
          [crypto.randomUUID(), purchaseId, r.item_id, item[0] ? item[0].name : 'Item',
           Number(r.quantity), r.unit || 'unidade', Number(r.unit_price), Number(r.total_price), sort++]);
        resumo.linhasCriadas += 1;
      }
    }
  }
  return resumo;
}

function registerComprasHistoricoRoutes(app, { pool, auth, requireRole, requireCompany, audit, todayISO }) {
  const adminOnly = [auth, requireRole('admin')];

  app.get('/api/compras-historico', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const period = parsePeriod(req.query, todayISO());
    res.json(await listPurchases(pool, req.user.companyId, { ...period, today: todayISO() }));
  });

  app.post('/api/compras-historico', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const { purchase, jaExistia } = await createPurchase(pool, {
      companyId: req.user.companyId, actorId: req.user.id, body: req.body || {}, today: todayISO(),
    });
    if (!jaExistia) {
      await audit(req.user, 'compra_historico_criada',
        `${purchase.fornecedor} · ${purchase.data}${purchase.total != null ? ` · R$ ${purchase.total.toFixed(2)}` : ' · sem total'} · ${purchase.itens.length} item(ns)`);
    }
    res.status(jaExistia ? 200 : 201).json({ ok: true, jaExistia, compra: purchase });
  });

  app.get('/api/compras-historico/:id', ...adminOnly, async (req, res) => {
    requireCompany(req);
    res.json({ compra: await getPurchase(pool, req.user.companyId, req.params.id) });
  });
}

module.exports = {
  registerComprasHistoricoRoutes,
  listPurchases, createPurchase, getPurchase, backfillPurchases,
  purchaseJson, itemJson, parsePeriod, isPurchaseEntry,
};
