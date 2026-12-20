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

    const { rows: itemCount } = await client.query(
      'SELECT COUNT(*)::int AS total FROM items WHERE company_id = $1',
      [company.id]
    );
    const templateItems = itemCount[0].total === 0
      ? await insertTemplate(client, company.id)
      : 0;

    const copiedAdmins = [];
    for (const admin of adminsToCopy.values()) {
      if (norm(admin.username) === 'gustavo') continue;
      copiedAdmins.push(await ensureAdminFromSource(client, company.id, admin));
    }
    const gustavo = await ensureGustavo(client, company.id, gustavoPasswordHash);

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
    await client.query('COMMIT');

    return {
      applied: true,
      companyCreated,
      company: { id: company.id, name: COMPANY_NAME, slug: COMPANY_SLUG, cnpj: company.cnpj || '' },
      templateItems,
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
  seedCarandaCompany,
};
