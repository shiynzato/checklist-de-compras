'use strict';

// Produção planejada (ex.: produção de amanhã): pratos das fichas técnicas com quantidades.
// O sistema explode a lista total de ingredientes, cruza com o estoque atual e mostra
// o que tem, o que falta e o que fica abaixo do mínimo. As faltas viram tarefas para os
// responsáveis e/ou pedidos de compra, uma única vez por produção.
const crypto = require('crypto');
const { todayISO, addDays, isValidDate, upsertTaskType } = require('./tasks');
const { convert } = require('./custos');
const { hasPerm } = require('./permissions');

const newId = () => crypto.randomUUID();
const round3 = (v) => Math.round(Number(v) * 1000) / 1000;
const round2 = (v) => Math.round(Number(v) * 100) / 100;

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

const fmtDate = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const fmtQty = (v) => {
  const n = round3(v);
  return Number.isInteger(n) ? String(n) : String(n).replace('.', ',');
};

// Explosão de ingredientes: soma a necessidade de todas as fichas da produção e
// cruza com o estoque. Função pura (testável): recebe linhas já lidas do banco.
function explodeNeeds(planItems, ingredientRows) {
  const qtyByProduct = new Map(planItems.map((p) => [p.productId, Number(p.quantity)]));
  const byProduct = new Map();
  for (const r of ingredientRows) {
    if (!byProduct.has(r.product_id)) byProduct.set(r.product_id, []);
    byProduct.get(r.product_id).push(r);
  }
  // Expande produto -> preparação -> insumo: quantidade da preparação por
  // porção / rendimento do lote x ingredientes do lote. Ciclo é cortado.
  const itemRows = [];
  const expand = (productId, factor, productName, stack) => {
    if (stack.includes(productId)) return;
    for (const r of byProduct.get(productId) || []) {
      if (r.sub_product_id) {
        const yieldQty = Number(r.sub_yield_qty || 0);
        const converted = Number(r.qty_num) > 0 && yieldQty > 0
          ? convert(Number(r.qty_num), r.qty_unit, r.sub_yield_unit) : null;
        if (converted == null) {
          itemRows.push({ ...r, item_id: `sub:${r.sub_product_id}`, item_name: r.sub_name || 'Preparação',
            item_unit: r.sub_yield_unit || '', qty_num: 0, qty_unit: '', product_name: productName, _factor: factor });
        } else {
          expand(r.sub_product_id, factor * (converted / yieldQty), productName, [...stack, productId]);
        }
      } else if (r.item_id) {
        itemRows.push({ ...r, product_name: productName, _factor: factor });
      }
    }
  };
  for (const [productId, planned] of qtyByProduct) {
    const nome = (planItems.find((x) => x.productId === productId) || {}).name || '';
    expand(productId, planned, nome, []);
  }
  const byItem = new Map();
  for (const r of itemRows) {
    let entry = byItem.get(r.item_id);
    if (!entry) {
      entry = {
        itemId: r.item_id, name: r.item_name, sector: r.sector, unit: r.item_unit,
        stock: Number(r.stock_qty || 0), stockMin: Number(r.stock_min || 0),
        itemCost: Number(r.item_cost || 0), need: 0, semQuantidade: false, usadosEm: [],
      };
      byItem.set(r.item_id, entry);
    }
    entry.usadosEm.push(r.product_name);
    const perUnit = Number(r.qty_num || 0);
    const converted = perUnit > 0 ? convert(perUnit * r._factor, r.qty_unit, r.item_unit) : null;
    if (converted == null) entry.semQuantidade = true;
    else entry.need += converted;
  }
  const needs = [...byItem.values()].map((e) => {
    const need = round3(e.need);
    const missing = e.semQuantidade && need === 0 ? null : round3(Math.max(0, need - e.stock));
    const balanceAfter = round3(e.stock - need);
    const belowMin = e.stockMin > 0 && balanceAfter < e.stockMin;
    const status = e.semQuantidade && need === 0 ? 'sem_quantidade'
      : missing > 0 ? 'falta' : belowMin ? 'abaixo_minimo' : 'tem';
    return {
      itemId: e.itemId, name: e.name, sector: e.sector, unit: e.unit, need,
      stock: round3(e.stock), stockMin: round3(e.stockMin), missing, balanceAfter,
      belowMin, status, semQuantidade: e.semQuantidade,
      usadosEm: [...new Set(e.usadosEm)],
      needCost: round2(need * e.itemCost),
      missingCost: missing == null ? null : round2(missing * e.itemCost),
    };
  });
  const order = { falta: 0, sem_quantidade: 1, abaixo_minimo: 2, tem: 3 };
  needs.sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name, 'pt-BR'));
  return needs;
}

