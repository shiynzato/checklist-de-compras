'use strict';

// Testes de ponta a ponta da API com um PostgreSQL real (embutido, só para testes).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { PGlite } = require('@electric-sql/pglite');
const { PGLiteSocketServer } = require('@electric-sql/pglite-socket');
const { createPool, migrate } = require('../server/db');
const { createApp } = require('../server/app');
const { bootstrapSuperadmin } = require('../server/index');

// PGlite = PostgreSQL de verdade compilado para WASM (sem instalar nada). Só para testes.
let db;
let pgServer;
let pool;
let server;
let base;

async function call(method, url, token, body) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function todayISO() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

before(async () => {
  db = new PGlite();
  const port = 54600 + Math.floor(Math.random() * 300);
  pgServer = new PGLiteSocketServer({ db, port, host: '127.0.0.1' });
  await pgServer.start();

  const url = `postgres://postgres:postgres@127.0.0.1:${port}/postgres`;
  // O servidor PGlite atende uma conexão por vez, então o pool de teste usa 1 conexão
  pool = createPool(url, { max: 1 });
  await migrate(pool);
  await migrate(pool); // idempotente
  assert.equal(await bootstrapSuperadmin(pool, { SUPERADMIN_USER: 'dono', SUPERADMIN_PASSWORD: 'superdono1' }), true);
  assert.equal(await bootstrapSuperadmin(pool, { SUPERADMIN_USER: 'outro', SUPERADMIN_PASSWORD: 'superdono1' }), false);

  const app = createApp({ pool });
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((r) => server.close(r));
  if (pool) await pool.end();
  if (pgServer) await pgServer.stop();
  if (db) await db.close();
});

test('login: senha errada é recusada e plataforma entra com usuário e senha', async () => {
  const bad = await call('POST', '/api/login', null, { username: 'dono', password: 'errada' });
  assert.equal(bad.status, 401);
  const ok = await call('POST', '/api/login', null, { username: 'dono', password: 'superdono1' });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.user.role, 'superadmin');
});

let superToken;
let caldinAdmin;
let joao;
let ana;
let caldinId;
let personalItemId;
let outraAdminToken;

