'use strict';

// Fichas técnicas: produto (ex.: Caldo) com os itens do checklist, a quantidade de cada um
// (com unidade), o custo calculado, o preço sugerido e o CMV.
const crypto = require('crypto');
const { todayISO } = require('./tasks');
const { UNITS, convert, ingredientCost, productEconomics, family } = require('./custos');

const newId = () => crypto.randomUUID();
const { hasPerm } = require('./permissions');

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

// Situação do ingrediente hoje, usando o checklist do dia
function ingredientStatus(r) {
  if (r.confirmed_at && !r.bought) return 'enviado'; // pedido já enviado ao supervisor
  if (r.bought) return 'comprado';
  if (r.status === 'comprar') return 'comprar';
  if (r.status === 'tem') return 'tem';
  return null;
}

const money = (v) => (v == null ? null : Math.round(Number(v) * 100) / 100);

async function loadFichas(pool, companyId) {
  const today = todayISO();
  const { rows: products } = await pool.query(
    'SELECT * FROM products WHERE company_id = $1 AND active ORDER BY name',
    [companyId]
  );
  const { rows: ings } = await pool.query(
    `SELECT pi.product_id, pi.item_id, pi.quantity, pi.qty_num, pi.qty_unit,
            i.name, i.sector, i.minimum, i.unit AS item_unit, i.cost AS item_cost,
            c.status, c.bought, c.confirmed_at
       FROM product_ingredients pi
       JOIN products p ON p.id = pi.product_id
       JOIN items i ON i.id = pi.item_id
       LEFT JOIN checks c ON c.item_id = i.id AND c.check_date = $2
      WHERE p.company_id = $1
      ORDER BY pi.sort_order, i.name`,
    [companyId, today]
  );
  const { rows: items } = await pool.query(
    'SELECT id, name, sector, minimum, unit, cost FROM items WHERE company_id = $1 AND active ORDER BY sector, name',
    [companyId]
  );

  return {
    today,
    products: products.map((p) => {
      const mine = ings.filter((r) => r.product_id === p.id);
      const ingredients = mine.map((r) => {
        const qtyNum = Number(r.qty_num || 0);
        const cost = qtyNum > 0 ? ingredientCost(qtyNum, r.qty_unit, r.item_cost, r.item_unit) : null;
        return {
          itemId: r.item_id,
          name: r.name,
          sector: r.sector,
          minimum: r.minimum,
          quantity: qtyNum > 0 ? `${qtyNum} ${r.qty_unit}` : r.quantity,
          qtyNum,
          qtyUnit: r.qty_unit,
          itemUnit: r.item_unit,
          itemCost: Number(r.item_cost || 0),
          cost: money(cost),
          status: ingredientStatus(r),
        };
      });
      const econ = productEconomics(
        {
          yieldQty: Number(p.yield_qty || 0),
          yieldUnit: p.yield_unit,
          portionQty: Number(p.portion_qty || 0),
          portionUnit: p.portion_unit,
          cmvTarget: Number(p.cmv_target || 30),
          salePrice: Number(p.sale_price || 0),
        },
        ingredients.map((x) => x.cost)
      );
      return {
        id: p.id,
        name: p.name,
        yieldText: p.yield_text,
        notes: p.notes,
        yieldQty: Number(p.yield_qty || 0),
        yieldUnit: p.yield_unit,
        portionQty: Number(p.portion_qty || 0),
        portionUnit: p.portion_unit,
        cmvTarget: Number(p.cmv_target || 30),
        salePrice: Number(p.sale_price || 0),
        economics: econ,
        ingredients,
      };
    }),
    items: items.map((i) => ({
      id: i.id,
      name: i.name,
      sector: i.sector,
      minimum: i.minimum,
      unit: i.unit,
      cost: Number(i.cost || 0),
    })),
    units: UNITS,
  };
}

// Lista de ingredientes sem repetições e sem linhas vazias
function cleanIngredients(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const x of list) {
    const itemId = String(x.itemId || '');
    if (!itemId || seen.has(itemId)) continue;
    seen.add(itemId);
    out.push({
      itemId,
      qtyNum: Number(x.qtyNum) || 0,
      qtyUnit: String(x.qtyUnit || '').trim(),
      quantity: String(x.quantity || '').trim().slice(0, 80),
    });
  }
  return out;
}

