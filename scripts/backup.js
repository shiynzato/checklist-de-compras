'use strict';

// Cópia de segurança: exporta todas as tabelas do banco para arquivos JSON numa pasta com data e hora.
// Uso: defina DATABASE_URL (mesma do app) e rode: npm run backup
// ATENÇÃO: o backup contém senhas (criptografadas) e dados pessoais. Guarde em local seguro.

const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const TABLES = [
  'companies',
  'users',
  'items',
  'checks',
  'tasks',
  'task_records',
  'task_types',
  'notices',
  'notice_reads',
  'products',
  'product_ingredients',
  'product_bonuses',
  'product_price_references',
  'market_observations',
  'price_history',
  'freelancers',
  'attendance',
  'audit_log',
];

function stamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}_${p(date.getHours())}h${p(date.getMinutes())}`;
}

// Exporta as tabelas para outDir/<tabela>.json. Retorna um resumo com a contagem de cada uma.
async function runBackup(pool, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const summary = {};
  for (const table of TABLES) {
    const exists = await pool.query('SELECT to_regclass($1) AS t', [`public.${table}`]);
    if (!exists.rows[0].t) {
      summary[table] = 'tabela não existe';
      continue;
    }
    const { rows } = await pool.query(`SELECT * FROM ${table}`);
    fs.writeFileSync(path.join(outDir, `${table}.json`), JSON.stringify(rows, null, 2), 'utf8');
    summary[table] = rows.length;
  }
  fs.writeFileSync(
    path.join(outDir, 'LEIA-ME.txt'),
    [
      'Cópia de segurança do Checklist de Compras',
      `Gerada em: ${new Date().toLocaleString('pt-BR')}`,
      'Cada arquivo .json é uma tabela do banco. Contém dados pessoais e senhas criptografadas: guarde com cuidado.',
      '',
      ...Object.entries(summary).map(([t, n]) => `${t}: ${n}`),
    ].join('\n'),
    'utf8'
  );
  return summary;
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('Defina DATABASE_URL antes de rodar o backup.');
    process.exit(1);
  }
  const local = /localhost|127\.0\.0\.1/.test(url);
  const pool = new Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false }, max: 1 });
  const outDir = path.join(__dirname, '..', 'backups', stamp());
  try {
    const summary = await runBackup(pool, outDir);
    console.log(`Backup gravado em: ${outDir}`);
    for (const [t, n] of Object.entries(summary)) console.log(`  ${t}: ${n}`);
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Falhou o backup:', err.message);
    process.exit(1);
  });
}

module.exports = { runBackup, TABLES };