async function loadProduction(pool, companyId, date, { withCosts = false, withUsers = false } = {}) {
  const { rows: plans } = await pool.query(
    'SELECT * FROM production_plans WHERE company_id = $1 AND plan_date = $2',
    [companyId, date]
  );
  const { rows: products } = await pool.query(
    `SELECT id, name, yield_text FROM products
      WHERE company_id = $1 AND active AND COALESCE(product_kind, 'manipulado') <> 'industrializado'
      ORDER BY name`,
    [companyId]
  );
  const plan = plans[0] || null;
  let items = [];
  let needs = [];
  if (plan) {
    const { rows } = await pool.query(
      `SELECT ppi.product_id, ppi.quantity, p.name FROM production_plan_items ppi
         JOIN products p ON p.id = ppi.product_id
        WHERE ppi.plan_id = $1 ORDER BY ppi.sort_order, p.name`,
      [plan.id]
    );
    items = rows.map((r) => ({ productId: r.product_id, name: r.name, quantity: Number(r.quantity) }));
    const { rows: ings } = await pool.query(
      `SELECT pi.product_id, pi.item_id, pi.sub_product_id, pi.qty_num, pi.qty_unit,
              p.name AS product_name, i.name AS item_name, i.sector, i.unit AS item_unit,
              i.cost AS item_cost, i.stock_qty, i.stock_min,
              sp.name AS sub_name, sp.yield_qty AS sub_yield_qty, sp.yield_unit AS sub_yield_unit
         FROM product_ingredients pi
         JOIN products p ON p.id = pi.product_id
         LEFT JOIN items i ON i.id = pi.item_id
         LEFT JOIN products sp ON sp.id = pi.sub_product_id
        WHERE p.company_id = $1 AND NOT pi.per_portion`,
      [companyId]
    );
    needs = explodeNeeds(items, ings);
    if (!withCosts) needs = needs.map(({ needCost, missingCost, ...n }) => n);
  }
  let users = [];
  if (withUsers) {
    const { rows } = await pool.query(
      `SELECT id, name, role FROM users
        WHERE company_id = $1 AND active AND role IN ('admin','supervisor','user')
        ORDER BY name`,
      [companyId]
    );
    users = rows;
  }
  return {
    date,
    today: todayISO(),
    plan: plan ? {
      id: plan.id,
      date: plan.plan_date,
      notes: plan.notes,
      items,
      tasksGeneratedAt: plan.tasks_generated_at,
      purchasesGeneratedAt: plan.purchases_generated_at,
    } : null,
    products: products.map((p) => ({ id: p.id, name: p.name, yieldText: p.yield_text })),
    needs,
    summary: {
      faltas: needs.filter((n) => n.status === 'falta').length,
      abaixoMinimo: needs.filter((n) => n.status === 'abaixo_minimo').length,
      semQuantidade: needs.filter((n) => n.status === 'sem_quantidade').length,
      tem: needs.filter((n) => n.status === 'tem').length,
    },
    users,
  };
}