function cleanNumber(v, max = 999999) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) return null;
  return Math.round(n * 10000) / 10000;
}

async function validateFicha(pool, companyId, body) {
  const name = String(body.name || '').trim().slice(0, 120);
  const yieldText = String(body.yieldText || '').trim().slice(0, 80);
  const notes = String(body.notes || '').trim().slice(0, 500);
  if (!name) throw httpError(400, 'Informe o nome do produto');
  const ingredients = cleanIngredients(body.ingredients);
  if (!ingredients.length) throw httpError(400, 'Inclua pelo menos um ingrediente');
  const ids = ingredients.map((i) => i.itemId);
  const { rows } = await pool.query(
    'SELECT id, unit FROM items WHERE company_id = $1 AND active AND id = ANY($2::text[])',
    [companyId, ids]
  );
  if (rows.length !== ids.length) throw httpError(400, 'Há um ingrediente inválido ou desativado');
  const unitOf = new Map(rows.map((r) => [r.id, r.unit]));
  for (const x of ingredients) {
    if (x.qtyNum > 0 && !UNITS.includes(x.qtyUnit)) throw httpError(400, 'Escolha a unidade de cada ingrediente');
    if (x.qtyNum > 0 && !family(x.qtyUnit)) throw httpError(400, 'Unidade inválida');
    if (x.qtyNum > 0 && convert(1, x.qtyUnit, unitOf.get(x.itemId)) == null) {
      throw httpError(400, 'Unidade do ingrediente não combina com a unidade do item (ex.: kg com litro)');
    }
  }
  const yieldQty = cleanNumber(body.yieldQty) ?? 0;
  const yieldUnit = UNITS.includes(body.yieldUnit) ? body.yieldUnit : '';
  const portionQty = cleanNumber(body.portionQty) ?? 0;
  const portionUnit = UNITS.includes(body.portionUnit) ? body.portionUnit : '';
  if (yieldQty > 0 && portionQty > 0 && !(convert(1, yieldUnit, portionUnit) != null)) {
    throw httpError(400, 'Rendimento e porção precisam ser da mesma família (ex.: litro e ml)');
  }
  const cmvTarget = cleanNumber(body.cmvTarget == null || body.cmvTarget === '' ? 30 : body.cmvTarget, 100);
  if (cmvTarget == null || cmvTarget <= 0) throw httpError(400, 'CMV alvo inválido (use um número entre 1 e 100)');
  const salePrice = cleanNumber(body.salePrice ?? 0) ?? 0;
  return {
    name,
    yieldText,
    notes,
    ingredients,
    yieldQty,
    yieldUnit,
    portionQty,
    portionUnit,
    cmvTarget,
    salePrice,
  };
}

