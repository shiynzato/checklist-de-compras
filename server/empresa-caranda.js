'use strict';

const crypto = require('crypto');
const { ALL_DAYS } = require('./constants');
const { TEMPLATE } = require('./template');

// Empresa 002 pedida por Elvis em 20/12/2026. A criação é uma migração única:
// só acontece quando a empresa 1 (Caldos Caldin - Brilhante, código "admin")
// já existe. Depois que o marcador é gravado, reiniciar o app não recria
// empresa, usuário nem item apagado depois pela administração da Carandá.
const SOURCE_SLUG = 'admin';
const COMPANY_NAME = 'Caldos Caldin Carandá';
const COMPANY_SLUG = 'caranda';
const MIGRATION_NAME = 'empresa-2-caldos-caldin-caranda-v1';
const CATALOG_MIGRATION_NAME = 'empresa-2-caldos-caldin-caranda-base-itens-fichas-v2';

// Somente o hash da senha provisória do Gustavo fica no código. A senha em
// texto foi entregue a Elvis para repassar; no primeiro acesso o sistema
// obriga a troca (users.must_change_password) antes de liberar qualquer tela.
const GUSTAVO_PROVISIONAL_PASSWORD_HASH =
  'scrypt$6744a1d9921e402a7a6530eb5898487f$1d55778d476fd3e7d2ea4ee993088d1f1fe5a32d3766566fbaf77ff840b05914606f0399a1fb13030bcd8c32bfc5330783138d1b0a3609926d0400df3117d2a8';

const newId = () => crypto.randomUUID();
const norm = (value) => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .trim();

function findAdmin(admins, wanted) {
  const candidates = admins
    .map((admin) => {
      const username = norm(admin.username);
      const name = norm(admin.name);
      let score = -1;
      if (username === wanted) score = 100;
      else if (name === wanted || name.startsWith(`${wanted} `)) score = 90;
      else if (username.includes(wanted)) score = 80;
      else if (name.includes(wanted)) score = 70;
      return { admin, score };
    })
    .filter((entry) => entry.score >= 0)
    .sort((a, b) => b.score - a.score || a.admin.name.length - b.admin.name.length);
  return candidates[0]?.admin || null;
}