test('plataforma cria empresa com modelo padrão e administrador', async () => {
  superToken = (await call('POST', '/api/login', null, { username: 'dono', password: 'superdono1' })).data.token;
  const created = await call('POST', '/api/platform/companies', superToken, {
    name: 'Caldin',
    slug: 'caldin',
    adminUsername: 'maria',
    adminName: 'Maria Gerente',
    adminPassword: 'maria123',
    useTemplate: true,
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  caldinId = created.data.id;

  const dup = await call('POST', '/api/platform/companies', superToken, {
    name: 'Outra', slug: 'caldin', adminUsername: 'x1', adminName: 'X', adminPassword: 'senha123',
  });
  assert.equal(dup.status, 409);

  const list = await call('GET', '/api/platform/companies', superToken);
  const caldin = list.data.companies.find((c) => c.slug === 'caldin');
  assert.equal(caldin.items, 191);
});

test('login com empresa: admin da Caldin entra; superadmin não usa checklist', async () => {
  const login = await call('POST', '/api/login', null, { company: 'caldin', username: 'maria', password: 'maria123' });
  assert.equal(login.status, 200);
  caldinAdmin = login.data.token;
  assert.equal(login.data.user.role, 'admin');

  const wrongCompany = await call('POST', '/api/login', null, { company: 'outra', username: 'maria', password: 'maria123' });
  assert.equal(wrongCompany.status, 401);

  const checklistAsSuper = await call('GET', '/api/checklist', superToken);
  assert.equal(checklistAsSuper.status, 403);
});

test('admin cria funcionários, item personalizado e controla permissões', async () => {
  const j = await call('POST', '/api/admin/users', caldinAdmin, {
    username: 'joao', name: 'João Cozinha', password: 'joao123', role: 'user', sectors: ['cozinha'], canBuy: true,
  });
  assert.equal(j.status, 201, JSON.stringify(j.data));
  const a = await call('POST', '/api/admin/users', caldinAdmin, {
    username: 'ana', name: 'Ana Recepção', password: 'ana12345', role: 'user', sectors: ['recepcao'], canBuy: false,
  });
  assert.equal(a.status, 201);

  const dupUser = await call('POST', '/api/admin/users', caldinAdmin, {
    username: 'joao', name: 'Outro', password: 'joao123', role: 'user', sectors: [],
  });
  assert.equal(dupUser.status, 409);

  const badUser = await call('POST', '/api/admin/users', caldinAdmin, {
    username: 'A B', name: 'x', password: 'joao123', role: 'user', sectors: [],
  });
  assert.equal(badUser.status, 400);

  const users = (await call('GET', '/api/admin/users', caldinAdmin)).data.users;
  joao = users.find((u) => u.username === 'joao').id;
  ana = users.find((u) => u.username === 'ana').id;

  // Item personalizado: só o João confere "Macarrão sobá seco" (mesmo estando no setor cozinha)
  const noDays = await call('POST', '/api/admin/items', caldinAdmin, {
    sector: 'cozinha', kind: 'estoque', name: 'Teste', group: 'x', days: [],
  });
  assert.equal(noDays.status, 400);

  const created = await call('POST', '/api/admin/items', caldinAdmin, {
    sector: 'cozinha', kind: 'estoque', name: 'Macarrão de teste (pessoal)', group: 'Gerais para produção',
    minimum: '2 pacotes', days: [0, 1, 2, 3, 4, 5, 6], assignedUserId: joao,
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  personalItemId = created.data.id;
});

test('funcionário vê só o próprio setor e os itens personalizados para ele', async () => {
  joao = (await call('POST', '/api/login', null, { company: 'caldin', username: 'joao', password: 'joao123' })).data.token;
  ana = (await call('POST', '/api/login', null, { company: 'caldin', username: 'ana', password: 'ana12345' })).data.token;
  assert.ok(joao && ana);

  const today = todayISO();
  const jc = (await call('GET', `/api/checklist?date=${today}`, joao)).data;
  const ac = (await call('GET', `/api/checklist?date=${today}`, ana)).data;

  assert.ok(jc.items.some((i) => i.id === personalItemId && i.personal));
  assert.ok(jc.items.every((i) => i.sector === 'cozinha'), 'João só vê cozinha');
  assert.ok(ac.items.every((i) => i.sector === 'recepcao'), 'Ana só vê recepção');
  assert.ok(!ac.items.some((i) => i.id === personalItemId), 'Ana não vê item personalizado do João');
  assert.ok(jc.items.some((i) => i.name === 'Ovo'));
  assert.ok(ac.items.some((i) => i.kind === 'tarefa'));
  assert.ok(jc.items.length > 0 && ac.items.length > 0);
});

test('marcar TEM / COMPRAR, validações e pedido de compras', async () => {
  const today = todayISO();
  const jc = (await call('GET', `/api/checklist?date=${today}`, joao)).data;
  const macarrao = jc.items.find((i) => i.id === personalItemId);

  const buy = await call('PUT', '/api/checks', joao, {
    itemId: personalItemId, date: today, status: 'comprar', qty: '2 pacotes', note: 'acabou',
  });
  assert.equal(buy.status, 200, JSON.stringify(buy.data));

  const ovo = jc.items.find((i) => i.name === 'Ovo');
  assert.equal((await call('PUT', '/api/checks', joao, { itemId: ovo.id, date: today, status: 'tem' })).status, 200);

  // Ana não pode marcar item da cozinha
  const forbidden = await call('PUT', '/api/checks', ana, { itemId: ovo.id, date: today, status: 'tem' });
  assert.equal(forbidden.status, 404);

  // Tarefa não gera compra
  const ac = (await call('GET', `/api/checklist?date=${today}`, ana)).data;
  const tarefa = ac.items.find((i) => i.kind === 'tarefa');
  const tarefaBuy = await call('PUT', '/api/checks', ana, { itemId: tarefa.id, date: today, status: 'comprar' });
  assert.equal(tarefaBuy.status, 400);
  const feito = await call('PUT', '/api/checks', ana, { itemId: tarefa.id, date: today, status: 'tem' });
  assert.equal(feito.status, 200);

  // Data inválida
  assert.equal((await call('PUT', '/api/checks', joao, { itemId: ovo.id, date: '2026-13-45', status: 'tem' })).status, 400);

  const after1 = (await call('GET', `/api/checklist?date=${today}`, joao)).data;
  assert.equal(after1.items.find((i) => i.id === personalItemId).status, 'comprar');
  assert.equal(after1.items.find((i) => i.id === personalItemId).qty, '2 pacotes');
  assert.ok(macarrao);

  const purchases = (await call('GET', '/api/purchases', ana)).data.purchases;
  const p = purchases.find((x) => x.itemId === personalItemId);
  assert.ok(p, 'pedido aparece para a recepção também');
  assert.equal(p.qty, '2 pacotes');
  assert.equal(p.requestedBy, 'João Cozinha');
  assert.ok(!purchases.some((x) => x.name === 'Ovo'));

  // Clicar de novo (mesmo status) limpa a marcação
  assert.equal((await call('PUT', '/api/checks', joao, { itemId: ovo.id, date: today, status: null })).status, 200);
  const cleared = (await call('GET', `/api/checklist?date=${today}`, joao)).data;
  assert.equal(cleared.items.find((i) => i.id === ovo.id).status, null);
});

test('baixa de compra: só quem pode, e some da lista depois', async () => {
  const purchases = (await call('GET', '/api/purchases', ana)).data.purchases;
  const p = purchases.find((x) => x.itemId === personalItemId);

  const denied = await call('POST', `/api/purchases/${p.checkId}`, ana, { bought: true });
  assert.equal(denied.status, 403);

  const done = await call('POST', `/api/purchases/${p.checkId}`, joao, { bought: true });
  assert.equal(done.status, 200);

  const after = (await call('GET', '/api/purchases', ana)).data.purchases;
  assert.ok(!after.some((x) => x.itemId === personalItemId));

  const today = todayISO();
  const jc = (await call('GET', `/api/checklist?date=${today}`, joao)).data;
  const item = jc.items.find((i) => i.id === personalItemId);
  assert.equal(item.bought, true);
});

test('logs registram as ações; funcionário não acessa registros', async () => {
  const logs = await call('GET', '/api/admin/logs?limit=500', caldinAdmin);
  assert.equal(logs.status, 200);
  const actions = logs.data.logs.map((l) => l.action);
  assert.ok(actions.includes('marcou'));
  assert.ok(actions.includes('comprou'));
  assert.ok(actions.includes('usuario_criado'));
  assert.ok(actions.includes('login'));
  assert.equal((await call('GET', '/api/admin/logs', joao)).status, 403);
  assert.equal((await call('GET', '/api/admin/items', ana)).status, 403);
});

test('itens: admin edita e desativa; usuário inativo não entra', async () => {
  const items = (await call('GET', '/api/admin/items', caldinAdmin)).data.items;
  const ovo = items.find((i) => i.name === 'Ovo');
  const edit = await call('PUT', `/api/admin/items/${ovo.id}`, caldinAdmin, {
    sector: 'cozinha', kind: 'estoque', name: 'Ovo', group: ovo.group, minimum: '30 unid', days: [0, 2, 4], active: true,
  });
  assert.equal(edit.status, 200);
  const updated = (await call('GET', '/api/admin/items', caldinAdmin)).data.items.find((i) => i.id === ovo.id);
  assert.equal(updated.minimum, '30 unid');
  assert.deepEqual(updated.days, [0, 2, 4]);

  const badSector = await call('PUT', `/api/admin/items/${ovo.id}`, caldinAdmin, {
    sector: 'financeiro', kind: 'estoque', name: 'Ovo', days: [0],
  });
  assert.equal(badSector.status, 400);

  const off = await call('PUT', `/api/admin/items/${ovo.id}`, caldinAdmin, {
    sector: 'cozinha', kind: 'estoque', name: 'Ovo', days: [0], active: false,
  });
  assert.equal(off.status, 200);

  const users = (await call('GET', '/api/admin/users', caldinAdmin)).data.users;
  const anaRow = users.find((u) => u.username === 'ana');
  const deact = await call('PUT', `/api/admin/users/${anaRow.id}`, caldinAdmin, {
    name: 'Ana Recepção', role: 'user', sectors: ['recepcao'], canBuy: false, active: false,
  });
  assert.equal(deact.status, 200);
  assert.equal((await call('POST', '/api/login', null, { company: 'caldin', username: 'ana', password: 'ana12345' })).status, 401);

  // admin não consegue desativar a si mesmo
  const me = (await call('GET', '/api/me', caldinAdmin)).data.user;
  const self = await call('PUT', `/api/admin/users/${me.id}`, caldinAdmin, {
    name: 'Maria Gerente', role: 'admin', sectors: [], canBuy: true, active: false,
  });
  assert.equal(self.status, 400);
});

test('isolamento entre empresas e troca de senha', async () => {
  await call('POST', '/api/platform/companies', superToken, {
    name: 'Padaria Teste', slug: 'padaria', adminUsername: 'dono', adminName: 'Dono', adminPassword: 'padaria1', useTemplate: false,
  });
  outraAdminToken = (await call('POST', '/api/login', null, { company: 'padaria', username: 'dono', password: 'padaria1' })).data.token;
  const pc = (await call('GET', `/api/checklist?date=${todayISO()}`, outraAdminToken)).data;
  assert.equal(pc.items.length, 0, 'empresa nova sem modelo começa vazia');
  const purchases = (await call('GET', '/api/purchases', outraAdminToken)).data.purchases;
  assert.equal(purchases.length, 0, 'compras não vazam entre empresas');

  const wrong = await call('POST', '/api/me/password', joao, { current: 'errada', new: 'novasenha1' });
  assert.equal(wrong.status, 400);
  const changed = await call('POST', '/api/me/password', joao, { current: 'joao123', new: 'novasenha1' });
  assert.equal(changed.status, 200);
  assert.equal((await call('POST', '/api/login', null, { company: 'caldin', username: 'joao', password: 'joao123' })).status, 401);
  assert.equal((await call('POST', '/api/login', null, { company: 'caldin', username: 'joao', password: 'novasenha1' })).status, 200);
});

test('logout invalida a sessão; API protegida sem token', async () => {
  const login = await call('POST', '/api/login', null, { company: 'caldin', username: 'maria', password: 'maria123' });
  const token = login.data.token;
  assert.equal((await call('GET', '/api/me', token)).status, 200);
  assert.equal((await call('POST', '/api/logout', token, {})).status, 200);
  assert.equal((await call('GET', '/api/me', token)).status, 401);
  assert.equal((await call('GET', '/api/checklist', null)).status, 401);
});

test('superadmin redefine senha de admin de empresa', async () => {
  const r = await call('POST', `/api/platform/companies/${caldinId}/reset-password`, superToken, {
    username: 'maria', password: 'nova-maria1',
  });
  assert.equal(r.status, 200);
  assert.equal((await call('POST', '/api/login', null, { company: 'caldin', username: 'maria', password: 'nova-maria1' })).status, 200);
});
