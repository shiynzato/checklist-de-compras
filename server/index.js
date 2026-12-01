'use strict';

const crypto = require('crypto');
const { createPool, migrate } = require('./db');
const { createApp } = require('./app');
const { hashPassword } = require('./auth');

// Cria o administrador da plataforma na primeira vez (usa SUPERADMIN_USER / SUPERADMIN_PASSWORD)
async function bootstrapSuperadmin(pool, env = process.env) {
  const { rows } = await pool.query(`SELECT 1 FROM users WHERE role = 'superadmin' LIMIT 1`);
  if (rows.length) return false;
  const username = String(env.SUPERADMIN_USER || '').trim().toLowerCase();
  const password = String(env.SUPERADMIN_PASSWORD || '');
  if (!username || password.length < 6) {
    console.warn('[setup] Nenhum administrador da plataforma. Defina SUPERADMIN_USER e SUPERADMIN_PASSWORD (6+ caracteres) e reinicie.');
    return false;
  }
  await pool.query(
    `INSERT INTO users (id, company_id, username, name, password_hash, role)
     VALUES ($1, NULL, $2, 'Administrador da plataforma', $3, 'superadmin')`,
    [crypto.randomUUID(), username, hashPassword(password)]
  );
  console.log(`[setup] Administrador da plataforma criado: ${username}`);
  return true;
}

async function main() {
  // DB_POOL_MAX: em produção deixe o padrão (10). O banco local (npm run dev-db) aceita 1 conexão por vez.
  const pool = createPool(process.env.DATABASE_URL, { max: Number(process.env.DB_POOL_MAX) || 10 });
  await migrate(pool);
  await bootstrapSuperadmin(pool);
  const app = createApp({ pool });
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => console.log(`Checklist rodando em http://localhost:${port}`));
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { bootstrapSuperadmin };
