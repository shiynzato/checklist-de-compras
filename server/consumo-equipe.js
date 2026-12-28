'use strict';

// Consumo da equipe (v2.67.0, pedido do Elvis em 27/12/2026): tela própria
// e simples para lançar, na hora, o que cada funcionário pegou para
// consumo — ex.: uma Coca da geladeira, um caldo da janta.
// Regras duras do Elvis:
// - Quem lança no dia a dia são os próprios funcionários (Roni e Fabrício,
//   usuários comuns): poucos toques, sem burocracia. Administradores
//   (Elvis e Anney) também veem e lançam.
// - Lança-se SÓ a quantidade. NENHUM valor entra, em nenhum campo: é
//   decisão expressa dele. O desconto no pagamento dos freelancers é ele
//   quem calcula, somando as quantidades por pessoa.
// - A visão de totais por funcionário no período (para somar no pagamento
//   dos free) é só de administrador.
// - Nome de funcionário e de produto são copiados na linha do lançamento:
//   renomear o cadastro depois não reescreve o histórico.
// - Excluir um lançamento: só quem lançou ou um administrador (corrigir
//   erro de digitação sem precisar chamar o chefe).
// - Baixa (v2.70.0): feito o pagamento dos funcionários, o administrador
//   dá a baixa — tudo que está em aberto (settlement_id NULL) é encerrado
//   de uma vez, as telas atuais voltam a zero e a baixa fica guardada no
//   histórico (staff_consumption_settlements), com os totais por
//   funcionário daquele momento. Sem a baixa, o funcionário ficaria
//   "sempre devendo" o que já foi pago.
const crypto = require('crypto');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function httpErr(status, msg) { const e = new Error(msg); e.status = status; return e; }
const isDate = (s) => DATE_RE.test(String(s || '')) && !Number.isNaN(new Date(`${s}T12:00:00`).getTime());
const dateStr = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v || '').slice(0, 10));
const round3 = (n) => Math.round(n * 1000) / 1000;
const norm = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');


// Quantidade: número maior que zero, aceita "2", "2.5" e "2,5".
function parseQty(raw) {
  if (raw == null || raw === '') throw httpErr(400, 'Informe a quantidade');
  const n = Number(String(raw).trim().replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) throw httpErr(400, 'Quantidade deve ser um número maior que zero');
  return round3(n);
}

function parsePeriod(query, today) {
  const de = String(query.de || query.from || today).slice(0, 10);
  const ate = String(query.ate || query.to || query.de || today).slice(0, 10);
  if (!isDate(de) || !isDate(ate)) throw httpErr(400, 'Período inválido (use AAAA-MM-DD)');
  if (de > ate) throw httpErr(400, 'Data inicial maior que a data final');
  return { de, ate };
}

function entryJson(r) {
  return {
    id: r.id,
    data: dateStr(r.consumption_date),
    funcionarioId: r.employee_user_id || null,
    funcionario: r.employee_name,
    itemId: r.item_id || null,
    item: r.item_name,
    unidade: r.item_unit || 'unidade',
    quantidade: Number(r.qty),
    lancadoPorId: r.launched_by_user_id || null,
    lancadoPor: r.launched_by_name || '',
    criadoEm: r.created_at,
  };
}

// Opções dos dois seletores da tela: pessoas ativas da empresa e itens
// ativos de estoque da empresa (tarefa não é produto de consumo).
async function listOptions(db, companyId) {
  const [users, items] = await Promise.all([
    db.query(
      `SELECT id, name FROM users WHERE company_id = $1 AND active ORDER BY name`,
      [companyId]),
    db.query(
      `SELECT id, name, unit FROM items WHERE company_id = $1 AND active AND kind = 'estoque' ORDER BY name`,
      [companyId]),
  ]);
  return {
    funcionarios: users.rows.map((u) => ({ id: u.id, nome: u.name })),
    produtos: items.rows.map((i) => ({ id: i.id, nome: i.name, unidade: i.unit || 'unidade' })),
  };
}