async function insertTemplate(client, companyId) {
  let order = 0;
  for (const item of TEMPLATE) {
    await client.query(
      `INSERT INTO items (id, company_id, sector, group_name, kind, name, minimum, days, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [newId(), companyId, item.sector, item.group, item.kind, item.name, item.minimum, ALL_DAYS, order++]
    );
  }
  return order;
}


const itemKey = (item) => `${item.sector}|${item.kind}|${norm(item.name)}`;
const productKey = (product) => norm(product.name);

// Copia só o cadastro da lista de compras e das fichas da Brilhante para a
// Carandá: produto/insumo, setor, grupo, mínimo, dias, unidade, categoria,
// frequência, estoque mínimo (limite) e ativo. NÃO copia estoque atual, custo,
// preço de mercado, histórico de preço, compra, pendente/check, tarefa,
// financeiro nem responsável que não exista na Carandá. Nas fichas copia o
// produto e os ingredientes; quantidade, rendimento, porção e preços nascem
// em branco para Gustavo/Elvis abastecerem na empresa 2.
async function copyCatalog(client, sourceCompanyId, targetCompanyId, { mirror = false } = {}) {
  const { rows: sourceItems } = await client.query(
    `SELECT i.*, u.username AS assigned_username
       FROM items i
       LEFT JOIN users u ON u.id = i.assigned_user_id
      WHERE i.company_id = $1
      ORDER BY i.sector, i.sort_order, i.name`,
    [sourceCompanyId]
  );
  const { rows: targetItems } = await client.query(
    'SELECT * FROM items WHERE company_id = $1 ORDER BY sector, sort_order, name',
    [targetCompanyId]
  );
  const { rows: targetUsers } = await client.query(
    'SELECT id, username FROM users WHERE company_id = $1 AND active',
    [targetCompanyId]
  );
  const targetUserByUsername = new Map(targetUsers.map((u) => [norm(u.username), u.id]));
  const targetByKey = new Map();
  for (const item of targetItems) {
    const key = itemKey(item);
    if (!targetByKey.has(key)) targetByKey.set(key, []);
    targetByKey.get(key).push(item);
  }

  const itemMap = new Map();
  const keptTargetIds = new Set();
  let itemsInserted = 0;
  let itemsUpdated = 0;
  for (const source of sourceItems) {
    const candidates = targetByKey.get(itemKey(source)) || [];
    const existing = candidates.find((item) => !keptTargetIds.has(item.id));
    const assignedUserId = source.assigned_username
      ? targetUserByUsername.get(norm(source.assigned_username)) || null
      : null;
    if (existing) {
      keptTargetIds.add(existing.id);
      itemMap.set(source.id, existing.id);
      if (mirror) {
        await client.query(
          `UPDATE items
              SET group_name = $3, minimum = $4, days = $5, assigned_user_id = $6,
                  sort_order = $7, active = $8, unit = $9, category = $10,
                  frequency = $11, month_day = $12, stock_min = $13
            WHERE id = $1 AND company_id = $2`,
          [
            existing.id, targetCompanyId, source.group_name || '', source.minimum || '',
            source.days, assignedUserId, source.sort_order, source.active,
            source.unit || 'unidade', source.category || 'mercado',
            source.frequency || 'diaria', source.month_day, source.stock_min || 0,
          ]
        );
        itemsUpdated += 1;
      }
      continue;
    }
    const id = newId();
    await client.query(
      `INSERT INTO items
         (id, company_id, sector, group_name, kind, name, minimum, days, assigned_user_id,
          sort_order, active, unit, cost, category, frequency, month_day,
          stock_qty, stock_min, market_cost, market_cost_source, market_cost_updated_at,
          cost_updated_at, cost_source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,0,$13,$14,$15,0,$16,0,'',NULL,NULL,'')`,
      [
        id, targetCompanyId, source.sector, source.group_name || '', source.kind,
        source.name, source.minimum || '', source.days, assignedUserId,
        source.sort_order, source.active, source.unit || 'unidade',
        source.category || 'mercado', source.frequency || 'diaria',
        source.month_day, source.stock_min || 0,
      ]
    );
    keptTargetIds.add(id);
    itemMap.set(source.id, id);
    itemsInserted += 1;
  }

  let itemsRemoved = 0;
  if (mirror) {
    // A Carandá nasceu com o modelo padrão; sem lançamento nela, a base passa
    // a ser a lista atual da Brilhante. Item do modelo que não existe na
    // Brilhante sai, desde que não tenha nenhum registro ligado.
    for (const item of targetItems) {
      if (keptTargetIds.has(item.id)) continue;
      const { rows: refs } = await client.query(
        `SELECT
           (SELECT COUNT(*) FROM checks WHERE item_id = $1) +
           (SELECT COUNT(*) FROM price_history WHERE item_id = $1) +
           (SELECT COUNT(*) FROM stock_moves WHERE item_id = $1) +
           (SELECT COUNT(*) FROM product_ingredients WHERE item_id = $1) +
           (SELECT COUNT(*) FROM item_aliases WHERE item_id = $1) AS total`,
        [item.id]
      );
      if (Number(refs[0].total) === 0) {
        await client.query('DELETE FROM items WHERE id = $1 AND company_id = $2', [item.id, targetCompanyId]);
        itemsRemoved += 1;
      }
    }
  }

  // Apelidos de nota são cadastro (nome do fornecedor -> ingrediente), sem preço.
  const { rows: aliases } = await client.query(
    'SELECT item_id, alias, alias_norm FROM item_aliases WHERE company_id = $1 ORDER BY alias',
    [sourceCompanyId]
  );
  let aliasesInserted = 0;
  for (const alias of aliases) {
    const targetItemId = itemMap.get(alias.item_id);
    if (!targetItemId) continue;
    const { rowCount } = await client.query(
      `INSERT INTO item_aliases (id, company_id, item_id, alias, alias_norm)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (company_id, alias_norm) DO NOTHING`,
      [newId(), targetCompanyId, targetItemId, alias.alias, alias.alias_norm]
    );
    aliasesInserted += rowCount;
  }

  const { rows: sourceProducts } = await client.query(
    'SELECT * FROM products WHERE company_id = $1 ORDER BY name',
    [sourceCompanyId]
  );
  const { rows: targetProducts } = await client.query(
    'SELECT * FROM products WHERE company_id = $1 ORDER BY name',
    [targetCompanyId]
  );
  const targetProductByKey = new Map(targetProducts.map((product) => [productKey(product), product]));
  let fichasInserted = 0;
  let ingredientsInserted = 0;
  for (const source of sourceProducts) {
    if (targetProductByKey.has(productKey(source))) continue;
    const productId = newId();
    await client.query(
      `INSERT INTO products
         (id, company_id, name, yield_text, notes, active, yield_qty, yield_unit,
          portion_qty, portion_unit, cmv_target, sale_price, sale_price_ifood)
       VALUES ($1,$2,$3,'','',$4,0,'',0,'',30,0,0)`,
      [productId, targetCompanyId, source.name, source.active]
    );
    const { rows: ingredients } = await client.query(
      `SELECT item_id, sort_order FROM product_ingredients
        WHERE product_id = $1 ORDER BY sort_order, item_id`,
      [source.id]
    );
    let order = 0;
    for (const ingredient of ingredients) {
      const targetItemId = itemMap.get(ingredient.item_id);
      if (!targetItemId) continue;
      await client.query(
        `INSERT INTO product_ingredients (id, product_id, item_id, quantity, sort_order, qty_num, qty_unit)
         VALUES ($1,$2,$3,'',$4,0,'')
         ON CONFLICT (product_id, item_id) DO NOTHING`,
        [newId(), productId, targetItemId, order++]
      );
      ingredientsInserted += 1;
    }
    fichasInserted += 1;
  }

  return {
    sourceItems: sourceItems.length,
    itemsInserted,
    itemsUpdated,
    itemsRemoved,
    aliasesInserted,
    sourceFichas: sourceProducts.length,
    fichasInserted,
    ingredientsInserted,
  };
}

async function targetHasActivity(client, companyId) {
  const { rows } = await client.query(
    `SELECT
       (SELECT COUNT(*) FROM checks WHERE company_id = $1) +
       (SELECT COUNT(*) FROM price_history WHERE company_id = $1) +
       (SELECT COUNT(*) FROM stock_moves WHERE company_id = $1) +
       (SELECT COUNT(*) FROM financial_entries WHERE company_id = $1) +
       (SELECT COUNT(*) FROM tasks WHERE company_id = $1) +
       (SELECT COUNT(*) FROM attendance WHERE company_id = $1) +
       (SELECT COUNT(*) FROM production_plans WHERE company_id = $1) +
       (SELECT COUNT(*) FROM notices WHERE company_id = $1) +
       (SELECT COUNT(*) FROM products WHERE company_id = $1) AS total`,
    [companyId]
  );
  return Number(rows[0].total) > 0;
}

// Segunda migração única: a Carandá já tinha nascido com o modelo padrão
// quando Elvis pediu a lista parecida com a da Brilhante e as fichas para
// abastecer. Sem lançamento na Carandá, espelha o cadastro atual da
// Brilhante; com lançamento, só acrescenta o que falta, sem apagar nada.
async function seedCarandaCatalog(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: marker } = await client.query(
      'SELECT 1 FROM app_migrations WHERE name = $1 LIMIT 1',
      [CATALOG_MIGRATION_NAME]
    );
    if (marker.length) {
      await client.query('COMMIT');
      return { applied: false, reason: 'already-applied' };
    }
    const { rows: companies } = await client.query(
      'SELECT id, slug FROM companies WHERE slug IN ($1,$2)',
      [SOURCE_SLUG, COMPANY_SLUG]
    );
    const source = companies.find((c) => c.slug === SOURCE_SLUG);
    const target = companies.find((c) => c.slug === COMPANY_SLUG);
    if (!source || !target) {
      await client.query('COMMIT');
      return { applied: false, reason: 'company-not-found' };
    }
    const mirror = !(await targetHasActivity(client, target.id));
    const catalog = await copyCatalog(client, source.id, target.id, { mirror });
    await client.query(
      `INSERT INTO audit_log (company_id, username, action, detail)
       VALUES ($1,'sistema','empresa_base_copiada',$2)`,
      [
        target.id,
        `Base copiada da Brilhante sem estoque/preço/compra: ${catalog.sourceItems} itens e ${catalog.sourceFichas} fichas para abastecer`,
      ]
    );
    await client.query(
      'INSERT INTO app_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING',
      [CATALOG_MIGRATION_NAME]
    );
    await client.query('COMMIT');
    return { applied: true, mirror, catalog };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function ensureAdminFromSource(client, companyId, sourceAdmin) {
  const { rows: existing } = await client.query(
    'SELECT id, role, active FROM users WHERE company_id = $1 AND username = $2 LIMIT 1',
    [companyId, sourceAdmin.username]
  );
  if (existing[0]) {
    await client.query(
      `UPDATE users
          SET name = $3, role = 'admin', sectors = 'cozinha,recepcao', can_buy = TRUE, active = TRUE
        WHERE id = $1 AND company_id = $2`,
      [existing[0].id, companyId, sourceAdmin.name]
    );
    return { id: existing[0].id, username: sourceAdmin.username, name: sourceAdmin.name, created: false };
  }

  const id = newId();
  await client.query(
    `INSERT INTO users
       (id, company_id, username, name, password_hash, role, sectors, can_buy, active,
        address, phone, shift_in, shift_out, perms, email, must_change_password)
     VALUES ($1,$2,$3,$4,$5,'admin','cozinha,recepcao',TRUE,TRUE,$6,$7,$8,$9,'',$10,FALSE)`,
    [
      id,
      companyId,
      sourceAdmin.username,
      sourceAdmin.name,
      sourceAdmin.password_hash,
      sourceAdmin.address || '',
      sourceAdmin.phone || '',
      sourceAdmin.shift_in || '',
      sourceAdmin.shift_out || '',
      sourceAdmin.email || '',
    ]
  );
  return { id, username: sourceAdmin.username, name: sourceAdmin.name, created: true };
}

async function ensureGustavo(client, companyId, passwordHash) {
  const { rows: existing } = await client.query(
    "SELECT id FROM users WHERE company_id = $1 AND username = 'gustavo' LIMIT 1",
    [companyId]
  );
  if (existing[0]) {
    await client.query(
      `UPDATE users
          SET name = 'Gustavo', role = 'admin', sectors = 'cozinha,recepcao',
              can_buy = TRUE, active = TRUE
        WHERE id = $1 AND company_id = $2`,
      [existing[0].id, companyId]
    );
    return { id: existing[0].id, username: 'gustavo', name: 'Gustavo', created: false };
  }

  const id = newId();
  await client.query(
    `INSERT INTO users
       (id, company_id, username, name, password_hash, role, sectors, can_buy, active, must_change_password)
     VALUES ($1,$2,'gustavo','Gustavo',$3,'admin','cozinha,recepcao',TRUE,TRUE,TRUE)`,
    [id, companyId, passwordHash]
  );
  return { id, username: 'gustavo', name: 'Gustavo', created: true };
}

async function seedCarandaCompany(pool, { gustavoPasswordHash = GUSTAVO_PROVISIONAL_PASSWORD_HASH } = {}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: marker } = await client.query(
      'SELECT 1 FROM app_migrations WHERE name = $1 LIMIT 1',
      [MIGRATION_NAME]
    );
    if (marker.length) {
      await client.query('COMMIT');
      return { applied: false, reason: 'already-applied' };
    }

    const { rows: sources } = await client.query(
      'SELECT id, name, slug FROM companies WHERE slug = $1 AND active LIMIT 1',
      [SOURCE_SLUG]
    );
    const source = sources[0];
    if (!source) {
      await client.query('COMMIT');
      return { applied: false, reason: 'source-company-not-found' };
    }

    const { rows: sourceAdmins } = await client.query(
      `SELECT id, username, name, password_hash, address, phone, shift_in, shift_out, email
         FROM users
        WHERE company_id = $1 AND role = 'admin' AND active
        ORDER BY name, username`,
      [source.id]
    );
    const elvis = findAdmin(sourceAdmins, 'elvis');
    const anney = findAdmin(sourceAdmins, 'anney');

    // Se os nomes cadastrados na Brilhante estiverem abreviados, copia os
    // administradores ativos dela (no máximo três) para Elvis e Anney não
    // ficarem de fora. Gustavo entra separado, com a senha provisória.
    const adminsToCopy = new Map();
    for (const admin of [elvis, anney]) {
      if (admin) adminsToCopy.set(admin.id, admin);
    }
    if ((!elvis || !anney) && sourceAdmins.length <= 3) {
      for (const admin of sourceAdmins) adminsToCopy.set(admin.id, admin);
    }

    let { rows: targets } = await client.query(
      'SELECT id, name, slug, cnpj, active FROM companies WHERE slug = $1 LIMIT 1',
      [COMPANY_SLUG]
    );
    let company = targets[0];
    let companyCreated = false;
    if (!company) {
      company = { id: newId(), name: COMPANY_NAME, slug: COMPANY_SLUG, cnpj: '', active: true };
      await client.query(
        "INSERT INTO companies (id, name, slug, cnpj, active) VALUES ($1,$2,$3,'',TRUE)",
        [company.id, company.name, company.slug]
      );
      companyCreated = true;
    } else {
      await client.query(
        'UPDATE companies SET name = $2, active = TRUE WHERE id = $1',
        [company.id, COMPANY_NAME]
      );
      company = { ...company, name: COMPANY_NAME, active: true };
    }

    const copiedAdmins = [];
    for (const admin of adminsToCopy.values()) {
      if (norm(admin.username) === 'gustavo') continue;
      copiedAdmins.push(await ensureAdminFromSource(client, company.id, admin));
    }
    const gustavo = await ensureGustavo(client, company.id, gustavoPasswordHash);

    const { rows: itemCount } = await client.query(
      'SELECT COUNT(*)::int AS total FROM items WHERE company_id = $1',
      [company.id]
    );
    const catalog = await copyCatalog(client, source.id, company.id, { mirror: itemCount[0].total === 0 });
    const templateItems = catalog.sourceItems === 0 && itemCount[0].total === 0
      ? await insertTemplate(client, company.id)
      : 0;

    await client.query(
      `INSERT INTO audit_log (company_id, user_id, username, action, detail)
       VALUES ($1,$2,'sistema','empresa_criada',$3)`,
      [
        company.id,
        gustavo.id,
        `${COMPANY_NAME} (${COMPANY_SLUG}) criada separada da Brilhante; administradores: Gustavo, Elvis e Anney`,
      ]
    );
    await client.query(
      'INSERT INTO app_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING',
      [MIGRATION_NAME]
    );
    await client.query(
      'INSERT INTO app_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING',
      [CATALOG_MIGRATION_NAME]
    );
    await client.query('COMMIT');

    return {
      applied: true,
      companyCreated,
      company: { id: company.id, name: COMPANY_NAME, slug: COMPANY_SLUG, cnpj: company.cnpj || '' },
      templateItems,
      catalog,
      admins: [gustavo, ...copiedAdmins],
      copiedElvis: !!elvis,
      copiedAnney: !!anney,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  COMPANY_NAME,
  COMPANY_SLUG,
  MIGRATION_NAME,
  CATALOG_MIGRATION_NAME,
  seedCarandaCompany,
  seedCarandaCatalog,
  copyCatalog,
};
