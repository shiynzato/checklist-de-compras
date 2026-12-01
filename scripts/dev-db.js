'use strict';

// Banco de dados LOCAL para testar no seu computador, sem instalar nada.
// Usa PostgreSQL de verdade (PGlite), guardado na pasta ./data-local.
// Em produção, NÃO use este script: aponte DATABASE_URL para o Postgres da nuvem.

const path = require('path');
const { PGlite } = require('@electric-sql/pglite');
const { PGLiteSocketServer } = require('@electric-sql/pglite-socket');

const port = Number(process.env.LOCAL_DB_PORT) || 5432;
const dataDir = path.join(__dirname, '..', 'data-local');

(async () => {
  const db = new PGlite(dataDir);
  await db.waitReady;
  const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1' });
  await server.start();
  console.log(`Banco local pronto em postgres://postgres:postgres@127.0.0.1:${port}/postgres`);
  console.log('Deixe esta janela aberta e rode o app em outro terminal (npm run dev).');

  const stop = async () => {
    await server.stop();
    await db.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