// Monta ou atualiza a produção de uma data (uma produção por dia). items: [{productId|produto, quantity|quantidade}]
async function upsertProduction(pool, { companyId, actorId, body }) {
  const date = String(body.date || body.data || '');
  if (!isValidDate(date)) throw httpError(400, 'Data da produção inválida');
  const notes = String(body.notes || body.observacoes || '').trim().slice(0, 500);
  const raw = Array.isArray(body.items || body.itens) ? (body.items || body.itens) : [];
  const wanted = [];
  const seen = new Set();
  for (const x of raw) {
    const quantity = Number(x.quantity ?? x.quantidade);
    if (!(quantity > 0)) continue;
    const ref = String(x.productId || x.produtoId || x.produto || x.nome || '').trim();
    if (!ref || seen.has(ref.toLowerCase())) continue;
    seen.add(ref.toLowerCase());
    wanted.push({ ref, quantity: round3(quantity) });
  }
  if (!wanted.length) throw httpError(400, 'Informe pelo menos um prato com quantidade para a produção');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const resolved = [];
    for (const w of wanted) {
      const { rows } = await client.query(
        `SELECT id, name, product_kind FROM products
          WHERE company_id = $1 AND active AND (id = $2 OR lower(name) = lower($2))`,
        [companyId, w.ref]
      );
      if (!rows[0]) throw httpError(404, `Ficha não encontrada: ${w.ref}`);
      if (rows.length > 1) throw httpError(400, `Mais de uma ficha com esse nome: ${w.ref}`);
      if (rows[0].product_kind === 'industrializado') {
        throw httpError(400, `Produto industrializado é comprado pronto e não entra na produção: ${rows[0].name}`);
      }
      resolved.push({ productId: rows[0].id, name: rows[0].name, quantity: w.quantity });
    }
    const { rows: existing } = await client.query(
      'SELECT id FROM production_plans WHERE company_id = $1 AND plan_date = $2',
      [companyId, date]
    );
    let planId;
    if (existing[0]) {
      planId = existing[0].id;
      await client.query(
        'UPDATE production_plans SET notes = $1, updated_at = now() WHERE id = $2',
        [notes, planId]
      );
      await client.query('DELETE FROM production_plan_items WHERE plan_id = $1', [planId]);
    } else {
      planId = newId();
      await client.query(
        `INSERT INTO production_plans (id, company_id, plan_date, notes, created_by)
         VALUES ($1,$2,$3,$4,$5)`,
        [planId, companyId, date, notes, actorId]
      );
    }
    let order = 0;
    for (const r of resolved) {
      await client.query(
        `INSERT INTO production_plan_items (id, plan_id, product_id, quantity, sort_order)
         VALUES ($1,$2,$3,$4,$5)`,
        [newId(), planId, r.productId, r.quantity, order++]
      );
    }
    await client.query('COMMIT');
    return { id: planId, date, items: resolved };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// Gera as ações das faltas: tarefas para os responsáveis e/ou pedidos de compra.
// Cada tipo só é gerado uma vez por produção (sem duplicar).
async function generateActions(pool, { companyId, actorId, planId, body }) {
  const wantTasks = body.tarefas !== false && body.tasks !== false;
  const wantPurchases = !!(body.compras ?? body.purchases);
  if (!wantTasks && !wantPurchases) throw httpError(400, 'Escolha gerar tarefas, compras ou os dois');
  const { rows: planRows } = await pool.query(
    'SELECT plan_date FROM production_plans WHERE id = $1 AND company_id = $2',
    [planId, companyId]
  );
  if (!planRows[0]) throw httpError(404, 'Produção não encontrada');
  const data = await loadProduction(pool, companyId, planRows[0].plan_date, { withCosts: false });
  const plan = data.plan;
  const faltas = data.needs.filter((n) => n.status === 'falta');
  const semQtd = data.needs.filter((n) => n.status === 'sem_quantidade');
  const abaixo = data.needs.filter((n) => n.status === 'abaixo_minimo');
  const today = todayISO();
  // Providenciar no dia anterior à produção (ou hoje, se a produção é hoje/amanhã)
  const taskDate = addDays(plan.date, -1) > today ? addDays(plan.date, -1) : today;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: locked } = await client.query(
      'SELECT * FROM production_plans WHERE id = $1 AND company_id = $2 FOR UPDATE',
      [planId, companyId]
    );
    if (!locked[0]) throw httpError(404, 'Produção não encontrada');
    const result = { tarefasCriadas: 0, comprasCriadas: 0, comprasJaExistiam: 0, jaGerado: {} };

    if (wantTasks) {
      if (locked[0].tasks_generated_at) {
        result.jaGerado.tarefas = true;
      } else {
        const ids = Array.isArray(body.responsaveis) ? body.responsaveis.map(String) : [];
        let assignees = [];
        if (ids.length) {
          const { rows } = await client.query(
            `SELECT id, name FROM users WHERE company_id = $1 AND active
               AND role IN ('admin','supervisor','user') AND (id = ANY($2::text[]) OR lower(name) = ANY($3::text[]))`,
            [companyId, ids, ids.map((s) => s.toLowerCase())]
          );
          if (rows.length !== new Set(ids.map((s) => s.toLowerCase())).size) {
            throw httpError(404, 'Algum responsável não foi encontrado');
          }
          assignees = rows;
        }
        const lines = [
          `Produção de ${fmtDate(plan.date)}: ${plan.items.map((i) => `${fmtQty(i.quantity)}× ${i.name}`).join(', ')}`,
          faltas.length ? 'Falta providenciar:' : 'Nada faltando no estoque.',
          ...faltas.map((n) => `- ${n.name}: falta ${fmtQty(n.missing)} ${n.unit} (precisa ${fmtQty(n.need)}, tem ${fmtQty(n.stock)})`),
          ...semQtd.map((n) => `- ${n.name}: conferir (ficha sem quantidade)`),
          ...abaixo.map((n) => `- ${n.name}: fica abaixo do mínimo (${fmtQty(n.balanceAfter)} ${n.unit})`),
        ];
        const title = `Providenciar ingredientes — produção ${fmtDate(plan.date)}`;
        const details = lines.join('\n').slice(0, 500);
        await upsertTaskType(client, companyId, title, details);
        const targets = assignees.length ? assignees : [{ id: null }];
        for (const t of targets) {
          await client.query(
            `INSERT INTO tasks (id, company_id, title, details, sector, assigned_user_id, start_date, recurrence, urgent)
             VALUES ($1,$2,$3,$4,$5,$6,$7,'none',$8)`,
            [newId(), companyId, title.slice(0, 150), details, t.id ? null : 'producao', t.id, taskDate, faltas.length > 0]
          );
          result.tarefasCriadas++;
        }
        await client.query('UPDATE production_plans SET tasks_generated_at = now() WHERE id = $1', [planId]);
      }
    }

    if (wantPurchases) {
      if (locked[0].purchases_generated_at) {
        result.jaGerado.compras = true;
      } else {
        for (const n of faltas) {
          const qtyText = `falta ${fmtQty(n.missing)} ${n.unit}`.slice(0, 80);
          const note = `Produção ${fmtDate(plan.date)}: precisa ${fmtQty(n.need)} ${n.unit}, estoque ${fmtQty(n.stock)}`.slice(0, 300);
          const { rows: sent } = await client.query(
            `SELECT 1 FROM checks WHERE item_id = $1 AND check_date = $2
               AND status = 'comprar' AND confirmed_at IS NOT NULL AND NOT bought`,
            [n.itemId, today]
          );
          if (sent[0]) { result.comprasJaExistiam++; continue; }
          await client.query(
            `INSERT INTO checks (id, company_id, item_id, check_date, status, qty, note, checked_by, checked_at, confirmed_at, confirmed_by)
             VALUES ($1,$2,$3,$4,'comprar',$5,$6,$7,now(),now(),$7)
             ON CONFLICT (item_id, check_date) DO UPDATE SET
               status='comprar', qty=EXCLUDED.qty, note=EXCLUDED.note, bought=FALSE, bought_by=NULL, bought_at=NULL,
               checked_by=EXCLUDED.checked_by, checked_at=now(), confirmed_at=now(), confirmed_by=EXCLUDED.confirmed_by, sent_at=NULL`,
            [newId(), companyId, n.itemId, today, qtyText, note, actorId]
          );
          result.comprasCriadas++;
        }
        await client.query('UPDATE production_plans SET purchases_generated_at = now() WHERE id = $1', [planId]);
      }
    }

    await client.query('COMMIT');
    return { ...result, data: plan.date, faltas: faltas.length, tarefaPara: taskDate };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

function registerProducaoRoutes(app, { pool, auth, requirePerm, requireCompany, audit }) {
  const manager = requirePerm('tarefas');

  // Equipe vê a produção e as faltas; custo só com permissão de preços;
  // lista de responsáveis só para quem monta (permissão de tarefas)
  app.get('/api/producao', auth, async (req, res) => {
    requireCompany(req);
    const date = isValidDate(req.query.date) ? req.query.date : addDays(todayISO(), 1);
    const data = await loadProduction(pool, req.user.companyId, date, {
      withCosts: hasPerm(req.user, 'precos'),
      withUsers: hasPerm(req.user, 'tarefas'),
    });
    res.json({ ...data, podeEditar: hasPerm(req.user, 'tarefas') });
  });

  app.put('/api/producao', auth, manager, async (req, res) => {
    requireCompany(req);
    const r = await upsertProduction(pool, { companyId: req.user.companyId, actorId: req.user.id, body: req.body });
    await audit(req.user, 'producao_montada', `${r.date}: ${r.items.map((i) => `${fmtQty(i.quantity)}× ${i.name}`).join(', ')}`);
    res.json({ ok: true, ...r });
  });

  app.delete('/api/producao/:id', auth, manager, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      'DELETE FROM production_plans WHERE id = $1 AND company_id = $2 RETURNING plan_date',
      [req.params.id, req.user.companyId]
    );
    if (!rows[0]) throw httpError(404, 'Produção não encontrada');
    await audit(req.user, 'producao_excluida', rows[0].plan_date);
    res.json({ ok: true });
  });

  app.post('/api/producao/:id/acoes', auth, manager, async (req, res) => {
    requireCompany(req);
    const r = await generateActions(pool, {
      companyId: req.user.companyId, actorId: req.user.id, planId: req.params.id, body: req.body || {},
    });
    await audit(req.user, 'producao_acoes',
      `${r.data}: ${r.tarefasCriadas} tarefa(s), ${r.comprasCriadas} compra(s)${r.jaGerado.tarefas || r.jaGerado.compras ? ' (parte já tinha sido gerada)' : ''}`);
    res.json({ ok: true, ...r });
  });
}

module.exports = { registerProducaoRoutes, loadProduction, upsertProduction, generateActions, explodeNeeds };