async function createEntry(db, { companyId, actor, body, today }) {
  const date = String(body.data || body.date || today).slice(0, 10);
  if (!isDate(date)) throw httpErr(400, 'Data inválida (use AAAA-MM-DD)');
  if (date > today) throw httpErr(400, 'Data do consumo não pode ser futura');
  const qty = parseQty(body.quantidade ?? body.qty);

  // Funcionário: pelo id do usuário da empresa; sem id, pelo nome (a tela
  // manda o id; a integração pode mandar o nome).
  let employee = null;
  const empId = String(body.funcionarioId || body.employeeUserId || '').trim();
  const empNome = String(body.funcionario || body.employeeName || '').trim();
  if (empId) {
    const { rows } = await db.query(
      'SELECT id, name, active FROM users WHERE id = $1 AND company_id = $2', [empId, companyId]);
    employee = rows[0] || null;
    if (!employee) throw httpErr(400, 'Funcionário não encontrado nesta empresa');
  } else if (empNome) {
    const { rows } = await db.query(
      'SELECT id, name, active FROM users WHERE company_id = $1 AND active', [companyId]);
    employee = rows.find((u) => norm(u.name) === norm(empNome)) || null;
    if (!employee) throw httpErr(400, `Funcionário “${empNome}” não encontrado nesta empresa`);
  } else {
    throw httpErr(400, 'Escolha quem consumiu');
  }
  if (!employee.active) throw httpErr(400, 'Funcionário desativado não recebe lançamento');

  // Produto: pelo id do item da empresa; sem id, pelo nome do item.
  let item = null;
  const itemId = String(body.itemId || '').trim();
  const itemNome = String(body.item || body.produto || '').trim();
  if (itemId) {
    const { rows } = await db.query(
      'SELECT id, name, unit, active FROM items WHERE id = $1 AND company_id = $2', [itemId, companyId]);
    item = rows[0] || null;
    if (!item) throw httpErr(400, 'Produto não encontrado nesta empresa');
  } else if (itemNome) {
    const { rows } = await db.query(
      "SELECT id, name, unit, active FROM items WHERE company_id = $1 AND active AND kind = 'estoque'", [companyId]);
    item = rows.find((i) => norm(i.name) === norm(itemNome)) || null;
    if (!item) throw httpErr(400, `Produto “${itemNome}” não encontrado nesta empresa`);
  } else {
    throw httpErr(400, 'Escolha o produto consumido');
  }
  if (!item.active) throw httpErr(400, 'Produto desativado não recebe lançamento');

  const { rows } = await db.query(
    `INSERT INTO staff_consumption
       (id, company_id, consumption_date, employee_user_id, employee_name,
        item_id, item_name, item_unit, qty, launched_by_user_id, launched_by_name)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [crypto.randomUUID(), companyId, date, employee.id, employee.name,
     item.id, item.name, item.unit || 'unidade', qty, actor.id || null, actor.name || '']);
  return rows[0];
}

async function listEntries(db, companyId, period) {
  const { rows } = await db.query(
    `SELECT * FROM staff_consumption
      WHERE company_id = $1 AND settlement_id IS NULL
        AND consumption_date BETWEEN $2 AND $3
      ORDER BY consumption_date DESC, created_at DESC`,
    [companyId, period.de, period.ate]);
  return rows.map(entryJson);
}

// Totais por funcionário no período: soma das quantidades por produto e
// total geral de itens por pessoa — é a conta que o Elvis soma no
// pagamento dos freelancers (sem valor, só quantidade).
async function totals(db, companyId, period) {
  const { rows } = await db.query(
    `SELECT employee_user_id, employee_name, item_id, item_name, item_unit,
            SUM(qty) AS total_qty, COUNT(*) AS lancamentos
       FROM staff_consumption
      WHERE company_id = $1 AND settlement_id IS NULL
        AND consumption_date BETWEEN $2 AND $3
      GROUP BY employee_user_id, employee_name, item_id, item_name, item_unit
      ORDER BY employee_name, item_name`,
    [companyId, period.de, period.ate]);
  const porFuncionario = new Map();
  for (const r of rows) {
    const key = r.employee_user_id || `nome:${norm(r.employee_name)}`;
    if (!porFuncionario.has(key)) {
      porFuncionario.set(key, {
        funcionarioId: r.employee_user_id || null,
        funcionario: r.employee_name,
        totalGeral: 0,
        lancamentos: 0,
        porProduto: [],
      });
    }
    const f = porFuncionario.get(key);
    const q = Number(r.total_qty);
    f.totalGeral = round3(f.totalGeral + q);
    f.lancamentos += Number(r.lancamentos);
    f.porProduto.push({
      itemId: r.item_id || null, item: r.item_name,
      unidade: r.item_unit || 'unidade', quantidade: q,
      lancamentos: Number(r.lancamentos),
    });
  }
  return {
    de: period.de, ate: period.ate,
    funcionarios: [...porFuncionario.values()],
  };
}

async function deleteEntry(db, { companyId, actor, id }) {
  const { rows } = await db.query(
    'SELECT * FROM staff_consumption WHERE id = $1 AND company_id = $2', [id, companyId]);
  const row = rows[0];
  if (!row) throw httpErr(404, 'Lançamento não encontrado');
  if (row.settlement_id) {
    throw httpErr(400, 'Lançamento já baixado não pode ser excluído — ele faz parte do histórico da baixa');
  }
  const dono = row.launched_by_user_id && actor.id && row.launched_by_user_id === actor.id;
  if (actor.role !== 'admin' && !dono) {
    throw httpErr(403, 'Só quem lançou ou um administrador pode excluir este lançamento');
  }
  await db.query('DELETE FROM staff_consumption WHERE id = $1 AND company_id = $2', [id, companyId]);
  return row;
}

function settlementJson(r) {
  return {
    id: r.id,
    dataHora: r.settled_at,
    baixadoPorId: r.settled_by_user_id || null,
    baixadoPor: r.settled_by_name || '',
    periodoDe: r.period_start ? dateStr(r.period_start) : null,
    periodoAte: r.period_end ? dateStr(r.period_end) : null,
    lancamentos: Number(r.entries_count) || 0,
    // Foto dos totais por funcionário no momento da baixa:
    // [{funcionario, itens: [{item, unidade, quantidade}], totalQuantidade}]
    totais: Array.isArray(r.totals) ? r.totals : [],
    criadoEm: r.created_at,
  };
}

// Agrega lançamentos (linhas cruas de staff_consumption) nos totais por
// funcionário/item guardados na baixa — mesma soma da tela de totais.
function aggregateOpenEntries(rows) {
  const porFuncionario = new Map();
  for (const r of rows) {
    const key = r.employee_user_id || `nome:${norm(r.employee_name)}`;
    if (!porFuncionario.has(key)) {
      porFuncionario.set(key, { funcionario: r.employee_name, itens: new Map(), totalQuantidade: 0 });
    }
    const f = porFuncionario.get(key);
    const itemKey = `${r.item_id || ''}|${norm(r.item_name)}|${r.item_unit || 'unidade'}`;
    if (!f.itens.has(itemKey)) {
      f.itens.set(itemKey, { item: r.item_name, unidade: r.item_unit || 'unidade', quantidade: 0 });
    }
    const q = Number(r.qty);
    const it = f.itens.get(itemKey);
    it.quantidade = round3(it.quantidade + q);
    f.totalQuantidade = round3(f.totalQuantidade + q);
  }
  return [...porFuncionario.values()].map((f) => ({
    funcionario: f.funcionario,
    itens: [...f.itens.values()],
    totalQuantidade: f.totalQuantidade,
  }));
}

// Dar baixa: encerra TODOS os lançamentos em aberto da empresa numa
// transação só — grava a baixa com a foto dos totais e marca cada
// lançamento com o settlement_id. A partir daí, lista e totais atuais
// (que só leem settlement_id IS NULL) voltam a zero sozinhos.
async function settleConsumption(db, { companyId, actor, today }) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT * FROM staff_consumption
        WHERE company_id = $1 AND settlement_id IS NULL
        ORDER BY consumption_date ASC, created_at ASC`,
      [companyId]);
    if (!rows.length) throw httpErr(400, 'Não há consumo em aberto para dar baixa');
    const id = crypto.randomUUID();
    const periodStart = dateStr(rows[0].consumption_date);
    const periodEnd = dateStr(rows[rows.length - 1].consumption_date);
    const { rows: inserted } = await client.query(
      `INSERT INTO staff_consumption_settlements
         (id, company_id, settled_by_user_id, settled_by_name,
          period_start, period_end, entries_count, totals)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [id, companyId, actor.id || null, actor.name || '',
       periodStart, periodEnd, rows.length, JSON.stringify(aggregateOpenEntries(rows))]);
    await client.query(
      `UPDATE staff_consumption SET settlement_id = $1
        WHERE company_id = $2 AND settlement_id IS NULL`,
      [id, companyId]);
    await client.query('COMMIT');
    return inserted[0];
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

async function listSettlements(db, companyId) {
  const { rows } = await db.query(
    `SELECT * FROM staff_consumption_settlements
      WHERE company_id = $1
      ORDER BY settled_at DESC, created_at DESC`,
    [companyId]);
  return rows.map(settlementJson);
}

async function getSettlement(db, companyId, id) {
  const { rows } = await db.query(
    'SELECT * FROM staff_consumption_settlements WHERE id = $1 AND company_id = $2',
    [id, companyId]);
  const row = rows[0];
  if (!row) throw httpErr(404, 'Baixa não encontrada');
  const { rows: entries } = await db.query(
    `SELECT * FROM staff_consumption
      WHERE company_id = $1 AND settlement_id = $2
      ORDER BY consumption_date DESC, created_at DESC`,
    [companyId, id]);
  return { ...settlementJson(row), lancamentosDetalhe: entries.map(entryJson) };
}

function registerConsumoEquipeRoutes(app, { pool, auth, requireRole, requireCompany, audit, todayISO }) {
  const adminOnly = [auth, requireRole('admin')];

  // Qualquer pessoa logada da empresa lança e vê os lançamentos (Roni e
  // Fabrício são usuários comuns); totais por funcionário, só administrador.
  app.get('/api/consumo-equipe/opcoes', auth, async (req, res) => {
    requireCompany(req);
    res.json(await listOptions(pool, req.user.companyId));
  });

  app.get('/api/consumo-equipe', auth, async (req, res) => {
    requireCompany(req);
    const period = parsePeriod(req.query, todayISO());
    res.json({ de: period.de, ate: period.ate, lancamentos: await listEntries(pool, req.user.companyId, period) });
  });

  app.post('/api/consumo-equipe', auth, async (req, res) => {
    requireCompany(req);
    const row = await createEntry(pool, {
      companyId: req.user.companyId, actor: req.user, body: req.body || {}, today: todayISO(),
    });
    await audit(req.user, 'consumo_equipe_lancado',
      `${row.employee_name}: ${row.item_name} x${Number(row.qty)} em ${dateStr(row.consumption_date)}`);
    res.status(201).json({ ok: true, lancamento: entryJson(row) });
  });

  app.get('/api/consumo-equipe/totais', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const period = parsePeriod(req.query, todayISO());
    res.json(await totals(pool, req.user.companyId, period));
  });

  // Baixa do consumo (v2.70.0): só administrador — é o fechamento do
  // pagamento dos funcionários. Zera o que está em aberto e guarda a
  // baixa no histórico, consultável nas rotas de baixas.
  app.post('/api/consumo-equipe/baixa', ...adminOnly, async (req, res) => {
    requireCompany(req);
    const row = await settleConsumption(pool, {
      companyId: req.user.companyId, actor: req.user, today: todayISO(),
    });
    const nomes = (Array.isArray(row.totals) ? row.totals : []).map((t) => t.funcionario).join(', ');
    await audit(req.user, 'consumo_equipe_baixa',
      `Baixa do consumo da equipe: ${row.entries_count} lançamento(s), de ${dateStr(row.period_start)} a ${dateStr(row.period_end)}${nomes ? ` (${nomes})` : ''}`);
    res.status(201).json({ ok: true, baixa: settlementJson(row) });
  });

  app.get('/api/consumo-equipe/baixas', ...adminOnly, async (req, res) => {
    requireCompany(req);
    res.json({ baixas: await listSettlements(pool, req.user.companyId) });
  });

  app.get('/api/consumo-equipe/baixas/:id', ...adminOnly, async (req, res) => {
    requireCompany(req);
    res.json({ baixa: await getSettlement(pool, req.user.companyId, req.params.id) });
  });

  app.delete('/api/consumo-equipe/:id', auth, async (req, res) => {
    requireCompany(req);
    const row = await deleteEntry(pool, { companyId: req.user.companyId, actor: req.user, id: req.params.id });
    await audit(req.user, 'consumo_equipe_excluido',
      `${row.employee_name}: ${row.item_name} x${Number(row.qty)} em ${dateStr(row.consumption_date)}`);
    res.json({ ok: true });
  });
}

module.exports = {
  registerConsumoEquipeRoutes,
  listOptions, createEntry, listEntries, totals, deleteEntry, entryJson, parsePeriod, parseQty,
  settleConsumption, listSettlements, getSettlement, settlementJson,
};