async function saveIngredients(client, productId, ingredients) {
  let order = 0;
  for (const x of ingredients) {
    const shown = x.qtyNum > 0 ? `${x.qtyNum} ${x.qtyUnit}` : x.quantity;
    await client.query(
      `INSERT INTO product_ingredients (id, product_id, item_id, quantity, sort_order, qty_num, qty_unit)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [newId(), productId, x.itemId, shown, order++, x.qtyNum, x.qtyUnit]
    );
  }
}

// Cria a ficha (usado pela tela e pela integração do Muse)
async function createFicha(pool, companyId, body) {
  const v = await validateFicha(pool, companyId, body);
  const id = newId();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO products (id, company_id, name, yield_text, notes, yield_qty, yield_unit, portion_qty, portion_unit, cmv_target, sale_price)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [id, companyId, v.name, v.yieldText, v.notes, v.yieldQty, v.yieldUnit, v.portionQty, v.portionUnit, v.cmvTarget, v.salePrice]
    );
    await saveIngredients(client, id, v.ingredients);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  return { id, name: v.name };
}

function registerFichaRoutes(app, { pool, auth, requireRole, requirePerm, requireCompany, audit }) {
  // Fichas e preços: quem tem a permissão de preços
  const manager = requirePerm('precos');
  // "Mandar produzir" cria tarefa para a produção: permissão de tarefas
  const tarefas = requirePerm('tarefas');

  app.get('/api/fichas', auth, async (req, res) => {
    requireCompany(req);
    const data = await loadFichas(pool, req.user.companyId);
    // Preços (custo, CMV, preço de venda) só para quem tem a permissão de preços
    if (hasPerm(req.user, 'precos')) return res.json(data);
    res.json({
      today: data.today,
      units: data.units,
      products: data.products.map(({ economics, salePrice, cmvTarget, ingredients, ...p }) => ({
        ...p,
        ingredients: ingredients.map(({ itemCost, cost, ...x }) => x),
      })),
      items: data.items.map(({ cost, ...i }) => i),
    });
  });

  app.post('/api/admin/fichas', auth, manager, async (req, res) => {
    requireCompany(req);
    const { id, name } = await createFicha(pool, req.user.companyId, req.body);
    await audit(req.user, 'ficha_criada', name);
    res.status(201).json({ id });
  });

  app.put('/api/admin/fichas/:id', auth, manager, async (req, res) => {
    requireCompany(req);
    const v = await validateFicha(pool, req.user.companyId, req.body);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rowCount } = await client.query(
        `UPDATE products SET name = $1, yield_text = $2, notes = $3, yield_qty = $4, yield_unit = $5,
                portion_qty = $6, portion_unit = $7, cmv_target = $8, sale_price = $9
          WHERE id = $10 AND company_id = $11`,
        [v.name, v.yieldText, v.notes, v.yieldQty, v.yieldUnit, v.portionQty, v.portionUnit, v.cmvTarget, v.salePrice, req.params.id, req.user.companyId]
      );
      if (!rowCount) throw httpError(404, 'Ficha não encontrada');
      await client.query('DELETE FROM product_ingredients WHERE product_id = $1', [req.params.id]);
      await saveIngredients(client, req.params.id, v.ingredients);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    await audit(req.user, 'ficha_editada', v.name);
    res.json({ ok: true });
  });

  app.delete('/api/admin/fichas/:id', auth, manager, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query('SELECT name FROM products WHERE id = $1 AND company_id = $2', [
      req.params.id,
      req.user.companyId,
    ]);
    if (!rows[0]) throw httpError(404, 'Ficha não encontrada');
    await pool.query('DELETE FROM products WHERE id = $1 AND company_id = $2', [req.params.id, req.user.companyId]);
    await audit(req.user, 'ficha_excluida', rows[0].name);
    res.json({ ok: true });
  });

  // "Mandar produzir": cria uma tarefa de hoje para o setor de Produção, com a lista de ingredientes
  app.post('/api/fichas/:id/produzir', auth, tarefas, async (req, res) => {
    requireCompany(req);
    const { rows: prod } = await pool.query('SELECT * FROM products WHERE id = $1 AND company_id = $2', [
      req.params.id,
      req.user.companyId,
    ]);
    if (!prod[0]) throw httpError(404, 'Ficha não encontrada');
    const { rows: ings } = await pool.query(
      `SELECT pi.quantity, pi.qty_num, pi.qty_unit, i.name FROM product_ingredients pi JOIN items i ON i.id = pi.item_id
        WHERE pi.product_id = $1 ORDER BY pi.sort_order`,
      [req.params.id]
    );
    const details = [
      prod[0].yield_text ? `Rendimento: ${prod[0].yield_text}` : '',
      'Ingredientes:',
      ...ings.map((r) => `- ${r.name}${r.quantity ? `: ${r.quantity}` : ''}`),
    ]
      .filter(Boolean)
      .join('\n');
    const title = `Produzir: ${prod[0].name}`;
    const { rows } = await pool.query(
      `INSERT INTO tasks (id, company_id, title, details, sector, start_date, recurrence, urgent)
       VALUES ($1,$2,$3,$4,'producao',$5,'none',$6) RETURNING id`,
      [newId(), req.user.companyId, title.slice(0, 150), details.slice(0, 500), todayISO(), !!req.body.urgent]
    );
    await audit(req.user, 'ficha_produzir', prod[0].name);
    res.status(201).json({ taskId: rows[0].id });
  });
}

module.exports = { registerFichaRoutes, loadFichas, createFicha, validateFicha };
