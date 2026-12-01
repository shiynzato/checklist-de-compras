'use strict';

// Fichas técnicas: produto (ex.: Caldo) com os itens do checklist que ele usa.
const crypto = require('crypto');
const { todayISO } = require('./tasks');

const newId = () => crypto.randomUUID();
const MANAGER_ROLES = ['admin', 'supervisor'];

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

async function loadFichas(pool, companyId) {
  const today = todayISO();
  const { rows: products } = await pool.query(
    'SELECT * FROM products WHERE company_id = $1 AND active ORDER BY name',
    [companyId]
  );
  const { rows: ings } = await pool.query(
    `SELECT pi.product_id, pi.item_id, pi.quantity, i.name, i.sector, i.minimum,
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
    'SELECT id, name, sector, minimum FROM items WHERE company_id = $1 AND active ORDER BY sector, name',
    [companyId]
  );
  return {
    today,
    products: products.map((p) => ({
      id: p.id,
      name: p.name,
      yieldText: p.yield_text,
      notes: p.notes,
      ingredients: ings
        .filter((r) => r.product_id === p.id)
        .map((r) => ({
          itemId: r.item_id,
          name: r.name,
          sector: r.sector,
          minimum: r.minimum,
          quantity: r.quantity,
          status: ingredientStatus(r),
        })),
    })),
    items: items.map((i) => ({ id: i.id, name: i.name, sector: i.sector, minimum: i.minimum })),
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
    out.push({ itemId, quantity: String(x.quantity || '').trim().slice(0, 80) });
  }
  return out;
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
    'SELECT id FROM items WHERE company_id = $1 AND active AND id = ANY($2::text[])',
    [companyId, ids]
  );
  if (rows.length !== ids.length) throw httpError(400, 'Há um ingrediente inválido ou desativado');
  return { name, yieldText, notes, ingredients };
}

async function saveIngredients(client, productId, ingredients) {
  let order = 0;
  for (const x of ingredients) {
    await client.query(
      `INSERT INTO product_ingredients (id, product_id, item_id, quantity, sort_order) VALUES ($1,$2,$3,$4,$5)`,
      [newId(), productId, x.itemId, x.quantity, order++]
    );
  }
}

function registerFichaRoutes(app, { pool, auth, requireRole, requireCompany, audit }) {
  const manager = requireRole(...MANAGER_ROLES);

  app.get('/api/fichas', auth, async (req, res) => {
    requireCompany(req);
    res.json(await loadFichas(pool, req.user.companyId));
  });

  app.post('/api/admin/fichas', auth, manager, async (req, res) => {
    requireCompany(req);
    const v = await validateFicha(pool, req.user.companyId, req.body);
    const id = newId();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'INSERT INTO products (id, company_id, name, yield_text, notes) VALUES ($1,$2,$3,$4,$5)',
        [id, req.user.companyId, v.name, v.yieldText, v.notes]
      );
      await saveIngredients(client, id, v.ingredients);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    await audit(req.user, 'ficha_criada', v.name);
    res.status(201).json({ id });
  });

  app.put('/api/admin/fichas/:id', auth, manager, async (req, res) => {
    requireCompany(req);
    const v = await validateFicha(pool, req.user.companyId, req.body);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rowCount } = await client.query(
        'UPDATE products SET name = $1, yield_text = $2, notes = $3 WHERE id = $4 AND company_id = $5',
        [v.name, v.yieldText, v.notes, req.params.id, req.user.companyId]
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
  app.post('/api/fichas/:id/produzir', auth, manager, async (req, res) => {
    requireCompany(req);
    const { rows: prod } = await pool.query('SELECT * FROM products WHERE id = $1 AND company_id = $2', [
      req.params.id,
      req.user.companyId,
    ]);
    if (!prod[0]) throw httpError(404, 'Ficha não encontrada');
    const { rows: ings } = await pool.query(
      `SELECT pi.quantity, i.name FROM product_ingredients pi JOIN items i ON i.id = pi.item_id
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

module.exports = { registerFichaRoutes, loadFichas };
