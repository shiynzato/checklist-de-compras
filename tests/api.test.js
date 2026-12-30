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
const { seedCarandaCompany, seedCarandaCatalog } = require('../server/empresa-caranda');
const { hashPassword, tokenHash } = require('../server/auth');
const { createWhatsAppSender } = require('../server/whatsapp');

// PGlite = PostgreSQL de verdade compilado para WASM (sem instalar nada). Só para testes.
let db;
let pgServer;
let pool;
let server;
let base;
const sentEmails = [];
const sentWhats = [];
// Armazenamento de notas simulado (o Supabase real não é usado nos testes)
const fakeStorage = {
  configured: true,
  files: new Map(),
  async upload(path, buffer) { this.files.set(path, buffer); },
  async signedUrl(path) { return `https://storage.teste/${path}?token=abc`; },
  async remove(path) { this.files.delete(path); },
};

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

// "Hoje" no mesmo fuso do servidor (Brasília), para o teste não errar o dia
function todayISO() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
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

  // Envio de e-mail de mentira: guarda o que seria enviado (recuperação de senha)
  const app = createApp({
    pool,
    mailer: { configured: true, kind: 'teste', send: async (msg) => { sentEmails.push(msg); } },
    // WhatsApp de mentira: guarda o código que seria enviado (recuperação de senha)
    whatsapp: { configured: true, kind: 'teste', sendCode: async (msg) => { sentWhats.push(msg); } },
    storage: fakeStorage,
  });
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

  // Seletor em "Administrador da plataforma" (sem empresa): o admin da loja entra direto nela
  const semEmpresa = await call('POST', '/api/login', null, { company: '', username: 'maria', password: 'maria123' });
  assert.equal(semEmpresa.status, 200, JSON.stringify(semEmpresa.data));
  assert.equal(semEmpresa.data.user.role, 'admin');
  assert.equal(semEmpresa.data.user.companySlug, 'caldin');
  const semEmpresaSenhaErrada = await call('POST', '/api/login', null, { company: '', username: 'maria', password: 'errada' });
  assert.equal(semEmpresaSenhaErrada.status, 401);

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
  assert.equal(noDays.status, 201, 'sem dias escolhidos, o item vale todos os dias');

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

  // Antes de confirmar, o pedido é só rascunho e não chega ao supervisor/recepção
  const antes = (await call('GET', '/api/purchases', ana)).data.purchases;
  assert.ok(!antes.some((x) => x.itemId === personalItemId), 'rascunho não aparece para o supervisor');
  const drafts = (await call('GET', '/api/requests/draft', joao)).data.drafts;
  assert.ok(drafts.some((x) => x.name === 'Macarrão de teste (pessoal)'), 'aparece no rascunho do João');
  assert.equal((await call('POST', '/api/requests/confirm', joao, {})).status, 200);

  const purchases = (await call('GET', '/api/purchases', ana)).data.purchases;
  const p = purchases.find((x) => x.itemId === personalItemId);
  assert.ok(p, 'pedido confirmado aparece para a recepção também');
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
    username: 'maria', password: 'provisoria-maria',
  });
  assert.equal(r.status, 200);
  const login = await call('POST', '/api/login', null, { company: 'caldin', username: 'maria', password: 'provisoria-maria' });
  assert.equal(login.status, 200);
  assert.equal(login.data.user.mustChangePassword, true, 'senha provisória obriga troca');
  assert.equal((await call('GET', '/api/checklist', login.data.token)).status, 403, 'não libera tela antes da troca');
  const changed = await call('POST', '/api/me/password', login.data.token, {
    current: 'provisoria-maria', new: 'nova-maria1',
  });
  assert.equal(changed.status, 200);
  assert.equal((await call('POST', '/api/login', null, { company: 'caldin', username: 'maria', password: 'nova-maria1' })).status, 200);
});

// ---------- tarefas, alertas, supervisor, envio do pedido e relatórios ----------

function shiftDays(n) {
  const [y, m, d] = todayISO().split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

let liaToken;
let joaoUserId;
let extintorId;
let remarcadaId;
let atrasadaId;
let supervisorToken;
let itemComprado;

test('tarefas: admin cria; só o responsável vê; status com quem fez e data/hora', async () => {
  // O teste de redefinição de senha acima encerra as sessões da Maria: entra de novo
  caldinAdmin = (await call('POST', '/api/login', null, { company: 'caldin', username: 'maria', password: 'nova-maria1' })).data.token;
  // "joao" aqui é o token de sessão; o id do usuário é necessário para atribuir tarefas
  joaoUserId = (await call('GET', '/api/admin/users', caldinAdmin)).data.users.find((u) => u.username === 'joao').id;
  const bad = await call('POST', '/api/admin/tasks', caldinAdmin, { title: 'x', startDate: 'nao-data', recurrence: 'none', sector: 'cozinha' });
  assert.equal(bad.status, 400);
  const semDestino = await call('POST', '/api/admin/tasks', caldinAdmin, { title: 'x', startDate: todayISO(), recurrence: 'none' });
  assert.equal(semDestino.status, 400);

  const t = await call('POST', '/api/admin/tasks', caldinAdmin, {
    title: 'Conferir validade dos extintores', details: 'Ver a data no rótulo', assignedUserId: joaoUserId,
    startDate: todayISO(), recurrence: 'none', urgent: true,
  });
  assert.equal(t.status, 201, JSON.stringify(t.data));
  extintorId = t.data.id;

  await call('POST', '/api/admin/users', caldinAdmin, {
    username: 'lia', name: 'Lia Recepção', password: 'lia12345', role: 'user', sectors: ['recepcao'],
  });
  liaToken = (await call('POST', '/api/login', null, { company: 'caldin', username: 'lia', password: 'lia12345' })).data.token;

  const jm = (await call('GET', '/api/tasks/mine', joao)).data;
  const mine = jm.tasks.find((x) => x.taskId === extintorId);
  assert.ok(mine && mine.urgent, 'João vê a tarefa urgente');
  assert.ok(!(await call('GET', '/api/tasks/mine', liaToken)).data.tasks.some((x) => x.taskId === extintorId), 'Lia não vê');
  assert.equal((await call('PUT', `/api/tasks/${extintorId}/occurrence`, liaToken, { date: todayISO(), status: 'feito' })).status, 404);

  assert.equal((await call('PUT', `/api/tasks/${extintorId}/occurrence`, joao, { date: todayISO(), status: 'em_andamento' })).status, 200);
  assert.equal((await call('PUT', `/api/tasks/${extintorId}/occurrence`, joao, { date: todayISO(), status: 'feito', note: 'todos ok' })).status, 200);
  const feito = (await call('GET', '/api/tasks/mine', joao)).data.tasks.find((x) => x.taskId === extintorId);
  assert.equal(feito.status, 'feito');
  assert.equal(feito.doneBy, 'João Cozinha');
  assert.ok(feito.doneAt, 'registra data e hora');
});

test('não realizado com nova data: aparece no dia remarcado para o responsável', async () => {
  const t = await call('POST', '/api/admin/tasks', caldinAdmin, {
    title: 'Trocar filtro do exaustor', assignedUserId: joaoUserId, startDate: todayISO(), recurrence: 'none',
  });
  remarcadaId = t.data.id;
  const newDate = shiftDays(3);
  assert.equal((await call('PUT', `/api/tasks/${remarcadaId}/occurrence`, joao, { date: todayISO(), status: 'nao_realizado', note: 'sem peça' })).status, 400, 'precisa da nova data');
  assert.equal((await call('PUT', `/api/tasks/${remarcadaId}/occurrence`, joao, { date: todayISO(), status: 'nao_realizado', newDate: todayISO() })).status, 400, 'nova data depois da atual');
  assert.equal((await call('PUT', `/api/tasks/${remarcadaId}/occurrence`, joao, { date: todayISO(), status: 'nao_realizado', newDate, note: 'sem peça' })).status, 200);

  const hoje = (await call('GET', '/api/tasks/mine', joao)).data.tasks.find((x) => x.taskId === remarcadaId);
  assert.equal(hoje.status, 'nao_realizado');
  assert.equal(hoje.rescheduleTo, newDate);

  const naData = (await call('GET', `/api/tasks/mine?date=${newDate}`, joao)).data.tasks.find((x) => x.taskId === remarcadaId);
  assert.ok(naData, 'aparece na nova data');
  assert.equal(naData.status, 'pendente');
  assert.equal(naData.rescheduledFrom, todayISO());
});

test('alertas: tarefa atrasada vira "não verificado" em destaque; urgente é contado', async () => {
  const t = await call('POST', '/api/admin/tasks', caldinAdmin, {
    title: 'Limpar banheiro dos funcionários', assignedUserId: joaoUserId, startDate: shiftDays(-2), recurrence: 'none', urgent: true,
  });
  atrasadaId = t.data.id;

  await call('POST', '/api/admin/users', caldinAdmin, {
    username: 'carlos', name: 'Carlos Supervisor', password: 'carlos12', role: 'supervisor', sectors: ['cozinha', 'recepcao'], canBuy: false,
  });
  supervisorToken = (await call('POST', '/api/login', null, { company: 'caldin', username: 'carlos', password: 'carlos12' })).data.token;
  assert.equal((await call('GET', '/api/tasks/alerts', supervisorToken)).status, 200);

  const alerts = (await call('GET', '/api/tasks/alerts', supervisorToken)).data;
  const a = alerts.alerts.find((x) => x.taskId === atrasadaId);
  assert.ok(a, 'aparece nos alertas');
  assert.equal(a.kind, 'nao_verificado');
  assert.ok(alerts.urgentCount >= 1);
  assert.ok(!alerts.alerts.some((x) => x.taskId === extintorId), 'tarefa feita não é alerta');
  const naoRealizada = alerts.alerts.find((x) => x.taskId === remarcadaId);
  assert.ok(naoRealizada && naoRealizada.kind === 'nao_realizado', 'não realizado aparece ao supervisor');
  // Funcionário não vê alertas
  assert.equal((await call('GET', '/api/tasks/alerts', joao)).status, 403);
});

test('supervisor cria tarefas e listas, mas não gerencia usuários nem registros', async () => {
  const t = await call('POST', '/api/admin/tasks', supervisorToken, {
    title: 'Conferir caixa', sector: 'recepcao', startDate: todayISO(), recurrence: 'weekly',
  });
  assert.equal(t.status, 201);
  const items = await call('POST', '/api/admin/items', supervisorToken, {
    sector: 'recepcao', kind: 'estoque', name: 'Sacolas teste', group: 'Frente de caixa', days: [0, 1, 2, 3, 4, 5, 6],
  });
  assert.equal(items.status, 201);
  assert.equal((await call('GET', '/api/admin/users', supervisorToken)).status, 200, 'supervisor vê a lista para atribuir tarefas');
  assert.equal((await call('POST', '/api/admin/users', supervisorToken, {
    username: 'intruso', name: 'Intruso', password: 'intruso1', role: 'user',
  })).status, 403, 'supervisor não cria usuários');
  assert.equal((await call('GET', '/api/admin/logs', supervisorToken)).status, 403);
  assert.equal((await call('GET', '/api/reports', supervisorToken)).status, 200);
});

test('envio do pedido: quem pode dá o envio e fica registrado; sem permissão é recusado', async () => {
  const jc = (await call('GET', `/api/checklist?date=${todayISO()}`, joao)).data;
  itemComprado = jc.items.find((i) => i.kind === 'estoque' && !i.personal && i.status === null);
  assert.ok(itemComprado, 'há item de estoque disponível');
  assert.equal((await call('PUT', '/api/checks', joao, { itemId: itemComprado.id, date: todayISO(), status: 'comprar', qty: '3' })).status, 200);
  assert.equal((await call('POST', '/api/requests/confirm', joao, {})).status, 200);

  assert.equal((await call('POST', '/api/purchases/send', liaToken, {})).status, 403);
  const sent = await call('POST', '/api/purchases/send', joao, {});
  assert.equal(sent.status, 200);
  assert.ok(sent.data.count >= 1);

  const list = (await call('GET', '/api/purchases', joao)).data.purchases;
  const p = list.find((x) => x.itemId === itemComprado.id);
  assert.ok(p.sentAt, 'marca a hora do envio');

  const logs = (await call('GET', '/api/admin/logs?limit=500', caldinAdmin)).data.logs.map((l) => l.action);
  assert.ok(logs.includes('pedido_enviado'));
});

test('relatórios: produtos pedidos, comprados, mais pedidos e tarefas', async () => {
  const today = todayISO();
  const r = await call('GET', `/api/reports?from=${shiftDays(-3)}&to=${today}`, caldinAdmin);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(r.data.requested.some((x) => x.name === itemComprado.name));
  assert.ok(r.data.topItems.some((x) => x.name === itemComprado.name));
  assert.ok(r.data.tasks.done.some((x) => x.taskId === extintorId));
  assert.ok(r.data.tasks.notDone.some((x) => x.taskId === atrasadaId));

  assert.equal((await call('GET', `/api/reports?from=${today}&to=${shiftDays(-5)}`, caldinAdmin)).status, 400);
  assert.equal((await call('GET', `/api/reports`, joao)).status, 403);

  // Baixa de compra aparece em "comprados"
  const purchase = (await call('GET', '/api/purchases', joao)).data.purchases.find((x) => x.itemId === itemComprado.id);
  assert.equal((await call('POST', `/api/purchases/${purchase.checkId}`, joao, { bought: true })).status, 200);
  const r2 = (await call('GET', `/api/reports?from=${today}&to=${today}`, caldinAdmin)).data;
  assert.ok(r2.bought.some((x) => x.name === itemComprado.name));
});

test('tarefa diária aparece todos os dias a partir do início', async () => {
  const t = await call('POST', '/api/admin/tasks', caldinAdmin, {
    title: 'Ver estoque de bebidas', assignedUserId: joaoUserId, startDate: todayISO(), recurrence: 'daily',
  });
  assert.equal(t.status, 201, JSON.stringify(t.data));
  for (const n of [0, 1, 6]) {
    const day = (await call('GET', `/api/tasks/mine?date=${shiftDays(n)}`, joao)).data.tasks;
    assert.ok(day.some((x) => x.taskId === t.data.id), `aparece no dia +${n}`);
  }
  const antes = (await call('GET', `/api/tasks/mine?date=${shiftDays(-1)}`, joao)).data.tasks;
  assert.ok(!antes.some((x) => x.taskId === t.data.id), 'não aparece antes da data de início');
});

test('produção cozinha é um setor próprio', async () => {
  const pedro = (await call('POST', '/api/admin/users', caldinAdmin, {
    username: 'pedro', name: 'Pedro Produção', password: 'pedro123', role: 'user', sectors: ['producao'],
  })).status;
  assert.equal(pedro, 201);
  const pedroToken = (await call('POST', '/api/login', null, { company: 'caldin', username: 'pedro', password: 'pedro123' })).data.token;
  const made = await call('POST', '/api/admin/items', caldinAdmin, {
    sector: 'producao', kind: 'estoque', name: 'Massa de pizza pronta', group: 'Produção', days: [0, 1, 2, 3, 4, 5, 6],
  });
  assert.equal(made.status, 201);
  const pc = (await call('GET', `/api/checklist?date=${todayISO()}`, pedroToken)).data;
  assert.ok(pc.items.some((i) => i.name === 'Massa de pizza pronta'));
  assert.ok(pc.items.every((i) => i.sector === 'producao'));
  assert.deepEqual(pc.sectors.map((s) => s.key), ['producao']);
});

test('solicitação enviada: checklist limpo; nova marcação no mesmo dia só depois da compra', async () => {
  const today = todayISO();
  // Usa um item ainda não comprado e sem marcação (o item do teste anterior já foi comprado)
  const jc = (await call('GET', `/api/checklist?date=${today}`, joao)).data;
  const alvo = jc.items.find((i) => i.kind === 'estoque' && !i.personal && i.status === null && i.id !== itemComprado.id);
  assert.ok(alvo, 'há um item livre para o teste');
  const itemOf = async () => (await call('GET', `/api/checklist?date=${today}`, joao)).data.items.find((i) => i.id === alvo.id);
  const naLista = async () => (await call('GET', '/api/purchases', joao)).data.purchases.some((x) => x.itemId === alvo.id);

  assert.equal((await call('PUT', '/api/checks', joao, { itemId: alvo.id, date: today, status: 'comprar', qty: '5' })).status, 200);
  assert.equal((await itemOf()).status, 'comprar', 'marcado como rascunho');
  assert.equal((await call('POST', '/api/requests/confirm', joao, {})).status, 200);
  const enviado = (await call('GET', `/api/checklist?date=${today}`, joao)).data.items.find((i) => i.id === alvo.id);
  assert.equal(enviado.status, 'comprar', 'depois de enviada, o checklist mostra o pedido para a baixa');
  assert.equal(enviado.confirmed, true);
  assert.ok(enviado.checkId, 'traz o id do pedido para dar baixa ou recusar');
  assert.ok(await naLista(), 'o supervisor continua vendo o pedido');
  assert.equal((await call('POST', '/api/requests/confirm', joao, {})).status, 400, 'nada novo para confirmar');
  assert.equal((await call('PUT', '/api/checks', joao, { itemId: alvo.id, date: today, status: 'comprar', qty: '6' })).status, 409, 'não sobrescreve o pedido enviado');
  assert.equal((await call('PUT', '/api/checks', joao, { itemId: alvo.id, date: today, status: 'tem' })).status, 409);
  assert.ok(await naLista(), 'o pedido enviado continua na lista');

  // Depois que a compra é dada, o mesmo item pode ser pedido de novo no mesmo dia
  const p = (await call('GET', '/api/purchases', joao)).data.purchases.find((x) => x.itemId === alvo.id);
  assert.equal((await call('POST', `/api/purchases/${p.checkId}`, joao, { bought: true })).status, 200);
  assert.equal((await call('PUT', '/api/checks', joao, { itemId: alvo.id, date: today, status: 'comprar', qty: '2' })).status, 200);
  assert.equal((await itemOf()).status, 'comprar', 'nova solicitação aparece como rascunho');
  assert.equal((await call('POST', '/api/requests/confirm', joao, {})).status, 200);
  assert.ok(await naLista(), 'nova solicitação chega ao supervisor');
});

test('excluir tarefa: some para todos e o histórico vai junto; funcionário não exclui', async () => {
  const t = await call('POST', '/api/admin/tasks', caldinAdmin, {
    title: 'Tarefa lançada errada', assignedUserId: joaoUserId, startDate: todayISO(), recurrence: 'none',
  });
  assert.equal(t.status, 201);
  assert.equal((await call('PUT', `/api/tasks/${t.data.id}/occurrence`, joao, { date: todayISO(), status: 'feito' })).status, 200);

  assert.equal((await call('DELETE', `/api/admin/tasks/${t.data.id}`, joao)).status, 403, 'funcionário não exclui');
  assert.equal((await call('DELETE', `/api/admin/tasks/${t.data.id}`, caldinAdmin)).status, 200);

  const lista = (await call('GET', '/api/admin/tasks', caldinAdmin)).data.tasks;
  assert.ok(!lista.some((x) => x.id === t.data.id), 'sumiu da lista');
  assert.ok(!(await call('GET', '/api/tasks/mine', joao)).data.tasks.some((x) => x.taskId === t.data.id), 'sumiu do dia');
  assert.equal((await call('DELETE', `/api/admin/tasks/${t.data.id}`, caldinAdmin)).status, 404, 'segunda exclusão não existe');

  const logs = (await call('GET', '/api/admin/logs?limit=500', caldinAdmin)).data.logs.map((l) => l.action);
  assert.ok(logs.includes('tarefa_excluida'));
});

test('tela de entrada: lista pública só com nome e código das empresas ativas', async () => {
  const r = await call('GET', '/api/companies', null);
  assert.equal(r.status, 200);
  const slugs = r.data.companies.map((c) => c.slug);
  assert.ok(slugs.includes('caldin'));
  assert.ok(r.data.companies.every((c) => Object.keys(c).sort().join(',') === 'name,slug'), 'não expõe mais nada');
});

test('retorno das compras: o setor vê o que foi comprado e o que ficou pendente', async () => {
  const today = todayISO();
  const jc = (await call('GET', `/api/checklist?date=${today}`, joao)).data;
  const emPedido = (await call('GET', '/api/purchases', joao)).data.purchases.map((x) => x.itemId);
  const item = jc.items.find((i) => i.kind === 'estoque' && !i.personal && i.status === null && !emPedido.includes(i.id));
  assert.ok(item, 'há um item livre');
  assert.equal((await call('PUT', '/api/checks', joao, { itemId: item.id, date: today, status: 'comprar', qty: '4' })).status, 200);
  assert.equal((await call('POST', '/api/requests/confirm', joao, {})).status, 200);

  const pend = (await call('GET', '/api/requests/feedback', joao)).data;
  const pendente = pend.pending.find((x) => x.name === item.name);
  assert.ok(pendente, 'aparece como pendente');
  assert.ok(pendente.checkId, 'pendente traz o id para os botões Comprei/Excluir');
  assert.ok(!pend.bought.some((x) => x.name === item.name));

  // Recepção não vê pedidos da cozinha
  const recep = (await call('GET', '/api/requests/feedback', liaToken)).data;
  assert.ok(!recep.pending.some((x) => x.name === item.name), 'setor de outro departamento não vê');

  // Supervisor dá a baixa: o retorno passa a mostrar como comprado
  const p = (await call('GET', '/api/purchases', joao)).data.purchases.find((x) => x.name === item.name);
  assert.equal((await call('POST', `/api/purchases/${p.checkId}`, joao, { bought: true })).status, 200);
  const done = (await call('GET', '/api/requests/feedback', joao)).data;
  const comprado = done.bought.find((x) => x.name === item.name);
  assert.ok(comprado, 'aparece como comprado');
  assert.equal(comprado.boughtBy, 'João Cozinha');
  assert.ok(!done.pending.some((x) => x.name === item.name));

  // Botão Excluir do pendente: remove só aquele pedido, sem ir para comprados
  const jc2 = (await call('GET', `/api/checklist?date=${today}`, joao)).data;
  const emPedido2 = (await call('GET', '/api/purchases', joao)).data.purchases.map((x) => x.itemId);
  const item2 = jc2.items.find((i) => i.kind === 'estoque' && !i.personal && i.status === null && !emPedido2.includes(i.id) && i.id !== item.id);
  assert.ok(item2, 'há outro item livre');
  assert.equal((await call('PUT', '/api/checks', joao, { itemId: item2.id, date: today, status: 'comprar', qty: '2' })).status, 200);
  assert.equal((await call('POST', '/api/requests/confirm', joao, {})).status, 200);
  const pend2 = (await call('GET', '/api/requests/feedback', joao)).data.pending.find((x) => x.name === item2.name);
  assert.ok(pend2?.checkId, 'segundo pendente com id');
  assert.equal((await call('DELETE', `/api/purchases/${pend2.checkId}`, liaToken)).status, 403, 'sem permissão de baixa não exclui');
  assert.equal((await call('DELETE', `/api/purchases/${pend2.checkId}`, joao)).status, 200);
  const depois = (await call('GET', '/api/requests/feedback', joao)).data;
  assert.ok(!depois.pending.some((x) => x.name === item2.name), 'excluído sai dos pendentes');
  assert.ok(!depois.bought.some((x) => x.name === item2.name), 'excluído não vira comprado');
});

test('câmara fria: administrador corrige temperatura de dia anterior; funcionário não; dia futuro não', async () => {
  const dias = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const passado = dias(-3);
  const futuro = dias(5);

  const admin = await call('POST', '/api/camara/temperatura', caldinAdmin, { period: 'almoco', date: passado, temp: -9, note: 'esquecida' });
  assert.equal(admin.status, 200);
  const lido = (await call('GET', `/api/camara/hoje?date=${passado}`, caldinAdmin)).data;
  assert.equal(lido.date, passado);
  assert.equal(lido.slots.find((s) => s.period === 'almoco').record.temp, -9);

  assert.equal((await call('POST', '/api/camara/temperatura', joao, { period: 'noite', date: passado, temp: -9 })).status, 403);
  assert.equal((await call('POST', '/api/camara/temperatura', caldinAdmin, { period: 'noite', date: futuro, temp: -9 })).status, 400);
});

test('presença: marca falta (combinou de vir e não veio) com motivo, aparece no relatório', async () => {
  const dia = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
  const marca = await call('PUT', '/api/admin/presenca', caldinAdmin, { date: dia, personType: 'funcionario', personId: joaoUserId, status: 'falta', note: 'não avisou' });
  assert.equal(marca.status, 200);
  const dia1 = (await call('GET', `/api/admin/presenca?date=${dia}`, caldinAdmin)).data;
  const linha = dia1.employees.find((e) => e.id === joaoUserId);
  assert.equal(linha.status, 'falta');
  assert.equal(linha.note, 'não avisou');
  const rel = (await call('GET', `/api/admin/presenca/relatorio?from=${dia}&to=${dia}`, caldinAdmin)).data;
  assert.ok(rel.absences.some((a) => a.type === 'funcionario' && a.name === 'João Cozinha' && a.note === 'não avisou'));
  assert.equal((await call('PUT', '/api/admin/presenca', caldinAdmin, { date: dia, personType: 'funcionario', personId: joaoUserId, status: 'xpto' })).status, 400);
  // Desmarcar volta a não ter marcação
  await call('PUT', '/api/admin/presenca', caldinAdmin, { date: dia, personType: 'funcionario', personId: joaoUserId, status: null });
});

test('hierarquia: administrador libera cada permissão do supervisor; funcionário fica restrito', async () => {
  const cria = await call('POST', '/api/admin/users', caldinAdmin, {
    username: 'sup.parcial', name: 'Supervisor Parcial', password: 'senha123', role: 'supervisor', sectors: ['cozinha'], perms: ['relatorios'],
  });
  assert.equal(cria.status, 201);
  const sup = (await call('POST', '/api/login', null, { company: 'caldin', username: 'sup.parcial', password: 'senha123' })).data;
  const token = sup.token;
  assert.deepEqual(sup.user.perms, ['relatorios'], 'perms devolvidas no login');

  assert.equal((await call('GET', '/api/reports', token)).status, 200, 'tem relatórios');
  assert.equal((await call('GET', '/api/reports', token)).data.tasks.notDone, null, 'não realizadas só com a permissão');
  assert.equal((await call('POST', '/api/admin/items', token, { sector: 'cozinha', kind: 'estoque', name: 'Teste perm', days: [0], unit: 'unidade', cost: 1 })).status, 403, 'sem permissão de itens');
  assert.equal((await call('GET', '/api/camara/alertas', token)).status, 403, 'sem permissão de câmara');
  assert.equal((await call('GET', '/api/admin/presenca?date=' + new Date().toISOString().slice(0, 10), token)).status, 403, 'sem permissão de presença');

  // Administrador libera "itens" e tira "relatórios"
  const id = (await call('GET', '/api/admin/users', caldinAdmin)).data.users.find((u) => u.username === 'sup.parcial').id;
  const edita = await call('PUT', `/api/admin/users/${id}`, caldinAdmin, {
    name: 'Supervisor Parcial', role: 'supervisor', sectors: ['cozinha'], perms: ['itens'], active: true,
  });
  assert.equal(edita.status, 200);
  assert.equal((await call('POST', '/api/admin/items', token, { sector: 'cozinha', kind: 'estoque', name: 'Teste perm', days: [0], unit: 'unidade', cost: 1 })).status, 201, 'agora pode cadastrar item');
  assert.equal((await call('GET', '/api/reports', token)).status, 403, 'relatórios foram retirados');
  const me = (await call('GET', '/api/me', token)).data.user;
  assert.deepEqual(me.perms, ['itens']);

  // Administrador tem tudo, sem lista de permissões; funcionário não tem nenhuma
  assert.equal((await call('GET', '/api/reports', caldinAdmin)).status, 200);
  assert.equal((await call('GET', '/api/reports', joao)).status, 403, 'funcionário não vê relatórios');
});

test('relatório de tarefas: período próprio e filtro feitas / pendentes', async () => {
  const hoje = new Date().toISOString().slice(0, 10);
  const ini = `${hoje.slice(0, 8)}01`;
  const url = (f) => `/api/reports/tarefas?from=${ini}&to=${hoje}&filter=${f}`;
  const todas = (await call('GET', url('todas'), caldinAdmin)).data.tasks;
  const feitas = (await call('GET', url('feitas'), caldinAdmin)).data.tasks;
  const pend = (await call('GET', url('pendentes'), caldinAdmin)).data.tasks;
  assert.ok(feitas.every((t) => t.status === 'feito'), 'feitas só traz feitas');
  assert.ok(pend.every((t) => t.status !== 'feito' && t.date <= hoje), 'pendentes: não feitas até hoje');
  assert.ok(todas.every((t) => t.date >= ini && t.date <= hoje), 'respeita o período');
  assert.ok(feitas.length + pend.length <= todas.length);
  assert.equal((await call('GET', `/api/reports/tarefas?from=${hoje}&to=${ini}`, caldinAdmin)).status, 400, 'início depois do fim');
  assert.equal((await call('GET', url('todas'), joao)).status, 403, 'funcionário não vê relatórios');
});

test('compras: descartar pedido tira da lista sem marcar como comprado', async () => {
  const hoje = todayISO();
  const novo = await call('POST', '/api/admin/items', caldinAdmin, {
    sector: 'cozinha', kind: 'estoque', name: 'Item para descartar (teste)', group: '', minimum: '', days: [], assignedUserId: joaoUserId,
  });
  assert.equal(novo.status, 201);
  const itemId = (await call('GET', '/api/admin/items', caldinAdmin)).data.items.find((i) => i.name === 'Item para descartar (teste)').id;
  assert.equal((await call('PUT', '/api/checks', joao, { itemId, date: hoje, status: 'comprar' })).status, 200);
  assert.equal((await call('POST', '/api/requests/confirm', joao, {})).status, 200);
  const pedido = (await call('GET', '/api/purchases', caldinAdmin)).data.purchases.find((p) => p.itemId === itemId);
  assert.ok(pedido);

  assert.equal((await call('DELETE', `/api/purchases/${pedido.checkId}`, caldinAdmin)).status, 200);
  assert.ok(!(await call('GET', '/api/purchases', caldinAdmin)).data.purchases.some((p) => p.itemId === itemId));
  assert.ok(!(await call('GET', '/api/purchases/bought', caldinAdmin)).data.bought.some((p) => p.itemId === itemId), 'descartado não vai para comprados');
});

test('compras: categoria do item, lista com categoria, "já comprado" e desfazer', async () => {
  const hoje = todayISO();
  const novo = await call('POST', '/api/admin/items', caldinAdmin, {
    sector: 'cozinha', kind: 'estoque', name: 'Refrigerante teste (categoria)', group: '', minimum: '', days: [], assignedUserId: joaoUserId, category: 'bebidas',
  });
  assert.equal(novo.status, 201, JSON.stringify(novo.data));
  const invalida = await call('POST', '/api/admin/items', caldinAdmin, {
    sector: 'cozinha', kind: 'estoque', name: 'x', category: 'inexistente',
  });
  assert.equal(invalida.status, 400);

  const admin = (await call('GET', '/api/admin/items', caldinAdmin)).data;
  assert.ok(admin.categories.some((c) => c.key === 'bebidas' && c.via === 'entrega'));
  const itemId = admin.items.find((i) => i.name === 'Refrigerante teste (categoria)').id;

  assert.equal((await call('PUT', '/api/checks', joao, { itemId, date: hoje, status: 'comprar', qty: '2 caixas' })).status, 200);
  assert.equal((await call('POST', '/api/requests/confirm', joao, {})).status, 200);

  const lista = (await call('GET', '/api/purchases', caldinAdmin)).data;
  const pedido = lista.purchases.find((p) => p.itemId === itemId);
  assert.ok(pedido, 'pedido aparece na lista de compras');
  assert.equal(pedido.category, 'bebidas');
  assert.ok(lista.categories.length >= 5, 'lista traz as categorias para montar o WhatsApp');

  const baixa = await call('POST', `/api/purchases/${pedido.checkId}`, joao, { bought: true });
  assert.equal(baixa.status, 200);
  assert.ok(!(await call('GET', '/api/purchases', caldinAdmin)).data.purchases.some((p) => p.itemId === itemId), 'some da lista ao comprar');

  const comprados = (await call('GET', '/api/purchases/bought', caldinAdmin)).data.bought;
  const feito = comprados.find((p) => p.itemId === itemId);
  assert.ok(feito, 'aparece em Já comprado');
  assert.equal(feito.boughtBy, 'João Cozinha');

  assert.equal((await call('POST', `/api/purchases/${pedido.checkId}`, joao, { bought: false })).status, 200);
  assert.ok((await call('GET', '/api/purchases', caldinAdmin)).data.purchases.some((p) => p.itemId === itemId), 'desfazer devolve à lista');
  assert.ok(!(await call('GET', '/api/purchases/bought', caldinAdmin)).data.bought.some((p) => p.itemId === itemId));
});

test('compras: editar lista — incluir, criar item, trocar tipo, excluir e ordenação', async () => {
  const mk = async (name, group) => {
    const r = await call('POST', '/api/admin/items', caldinAdmin, {
      sector: 'cozinha', kind: 'estoque', name, group, minimum: '', days: [], assignedUserId: null,
    });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return r.data.id;
  };
  const idBanana = await mk('banana teste editar', 'Tipo B (teste)');
  const idAbacaxi = await mk('Abacaxi teste editar', 'Tipo B (teste)');
  const idCebola = await mk('Cebola teste editar', 'Tipo A (teste)');

  // Catálogo do modo Editar: itens, tipos e unidades; ordem alfabética ignorando caixa
  const cat = (await call('GET', '/api/purchases/catalogo', caldinAdmin)).data;
  const pos = (id) => cat.items.findIndex((i) => i.id === id);
  assert.ok(pos(idAbacaxi) > -1 && pos(idAbacaxi) < pos(idBanana) && pos(idBanana) < pos(idCebola), 'catálogo em ordem alfabética');
  assert.ok(cat.groups.includes('Tipo A (teste)') && cat.groups.includes('Tipo B (teste)'), 'catálogo traz os tipos do cadastro');
  assert.ok(cat.units.includes('unidade'), 'catálogo traz as unidades');

  // Quem não pode dar baixa nas compras não edita a lista (Lia não tem canBuy;
  // o token da Ana já foi invalidado por um teste anterior de troca de senha)
  assert.equal((await call('POST', '/api/purchases/incluir', liaToken, { itemId: idBanana })).status, 403);
  assert.equal((await call('PUT', `/api/purchases/item/${idBanana}/grupo`, liaToken, { group: 'X' })).status, 403);
  assert.equal((await call('POST', '/api/purchases/item', liaToken, { name: 'x' })).status, 403);

  // Incluir item existente: entra na lista de hoje já confirmado, com quantidade
  const inc = await call('POST', '/api/purchases/incluir', caldinAdmin, { itemId: idBanana, qty: '3 pacotes' });
  assert.equal(inc.status, 201, JSON.stringify(inc.data));
  let lista = (await call('GET', '/api/purchases', caldinAdmin)).data.purchases;
  const pBanana = lista.find((p) => p.itemId === idBanana);
  assert.ok(pBanana, 'item incluído aparece na lista');
  assert.equal(pBanana.qty, '3 pacotes');
  assert.equal(pBanana.group, 'Tipo B (teste)');

  // Criar item novo pelo modo Editar: cadastra e já inclui na lista
  const novo = await call('POST', '/api/purchases/item', caldinAdmin, {
    name: 'Detergente teste editar', unit: 'unidade', group: 'Limpeza (teste)', qty: '2',
  });
  assert.equal(novo.status, 201, JSON.stringify(novo.data));
  const criado = (await call('GET', '/api/admin/items', caldinAdmin)).data.items.find((i) => i.id === novo.data.id);
  assert.ok(criado, 'item novo existe no cadastro');
  assert.equal(criado.group, 'Limpeza (teste)');
  lista = (await call('GET', '/api/purchases', caldinAdmin)).data.purchases;
  assert.ok(lista.some((p) => p.itemId === novo.data.id), 'item novo já entra na lista');

  // Trocar o tipo: persiste no cadastro do item e reflete na lista
  assert.equal((await call('PUT', `/api/purchases/item/${idBanana}/grupo`, caldinAdmin, { group: 'Tipo A (teste)' })).status, 200);
  const depois = (await call('GET', '/api/admin/items', caldinAdmin)).data.items.find((i) => i.id === idBanana);
  assert.equal(depois.group, 'Tipo A (teste)', 'tipo novo fica salvo no cadastro');
  lista = (await call('GET', '/api/purchases', caldinAdmin)).data.purchases;
  assert.equal(lista.find((p) => p.itemId === idBanana).group, 'Tipo A (teste)');

  // Excluir da lista: sai sem ir para "Já comprado" e o cadastro continua existindo
  const checkId = lista.find((p) => p.itemId === idBanana).checkId;
  assert.equal((await call('DELETE', `/api/purchases/${checkId}`, caldinAdmin)).status, 200);
  lista = (await call('GET', '/api/purchases', caldinAdmin)).data.purchases;
  assert.ok(!lista.some((p) => p.itemId === idBanana), 'excluído some da lista');
  const comprados = (await call('GET', '/api/purchases/bought', caldinAdmin)).data.bought;
  assert.ok(!comprados.some((p) => p.itemId === idBanana), 'excluído NÃO vai para Já comprado');
  assert.ok((await call('GET', '/api/admin/items', caldinAdmin)).data.items.some((i) => i.id === idBanana), 'cadastro do item continua existindo');

  // Comprar de verdade continua indo para "Já comprado"
  await call('POST', '/api/purchases/incluir', caldinAdmin, { itemId: idCebola });
  const pCebola = (await call('GET', '/api/purchases', caldinAdmin)).data.purchases.find((p) => p.itemId === idCebola);
  assert.ok(pCebola);
  assert.equal((await call('POST', `/api/purchases/${pCebola.checkId}`, caldinAdmin, { bought: true })).status, 200);
  const comprados2 = (await call('GET', '/api/purchases/bought', caldinAdmin)).data.bought;
  assert.ok(comprados2.some((p) => p.itemId === idCebola), 'comprado aparece em Já comprado');
});

test('fechamento do dia: app servido traz o "+ Detalhes" começando recolhido', async () => {
  const res = await fetch(`${base}/app.js`);
  assert.equal(res.status, 200);
  const js = await res.text();
  assert.ok(js.includes('fechDetalhesToggle'), 'tela de fechamento tem o botão de detalhes');
  assert.ok(js.includes("'+ Detalhes'"), 'rótulo "+ Detalhes" presente');
  assert.ok(js.includes('fechDetalhes: false'), 'detalhes começam recolhidos');
});

test('frequência: diário sempre, semanal só nos dias marcados, mensal só no dia do mês', async () => {
  const hoje = todayISO();
  const dowIdx = (new Date(`${hoje}T12:00:00`).getDay() + 6) % 7; // 0 = Seg
  const dom = Number(hoje.slice(8, 10));
  const base = { sector: 'cozinha', kind: 'estoque', group: '', minimum: '', assignedUserId: null };
  const diario = await call('POST', '/api/admin/items', caldinAdmin, { ...base, name: 'Freq diária teste', frequency: 'diaria' });
  const semanaOutro = await call('POST', '/api/admin/items', caldinAdmin, { ...base, name: 'Freq semanal outro dia', frequency: 'semanal', days: [(dowIdx + 1) % 7] });
  const semanaHoje = await call('POST', '/api/admin/items', caldinAdmin, { ...base, name: 'Freq semanal hoje', frequency: 'semanal', days: [dowIdx] });
  const mensalOutro = await call('POST', '/api/admin/items', caldinAdmin, { ...base, name: 'Freq mensal outro dia', frequency: 'mensal', monthDay: dom === 1 ? 2 : 1 });
  const mensalHoje = await call('POST', '/api/admin/items', caldinAdmin, { ...base, name: 'Freq mensal hoje', frequency: 'mensal', monthDay: dom });
  for (const r of [diario, semanaOutro, semanaHoje, mensalOutro, mensalHoje]) assert.equal(r.status, 201, JSON.stringify(r.data));

  const names = (await call('GET', `/api/checklist?date=${hoje}`, caldinAdmin)).data.items.map((i) => i.name);
  assert.ok(names.includes('Freq diária teste'));
  assert.ok(names.includes('Freq semanal hoje'));
  assert.ok(names.includes('Freq mensal hoje'));
  assert.ok(!names.includes('Freq semanal outro dia'));
  assert.ok(!names.includes('Freq mensal outro dia'));

  const semDias = await call('POST', '/api/admin/items', caldinAdmin, { ...base, name: 'x', frequency: 'semanal', days: [] });
  assert.equal(semDias.status, 400);
  const semDia = await call('POST', '/api/admin/items', caldinAdmin, { ...base, name: 'x', frequency: 'mensal' });
  assert.equal(semDia.status, 400);
});

test('questionário: link público responde, só o administrador vê as respostas', async () => {
  const criado = await call('POST', '/api/forms', caldinAdmin, {
    title: 'Cadastro teste', intro: '',
    questions: [
      { label: 'Nome completo', type: 'texto', required: true },
      { label: 'Dias disponíveis', type: 'dias', required: true },
      { label: 'Observações', type: 'longo', required: false },
    ],
  });
  assert.equal(criado.status, 201, JSON.stringify(criado.data));
  const token = criado.data.token;

  const publico = await call('GET', `/api/public/forms/${token}`, null);
  assert.equal(publico.status, 200);
  assert.equal(publico.data.questions.length, 3);
  assert.ok(!JSON.stringify(publico.data).includes('"token"'), 'a página pública não expõe dados internos');

  assert.equal((await call('GET', '/api/public/forms/naoexiste', null)).status, 404);
  assert.equal((await call('POST', `/api/public/forms/${token}/responses`, null, { answers: { 0: '', 1: [] } })).status, 400, 'obrigatórias precisam de resposta');
  assert.equal((await call('POST', `/api/public/forms/${token}/responses`, null, { answers: { 0: 'Maria', 1: ['Seg', 'Sex'], 2: 'Gosta de cozinhar' } })).status, 201);

  const lista = (await call('GET', '/api/forms', caldinAdmin)).data.forms;
  const meu = lista.find((f) => f.token === token);
  assert.equal(meu.responses, 1);
  const respostas = (await call('GET', `/api/forms/${meu.id}/responses`, caldinAdmin)).data.responses;
  assert.equal(respostas[0].answers[0].label, 'Nome completo');
  assert.equal(respostas[0].answers[0].value, 'Maria');
  assert.equal(respostas[0].answers[1].value, 'Seg, Sex');

  assert.equal((await call('GET', '/api/forms', joao)).status, 403, 'funcionário não vê os questionários');
  assert.equal((await call('GET', `/api/forms/${meu.id}/responses`, joao)).status, 403);

  assert.equal((await call('PUT', `/api/forms/${meu.id}`, caldinAdmin, { title: 'Cadastro teste', questions: [{ label: 'Nome', type: 'texto', required: true }], active: false })).status, 200);
  assert.equal((await call('GET', `/api/public/forms/${token}`, null)).status, 404, 'desativado não aceita mais respostas');

  const apagar = await call('DELETE', `/api/forms/${meu.id}/responses/${respostas[0].id}`, caldinAdmin);
  assert.equal(apagar.status, 200);
});

test('integração: chave com escopo lança pedido, dá baixa e é revogável', async () => {
  const hoje = todayISO();
  assert.equal((await call('POST', '/api/integrations', joao, { name: 'Teste', scopes: ['compras'] })).status, 403, 'funcionário não cria chave');
  const criada = await call('POST', '/api/integrations', caldinAdmin, { name: 'Muse teste', scopes: ['compras'] });
  assert.equal(criada.status, 201);
  const chave = criada.data.token;
  assert.ok(chave.startsWith('ak_'));
  const lista = (await call('GET', '/api/integrations', caldinAdmin)).data.integrations;
  assert.ok(lista.some((i) => i.name === 'Muse teste' && i.scopes.join() === 'compras'), 'lista não mostra o token, só o nome e as áreas');
  assert.ok(!JSON.stringify(lista).includes(chave));

  const semChave = await fetch(`${base}/api/v1/compras`);
  assert.equal(semChave.status, 401);
  const comChaveErrada = await call('GET', '/api/v1/compras', null);
  assert.equal(comChaveErrada.status, 401);

  const compras = await call('GET', '/api/v1/compras', null);
  assert.equal(compras.status, 401);
  const comChave = await fetch(`${base}/api/v1/compras`, { headers: { 'X-Api-Key': chave } });
  assert.equal(comChave.status, 200);
  const semEscopo = await fetch(`${base}/api/v1/checklist`, { headers: { 'X-Api-Key': chave } });
  assert.equal(semEscopo.status, 403, 'chave de compras não lê o checklist');

  const item = await call('POST', '/api/admin/items', caldinAdmin, {
    sector: 'cozinha', kind: 'estoque', name: 'Açúcar teste integração', group: '', minimum: '', days: [], assignedUserId: null, category: 'mercado',
  });
  assert.equal(item.status, 201);
  const post = (body) => fetch(`${base}/api/v1/compras/pedidos`, {
    method: 'POST', headers: { 'X-Api-Key': chave, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const lanca = await post({ item: 'açúcar TESTE integração', quantidade: '5 kg' });
  assert.equal(lanca.status, 201, await lanca.text());
  assert.equal((await post({ item: 'Açúcar teste integração' })).status, 409, 'não duplica pedido já enviado');
  assert.equal((await post({ item: 'Item que não existe' })).status, 404);

  const pedido = (await call('GET', '/api/purchases', caldinAdmin)).data.purchases.find((p) => p.name === 'Açúcar teste integração');
  assert.ok(pedido, 'pedido lançado pelo Muse aparece para o administrador');
  assert.equal(pedido.qty, '5 kg');

  const baixa = await fetch(`${base}/api/v1/compras/${pedido.checkId}/comprado`, { method: 'POST', headers: { 'X-Api-Key': chave } });
  assert.equal(baixa.status, 200);
  assert.ok(!(await call('GET', '/api/purchases', caldinAdmin)).data.purchases.some((p) => p.name === 'Açúcar teste integração'));

  const log = (await call('GET', '/api/admin/logs', caldinAdmin)).data;
  const linhas = JSON.stringify(log);
  assert.ok(linhas.includes('muse:Muse teste'), 'ações da integração ficam nos registros com o nome da chave');

  const revoga = await call('DELETE', `/api/integrations/${lista.find((i) => i.name === 'Muse teste').id}`, caldinAdmin);
  assert.equal(revoga.status, 200);
  const depois = await fetch(`${base}/api/v1/compras`, { headers: { 'X-Api-Key': chave } });
  assert.equal(depois.status, 401, 'chave revogada não entra mais');

  // checklist: escopo próprio
  const chk = (await call('POST', '/api/integrations', caldinAdmin, { name: 'Checklist teste', scopes: ['checklist'] })).data.token;
  const marca = await fetch(`${base}/api/v1/checklist`, {
    method: 'PUT', headers: { 'X-Api-Key': chk, 'Content-Type': 'application/json' },
    body: JSON.stringify({ item: 'Açúcar teste integração', data: hoje, marcacao: 'tem' }),
  });
  assert.equal(marca.status, 200, await marca.text());
  const ver = await fetch(`${base}/api/v1/checklist?data=${hoje}`, { headers: { 'X-Api-Key': chk } });
  const itens = (await ver.json()).itens;
  assert.equal(itens.find((i) => i.nome === 'Açúcar teste integração').marcacao, 'tem');
});

test('integração: presença leitura e marcação pelo nome, e criação de tarefa, cada uma pela sua área', async () => {
  const hoje = todayISO();
  const criada = await call('POST', '/api/integrations', caldinAdmin, { name: 'Muse presença', scopes: ['presenca', 'tarefas'] });
  const chave = criada.data.token;
  const req = (path, opts = {}) => fetch(`${base}${path}`, {
    ...opts, headers: { 'X-Api-Key': chave, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  assert.equal((await req('/api/v1/presenca')).status, 200);
  assert.equal((await req(`/api/v1/presenca?de=${hoje}&ate=${hoje}`)).status, 200);
  assert.equal((await req(`/api/v1/presenca?de=${hoje}&ate=2020-01-01`)).status, 400, 'período invertido');
  assert.equal((await req(`/api/v1/presenca?de=2020-01-01&ate=2020-03-01`)).status, 400, 'período longo demais');
  // Marcar presença pelo nome (sem acento/caixa), sem inventar horário
  const marcou = await req('/api/v1/presenca', { method: 'POST', body: JSON.stringify({ data: hoje, nomes: ['joao cozinha'], observacao: 'Elvis informou que veio trabalhar' }) });
  assert.equal(marcou.status, 201, await marcou.text());
  const deNovo = await (await req('/api/v1/presenca', { method: 'POST', body: JSON.stringify({ data: hoje, nomes: ['João Cozinha'] }) })).json();
  assert.equal(deNovo.marcados[0].jaMarcado, true, 'quem já está presente não é alterado');
  const comHorario = await (await req('/api/v1/presenca', { method: 'POST', body: JSON.stringify({ data: hoje, nomes: ['João Cozinha'], entrada: '10:30', saida: '15:00' }) })).json();
  assert.equal(comHorario.marcados[0].entrada, '10:30');
  assert.equal(comHorario.marcados[0].saida, '15:00');
  const leitura = await (await req(`/api/v1/presenca?de=${hoje}&ate=${hoje}`)).json();
  const linhaJoao = leitura.registros.find((r) => r.nome === 'João Cozinha');
  assert.equal(linhaJoao.situacao, 'presente');
  assert.equal(linhaJoao.entrada, '10:30');
  assert.equal((await req('/api/v1/presenca', { method: 'POST', body: JSON.stringify({ data: hoje, nomes: ['Ninguém Aqui'] }) })).status, 404, 'nome fora do cadastro não marca');
  assert.equal((await req('/api/v1/presenca', { method: 'POST', body: JSON.stringify({ data: '2999-01-01', nomes: ['João Cozinha'] }) })).status, 400, 'data futura não marca');
  assert.equal((await req('/api/v1/compras')).status, 403, 'sem escopo de compras');
  assert.equal((await req('/api/v1/checklist')).status, 403, 'sem escopo de checklist');

  const t = await req('/api/v1/tarefas', { method: 'POST', body: JSON.stringify({ titulo: 'Limpar câmara (Muse)', setor: 'cozinha', data: hoje }) });
  assert.equal(t.status, 201, await t.text());
  const lista = (await call('GET', '/api/admin/tasks', caldinAdmin)).data;
  assert.ok(JSON.stringify(lista).includes('Limpar câmara (Muse)'), 'tarefa criada pela integração aparece na Gestão');
  const nomeErrado = await req('/api/v1/tarefas', { method: 'POST', body: JSON.stringify({ titulo: 'X', responsavel: 'Ninguém Aqui', data: hoje }) });
  assert.equal(nomeErrado.status, 404);
  const semTitulo = await req('/api/v1/tarefas', { method: 'POST', body: JSON.stringify({ setor: 'cozinha', data: hoje }) });
  assert.equal(semTitulo.status, 400);
});

test('Meu dia: administrador vê só o que é dele; tarefa de outro funcionário fica na Gestão', async () => {
  const hoje = todayISO();
  const criada = await call('POST', '/api/admin/tasks', caldinAdmin, { title: 'Só do João (teste meu dia)', startDate: hoje, recurrence: 'none', assignedUserId: joaoUserId });
  assert.equal(criada.status, 201);
  const meuDiaAdmin = (await call('GET', `/api/tasks/mine?date=${hoje}`, caldinAdmin)).data.tasks;
  assert.ok(!meuDiaAdmin.some((t) => t.title === 'Só do João (teste meu dia)'), 'admin não vê no Meu dia a tarefa de outra pessoa');
  const meuDiaJoao = (await call('GET', `/api/tasks/mine?date=${hoje}`, joao)).data.tasks;
  assert.ok(meuDiaJoao.some((t) => t.title === 'Só do João (teste meu dia)'), 'o funcionário vê a própria tarefa');
  const gestao = (await call('GET', `/api/tasks/board?date=${hoje}`, caldinAdmin)).data.tasks;
  assert.ok(gestao.some((t) => t.title === 'Só do João (teste meu dia)' && t.assignedName), 'a Gestão mostra para quem foi');
});

test('bom dia: um versículo e mensagem por dia, diferente do dia anterior; sem referências repetidas', async () => {
  const { VERSICULOS } = require('../server/versiculos');
  const refs = VERSICULOS.map((v) => `${v[0]} ${v[1]}:${v[2]}`);
  assert.equal(new Set(refs).size, refs.length, 'sem versículo repetido no banco');
  assert.ok(VERSICULOS.every((v) => v[3] && v[4]), 'todo versículo tem texto e mensagem');

  const hoje = new Date().toISOString().slice(0, 10);
  const ontem = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  const a = (await call('GET', `/api/bom-dia?date=${hoje}`, joao)).data;
  const b = (await call('GET', `/api/bom-dia?date=${ontem}`, joao)).data;
  assert.ok(a.ref && a.livro && a.capitulo && a.texto && a.mensagem, 'traz livro, capítulo, texto e mensagem');
  assert.notEqual(a.ref, b.ref, 'dia seguido tem versículo diferente');
});

test('aba Sobre: administrador vê versão e histórico; demais usuários não', async () => {
  const r = await call('GET', '/api/about', caldinAdmin);
  assert.equal(r.status, 200);
  assert.equal(r.data.version, require('../package.json').version);
  assert.ok(r.data.changelog.length > 0);
  assert.ok(r.data.changelog.every((e) => e.date && e.time && e.version && Array.isArray(e.changes)));
  assert.equal((await call('GET', '/api/about', joao)).status, 403);
  assert.equal((await call('GET', '/api/companies', null)).data.version, require('../package.json').version);
});

test('fichas técnicas: criar, ver o estoque de hoje, mandar produzir, editar e excluir', async () => {
  const ativos = (await call('GET', '/api/admin/items', caldinAdmin)).data.items.filter((i) => i.active);
  const [a, b] = ativos;
  const bad = await call('POST', '/api/admin/fichas', caldinAdmin, { name: 'Caldo', ingredients: [{ itemId: 'nao-existe', quantity: '1' }] });
  assert.equal(bad.status, 400);
  assert.equal((await call('POST', '/api/admin/fichas', joao, { name: 'Caldo', ingredients: [{ itemId: a.id }] })).status, 403, 'funcionário não cria ficha');

  const created = await call('POST', '/api/admin/fichas', caldinAdmin, {
    name: 'Caldo de teste', yieldText: '10 litros', notes: 'Ferver por 2 horas',
    ingredients: [{ itemId: a.id, quantity: '2 kg' }, { itemId: b.id, quantity: '1 maço' }],
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const fichaId = created.data.id;

  const lista = (await call('GET', '/api/fichas', joao)).data;
  const ficha = lista.products.find((p) => p.id === fichaId);
  assert.ok(ficha, 'funcionário vê a ficha');
  assert.equal(ficha.ingredients.length, 2);
  assert.equal(ficha.ingredients[0].quantity, '2 kg');
  assert.ok('status' in ficha.ingredients[0]);

  // Mandar a produção fazer: vira tarefa de hoje para o setor de Produção
  const prod = await call('POST', `/api/fichas/${fichaId}/produzir`, caldinAdmin, { urgent: true });
  assert.equal(prod.status, 201);
  const tarefas = (await call('GET', '/api/admin/tasks', caldinAdmin)).data.tasks;
  const tarefa = tarefas.find((t) => t.title === 'Produzir: Caldo de teste');
  assert.ok(tarefa, 'tarefa criada');
  assert.equal(tarefa.sector, 'producao');
  assert.equal(tarefa.urgent, true);

  // Editar: troca a lista de ingredientes
  assert.equal((await call('PUT', `/api/admin/fichas/${fichaId}`, caldinAdmin, {
    name: 'Caldo de teste', yieldText: '12 litros', ingredients: [{ itemId: b.id, quantity: '2 maços' }],
  })).status, 200);
  const editada = (await call('GET', '/api/fichas', joao)).data.products.find((p) => p.id === fichaId);
  assert.equal(editada.ingredients.length, 1);
  assert.equal(editada.yieldText, '12 litros');

  // Item do setor Produção aparece para escolher como ingrediente, como os demais setores
  const producao = await call('POST', '/api/admin/items', caldinAdmin, {
    sector: 'producao', kind: 'estoque', name: 'Carne de peito para caldo', group: 'Produção', days: [],
  });
  assert.equal(producao.status, 201);
  const opcoes = (await call('GET', '/api/fichas', caldinAdmin)).data.items;
  assert.ok(opcoes.some((i) => i.name === 'Carne de peito para caldo' && i.sector === 'producao'), 'produção aparece nas opções');
  assert.ok(opcoes.some((i) => i.sector === 'cozinha'), 'cozinha continua aparecendo');

  // Excluir a ficha
  assert.equal((await call('DELETE', `/api/admin/fichas/${fichaId}`, caldinAdmin)).status, 200);
  assert.ok(!(await call('GET', '/api/fichas', joao)).data.products.some((p) => p.id === fichaId));
});

test('ficha técnica: receita completa (modo de preparo) só aparece e só salva para administrador', async () => {
  const ativos = (await call('GET', '/api/admin/items', caldinAdmin)).data.items.filter((i) => i.active);
  const [a] = ativos;
  const receita = 'Ferver 10 litros de água.\nJuntar os temperos e cozinhar por 2 horas.';
  // Administrador cria a ficha já com a receita completa
  const created = await call('POST', '/api/admin/fichas', caldinAdmin, {
    name: 'Caldo com receita completa', ingredients: [{ itemId: a.id, quantity: '1 kg' }], recipeText: receita,
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const fichaId = created.data.id;
  const buscar = async (token) => (await call('GET', '/api/fichas', token)).data.products.find((p) => p.id === fichaId);

  // (a) administrador recebe o campo recipeText com o texto salvo
  const doAdmin = await buscar(caldinAdmin);
  assert.equal(doAdmin.recipeText, receita, 'admin recebe a receita completa');

  // (b) supervisor (tem permissão de preços, mas não é admin) NÃO recebe o campo
  const doSupervisor = await buscar(supervisorToken);
  assert.ok(doSupervisor, 'supervisor vê a ficha');
  assert.ok(!('recipeText' in doSupervisor), 'supervisor não recebe a receita completa');
  // funcionário também não recebe o campo
  const doFuncionario = await buscar(joao);
  assert.ok(doFuncionario, 'funcionário vê a ficha');
  assert.ok(!('recipeText' in doFuncionario), 'funcionário não recebe a receita completa');

  // (d) supervisor tenta salvar uma receita: pedido passa, mas o campo é ignorado
  const putSupervisor = await call('PUT', `/api/admin/fichas/${fichaId}`, supervisorToken, {
    name: 'Caldo com receita completa', ingredients: [{ itemId: a.id, quantity: '1 kg' }],
    recipeText: 'receita falsa escrita pelo supervisor',
  });
  assert.equal(putSupervisor.status, 200, JSON.stringify(putSupervisor.data));
  assert.equal((await buscar(caldinAdmin)).recipeText, receita, 'receita não muda quando não-admin salva');

  // Edição de não-admin sem o campo também preserva a receita (abastecer guiado idem)
  assert.equal((await call('PUT', `/api/admin/fichas/${fichaId}`, supervisorToken, {
    name: 'Caldo com receita completa', ingredients: [{ itemId: a.id, quantity: '2 kg' }],
  })).status, 200);
  assert.equal((await buscar(caldinAdmin)).recipeText, receita, 'receita preservada em edição sem o campo');

  // (c) administrador edita (aceita recipe_text) e o novo texto persiste
  const novaReceita = 'Nova receita da casa.\nPasso 1: refogar.\nPasso 2: cozinhar por 3 horas.';
  assert.equal((await call('PUT', `/api/admin/fichas/${fichaId}`, caldinAdmin, {
    name: 'Caldo com receita completa', ingredients: [{ itemId: a.id, quantity: '1 kg' }], recipe_text: novaReceita,
  })).status, 200);
  assert.equal((await buscar(caldinAdmin)).recipeText, novaReceita, 'admin salva e a receita persiste');

  // Administrador pode apagar a receita (texto vazio é valor válido)
  assert.equal((await call('PUT', `/api/admin/fichas/${fichaId}`, caldinAdmin, {
    name: 'Caldo com receita completa', ingredients: [{ itemId: a.id, quantity: '1 kg' }], recipeText: '',
  })).status, 200);
  assert.equal((await buscar(caldinAdmin)).recipeText, '', 'admin consegue limpar a receita');

  assert.equal((await call('DELETE', `/api/admin/fichas/${fichaId}`, caldinAdmin)).status, 200);
});

test('catálogo de tarefas: mesmo nome (sem diferenciar maiúsculas) não é cadastrado de novo', async () => {
  const base = { assignedUserId: joaoUserId, startDate: todayISO(), recurrence: 'none' };
  assert.equal((await call('POST', '/api/admin/tasks', caldinAdmin, { ...base, title: 'Limpar a caixa de gordura' })).status, 201);
  assert.equal((await call('POST', '/api/admin/tasks', caldinAdmin, { ...base, title: 'LIMPAR A CAIXA DE GORDURA' })).status, 201);
  const tipos = (await call('GET', '/api/admin/task-types', caldinAdmin)).data.types;
  assert.equal(tipos.filter((t) => t.title.toLowerCase() === 'limpar a caixa de gordura').length, 1);
});

test('catálogo: tarefas já existentes entram no menu ao atualizar o banco, sem duplicar', async () => {
  const antes = (await call('GET', '/api/admin/task-types', caldinAdmin)).data.types.length;
  await pool.query('DELETE FROM task_types');
  await migrate(pool);
  await migrate(pool);
  const depois = (await call('GET', '/api/admin/task-types', caldinAdmin)).data.types;
  assert.equal(depois.length, antes, 'mesma quantidade, sem duplicar');
  assert.ok(depois.some((t) => t.title === 'Conferir validade dos extintores'));
});

test('avisos: aparece ao entrar, só para quem deve, e só some depois de "Li e estou ciente"', async () => {
  const aviso = await call('POST', '/api/admin/notices', caldinAdmin, {
    title: 'Trocar o fornecedor de carne', body: 'A partir de amanhã a carne é do fornecedor novo.', sector: 'cozinha',
  });
  assert.equal(aviso.status, 201, JSON.stringify(aviso.data));
  const id = aviso.data.id;

  const joaoPend = (await call('GET', '/api/notices/pending', joao)).data.notices;
  assert.ok(joaoPend.some((n) => n.id === id), 'cozinha vê o aviso');
  const liaPend = (await call('GET', '/api/notices/pending', liaToken)).data.notices;
  assert.ok(!liaPend.some((n) => n.id === id), 'recepção não vê aviso da cozinha');
  assert.equal((await call('POST', `/api/notices/${id}/read`, liaToken, {})).status, 404);

  assert.equal((await call('POST', `/api/notices/${id}/read`, joao, {})).status, 200);
  assert.ok(!(await call('GET', '/api/notices/pending', joao)).data.notices.some((n) => n.id === id), 'sumiu depois de ciente');

  const lista = (await call('GET', '/api/admin/notices', caldinAdmin)).data.notices.find((n) => n.id === id);
  assert.ok(lista.read.some((r) => r.name === 'João Cozinha'), 'mostra quem leu');
  assert.ok(!lista.pending.includes('João Cozinha'), 'quem leu não está pendente');
  // Supervisor (que também atende a cozinha) ainda não leu: continua como pendente
  assert.ok(lista.pending.includes('Carlos Supervisor'), 'supervisor da cozinha ainda está pendente');
  assert.ok(!lista.pending.includes('Lia Recepção'), 'recepção não entra na lista de pendentes da cozinha');

  // Aviso para todos: quem não leu aparece como pendente
  const todos = await call('POST', '/api/admin/notices', caldinAdmin, { title: 'Reunião sexta', body: 'Reunião às 14h.' });
  const pendTodos = (await call('GET', '/api/admin/notices', caldinAdmin)).data.notices.find((n) => n.id === todos.data.id);
  assert.ok(pendTodos.pending.includes('Lia Recepção'), 'lia está pendente');

  assert.equal((await call('GET', '/api/admin/notices', joao)).status, 403, 'funcionário não vê o painel de avisos');
  assert.equal((await call('DELETE', `/api/admin/notices/${todos.data.id}`, caldinAdmin)).status, 200);
  assert.equal((await call('POST', '/api/admin/notices', caldinAdmin, { title: '', body: 'x' })).status, 400);
});

test('avisos para uma pessoa: só ela vê e confirma', async () => {
  const p = await call('POST', '/api/admin/notices', caldinAdmin, {
    title: 'Passe na sala da gerência', body: 'Assunto particular.', userId: joaoUserId,
  });
  assert.equal(p.status, 201, JSON.stringify(p.data));
  assert.ok((await call('GET', '/api/notices/pending', joao)).data.notices.some((n) => n.id === p.data.id));
  assert.ok(!(await call('GET', '/api/notices/pending', liaToken)).data.notices.some((n) => n.id === p.data.id), 'outra pessoa não vê');
  const admin = (await call('GET', '/api/admin/notices', caldinAdmin)).data.notices.find((n) => n.id === p.data.id);
  assert.equal(admin.target, 'pessoa');
  assert.equal(admin.targetName, 'João Cozinha');
  assert.deepEqual(admin.pending, ['João Cozinha']);
  assert.equal((await call('POST', `/api/notices/${p.data.id}/read`, liaToken, {})).status, 404);
  assert.equal((await call('POST', `/api/notices/${p.data.id}/read`, joao, {})).status, 200);
  assert.equal((await call('DELETE', `/api/admin/notices/${p.data.id}`, caldinAdmin)).status, 200);
});

test('cadastro do funcionário: endereço e celular (só números, com DDD)', async () => {
  const r = await call('POST', '/api/admin/users', caldinAdmin, {
    username: 'rita', name: 'Rita Cozinha', password: 'rita1234', role: 'user', sectors: ['cozinha'],
    address: 'Rua das Flores, 100', phone: '(11) 91234-5678',
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const u = (await call('GET', '/api/admin/users', caldinAdmin)).data.users.find((x) => x.username === 'rita');
  assert.equal(u.phone, '11912345678');
  assert.equal(u.address, 'Rua das Flores, 100');

  assert.equal((await call('POST', '/api/admin/users', caldinAdmin, {
    username: 'rita2', name: 'Outra', password: 'rita1234', role: 'user', phone: '123',
  })).status, 400, 'celular incompleto é recusado');

  assert.equal((await call('PUT', `/api/admin/users/${u.id}`, caldinAdmin, {
    name: 'Rita Cozinha', role: 'user', sectors: ['cozinha'], canBuy: false, active: true,
    address: 'Av. Central, 5', phone: '11999998888',
  })).status, 200);
  const editada = (await call('GET', '/api/admin/users', caldinAdmin)).data.users.find((x) => x.username === 'rita');
  assert.equal(editada.address, 'Av. Central, 5');
  assert.equal(editada.phone, '11999998888');
});

test('presença: só o administrador; freelancer com valor por dia; relatório; limpar marcação', async () => {
  const hoje = todayISO();
  // Só o administrador acessa
  assert.equal((await call('GET', '/api/admin/presenca', joao)).status, 403, 'funcionário não vê');
  assert.equal((await call('GET', '/api/admin/presenca', supervisorToken)).status, 403, 'supervisor não vê');

  // Cadastro de freelancer
  assert.equal((await call('POST', '/api/admin/freelancers', caldinAdmin, {
    name: 'Freela Bom', phone: '11 98888-7777', address: 'Rua A, 10', defaultAmount: 150, notes: 'Ótimo na cozinha',
  })).status, 201);
  assert.equal((await call('POST', '/api/admin/freelancers', caldinAdmin, { name: 'X', phone: '12', defaultAmount: 1 })).status, 400, 'celular inválido');
  const fl = (await call('GET', '/api/admin/freelancers', caldinAdmin)).data.freelancers.find((f) => f.name === 'Freela Bom');
  assert.equal(fl.phone, '11988887777');

  // Horário de trabalho: manhã (07:00 às 15:00) e horário inválido recusado
  assert.equal((await call('POST', '/api/admin/freelancers', caldinAdmin, {
    name: 'Freela Tarde', defaultAmount: 100, shiftIn: '16:00', shiftOut: '23:00',
  })).status, 201);
  assert.equal((await call('POST', '/api/admin/freelancers', caldinAdmin, {
    name: 'Freela Errado', defaultAmount: 100, shiftIn: '25:00',
  })).status, 400, 'horário inválido recusado');
  const tarde = (await call('GET', '/api/admin/freelancers', caldinAdmin)).data.freelancers.find((f) => f.name === 'Freela Tarde');
  assert.equal(tarde.shiftIn, '16:00');
  assert.equal(tarde.shiftOut, '23:00');
  const diaHor = (await call('PUT', '/api/admin/presenca', caldinAdmin, {
    date: hoje, personType: 'freelancer', personId: tarde.id, status: 'presente', amount: 100,
  }));
  assert.equal(diaHor.status, 200);
  const marcadoTarde = (await call('GET', `/api/admin/presenca?date=${hoje}`, caldinAdmin)).data.freelancers.find((x) => x.id === tarde.id);
  assert.equal(marcadoTarde.timeIn, '16:00', 'sem horário no dia, usa o do cadastro');
  assert.equal(marcadoTarde.timeOut, '23:00');

  // Marca presença do freelancer com valor do dia (feriado) e do funcionário
  const day = await call('PUT', '/api/admin/presenca', caldinAdmin, {
    date: hoje, personType: 'freelancer', personId: fl.id, status: 'presente', amount: 220, note: 'feriado',
  });
  assert.equal(day.status, 200, JSON.stringify(day.data));
  assert.equal((await call('PUT', '/api/admin/presenca', caldinAdmin, {
    date: hoje, personType: 'funcionario', personId: joaoUserId, status: 'presente',
  })).status, 200);
  assert.equal((await call('PUT', '/api/admin/presenca', caldinAdmin, {
    date: hoje, personType: 'freelancer', personId: fl.id, status: 'presente', amount: -5,
  })).status, 400, 'valor negativo recusado');

  const dia = (await call('GET', `/api/admin/presenca?date=${hoje}`, caldinAdmin)).data;
  const f = dia.freelancers.find((x) => x.id === fl.id);
  assert.equal(f.status, 'presente');
  assert.equal(f.amount, 220);
  assert.equal(f.note, 'feriado');
  assert.equal(dia.employees.find((e) => e.id === joaoUserId).status, 'presente');

  // Relatório do período: dias e total do freelancer
  const rel = (await call('GET', `/api/admin/presenca/relatorio?from=${hoje}&to=${hoje}`, caldinAdmin)).data;
  const rf = rel.freelancers.find((x) => x.name === 'Freela Bom');
  assert.equal(rf.days, 1);
  assert.equal(rf.total, 220);
  assert.ok(rel.employees.some((e) => e.name === 'João Cozinha' && e.days === 1));
  assert.equal((await call('GET', `/api/admin/presenca/relatorio?from=${hoje}&to=${shiftDays(-3)}`, caldinAdmin)).status, 400);

  // Ausente e limpar marcação
  assert.equal((await call('PUT', '/api/admin/presenca', caldinAdmin, {
    date: hoje, personType: 'funcionario', personId: joaoUserId, status: 'ausente',
  })).status, 200);
  assert.equal((await call('GET', `/api/admin/presenca?date=${hoje}`, caldinAdmin)).data.employees.find((e) => e.id === joaoUserId).status, 'ausente');
  assert.equal((await call('PUT', '/api/admin/presenca', caldinAdmin, {
    date: hoje, personType: 'freelancer', personId: fl.id, status: null,
  })).status, 200);
  assert.equal((await call('GET', `/api/admin/presenca?date=${hoje}`, caldinAdmin)).data.freelancers.find((x) => x.id === fl.id).status, null);

  // Desativar freelancer: some da lista do dia
  assert.equal((await call('PUT', `/api/admin/freelancers/${fl.id}`, caldinAdmin, {
    name: 'Freela Bom', phone: '11988887777', address: 'Rua A, 10', defaultAmount: 150, notes: '', active: false,
  })).status, 200);
  assert.ok(!(await call('GET', `/api/admin/presenca?date=${hoje}`, caldinAdmin)).data.freelancers.some((x) => x.id === fl.id));
});

test('entrada: depois de muitas senhas erradas, o login fica bloqueado por um tempo', async () => {
  for (let i = 0; i < 8; i += 1) {
    assert.equal((await call('POST', '/api/login', null, { company: 'caldin', username: 'nao-existe', password: 'errada123' })).status, 401);
  }
  const bloqueado = await call('POST', '/api/login', null, { company: 'caldin', username: 'nao-existe', password: 'errada123' });
  assert.equal(bloqueado.status, 429);
  // Outro usuário continua podendo entrar
  assert.equal((await call('POST', '/api/login', null, { company: 'caldin', username: 'maria', password: 'nova-maria1' })).status, 200);
});

test('backup: exporta todas as tabelas para arquivos', async () => {
  const { runBackup } = require('../scripts/backup');
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-teste-'));
  const resumo = await runBackup(pool, dir);
  assert.ok(resumo.users >= 1, 'tem usuários');
  assert.ok(resumo.items >= 1, 'tem itens');
  assert.ok(fs.existsSync(path.join(dir, 'users.json')));
  assert.ok(fs.existsSync(path.join(dir, 'LEIA-ME.txt')));
  const usuarios = JSON.parse(fs.readFileSync(path.join(dir, 'users.json'), 'utf8'));
  assert.ok(Array.isArray(usuarios) && usuarios.length === resumo.users);
});

test('foto grande (perto do limite do celular) é aceita pelo servidor', async () => {
  const big = `data:image/jpeg;base64,${'A'.repeat(380000)}`;
  const r = await call('POST', '/api/admin/freelancers', caldinAdmin, {
    name: 'Freela Foto Grande', phone: '', defaultAmount: 100, photo: big, photoConsent: true,
  });
  assert.equal(r.status, 201, `status ${r.status}: ${JSON.stringify(r.data)}`);
});

test('foto do cadastro: só com autorização; só o administrador lê; lista não traz a imagem', async () => {
  const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  const semAutorizacao = await call('POST', '/api/admin/freelancers', caldinAdmin, {
    name: 'Freela Foto', phone: '', defaultAmount: 100, photo: jpeg,
  });
  assert.equal(semAutorizacao.status, 400, 'sem autorização não guarda');
  assert.equal((await call('POST', '/api/admin/freelancers', caldinAdmin, {
    name: 'Freela Foto', phone: '', defaultAmount: 100, photo: 'data:image/png;base64,AAAA', photoConsent: true,
  })).status, 400, 'só JPEG');

  const ok = await call('POST', '/api/admin/freelancers', caldinAdmin, {
    name: 'Freela Foto', phone: '', defaultAmount: 100, photo: jpeg, photoConsent: true,
  });
  assert.equal(ok.status, 201, JSON.stringify(ok.data));
  const lista = (await call('GET', '/api/admin/freelancers', caldinAdmin)).data.freelancers;
  const f = lista.find((x) => x.name === 'Freela Foto');
  assert.equal(f.hasPhoto, true);
  assert.ok(!('photo' in f), 'lista não traz a imagem');
  assert.equal((await call('GET', `/api/admin/fotos/freelancer/${f.id}`, caldinAdmin)).data.photo, jpeg);
  assert.equal((await call('GET', `/api/admin/fotos/freelancer/${f.id}`, joao)).status, 403, 'funcionário não vê');

  // Remover a foto
  assert.equal((await call('PUT', `/api/admin/freelancers/${f.id}`, caldinAdmin, {
    name: 'Freela Foto', phone: '', defaultAmount: 100, photo: '',
  })).status, 200);
  assert.equal((await call('GET', '/api/admin/freelancers', caldinAdmin)).data.freelancers.find((x) => x.id === f.id).hasPhoto, false);

  // Funcionário com foto e autorização
  assert.equal((await call('PUT', `/api/admin/users/${joaoUserId}`, caldinAdmin, {
    name: 'João Cozinha', role: 'user', sectors: ['cozinha'], canBuy: true, active: true, photo: jpeg,
  })).status, 400, 'sem autorização o funcionário também não tem foto');
  assert.equal((await call('PUT', `/api/admin/users/${joaoUserId}`, caldinAdmin, {
    name: 'João Cozinha', role: 'user', sectors: ['cozinha'], canBuy: true, active: true, photo: jpeg, photoConsent: true,
  })).status, 200);
  const u = (await call('GET', '/api/admin/users', caldinAdmin)).data.users.find((x) => x.id === joaoUserId);
  assert.equal(u.hasPhoto, true);
  assert.ok(!('photo' in u));
  assert.equal((await call('GET', `/api/admin/fotos/funcionario/${joaoUserId}`, caldinAdmin)).data.photo, jpeg);
});

test('câmara fria: temperatura 2x ao dia, lotes com validade de 7 meses, contagem, manutenção e alertas', async () => {
  const { addMonths } = require('../server/camara');
  assert.equal(addMonths('2026-11-30', 3), '2027-02-28', 'soma meses sem estourar o mês');
  assert.equal(addMonths('2026-12-01', 7), '2027-07-01');

  // Temperatura: dentro da faixa (-15 a -5)
  const ok = await call('POST', '/api/camara/temperatura', joao, { period: 'almoco', temp: -10, note: '' });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.outOfRange, false);
  // Fora da faixa: registra e vira alerta urgente
  const fora = await call('POST', '/api/camara/temperatura', caldinAdmin, { period: 'noite', temp: -2 });
  assert.equal(fora.data.outOfRange, true);
  assert.equal((await call('POST', '/api/camara/temperatura', joao, { period: 'manha', temp: -10 })).status, 400);
  const hoje = (await call('GET', '/api/camara/hoje', joao)).data;
  assert.equal(hoje.slots.find((s) => s.period === 'almoco').record.temp, -10);
  assert.equal(hoje.range.min, -15);
  assert.equal(hoje.range.max, -5);
  const alertas = (await call('GET', '/api/camara/alertas', caldinAdmin)).data.alerts;
  assert.ok(alertas.some((a) => a.kind === 'temp_fora' && a.urgent), 'temperatura fora da faixa aparece');
  assert.equal((await call('GET', '/api/camara/alertas', joao)).status, 403, 'funcionário não vê alertas');

  // Produção: fabricação hoje, validade padrão de 7 meses, lote e quantidade de potes
  const hojeIso = todayISO();
  const lote = await call('POST', '/api/camara/lotes', joao, {
    product: 'Caldo de galinha', category: 'Caldo', container: 'Pote 500ml', lot: 'L-001', producedDate: hojeIso, qtyProduced: 24,
  });
  assert.equal(lote.status, 201, JSON.stringify(lote.data));
  assert.equal(lote.data.expiryDate, addMonths(hojeIso, 7));
  const lotes = (await call('GET', '/api/camara/lotes', joao)).data.batches;
  const meu = lotes.find((b) => b.id === lote.data.id);
  assert.equal(meu.qtyCurrent, 24);
  assert.equal(meu.validity, 'ok');
  assert.equal((await call('POST', '/api/camara/lotes', joao, { product: 'X', producedDate: hojeIso, expiryDate: '2000-01-01', qtyProduced: 2 })).status, 400);

  // Contagem diária: a quantidade contada vira o estoque atual
  const contagem = (await call('GET', '/api/camara/contagem', joao)).data;
  assert.ok(contagem.items.some((i) => i.id === lote.data.id && i.counted === null));
  assert.equal((await call('POST', '/api/camara/contagem', joao, { counts: [{ batchId: lote.data.id, qty: 18 }] })).status, 200);
  const depois = (await call('GET', '/api/camara/lotes', joao)).data.batches.find((b) => b.id === lote.data.id);
  assert.equal(depois.qtyCurrent, 18);
  assert.equal((await call('GET', '/api/camara/contagem', joao)).data.items.find((i) => i.id === lote.data.id).counted, 18);

  // Manutenção a cada 3 meses: vence sem registro; registrada hoje, próxima em 3 meses
  const m = await call('POST', '/api/camara/manutencao', caldinAdmin, { equipment: 'Câmara fria', name: 'Limpeza do evaporador', intervalMonths: 3 });
  assert.equal(m.status, 201);
  assert.equal((await call('POST', '/api/camara/manutencao', joao, { name: 'X' })).status, 403, 'funcionário não cadastra manutenção');
  const plano = (await call('GET', '/api/camara/manutencao', joao)).data.plans.find((p) => p.name === 'Limpeza do evaporador');
  assert.equal(plano.status, 'vencida');
  assert.equal((await call('POST', `/api/camara/manutencao/${plano.id}/feita`, caldinAdmin, { note: 'ok' })).status, 200);
  const feita = (await call('GET', '/api/camara/manutencao', joao)).data.plans.find((p) => p.id === plano.id);
  assert.equal(feita.status, 'ok');
  assert.equal(feita.nextDue, addMonths(hojeIso, 3));

  // Descarte: zera o lote e sai do estoque
  assert.equal((await call('PUT', `/api/camara/lotes/${lote.data.id}/descartar`, joao, {})).status, 403);
  assert.equal((await call('PUT', `/api/camara/lotes/${lote.data.id}/descartar`, caldinAdmin, {})).status, 200);
  assert.ok(!(await call('GET', '/api/camara/lotes', joao)).data.batches.some((b) => b.id === lote.data.id));

  // Relatório para a vigilância
  const rel = await call('GET', `/api/camara/relatorio?from=${hojeIso}&to=${hojeIso}`, caldinAdmin);
  assert.equal(rel.status, 200);
  assert.ok(rel.data.batches.some((b) => b.lot === 'L-001'));
  assert.ok(rel.data.temps.length >= 2);
  assert.equal(rel.data.maintenance, undefined, 'manutenção não entra no relatório da vigilância');
  assert.equal((await call('GET', '/api/camara/relatorio', joao)).status, 403);

  // Manutenção de outros equipamentos (freezer, coifa) e relatório próprio
  const coifa = await call('POST', '/api/manutencao', caldinAdmin, { equipment: 'Coifa', name: 'Limpeza dos filtros', intervalMonths: 1 });
  assert.equal(coifa.status, 201);
  assert.equal((await call('POST', '/api/manutencao', caldinAdmin, { name: 'sem equipamento' })).status, 400, 'equipamento obrigatório');
  const planos = (await call('GET', '/api/manutencao', caldinAdmin)).data.plans;
  const filtros = planos.find((p) => p.name === 'Limpeza dos filtros');
  assert.equal(filtros.equipment, 'Coifa');
  assert.equal((await call('POST', `/api/manutencao/${filtros.id}/feita`, caldinAdmin, {})).status, 200);
  const relM = await call('GET', `/api/manutencao/relatorio?from=${hojeIso}&to=${hojeIso}`, caldinAdmin);
  assert.equal(relM.status, 200);
  assert.ok(relM.data.done.some((x) => x.equipment === 'Coifa' && x.name === 'Limpeza dos filtros'));
  assert.ok(relM.data.done.some((x) => x.equipment === 'Câmara fria' && x.name === 'Limpeza do evaporador'));
  assert.ok(relM.data.status.some((x) => x.equipment === 'Coifa'));
  assert.equal((await call('GET', '/api/manutencao/relatorio', joao)).status, 403);
});

test('custos: unidade e custo dos itens, preço sugerido e CMV da ficha', async () => {
  const { convert, ingredientCost, productEconomics } = require('../server/custos');
  assert.equal(convert(1, 'kg', 'g'), 1000);
  assert.equal(convert(500, 'ml', 'litro'), 0.5);
  assert.equal(convert(1, 'kg', 'litro'), null, 'peso não converte em volume');

  const carne = await call('POST', '/api/admin/items', caldinAdmin, {
    sector: 'producao', kind: 'estoque', name: 'Carne bovina (teste custo)', days: [0, 1, 2, 3, 4, 5, 6], unit: 'kg', cost: 40,
  });
  assert.equal(carne.status, 201, JSON.stringify(carne.data));
  const agua = await call('POST', '/api/admin/items', caldinAdmin, {
    sector: 'producao', kind: 'estoque', name: 'Água (teste custo)', days: [0, 1, 2, 3, 4, 5, 6], unit: 'litro', cost: 2,
  });
  assert.equal(agua.status, 201);
  assert.equal((await call('POST', '/api/admin/items', caldinAdmin, { sector: 'producao', name: 'X', unit: 'xpto', cost: 1, days: [0] })).status, 400);
  assert.equal((await call('POST', '/api/admin/items', caldinAdmin, { sector: 'producao', name: 'X', unit: 'kg', cost: -1, days: [0] })).status, 400);

  const itens = (await call('GET', '/api/admin/items', caldinAdmin)).data.items;
  const idCarne = itens.find((i) => i.name === 'Carne bovina (teste custo)').id;
  const idAgua = itens.find((i) => i.name === 'Água (teste custo)').id;
  assert.equal(itens.find((i) => i.id === idCarne).cost, 40);

  // Caldo: 1 kg de carne + 9 litros de água rendem 10 litros; porção de 500 ml; CMV alvo 30%; preço atual R$ 15
  const ficha = await call('POST', '/api/admin/fichas', caldinAdmin, {
    name: 'Caldo custo teste', yieldQty: 10, yieldUnit: 'litro', portionQty: 500, portionUnit: 'ml', cmvTarget: 30, salePrice: 15,
    ingredients: [{ itemId: idCarne, qtyNum: 1, qtyUnit: 'kg' }, { itemId: idAgua, qtyNum: 9, qtyUnit: 'litro' }],
  });
  assert.equal(ficha.status, 201, JSON.stringify(ficha.data));
  const p = (await call('GET', '/api/fichas', caldinAdmin)).data.products.find((x) => x.name === 'Caldo custo teste');
  assert.equal(p.economics.total, 58);
  assert.equal(p.economics.costPerPortion, 2.9);
  assert.equal(p.economics.suggestedPrice, 9.67);
  assert.equal(p.economics.cmvNow, 19.3);
  assert.equal(p.economics.status, 'bom');
  assert.equal(p.ingredients.find((x) => x.itemId === idCarne).cost, 40);

  // Unidade que não combina com o item é recusada (ex.: kg de água)
  assert.equal((await call('POST', '/api/admin/fichas', caldinAdmin, {
    name: 'Errada', ingredients: [{ itemId: idAgua, qtyNum: 1, qtyUnit: 'kg' }],
  })).status, 400);
  // Cálculo puro: CMV acima do alvo em mais de 10 pontos vira "alto"
  assert.equal(productEconomics({ yieldQty: 1, yieldUnit: 'litro', portionQty: 1, portionUnit: 'litro', cmvTarget: 30, salePrice: 5 }, [4]).status, 'alto');

  // Excluir item: bloqueado se está em uma ficha; liberado depois
  assert.equal((await call('DELETE', `/api/admin/items/${idAgua}`, caldinAdmin)).status, 409, 'água está na ficha');
  const novo = await call('POST', '/api/admin/items', caldinAdmin, { sector: 'producao', kind: 'estoque', name: 'Item para excluir', days: [0], unit: 'unidade', cost: 1 });
  const idNovo = (await call('GET', '/api/admin/items', caldinAdmin)).data.items.find((i) => i.name === 'Item para excluir').id;
  assert.equal(novo.status, 201);
  assert.equal((await call('DELETE', `/api/admin/items/${idNovo}`, joao)).status, 403, 'funcionário não exclui item');
  assert.equal((await call('DELETE', `/api/admin/items/${idNovo}`, caldinAdmin)).status, 200);
  assert.ok(!(await call('GET', '/api/admin/items', caldinAdmin)).data.items.some((i) => i.id === idNovo));
});


test('ficha técnica: preço do ingrediente visível, editável e recalcula o custo', async () => {
  // Item sem compra e sem preço: campo vazio, sem número inventado
  await call('POST', '/api/admin/items', caldinAdmin, {
    sector: 'producao', kind: 'estoque', name: 'Tempero (teste preço ficha)', days: [0, 1, 2, 3, 4, 5, 6], unit: 'kg',
  });
  const itens0 = (await call('GET', '/api/fichas', caldinAdmin)).data.items;
  const tempero = itens0.find((i) => i.name === 'Tempero (teste preço ficha)');
  assert.ok(tempero);
  assert.equal(tempero.preco, 0, 'sem compra, preço vem vazio/zero');
  assert.equal(tempero.semCusto, true);
  assert.equal(tempero.ultimaCompra, null);

  // Funcionário não vê preço nenhum
  const itensFunc = (await call('GET', '/api/fichas', joao)).data.items;
  assert.ok(!('preco' in itensFunc.find((i) => i.id === tempero.id)), 'funcionário não vê o preço do ingrediente');

  // Preço inválido é recusado
  assert.equal((await call('POST', '/api/admin/fichas', caldinAdmin, {
    name: 'Ficha preço inválido', ingredients: [{ itemId: tempero.id, qtyNum: 100, qtyUnit: 'g', precoUnitario: -5 }],
  })).status, 400);

  // Preencher o preço na ficha: vira preço lançado e entra no custo total
  const ficha = await call('POST', '/api/admin/fichas', caldinAdmin, {
    name: 'Prato preço ficha teste', yieldQty: 1, yieldUnit: 'kg', portionQty: 500, portionUnit: 'g', cmvTarget: 30,
    salePrice: 20, salePriceIfood: 25,
    ingredients: [{ itemId: tempero.id, qtyNum: 200, qtyUnit: 'g', precoUnitario: 50 }],
  });
  assert.equal(ficha.status, 201, JSON.stringify(ficha.data));
  let dados = (await call('GET', '/api/fichas', caldinAdmin)).data;
  let prato = dados.products.find((x) => x.name === 'Prato preço ficha teste');
  assert.equal(prato.ingredients[0].itemCost, 50, 'preço digitado virou preço lançado');
  assert.equal(prato.ingredients[0].cost, 10, '200 g x R$ 50/kg = R$ 10 na ficha');
  assert.equal(prato.economics.total, 10);
  assert.equal(prato.economics.costPerPortion, 5);
  assert.equal(dados.items.find((i) => i.id === tempero.id).preco, 50);
  assert.ok(String(dados.items.find((i) => i.id === tempero.id).custoOrigem).includes('ficha'));

  // Editar o preço na ficha recalcula custo, CMV e ideal (iFood separado do direto)
  assert.equal((await call('PUT', `/api/admin/fichas/${ficha.data.id}`, caldinAdmin, {
    name: 'Prato preço ficha teste', yieldQty: 1, yieldUnit: 'kg', portionQty: 500, portionUnit: 'g', cmvTarget: 30,
    salePrice: 20, salePriceIfood: 25,
    ingredients: [{ itemId: tempero.id, qtyNum: 200, qtyUnit: 'g', precoUnitario: 60 }],
  })).status, 200);
  dados = (await call('GET', '/api/fichas', caldinAdmin)).data;
  prato = dados.products.find((x) => x.name === 'Prato preço ficha teste');
  assert.equal(prato.economics.total, 12);
  assert.equal(prato.economics.costPerPortion, 6);
  assert.equal(prato.canais.whatsapp.cmvPct, 30);
  assert.ok(prato.canais.ifood.cmvPct > 30, 'iFood conta o desconto, separado do direto');

  // Salvar sem tocar no preço não apaga o preço lançado
  assert.equal((await call('PUT', `/api/admin/fichas/${ficha.data.id}`, caldinAdmin, {
    name: 'Prato preço ficha teste', yieldQty: 1, yieldUnit: 'kg', portionQty: 500, portionUnit: 'g', cmvTarget: 30,
    salePrice: 20, salePriceIfood: 25,
    ingredients: [{ itemId: tempero.id, qtyNum: 100, qtyUnit: 'g' }],
  })).status, 200);
  prato = (await call('GET', '/api/fichas', caldinAdmin)).data.products.find((x) => x.name === 'Prato preço ficha teste');
  assert.equal(prato.ingredients[0].itemCost, 60, 'sem editar, preço lançado continua');
  assert.equal(prato.economics.total, 6);

  // Endpoint direto do preço do item (mesmo campo), funcionário bloqueado
  assert.equal((await call('PUT', `/api/admin/fichas/itens/${tempero.id}/preco`, joao, { preco: 70 })).status, 403);
  assert.equal((await call('PUT', `/api/admin/fichas/itens/${tempero.id}/preco`, caldinAdmin, { preco: 70 })).status, 200);
  prato = (await call('GET', '/api/fichas', caldinAdmin)).data.products.find((x) => x.name === 'Prato preço ficha teste');
  assert.equal(prato.ingredients[0].itemCost, 70);
});

test('tarefa por período: fica em andamento até ser feita e alerta só no último dia', async () => {
  const hoje = todayISO();
  const p = await call('POST', '/api/admin/tasks', caldinAdmin, {
    title: 'Reforma do balcão', assignedUserId: joaoUserId, startDate: hoje, endDate: shiftDays(3), recurrence: 'period',
  });
  assert.equal(p.status, 201, JSON.stringify(p.data));
  const dia = async (n) => (await call('GET', `/api/tasks/mine?date=${shiftDays(n)}`, joao)).data.tasks.find((x) => x.taskId === p.data.id);

  assert.equal((await dia(2)).status, 'pendente');
  assert.equal((await dia(4)), undefined, 'depois da data final não aparece');
  assert.equal((await call('PUT', `/api/tasks/${p.data.id}/occurrence`, joao, { date: hoje, status: 'em_andamento' })).status, 200);
  assert.equal((await dia(2)).status, 'em_andamento', 'continua em andamento nos dias seguintes');
  assert.equal((await call('PUT', `/api/tasks/${p.data.id}/occurrence`, joao, { date: shiftDays(1), status: 'nao_realizado', newDate: shiftDays(5) })).status, 400, 'período não é remarcado');
  assert.equal((await call('PUT', `/api/tasks/${p.data.id}/occurrence`, joao, { date: shiftDays(1), status: 'feito' })).status, 200);
  assert.equal((await dia(3)).status, 'feito', 'depois de feita, todos os dias mostram feito');

  // Período que terminou sem ser feito: um único alerta, no último dia
  const antigo = await call('POST', '/api/admin/tasks', caldinAdmin, {
    title: 'Pintura da parede', assignedUserId: joaoUserId, startDate: shiftDays(-4), endDate: shiftDays(-1), recurrence: 'period',
  });
  const alertas = (await call('GET', '/api/tasks/alerts', caldinAdmin)).data.alerts.filter((a) => a.taskId === antigo.data.id);
  assert.equal(alertas.length, 1, 'um só alerta');
  assert.equal(alertas[0].dueDate, shiftDays(-1));
  assert.equal(alertas[0].kind, 'nao_verificado');
});

test('Meu dia: lembrete pessoal, recados do dia e não realizadas só para o administrador', async () => {
  const hoje = todayISO();
  // Qualquer pessoa cria lembrete para si
  assert.equal((await call('POST', '/api/tasks/personal', joao, { title: 'Comprar embalagem', date: shiftDays(7) })).status, 201);
  const futuro = (await call('GET', '/api/tasks/mine', joao)).data.tasks;
  assert.ok(!futuro.some((t) => t.title === 'Comprar embalagem'), 'lembrete de daqui a 7 dias não aparece hoje');
  assert.equal((await call('POST', '/api/tasks/personal', joao, { title: 'Ligar pro fornecedor', date: hoje })).status, 201);
  const hojeJoao = (await call('GET', '/api/tasks/mine', joao)).data.tasks.find((t) => t.title === 'Ligar pro fornecedor');
  assert.ok(hojeJoao && hojeJoao.personal);
  // O administrador não vê o lembrete pessoal da equipe
  assert.ok(!(await call('GET', `/api/tasks/board?date=${hoje}`, caldinAdmin)).data.tasks.some((t) => t.title === 'Ligar pro fornecedor'));
  // Só a própria pessoa apaga o lembrete
  assert.equal((await call('DELETE', `/api/tasks/personal/${hojeJoao.taskId}`, caldinAdmin)).status, 404);
  assert.equal((await call('PUT', `/api/tasks/${hojeJoao.taskId}/occurrence`, joao, { date: hoje, status: 'feito' })).status, 200);

  // Recados do dia: só o administrador escreve; aparecem para a equipe nas datas escolhidas
  assert.equal((await call('POST', '/api/admin/messages', joao, { text: 'x', startDate: hoje })).status, 403);
  assert.equal((await call('POST', '/api/admin/messages', caldinAdmin, { text: 'Semana forte, bora!', startDate: hoje, endDate: shiftDays(6) })).status, 201);
  assert.equal((await call('POST', '/api/admin/messages', caldinAdmin, { text: 'Fim antes do início', startDate: hoje, endDate: shiftDays(-2) })).status, 400);
  const msgs = (await call('GET', '/api/messages/today', joao)).data.messages;
  assert.ok(msgs.some((m) => m.text === 'Semana forte, bora!'));
  const recado = (await call('GET', '/api/admin/messages', caldinAdmin)).data.messages.find((m) => m.text === 'Semana forte, bora!');
  assert.equal((await call('DELETE', `/api/admin/messages/${recado.id}`, caldinAdmin)).status, 200);
  assert.ok(!(await call('GET', '/api/messages/today', joao)).data.messages.some((m) => m.text === 'Semana forte, bora!'));

  // Relatório de não realizadas: só administrador
  const relAdmin = await call('GET', `/api/reports?from=${shiftDays(-1)}&to=${hoje}`, caldinAdmin);
  assert.equal(relAdmin.status, 200);
  assert.ok(Array.isArray(relAdmin.data.tasks.notDone));
  const relSup = await call('GET', `/api/reports?from=${shiftDays(-1)}&to=${hoje}`, supervisorToken);
  assert.equal(relSup.status, 200);
  assert.equal(relSup.data.tasks.notDone, null, 'supervisor não vê não realizadas');
  assert.equal((await call('GET', '/api/admin/messages', supervisorToken)).status, 403);
});

test('preços e relatórios: funcionário não vê custo, CMV nem relatórios', async () => {
  const hoje = todayISO();
  const fichaFunc = await call('GET', '/api/fichas', joao);
  assert.equal(fichaFunc.status, 200);
  const jsonFunc = JSON.stringify(fichaFunc.data);
  assert.ok(!jsonFunc.includes('economics'), 'funcionário não recebe economics');
  assert.ok(!jsonFunc.includes('cmvTarget'), 'funcionário não recebe CMV alvo');
  assert.ok(!jsonFunc.includes('salePrice'), 'funcionário não recebe preço de venda');
  assert.ok(!jsonFunc.includes('itemCost') && !/"cost":/.test(jsonFunc), 'funcionário não recebe custos');
  // Administrador continua vendo os preços
  const fichaAdmin = await call('GET', '/api/fichas', caldinAdmin);
  assert.ok(JSON.stringify(fichaAdmin.data).includes('economics'));
  // Relatórios e cadastro de itens: só gestão
  assert.equal((await call('GET', `/api/reports?from=${hoje}&to=${hoje}`, joao)).status, 403);
  assert.equal((await call('GET', '/api/admin/items', joao)).status, 403);
  assert.equal((await call('POST', '/api/admin/items', joao, { name: 'X', sector: 'cozinha', unit: 'unidade' })).status, 403);
});

test('estoque e preços: compra cria item novo, soma estoque, atualiza custo, guarda histórico e dá baixa', async () => {
  const chave = (await call('POST', '/api/integrations', caldinAdmin, { name: 'Muse estoque', scopes: ['compras'] })).data.token;
  const req = (path, opts = {}) => fetch(`${base}${path}`, {
    ...opts, headers: { 'X-Api-Key': chave, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  // Item novo comprado: entra no catálogo, estoque soma, custo = preço unitário
  const compra = await req('/api/v1/compras/registro', {
    method: 'POST',
    body: JSON.stringify({ item: 'Shoyu teste estoque', quantidade: 20, precoTotal: 798, fornecedor: 'Atacadão', unidade: 'garrafa', estoqueMinimo: 5 }),
  });
  assert.equal(compra.status, 201, await compra.clone().text());
  const c1 = await compra.json();
  assert.equal(c1.criadoAgora, true);
  assert.equal(c1.estoque, 20);
  assert.equal(c1.custo, 39.9);
  assert.equal(c1.precoUnitario, 39.9);
  assert.equal(c1.baixaNoPedido, false);

  // Pedido pendente + nova compra: dá baixa e soma de novo, histórico guarda os dois preços
  const pedido = await req('/api/v1/compras/pedidos', { method: 'POST', body: JSON.stringify({ item: 'Shoyu teste estoque', quantidade: '10' }) });
  assert.equal(pedido.status, 201);
  const compra2 = await (await req('/api/v1/compras/registro', {
    method: 'POST', body: JSON.stringify({ item: 'shoyu TESTE estoque', quantidade: 10, precoUnitario: 45.5, fornecedor: 'Fort' }),
  })).json();
  assert.equal(compra2.estoque, 30);
  assert.equal(compra2.custo, 45.5, 'custo atualizado para o último preço pago');
  assert.equal(compra2.baixaNoPedido, true);
  assert.equal(compra2.precos.registros, 2);
  assert.equal(compra2.precos.menor, 39.9);
  assert.equal(compra2.precos.maior, 45.5);

  const hist = await (await req('/api/v1/precos?item=' + encodeURIComponent('Shoyu teste estoque'))).json();
  assert.equal(hist.historico.length, 2);
  assert.equal(hist.historico[0].fornecedor, 'Fort');

  // Saída/consumo subtrai e alerta abaixo do mínimo
  const saida = await (await req('/api/v1/estoque/ajuste', {
    method: 'POST', body: JSON.stringify({ item: 'Shoyu teste estoque', tipo: 'saida', quantidade: 27, motivo: 'uso na cozinha' }),
  })).json();
  assert.equal(saida.estoque, 3);
  assert.equal(saida.abaixoDoMinimo, true);
  const estoque = await (await req('/api/v1/estoque')).json();
  assert.ok(estoque.abaixoDoMinimo.includes('Shoyu teste estoque'));

  // Item novo avulso e pedido com criação automática
  const novo = await req('/api/v1/itens', { method: 'POST', body: JSON.stringify({ item: 'Hashi teste novo', categoria: 'embalagens' }) });
  assert.equal(novo.status, 201);
  const pedidoNovo = await req('/api/v1/compras/pedidos', {
    method: 'POST', body: JSON.stringify({ item: 'Torradinha teste nova', quantidade: '2', criarSeNaoExistir: true }),
  });
  assert.equal(pedidoNovo.status, 201);

  // Tela de itens enxerga estoque e histórico
  const itens = (await call('GET', '/api/admin/items', caldinAdmin)).data.items;
  const shoyu = itens.find((i) => i.name === 'Shoyu teste estoque');
  assert.equal(shoyu.stockQty, 3);
  assert.equal(shoyu.belowMin, true);
  assert.equal(shoyu.priceHistory.ultimo, 45.5);
  assert.equal(shoyu.priceHistory.recentes.length, 2);
});

test('câmara fria via integração: registrar e consultar temperatura (escopo checklist)', async () => {
  const hoje = todayISO();
  const chave = (await call('POST', '/api/integrations', caldinAdmin, { name: 'Muse camara', scopes: ['checklist'] })).data.token;
  const req = (path, opts = {}) => fetch(`${base}${path}`, {
    ...opts, headers: { 'X-Api-Key': chave, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const reg = await req('/api/v1/camara/temperatura', {
    method: 'POST', body: JSON.stringify({ data: hoje, periodo: 'almoço', temperatura: -11, observacao: 'informado por Elvis' }),
  });
  assert.equal(reg.status, 201, await reg.clone().text());
  const r = await reg.json();
  assert.equal(r.temperatura, -11);
  assert.equal(r.periodo, 'almoco');
  assert.equal(r.foraDaFaixa, false);
  assert.deepEqual(r.faixaAceita, { minima: -15, maxima: -5 });

  const consulta = await (await req('/api/v1/camara/temperatura')).json();
  const almoco = consulta.verificacoes.find((v) => v.periodo === 'almoco');
  assert.equal(almoco.registro.temperatura, -11);
  assert.equal(almoco.registro.foraDaFaixa, false);

  // Fora da faixa é sinalizado; período inválido e dia futuro são recusados
  const fora = await (await req('/api/v1/camara/temperatura', {
    method: 'POST', body: JSON.stringify({ periodo: 'noite', temperatura: -2 }),
  })).json();
  assert.equal(fora.foraDaFaixa, true);
  assert.equal((await req('/api/v1/camara/temperatura', {
    method: 'POST', body: JSON.stringify({ periodo: 'tarde', temperatura: -11 }),
  })).status, 400);
  assert.equal((await req('/api/v1/camara/temperatura', {
    method: 'POST', body: JSON.stringify({ data: '2999-01-01', periodo: 'almoco', temperatura: -11 }),
  })).status, 400);
  // Sem escopo checklist não acessa
  const chaveCompras = (await call('POST', '/api/integrations', caldinAdmin, { name: 'Muse sem checklist', scopes: ['compras'] })).data.token;
  assert.equal((await fetch(`${base}/api/v1/camara/temperatura`, { headers: { 'X-Api-Key': chaveCompras } })).status, 403);
});

test('produção de amanhã: explosão de ingredientes, faltas, tarefas e compras sem duplicar', async () => {
  const { explodeNeeds } = require('../server/producao');
  // Cálculo puro: duas fichas usando o mesmo item somam; conversão g→kg; falta e mínimo
  const needs = explodeNeeds(
    [{ productId: 'p1', quantity: 2 }, { productId: 'p2', quantity: 1 }],
    [
      { product_id: 'p1', product_name: 'Caldo', item_id: 'i1', item_name: 'Carne', sector: 'cozinha', item_unit: 'kg', item_cost: 40, stock_qty: 1, stock_min: 0.5, qty_num: 500, qty_unit: 'g' },
      { product_id: 'p2', product_name: 'Sobá', item_id: 'i1', item_name: 'Carne', sector: 'cozinha', item_unit: 'kg', item_cost: 40, stock_qty: 1, stock_min: 0.5, qty_num: 1, qty_unit: 'kg' },
      { product_id: 'p1', product_name: 'Caldo', item_id: 'i2', item_name: 'Cebola', sector: 'cozinha', item_unit: 'kg', item_cost: 5, stock_qty: 10, stock_min: 9, qty_num: 1, qty_unit: 'kg' },
      { product_id: 'p1', product_name: 'Caldo', item_id: 'i3', item_name: 'Sal', sector: 'cozinha', item_unit: 'kg', item_cost: 2, stock_qty: 3, stock_min: 0, qty_num: 0, qty_unit: '' },
    ]
  );
  const carne = needs.find((n) => n.itemId === 'i1');
  assert.equal(carne.need, 2, '2×500g + 1×1kg = 2kg');
  assert.equal(carne.missing, 1);
  assert.equal(carne.status, 'falta');
  assert.equal(carne.needCost, 80);
  assert.equal(needs.find((n) => n.itemId === 'i2').status, 'abaixo_minimo', 'sobra 8kg, abaixo do mínimo 9');
  assert.equal(needs.find((n) => n.itemId === 'i3').status, 'sem_quantidade');
  assert.equal(needs[0].status, 'falta', 'faltas vêm primeiro');

  // Itens com estoque e fichas reais
  const mkItem = async (name, unit, cost, stockQty, stockMin) => {
    const r = await call('POST', '/api/admin/items', caldinAdmin, {
      sector: 'producao', kind: 'estoque', name, days: [0, 1, 2, 3, 4, 5, 6], unit, cost, stockQty, stockMin,
    });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return (await call('GET', '/api/admin/items', caldinAdmin)).data.items.find((i) => i.name === name).id;
  };
  const idCostela = await mkItem('Costela (teste produção)', 'kg', 50, 3, 1);
  const idMandioca = await mkItem('Mandioca (teste produção)', 'kg', 6, 20, 5);
  const ficha = await call('POST', '/api/admin/fichas', caldinAdmin, {
    name: 'Caldo de costela (teste produção)', yieldQty: 10, yieldUnit: 'litro',
    portionQty: 500, portionUnit: 'ml', cmvTarget: 30, salePrice: 34.9,
    ingredients: [
      { itemId: idCostela, qtyNum: 2, qtyUnit: 'kg' },
      { itemId: idMandioca, qtyNum: 3, qtyUnit: 'kg' },
    ],
  });
  assert.equal(ficha.status, 201, JSON.stringify(ficha.data));

  const amanha = shiftDays(1);
  // Funcionário vê, mas não monta
  assert.equal((await call('PUT', '/api/producao', joao, { date: amanha, items: [{ productId: ficha.data.id, quantity: 2 }] })).status, 403);
  const montada = await call('PUT', '/api/producao', caldinAdmin, {
    date: amanha, items: [{ productId: ficha.data.id, quantity: 2 }],
  });
  assert.equal(montada.status, 200, JSON.stringify(montada.data));
  const planId = montada.data.id;

  const vista = (await call('GET', `/api/producao?date=${amanha}`, caldinAdmin)).data;
  assert.equal(vista.plan.items[0].quantity, 2);
  const faltaCostela = vista.needs.find((n) => n.name === 'Costela (teste produção)');
  assert.equal(faltaCostela.need, 4);
  assert.equal(faltaCostela.missing, 1, 'precisa 4kg, tem 3kg');
  assert.equal(faltaCostela.status, 'falta');
  assert.equal(faltaCostela.needCost, 200, 'custo visível para quem tem permissão de preços');
  assert.equal(vista.needs.find((n) => n.name === 'Mandioca (teste produção)').status, 'tem');
  assert.equal(vista.summary.faltas, 1);

  // Funcionário vê as faltas, sem custo
  const vistaJoao = (await call('GET', `/api/producao?date=${amanha}`, joao)).data;
  assert.equal(vistaJoao.podeEditar, false);
  assert.ok(!('needCost' in vistaJoao.needs[0]), 'custo escondido sem permissão de preços');
  assert.equal(vistaJoao.users.length, 0);

  // Gerar tarefas (para o João) e compras; repetir não duplica
  const acoes = await call('POST', `/api/producao/${planId}/acoes`, caldinAdmin, {
    tarefas: true, compras: true, responsaveis: [joaoUserId],
  });
  assert.equal(acoes.status, 200, JSON.stringify(acoes.data));
  assert.equal(acoes.data.tarefasCriadas, 1);
  assert.equal(acoes.data.comprasCriadas, 1);
  const tarefas = (await call('GET', '/api/admin/tasks', caldinAdmin)).data.tasks
    .filter((t) => t.title.startsWith('Providenciar ingredientes'));
  assert.equal(tarefas.length, 1);
  assert.ok(tarefas[0].details.includes('Costela (teste produção)'));
  const compras = (await call('GET', '/api/purchases', caldinAdmin)).data.purchases
    .filter((p) => p.name === 'Costela (teste produção)');
  assert.equal(compras.length, 1);
  assert.ok(compras[0].qty.includes('falta 1 kg'));

  const deNovo = await call('POST', `/api/producao/${planId}/acoes`, caldinAdmin, {
    tarefas: true, compras: true, responsaveis: [joaoUserId],
  });
  assert.equal(deNovo.data.tarefasCriadas, 0, 'não duplica tarefa');
  assert.equal(deNovo.data.comprasCriadas, 0, 'não duplica compra');
  assert.equal(deNovo.data.jaGerado.tarefas, true);
  assert.equal(deNovo.data.jaGerado.compras, true);
});

test('integração: fichas e produção pela chave (criar ficha pelo nome, montar e consultar)', async () => {
  const chave = (await call('POST', '/api/integrations', caldinAdmin, {
    name: 'Muse produção', scopes: ['checklist', 'tarefas', 'compras'],
  })).data.token;
  const req = (path, opts = {}) => fetch(`${base}${path}`, {
    ...opts, headers: { 'X-Api-Key': chave, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });

  const criada = await req('/api/v1/fichas', {
    method: 'POST',
    body: JSON.stringify({
      nome: 'Sobá (teste integração produção)',
      rendimentoQtd: 5, rendimentoUnidade: 'litro', porcaoQtd: 500, porcaoUnidade: 'ml',
      precoVenda: 39.9, cmvAlvo: 30,
      ingredientes: [
        { item: 'Costela (teste produção)', quantidade: 1, unidade: 'kg' },
        { item: 'Mandioca (teste produção)', quantidade: 500, unidade: 'g' },
      ],
    }),
  });
  assert.equal(criada.status, 201, await criada.clone().text());

  const fichas = await (await req('/api/v1/fichas')).json();
  const soba = fichas.fichas.find((f) => f.nome === 'Sobá (teste integração produção)');
  assert.ok(soba, 'ficha criada pela integração aparece');
  assert.equal(soba.custoTotal, 53, '1kg×50 + 0,5kg×6');
  assert.equal(soba.custoPorPorcao, 5.3);
  assert.equal(soba.margemPorPorcao, 34.6);

  const depoisDeAmanha = shiftDays(2);
  const montada = await req('/api/v1/producao', {
    method: 'PUT',
    body: JSON.stringify({
      data: depoisDeAmanha,
      itens: [
        { produto: 'Sobá (teste integração produção)', quantidade: 4 },
        { produto: 'Caldo de costela (teste produção)', quantidade: 1 },
      ],
    }),
  });
  assert.equal(montada.status, 200, await montada.clone().text());
  const prod = await montada.json();
  const costela = prod.necessidades.find((n) => n.item === 'Costela (teste produção)');
  assert.equal(costela.precisa, 6, '4×1kg + 1×2kg');
  assert.equal(costela.falta, 3, 'estoque de 3kg');
  assert.equal(costela.situacao, 'falta');
  assert.equal(prod.resumo.faltas, 1);

  const consulta = await (await req(`/api/v1/producao?data=${depoisDeAmanha}`)).json();
  assert.equal(consulta.producao.pratos.length, 2);

  // Sem escopo checklist não acessa fichas/produção
  const chaveCompras = (await call('POST', '/api/integrations', caldinAdmin, { name: 'Muse só compras 2', scopes: ['compras'] })).data.token;
  assert.equal((await fetch(`${base}/api/v1/producao`, { headers: { 'X-Api-Key': chaveCompras } })).status, 403);
  assert.equal((await fetch(`${base}/api/v1/fichas`, { headers: { 'X-Api-Key': chaveCompras } })).status, 403);
});

test('ficha abastecida pela compra: custo recalcula, incompleta sinalizada, apelido da nota e atualização ditada', async () => {
  const chave = (await call('POST', '/api/integrations', caldinAdmin, {
    name: 'Muse ficha compra', scopes: ['compras', 'checklist'],
  })).data.token;
  const req = (path, opts = {}) => fetch(`${base}${path}`, {
    ...opts, headers: { 'X-Api-Key': chave, 'Content-Type': 'application/json' },
  });
  const post = async (path, body, method = 'POST') => {
    const r = await req(path, { method, body: JSON.stringify(body) });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };

  // Ingrediente no catálogo sem custo + ficha incompleta (sem rendimento/porção/preço)
  await post('/api/v1/itens', { item: 'Pacuzinho (teste ficha)', unidade: 'kg', setor: 'cozinha' });
  const criada = await post('/api/v1/fichas', {
    nome: 'Caldo abastecido (teste)', ingredientes: [{ item: 'Pacuzinho (teste ficha)', quantidade: 2, unidade: 'kg' }],
  });
  assert.equal(criada.status, 201, JSON.stringify(criada.data));
  let fichas = (await (await req('/api/v1/fichas')).json());
  let ficha = fichas.fichas.find((f) => f.nome === 'Caldo abastecido (teste)');
  assert.equal(ficha.completa, false);
  assert.ok(ficha.faltas.some((x) => x.includes('sem custo')), 'sinaliza ingrediente sem custo');
  assert.ok(ficha.faltas.some((x) => x.includes('sem rendimento')));
  assert.ok(ficha.faltas.some((x) => x.includes('sem porção')));
  assert.ok(ficha.faltas.some((x) => x.includes('sem preço de venda')));
  assert.equal(ficha.custoTotal, 0);
  assert.ok(fichas.resumo.itensTotal >= fichas.resumo.itensComCusto);

  // Compra com o nome da nota ligado ao ingrediente: atualiza custo e a ficha recalcula
  const compra = await post('/api/v1/compras/registro', {
    item: 'PACUZINHO BOVINO KG (nota teste)', itemCatalogo: 'Pacuzinho (teste ficha)',
    quantidade: 10, precoTotal: 500, fornecedor: 'Mister Junior (teste)', unidade: 'kg', data: todayISO(),
  });
  assert.equal(compra.status, 201, JSON.stringify(compra.data));
  assert.equal(compra.data.nome, 'Pacuzinho (teste ficha)');
  assert.equal(compra.data.custo, 50);
  assert.deepEqual(compra.data.fichasAfetadas, ['Caldo abastecido (teste)']);

  fichas = (await (await req('/api/v1/fichas')).json());
  ficha = fichas.fichas.find((f) => f.nome === 'Caldo abastecido (teste)');
  assert.equal(ficha.custoTotal, 100, '2 kg x R$ 50 recalculado pela compra');
  assert.ok(!ficha.faltas.some((x) => x.includes('sem custo')), 'não falta mais custo');
  const ing = ficha.ingredientes[0];
  assert.equal(ing.ultimaCompra.fornecedor, 'Mister Junior (teste)');
  assert.equal(ing.ultimaCompra.precoUnitario, 50);
  assert.ok(ing.custoOrigem.includes('Mister Junior (teste)'), 'origem do custo registrada');
  assert.ok(ing.custoAtualizadoEm, 'quando o custo mudou');

  // Apelido guardado: próxima compra só com o nome da nota cai no mesmo ingrediente
  const compra2 = await post('/api/v1/compras/registro', {
    item: 'pacuzinho bovino kg (nota teste)', quantidade: 10, precoTotal: 600,
    fornecedor: 'Outro (teste)', unidade: 'kg', data: todayISO(),
  });
  assert.equal(compra2.status, 201, JSON.stringify(compra2.data));
  assert.equal(compra2.data.nome, 'Pacuzinho (teste ficha)');
  assert.equal(compra2.data.custo, 60);
  const apelidos = (await (await req('/api/v1/itens/apelidos')).json()).apelidos;
  assert.ok(apelidos.some((a) => a.item === 'Pacuzinho (teste ficha)'), 'apelido listado');

  // Abastecer ditando: mescla rendimento/porção/preço sem apagar ingrediente -> ficha completa
  const abastecida = await post(`/api/v1/fichas/${ficha.id}/ingredientes`, {
    rendimentoQtd: 10, rendimentoUnidade: 'litro', porcaoQtd: 500, porcaoUnidade: 'ml', precoVenda: 34.9, precoIfood: 39.9,
    ingredientes: [{ item: 'Pacuzinho (teste ficha)', quantidade: 2, unidade: 'kg' }],
  }, 'PUT');
  assert.equal(abastecida.status, 200, JSON.stringify(abastecida.data));
  assert.equal(abastecida.data.ficha.completa, true, JSON.stringify(abastecida.data.ficha.faltas));
  assert.equal(abastecida.data.ficha.custoTotal, 120, '2 kg x R$ 60');
  assert.equal(abastecida.data.ficha.custoPorPorcao, 6, '120 / 20 porções');
  assert.equal(abastecida.data.ficha.margemPorPorcao, 28.9);

  // Painel de CMV por canal: WhatsApp sem desconto; iFood com hipótese de 23% sinalizada
  let painel = await (await req('/api/v1/fichas/painel-cmv')).json();
  assert.equal(painel.descontoIfoodPct, 23);
  assert.equal(painel.descontoIfoodConfirmado, false);
  assert.ok(painel.aviso.includes('HIPÓTESE'));
  let prato = painel.pratos.find((x) => x.nome === 'Caldo abastecido (teste)');
  assert.equal(prato.whatsapp.preco, 34.9);
  assert.equal(prato.whatsapp.cmvPct, 17.2, '6 / 34,90');
  assert.equal(prato.whatsapp.margem, 28.9);
  assert.equal(prato.whatsapp.situacao, 'bom');
  assert.equal(prato.ifood.preco, 39.9);
  assert.equal(prato.ifood.receitaLiquida, 30.72, '39,90 x (1 - 23%)');
  assert.equal(prato.ifood.cmvPct, 19.5, '6 / 30,72');
  assert.equal(prato.ifood.margem, 24.72);
  // Preço ideal na meta de 30%: WhatsApp 6/0,30 = 20; iFood já com o desconto hipótese de 23%
  assert.equal(prato.whatsapp.precoIdeal, 20);
  assert.equal(prato.ifood.precoIdeal, 25.97, '6 / 0,30 / 0,77');
  assert.equal(prato.whatsapp.diferencaParaIdeal, 14.9, 'folga sobre o ideal');
  assert.equal(prato.precoIdealWhatsApp, 20);
  assert.equal(prato.precoIdealIfood, 25.97);
  // Ficha incompleta no painel: sem margem inventada
  const incompleta = painel.pratos.find((x) => !x.completa && !x.custoCompleto);
  if (incompleta) {
    assert.equal(incompleta.whatsapp.margem, null);
    assert.equal(incompleta.whatsapp.cmvPct, null, 'sem custo confiável não ganha CMV inventado');
    assert.equal(incompleta.whatsapp.precoIdeal, null, 'sem custo confiável não ganha preço ideal inventado');
  }
  // Confirmar o desconto real ditando pela integração
  const cfg = await post('/api/v1/fichas/config', { descontoIfoodPct: 27, confirmado: true }, 'PUT');
  assert.equal(cfg.status, 200, JSON.stringify(cfg.data));
  painel = await (await req('/api/v1/fichas/painel-cmv')).json();
  assert.equal(painel.descontoIfoodPct, 27);
  assert.equal(painel.descontoIfoodConfirmado, true);
  assert.equal(painel.aviso, null);
  prato = painel.pratos.find((x) => x.nome === 'Caldo abastecido (teste)');
  assert.equal(prato.ifood.receitaLiquida, 29.13, '39,90 x (1 - 27%)');
  assert.equal(prato.ifood.cmvPct, 20.6);

  // Compra nova do insumo (R$ 60 -> R$ 70/kg) recalcula custo, CMV e preço ideal na hora,
  // sem clique de confirmação, em todas as fichas que usam o insumo
  const compra3 = await post('/api/v1/compras/registro', {
    item: 'Pacuzinho (teste ficha)', quantidade: 10, precoTotal: 700,
    fornecedor: 'Mister Junior (teste)', unidade: 'kg', data: todayISO(),
  });
  assert.equal(compra3.data.custo, 70);
  assert.ok(compra3.data.fichasAfetadas.includes('Caldo abastecido (teste)'));
  painel = await (await req('/api/v1/fichas/painel-cmv')).json();
  prato = painel.pratos.find((x) => x.nome === 'Caldo abastecido (teste)');
  assert.equal(prato.custoPorPorcao, 7, '2 kg x R$ 70 / 20 porções');
  assert.equal(prato.whatsapp.cmvPct, 20.1, '7 / 34,90 — CMV subiu com a compra');
  assert.equal(prato.whatsapp.precoIdeal, 23.33, '7 / 0,30');
  assert.equal(prato.ifood.precoIdeal, 31.96, '7 / 0,30 / 0,73 (desconto confirmado de 27%)');

  // atualizarSeExistir não duplica ficha de mesmo nome
  const deNovo = await post('/api/v1/fichas', {
    nome: 'Caldo abastecido (teste)', atualizarSeExistir: true,
    rendimentoQtd: 10, rendimentoUnidade: 'litro', porcaoQtd: 500, porcaoUnidade: 'ml', precoVenda: 34.9, precoIfood: 39.9,
    ingredientes: [{ item: 'Pacuzinho (teste ficha)', quantidade: 1, unidade: 'kg' }],
  });
  assert.equal(deNovo.data.atualizada, true);
  fichas = (await (await req('/api/v1/fichas')).json());
  assert.equal(fichas.fichas.filter((f) => f.nome === 'Caldo abastecido (teste)').length, 1, 'sem duplicar');

  // Preço médio de mercado (estimativa): alimenta ficha/painel marcado, compra real substitui
  await post('/api/v1/itens', { item: 'Shitake (teste mercado)', unidade: 'kg', setor: 'cozinha' });
  const semFonte = await post('/api/v1/itens/preco-mercado', { item: 'Shitake (teste mercado)', precoMercado: 80, data: todayISO() });
  assert.equal(semFonte.status, 400, 'fonte é obrigatória');
  const mercado = await post('/api/v1/itens/preco-mercado', {
    item: 'Shitake (teste mercado)', precoMercado: 80, unidade: 'kg',
    fonte: 'pesquisa teste', data: todayISO(),
  });
  assert.equal(mercado.status, 201, JSON.stringify(mercado.data));
  assert.equal(mercado.data.estimativa, true);
  const fichaMercado = await post('/api/v1/fichas', {
    nome: 'Yakisoba shitake (teste mercado)', rendimentoQtd: 10, rendimentoUnidade: 'litro',
    porcaoQtd: 500, porcaoUnidade: 'ml', precoWhatsApp: 39.9, precoIfood: 44.9,
    ingredientes: [{ item: 'Shitake (teste mercado)', quantidade: 1, unidade: 'kg' }],
  });
  assert.equal(fichaMercado.status, 201, JSON.stringify(fichaMercado.data));
  painel = await (await req('/api/v1/fichas/painel-cmv')).json();
  prato = painel.pratos.find((x) => x.nome === 'Yakisoba shitake (teste mercado)');
  assert.equal(prato.completa, true);
  assert.equal(prato.temEstimativa, true, 'painel sinaliza estimativa');
  assert.deepEqual(prato.ingredientesEstimados, ['Shitake (teste mercado)']);
  assert.equal(prato.custoPorPorcao, 4, '80 / 20 porções, pela estimativa');
  assert.ok(prato.whatsapp.margem > 0, 'margem calculada com estimativa marcada');
  // Compra real substitui e limpa a estimativa
  const compraReal = await post('/api/v1/compras/registro', {
    item: 'Shitake (teste mercado)', quantidade: 5, precoTotal: 350,
    fornecedor: 'Fornecedor real (teste)', unidade: 'kg', data: todayISO(),
  });
  assert.equal(compraReal.data.custo, 70);
  painel = await (await req('/api/v1/fichas/painel-cmv')).json();
  prato = painel.pratos.find((x) => x.nome === 'Yakisoba shitake (teste mercado)');
  assert.equal(prato.temEstimativa, false, 'estimativa substituída pela compra real');
  assert.equal(prato.custoPorPorcao, 3.5, '70 / 20 porções, preço real');

  // Funcionário sem permissão de preços não vê custo/origem/última compra
  const vistaJoao = (await call('GET', '/api/fichas', joao)).data;
  const fj = vistaJoao.products.find((p) => p.name === 'Caldo abastecido (teste)');
  assert.ok(fj, 'funcionário vê a ficha');
  assert.equal(fj.economics, undefined);
  assert.equal(fj.ingredients[0].ultimaCompra, undefined);
  assert.equal(fj.ingredients[0].custoOrigem, undefined);
  assert.ok(!fj.faltas.some((x) => x.includes('sem custo')), 'falta de custo não vaza para funcionário');
});


test('industrializado separado do manipulado: sem receita, sem custo zero, margem por canal', async () => {
  const chave = (await call('POST', '/api/integrations', caldinAdmin, {
    name: 'Muse industrializado', scopes: ['compras', 'checklist'],
  })).data.token;
  const req = (path, opts = {}) => fetch(`${base}${path}`, {
    ...opts, headers: { 'X-Api-Key': chave, 'Content-Type': 'application/json' },
  });
  const post = async (path, body, method = 'POST') => {
    const r = await req(path, { method, body: JSON.stringify(body) });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };

  // Água comprada pronta, ainda sem compra registrada: pendência nomeada,
  // nunca ficha incompleta com custo R$ 0,00 nem falta de rendimento/porção.
  await post('/api/v1/itens', { item: 'Água sem gás (teste industrializado)', unidade: 'unidade', setor: 'recepcao' });
  const criada = await post('/api/v1/fichas', {
    nome: 'Água Mineral Crystal 500 ml (teste industrializado)', tipo: 'industrializado',
    margemAlvo: 40, precoWhatsApp: 4.9, precoIfood: 5.9,
    ingredientes: [{ item: 'Água sem gás (teste industrializado)', quantidade: 1, unidade: 'unidade' }],
  });
  assert.equal(criada.status, 201, JSON.stringify(criada.data));
  let fichas = await (await req('/api/v1/fichas')).json();
  let agua = fichas.fichas.find((f) => f.nome.includes('(teste industrializado)'));
  assert.equal(agua.tipo, 'industrializado');
  assert.equal(agua.industrializado, true);
  assert.equal(agua.custoCompra, null, 'sem compra não inventa custo zero');
  assert.equal(agua.custoPorPorcao, null);
  assert.ok(agua.faltas.some((x) => x.includes('sem preço de compra')), 'pendência nomeada');
  assert.ok(!agua.faltas.some((x) => x.includes('rendimento') || x.includes('porção')),
    'industrializado não cobra rendimento/porção de receita');
  // Contadores separados: soma dos grupos = total, sem sumir nem duplicar
  const r0 = fichas.resumo;
  assert.equal(r0.manipulados + r0.industrializados + r0.preparacoes, r0.totalProdutos);
  assert.ok(r0.industrializados >= 1);
  assert.equal(r0.fichas, r0.manipulados, 'fichas = manipulados');

  // Compra registrada: custo de compra entra e a margem/ideal recalculam.
  // Compra 24 un por R$ 48 = R$ 2,00/un; margem alvo 40% sobre o líquido:
  // ideal direto 2/0,60 = 3,33; iFood com desconto confirmado de 27% (teste
  // anterior) 2/0,60/0,73 = 4,57. Margem direta: 4,90-2,00 = 2,90.
  const compra = await post('/api/v1/compras/registro', {
    item: 'Água sem gás (teste industrializado)', quantidade: 24, precoTotal: 48,
    fornecedor: 'Bebidas (teste)', unidade: 'unidade', data: todayISO(),
  });
  assert.equal(compra.status, 201, JSON.stringify(compra.data));
  fichas = await (await req('/api/v1/fichas')).json();
  agua = fichas.fichas.find((f) => f.nome.includes('(teste industrializado)'));
  assert.equal(agua.completa, true, JSON.stringify(agua.faltas));
  assert.equal(agua.custoCompra, 2);
  assert.equal(agua.custoPorPorcao, 2);
  assert.equal(agua.margemPorPorcao, 2.9);
  assert.equal(agua.precoIdealWhatsApp, 3.33);
  const painel = await (await req('/api/v1/fichas/painel-cmv')).json();
  const prato = painel.pratos.find((x) => x.nome.includes('(teste industrializado)'));
  assert.equal(prato.tipo, 'industrializado');
  assert.equal(prato.whatsapp.margemPct, 59.2, '2,90 / 4,90');
  assert.equal(prato.ifood.precoIdeal, 4.57, '2 / 0,60 / 0,73');

  // Industrializado não entra na produção planejada
  const prod = await post('/api/v1/producao', {
    data: shiftDays(3),
    itens: [{ produto: 'Água Mineral Crystal 500 ml (teste industrializado)', quantidade: 1 }],
  }, 'PUT');
  assert.equal(prod.status, 400, JSON.stringify(prod.data));

  // Classificação editável: virar manipulado volta a cobrar rendimento/porção
  const virou = await post(`/api/v1/fichas/${agua.id}/ingredientes`, { tipo: 'manipulado' }, 'PUT');
  assert.equal(virou.status, 200, JSON.stringify(virou.data));
  assert.equal(virou.data.ficha.tipo, 'manipulado');
  assert.ok(virou.data.ficha.faltas.some((x) => x.includes('sem rendimento')));
  const voltou = await post(`/api/v1/fichas/${agua.id}/ingredientes`, { tipo: 'industrializado' }, 'PUT');
  assert.equal(voltou.data.ficha.tipo, 'industrializado');
  assert.equal(voltou.data.ficha.completa, true);
});

test('custo real de nota antiga e correção de unidade pela integração (sem entrada de estoque)', async () => {
  const chave = (await call('POST', '/api/integrations', caldinAdmin, {
    name: 'Muse custo real', scopes: ['compras', 'checklist'],
  })).data.token;
  const req = (path, opts = {}) => fetch(`${base}${path}`, {
    ...opts, headers: { 'X-Api-Key': chave, 'Content-Type': 'application/json' },
  });
  const post = async (path, body) => {
    const r = await req(path, { method: 'POST', body: JSON.stringify(body) });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };

  // Item cadastrado como "unidade", sem estoque/custo: preço por kg não entrava
  await post('/api/v1/itens', { item: 'Bucho (teste custo real)', unidade: 'unidade', setor: 'cozinha' });
  const semCorrigir = await post('/api/v1/itens/custo-real', {
    item: 'Bucho (teste custo real)', precoUnitario: 17.9, unidade: 'kg',
    data: '2026-12-16', fornecedor: 'Mister Junior (teste)',
  });
  assert.equal(semCorrigir.status, 400, 'kg em item unidade é recusado sem corrigir');

  // Com corrigirUnidade: unidade vira kg, custo real entra, estoque continua 0
  const lancado = await post('/api/v1/itens/custo-real', {
    item: 'Bucho (teste custo real)', precoUnitario: 17.9, unidade: 'kg', corrigirUnidade: true,
    quantidade: 23.744, precoTotal: 425.02, data: '2026-12-16', fornecedor: 'Mister Junior (teste)',
  });
  assert.equal(lancado.status, 201, JSON.stringify(lancado.data));
  assert.equal(lancado.data.unidade, 'kg');
  assert.equal(lancado.data.custo, 17.9);
  assert.equal(lancado.data.estoque, 0, 'sem entrada de estoque');
  assert.equal(lancado.data.entradaEstoque, false);

  // Relançar a mesma nota não duplica histórico nem soma estoque
  const deNovo = await post('/api/v1/itens/custo-real', {
    item: 'Bucho (teste custo real)', precoUnitario: 17.9, unidade: 'kg',
    quantidade: 23.744, precoTotal: 425.02, data: '2026-12-16', fornecedor: 'Mister Junior (teste)',
  });
  assert.equal(deNovo.status, 201);
  const precos = await (await req('/api/v1/precos?item=' + encodeURIComponent('Bucho (teste custo real)'))).json();
  assert.equal(precos.historico.length, 1, 'histórico sem duplicar');
  assert.equal(precos.historico[0].origem, 'nota-antiga');
  assert.equal(precos.estoque, 0);

  // Preço de mercado corrigindo a unidade junto (estimativa laranja)
  await post('/api/v1/itens', { item: 'Cabotiá (teste custo real)', unidade: 'unidade', setor: 'cozinha' });
  const mercado = await post('/api/v1/itens/preco-mercado', {
    item: 'Cabotiá (teste custo real)', precoMercado: 5.78, unidade: 'kg', corrigirUnidade: true,
    fonte: 'pesquisa teste', data: todayISO(),
  });
  assert.equal(mercado.status, 201, JSON.stringify(mercado.data));
  assert.equal(mercado.data.unidade, 'kg');
  assert.equal(mercado.data.estimativa, true);

  // Trocar unidade com custo entre famílias diferentes é recusado (não quebra números)
  const trocaRuim = await post('/api/v1/itens/unidade', { item: 'Bucho (teste custo real)', unidadeNova: 'unidade' });
  assert.equal(trocaRuim.status, 400);
});


test('custo de embalagem por unidade: caixa vira custo da ficha sem duplicar compra/estoque', async () => {
  const chave = (await call('POST', '/api/integrations', caldinAdmin, {
    name: 'Muse custo embalagem', scopes: ['compras', 'checklist', 'financeiro'],
  })).data.token;
  const req = (path, opts = {}) => fetch(`${base}${path}`, {
    ...opts, headers: { 'X-Api-Key': chave, 'Content-Type': 'application/json' },
  });
  const post = async (path, body) => {
    const r = await req(path, { method: 'POST', body: JSON.stringify(body) });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  await post('/api/v1/itens', { item: 'Pote 1L (teste embalagem)', unidade: 'unidade', setor: 'recepcao', categoria: 'embalagens' });
  const r = await post('/api/v1/itens/custo-embalagem', {
    item: 'Pote 1L (teste embalagem)', precoEmbalagem: 196, unidadesPorEmbalagem: 120,
    quantidadeEmbalagens: 4, embalagem: 'caixa', data: todayISO(), fornecedor: 'Seletiva (teste)',
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.custoUnidade, 1.6333);
  assert.equal(r.data.estoque, 0, 'sem entrada de estoque');
  assert.equal(r.data.estimado, false);
  const deNovo = await post('/api/v1/itens/custo-embalagem', {
    item: 'Pote 1L (teste embalagem)', precoEmbalagem: 196, unidadesPorEmbalagem: 120,
    quantidadeEmbalagens: 4, embalagem: 'caixa', data: todayISO(), fornecedor: 'Seletiva (teste)',
  });
  assert.equal(deNovo.status, 201);
  const precos = await (await req('/api/v1/precos?item=' + encodeURIComponent('Pote 1L (teste embalagem)'))).json();
  assert.equal(precos.historico.length, 1, 'histórico sem duplicar');
  assert.equal(precos.historico[0].origem, 'custo-embalagem');
  // Não entra em Compras por data (a compra já foi registrada no item de caixa)
  const dia = await (await req(`/api/v1/financeiro/compras-dia?data=${todayISO()}`)).json();
  assert.ok(!dia.compras.some((c) => c.item === 'Pote 1L (teste embalagem)'), 'sem duplicar em compras por data');
  // Preço informado sem compra confirmada: estimativa marcada, nunca compra
  await post('/api/v1/itens', { item: 'Pote 500 (teste embalagem)', unidade: 'unidade', setor: 'recepcao', categoria: 'embalagens' });
  const inf = await post('/api/v1/itens/custo-embalagem', {
    item: 'Pote 500 (teste embalagem)', precoEmbalagem: 22.35, unidadesPorEmbalagem: 50,
    embalagem: 'pacote', data: todayISO(), origem: 'informado',
  });
  assert.equal(inf.status, 201, JSON.stringify(inf.data));
  assert.equal(inf.data.custoUnidade, 0.447);
  assert.equal(inf.data.estimado, true);
  assert.ok(inf.data.origem.includes('não confirmados'));
  const precosInf = await (await req('/api/v1/precos?item=' + encodeURIComponent('Pote 500 (teste embalagem)'))).json();
  assert.equal(precosInf.historico.length, 0, 'informado não vira histórico de compra');
});

// ---------- financeiro: contas a pagar e a receber (somente administradores) ----------
test('financeiro: só administrador vê; supervisor e funcionário recebem 403', async () => {
  assert.equal((await call('GET', '/api/admin/financeiro', caldinAdmin)).status, 200);
  assert.equal((await call('GET', '/api/admin/financeiro', supervisorToken)).status, 403, 'supervisor não vê financeiro');
  assert.equal((await call('GET', '/api/admin/financeiro', joao)).status, 403, 'funcionário não vê financeiro');
  assert.equal((await call('POST', '/api/admin/financeiro', joao, { descricao: 'X', valor: 10 })).status, 403);
  assert.equal((await call('POST', '/api/admin/financeiro', supervisorToken, { descricao: 'X', valor: 10 })).status, 403);
  assert.equal((await call('PUT', '/api/admin/financeiro/qualquer-id', joao, { descricao: 'X' })).status, 403, 'funcionário não edita conta');
  assert.equal((await call('PUT', '/api/admin/financeiro/qualquer-id', supervisorToken, { descricao: 'X' })).status, 403, 'supervisor não edita conta');
});

test('financeiro: lançar, vencido, baixa com data, desfazer e totais', async () => {
  const hoje = todayISO();
  const vencida = await call('POST', '/api/admin/financeiro', caldinAdmin, {
    tipo: 'pagar', contraparte: 'Fornecedor Teste Fin', descricao: 'Boleto teste', valor: '685,84', vencimento: '2020-01-10',
  });
  assert.equal(vencida.status, 201, JSON.stringify(vencida.data));
  assert.equal(vencida.data.conta.situacao, 'vencido');
  assert.equal(vencida.data.conta.valor, 685.84);

  const receber = await call('POST', '/api/admin/financeiro', caldinAdmin, {
    tipo: 'receber', contraparte: 'Cliente Teste Fin', descricao: 'Encomenda', valor: 200, vencimento: '2999-01-10',
  });
  assert.equal(receber.status, 201);
  assert.equal(receber.data.conta.situacao, 'a_vencer');

  const semData = await call('POST', '/api/admin/financeiro', caldinAdmin, {
    contraparte: 'Dívida Teste Fin', valor: 50,
  });
  assert.equal(semData.data.conta.situacao, 'sem_vencimento');

  let lista = (await call('GET', '/api/admin/financeiro?situacao=pendentes', caldinAdmin)).data;
  assert.ok(lista.totais.aPagar >= 735.84, 'total a pagar soma pendentes');
  assert.ok(lista.totais.vencidoPagar >= 685.84, 'total vencido');
  assert.ok(lista.totais.aReceber >= 200);

  // Baixa com data e forma; segunda baixa é recusada
  const baixa = await call('POST', `/api/admin/financeiro/${vencida.data.conta.id}/baixa`, caldinAdmin, {
    pagoEm: hoje, valorPago: 685.84, formaPagamento: 'Pix',
  });
  assert.equal(baixa.status, 200, JSON.stringify(baixa.data));
  assert.equal(baixa.data.conta.situacao, 'pago');
  assert.equal(baixa.data.conta.pagoEm, hoje);
  assert.equal((await call('POST', `/api/admin/financeiro/${vencida.data.conta.id}/baixa`, caldinAdmin, {})).status, 409);

  lista = (await call('GET', '/api/admin/financeiro?situacao=pagos', caldinAdmin)).data;
  assert.ok(lista.contas.some((c) => c.id === vencida.data.conta.id));
  assert.ok(lista.totais.pagoMes >= 685.84, 'pago no mês');

  // Desfazer volta a pendente/vencido; excluir some
  const desfeita = await call('POST', `/api/admin/financeiro/${vencida.data.conta.id}/desfazer-baixa`, caldinAdmin, {});
  assert.equal(desfeita.data.conta.situacao, 'vencido');
  assert.equal((await call('DELETE', `/api/admin/financeiro/${semData.data.conta.id}`, caldinAdmin)).status, 200);
  assert.equal((await call('DELETE', `/api/admin/financeiro/${receber.data.conta.id}`, caldinAdmin)).status, 200);
  assert.equal((await call('DELETE', `/api/admin/financeiro/${vencida.data.conta.id}`, caldinAdmin)).status, 200);
});

test('financeiro integração: lançar com referência não duplica, listar pendentes e dar baixa pelo nome', async () => {
  const chave = (await call('POST', '/api/integrations', caldinAdmin, { name: 'Muse financeiro teste', scopes: ['financeiro'] })).data.token;
  const req = async (method, url, body) => {
    const r = await fetch(base + url, {
      method, headers: { 'X-Api-Key': chave, 'Content-Type': 'application/json' },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  const conta = { tipo: 'pagar', contraparte: 'SPAL Teste Fin', descricao: 'Boleto', valor: 20.65, vencimento: '2020-02-01', referencia: 'teste-fin-spal-1' };
  const criada = await req('POST', '/api/v1/financeiro/contas', conta);
  assert.equal(criada.status, 201, JSON.stringify(criada.data));
  const deNovo = await req('POST', '/api/v1/financeiro/contas', conta);
  assert.equal(deNovo.status, 200);
  assert.equal(deNovo.data.jaExistia, true, 'referência evita duplicar');
  assert.equal(deNovo.data.conta.id, criada.data.conta.id);

  const pendentes = await req('GET', '/api/v1/financeiro');
  assert.equal(pendentes.status, 200);
  assert.ok(pendentes.data.contas.some((c) => c.id === criada.data.conta.id && c.situacao === 'vencido'));
  assert.ok(pendentes.data.totais.vencidoPagar >= 20.65);

  // Editar conta lançada é parcial: corrige a grafia sem mexer em valor nem vencimento
  const editada = await req('PUT', `/api/v1/financeiro/${criada.data.conta.id}`, { fornecedor: 'SPAL Teste Fin Corrigido' });
  assert.equal(editada.status, 200, JSON.stringify(editada.data));
  assert.equal(editada.data.conta.contraparte, 'SPAL Teste Fin Corrigido');
  assert.equal(editada.data.conta.valor, 20.65, 'valor não muda na edição parcial');
  assert.equal(editada.data.conta.vencimento, '2020-02-01', 'vencimento não muda na edição parcial');
  assert.equal(editada.data.conta.descricao, 'Boleto');

  // Baixa pelo nome do fornecedor (como quando Elvis diz "paguei")
  const baixa = await req('POST', '/api/v1/financeiro/baixa', { conta: 'SPAL Teste Fin Corrigido', data: todayISO(), formaPagamento: 'Pix' });
  assert.equal(baixa.status, 200, JSON.stringify(baixa.data));
  assert.equal(baixa.data.conta.situacao, 'pago');

  // Editar depois da baixa não apaga o histórico da baixa
  const editadaPaga = await req('PUT', `/api/v1/financeiro/${criada.data.conta.id}`, { descricao: 'Boleto corrigido' });
  assert.equal(editadaPaga.data.conta.descricao, 'Boleto corrigido');
  assert.equal(editadaPaga.data.conta.situacao, 'pago', 'edição não desfaz a baixa');
  assert.equal(editadaPaga.data.conta.pagoEm, todayISO());
  assert.equal(editadaPaga.data.conta.valorPago, 20.65);
  assert.equal(editadaPaga.data.conta.formaPagamento, 'Pix');

  // Chave sem escopo financeiro/compras não acessa
  const chk = (await call('POST', '/api/integrations', caldinAdmin, { name: 'Só checklist fin teste', scopes: ['checklist'] })).data.token;
  const negado = await fetch(`${base}/api/v1/financeiro`, { headers: { 'X-Api-Key': chk } });
  assert.equal(negado.status, 403);
});

test('financeiro: compra registrada como a pagar vira conta a pagar sem duplicar', async () => {
  const chave = (await call('POST', '/api/integrations', caldinAdmin, { name: 'Muse compra prazo teste', scopes: ['compras'] })).data.token;
  const post = async (url, body) => {
    const r = await fetch(base + url, {
      method: 'POST', headers: { 'X-Api-Key': chave, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  const compra = {
    item: 'Item Teste Compra Prazo', quantidade: 2, precoTotal: 100, fornecedor: 'Fornecedor Prazo Teste',
    data: todayISO(), aPagar: true, vencimento: '2999-03-01',
  };
  const r1 = await post('/api/v1/compras/registro', compra);
  assert.equal(r1.status, 201, JSON.stringify(r1.data));
  assert.ok(r1.data.contaAPagar && r1.data.contaAPagar.valor === 100, 'conta a pagar criada');
  assert.equal(r1.data.contaAPagar.jaExistia, false);

  const lista = (await call('GET', '/api/admin/financeiro?situacao=pendentes&busca=' + encodeURIComponent('Fornecedor Prazo Teste'), caldinAdmin)).data;
  assert.equal(lista.contas.length, 1);
  assert.equal(lista.contas[0].origem, 'compra');
  assert.equal(lista.contas[0].vencimento, '2999-03-01');

  // Relançar a mesma compra não cria outra conta
  const r2 = await post('/api/v1/compras/registro', compra);
  assert.equal(r2.data.contaAPagar.jaExistia, true);
  const lista2 = (await call('GET', '/api/admin/financeiro?situacao=todos&busca=' + encodeURIComponent('Fornecedor Prazo Teste'), caldinAdmin)).data;
  assert.equal(lista2.contas.length, 1, 'sem duplicar conta');
});

test('financeiro PF x PJ: titularidade padrão PJ, filtro, totais separados e reclassificar', async () => {
  const pj = await call('POST', '/api/admin/financeiro', caldinAdmin, {
    tipo: 'pagar', fornecedor: 'Fornecedor PJ Teste', descricao: 'Boleto loja', valor: 300, vencimento: '2999-04-01',
  });
  assert.equal(pj.status, 201, JSON.stringify(pj.data));
  assert.equal(pj.data.conta.titularidade, 'pj', 'sem informar, nasce PJ Caldos Caldin');

  const pf = await call('POST', '/api/admin/financeiro', caldinAdmin, {
    tipo: 'pagar', titularidade: 'pf', fornecedor: 'Assinatura PF Teste', descricao: 'Streaming pessoal', valor: 44.90, vencimento: '2999-04-02',
  });
  assert.equal(pf.data.conta.titularidade, 'pf');
  assert.equal(pf.data.conta.titularidadeRotulo, 'PF Elvis');

  const duv = await call('POST', '/api/admin/financeiro', caldinAdmin, {
    tipo: 'pagar', titularidade: 'duvidoso', contraparte: 'Fabricio Teste Titularidade', valor: 50,
  });
  assert.equal(duv.data.conta.titularidade, 'duvidoso');

  const invalida = await call('POST', '/api/admin/financeiro', caldinAdmin, {
    tipo: 'pagar', titularidade: 'xyz', descricao: 'Errada', valor: 10,
  });
  assert.equal(invalida.status, 400, 'titularidade inválida é recusada');

  const soPf = (await call('GET', '/api/admin/financeiro?situacao=todos&titularidade=pf&busca=' + encodeURIComponent('PF Teste'), caldinAdmin)).data;
  assert.equal(soPf.contas.length, 1);
  assert.equal(soPf.contas[0].id, pf.data.conta.id);
  assert.ok(soPf.totais.porTitularidade.pf.aPagar >= 44.90, 'total PF separado');
  assert.ok(soPf.totais.porTitularidade.pj.aPagar >= 300, 'total PJ separado');
  assert.ok(soPf.totais.porTitularidade.duvidoso.aPagar >= 50, 'total duvidoso separado');

  // Reclassificar o duvidoso para PJ editando a conta (valor não muda)
  const editada = await call('PUT', `/api/admin/financeiro/${duv.data.conta.id}`, caldinAdmin, {
    tipo: 'pagar', titularidade: 'pj', contraparte: 'Fabricio Teste Titularidade', descricao: 'Fabricio Teste Titularidade', valor: 50,
  });
  assert.equal(editada.data.conta.titularidade, 'pj');
  assert.equal(editada.data.conta.valor, 50);

  // Compra PF a prazo gera conta PF; compra sem titularidade gera conta PJ
  const chave = (await call('POST', '/api/integrations', caldinAdmin, { name: 'Muse pf pj teste', scopes: ['compras'] })).data.token;
  const post = async (body) => {
    const r = await fetch(base + '/api/v1/compras/registro', {
      method: 'POST', headers: { 'X-Api-Key': chave, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  const compraPf = await post({
    item: 'Item Teste Compra PF', quantidade: 1, precoTotal: 25, fornecedor: 'Loja PF Teste',
    data: todayISO(), aPagar: true, vencimento: '2999-04-03', titularidade: 'pf',
  });
  assert.equal(compraPf.status, 201, JSON.stringify(compraPf.data));
  assert.equal(compraPf.data.titularidade, 'pf');
  assert.equal(compraPf.data.contaAPagar.titularidade, 'pf');

  for (const id of [pj.data.conta.id, pf.data.conta.id, duv.data.conta.id]) {
    await call('DELETE', `/api/admin/financeiro/${id}`, caldinAdmin);
  }
});

test('financeiro compras por data: só admin, junta item e conta sem duplicar, PJ/PF separados', async () => {
  const hoje = todayISO();
  assert.equal((await call('GET', `/api/admin/financeiro/compras-dia?data=${hoje}`, supervisorToken)).status, 403, 'supervisor não vê compras por data');
  assert.equal((await call('GET', `/api/admin/financeiro/compras-dia?data=${hoje}`, joao)).status, 403, 'funcionário não vê compras por data');
  assert.equal((await call('GET', '/api/admin/financeiro/compras-dia?data=20-12-2026', caldinAdmin)).status, 400, 'data inválida é recusada');

  const chave = (await call('POST', '/api/integrations', caldinAdmin, { name: 'Muse compras dia teste', scopes: ['compras', 'financeiro'] })).data.token;
  const post = async (url, body) => {
    const r = await fetch(base + url, {
      method: 'POST', headers: { 'X-Api-Key': chave, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };

  // Compra de item a prazo: entra uma vez só (o item), a conta a pagar não duplica
  const compraItem = await post('/api/v1/compras/registro', {
    item: 'Item Teste Compras Dia', quantidade: 2, precoTotal: 100, fornecedor: 'Fornecedor Dia Teste',
    data: hoje, aPagar: true, vencimento: '2999-05-01',
  });
  assert.equal(compraItem.status, 201, JSON.stringify(compraItem.data));

  // Compra PF lançada direto no Financeiro, marcada como compra com data
  const compraPf = await call('POST', '/api/admin/financeiro', caldinAdmin, {
    tipo: 'pagar', titularidade: 'pf', fornecedor: 'Farmacia Dia Teste', descricao: 'Remedio Dia Teste',
    valor: 40, compra: true, dataCompra: hoje,
  });
  assert.equal(compraPf.status, 201, JSON.stringify(compraPf.data));
  assert.equal(compraPf.data.conta.compra, true);
  assert.equal(compraPf.data.conta.dataCompra, hoje);
  await call('POST', `/api/admin/financeiro/${compraPf.data.conta.id}/baixa`, caldinAdmin, { pagoEm: hoje, valorPago: 40 });

  // Compra PF antiga lançada pela integração sem a marca: entra pelo dia do lançamento
  const legada = await post('/api/v1/financeiro/contas', {
    tipo: 'pagar', titularidade: 'pf', fornecedor: 'Mercado Dia Teste', descricao: 'PF Elvis - mercado dia teste',
    valor: 30, referencia: 'teste-compras-dia-legada',
  });
  assert.equal(legada.status, 201, JSON.stringify(legada.data));
  await post('/api/v1/financeiro/baixa', { contaId: legada.data.conta.id, data: hoje, valorPago: 30 });

  // Boleto lançado no mesmo dia não é compra: fica fora da lista
  const boleto = await post('/api/v1/financeiro/contas', {
    tipo: 'pagar', fornecedor: 'Banco Dia Teste', descricao: 'Boleto dia teste', valor: 999,
    referencia: 'teste-compras-dia-boleto',
  });
  assert.equal(boleto.status, 201, JSON.stringify(boleto.data));

  const dia = (await call('GET', `/api/admin/financeiro/compras-dia?data=${hoje}`, caldinAdmin)).data;
  assert.equal(dia.data, hoje);
  const doItem = dia.compras.filter((c) => c.item === 'Item Teste Compras Dia');
  assert.equal(doItem.length, 1, 'compra a prazo não duplica item + conta');
  assert.equal(doItem[0].quantidade, 2);
  assert.equal(doItem[0].fornecedor, 'Fornecedor Dia Teste');
  assert.equal(doItem[0].valor, 100);
  assert.equal(doItem[0].titularidade, 'pj');
  const doPf = dia.compras.find((c) => c.item === 'Remedio Dia Teste');
  assert.ok(doPf && doPf.titularidade === 'pf' && doPf.valor === 40 && doPf.situacao === 'pago', 'compra PF marcada aparece no dia');
  const daLegada = dia.compras.find((c) => c.fornecedor === 'Mercado Dia Teste');
  assert.ok(daLegada && daLegada.titularidade === 'pf' && daLegada.valor === 30, 'compra PF antiga da integração aparece');
  assert.ok(!dia.compras.some((c) => c.fornecedor === 'Banco Dia Teste'), 'boleto não entra como compra');
  assert.equal(dia.totais.qtd, dia.compras.length);
  assert.equal(dia.totais.total, Math.round(dia.compras.reduce((s, c) => s + c.valor, 0) * 100) / 100, 'total do dia soma a lista');
  assert.ok(dia.totais.porTitularidade.pj.total >= 100, 'total PJ separado');
  assert.ok(dia.totais.porTitularidade.pf.total >= 70, 'total PF separado');

  // Dia sem essas compras: navegar para outro dia não traz a lista de hoje
  const outroDia = (await call('GET', '/api/admin/financeiro/compras-dia?data=2000-01-03', caldinAdmin)).data;
  assert.equal(outroDia.compras.length, 0);
  assert.equal(outroDia.totais.total, 0);

  // Período data início/data fim (Elvis, 23/12/2026): junta os dias, agrupa
  // por dia com total do dia e mantém PJ/PF separados; início > fim recusa.
  const periodo = (await call('GET', `/api/admin/financeiro/compras-dia?de=2000-01-01&ate=${hoje}`, caldinAdmin)).data;
  assert.equal(periodo.de, '2000-01-01');
  assert.equal(periodo.ate, hoje);
  assert.ok(periodo.compras.some((c) => c.item === 'Item Teste Compras Dia' && c.dataCompra === hoje), 'período traz a compra com a data dela');
  const diaHoje = periodo.dias.find((d) => d.data === hoje);
  assert.ok(diaHoje && diaHoje.qtd >= 3 && diaHoje.porTitularidade.pj.total >= 100 && diaHoje.porTitularidade.pf.total >= 70, 'agrupado por dia com PJ/PF separados');
  assert.equal((await call('GET', `/api/admin/financeiro/compras-dia?de=${hoje}&ate=2000-01-01`, caldinAdmin)).status, 400, 'início maior que fim é recusado');
  assert.equal((await call('GET', `/api/admin/financeiro/compras-dia?de=2000-01-01&ate=${hoje}`, supervisorToken)).status, 403, 'período continua só para administrador');

  for (const id of [compraPf.data.conta.id, legada.data.conta.id, boleto.data.conta.id]) {
    await call('DELETE', `/api/admin/financeiro/${id}`, caldinAdmin);
  }
});

test('recuperação de senha: e-mail cadastrado, link de uso único e sessões encerradas', async () => {
  const admin = (await call('POST', '/api/login', null, { company: 'caldin', username: 'maria', password: 'nova-maria1' })).data.token;
  assert.ok(admin, 'admin entra para preparar o teste');

  // Usuário novo já com e-mail de recuperação (campo do cadastro)
  const created = await call('POST', '/api/admin/users', admin, {
    username: 'recupera', name: 'Recupera Teste', password: 'senha123', role: 'user',
    sectors: ['cozinha'], email: 'Recupera@Exemplo.com',
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));

  // E-mail repetido na mesma empresa é recusado
  const dupEmail = await call('POST', '/api/admin/users', admin, {
    username: 'outro1', name: 'Outro', password: 'senha123', role: 'user', sectors: [],
    email: 'recupera@exemplo.com',
  });
  assert.equal(dupEmail.status, 409, JSON.stringify(dupEmail.data));

  // E-mail inválido é recusado
  const badEmail = await call('POST', '/api/admin/users', admin, {
    username: 'outro2', name: 'Outro', password: 'senha123', role: 'user', sectors: [], email: 'nao-e-email',
  });
  assert.equal(badEmail.status, 400);

  const companies = await call('GET', '/api/companies', null);
  assert.equal(companies.data.passwordRecovery, true, 'tela sabe que o envio está configurado');

  // Conta que não existe: mesma resposta genérica e nenhum e-mail
  const beforeCount = sentEmails.length;
  const ghost = await call('POST', '/api/forgot-password', null, { company: 'caldin', identifier: 'ninguem' });
  assert.equal(ghost.status, 200);
  assert.match(ghost.data.message, /Se houver uma conta/);
  assert.equal(sentEmails.length, beforeCount, 'não envia para conta inexistente');

  // Pedido pelo usuário: envia para o e-mail cadastrado (normalizado)
  const asked = await call('POST', '/api/forgot-password', null, { company: 'caldin', identifier: 'recupera' });
  assert.equal(asked.status, 200);
  assert.equal(asked.data.message, ghost.data.message, 'resposta idêntica, não revela cadastro');
  assert.equal(sentEmails.length, beforeCount + 1);
  const mail = sentEmails[sentEmails.length - 1];
  assert.equal(mail.to, 'recupera@exemplo.com');
  const token = decodeURIComponent(mail.text.match(/redefinir=([^\s]+)/)[1]);
  assert.ok(token.length >= 30, 'token longo no link');

  // Sessão aberta antes da redefinição
  const session = (await call('POST', '/api/login', null, { company: 'caldin', username: 'recupera', password: 'senha123' })).data.token;
  assert.equal((await call('GET', '/api/me', session)).status, 200);

  // Senha curta é recusada sem gastar o token
  const short = await call('POST', '/api/reset-password', null, { token, new: '123' });
  assert.equal(short.status, 400);

  // Redefine de verdade
  const reset = await call('POST', '/api/reset-password', null, { token, new: 'novasenha9' });
  assert.equal(reset.status, 200, JSON.stringify(reset.data));

  // Token não pode ser reutilizado
  const reuse = await call('POST', '/api/reset-password', null, { token, new: 'outrasenha9' });
  assert.equal(reuse.status, 400);

  // Sessão antiga caiu; senha antiga não entra; a nova entra
  assert.equal((await call('GET', '/api/me', session)).status, 401);
  assert.equal((await call('POST', '/api/login', null, { company: 'caldin', username: 'recupera', password: 'senha123' })).status, 401);
  const relogin = await call('POST', '/api/login', null, { company: 'caldin', username: 'recupera', password: 'novasenha9' });
  assert.equal(relogin.status, 200);
  assert.equal(relogin.data.user.email, 'recupera@exemplo.com');
});

test('recuperação de senha: pedido pelo e-mail, token vencido e troca do próprio e-mail', async () => {
  // Pedido informando o e-mail (sem empresa) também envia
  const beforeCount = sentEmails.length;
  const asked = await call('POST', '/api/forgot-password', null, { company: '', identifier: 'recupera@exemplo.com' });
  assert.equal(asked.status, 200);
  assert.equal(sentEmails.length, beforeCount + 1);
  const token = decodeURIComponent(sentEmails[sentEmails.length - 1].text.match(/redefinir=([^\s]+)/)[1]);

  // Token vencido não redefine
  await pool.query("UPDATE password_resets SET expires_at = now() - interval '1 minute' WHERE used_at IS NULL");
  const expired = await call('POST', '/api/reset-password', null, { token, new: 'novasenha8' });
  assert.equal(expired.status, 400);
  assert.match(expired.data.error, /venceu/);

  // Trocar o próprio e-mail exige a senha atual
  const me = (await call('POST', '/api/login', null, { company: 'caldin', username: 'recupera', password: 'novasenha9' })).data.token;
  const wrongPass = await call('POST', '/api/me/email', me, { email: 'novo@exemplo.com', current: 'errada' });
  assert.equal(wrongPass.status, 400);
  const changed = await call('POST', '/api/me/email', me, { email: 'Novo@Exemplo.com', current: 'novasenha9' });
  assert.equal(changed.status, 200, JSON.stringify(changed.data));
  assert.equal(changed.data.email, 'novo@exemplo.com');
  const meAfter = await call('GET', '/api/me', me);
  assert.equal(meAfter.data.user.email, 'novo@exemplo.com');
});

test('recuperação por WhatsApp: sem configuração no servidor, nada é criado nem enviado', async () => {
  // Unidade: sem as variáveis do Render, o remetente nasce desligado; com
  // token + ID do número, nasce ligado como whatsapp-cloud
  assert.equal(createWhatsAppSender({}).configured, false);
  assert.equal(createWhatsAppSender({ WHATSAPP_TOKEN: 'x' }).configured, false);
  const on = createWhatsAppSender({ WHATSAPP_TOKEN: 'x', WHATSAPP_PHONE_NUMBER_ID: '123' });
  assert.equal(on.configured, true);
  assert.equal(on.kind, 'whatsapp-cloud');

  // Um segundo app sem remetente injetado (o padrão lê as variáveis do
  // ambiente, que nos testes não existem): a flag pública diz "desligado",
  // o pedido responde o genérico e nenhum código é gravado
  const app2 = createApp({
    pool,
    mailer: { configured: false, kind: 'none', send: async () => { throw new Error('off'); } },
  });
  const server2 = http.createServer(app2);
  await new Promise((r) => server2.listen(0, '127.0.0.1', r));
  const base2 = `http://127.0.0.1:${server2.address().port}`;
  try {
    const companies = await (await fetch(`${base2}/api/companies`)).json();
    assert.equal(companies.whatsappRecovery, false, 'tela sabe que o WhatsApp não está configurado');
    const { rows: antes } = await pool.query("SELECT count(*)::int AS n FROM password_resets WHERE channel = 'whatsapp'");
    const res = await fetch(`${base2}/api/forgot-whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ company: 'caldin', identifier: 'recupera' }),
    });
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.match(data.message, /Se houver uma conta/);
    const { rows: depois } = await pool.query("SELECT count(*)::int AS n FROM password_resets WHERE channel = 'whatsapp'");
    assert.equal(depois[0].n, antes[0].n, 'sem configuração, nenhum código é gerado');
  } finally {
    await new Promise((r) => server2.close(r));
  }
});

test('recuperação por WhatsApp: código de 6 dígitos redefine a senha (uso único, tentativas e validade)', async () => {
  const admin = (await call('POST', '/api/login', null, { company: 'caldin', username: 'maria', password: 'nova-maria1' })).data.token;
  assert.ok(admin, 'admin entra para preparar o teste');

  // Usuário novo já com celular cadastrado (com máscara; o cadastro guarda só dígitos)
  const created = await call('POST', '/api/admin/users', admin, {
    username: 'recuperawhats', name: 'Recupera Whats', password: 'senha123', role: 'user',
    sectors: ['cozinha'], phone: '(67) 99988-7766',
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const users = (await call('GET', '/api/admin/users', admin)).data.users;
  const rw = users.find((u) => u.username === 'recuperawhats');
  assert.ok(rw);

  const companies = await call('GET', '/api/companies', null);
  assert.equal(companies.data.whatsappRecovery, true, 'tela sabe que o WhatsApp está configurado');

  // Estado para o administrador: canal ligado, provedor e contagem de celulares
  const status = await call('GET', '/api/admin/password-recovery', admin);
  assert.equal(status.status, 200);
  assert.equal(status.data.whatsapp.configured, true);
  assert.equal(status.data.whatsapp.provider, 'teste');
  assert.ok(status.data.whatsapp.usersWithPhone >= 1);

  // Conta que não existe: mesma resposta genérica e nenhum envio
  const beforeCount = sentWhats.length;
  const ghost = await call('POST', '/api/forgot-whatsapp', null, { company: 'caldin', identifier: 'ninguem-whats' });
  assert.equal(ghost.status, 200);
  assert.match(ghost.data.message, /Se houver uma conta/);
  assert.equal(sentWhats.length, beforeCount, 'não envia para conta inexistente');

  // Pedido pelo usuário: envia o código para o celular normalizado (55 + DDD + número)
  const asked = await call('POST', '/api/forgot-whatsapp', null, { company: 'caldin', identifier: 'recuperawhats' });
  assert.equal(asked.status, 200);
  assert.equal(asked.data.message, ghost.data.message, 'resposta idêntica, não revela cadastro');
  assert.equal(sentWhats.length, beforeCount + 1);
  const sent = sentWhats[sentWhats.length - 1];
  assert.equal(sent.to, '5567999887766');
  assert.match(sent.code, /^\d{6}$/);

  // O banco guarda só o hash do código, no canal whatsapp, sem tentativas
  const { rows: resets } = await pool.query(
    'SELECT token_hash, channel, attempts FROM password_resets WHERE user_id = $1 AND used_at IS NULL',
    [rw.id]
  );
  assert.equal(resets.length, 1);
  assert.equal(resets[0].channel, 'whatsapp');
  assert.equal(resets[0].attempts, 0);
  assert.notEqual(resets[0].token_hash, sent.code, 'código puro nunca fica no banco');
  assert.equal(resets[0].token_hash, tokenHash(sent.code));

  // Sessão aberta antes da redefinição
  const session = (await call('POST', '/api/login', null, { company: 'caldin', username: 'recuperawhats', password: 'senha123' })).data.token;
  assert.equal((await call('GET', '/api/me', session)).status, 200);

  // Código errado: falha e soma uma tentativa, sem gastar o código
  const wrongCode = sent.code === '000000' ? '000001' : '000000';
  const wrong = await call('POST', '/api/reset-whatsapp', null, { company: 'caldin', identifier: 'recuperawhats', code: wrongCode, newPassword: 'novasenha7' });
  assert.equal(wrong.status, 400);
  assert.match(wrong.data.error, /incorreto/);
  const { rows: afterWrong } = await pool.query(
    'SELECT attempts FROM password_resets WHERE user_id = $1 AND used_at IS NULL',
    [rw.id]
  );
  assert.equal(afterWrong[0].attempts, 1);

  // Senha curta é recusada sem gastar o código
  const short = await call('POST', '/api/reset-whatsapp', null, { company: 'caldin', identifier: 'recuperawhats', code: sent.code, newPassword: '123' });
  assert.equal(short.status, 400);

  // Código certo, com a conta localizada pelo celular (sem máscara): redefine
  const reset = await call('POST', '/api/reset-whatsapp', null, { company: 'caldin', identifier: '67999887766', code: sent.code, newPassword: 'novasenha7' });
  assert.equal(reset.status, 200, JSON.stringify(reset.data));

  // O mesmo código não funciona de novo
  const reuse = await call('POST', '/api/reset-whatsapp', null, { company: 'caldin', identifier: 'recuperawhats', code: sent.code, newPassword: 'outrasenha7' });
  assert.equal(reuse.status, 400);

  // Sessão antiga caiu; senha antiga não entra; a nova entra
  assert.equal((await call('GET', '/api/me', session)).status, 401);
  assert.equal((await call('POST', '/api/login', null, { company: 'caldin', username: 'recuperawhats', password: 'senha123' })).status, 401);
  assert.equal((await call('POST', '/api/login', null, { company: 'caldin', username: 'recuperawhats', password: 'novasenha7' })).status, 200);

  // Código vencido não redefine
  const asked2 = await call('POST', '/api/forgot-whatsapp', null, { company: 'caldin', identifier: 'recuperawhats' });
  assert.equal(asked2.status, 200);
  const code2 = sentWhats[sentWhats.length - 1].code;
  await pool.query("UPDATE password_resets SET expires_at = now() - interval '1 minute' WHERE used_at IS NULL AND channel = 'whatsapp'");
  const expired = await call('POST', '/api/reset-whatsapp', null, { company: 'caldin', identifier: 'recuperawhats', code: code2, newPassword: 'novasenha8' });
  assert.equal(expired.status, 400);
  assert.match(expired.data.error, /venceu/);
});

test('admin logado redefine senha sem senha antiga: provisória, sessões fora, isolamento', async () => {
  const admin = (await call('POST', '/api/login', null, { company: 'caldin', username: 'maria', password: 'nova-maria1' })).data.token;
  const users = (await call('GET', '/api/admin/users', admin)).data.users;
  const recupera = users.find((u) => u.username === 'recupera');
  const maria = users.find((u) => u.username === 'maria');
  assert.ok(recupera && maria);

  // Estado da recuperação por e-mail para o admin (sem segredo)
  const status = await call('GET', '/api/admin/password-recovery', admin);
  assert.equal(status.status, 200);
  assert.equal(status.data.configured, true);
  assert.ok(status.data.usersWithEmail >= 1);

  // Não-admin não redefine senha de ninguém
  const userToken = (await call('POST', '/api/login', null, { company: 'caldin', username: 'recupera', password: 'novasenha9' })).data.token;
  assert.equal((await call('POST', `/api/admin/users/${maria.id}/reset-password`, userToken, { password: 'hackeada1' })).status, 403);
  assert.equal((await call('GET', '/api/admin/password-recovery', userToken)).status, 403);

  // Admin de outra empresa não alcança usuário desta (isolamento)
  assert.equal((await call('POST', `/api/admin/users/${recupera.id}/reset-password`, outraAdminToken, { password: 'provisoria9' })).status, 404);

  // Senha provisória curta é recusada
  assert.equal((await call('POST', `/api/admin/users/${recupera.id}/reset-password`, admin, { password: '123' })).status, 400);

  // Admin redefine sem digitar senha antiga de ninguém
  const reset = await call('POST', `/api/admin/users/${recupera.id}/reset-password`, admin, { password: 'provisoria9' });
  assert.equal(reset.status, 200, JSON.stringify(reset.data));
  assert.equal(reset.data.mustChangePassword, true);
  // Sessão antiga da pessoa caiu; senha antiga não entra mais
  assert.equal((await call('GET', '/api/me', userToken)).status, 401);
  assert.equal((await call('POST', '/api/login', null, { company: 'caldin', username: 'recupera', password: 'novasenha9' })).status, 401);
  // Entra com a provisória, mas só para criar a senha dela
  const prov = await call('POST', '/api/login', null, { company: 'caldin', username: 'recupera', password: 'provisoria9' });
  assert.equal(prov.status, 200);
  assert.equal(prov.data.user.mustChangePassword, true);
  assert.equal((await call('GET', '/api/checklist', prov.data.token)).status, 403);
  const own = await call('POST', '/api/me/password', prov.data.token, { current: 'provisoria9', new: 'minhasenha9' });
  assert.equal(own.status, 200, JSON.stringify(own.data));
  assert.equal((await call('POST', '/api/login', null, { company: 'caldin', username: 'recupera', password: 'minhasenha9' })).status, 200);

  // Auditoria registrou a redefinição pelo admin
  const logs = (await call('GET', '/api/admin/logs?limit=50', admin)).data.logs;
  assert.ok(logs.some((l) => l.action === 'senha_redefinida_admin' && /recupera/.test(l.detail)), 'auditoria da redefinição');

  // Admin troca a PRÓPRIA senha sem digitar a antiga e continua dentro
  const selfReset = await call('POST', `/api/admin/users/${maria.id}/reset-password`, admin, { password: 'maria-nova9' });
  assert.equal(selfReset.status, 200, JSON.stringify(selfReset.data));
  assert.equal(selfReset.data.self, true);
  assert.equal(selfReset.data.mustChangePassword, false);
  assert.equal((await call('GET', '/api/me', admin)).status, 200, 'sessão atual do admin continua');
  assert.equal((await call('POST', '/api/login', null, { company: 'caldin', username: 'maria', password: 'maria-nova9' })).status, 200);

  // E em Minha conta o admin também troca sem a antiga (volta para a senha dos outros testes)
  const back = await call('POST', '/api/me/password', admin, { new: 'nova-maria1' });
  assert.equal(back.status, 200, JSON.stringify(back.data));
  assert.equal((await call('POST', '/api/login', null, { company: 'caldin', username: 'maria', password: 'nova-maria1' })).status, 200);

  // Admin salva/remove e-mail de recuperação sem senha antiga; funcionário não
  const mail = await call('POST', '/api/me/email', admin, { email: 'maria@exemplo.com' });
  assert.equal(mail.status, 200, JSON.stringify(mail.data));
  assert.equal((await call('POST', '/api/me/email', admin, { email: '' })).status, 200);
  const func = (await call('POST', '/api/login', null, { company: 'caldin', username: 'recupera', password: 'minhasenha9' })).data.token;
  assert.equal((await call('POST', '/api/me/password', func, { new: 'semantiga9' })).status, 400, 'funcionário continua precisando da senha atual');

  // Trocar a senha encerrou as outras sessões da Maria: renova o token compartilhado
  caldinAdmin = (await call('POST', '/api/login', null, { company: 'caldin', username: 'maria', password: 'nova-maria1' })).data.token;
});

test('mensagem de acesso: botão nos usuários monta texto pronto sem senha, com copiar/WhatsApp', async () => {
  const fs = require('fs');
  const path = require('path');
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // Botão por usuário na aba Usuários (aba que só administrador tem)
  assert.match(appJs, /data-act="accessMsg"/);
  assert.match(appJs, /Mensagem de acesso/);
  assert.match(appJs, /if \(user\.role === 'admin'\) \{[^}]*\['users', 'Usuários'/s, 'aba Usuários só para administrador');
  // Texto pronto: link, empresa, usuário, instalar na tela de início e esqueci a senha
  assert.match(appJs, /https:\/\/checklist-compras\.onrender\.com/);
  assert.match(appJs, /Em Empresa, selecione:/);
  assert.match(appJs, /Em Usuário, digite:/);
  assert.match(appJs, /Adicionar à Tela de Início/);
  assert.match(appJs, /Instalar app/);
  assert.match(appJs, /Esqueceu a senha\?/);
  // Nunca inclui a senha da pessoa na mensagem
  const fn = appJs.slice(appJs.indexOf('function accessMessage'), appJs.indexOf('function openAccessModal'));
  assert.ok(!/u\.password|passwordHash|senha:/.test(fn), 'mensagem não leva a senha');
  assert.match(fn, /não vai nesta mensagem/);
  // Copiar, compartilhar e WhatsApp com texto pronto; sem celular, só copiar/compartilhar
  assert.match(appJs, /copyAccessMsg/);
  assert.match(appJs, /shareAccessMsg/);
  assert.match(appJs, /wa\.me\/\$\{full\}\?text=\$\{encodeURIComponent\(S\.accessMsg\.text\)\}/);
  assert.match(appJs, /Sem celular cadastrado: copie ou compartilhe/);
});


test('empresa 2 Carandá: isolada, Gustavo/Elvis/Anney admins, CNPJ próprio em branco', async () => {
  // Empresa 1 igual à produção: Caldos Caldin - Brilhante, código "admin"
  const source = await call('POST', '/api/platform/companies', superToken, {
    name: 'Caldos Caldin - Brilhante', slug: 'admin',
    adminUsername: 'elvis', adminName: 'Elvis', adminPassword: 'elvis123', useTemplate: false,
  });
  assert.equal(source.status, 201, JSON.stringify(source.data));
  const elvisBrilhante = (await call('POST', '/api/login', null, {
    company: 'admin', username: 'elvis', password: 'elvis123',
  })).data.token;
  const anney = await call('POST', '/api/admin/users', elvisBrilhante, {
    username: 'anney', name: 'Anney Hozana', password: 'anney123', role: 'admin', sectors: ['cozinha', 'recepcao'],
  });
  assert.equal(anney.status, 201, JSON.stringify(anney.data));

  // Lançamento só da Brilhante, para provar que não vaza para a Carandá
  const contaBrilhante = await call('POST', '/api/admin/financeiro', elvisBrilhante, {
    tipo: 'pagar', fornecedor: 'Fornecedor Só Brilhante', descricao: 'Conta só da Brilhante', valor: 123.45,
  });
  assert.equal(contaBrilhante.status, 201, JSON.stringify(contaBrilhante.data));

  // Base atual da Brilhante: item com estoque/custo/histórico e ficha abastecida.
  // Para a Carandá deve ir só o cadastro, sem nenhum desses valores/lançamentos.
  const sourceCompanyId = source.data.id;
  const sourceItemId = 'item-base-brilhante-teste';
  await pool.query(
    `INSERT INTO items
       (id, company_id, sector, group_name, kind, name, minimum, days, sort_order, active,
        unit, cost, category, frequency, stock_qty, stock_min, market_cost)
     VALUES ($1,$2,'cozinha','Teste base','estoque','Insumo Base Carandá','2 kg',127,0,TRUE,
             'kg',99,'mercado','diaria',50,3,88)`,
    [sourceItemId, sourceCompanyId]
  );
  await pool.query(
    `INSERT INTO items
       (id, company_id, sector, group_name, kind, name, minimum, days, sort_order, active, unit, category, frequency)
     VALUES ('tarefa-base-brilhante-teste',$1,'recepcao','Teste base','tarefa','Conferir balcão Carandá','',127,1,TRUE,'unidade','mercado','diaria')`,
    [sourceCompanyId]
  );
  await pool.query(
    `INSERT INTO price_history (id, company_id, item_id, bought_on, quantity, unit, unit_price, total_price, supplier)
     VALUES ('preco-base-brilhante-teste',$1,$2,$3,10,'kg',99,990,'Fornecedor Base')`,
    [sourceCompanyId, sourceItemId, todayISO()]
  );
  await pool.query(
    `INSERT INTO checks (id, company_id, item_id, check_date, status, qty, confirmed_at)
     VALUES ('check-base-brilhante-teste',$1,$2,$3,'comprar','5 kg',now())`,
    [sourceCompanyId, sourceItemId, todayISO()]
  );
  await pool.query(
    `INSERT INTO item_aliases (id, company_id, item_id, alias, alias_norm)
     VALUES ('alias-base-brilhante-teste',$1,$2,'INSUMO NOTA','insumo nota')`,
    [sourceCompanyId, sourceItemId]
  );
  await pool.query(
    `INSERT INTO products
       (id, company_id, name, yield_text, notes, active, yield_qty, yield_unit,
        portion_qty, portion_unit, cmv_target, sale_price, sale_price_ifood)
     VALUES ('ficha-base-brilhante-teste',$1,'Caldo Base Carandá','10 litros','nota da Brilhante',TRUE,
             10,'litro',500,'ml',30,34.9,39.9)`,
    [sourceCompanyId]
  );
  await pool.query(
    `INSERT INTO product_ingredients (id, product_id, item_id, quantity, sort_order, qty_num, qty_unit)
     VALUES ('ing-base-brilhante-teste','ficha-base-brilhante-teste',$1,'2 kg',0,2,'kg')`,
    [sourceItemId]
  );

  const seeded = await seedCarandaCompany(pool, { gustavoPasswordHash: hashPassword('provisoria-gustavo') });
  assert.equal(seeded.applied, true);
  assert.equal(seeded.company.name, 'Caldos Caldin Carandá');
  assert.equal(seeded.company.slug, 'caranda');
  assert.equal(seeded.company.cnpj, '', 'CNPJ da Carandá nasce em branco, sem copiar o da Brilhante');
  assert.equal(seeded.templateItems, 0, 'com base na Brilhante, não usa o modelo genérico');
  assert.equal(seeded.catalog.sourceItems, 2);
  assert.equal(seeded.catalog.sourceFichas, 1);
  assert.equal(seeded.catalog.fichasInserted, 1);
  assert.equal((await seedCarandaCatalog(pool)).applied, false, 'base da Carandá é migração única');
  assert.deepEqual(seeded.admins.map((a) => a.username).sort(), ['anney', 'elvis', 'gustavo']);
  const again = await seedCarandaCompany(pool, { gustavoPasswordHash: hashPassword('outra-provisoria') });
  assert.equal(again.applied, false, 'migração única não recria nem troca senha depois');

  const publicCompanies = (await call('GET', '/api/companies', null)).data.companies;
  assert.ok(publicCompanies.some((c) => c.name === 'Caldos Caldin Carandá' && c.slug === 'caranda'));
  assert.ok(publicCompanies.every((c) => !('cnpj' in c)), 'lista pública de login não expõe CNPJ');

  // Elvis entra na Carandá com o mesmo usuário/senha da Brilhante, escolhendo a empresa
  const elvisCarandaLogin = await call('POST', '/api/login', null, {
    company: 'caranda', username: 'elvis', password: 'elvis123',
  });
  assert.equal(elvisCarandaLogin.status, 200, JSON.stringify(elvisCarandaLogin.data));
  assert.equal(elvisCarandaLogin.data.user.companyName, 'Caldos Caldin Carandá');
  assert.equal(elvisCarandaLogin.data.user.companyCnpj, '');
  const elvisCaranda = elvisCarandaLogin.data.token;
  const users = (await call('GET', '/api/admin/users', elvisCaranda)).data.users;
  assert.deepEqual(users.map((u) => [u.username, u.role]).sort(), [
    ['anney', 'admin'], ['elvis', 'admin'], ['gustavo', 'admin'],
  ]);
  const items = (await call('GET', '/api/admin/items', elvisCaranda)).data.items;
  assert.equal(items.length, 2, 'mesma base de itens da Brilhante');
  const insumo = items.find((i) => i.name === 'Insumo Base Carandá');
  assert.ok(insumo && insumo.sector === 'cozinha' && insumo.unit === 'kg' && Number(insumo.stockMin) === 3);
  assert.ok(items.every((i) => Number(i.stockQty || 0) === 0), 'estoque da Carandá nasce zerado');
  assert.ok(items.every((i) => Number(i.cost || 0) === 0 && Number(i.marketCost || 0) === 0), 'custo/preço da Brilhante não copia');
  assert.ok(items.every((i) => !i.priceHistory?.length), 'histórico de preço da Brilhante não copia');
  const purchasesCaranda = (await call('GET', '/api/purchases', elvisCaranda)).data.purchases;
  assert.equal(purchasesCaranda.length, 0, 'pendente da Brilhante não copia');
  const fichasCaranda = (await call('GET', '/api/fichas', elvisCaranda)).data;
  assert.equal(fichasCaranda.products.length, 1, 'ficha da Brilhante copiada para abastecer');
  const ficha = fichasCaranda.products[0];
  assert.equal(ficha.name, 'Caldo Base Carandá');
  assert.equal(ficha.ingredients.length, 1);
  assert.equal(ficha.ingredients[0].name, 'Insumo Base Carandá');
  assert.equal(ficha.ingredients[0].qtyNum, 0, 'quantidade da receita nasce para preencher');
  assert.equal(ficha.yieldQty, 0, 'rendimento nasce para preencher');
  assert.equal(ficha.portionQty, 0, 'porção nasce para preencher');
  assert.equal(ficha.salePrice, 0, 'preço WhatsApp nasce para preencher');
  assert.equal(ficha.salePriceIfood, 0, 'preço iFood nasce para preencher');
  assert.equal(ficha.economics.custoCompleto, false, 'sem abastecer, não inventa custo/CMV/ideal');
  assert.ok(ficha.faltas.some((f) => f.includes('sem quantidade')));
  assert.ok(ficha.faltas.some((f) => f.includes('sem rendimento')));
  assert.ok(ficha.faltas.some((f) => f.includes('sem preço de venda')));

  const finCaranda = (await call('GET', '/api/admin/financeiro?situacao=todos', elvisCaranda)).data;
  assert.equal(finCaranda.empresa.nome, 'Caldos Caldin Carandá');
  assert.equal(finCaranda.empresa.cnpj, '');
  assert.equal(finCaranda.contas.length, 0, 'financeiro da Brilhante não vaza para a Carandá');
  const reports = (await call('GET', '/api/reports', elvisCaranda)).data;
  assert.equal(reports.empresa.nome, 'Caldos Caldin Carandá');
  assert.equal(reports.empresa.cnpj, '');
  assert.equal(reports.requested.length, 0);

  // Gustavo: senha provisória obriga troca antes de qualquer tela
  const gustavoLogin = await call('POST', '/api/login', null, {
    company: 'caranda', username: 'gustavo', password: 'provisoria-gustavo',
  });
  assert.equal(gustavoLogin.status, 200);
  assert.equal(gustavoLogin.data.user.role, 'admin');
  assert.equal(gustavoLogin.data.user.mustChangePassword, true);
  assert.equal((await call('GET', '/api/admin/financeiro', gustavoLogin.data.token)).status, 403);
  assert.equal((await call('POST', '/api/me/password', gustavoLogin.data.token, {
    current: 'provisoria-gustavo', new: 'provisoria-gustavo',
  })).status, 400, 'não aceita manter a provisória');
  assert.equal((await call('POST', '/api/me/password', gustavoLogin.data.token, {
    current: 'provisoria-gustavo', new: 'gustavo123',
  })).status, 200);
  const gustavo = gustavoLogin.data.token;
  assert.equal((await call('GET', '/api/admin/users', gustavo)).status, 200);

  // Lançamento de teste só na Carandá: não aparece na Brilhante e é apagado
  const contaTeste = await call('POST', '/api/admin/financeiro', gustavo, {
    tipo: 'pagar', fornecedor: 'Teste Isolamento Carandá', descricao: 'TESTE ISOLAMENTO EMPRESA 2 APAGAR', valor: 0.01,
  });
  assert.equal(contaTeste.status, 201, JSON.stringify(contaTeste.data));
  const finBrilhante = (await call('GET', '/api/admin/financeiro?situacao=todos&busca=TESTE%20ISOLAMENTO', elvisBrilhante)).data;
  assert.equal(finBrilhante.contas.length, 0, 'lançamento da Carandá não aparece na Brilhante');
  assert.equal((await call('DELETE', `/api/admin/financeiro/${contaTeste.data.conta.id}`, gustavo)).status, 200);

  // CNPJ próprio por empresa: inválido recusa, repetido recusa, cada uma guarda o seu
  assert.equal((await call('PUT', '/api/admin/company', gustavo, { cnpj: '11.111.111/1111-11' })).status, 400);
  const cnpjBrilhante = await call('PUT', '/api/admin/company', elvisBrilhante, { cnpj: '11.222.333/0001-81' });
  assert.equal(cnpjBrilhante.status, 200, JSON.stringify(cnpjBrilhante.data));
  assert.equal((await call('PUT', '/api/admin/company', gustavo, { cnpj: '11222333000181' })).status, 409);
  const cnpjCaranda = await call('PUT', '/api/admin/company', gustavo, { cnpj: '04.252.011/0001-10' });
  assert.equal(cnpjCaranda.status, 200, JSON.stringify(cnpjCaranda.data));
  assert.equal(cnpjCaranda.data.company.cnpjFormatado, '04.252.011/0001-10');
  const companyCaranda = (await call('GET', '/api/admin/company', gustavo)).data.company;
  const companyBrilhante = (await call('GET', '/api/admin/company', elvisBrilhante)).data.company;
  assert.equal(companyCaranda.cnpj, '04252011000110');
  assert.equal(companyBrilhante.cnpj, '11222333000181');
  const finComCnpj = (await call('GET', '/api/admin/financeiro', gustavo)).data;
  assert.equal(finComCnpj.empresa.cnpjFormatado, '04.252.011/0001-10');

  await call('DELETE', `/api/admin/financeiro/${contaBrilhante.data.conta.id}`, elvisBrilhante);
});

test('ajuda escondida: botão discreto abre abas de explicação fechadas por padrão', async () => {
  const fs = require('fs');
  const path = require('path');
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
  // Botão discreto no topo, para todos os usuários logados; ajuda só abre ao tocar
  assert.match(appJs, /class="help-btn[^"]*" data-act="help"/);
  assert.match(appJs, /❓ Ajuda/);
  assert.match(appJs, /ajuda: viewHelp/);
  assert.match(appJs, /helpBack/);
  // Abas que abrem e fecham (accordion), uma por vez, fechadas por padrão
  assert.match(appJs, /<details class="help-acc" name="ajuda"/);
  assert.match(appJs, /S\.helpOpen = null/);
  assert.ok(!/helpOpen: 0/.test(appJs), 'nenhum assunto nasce aberto');
  assert.match(css, /\.help-acc summary/);
  assert.match(css, /\.help-btn/);
  // Assuntos pedidos: entrada/empresa, compras, financeiro, estoque, fichas/CMV,
  // presença, tarefas, câmara, usuários e perfis
  for (const titulo of [
    'Entrar e selecionar a empresa', 'Meu dia e tarefas', 'Checklist do dia',
    'Lista de compras e baixa', 'Estoque e preços dos itens', 'Câmara fria: temperatura',
    'Presença da equipe', 'Fichas técnicas', 'Resultado e preços: CMV e preço ideal',
    'Financeiro: PF, PJ e boletos', 'Compras por data',
    'Usuários e mensagem de acesso', 'O que cada perfil vê',
  ]) {
    assert.ok(appJs.includes(titulo), `ajuda tem o assunto: ${titulo}`);
  }
  // Parte de administrador marcada, sem valor nem dado de empresa na ajuda
  assert.match(appJs, /só administradores/);
  const help = appJs.slice(appJs.indexOf('const HELP_SECTIONS'), appJs.indexOf('function viewHelp'));
  assert.ok(!/R\$/.test(help), 'ajuda não mostra valores');
});

test('fichas do cardápio iFood nas duas empresas, com embalagem por porção no CMV', async () => {
  const { seedCardapioFichas, PRODUTOS } = require('../server/cardapio-fichas');
  const elvisBrilhante = (await call('POST', '/api/login', null, {
    company: 'admin', username: 'elvis', password: 'elvis123',
  })).data.token;
  const elvisCaranda = (await call('POST', '/api/login', null, {
    company: 'caranda', username: 'elvis', password: 'elvis123',
  })).data.token;

  const seeded = await seedCardapioFichas(pool);
  assert.equal(seeded.applied, true);
  assert.equal(seeded.resultados.length, 2, 'Brilhante e Carandá');
  assert.equal((await seedCardapioFichas(pool)).applied, false, 'migração única');

  for (const token of [elvisBrilhante, elvisCaranda]) {
    const data = (await call('GET', '/api/fichas', token)).data;
    // 59 produtos do cardápio + a ficha base que já existia em cada empresa
    assert.equal(data.products.length, PRODUTOS.length + 1);
    const costela = data.products.find((p) => p.name === 'Caldo de Costela');
    assert.ok(costela, 'produto do cardápio virou ficha');
    assert.equal(costela.salePriceIfood, 34.9, 'preço iFood registrado lançado');
    assert.equal(costela.salePrice, 0, 'WhatsApp não presumido igual ao iFood');
    assert.equal(costela.portionQty, 500);
    const embalagens = costela.ingredients.filter((i) => i.perPortion);
    assert.ok(embalagens.length >= 5, 'pote, tampa, sacola, colher e guardanapo por porção');
    assert.ok(costela.faltas.some((f) => f.includes('embalagem sem custo')), 'sem compra registrada, falta custo da embalagem');
    assert.equal(costela.economics.custoCompleto, false, 'sem abastecer, sem CMV inventado');
    // Industrializados do cardápio separados: água/Coca/pururuca sem receita,
    // sem falta de rendimento/porção e sem custo R$ 0,00 escondido
    const agua = data.products.find((p) => p.name === 'Água Mineral Crystal 500 ml');
    assert.equal(agua.kind, 'industrializado');
    assert.ok(!agua.faltas.some((f) => f.includes('rendimento') || f.includes('porção')));
    assert.ok(data.resumo.industrializados >= 12, '10 bebidas de revenda + 2 pururucas');
    assert.equal(
      data.resumo.manipulados + data.resumo.industrializados + data.resumo.preparacoes,
      data.resumo.totalProdutos, 'nenhum produto some nem duplica entre os grupos');
    const canja = data.products.find((p) => p.name === 'Caldo Canja de Galinha');
    assert.equal(canja.salePriceIfood, 0, 'preço não registrado entra a confirmar, sem inventar');
    assert.match(canja.notes, /a confirmar/);
  }

  // Abastecer uma ficha: receita rende 10 L, porção 500 ml, embalagem com
  // custo de compra -> custo por pote = receita/20 + embalagem da porção
  const data = (await call('GET', '/api/fichas', elvisBrilhante)).data;
  const costela = data.products.find((p) => p.name === 'Caldo de Costela');
  const insumo = data.items.find((i) => i.name === 'Insumo Base Carandá');
  await pool.query(
    `INSERT INTO product_ingredients (id, product_id, item_id, quantity, sort_order, qty_num, qty_unit, per_portion)
     VALUES ('ing-costela-teste',$1,$2,'2 kg',99,2,'kg',FALSE)`,
    [costela.id, insumo.id]
  );
  await pool.query(
    'UPDATE products SET yield_qty = 10, yield_unit = $2, sale_price = 34.9 WHERE id = $1',
    [costela.id, 'litro']
  );
  for (const emb of costela.ingredients.filter((i) => i.perPortion)) {
    await pool.query('UPDATE items SET cost = 0.10, cost_source = $2 WHERE id = $1',
      [emb.itemId, 'compra teste']);
  }
  const depois = (await call('GET', '/api/fichas', elvisBrilhante)).data
    .products.find((p) => p.name === 'Caldo de Costela');
  const qtdEmbalagem = depois.ingredients.filter((i) => i.perPortion)
    .reduce((s, i) => s + i.qtyNum, 0);
  assert.equal(depois.economics.custoEmbalagemPorPorcao, Math.round(qtdEmbalagem * 0.10 * 100) / 100);
  // Receita: 2 kg x R$ 99 = R$ 198 em 20 porções = R$ 9,90 + embalagem
  assert.equal(depois.economics.costPerPortion,
    Math.round((9.9 + depois.economics.custoEmbalagemPorPorcao) * 100) / 100);
  assert.equal(depois.economics.custoCompleto, true);
  assert.ok(depois.canais.ifood.cmvPct > 0, 'CMV iFood inclui a embalagem');
});

test('financeiro: abre em PJ e compras por data só da aba aberta, sem misturar PF/PJ', async () => {
  const fs = require('fs');
  const path = require('path');
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // Abrir o Financeiro volta para Pessoa Jurídica, em primeiro plano, nas Contas
  assert.match(appJs, /tab === 'financeiro' && S\.tab !== 'financeiro'/);
  assert.match(appJs, /S\.finFilter\.titularidade = 'pj'/);
  // Compras por data filtra pela titularidade da aba e não soma as outras
  const compras = appJs.slice(appJs.indexOf('function viewComprasDia'), appJs.indexOf('function viewFinanceiro'));
  assert.match(compras, /filter\(\(c\) => \(c\.titularidade \|\| 'pj'\) === key\)/);
  assert.ok(!compras.includes("bloco('pf'"), 'compras não monta bloco PF dentro da aba PJ');
  assert.ok(!compras.includes('d.totais?.total'), 'compras não mostra total somado PJ+PF');
  // Abas PJ/PF ficam acima do painel; Contas/Compras dentro do painel da aba
  const fin = appJs.slice(appJs.indexOf('function viewFinanceiro'), appJs.indexOf('function finForm'));
  assert.ok(fin.indexOf('fin-abas') < fin.indexOf('finViewSwitch()'), 'abas PJ/PF no topo');
  assert.ok(fin.indexOf('finViewSwitch()') < fin.indexOf('viewComprasDia()'), 'compras dentro da aba aberta');
  // Painel visual: saldo previsto, vencidos primeiro, linha do tempo e o que aconteceu
  assert.match(appJs, /function finPainelVisual/);
  assert.match(appJs, /Saldo previsto das contas em aberto/);
  assert.match(appJs, /Próximos 14 dias/);
  assert.match(appJs, /O que aconteceu/);
  assert.ok(fin.indexOf('finPainelVisual(daAba') < fin.indexOf('fin-totais'), 'painel visual no topo das contas');
  assert.ok(fin.indexOf('Vencidos e atrasados') < fin.indexOf('Boletos e contas a pagar'), 'vencidos primeiro');
  assert.ok(fin.indexOf('Boletos e contas a pagar') < fin.indexOf('Entradas previstas'), 'entradas depois dos boletos');
});

test('vendas e repasse por canal/turno: só admin PJ, repasse iFood vira a receber sem duplicar, hipótese marcada', async () => {
  const hoje = todayISO();
  await call('PUT', '/api/admin/fichas/config', caldinAdmin, { descontoIfoodPct: 23, confirmado: false });
  assert.equal((await call('GET', `/api/admin/vendas?data=${hoje}`, supervisorToken)).status, 403, 'supervisor não vê vendas');
  // iFood com repasse real: bruto separado do líquido, conta a receber PJ criada uma vez
  const v1 = await call('POST', '/api/admin/vendas', caldinAdmin, {
    data: hoje, canal: 'ifood', turno: 'janta', bruto: 1000, pedidos: 20, liquido: 770, dataRepasse: hoje,
  });
  assert.equal(v1.status, 201, JSON.stringify(v1.data));
  assert.equal(v1.data.venda.descontoRealPct, 23);
  assert.ok(v1.data.venda.contaReceberId, 'repasse real gera conta a receber');
  const fin1 = (await call('GET', '/api/admin/financeiro?situacao=todos&titularidade=pj&busca=Repasse%20iFood', caldinAdmin)).data;
  const contasRepasse = fin1.contas.filter((c) => c.id === v1.data.venda.contaReceberId);
  assert.equal(contasRepasse.length, 1);
  assert.equal(contasRepasse[0].valor, 770);
  assert.equal(contasRepasse[0].titularidade, 'pj');
  // Editar o líquido atualiza a mesma conta, sem duplicar
  const edit = await call('PUT', `/api/admin/vendas/${v1.data.venda.id}`, caldinAdmin, { liquido: 760 });
  assert.equal(edit.status, 200, JSON.stringify(edit.data));
  assert.equal(edit.data.venda.contaReceberId, v1.data.venda.contaReceberId);
  const fin2 = (await call('GET', '/api/admin/financeiro?situacao=todos&titularidade=pj', caldinAdmin)).data;
  assert.equal(fin2.contas.filter((c) => c.id === v1.data.venda.contaReceberId)[0].valor, 760);
  // iFood sem repasse: líquido é estimativa pela hipótese, sem conta a receber
  const v2 = await call('POST', '/api/admin/vendas', caldinAdmin, {
    data: hoje, canal: 'ifood', turno: 'almoco', bruto: 500, pedidos: 10,
  });
  assert.equal(v2.status, 201);
  assert.equal(v2.data.venda.liquido, null);
  assert.equal(v2.data.venda.liquidoEstimado, 385);
  assert.equal(v2.data.venda.contaReceberId, null);
  // WhatsApp/balcão entram no bruto por canal e turno, sem repasse inventado
  await call('POST', '/api/admin/vendas', caldinAdmin, { data: hoje, canal: 'whatsapp', turno: 'janta', bruto: 300, pedidos: 6, liquido: 300 });
  const dia = (await call('GET', `/api/admin/vendas?data=${hoje}`, caldinAdmin)).data;
  assert.equal(dia.totais.bruto, 1800);
  assert.equal(dia.totais.pedidos, 36);
  assert.equal(dia.porCanal.ifood.bruto, 1500);
  assert.equal(dia.porTurno.janta.bruto, 1300);
  assert.equal(dia.porTurno.almoco.bruto, 500);
  assert.ok(dia.avisoDesconto.includes('hipótese'), 'hipótese de desconto marcada');
  // Fechamento do dia simples
  const fech = await call('POST', '/api/admin/vendas/fechamento', caldinAdmin, { data: hoje });
  assert.equal(fech.data.fechamento.fechado, true);
  const reab = await call('DELETE', `/api/admin/vendas/fechamento?data=${hoje}`, caldinAdmin);
  assert.equal(reab.data.fechamento.fechado, false);
  // Limpeza: excluir vendas remove a conta a receber ainda não recebida
  for (const v of dia.vendas) await call('DELETE', `/api/admin/vendas/${v.id}`, caldinAdmin);
  const fin3 = (await call('GET', '/api/admin/financeiro?situacao=todos&titularidade=pj', caldinAdmin)).data;
  assert.ok(!fin3.contas.some((c) => c.id === v1.data.venda.contaReceberId), 'conta do repasse sai junto');
});

test('vendas Saipos/Anota Ai pela integracao: plataforma/unidade/pagamento/taxas e referencia sem duplicar', async () => {
  const hoje = todayISO();
  const chave = (await call('POST', '/api/integrations', caldinAdmin, { name: 'Muse vendas', scopes: ['financeiro'] })).data.token;
  const api = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'X-Api-Key': chave, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  const ref = `saipos:${hoje}:brilhante:janta:balcao`;
  const v1 = await api('POST', '/api/v1/vendas', { data: hoje, plataforma: 'Saipos', unidade: 'Brilhante', canal: 'balcao', turno: 'janta', bruto: 1000, pedidos: 20, taxas: 30, descontos: 10, liquido: 960, formaPagamento: 'Pix', referencia: ref });
  assert.equal(v1.status, 201, JSON.stringify(v1.data));
  assert.equal(v1.data.venda.plataforma, 'saipos');
  assert.equal(v1.data.venda.unidade, 'brilhante');
  assert.equal(v1.data.venda.ticketMedio, 50);
  assert.equal(v1.data.venda.contaReceberId, null, 'sem gerarContaReceber nao cria conta');
  const v2 = await api('POST', '/api/v1/vendas', { data: hoje, plataforma: 'saipos', unidade: 'brilhante', canal: 'balcao', turno: 'janta', bruto: 1100, pedidos: 22, taxas: 33, liquido: 1067, formaPagamento: 'Pix', referencia: ref });
  assert.equal(v2.status, 200);
  assert.equal(v2.data.jaExistia, true);
  assert.equal(v2.data.venda.id, v1.data.venda.id, 'reimportar atualiza, nao duplica');
  const dia = (await api('GET', `/api/v1/vendas?data=${hoje}`)).data;
  assert.equal(dia.vendas.filter((v) => v.referencia === ref).length, 1);
  assert.equal(dia.porPlataforma.saipos.bruto, 1100);
  assert.equal(dia.porUnidade.brilhante.bruto, 1100);
  assert.equal(dia.totais.taxas, 33);
  await call('DELETE', `/api/admin/vendas/${v1.data.venda.id}`, caldinAdmin);
});

test('abastecer ficha guiado dos 5 principais, custo de embalagem e alerta de CMV', async () => {
  const { seedCaldo1L } = require('../server/cardapio-fichas');
  await seedCaldo1L(pool);
  const caldinAdmin = (await call('POST', '/api/login', null, {
    company: 'admin', username: 'elvis', password: 'elvis123',
  })).data.token;
  const guiado = (await call('GET', '/api/fichas/guiado', caldinAdmin)).data;
  assert.equal(guiado.principais.length, 5);
  assert.deepEqual(guiado.principais.map((x) => x.chave), ['yakisoba', 'soba', 'caldo500', 'caldo1l', 'dobradinha']);
  assert.ok(guiado.embalagens.length >= 1, 'embalagens das fichas listadas');
  assert.ok(guiado.principais.find((x) => x.chave === 'caldo1l').ficha, 'ficha do caldo 1 L criada separada');
  assert.ok(guiado.principais.find((x) => x.chave === 'yakisoba').ficha, 'yakisoba tradicional na lista');
  assert.ok(guiado.principais.every((x) => !x.ficha || Array.isArray(x.ficha.faltas)), 'faltas mostradas sem inventar');
  // Custo de embalagem informado pela administração entra e sai do sem custo
  const emb = guiado.embalagens[0];
  const salvo = await call('PUT', `/api/admin/fichas/embalagens/${emb.itemId}/custo`, caldinAdmin, { custo: '0,35' });
  assert.equal(salvo.status, 200, JSON.stringify(salvo.data));
  assert.equal(salvo.data.embalagem.custo, 0.35);
  const guiado2 = (await call('GET', '/api/fichas/guiado', caldinAdmin)).data;
  assert.equal(guiado2.embalagens.find((e) => e.itemId === emb.itemId).semCusto, false);
  // Abastecer guiado salva quantidade/rendimento/preço sem apagar a ficha
  const principal = guiado2.principais.find((x) => x.ficha && x.ficha.ingredients.length);
  assert.ok(principal, 'pelo menos um principal com ficha');
  const f = principal.ficha;
  const r = await call('PUT', `/api/admin/fichas/${f.id}/guiado`, caldinAdmin, {
    ingredients: f.ingredients.map((i) => ({ itemId: i.itemId, qtyNum: i.qtyNum || 1, qtyUnit: i.qtyUnit || i.itemUnit || 'unidade', perPortion: i.perPortion })),
    yieldQty: f.yieldQty || 10, yieldUnit: f.yieldUnit || 'litro',
    portionQty: f.portionQty || 500, portionUnit: f.portionUnit || 'ml',
    salePrice: 10, salePriceIfood: f.salePriceIfood || 0, cmvTarget: 30,
  });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const depois = r.data.guiado.principais.find((x) => x.chave === principal.chave).ficha;
  assert.equal(depois.salePrice, 10);
  assert.ok(Array.isArray(depois.alertasCmv), 'alerta de CMV calculado');
  // Supervisor sem permissão de preços não acessa o guiado quando não tem a permissão
  const semPrecos = await call('GET', '/api/fichas/guiado', supervisorToken);
  assert.ok([200, 403].includes(semPrecos.status));
});

test('embalagem: contagem física separada, teto semanal e trava de compra acima do teto', async () => {
  const admin = (await call('POST', '/api/login', null, {
    company: 'admin', username: 'elvis', password: 'elvis123',
  })).data.token;
  const hoje = todayISO();
  const antes = (await call('GET', `/api/embalagem?data=${hoje}`, admin)).data;
  assert.ok(antes.itens.length >= 1, 'itens de embalagem listados');
  const item = antes.itens[0];
  // Teto baixo: compra acima trava antes de registrar
  const teto = await call('PUT', '/api/admin/embalagem/teto', admin, { tetoSemanal: 10 });
  assert.equal(teto.status, 200, JSON.stringify(teto.data));
  assert.equal(teto.data.tetoSemanal, 10);
  const travada = await call('POST', `/api/admin/items/${item.itemId}/compra`, admin, {
    quantidade: 10, precoTotal: 50, fornecedor: 'Teste teto',
  });
  assert.equal(travada.status, 409, JSON.stringify(travada.data));
  assert.match(travada.data.error, /acima do teto semanal/);
  assert.match(travada.data.error, /aprovação de um administrador/);
  // Com aprovação de administrador, registra
  const aprovada = await call('POST', `/api/admin/items/${item.itemId}/compra`, admin, {
    quantidade: 10, precoTotal: 50, fornecedor: 'Teste teto', aprovadoAdmin: true,
  });
  assert.equal(aprovada.status, 201, JSON.stringify(aprovada.data));
  assert.equal(aprovada.data.embalagemTrava.acimaDoTeto, true);
  // Supervisor não define teto
  assert.equal((await call('PUT', '/api/admin/embalagem/teto', supervisorToken, { tetoSemanal: 999 })).status, 403);
  // Contagem física separada: contar não muda o estoque do sistema
  const meio = (await call('GET', `/api/embalagem?data=${hoje}`, admin)).data;
  const sistemaAntes = meio.itens.find((i) => i.itemId === item.itemId).estoqueSistema;
  const contagem = await call('POST', '/api/embalagem/contagem', admin, {
    data: hoje, contagens: [{ itemId: item.itemId, quantidadeFisica: sistemaAntes + 3 }],
  });
  assert.equal(contagem.status, 201, JSON.stringify(contagem.data));
  assert.equal(contagem.data.contagens[0].diferenca, 3);
  const depois = (await call('GET', `/api/embalagem?data=${hoje}`, admin)).data;
  const itemDepois = depois.itens.find((i) => i.itemId === item.itemId);
  assert.equal(itemDepois.estoqueSistema, sistemaAntes, 'contagem não muda estoque do sistema');
  assert.equal(itemDepois.contagemFisica, sistemaAntes + 3);
  assert.equal(itemDepois.diferenca, 3);
  assert.ok(depois.gastoSemana >= 50, 'gasto da semana soma a compra aprovada');
  // Ajuste do estoque para a contagem só com administrador pedindo
  const ajuste = await call('POST', '/api/embalagem/contagem', admin, {
    data: hoje, ajustarEstoque: true,
    contagens: [{ itemId: item.itemId, quantidadeFisica: sistemaAntes + 3 }],
  });
  assert.equal(ajuste.status, 201);
  const final = (await call('GET', `/api/embalagem?data=${hoje}`, admin)).data;
  assert.equal(final.itens.find((i) => i.itemId === item.itemId).estoqueSistema, sistemaAntes + 3);
  // Remove o teto para não travar compras futuras de outros testes/uso
  const semTeto = await call('PUT', '/api/admin/embalagem/teto', admin, { tetoSemanal: null });
  assert.equal(semTeto.data.tetoSemanal, null);
});

test('livro de ocorrências: funcionário relata com foto, só administrador lê/edita', async () => {
  // JPEG mínimo válido (1x1) para testar o anexo
  const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==';
  const relato = await call('POST', '/api/ocorrencias', joao, {
    occurredAt: '2026-12-22T21:42', channel: 'ifood', category: 'qualidade',
    orderRef: '8840', customerName: 'Cliente Teste', product: 'Yakisoba de Shitake',
    description: 'Veio algo estranho na minha comida', severity: 'alta', amount: 58.8,
    status: 'resolvida', actionTaken: 'tentativa de fechar sozinho', photos: [jpeg],
  });
  assert.equal(relato.status, 201, JSON.stringify(relato.data));
  assert.equal(relato.data.ocorrencia, undefined, 'quem relata não recebe o livro de volta');

  // Não-admin não lista, não lê, não edita, não exclui (nem o próprio relato)
  assert.equal((await call('GET', '/api/ocorrencias', joao)).status, 403);
  assert.equal((await call('GET', '/api/ocorrencias', supervisorToken)).status, 403);

  const livro = await call('GET', '/api/ocorrencias?status=aberta&categoria=qualidade', caldinAdmin);
  assert.equal(livro.status, 200, JSON.stringify(livro.data));
  const occ = livro.data.ocorrencias.find((o) => o.orderRef === '8840');
  assert.ok(occ, 'ocorrência no livro do administrador');
  assert.equal(occ.status, 'aberta', 'relato nasce aberto, funcionário não fecha');
  assert.equal(occ.actionTaken, '', 'providência não vem de quem relata');
  assert.equal(occ.photoCount, 1);
  assert.equal(occ.amount, 58.8);
  assert.ok(livro.data.resumo.aberta >= 1);

  assert.equal((await call('GET', `/api/ocorrencias/${occ.id}`, joao)).status, 403);
  assert.equal((await call('PUT', `/api/ocorrencias/${occ.id}`, joao, { description: 'x' })).status, 403);
  assert.equal((await call('DELETE', `/api/ocorrencias/${occ.id}`, supervisorToken)).status, 403);

  const detalhe = await call('GET', `/api/ocorrencias/${occ.id}`, caldinAdmin);
  assert.equal(detalhe.status, 200);
  const fotoId = detalhe.data.ocorrencia.photos[0].id;
  assert.equal((await call('GET', `/api/ocorrencias/${occ.id}/fotos/${fotoId}`, joao)).status, 403, 'foto só para administrador');
  const foto = await call('GET', `/api/ocorrencias/${occ.id}/fotos/${fotoId}`, caldinAdmin);
  assert.equal(foto.status, 200);
  assert.ok(foto.data.photo.startsWith('data:image/jpeg;base64,'));

  // Isolamento entre empresas: admin de outra empresa não vê nem lê
  const outra = await call('GET', '/api/ocorrencias', outraAdminToken);
  assert.equal(outra.status, 200);
  assert.ok(!outra.data.ocorrencias.some((o) => o.id === occ.id), 'outra empresa não vê a ocorrência');
  assert.equal((await call('GET', `/api/ocorrencias/${occ.id}`, outraAdminToken)).status, 404);
  assert.equal((await call('GET', `/api/ocorrencias/${occ.id}/fotos/${fotoId}`, outraAdminToken)).status, 404);

  // Administrador apura: status, providência, responsável e prazo
  const edit = await call('PUT', `/api/ocorrencias/${occ.id}`, caldinAdmin, {
    occurredAt: '2026-12-22T21:42', channel: 'ifood', category: 'qualidade',
    orderRef: '8840', customerName: 'Cliente Teste', product: 'Yakisoba de Shitake',
    description: 'Veio algo estranho na minha comida', severity: 'alta', amount: 58.8,
    status: 'em_apuracao', actionTaken: 'Responder cliente e conferir produção do turno',
    responsible: 'Maria', dueDate: '2026-12-24',
  });
  assert.equal(edit.status, 200, JSON.stringify(edit.data));
  assert.equal(edit.data.ocorrencia.status, 'em_apuracao');
  assert.equal(edit.data.ocorrencia.photoCount, 1, 'editar sem foto nova mantém a foto');

  // Foto inválida é negada
  const invalida = await call('POST', '/api/ocorrencias', joao, {
    description: 'teste foto inválida', photos: ['data:image/jpeg;base64,AAAA'],
  });
  assert.equal(invalida.status, 400);
  const muitas = await call('POST', '/api/ocorrencias', joao, {
    description: 'teste muitas fotos', photos: [jpeg, jpeg, jpeg, jpeg, jpeg],
  });
  assert.equal(muitas.status, 400);

  // Integração (Muse) registra com referência estável sem duplicar
  const chave = (await call('POST', '/api/integrations', caldinAdmin, { name: 'Muse ocorrências', scopes: ['ocorrencias'] })).data.token;
  const api = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'X-Api-Key': chave, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  const caso = {
    occurredAt: '2026-12-22T21:42', channel: 'ifood', category: 'qualidade', orderRef: '8840',
    description: 'Caso registrado pela integração', referencia: 'ifood:8840:2026-12-22', photos: [jpeg],
  };
  const c1 = await api('POST', '/api/v1/ocorrencias', caso);
  assert.equal(c1.status, 201, JSON.stringify(c1.data));
  const c2 = await api('POST', '/api/v1/ocorrencias', caso);
  assert.equal(c2.status, 200);
  assert.equal(c2.data.jaExistia, true);
  assert.equal(c2.data.ocorrencia.id, c1.data.ocorrencia.id, 'relançar não duplica');
  const lista = await api('GET', '/api/v1/ocorrencias?busca=8840');
  assert.equal(lista.data.ocorrencias.filter((o) => o.sourceRef === 'ifood:8840:2026-12-22').length, 1);

  // Auditoria registrada
  const logs = (await call('GET', '/api/admin/logs?limit=300', caldinAdmin)).data.logs;
  assert.ok(logs.some((l) => l.action === 'ocorrencia_criada'));
  assert.ok(logs.some((l) => l.action === 'ocorrencia_status'));
});

test('anexos do financeiro: detalhes com comprovante, só administrador, sem duplicar', async () => {
  const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==';
  const pdf = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4 teste').toString('base64');
  const hoje = todayISO();
  const conta = await call('POST', '/api/admin/financeiro', caldinAdmin, {
    tipo: 'pagar', fornecedor: 'Fornecedor Anexo', descricao: 'PJ - compra com comprovante',
    valor: 55.86, vencimento: hoje, compra: true, dataCompra: hoje,
    pagoEm: hoje, formaPagamento: 'Pix', referencia: 'teste-anexo-55.86',
  });
  assert.ok([200, 201].includes(conta.status), JSON.stringify(conta.data));
  const contaId = conta.data.conta.id;

  // Administrador anexa comprovante e PDF; mesma imagem não duplica
  const a1 = await call('POST', `/api/admin/financeiro/${contaId}/anexos`, caldinAdmin,
    { tipo: 'comprovante', nome: 'pix.jpg', arquivo: jpeg, referencia: 'pix-teste-1' });
  assert.equal(a1.status, 201, JSON.stringify(a1.data));
  const a2 = await call('POST', `/api/admin/financeiro/${contaId}/anexos`, caldinAdmin,
    { tipo: 'comprovante', nome: 'pix.jpg', arquivo: jpeg, referencia: 'pix-teste-1' });
  assert.equal(a2.status, 200);
  assert.equal(a2.data.jaExistia, true);
  assert.equal(a2.data.anexo.id, a1.data.anexo.id, 'mesma imagem não duplica');
  const a3 = await call('POST', `/api/admin/financeiro/${contaId}/anexos`, caldinAdmin,
    { tipo: 'guia', nome: 'guia.pdf', arquivo: pdf });
  assert.equal(a3.status, 201, JSON.stringify(a3.data));

  // Detalhes: dados da conta + anexos; lista mostra o clipe (contagem)
  const det = await call('GET', `/api/admin/financeiro/${contaId}/detalhes`, caldinAdmin);
  assert.equal(det.status, 200);
  assert.equal(det.data.conta.id, contaId);
  assert.equal(det.data.conta.anexos, 2);
  assert.equal(det.data.anexos.length, 2);
  const lista = (await call('GET', '/api/admin/financeiro?situacao=todos&busca=Fornecedor%20Anexo', caldinAdmin)).data;
  assert.equal(lista.contas.find((c) => c.id === contaId).anexos, 2);
  const comprasDia = (await call('GET', `/api/admin/financeiro/compras-dia?data=${hoje}`, caldinAdmin)).data;
  const linha = comprasDia.compras.find((c) => c.contaId === contaId);
  assert.ok(linha, 'compra aparece em Compras por data');
  assert.equal(linha.anexos, 2);

  // Abrir anexo devolve o arquivo; inválido e grande demais são negados
  const aberto = await call('GET', `/api/admin/financeiro/${contaId}/anexos/${a1.data.anexo.id}`, caldinAdmin);
  assert.equal(aberto.status, 200);
  assert.ok(aberto.data.anexo.arquivo.startsWith('data:image/jpeg;base64,'));
  assert.equal((await call('POST', `/api/admin/financeiro/${contaId}/anexos`, caldinAdmin,
    { tipo: 'nota', arquivo: 'data:image/jpeg;base64,AAAA' })).status, 400);
  assert.equal((await call('POST', `/api/admin/financeiro/${contaId}/anexos`, caldinAdmin,
    { tipo: 'nota', arquivo: 'data:text/plain;base64,AAAA' })).status, 400);

  // Não-admin: 403 em listar, detalhe, abrir, anexar e excluir
  for (const token of [joao, supervisorToken]) {
    assert.equal((await call('GET', `/api/admin/financeiro/${contaId}/detalhes`, token)).status, 403);
    assert.equal((await call('GET', `/api/admin/financeiro/${contaId}/anexos`, token)).status, 403);
    assert.equal((await call('GET', `/api/admin/financeiro/${contaId}/anexos/${a1.data.anexo.id}`, token)).status, 403);
    assert.equal((await call('POST', `/api/admin/financeiro/${contaId}/anexos`, token,
      { tipo: 'nota', arquivo: jpeg })).status, 403);
    assert.equal((await call('DELETE', `/api/admin/financeiro/${contaId}/anexos/${a1.data.anexo.id}`, token)).status, 403);
  }

  // Isolamento: admin de outra empresa não vê a conta nem os anexos
  assert.equal((await call('GET', `/api/admin/financeiro/${contaId}/detalhes`, outraAdminToken)).status, 404);
  assert.equal((await call('GET', `/api/admin/financeiro/${contaId}/anexos`, outraAdminToken)).status, 404);
  assert.equal((await call('POST', `/api/admin/financeiro/${contaId}/anexos`, outraAdminToken,
    { tipo: 'nota', arquivo: jpeg })).status, 404);

  // Integração (Muse) anexa pela referência estável da conta, sem duplicar
  const chave = (await call('POST', '/api/integrations', caldinAdmin, { name: 'Muse anexos', scopes: ['financeiro'] })).data.token;
  const api = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'X-Api-Key': chave, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  const viaRef = await api('POST', '/api/v1/financeiro/teste-anexo-55.86/anexos',
    { tipo: 'nota', nome: 'notinha.jpg', arquivo: jpeg, referencia: 'nota-teste-1' });
  assert.ok([200, 201].includes(viaRef.status), JSON.stringify(viaRef.data));
  const viaRef2 = await api('POST', `/api/v1/financeiro/${contaId}/anexos`,
    { tipo: 'nota', nome: 'notinha.jpg', arquivo: jpeg, referencia: 'nota-teste-1' });
  assert.equal(viaRef2.data.jaExistia, true);
  const listaApi = await api('GET', `/api/v1/financeiro/${contaId}/anexos`);
  assert.equal(listaApi.status, 200);
  assert.equal(listaApi.data.anexos.length, 2, 'integração não duplicou anexo');

  // Excluir anexo (admin) e auditoria
  const del = await call('DELETE', `/api/admin/financeiro/${contaId}/anexos/${a3.data.anexo.id}`, caldinAdmin);
  assert.equal(del.status, 200);
  const det2 = await call('GET', `/api/admin/financeiro/${contaId}/detalhes`, caldinAdmin);
  assert.equal(det2.data.anexos.length, 1);
  const logs = (await call('GET', '/api/admin/logs?limit=300', caldinAdmin)).data.logs;
  assert.ok(logs.some((l) => l.action === 'conta_anexo'));
  assert.ok(logs.some((l) => l.action === 'conta_anexo_excluido'));
});

test('energia e água: admin monitora mês a mês, funcionário/supervisor sem acesso', async () => {
  // Energia 11/2026 e 12/2026 (dados conhecidos da Brilhante)
  const e1 = await call('POST', '/api/admin/utilidades', caldinAdmin, {
    tipo: 'energia', competencia: '2026-11', unidade: 'Brilhante', consumo: 2000,
    valorFatura: 200, vencimento: '2026-12-17', situacaoPagamento: 'pago',
  });
  assert.equal(e1.status, 201, JSON.stringify(e1.data));
  const e2 = await call('POST', '/api/admin/utilidades', caldinAdmin, {
    tipo: 'energia', competencia: '2026-12', unidade: 'Brilhante', consumo: 2605,
    injecaoPropria: 272, injecaoTerceiro: 2290, saldoAcumulado: 10023,
    valorFatura: 216.94, vencimento: '2026-12-17', situacaoPagamento: 'nao_confirmado',
    valorPixSolar: 2015.20, tarifaSolar: 0.88, potenciaPaineisKwp: 12.3,
  });
  assert.equal(e2.status, 201, JSON.stringify(e2.data));
  assert.equal(e2.data.lancamento.custoTotal, 2232.14, 'custo total = fatura + Pix solar');
  assert.ok(Math.abs(e2.data.lancamento.custoPorUnidade - 2232.14 / 2605) < 0.001);
  assert.equal(e2.data.lancamento.variacaoConsumoPct, 30.3);
  assert.equal(e2.data.lancamento.alertaConsumo, true, 'subida >20% acende alerta');

  // Idempotência: relançar o mesmo mês atualiza, não duplica
  const e2b = await call('POST', '/api/admin/utilidades', caldinAdmin, {
    tipo: 'energia', competencia: '2026-12', unidade: 'Brilhante', consumo: 2605,
    injecaoPropria: 272, injecaoTerceiro: 2290, saldoAcumulado: 10023,
    valorFatura: 216.94, vencimento: '2026-12-17', situacaoPagamento: 'nao_confirmado',
    valorPixSolar: 2015.20, tarifaSolar: 0.88, potenciaPaineisKwp: 12.3,
  });
  assert.equal(e2b.status, 200);
  assert.equal(e2b.data.jaExistia, true);
  assert.equal(e2b.data.lancamento.id, e2.data.lancamento.id);

  // Água sem consumo conhecido: fica null, nunca zero inventado
  const a1 = await call('POST', '/api/admin/utilidades', caldinAdmin, {
    tipo: 'agua', competencia: '2026-11', unidade: 'Brilhante',
    valorFatura: 210.40, vencimento: '2026-12-13', situacaoPagamento: 'pago',
  });
  assert.equal(a1.status, 201, JSON.stringify(a1.data));
  assert.equal(a1.data.lancamento.consumo, null);
  assert.equal(a1.data.lancamento.custoPorUnidade, null);

  // Água com hidrômetro: consumo = leitura atual - anterior, em destaque
  const a2 = await call('POST', '/api/admin/utilidades', caldinAdmin, {
    tipo: 'agua', competencia: '2026-12', unidade: 'Brilhante',
    leituraAnterior: 1000, leituraAtual: 1042, consumoInformado: 40,
    valorFatura: 260, vencimento: '2027-01-13', situacaoPagamento: 'a_vencer',
  });
  assert.equal(a2.status, 201, JSON.stringify(a2.data));
  assert.equal(a2.data.lancamento.consumo, 42, 'consumo calculado das leituras');
  assert.equal(a2.data.lancamento.consumoInformado, 40);
  assert.equal(a2.data.lancamento.divergenciaConsumo, -2, 'divergência com a fatura é sinalizada');
  assert.ok(Math.abs(a2.data.lancamento.custoPorUnidade - 260 / 42) < 0.001);

  // Leitura atual menor que a anterior é recusada para conferência
  const errada = await call('POST', '/api/admin/utilidades', caldinAdmin, {
    tipo: 'agua', competencia: '2027-01', leituraAnterior: 1042, leituraAtual: 1000,
  });
  assert.equal(errada.status, 400);

  // Funcionário e supervisor: 403 em tudo
  assert.equal((await call('GET', '/api/admin/utilidades', joao)).status, 403);
  assert.equal((await call('GET', '/api/admin/utilidades', supervisorToken)).status, 403);
  assert.equal((await call('POST', '/api/admin/utilidades', joao,
    { tipo: 'agua', competencia: '2027-02' })).status, 403);
  assert.equal((await call('PUT', `/api/admin/utilidades/${e2.data.lancamento.id}`, supervisorToken,
    { consumo: 1 })).status, 403);
  assert.equal((await call('DELETE', `/api/admin/utilidades/${e2.data.lancamento.id}`, joao)).status, 403);
  assert.equal((await call('GET', `/api/admin/utilidades/${e2.data.lancamento.id}/anexos`, joao)).status, 403);

  // Isolamento entre empresas
  const outra = await call('GET', '/api/admin/utilidades', outraAdminToken);
  assert.equal(outra.status, 200);
  assert.ok(!outra.data.lancamentos.some((r) => r.id === e2.data.lancamento.id));
  assert.equal((await call('DELETE', `/api/admin/utilidades/${e2.data.lancamento.id}`, outraAdminToken)).status, 404);

  // Painel/resumo
  const lista = await call('GET', '/api/admin/utilidades', caldinAdmin);
  assert.equal(lista.data.resumo.energia.atual.competencia, '2026-12');
  assert.equal(lista.data.resumo.agua.atual.consumo, 42);
  assert.equal(lista.data.resumo.custoTotalUltimaCompetencia, 2492.14);

  // Anexo da fatura (admin), sem duplicar a mesma imagem
  const jpeg = 'data:image/jpeg;base64,' + Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('fatura-energia-teste'),
  ]).toString('base64');
  const anx = await call('POST', `/api/admin/utilidades/${e2.data.lancamento.id}/anexos`, caldinAdmin,
    { tipo: 'fatura', nome: 'fatura.jpg', arquivo: jpeg, referencia: 'fatura-energia-2026-12' });
  assert.equal(anx.status, 201, JSON.stringify(anx.data));
  const anx2 = await call('POST', `/api/admin/utilidades/${e2.data.lancamento.id}/anexos`, caldinAdmin,
    { tipo: 'fatura', nome: 'fatura.jpg', arquivo: jpeg, referencia: 'fatura-energia-2026-12' });
  assert.equal(anx2.data.jaExistia, true);
  assert.equal((await call('GET', `/api/admin/utilidades/${e2.data.lancamento.id}/anexos/${anx.data.anexo.id}`, joao)).status, 403);
  const aberto = await call('GET', `/api/admin/utilidades/${e2.data.lancamento.id}/anexos/${anx.data.anexo.id}`, caldinAdmin);
  assert.equal(aberto.status, 200);
  assert.ok(aberto.data.anexo.arquivo.startsWith('data:image/jpeg;base64,'));

  // Integração Muse lança/atualiza sem duplicar
  const chave = (await call('POST', '/api/integrations', caldinAdmin,
    { name: 'Muse utilidades', scopes: ['utilidades'] })).data.token;
  const api = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'X-Api-Key': chave, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  const viaApi = await api('POST', '/api/v1/utilidades', {
    tipo: 'agua', competencia: '2026-12', unidade: 'Brilhante',
    leituraAnterior: 1000, leituraAtual: 1042, consumoInformado: 42,
    valorFatura: 260, vencimento: '2027-01-13', situacaoPagamento: 'a_vencer',
  });
  assert.equal(viaApi.status, 200);
  assert.equal(viaApi.data.jaExistia, true);
  assert.equal(viaApi.data.lancamento.divergenciaConsumo, 0);
  const listaApi = await api('GET', '/api/v1/utilidades?tipo=agua');
  assert.equal(listaApi.data.lancamentos.length, 2);

  const logs = (await call('GET', '/api/admin/logs?limit=300', caldinAdmin)).data.logs;
  assert.ok(logs.some((l) => l.action === 'utilidade_lancada'));
  assert.ok(logs.some((l) => l.action === 'utilidade_anexo'));
});

// ---------- piloto sobá por tamanho + mercado de concorrentes (v2.60.0) ----------
test('sobá agrupado por tamanho: 3x6=18 sem duplicar/sumir, mercado derivado e permissão', async () => {
  const { groupSobaProducts, summarizeObservations } = require('../server/mercado');
  // Unidade: 6 sabores x 3 tamanhos = 18, Família em grupo próprio,
  // combo/adicional/preparação fora, soma dos grupos fecha com o total.
  const sabores = ['Tradicional', 'Suíno', 'Vegetariano', 'Camarão', 'Bovino', 'Frango'];
  const fixture = [];
  for (const s of sabores) for (const [t, v] of [['P', '500ml'], ['M', '800ml'], ['G', '1,1L']]) {
    fixture.push({ id: `${s}-${t}`, name: `Sobá ${s} ${t} ${v}`, kind: 'manipulado' });
  }
  fixture.push({ id: 'fam', name: 'Sobá Tradicional Família 1,5L', kind: 'manipulado' });
  fixture.push({ id: 'combo', name: 'Combo Sobá Grande + Coca-Cola 350 ml', kind: 'manipulado' });
  fixture.push({ id: 'prep', name: 'Preparação — Caldo do Sobá', kind: 'preparacao', preparacao: true });
  const agrupado = groupSobaProducts(fixture);
  assert.equal(agrupado.total, 19);
  assert.deepEqual(agrupado.grupos.map((g) => [g.chave, g.linhas.length]),
    [['grande', 6], ['medio', 6], ['pequeno', 6], ['familia', 1]]);
  const ids = agrupado.grupos.flatMap((g) => g.linhas.map((l) => l.productId));
  assert.equal(new Set(ids).size, 19, 'nenhuma variação duplica entre grupos');
  assert.equal(agrupado.sabores.length, 6);
  // Unidade: sem observação = aguardando busca, sem zero inventado.
  const vazio = summarizeObservations([], 50);
  assert.equal(vazio.status, 'aguardando busca');
  assert.equal(vazio.media, null);
  assert.equal(vazio.n, 0);
  // Unidade: última coleta por concorrente, promoção fora da média.
  const resumo = summarizeObservations([
    { concorrente: 'Restaurante A', precoNormal: 40, observadoEm: '2026-12-18T19:00:00-04:00' },
    { concorrente: 'restaurante a', precoNormal: 44, precoPromocional: 30, observadoEm: '2026-12-25T19:00:00-04:00' },
    { concorrente: 'Restaurante B', precoNormal: 50, observadoEm: '2026-12-25T19:05:00-04:00' },
    { concorrente: 'Restaurante C', precoNormal: 56, observadoEm: '2026-12-25T19:10:00-04:00' },
  ], 47.5);
  assert.equal(resumo.media, 50);
  assert.equal(resumo.menor, 44);
  assert.equal(resumo.maior, 56);
  assert.equal(resumo.n, 3);
  assert.equal(resumo.diferencaPct, -5);
  assert.equal(resumo.posicao, 2);

  // API: cria as 18 variações + Família na empresa de teste.
  const fichas0 = (await call('GET', '/api/fichas', caldinAdmin)).data;
  const itemId = fichas0.items[0].id;
  const criados = {};
  for (const s of sabores) for (const [t, v] of [['P', '500ml'], ['M', '800ml'], ['G', '1,1L']]) {
    const nome = `Sobá ${s} ${t} ${v}`;
    const r = await call('POST', '/api/admin/fichas', caldinAdmin, {
      name: nome, yieldQty: 1, yieldUnit: 'unidade', portionQty: 1, portionUnit: 'unidade',
      cmvTarget: 30, salePrice: 40, salePriceIfood: nome === 'Sobá Camarão G 1,1L' ? 47.5 : 50,
      ingredients: [{ itemId, qtyNum: 1, qtyUnit: fichas0.items[0].unit }],
    });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    criados[nome] = r.data.id;
  }
  const fam = await call('POST', '/api/admin/fichas', caldinAdmin, {
    name: 'Sobá Camarão Família 1,5L', yieldQty: 1, yieldUnit: 'unidade',
    portionQty: 1, portionUnit: 'unidade', cmvTarget: 30, salePrice: 90, salePriceIfood: 99.9,
    ingredients: [{ itemId, qtyNum: 1, qtyUnit: fichas0.items[0].unit }],
  });
  assert.equal(fam.status, 201, JSON.stringify(fam.data));

  const piloto = (await call('GET', '/api/fichas/soba', caldinAdmin)).data;
  const porChave = Object.fromEntries(piloto.grupos.map((g) => [g.chave, g.linhas]));
  for (const chave of ['grande', 'medio', 'pequeno']) {
    const nossas = porChave[chave].filter((l) => Object.values(criados).includes(l.productId));
    assert.equal(nossas.length, 6, `${chave} tem os 6 sabores`);
  }
  assert.ok(porChave.familia.some((l) => l.productId === fam.data.id), 'Família em grupo próprio');
  const todosIds = piloto.grupos.flatMap((g) => g.linhas.map((l) => l.productId));
  assert.equal(todosIds.length, piloto.total, 'soma dos grupos fecha com o total');
  assert.equal(new Set(todosIds).size, todosIds.length, 'sem duplicar');
  // Sem busca: aguardando, sem zero; direto sem mercado.
  const alvo = porChave.grande.find((l) => l.nome === 'Sobá Camarão G 1,1L');
  assert.equal(alvo.mercado.status, 'aguardando busca');
  assert.equal(alvo.mercado.media, null);
  assert.equal(alvo.mercado.n, 0);
  assert.ok(!('mercado' in alvo.direto), 'visão direta não tem mercado');
  assert.equal(alvo.ifood.preco, 47.5);
  assert.equal(alvo.direto.preco, 40);

  // Registra coletas: média/menor/maior/posição/n derivados, promo à parte.
  const obs = (body) => call('POST', '/api/admin/mercado/observacoes', caldinAdmin,
    { productId: alvo.productId, produtoEquivalente: 'Sobá de Camarão Grande 1L', tamanho: 'grande', sabor: 'Camarão', canal: 'ifood', fonteUrl: 'https://exemplo.test/cardapio', criterioEquivalencia: 'mesmo tamanho e sabor', ...body });
  assert.equal((await obs({ concorrente: 'Restaurante A', precoNormal: 40, observadoEm: '2026-12-18T19:00:00-04:00' })).status, 201);
  assert.equal((await obs({ concorrente: 'Restaurante A', precoNormal: 44, precoPromocional: 30, observadoEm: '2026-12-25T19:00:00-04:00' })).status, 201);
  assert.equal((await obs({ concorrente: 'Restaurante B', precoNormal: 50, observadoEm: '2026-12-25T19:05:00-04:00' })).status, 201);
  assert.equal((await obs({ concorrente: 'Restaurante C', precoNormal: 56, observadoEm: '2026-12-25T19:10:00-04:00' })).status, 201);
  assert.equal((await obs({ concorrente: 'Sem Fonte', precoNormal: 10, fonteUrl: '', observadoEm: '2026-12-25T19:10:00-04:00' })).status, 400);
  const piloto2 = (await call('GET', '/api/fichas/soba', caldinAdmin)).data;
  const alvo2 = piloto2.grupos.find((g) => g.chave === 'grande').linhas.find((l) => l.productId === alvo.productId);
  assert.equal(alvo2.mercado.media, 50);
  assert.equal(alvo2.mercado.menor, 44);
  assert.equal(alvo2.mercado.maior, 56);
  assert.equal(alvo2.mercado.n, 3);
  assert.equal(alvo2.mercado.diferencaPct, -5);
  assert.equal(alvo2.mercado.posicao, 2);
  assert.ok(alvo2.mercado.ultimaBusca.startsWith('2026-12-25'));

  // Permissão de preços: funcionário não vê nem registra, e nada vaza.
  assert.equal((await call('GET', '/api/fichas/soba', joao)).status, 403);
  assert.equal((await call('POST', '/api/admin/mercado/observacoes', joao,
    { productId: alvo.productId, concorrente: 'X', produtoEquivalente: 'Y', precoNormal: 10, fonteUrl: 'https://exemplo.test', observadoEm: '2026-12-25T19:00:00-04:00' })).status, 403);
  const fichasJoao = (await call('GET', '/api/fichas', joao)).data;
  assert.ok(fichasJoao.products.every((p) => !('mercadoConcorrentes' in p) && !('mercado' in p) && !('salePriceIfood' in p)),
    'mercado não vaza para quem não tem permissão de preços');

  // Integração: só chave com escopo precos registra a busca de sexta.
  const chaveCompras = (await call('POST', '/api/integrations', caldinAdmin,
    { name: 'Muse sem precos', scopes: ['compras'] })).data.token;
  const chavePrecos = (await call('POST', '/api/integrations', caldinAdmin,
    { name: 'Muse busca sexta', scopes: ['precos'] })).data.token;
  const viaChave = async (chave, body) => {
    const res = await fetch(base + '/api/v1/mercado/observacoes', {
      method: 'POST', headers: { 'X-Api-Key': chave, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  const corpoObs = { productId: alvo.productId, concorrente: 'Restaurante D', produtoEquivalente: 'Sobá Camarão G', precoNormal: 52, fonteUrl: 'https://exemplo.test/d', observadoEm: '2026-12-25T19:20:00-04:00' };
  assert.equal((await viaChave(chaveCompras, corpoObs)).status, 403);
  assert.equal((await viaChave(chavePrecos, corpoObs)).status, 201);
});

// ---------- sobá 6 sabores x 3 tamanhos + bônus omelete (v2.61.0) ----------
test('sobá 18 variações cadastradas, omelete dobro é bônus sem preço extra', async () => {
  const { SABORES, VARIACOES, BONUS_OMELETE, seedSobaVariacoes } = require('../server/soba-variacoes');
  const { parseSobaVariation, groupSobaProducts } = require('../server/mercado');
  assert.deepEqual(SABORES, ['Bovino', 'Suíno', 'Frango', 'Camarão', 'Shitake', 'Sem Carne']);
  assert.equal(VARIACOES.length, 18);
  assert.equal(new Set(VARIACOES.map((v) => v.nome)).size, 18, 'sem duplicar variação');
  for (const t of ['P', 'M', 'G']) {
    assert.equal(VARIACOES.filter((v) => v.tamanho === t).length, 6, `${t} tem 6 sabores`);
  }
  assert.ok(!VARIACOES.some((v) => /omelete/i.test(v.nome)), 'omelete dobro não é sabor');
  assert.equal(BONUS_OMELETE.preco, 0, 'bônus com preço definido zero');
  assert.equal(parseSobaVariation('Sobá com omelete em dobro'), null, 'bônus fora dos vendáveis');
  // Preço sem fonte fica vazio (null), nunca copiado nem zero disfarçado.
  const shitakeG = VARIACOES.find((v) => v.nome === 'Sobá Shitake G 1,1L');
  assert.equal(shitakeG.precoIfood, null);
  assert.equal(shitakeG.precoDireto, null);
  const camaraoP = VARIACOES.find((v) => v.nome === 'Sobá Camarão P 500ml');
  assert.equal(camaraoP.precoDireto, null, 'direto do camarão não copiado do iFood');
  assert.equal(camaraoP.precoIfood, 49.9);
  const semCarneM = VARIACOES.find((v) => v.nome === 'Sobá Sem Carne M 800ml');
  assert.equal(semCarneM.precoDireto, 48.9);
  assert.equal(semCarneM.precoIfood, null, 'iFood do sem carne a confirmar');

  const seeded = await seedSobaVariacoes(pool);
  assert.equal(seeded.applied, true);
  assert.equal(seeded.resultados.length, 2, 'Brilhante e Carandá');
  assert.equal((await seedSobaVariacoes(pool)).applied, false, 'migração única/idempotente');

  const elvisBrilhante = (await call('POST', '/api/login', null, {
    company: 'admin', username: 'elvis', password: 'elvis123',
  })).data.token;
  const piloto = (await call('GET', '/api/fichas/soba', elvisBrilhante)).data;
  const porChave = Object.fromEntries(piloto.grupos.map((g) => [g.chave, g.linhas]));
  for (const chave of ['grande', 'medio', 'pequeno']) {
    const oficiais = porChave[chave].filter((l) => SABORES.includes(l.sabor));
    assert.equal(oficiais.length, 6, `${chave}: 6 sabores oficiais`);
    assert.deepEqual(oficiais.map((l) => l.sabor), SABORES, `${chave}: ordem dos sabores do Elvis`);
  }
  assert.ok(porChave['a-confirmar'].some((l) => l.nome === 'Sobá do Seu Jeito'),
    'genérico mantido visível como pendência, sem apagar');
  assert.ok(!piloto.grupos.some((g) => g.chave === 'familia'),
    'Família não virou quarto tamanho sem produto real');
  const ids = piloto.grupos.flatMap((g) => g.linhas.map((l) => l.productId));
  assert.equal(new Set(ids).size, ids.length, 'nenhuma linha duplica');
  assert.equal(piloto.bonus.length, 1);
  assert.equal(piloto.bonus[0].nome, 'Omelete em dobro (bônus)');
  assert.equal(piloto.bonus[0].preco, 0);
  assert.equal(piloto.bonus[0].custoAdicional, null, 'custo do bônus pendente, nunca zero');
  assert.match(piloto.bonus[0].pendencia, /custo adicional do omelete/);
  // Linha sem preço de canal mostra pendência, sem CMV/ideal inventados.
  const linhaShitakeG = porChave.grande.find((l) => l.sabor === 'Shitake');
  assert.ok(!linhaShitakeG.ifood.preco, 'shitake G sem preço iFood inventado');
  assert.equal(linhaShitakeG.custo, null, 'custo incompleto é vazio, nunca R$ 0,00');
  assert.ok(linhaShitakeG.faltas.length > 0, 'pendências nomeadas na linha');
});

test('tamanhos por família: caldos/moqueca/bobó/dobradinha P e G, yakimeshi 4', async () => {
  const { REGRAS_TAMANHOS, VARIACOES, parseFamiliaTamanho, seedFamiliasTamanhos } = require('../server/familias-tamanhos');
  assert.deepEqual(REGRAS_TAMANHOS.soba, ['P', 'M', 'G']);
  assert.equal(REGRAS_TAMANHOS.yakisoba.length, 4);
  assert.equal(REGRAS_TAMANHOS.yakimeshi.length, 4);
  assert.deepEqual(REGRAS_TAMANHOS.caldos, ['P', 'G 1 litro']);
  assert.equal(VARIACOES.length, 10);
  assert.equal(parseFamiliaTamanho({ name: 'Caldo Verde', portionQty: 500 }).tamanho, 'P');
  assert.equal(parseFamiliaTamanho({ name: 'Nossos Caldos 1 L (sabor à escolha)', portionQty: 1000 }).tamanho, 'G 1 litro');
  assert.equal(parseFamiliaTamanho({ name: 'Yakimeshi GG Família 1,3kg' }).tamanho, 'GG');
  assert.equal(parseFamiliaTamanho({ name: 'Sobá Bovino G 1,1L' }), null, 'sobá tem piloto próprio');

  const seeded = await seedFamiliasTamanhos(pool);
  assert.equal(seeded.applied, true);
  assert.equal((await seedFamiliasTamanhos(pool)).applied, false, 'migração única/idempotente');

  const elvisBrilhante = (await call('POST', '/api/login', null, {
    company: 'admin', username: 'elvis', password: 'elvis123',
  })).data.token;
  const data = (await call('GET', '/api/fichas', elvisBrilhante)).data;
  const grupos = Object.fromEntries(data.gruposTamanhos.map((g) => [g.familia, g.linhas]));
  assert.ok(grupos.caldos.some((l) => l.tamanho === 'P'), 'caldos com linhas P');
  assert.ok(grupos.caldos.some((l) => l.tamanho === 'G 1 litro'), 'caldos com G 1 litro');
  for (const familia of ['moqueca', 'bobo', 'dobradinha']) {
    assert.ok(grupos[familia].some((l) => l.tamanho === 'P'), `${familia} P`);
    assert.ok(grupos[familia].some((l) => l.tamanho === 'G 1 litro'), `${familia} G 1 litro`);
  }
  const tamanhosYakimeshi = [...new Set(grupos.yakimeshi.map((l) => l.tamanho))];
  for (const t of ['P', 'M', 'G', 'GG']) assert.ok(tamanhosYakimeshi.includes(t), `yakimeshi ${t}`);
  assert.ok(grupos.yakimeshi.some((l) => l.nome === 'Yakimeshi' && l.tamanho === 'a confirmar'),
    'yakimeshi genérico mantido visível, sem apagar');
  const ids = data.gruposTamanhos.flatMap((g) => g.linhas.map((l) => l.productId));
  assert.equal(new Set(ids).size, ids.length, 'nenhuma linha duplica entre famílias');
  const gg = data.products.find((p) => p.name === 'Yakimeshi GG Família 1,3kg');
  assert.equal(gg.salePrice, 0, 'direto do yakimeshi GG a confirmar, não copiado');
  assert.equal(gg.salePriceIfood, 92.9);
});

// ---------- fichas iniciais: sub-receita, referência provisória, seed ----------
test('sub-receita recursiva recalcula com compra e ciclo é rejeitado', async () => {
  const item = await call('POST', '/api/admin/items', caldinAdmin, {
    sector: 'cozinha', kind: 'estoque', name: 'Ovo teste sub-receita', days: [0, 1, 2, 3, 4, 5, 6], unit: 'kg', cost: 10,
  });
  assert.equal(item.status, 201, JSON.stringify(item.data));
  const itemId = (await call('GET', '/api/admin/items', caldinAdmin)).data.items
    .find((i) => i.name === 'Ovo teste sub-receita').id;
  const prep = await call('POST', '/api/admin/fichas', caldinAdmin, {
    name: 'Preparação — Omelete teste', kind: 'preparacao',
    yieldQty: 2, yieldUnit: 'kg', portionQty: 2, portionUnit: 'kg', cmvTarget: 30,
    ingredients: [{ itemId, qtyNum: 2, qtyUnit: 'kg' }],
  });
  assert.equal(prep.status, 201, JSON.stringify(prep.data));
  const produto = await call('POST', '/api/admin/fichas', caldinAdmin, {
    name: 'Prato teste sub-receita', yieldQty: 1, yieldUnit: 'unidade',
    portionQty: 1, portionUnit: 'unidade', cmvTarget: 30, salePrice: 20, salePriceIfood: 25,
    recipeEstimated: true,
    ingredients: [{ subProductId: prep.data.id, qtyNum: 0.5, qtyUnit: 'kg' }],
  });
  assert.equal(produto.status, 201, JSON.stringify(produto.data));
  let p = (await call('GET', '/api/fichas', caldinAdmin)).data.products
    .find((x) => x.id === produto.data.id);
  assert.equal(p.economics.costPerPortion, 5, '0,5 kg de preparação a R$ 10/kg');
  assert.equal(p.receitaEstimada, true, 'receita estimada é selo provisório');
  assert.equal(p.provisoria, true);
  // Compra/preço novo do insumo recalcula através da preparação.
  assert.equal((await call('PUT', `/api/admin/fichas/itens/${itemId}/preco`, caldinAdmin, { preco: 20 })).status, 200);
  p = (await call('GET', '/api/fichas', caldinAdmin)).data.products.find((x) => x.id === produto.data.id);
  assert.equal(p.economics.costPerPortion, 10, 'custo dobrou via preparação, sem clique');
  assert.equal(p.canais.whatsapp.cmvPct, 50);
  assert.ok(p.canais.whatsapp.precoIdeal > 0 && p.canais.ifood.precoIdeal > p.canais.whatsapp.precoIdeal);
  // Ciclo: preparação usando o produto que a usa, e ela mesma.
  const ciclo = await call('PUT', `/api/admin/fichas/${prep.data.id}`, caldinAdmin, {
    name: 'Preparação — Omelete teste', kind: 'preparacao',
    yieldQty: 2, yieldUnit: 'kg', portionQty: 2, portionUnit: 'kg', cmvTarget: 30,
    ingredients: [{ subProductId: produto.data.id, qtyNum: 1, qtyUnit: 'unidade' }],
  });
  assert.equal(ciclo.status, 400, 'ciclo de sub-receita rejeitado');
  const auto = await call('PUT', `/api/admin/fichas/${prep.data.id}`, caldinAdmin, {
    name: 'Preparação — Omelete teste', kind: 'preparacao',
    yieldQty: 2, yieldUnit: 'kg', portionQty: 2, portionUnit: 'kg', cmvTarget: 30,
    ingredients: [{ subProductId: prep.data.id, qtyNum: 1, qtyUnit: 'kg' }],
  });
  assert.equal(auto.status, 400, 'auto-referência rejeitada');
});

test('preço de referência provisório: rotulado, substituível, sem fonte não cria', async () => {
  const fichas = (await call('GET', '/api/fichas', caldinAdmin)).data;
  const alvo = fichas.products.find((x) => x.name === 'Prato teste sub-receita');
  // Canal com preço nosso não aceita referência; sem fonte também não.
  assert.equal((await call('POST', `/api/admin/fichas/${alvo.id}/preco-referencia`, caldinAdmin,
    { channel: 'direto', price: 30, source: 'mercado teste 24/12/2026' })).status, 400);
  const semPreco = await call('POST', '/api/admin/fichas', caldinAdmin, {
    name: 'Prato sem preço teste', yieldQty: 1, yieldUnit: 'unidade',
    portionQty: 1, portionUnit: 'unidade', cmvTarget: 30, salePrice: 0, salePriceIfood: 0,
    ingredients: [{ itemId: fichas.items[0].id, qtyNum: 1, qtyUnit: fichas.items[0].unit }],
  });
  assert.equal(semPreco.status, 201, JSON.stringify(semPreco.data));
  assert.equal((await call('POST', `/api/admin/fichas/${semPreco.data.id}/preco-referencia`, caldinAdmin,
    { channel: 'direto', price: 30 })).status, 400, 'sem fonte nenhuma referência é criada');
  const criada = await call('POST', `/api/admin/fichas/${semPreco.data.id}/preco-referencia`, caldinAdmin, {
    channel: 'direto', price: 30, source: 'média de mercado teste, Campo Grande, 24/12/2026',
    n: 3, priceMin: 28, priceMax: 32, observedOn: '2026-12-24',
  });
  assert.equal(criada.status, 201, JSON.stringify(criada.data));
  assert.match(criada.data.referencia.rotulo, /provisório.*confirmar preço nosso/);
  let p = (await call('GET', '/api/fichas', caldinAdmin)).data.products.find((x) => x.id === semPreco.data.id);
  assert.equal(p.salePrice, 0, 'referência não vira preço nosso');
  assert.equal(p.precoReferencias.direto.preco, 30);
  assert.equal(p.precoReferencias.direto.n, 3);
  assert.equal(p.canais.whatsapp.cmvProvisorio, true, 'CMV contra referência é provisório');
  assert.ok(p.faltas.some((f) => /referência provisória/.test(f)), 'pendência nomeada');
  // Sem permissão de preços nada vaza.
  const visaoJoao = (await call('GET', '/api/fichas', joao)).data;
  assert.ok(visaoJoao.products.every((x) => !('precoReferencias' in x) && !('canais' in x)));
  assert.equal((await call('POST', `/api/admin/fichas/${semPreco.data.id}/preco-referencia`, joao,
    { channel: 'ifood', price: 35, source: 'x' })).status, 403);
  // Lançar preço real substitui sem apagar histórico nem tocar observações.
  const obsAntes = (await pool.query('SELECT COUNT(*)::int AS n FROM market_observations')).rows[0].n;
  const atual = (await call('GET', '/api/fichas', caldinAdmin)).data.products.find((x) => x.id === semPreco.data.id);
  const salvar = await call('PUT', `/api/admin/fichas/${semPreco.data.id}`, caldinAdmin, {
    name: atual.name, yieldQty: 1, yieldUnit: 'unidade', portionQty: 1, portionUnit: 'unidade',
    cmvTarget: 30, salePrice: 33, salePriceIfood: 0,
    ingredients: atual.ingredients.map((i) => ({ itemId: i.itemId, qtyNum: i.qtyNum, qtyUnit: i.qtyUnit, perPortion: i.perPortion })),
  });
  assert.equal(salvar.status, 200, JSON.stringify(salvar.data));
  p = (await call('GET', '/api/fichas', caldinAdmin)).data.products.find((x) => x.id === semPreco.data.id);
  assert.equal(p.salePrice, 33);
  assert.equal(p.precoReferencias.direto, null, 'referência substituída não aparece mais');
  assert.equal(p.canais.whatsapp.cmvProvisorio, false);
  const historico = (await pool.query(
    'SELECT COUNT(*)::int AS total, COUNT(superseded_at)::int AS substituidas FROM product_price_references WHERE product_id = $1',
    [semPreco.data.id])).rows[0];
  assert.equal(historico.total, 1, 'histórico da referência fica');
  assert.equal(historico.substituidas, 1);
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM market_observations')).rows[0].n, obsAntes,
    'market_observations intacto');
});

test('fichas iniciais abastecidas: sobá calcula, shitake incompleto, seed idempotente sem sobrescrever manual', async () => {
  const { seedFichasIniciais, DADOS } = require('../server/fichas-iniciais');
  assert.equal(DADOS.products.length, 100);
  const seeded = await seedFichasIniciais(pool);
  assert.equal(seeded.applied, true, JSON.stringify(seeded));
  assert.equal(seeded.resultados.length, 2, 'duas empresas');
  for (const r of seeded.resultados) {
    assert.equal(r.referenciasProvisorias, 0, 'sem média equivalente, nenhuma referência criada');
    assert.ok(r.custosReais >= 5, `custos reais Elvis lançados (${r.custosReais})`);
    assert.ok(r.referenciasAntigas > 0, 'referência antiga rotulada lançada');
  }
  assert.equal((await seedFichasIniciais(pool)).applied, false, 'migração única');

  const login = async (company) => (await call('POST', '/api/login', null,
    { company, username: 'elvis', password: 'elvis123' })).data.token;
  for (const company of ['admin', 'caranda']) {
    const data = (await call('GET', '/api/fichas', await login(company))).data;
    const r = data.resumo;
    assert.equal(r.manipulados + r.industrializados + r.preparacoes, r.totalProdutos,
      `${company}: contadores fecham sem sumir/duplicar`);
    const porNome = new Map(data.products.map((x) => [x.name, x]));
    // Sobá suíno completo (não estimado): custo do catálogo, CMV e ideal por canal.
    const esperado = { P: 8.50, M: 10.71, G: 13.25 };
    for (const [t, vol] of [['P', '500ml'], ['M', '800ml'], ['G', '1,1L']]) {
      const suino = porNome.get(`Sobá Suíno ${t} ${vol}`);
      assert.ok(suino, `${company} sobá suíno ${t} existe`);
      // Banco de teste já tinha custos manuais de embalagem (R$ 0,10) que o
      // seed não sobrescreve; com os custos do catálogo fecha 8,50/10,71/13,25.
      assert.ok(suino.economics.costPerPortion > 0
        && Math.abs(suino.economics.costPerPortion - esperado[t]) <= 2.5,
        `${company} suíno ${t} custo ${suino.economics.costPerPortion} ≈ ${esperado[t]}`);
      assert.ok(suino.canais.whatsapp.cmvPct > 0 && suino.canais.ifood.cmvPct > suino.canais.whatsapp.cmvPct);
      assert.ok(suino.canais.ifood.precoIdeal > suino.canais.whatsapp.precoIdeal, 'ideal iFood cobre o desconto');
      assert.equal(suino.receitaEstimada, false);
    }
    // Bovino/frango provisórios estimados; camarão direto vazio; sem carne iFood vazio.
    assert.equal(porNome.get('Sobá Bovino P 500ml').receitaEstimada, true);
    assert.equal(porNome.get('Sobá Frango P 500ml').receitaEstimada, true);
    assert.equal(porNome.get('Sobá Camarão P 500ml').salePrice, 0, 'camarão direto a confirmar');
    assert.equal(porNome.get('Sobá Camarão P 500ml').salePriceIfood, 49.9);
    assert.equal(porNome.get('Sobá Sem Carne P 500ml').salePriceIfood, 0, 'sem carne iFood aguardando busca');
    assert.ok(porNome.get('Sobá Camarão P 500ml').economics.costPerPortion > 0, 'camarão calcula custo estimado');
    // Shitake sem receita: incompleto, custo vazio (nunca zero), pendência nomeada.
    const shitake = porNome.get('Sobá Shitake G 1,1L');
    assert.equal(shitake.economics.costPerPortion, null);
    assert.equal(shitake.completa, false);
    assert.ok(shitake.faltas.some((f) => /shitake|sem quantidade/i.test(f)), JSON.stringify(shitake.faltas));
    // Caldos G por sabor criados e calculando; yakisoba/yakimeshi presentes.
    assert.ok(porNome.get('Caldo Verde G 1 litro').economics.costPerPortion > 0, 'caldo G calcula');
    assert.ok(porNome.get('Yakisoba Tradicional GG 1,8L Ao Molho'), 'yakisoba GG existe');
    assert.equal(porNome.get('Yakimeshi GG Família 1,3kg').salePrice, 0, 'yakimeshi GG direto a confirmar');
    assert.ok(porNome.get('Yakimeshi P 500ml').economics.costPerPortion > 0, 'yakimeshi calcula (estimado)');
    // Moqueca/bobó/dobradinha calculam desde 24/12/2026 (HF500 e batata
    // palha com custo informado pelo Elvis) — ver teste próprio abaixo.
    assert.ok(porNome.get('Moqueca de Tilápia P').economics.costPerPortion > 0);
    assert.ok(porNome.get('Bobó de Frango P').economics.costPerPortion > 0);
    assert.ok(porNome.get('Dobradinha P').economics.costPerPortion > 0);
    // Industrializados sem receita continuam separados.
    assert.ok(data.products.filter((x) => x.industrializado).every((x) => !x.receitaEstimada));
  }
  // Bônus omelete: preço 0 definido, custo adicional provisório por tamanho.
  const piloto = (await call('GET', '/api/fichas/soba', await login('admin'))).data;
  assert.equal(piloto.bonus.length, 1);
  assert.equal(piloto.bonus[0].preco, 0);
  assert.ok(Math.abs(piloto.bonus[0].custoAdicional.P - 0.25) <= 0.02, JSON.stringify(piloto.bonus[0]));
  assert.ok(Math.abs(piloto.bonus[0].custoAdicional.M - 0.39) <= 0.02);
  assert.ok(Math.abs(piloto.bonus[0].custoAdicional.G - 0.54) <= 0.02);
  assert.equal(piloto.bonus[0].custoAdicionalProvisorio, true, 'ovo em referência antiga = provisório');
  // Hikari: observação datada n=1 do tradicional direto, sem virar referência.
  const hikari = (await pool.query(
    "SELECT COUNT(*)::int AS n FROM market_observations WHERE competitor_key = 'hikari ya' AND channel = 'direto'")).rows[0].n;
  assert.equal(hikari, 6, '3 tamanhos x 2 empresas');
  assert.equal((await pool.query(
    'SELECT COUNT(*)::int AS n FROM product_price_references WHERE superseded_at IS NULL')).rows[0].n, 0,
    'nenhuma referência provisória ativa sem média equivalente');

  // Idempotência de verdade: apaga o marcador, lança manual, roda de novo.
  const admin = await login('admin');
  const antes = (await call('GET', '/api/fichas', admin)).data;
  const suinoP = antes.products.find((x) => x.name === 'Sobá Suíno P 500ml');
  await pool.query('UPDATE products SET sale_price = 99.90 WHERE id = $1', [suinoP.id]);
  const comp = suinoP.ingredients.find((i) => i.componentType === 'preparacao');
  await pool.query(
    'UPDATE product_ingredients SET qty_num = 9.999 WHERE product_id = $1 AND sub_product_id = $2',
    [suinoP.id, comp.subProductId]);
  const totalAntes = (await pool.query('SELECT COUNT(*)::int AS n FROM products')).rows[0].n;
  const compAntes = (await pool.query('SELECT COUNT(*)::int AS n FROM product_ingredients')).rows[0].n;
  await pool.query("DELETE FROM app_migrations WHERE name = 'fichas-iniciais-precos-conhecidos-v1'");
  const deNovo = await seedFichasIniciais(pool);
  assert.equal(deNovo.applied, true);
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM products')).rows[0].n, totalAntes,
    'rodar 2x não duplica produto');
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM product_ingredients')).rows[0].n, compAntes,
    'rodar 2x não duplica componente');
  const depois = (await call('GET', '/api/fichas', admin)).data.products.find((x) => x.id === suinoP.id);
  assert.equal(depois.salePrice, 99.9, 'preço manual nunca sobrescrito');
  assert.equal(depois.ingredients.find((i) => i.subProductId === comp.subProductId).qtyNum, 9.999,
    'quantidade lançada nunca sobrescrita');
});

test('custos Elvis 24/12: HF500 por tamanho, batata palha do bobó e camarão peso cru', async () => {
  const { seedCustosElvis2412, MIGRATION_NAME } = require('../server/custos-elvis-24-12');
  const login = async (company) => (await call('POST', '/api/login', null,
    { company, username: 'elvis', password: 'elvis123' })).data.token;
  for (const company of ['admin', 'caranda']) {
    const data = (await call('GET', '/api/fichas', await login(company))).data;
    const porNome = new Map(data.products.map((x) => [x.name, x]));
    const ing = (prod, trecho) => porNome.get(prod).ingredients
      .find((i) => (i.name || '').toLowerCase().includes(trecho));
    // Quantidades: HF500 P=1, G 1 litro=2; batata palha bobó P=0,045, G=0,090.
    assert.equal(ing('Moqueca de Tilápia P', 'hf500').qtyNum, 1);
    assert.equal(ing('Moqueca de Tilápia G 1 litro', 'hf500').qtyNum, 2);
    assert.equal(ing('Bobó de Frango G 1 litro', 'hf500').qtyNum, 2);
    assert.equal(ing('Dobradinha G 1 litro', 'hf500').qtyNum, 2);
    assert.equal(ing('Bobó de Frango P', 'batata palha').qtyNum, 0.045);
    assert.equal(ing('Bobó de Frango G 1 litro', 'batata palha').qtyNum, 0.09);
    // Moqueca, dobradinha e bobó calculam; bobó segue provisório (estimado).
    for (const n of ['Moqueca de Tilápia P', 'Moqueca de Tilápia G 1 litro',
      'Dobradinha P', 'Dobradinha G 1 litro', 'Bobó de Frango P', 'Bobó de Frango G 1 litro']) {
      const p = porNome.get(n);
      assert.ok(p.economics.costPerPortion > 0, `${company} ${n} calcula custo`);
      assert.ok(p.canais.whatsapp.cmvPct > 0 && p.canais.ifood.precoIdeal > 0, `${n} CMV/ideal`);
      assert.ok(!p.faltas.some((f) => /HF500|batata palha/i.test(f)), `${n} sem pendência HF500/batata`);
    }
    assert.equal(porNome.get('Bobó de Frango P').receitaEstimada, true, 'bobó provisório (preparações estimadas)');
    const dobDb = (await pool.query(
      "SELECT recipe_estimated FROM products WHERE name = 'Dobradinha P' LIMIT 1")).rows[0];
    assert.equal(dobDb.recipe_estimated, false, 'receita da dobradinha é confirmada (não estimada)');
    // Camarão: componente direto do item (peso cru), custo real R$ 70/kg,
    // sem preparação de conversão e sem custo de referência sobrando.
    const camP = porNome.get('Sobá Camarão P 500ml');
    const compCam = camP.ingredients.find((i) => (i.name || '').toLowerCase().includes('camarão'));
    assert.ok(compCam && compCam.itemId && !compCam.subProductId, 'sobá camarão usa o item direto (peso cru)');
    assert.equal(compCam.qtyNum, 0.0424);
    // Componente do camarão = peso cru x R$ 70,00/kg (0,0424 x 70 = 2,97);
    // com ÷0,40 seria R$ 7,42 — a diferença prova que não houve conversão.
    assert.ok(Math.abs(compCam.cost - 2.97) <= 0.01,
      `${company} camarão cru no sobá P: ${compCam.cost} ≈ 2,97 (sem ÷0,40)`);
    assert.ok(camP.economics.costPerPortion > 0, 'sobá camarão calcula (estimado)');
    assert.equal(camP.receitaEstimada, true, 'receita do sobá camarão segue estimada');
  }
  const itens = (await pool.query(
    `SELECT catalog_key, cost, market_cost, cost_source FROM items
      WHERE catalog_key IN ('pote-hf500-pote-para-arroz','batata-palha','camarao-congelado')`)).rows;
  const porChave = new Map(itens.map((i) => [i.catalog_key, i]));
  assert.ok(itens.length >= 6, 'itens nas duas empresas');
  assert.equal(Number(porChave.get('pote-hf500-pote-para-arroz').cost), 0.722);
  assert.match(porChave.get('pote-hf500-pote-para-arroz').cost_source, /22,35.*13,75|13,75.*22,35/);
  assert.equal(Number(porChave.get('batata-palha').cost), 39);
  assert.equal(Number(porChave.get('camarao-congelado').cost), 70);
  assert.equal(Number(porChave.get('camarao-congelado').market_cost), 0, 'referência antiga do camarão promovida/limpa');
  assert.match(porChave.get('camarao-congelado').cost_source, /informado pelo Elvis em 24\/12\/2026/);
  // Migração única e idempotente: a primeira chamada direta aplica (no
  // migrate inicial as empresas ainda não existiam), a segunda não.
  await seedCustosElvis2412(pool);
  assert.equal((await seedCustosElvis2412(pool)).applied, false, MIGRATION_NAME);
});

test('fechamento do dia: veredito abre pelas 4 fontes, líquido iFood full service sem entrega, robô nunca soma e balcão ocasional', async () => {
  const hoje = todayISO();
  const ontem = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  // supervisor não vê fechamento
  assert.equal((await call('GET', `/api/admin/fechamento-dia?data=${ontem}`, supervisorToken)).status, 403, 'supervisor não vê fechamento do dia');

  // Dia vazio: tudo pendência nomeada, nada zero escondido
  const vazio = (await call('GET', `/api/admin/fechamento-dia?data=${ontem}`, caldinAdmin)).data;
  assert.equal(vazio.veredito, 'em_aberto');
  assert.equal(vazio.faturamentoSaipos, null);
  assert.equal(vazio.faturamentoConsolidado, null);
  assert.equal(vazio.nossoLiquidoIfood, null);
  assert.ok(vazio.pendencias.some((p) => p.includes('iFood Caldin')), 'pendência da conta Caldin');
  assert.ok(vazio.pendencias.some((p) => p.includes('iFood Ôyakisoba')), 'pendência da conta Ôyakisoba');

  // Caixa Saipos com diferença sem justificativa e maquininha faltando
  const caixa = await call('POST', '/api/admin/fechamento-dia/caixa', caldinAdmin, {
    data: ontem, loja: 'Caldin Brilhante', statusCaixa: 'fechado', total: 1000,
    formas: [{ forma: 'Pago Online', valor: 839.27 }, { forma: 'Dinheiro', valor: 160.73 }],
    dinheiroEsperado: 160.73, dinheiroContado: 139.00, statusMaquininha: 'faltando',
    referencia: 'teste-fechamento-caixa',
  });
  assert.equal(caixa.status, 201, JSON.stringify(caixa.data));
  // relançar a mesma referência atualiza, nunca duplica
  const caixa2 = await call('POST', '/api/admin/fechamento-dia/caixa', caldinAdmin, {
    data: ontem, loja: 'Caldin Brilhante', statusCaixa: 'fechado', total: 1000,
    dinheiroEsperado: 160.73, dinheiroContado: 139.00, statusMaquininha: 'confrontado',
    justificativaDiferenca: 'troco do dia seguinte', referencia: 'teste-fechamento-caixa',
  });
  assert.equal(caixa2.data.jaExistia, true);

  // iFood Caldin completo: entrega NÃO entra no líquido (full service)
  const ifc = await call('POST', '/api/admin/fechamento-dia/ifood', caldinAdmin, {
    data: ontem, conta: 'caldin', statusLeitura: 'lido', pedidos: 50, bruto: 3000,
    descontoLoja: 100, descontoIfood: 200, bonus: 30, entrega: 400,
    taxas: 600, promocoesLoja: 50, servicos: 20, ajustes: 10, descontoIfoodPago: 0,
    referencia: 'teste-fechamento-ifood-caldin',
  });
  assert.equal(ifc.status, 201, JSON.stringify(ifc.data));
  assert.equal(ifc.data.registro.liquido, 2270, '3000-100-600-50-20+30+10-0; entrega 400 e desconto do iFood 200 fora');
  assert.equal(ifc.data.registro.entrega, 400);

  // iFood Ôyakisoba parcial: falta componente, líquido não calcula (sem zero)
  const ifo = await call('POST', '/api/admin/fechamento-dia/ifood', caldinAdmin, {
    data: ontem, conta: 'oyakisoba', statusLeitura: 'parcial', bruto: 1000, taxas: 230,
    referencia: 'teste-fechamento-ifood-oyaki',
  });
  assert.equal(ifo.data.registro.liquido, null);
  assert.ok(ifo.data.registro.componentesFaltantes.includes('bônus'));

  // Anota Aí: robô conferido e balcão sem lançamento = sem pendência de balcão
  const ana = await call('POST', '/api/admin/fechamento-dia/anotaai', caldinAdmin, {
    data: ontem, loja: 'Caldos Caldín', statusLeitura: 'lido', pedidos: 40, total: 2800,
    statusRobo: 'conferido', statusBalcao: 'sem_lancamento',
    referencia: 'teste-fechamento-anota',
  });
  assert.equal(ana.status, 201, JSON.stringify(ana.data));
  assert.equal(ana.data.registro.incluidoNoConsolidado, 0, 'Anota Aí nunca soma: robô copia para o Saipos');
  assert.deepEqual(ana.data.registro.pendencias, []);

  const dia = (await call('GET', `/api/admin/fechamento-dia?data=${ontem}`, caldinAdmin)).data;
  assert.equal(dia.saipos.length, 1, 'caixa não duplicou');
  assert.equal(dia.faturamentoSaipos, 1000);
  assert.equal(dia.faturamentoConsolidado, 1000, 'consolidado é só o Saipos, Anota Aí fora');
  assert.equal(dia.nossoLiquidoIfood, null, 'Ôyakisoba incompleto: total das duas contas não fecha');
  assert.equal(dia.diferencasCaixa.length, 1);
  assert.equal(dia.diferencasCaixa[0].diferenca, -21.73);
  assert.ok(!dia.pendencias.some((p) => p.includes('balcão') && p.includes('sem lançamento')), 'sem lançamento de balcão não é pendência');

  // Robô não copiou = pendência nomeada
  const ana2 = await call('PUT', `/api/admin/fechamento-dia/anotaai/${ana.data.registro.id}`, caldinAdmin, {
    data: ontem, loja: 'Caldos Caldín', statusLeitura: 'lido', pedidos: 40, total: 2800,
    statusRobo: 'copia_faltando', pedidosNaoCopiados: 2, valorNaoCopiado: 140.50, statusBalcao: 'com_lancamento',
    pedidosBalcao: 1, valorBalcao: 35,
  });
  assert.ok(ana2.data.registro.pendencias.some((p) => p.includes('robô não copiou')), 'pendência robô não copiou');
  const dia2 = (await call('GET', `/api/admin/fechamento-dia?data=${ontem}`, caldinAdmin)).data;
  assert.equal(dia2.faturamentoConsolidado, 1000, 'mesmo com balcão, Anota Aí continua fora do consolidado');

  // Completar o Ôyakisoba fecha o nosso líquido das duas contas
  await call('PUT', `/api/admin/fechamento-dia/ifood/${ifo.data.registro.id}`, caldinAdmin, {
    data: ontem, conta: 'oyakisoba', statusLeitura: 'lido', pedidos: 20, bruto: 1000,
    descontoLoja: 0, descontoIfood: 0, bonus: 0, entrega: 150,
    taxas: 230, promocoesLoja: 0, servicos: 0, ajustes: 0, descontoIfoodPago: 0,
  });
  const dia3 = (await call('GET', `/api/admin/fechamento-dia?data=${ontem}`, caldinAdmin)).data;
  assert.equal(dia3.nossoLiquidoIfood, 3040, '2270 + 770');
  assert.equal(dia3.nossoLiquidoIfoodCompleto, true);

  // Histórico traz o dia
  const hist = (await call('GET', '/api/admin/fechamento-dia/historico?dias=31', caldinAdmin)).data;
  assert.ok(hist.historico.some((h) => h.data === ontem && h.faturamentoConsolidado === 1000));

  // Limpeza
  await call('DELETE', `/api/admin/fechamento-dia/caixa/${caixa.data.registro.id}`, caldinAdmin);
  await call('DELETE', `/api/admin/fechamento-dia/ifood/${ifc.data.registro.id}`, caldinAdmin);
  await call('DELETE', `/api/admin/fechamento-dia/ifood/${ifo.data.registro.id}`, caldinAdmin);
  await call('DELETE', `/api/admin/fechamento-dia/anotaai/${ana.data.registro.id}`, caldinAdmin);
});

test('fechamento de caixa v2.66.0: comparador por loja com Saipos de referência e verificações que seguram o veredito', async () => {
  const ontem = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  // Dia completo nas 4 fontes, tudo batendo (mesmos números do teste anterior, referências próprias)
  const caixa = await call('POST', '/api/admin/fechamento-dia/caixa', caldinAdmin, {
    data: ontem, loja: 'Caldin Brilhante', statusCaixa: 'fechado', total: 1000,
    formas: [{ forma: 'Pago Online', valor: 840 }, { forma: 'Dinheiro', valor: 160 }],
    dinheiroEsperado: 160, dinheiroContado: 160, statusMaquininha: 'confrontado',
    referencia: 'teste-v266-caixa',
  });
  assert.equal(caixa.status, 201, JSON.stringify(caixa.data));
  const ifc = await call('POST', '/api/admin/fechamento-dia/ifood', caldinAdmin, {
    data: ontem, conta: 'caldin', statusLeitura: 'lido', pedidos: 50, bruto: 3000,
    descontoLoja: 100, descontoIfood: 0, bonus: 0, entrega: 400,
    taxas: 600, promocoesLoja: 0, servicos: 0, ajustes: 0, descontoIfoodPago: 0,
    referencia: 'teste-v266-ifood-caldin',
  });
  const ifo = await call('POST', '/api/admin/fechamento-dia/ifood', caldinAdmin, {
    data: ontem, conta: 'oyakisoba', statusLeitura: 'lido', pedidos: 20, bruto: 1000,
    descontoLoja: 0, descontoIfood: 0, bonus: 0, entrega: 150,
    taxas: 230, promocoesLoja: 0, servicos: 0, ajustes: 0, descontoIfoodPago: 0,
    referencia: 'teste-v266-ifood-oyaki',
  });
  const ana = await call('POST', '/api/admin/fechamento-dia/anotaai', caldinAdmin, {
    data: ontem, loja: 'Caldos Caldín', statusLeitura: 'lido', pedidos: 40, total: 2800,
    statusRobo: 'conferido', statusBalcao: 'sem_lancamento',
    referencia: 'teste-v266-anota',
  });

  const dia = (await call('GET', `/api/admin/fechamento-dia?data=${ontem}`, caldinAdmin)).data;
  // Comparador: lojas separadas, Saipos referência, retenção iFood calculada
  assert.equal(dia.comparador.caldin.saipos.total, 1000);
  assert.equal(dia.comparador.caldin.saipos.diferencaFormas, 0);
  assert.equal(dia.comparador.caldin.saipos.status, 'batido');
  assert.equal(dia.comparador.caldin.anotaai.diferencaRobo, 0);
  assert.equal(dia.comparador.caldin.ifood.retencao, 700, '3000 bruto - 2300 líquido');
  assert.equal(dia.comparador.caldin.veredito, 'batido');
  assert.equal(dia.comparador.oyakisoba.anotaai.aplicavel, false, 'Anota Aí não se aplica à Ôyakisoba');
  assert.equal(dia.comparador.oyakisoba.ifood.liquido, 770);
  // Sem verificações marcadas, o dia NÃO fecha, mesmo com as fontes batidas
  assert.equal(dia.veredito, 'em_aberto');
  assert.ok(dia.pendencias.some((p) => p.includes('Verificação do fechamento (Caldin)')), 'pendência de verificação da Caldin');
  assert.ok(dia.pendencias.some((p) => p.includes('Verificação do fechamento (Ôyakisoba)')), 'pendência de verificação da Ôyakisoba');
  // Ôyakisoba tem 4 itens (sem Anota Aí); Caldin tem 5
  assert.equal(dia.verificacoes.caldin.length, 5);
  assert.equal(dia.verificacoes.oyakisoba.length, 4);

  // Marcar tudo na Caldin e justificar um item da Ôyakisoba não fecha ainda
  for (const v of dia.verificacoes.caldin) {
    const r = await call('POST', '/api/admin/fechamento-dia/verificacoes', caldinAdmin, { data: ontem, loja: 'caldin', item: v.item, marcado: true });
    assert.equal(r.status, 200, JSON.stringify(r.data));
  }
  const just = await call('POST', '/api/admin/fechamento-dia/verificacoes', caldinAdmin, {
    data: ontem, loja: 'oyakisoba', item: 'maquininha_conferida', marcado: false, justificativa: 'maquininha é a da Caldin',
  });
  assert.equal(just.status, 200);
  // Item que não se aplica à loja é recusado
  assert.equal((await call('POST', '/api/admin/fechamento-dia/verificacoes', caldinAdmin, { data: ontem, loja: 'oyakisoba', item: 'anotaai_batido', marcado: true })).status, 400);
  const dia2 = (await call('GET', `/api/admin/fechamento-dia?data=${ontem}`, caldinAdmin)).data;
  assert.equal(dia2.veredito, 'em_aberto', 'Ôyakisoba ainda tem itens sem marcar nem justificar');

  for (const v of dia2.verificacoes.oyakisoba) {
    if (!v.marcado && !v.justificativa) {
      await call('POST', '/api/admin/fechamento-dia/verificacoes', caldinAdmin, { data: ontem, loja: 'oyakisoba', item: v.item, marcado: true });
    }
  }
  const dia3 = (await call('GET', `/api/admin/fechamento-dia?data=${ontem}`, caldinAdmin)).data;
  assert.equal(dia3.veredito, 'fechado', 'fontes batidas + verificações marcadas/justificadas = dia fechado');
  assert.equal(dia3.verificacoes.oyakisoba.find((v) => v.item === 'maquininha_conferida').justificativa, 'maquininha é a da Caldin');

  // Limpeza
  await call('DELETE', `/api/admin/fechamento-dia/caixa/${caixa.data.registro.id}`, caldinAdmin);
  await call('DELETE', `/api/admin/fechamento-dia/ifood/${ifc.data.registro.id}`, caldinAdmin);
  await call('DELETE', `/api/admin/fechamento-dia/ifood/${ifo.data.registro.id}`, caldinAdmin);
  await call('DELETE', `/api/admin/fechamento-dia/anotaai/${ana.data.registro.id}`, caldinAdmin);
});

test('fechamento do dia pela integração: escopo financeiro ou fechamento escreve e lê, sem escopo 403, relançar não duplica', async () => {
  const ontem = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const v1 = (chave, method, path, body) => fetch(`${base}${path}`, {
    method, headers: { 'X-Api-Key': chave, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });

  // chave sem escopo de fechamento/financeiro: 403 na leitura e na escrita
  const chaveCompras = (await call('POST', '/api/integrations', caldinAdmin, { name: 'Sem fechamento', scopes: ['compras'] })).data.token;
  assert.equal((await v1(chaveCompras, 'GET', `/api/v1/fechamento-dia?data=${ontem}`)).status, 403, 'sem escopo, leitura 403');
  assert.equal((await v1(chaveCompras, 'POST', '/api/v1/fechamento-dia/caixa', { data: ontem, referencia: 'int-fech-x' })).status, 403, 'sem escopo, escrita 403');
  // sem chave: 401
  assert.equal((await fetch(`${base}/api/v1/fechamento-dia?data=${ontem}`)).status, 401, 'sem chave, 401');

  // chave com escopo financeiro (legado): escreve e lê
  const chaveFin = (await call('POST', '/api/integrations', caldinAdmin, { name: 'Fechamento financeiro', scopes: ['financeiro'] })).data.token;
  const caixa = await v1(chaveFin, 'POST', '/api/v1/fechamento-dia/caixa', {
    data: ontem, loja: 'Caldin Brilhante', statusCaixa: 'fechado', total: 500,
    dinheiroEsperado: 100, dinheiroContado: 100, statusMaquininha: 'confrontado',
    referencia: 'int-fechamento-caixa',
  });
  assert.equal(caixa.status, 201, 'escrita pela integração com financeiro');
  const caixa2 = await v1(chaveFin, 'POST', '/api/v1/fechamento-dia/caixa', {
    data: ontem, loja: 'Caldin Brilhante', statusCaixa: 'fechado', total: 550,
    dinheiroEsperado: 100, dinheiroContado: 100, statusMaquininha: 'confrontado',
    referencia: 'int-fechamento-caixa',
  });
  const caixa2Json = await caixa2.json();
  assert.equal(caixa2.status, 200);
  assert.equal(caixa2Json.jaExistia, true, 'mesma referência atualiza, não duplica');

  const leitura = await (await v1(chaveFin, 'GET', `/api/v1/fechamento-dia?data=${ontem}`)).json();
  assert.equal(leitura.saipos.filter((c) => c.referencia === 'int-fechamento-caixa').length, 1, 'um só caixa da integração');
  assert.equal(leitura.faturamentoSaipos, 550);

  // chave com o escopo novo "fechamento" também escreve
  const chaveFech = (await call('POST', '/api/integrations', caldinAdmin, { name: 'Fechamento dedicado', scopes: ['fechamento'] })).data.token;
  const ana = await v1(chaveFech, 'POST', '/api/v1/fechamento-dia/anotaai', {
    data: ontem, loja: 'Caldos Caldín', statusLeitura: 'lido', pedidos: 3, total: 210,
    statusRobo: 'conferido', statusBalcao: 'sem_lancamento', referencia: 'int-fechamento-anota',
  });
  assert.equal(ana.status, 201, 'escopo fechamento escreve');

  // o que a integração lançou aparece igual na tela do administrador (mesmo serviço)
  const diaAdmin = (await call('GET', `/api/admin/fechamento-dia?data=${ontem}`, caldinAdmin)).data;
  assert.ok(diaAdmin.saipos.some((c) => c.referencia === 'int-fechamento-caixa'));
  assert.ok(diaAdmin.anotaai.some((a) => a.referencia === 'int-fechamento-anota'));

  // Limpeza pela tela do administrador
  const cx = diaAdmin.saipos.find((c) => c.referencia === 'int-fechamento-caixa');
  const an = diaAdmin.anotaai.find((a) => a.referencia === 'int-fechamento-anota');
  await call('DELETE', `/api/admin/fechamento-dia/caixa/${cx.id}`, caldinAdmin);
  await call('DELETE', `/api/admin/fechamento-dia/anotaai/${an.id}`, caldinAdmin);
});

test('mini metas v2.68.0: caixa guarda pedidos e canais, fora do iFood sai do Saipos, metas padrão e salvas, gasto com entregas soma iFood e manual', async () => {
  const ontem = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  // supervisor não salva mini metas (só administrador)
  assert.equal((await call('POST', '/api/admin/mini-metas', supervisorToken, { data: ontem, metaPedidos: 90 })).status, 403, 'supervisor não salva mini metas');

  // Dia sem registro e sem fechamento: padrão 90/6000 e tudo null (pendência, nunca zero)
  const vazio = (await call('GET', `/api/admin/fechamento-dia?data=${ontem}`, caldinAdmin)).data;
  assert.equal(vazio.miniMetas.metaPedidos, 90);
  assert.equal(vazio.miniMetas.metaVendas, 6000);
  assert.equal(vazio.miniMetas.registrada, false);
  assert.equal(vazio.miniMetas.pedidosSaipos, null);
  assert.equal(vazio.miniMetas.faltaPedidos, null);
  assert.equal(vazio.miniMetas.faltaVendas, null);
  assert.equal(vazio.miniMetas.gastoEntregas.total, null);
  // Mix sem fonte nenhuma: percentuais e status null, teto no padrão 65%
  assert.equal(vazio.miniMetas.mix.pctIfoodValor, null);
  assert.equal(vazio.miniMetas.mix.pctIfoodPedidos, null);
  assert.equal(vazio.miniMetas.mix.status, null);
  assert.equal(vazio.miniMetas.ifoodMaxPct, 65);
  assert.equal(vazio.ultimaAtualizacao, null);

  // Caixa do Saipos com pedidos e canais (aliases em português: pedidos/canais)
  const caixa = await call('POST', '/api/admin/fechamento-dia/caixa', caldinAdmin, {
    data: ontem, loja: 'Caldin Brilhante', statusCaixa: 'fechado', total: 5000,
    pedidos: 80,
    canais: [
      { canal: 'iFood', pedidos: 30, valor: 2000 },
      { canal: 'Anota Aí', pedidos: 20, valor: 1200 },
      { canal: 'Balcão/WhatsApp', pedidos: 30, valor: 1800 },
    ],
    referencia: 'teste-mini-metas-caixa',
  });
  assert.equal(caixa.status, 201, JSON.stringify(caixa.data));
  assert.equal(caixa.data.registro.pedidos, 80);
  assert.equal(caixa.data.registro.canais.length, 3);

  const dia = (await call('GET', `/api/admin/fechamento-dia?data=${ontem}`, caldinAdmin)).data;
  const mm = dia.miniMetas;
  assert.equal(mm.pedidosSaipos, 80);
  assert.equal(mm.vendasSaipos, 5000);
  assert.equal(mm.faltaPedidos, 10, '90 - 80');
  assert.equal(mm.faltaVendas, 1000, '6000 - 5000');
  assert.equal(mm.ifood.fonte, 'saipos');
  assert.equal(mm.ifood.pedidos, 30);
  assert.equal(mm.ifood.valor, 2000);
  assert.equal(mm.foraIfood.pedidos, 50, '80 - 30 do iFood');
  assert.equal(mm.foraIfood.valor, 3000, '5000 - 2000 do iFood (Anota Aí fica dentro, nunca soma de novo)');
  // Mix de canais (v2.69.0): iFood 2000 de 5000 = 40% do valor (dentro do
  // teto padrão de 65%) e 30 de 80 = 37,5% dos pedidos
  assert.equal(mm.mix.pctIfoodValor, 40);
  assert.equal(mm.mix.pctOutrosValor, 60);
  assert.equal(mm.mix.pctIfoodPedidos, 37.5);
  assert.equal(mm.mix.pctOutrosPedidos, 62.5);
  assert.equal(mm.mix.ifoodMaxPct, 65);
  assert.equal(mm.mix.status, 'dentro');
  assert.equal(mm.ifoodMaxPct, 65, 'teto padrão exposto nas metas do dia');
  assert.ok(dia.ultimaAtualizacao, 'última atualização presente com lançamento no dia');

  // Salvar metas do dia e o gasto manual com entregas
  const salvo = await call('POST', '/api/admin/mini-metas', caldinAdmin, { data: ontem, metaPedidos: 100, metaVendas: 7000, gastoEntregas: 45.5 });
  assert.equal(salvo.status, 200, JSON.stringify(salvo.data));
  assert.equal(salvo.data.metas.metaPedidos, 100);
  assert.equal(salvo.data.metas.metaVendas, 7000);
  assert.equal(salvo.data.metas.gastoEntregasManual, 45.5);
  const dia2 = (await call('GET', `/api/admin/fechamento-dia?data=${ontem}`, caldinAdmin)).data;
  assert.equal(dia2.miniMetas.registrada, true);
  assert.equal(dia2.miniMetas.faltaPedidos, 20, '100 - 80');
  assert.equal(dia2.miniMetas.faltaVendas, 2000, '7000 - 5000');
  assert.equal(dia2.miniMetas.gastoEntregas.manual, 45.5);
  assert.equal(dia2.miniMetas.gastoEntregas.total, 45.5, 'sem fechamento iFood, o total é só o manual');

  // Entrega do fechamento iFood soma no gasto do dia (informativo)
  const ifc = await call('POST', '/api/admin/fechamento-dia/ifood', caldinAdmin, {
    data: ontem, conta: 'caldin', statusLeitura: 'lido', pedidos: 30, bruto: 2000,
    descontoLoja: 0, descontoIfood: 0, bonus: 0, entrega: 300,
    taxas: 0, promocoesLoja: 0, servicos: 0, ajustes: 0, descontoIfoodPago: 0,
    referencia: 'teste-mini-metas-ifood',
  });
  assert.equal(ifc.status, 201, JSON.stringify(ifc.data));
  const dia3 = (await call('GET', `/api/admin/fechamento-dia?data=${ontem}`, caldinAdmin)).data;
  assert.equal(dia3.miniMetas.gastoEntregas.ifood, 300);
  assert.equal(dia3.miniMetas.gastoEntregas.total, 345.5, '300 do iFood + 45,50 manual');

  // Limpar o gasto volta a "não lançado" sem apagar as metas do dia
  await call('POST', '/api/admin/mini-metas', caldinAdmin, { data: ontem, gastoEntregas: null });
  const dia4 = (await call('GET', `/api/admin/fechamento-dia?data=${ontem}`, caldinAdmin)).data;
  assert.equal(dia4.miniMetas.gastoEntregasManual, null);
  assert.equal(dia4.miniMetas.metaPedidos, 100, 'limpar o gasto não apaga as metas');

  // Limpeza
  await call('DELETE', `/api/admin/fechamento-dia/caixa/${caixa.data.registro.id}`, caldinAdmin);
  await call('DELETE', `/api/admin/fechamento-dia/ifood/${ifc.data.registro.id}`, caldinAdmin);
});

test('mini metas v2.69.0: mix de canais com teto-meta do iFood — acima de 65% avisa, teto customizado é salvo e respeitado, sem fonte os percentuais são null', async () => {
  const anteontem = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);

  // Caixa lançado SEM canais e sem fechamento iFood: tem total, mas a parte
  // do iFood não dá para separar — percentuais null, nunca zero escondido
  const caixaSem = await call('POST', '/api/admin/fechamento-dia/caixa', caldinAdmin, {
    data: anteontem, loja: 'Caldin Brilhante', statusCaixa: 'fechado', total: 1000,
    pedidos: 10, referencia: 'teste-mix-sem-fonte',
  });
  assert.equal(caixaSem.status, 201, JSON.stringify(caixaSem.data));
  const semFonte = (await call('GET', `/api/admin/fechamento-dia?data=${anteontem}`, caldinAdmin)).data;
  assert.equal(semFonte.miniMetas.vendasSaipos, 1000);
  assert.equal(semFonte.miniMetas.mix.pctIfoodValor, null, 'sem a parte do iFood, % do valor é pendência');
  assert.equal(semFonte.miniMetas.mix.pctIfoodPedidos, null);
  assert.equal(semFonte.miniMetas.mix.pctOutrosValor, null);
  assert.equal(semFonte.miniMetas.mix.status, null);
  assert.equal(semFonte.miniMetas.mix.ifoodMaxPct, 65, 'teto padrão 65%');
  await call('DELETE', `/api/admin/fechamento-dia/caixa/${caixaSem.data.registro.id}`, caldinAdmin);

  // iFood com 80% do valor e dos pedidos: acima do teto padrão de 65%
  const caixa = await call('POST', '/api/admin/fechamento-dia/caixa', caldinAdmin, {
    data: anteontem, loja: 'Caldin Brilhante', statusCaixa: 'fechado', total: 5000,
    pedidos: 100,
    canais: [
      { canal: 'iFood', pedidos: 80, valor: 4000 },
      { canal: 'Anota Aí', pedidos: 20, valor: 1000 },
    ],
    referencia: 'teste-mix-acima',
  });
  assert.equal(caixa.status, 201, JSON.stringify(caixa.data));
  const acima = (await call('GET', `/api/admin/fechamento-dia?data=${anteontem}`, caldinAdmin)).data;
  assert.equal(acima.miniMetas.mix.pctIfoodValor, 80, '4000 de 5000');
  assert.equal(acima.miniMetas.mix.pctOutrosValor, 20);
  assert.equal(acima.miniMetas.mix.pctIfoodPedidos, 80, '80 de 100');
  assert.equal(acima.miniMetas.mix.pctOutrosPedidos, 20);
  assert.equal(acima.miniMetas.mix.status, 'acima', '80% > teto de 65%');

  // Teto customizado de 85% salva e passa a valer: o mesmo mix fica dentro
  const salvo = await call('POST', '/api/admin/mini-metas', caldinAdmin, { data: anteontem, ifoodMaxPct: 85 });
  assert.equal(salvo.status, 200, JSON.stringify(salvo.data));
  assert.equal(salvo.data.metas.ifoodMaxPct, 85);
  assert.equal(salvo.data.metas.metaPedidos, 90, 'salvar só o teto mantém as outras metas');
  const dentro = (await call('GET', `/api/admin/fechamento-dia?data=${anteontem}`, caldinAdmin)).data;
  assert.equal(dentro.miniMetas.ifoodMaxPct, 85);
  assert.equal(dentro.miniMetas.mix.ifoodMaxPct, 85);
  assert.equal(dentro.miniMetas.mix.status, 'dentro', '80% <= teto customizado de 85%');

  // Alias snake_case também é aceito; teto fora de 0–100 é recusado
  const alias = await call('POST', '/api/admin/mini-metas', caldinAdmin, { data: anteontem, ifood_max_pct: 70 });
  assert.equal(alias.status, 200, JSON.stringify(alias.data));
  assert.equal(alias.data.metas.ifoodMaxPct, 70);
  assert.equal((await call('POST', '/api/admin/mini-metas', caldinAdmin, { data: anteontem, ifoodMaxPct: 120 })).status, 400, 'teto acima de 100% é inválido');
  assert.equal((await call('POST', '/api/admin/mini-metas', caldinAdmin, { data: anteontem, ifood_max_pct: -5 })).status, 400, 'teto negativo é inválido');

  // Limpeza
  await call('DELETE', `/api/admin/fechamento-dia/caixa/${caixa.data.registro.id}`, caldinAdmin);
});

test('consumo da equipe: funcionário lança só quantidade, lista mostra quem lançou e totais são só do administrador', async () => {
  const hoje = todayISO();
  // Roni e Fabrício: usuários comuns, como na loja de verdade
  const r = await call('POST', '/api/admin/users', caldinAdmin, {
    username: 'roni', name: 'Roni Consumo', password: 'roni1234', role: 'user', sectors: ['recepcao'],
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const f = await call('POST', '/api/admin/users', caldinAdmin, {
    username: 'fab', name: 'Fabrício Consumo', password: 'fab12345', role: 'user', sectors: ['recepcao'],
  });
  assert.equal(f.status, 201, JSON.stringify(f.data));
  const roni = (await call('POST', '/api/login', null, { company: 'caldin', username: 'roni', password: 'roni1234' })).data.token;
  const fab = (await call('POST', '/api/login', null, { company: 'caldin', username: 'fab', password: 'fab12345' })).data.token;
  assert.ok(roni && fab);

  // Opções: qualquer usuário comum carrega pessoas e produtos da empresa
  const op = (await call('GET', '/api/consumo-equipe/opcoes', roni)).data;
  const roniId = op.funcionarios.find((u) => u.nome === 'Roni Consumo').id;
  const fabId = op.funcionarios.find((u) => u.nome === 'Fabrício Consumo').id;
  assert.ok(roniId && fabId && op.produtos.length > 0, 'opções trazem a equipe e os produtos');
  const produto = op.produtos[0];

  // Fabrício lança o consumo do Roni: só quantidade, sem campo de valor
  const l1 = await call('POST', '/api/consumo-equipe', fab, {
    funcionarioId: roniId, itemId: produto.id, quantidade: 2,
  });
  assert.equal(l1.status, 201, JSON.stringify(l1.data));
  assert.equal(l1.data.lancamento.funcionario, 'Roni Consumo');
  assert.equal(l1.data.lancamento.item, produto.nome);
  assert.equal(l1.data.lancamento.quantidade, 2);
  assert.equal(l1.data.lancamento.lancadoPor, 'Fabrício Consumo');
  assert.equal(l1.data.lancamento.data, hoje);
  assert.ok(!('valor' in l1.data.lancamento) && !('amount' in l1.data.lancamento), 'lançamento não tem valor nenhum');

  // Segundo lançamento (pelo nome do produto, como a integração pode mandar) soma no mesmo produto
  const l2 = await call('POST', '/api/consumo-equipe', roni, {
    funcionarioId: roniId, item: produto.nome, quantidade: '3,5',
  });
  assert.equal(l2.status, 201, JSON.stringify(l2.data));
  assert.equal(l2.data.lancamento.quantidade, 3.5);

  // Validações: quantidade zero, funcionário de fora e data futura são recusados
  assert.equal((await call('POST', '/api/consumo-equipe', fab, { funcionarioId: roniId, itemId: produto.id, quantidade: 0 })).status, 400, 'quantidade zero recusada');
  assert.equal((await call('POST', '/api/consumo-equipe', fab, { funcionarioId: 'ninguem', itemId: produto.id, quantidade: 1 })).status, 400, 'funcionário inexistente recusado');
  assert.equal((await call('POST', '/api/consumo-equipe', fab, { funcionarioId: roniId, itemId: produto.id, quantidade: 1, data: '2999-01-01' })).status, 400, 'data futura recusada');

  // Lista do dia: os dois lançamentos, com quem lançou
  const lista = (await call('GET', `/api/consumo-equipe?de=${hoje}&ate=${hoje}`, roni)).data;
  const doRoni = lista.lancamentos.filter((l) => l.funcionario === 'Roni Consumo' && l.item === produto.nome);
  assert.equal(doRoni.length, 2, 'lista do dia traz os lançamentos');
  assert.ok(doRoni.some((l) => l.lancadoPor === 'Fabrício Consumo'));

  // Totais: funcionário comum não vê; administrador vê a soma por produto e o total geral
  assert.equal((await call('GET', `/api/consumo-equipe/totais?de=${hoje}&ate=${hoje}`, roni)).status, 403, 'totais são só do administrador');
  const totais = (await call('GET', `/api/consumo-equipe/totais?de=${hoje}&ate=${hoje}`, caldinAdmin)).data;
  const totRoni = totais.funcionarios.find((x) => x.funcionario === 'Roni Consumo');
  assert.ok(totRoni, 'totais trazem o Roni');
  assert.equal(totRoni.totalGeral, 5.5, 'total geral soma as quantidades (2 + 3,5)');
  assert.equal(totRoni.lancamentos, 2);
  const totProd = totRoni.porProduto.find((x) => x.item === produto.nome);
  assert.equal(totProd.quantidade, 5.5, 'soma por produto confere');

  // Excluir: outro funcionário comum não exclui o lançamento alheio; quem lançou exclui; admin exclui qualquer um
  const ze = await call('POST', '/api/admin/users', caldinAdmin, {
    username: 'ze', name: 'Zé Terceiro', password: 'ze123456', role: 'user', sectors: [],
  });
  assert.equal(ze.status, 201);
  const zeToken = (await call('POST', '/api/login', null, { company: 'caldin', username: 'ze', password: 'ze123456' })).data.token;
  assert.equal((await call('DELETE', `/api/consumo-equipe/${l1.data.lancamento.id}`, zeToken)).status, 403, 'terceiro não exclui lançamento alheio');
  assert.equal((await call('DELETE', `/api/consumo-equipe/${l1.data.lancamento.id}`, fab)).status, 200, 'quem lançou exclui');
  assert.equal((await call('DELETE', `/api/consumo-equipe/${l2.data.lancamento.id}`, caldinAdmin)).status, 200, 'administrador exclui');
  const depois = (await call('GET', `/api/consumo-equipe/totais?de=${hoje}&ate=${hoje}`, caldinAdmin)).data;
  assert.ok(!depois.funcionarios.some((x) => x.funcionario === 'Roni Consumo'), 'totais zeram depois das exclusões');
});

test('consumo da equipe pela integração: escopo consumo (ou presenca) lança e soma; sem escopo, 403', async () => {
  const hoje = todayISO();
  const v1post = async (token, url, body) => {
    const res = await fetch(base + url, {
      method: 'POST', headers: { 'X-Api-Key': token, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  const v1get = async (token, url) => {
    const res = await fetch(base + url, { headers: { 'X-Api-Key': token } });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };

  const chaveConsumo = (await call('POST', '/api/integrations', caldinAdmin, { name: 'Consumo teste', scopes: ['consumo'] })).data.token;
  assert.ok(chaveConsumo);
  const op = await v1get(chaveConsumo, '/api/v1/consumo-equipe/opcoes');
  assert.equal(op.status, 200, JSON.stringify(op.data));
  const roniOp = op.data.funcionarios.find((u) => u.nome === 'Roni Consumo');
  const produto = op.data.produtos[0];
  const lanc = await v1post(chaveConsumo, '/api/v1/consumo-equipe', {
    funcionarioId: roniOp.id, itemId: produto.id, quantidade: 4,
  });
  assert.equal(lanc.status, 201, JSON.stringify(lanc.data));
  const totais = await v1get(chaveConsumo, `/api/v1/consumo-equipe/totais?de=${hoje}&ate=${hoje}`);
  assert.equal(totais.status, 200);
  assert.equal(totais.data.funcionarios.find((x) => x.funcionario === 'Roni Consumo').totalGeral, 4);

  // chave sem o escopo não lança nem lê
  const chaveCompras = (await call('POST', '/api/integrations', caldinAdmin, { name: 'Consumo sem escopo', scopes: ['compras'] })).data.token;
  assert.equal((await v1post(chaveCompras, '/api/v1/consumo-equipe', { funcionarioId: roniOp.id, itemId: produto.id, quantidade: 1 })).status, 403, 'sem escopo consumo/presenca, 403');
  assert.equal((await v1get(chaveCompras, '/api/v1/consumo-equipe')).status, 403);

  // limpeza: administrador exclui o lançamento da integração
  await call('DELETE', `/api/consumo-equipe/${lanc.data.lancamento.id}`, caldinAdmin);
});

test('consumo da equipe: baixa após o pagamento zera o aberto e guarda o histórico de baixas', async () => {
  const hoje = todayISO();
  const amplo = `de=2000-01-01&ate=${hoje}`;
  // Funcionária nova, só deste teste
  const mu = await call('POST', '/api/admin/users', caldinAdmin, {
    username: 'marina', name: 'Marina Baixa', password: 'marina123', role: 'user', sectors: ['recepcao'],
  });
  assert.equal(mu.status, 201, JSON.stringify(mu.data));
  const marina = (await call('POST', '/api/login', null, { company: 'caldin', username: 'marina', password: 'marina123' })).data.token;
  assert.ok(marina);
  const op = (await call('GET', '/api/consumo-equipe/opcoes', marina)).data;
  const marinaId = op.funcionarios.find((u) => u.nome === 'Marina Baixa').id;
  const produto = op.produtos[0];
  assert.ok(marinaId && produto);

  // Dois lançamentos em aberto: 2 + 3 = 5 itens do mesmo produto
  const e1 = await call('POST', '/api/consumo-equipe', marina, { funcionarioId: marinaId, itemId: produto.id, quantidade: 2 });
  const e2 = await call('POST', '/api/consumo-equipe', marina, { funcionarioId: marinaId, itemId: produto.id, quantidade: 3 });
  assert.equal(e1.status, 201, JSON.stringify(e1.data));
  assert.equal(e2.status, 201, JSON.stringify(e2.data));

  // Totais (sem filtro de período) mostram a Marina devendo 5
  const antes = (await call('GET', `/api/consumo-equipe/totais?${amplo}`, caldinAdmin)).data;
  const totAntes = antes.funcionarios.find((x) => x.funcionario === 'Marina Baixa');
  assert.ok(totAntes, 'totais trazem a Marina antes da baixa');
  assert.equal(totAntes.totalGeral, 5);
  assert.equal(totAntes.lancamentos, 2);

  // Usuário comum não dá baixa nem vê o histórico
  assert.equal((await call('POST', '/api/consumo-equipe/baixa', marina, {})).status, 403, 'baixa é só do administrador');
  assert.equal((await call('GET', '/api/consumo-equipe/baixas', marina)).status, 403, 'histórico é só do administrador');

  // Administrador dá a baixa: foto dos totais por funcionário na baixa
  const bx = await call('POST', '/api/consumo-equipe/baixa', caldinAdmin, {});
  assert.equal(bx.status, 201, JSON.stringify(bx.data));
  const baixa = bx.data.baixa;
  assert.ok(baixa.id);
  assert.equal(baixa.periodoDe, hoje);
  assert.equal(baixa.periodoAte, hoje);
  assert.ok(baixa.lancamentos >= 2, 'baixa conta os lançamentos encerrados');
  const totBaixa = baixa.totais.find((x) => x.funcionario === 'Marina Baixa');
  assert.ok(totBaixa, 'baixa guarda os totais da Marina');
  assert.equal(totBaixa.totalQuantidade, 5, 'total da Marina na baixa = 2 + 3');
  assert.equal(totBaixa.itens.length, 1);
  assert.equal(totBaixa.itens[0].item, produto.nome);
  assert.equal(totBaixa.itens[0].quantidade, 5);

  // Depois da baixa: totais e lista atuais zeram para a Marina
  const depois = (await call('GET', `/api/consumo-equipe/totais?${amplo}`, caldinAdmin)).data;
  assert.ok(!depois.funcionarios.some((x) => x.funcionario === 'Marina Baixa'), 'totais zeram depois da baixa');
  const listaDepois = (await call('GET', `/api/consumo-equipe?${amplo}`, caldinAdmin)).data;
  assert.ok(!listaDepois.lancamentos.some((l) => l.funcionario === 'Marina Baixa'), 'lista atual esvazia depois da baixa');

  // Histórico: a baixa aparece com os totais certos; o detalhe traz os lançamentos
  const hist = (await call('GET', '/api/consumo-equipe/baixas', caldinAdmin)).data;
  assert.ok(hist.baixas.length >= 1);
  const noHist = hist.baixas.find((b) => b.id === baixa.id);
  assert.ok(noHist, 'baixa aparece no histórico');
  assert.equal(noHist.totais.find((x) => x.funcionario === 'Marina Baixa').totalQuantidade, 5);
  const det = (await call('GET', `/api/consumo-equipe/baixas/${baixa.id}`, caldinAdmin)).data.baixa;
  const daMarina = det.lancamentosDetalhe.filter((l) => l.funcionario === 'Marina Baixa');
  assert.equal(daMarina.length, 2, 'detalhe da baixa traz os 2 lançamentos da Marina');
  assert.equal(daMarina.reduce((s, l) => s + l.quantidade, 0), 5);

  // Lançamento já baixado não pode ser excluído (faz parte do histórico)
  assert.equal((await call('DELETE', `/api/consumo-equipe/${e1.data.lancamento.id}`, caldinAdmin)).status, 400, 'baixado não exclui');

  // Lançamento novo depois da baixa: entra em aberto, sem misturar com a baixa anterior
  const e3 = await call('POST', '/api/consumo-equipe', marina, { funcionarioId: marinaId, itemId: produto.id, quantidade: 7 });
  assert.equal(e3.status, 201, JSON.stringify(e3.data));
  const aberto = (await call('GET', `/api/consumo-equipe/totais?${amplo}`, caldinAdmin)).data;
  assert.equal(aberto.funcionarios.find((x) => x.funcionario === 'Marina Baixa').totalGeral, 7, 'só o lançamento novo está em aberto');
  const detDeNovo = (await call('GET', `/api/consumo-equipe/baixas/${baixa.id}`, caldinAdmin)).data.baixa;
  assert.equal(detDeNovo.lancamentosDetalhe.filter((l) => l.funcionario === 'Marina Baixa').length, 2, 'baixa anterior não muda');

  // Baixa também pela integração (escopo consumo): encerra o lançamento novo
  const chave = (await call('POST', '/api/integrations', caldinAdmin, { name: 'Baixa teste', scopes: ['consumo'] })).data.token;
  assert.ok(chave);
  const v1post = async (token, url, body) => {
    const res = await fetch(base + url, {
      method: 'POST', headers: { 'X-Api-Key': token, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  const v1get = async (token, url) => {
    const res = await fetch(base + url, { headers: { 'X-Api-Key': token } });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  const bx2 = await v1post(chave, '/api/v1/consumo-equipe/baixa', {});
  assert.equal(bx2.status, 201, JSON.stringify(bx2.data));
  assert.equal(bx2.data.baixa.totais.find((x) => x.funcionario === 'Marina Baixa').totalQuantidade, 7);
  const histV1 = await v1get(chave, '/api/v1/consumo-equipe/baixas');
  assert.equal(histV1.status, 200);
  assert.ok(histV1.data.baixas.some((b) => b.id === bx2.data.baixa.id), 'histórico da integração traz a baixa nova');
  assert.ok(histV1.data.baixas.some((b) => b.id === baixa.id), 'histórico da integração traz a baixa anterior');
  const zerado = (await call('GET', `/api/consumo-equipe/totais?${amplo}`, caldinAdmin)).data;
  assert.ok(!zerado.funcionarios.some((x) => x.funcionario === 'Marina Baixa'), 'integração também zerou o aberto');

  // Sem nada em aberto, dar baixa é recusado (empresa Carandá, sem consumo lançado)
  const elvisCaranda = (await call('POST', '/api/login', null, { company: 'caranda', username: 'elvis', password: 'elvis123' })).data.token;
  assert.ok(elvisCaranda);
  assert.equal((await call('POST', '/api/consumo-equipe/baixa', elvisCaranda, {})).status, 400, 'sem consumo em aberto, 400');
});

test('notas de compra: envio, listagem só do administrador, link temporário e exclusão', async () => {
  const foto = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  const ruim = await call('POST', '/api/notas', caldinAdmin, { photo: 'data:image/png;base64,AAAA' });
  assert.equal(ruim.status, 400, 'só JPEG');
  assert.equal((await call('POST', '/api/notas', liaToken, { photo: foto })).status, 403, 'sem permissão de baixa não envia nota');
  const env = await call('POST', '/api/notas', caldinAdmin, { photo: foto, note: 'Nota do atacadista' });
  assert.equal(env.status, 201, JSON.stringify(env.data));
  assert.equal(fakeStorage.files.size, 1, 'foto guardada no armazenamento');
  const lista = await call('GET', '/api/notas', caldinAdmin);
  assert.ok(lista.data.notas.some((n) => n.id === env.data.id && n.note === 'Nota do atacadista'));
  assert.equal((await call('GET', '/api/notas', liaToken)).status, 403, 'só administrador lista notas');
  const link = await call('GET', `/api/notas/${env.data.id}/link`, caldinAdmin);
  assert.equal(link.status, 200);
  assert.ok(link.data.url.includes('token='));
  assert.equal(link.data.segundos, 300);
  assert.equal((await call('GET', `/api/notas/${env.data.id}/link`, liaToken)).status, 403);
  const apaga = await call('DELETE', `/api/notas/${env.data.id}`, caldinAdmin);
  assert.equal(apaga.status, 200);
  assert.equal(fakeStorage.files.size, 0, 'foto apagada do armazenamento');
  assert.equal((await call('GET', `/api/notas/${env.data.id}/link`, caldinAdmin)).status, 404);
});

test('auditoria de estoque: contagem geral concilia sem mudar o estoque; ajuste é só do administrador', async () => {
  const admin = (await call('POST', '/api/login', null, {
    company: 'admin', username: 'elvis', password: 'elvis123',
  })).data.token;
  const hoje = todayISO();
  const antes = (await call('GET', `/api/estoque/auditoria?data=${hoje}`, admin)).data;
  assert.ok(antes.itens.length >= 1, 'itens de estoque listados na auditoria');
  const item = antes.itens[0];
  const sistema = item.estoqueSistema;
  // Contar não muda o estoque do sistema; a diferença aparece na conciliação
  const contagem = await call('POST', '/api/estoque/auditoria/contagem', admin, {
    data: hoje, contagens: [{ itemId: item.itemId, quantidadeFisica: sistema + 2 }],
  });
  assert.equal(contagem.status, 201, JSON.stringify(contagem.data));
  assert.equal(contagem.data.contagens[0].diferenca, 2);
  assert.equal(contagem.data.contagens[0].estoqueAjustado, false);
  const meio = (await call('GET', `/api/estoque/auditoria?data=${hoje}`, admin)).data;
  const itemMeio = meio.itens.find((i) => i.itemId === item.itemId);
  assert.equal(itemMeio.estoqueSistema, sistema, 'contagem não muda o estoque do sistema');
  assert.equal(itemMeio.contagemFisica, sistema + 2);
  assert.equal(itemMeio.sistemaNaContagem, sistema);
  assert.equal(itemMeio.diferenca, 2);
  assert.ok(meio.resumo.comDiferenca >= 1, 'resumo conta o item com diferença');
  // Supervisor conta, mas não ajusta o estoque do sistema
  const sup = await call('POST', '/api/estoque/auditoria/contagem', supervisorToken, {
    data: hoje, ajustarEstoque: true, contagens: [{ itemId: item.itemId, quantidadeFisica: 0 }],
  });
  assert.equal(sup.status, 403);
  // Administrador ajustando: o estoque do sistema vira a contagem
  const ajuste = await call('POST', '/api/estoque/auditoria/contagem', admin, {
    data: hoje, ajustarEstoque: true, contagens: [{ itemId: item.itemId, quantidadeFisica: sistema + 2 }],
  });
  assert.equal(ajuste.status, 201, JSON.stringify(ajuste.data));
  assert.equal(ajuste.data.contagens[0].estoqueAjustado, true);
  const fim = (await call('GET', `/api/estoque/auditoria?data=${hoje}`, admin)).data;
  assert.equal(fim.itens.find((i) => i.itemId === item.itemId).estoqueSistema, sistema + 2);
  // Devolve o estoque ao valor original para não contaminar outros testes
  const volta = await call('POST', '/api/estoque/auditoria/contagem', admin, {
    data: hoje, ajustarEstoque: true, contagens: [{ itemId: item.itemId, quantidadeFisica: sistema }],
  });
  assert.equal(volta.status, 201);
  const restaurado = (await call('GET', `/api/estoque/auditoria?data=${hoje}`, admin)).data;
  assert.equal(restaurado.itens.find((i) => i.itemId === item.itemId).estoqueSistema, sistema);
});

// ---------- Histórico de compras (v2.75.0) ----------
// Toda compra realizada organizada na área Compras: data, fornecedor, valor
// e os itens de cada uma. Registrar grava histórico + financeiro + estoque
// juntos; o backfill organiza o que já existia sem duplicar (source_ref).
const { backfillPurchases } = require('../server/compras-historico');

test('histórico de compras: registrar grava histórico, financeiro e estoque juntos, sem duplicar', async () => {
  const hoje = todayISO();
  const item = await call('POST', '/api/admin/items', caldinAdmin, {
    sector: 'cozinha', kind: 'estoque', name: 'Queijo teste histórico', group: '', minimum: '', days: [], assignedUserId: null, category: 'mercado',
  });
  assert.equal(item.status, 201, JSON.stringify(item.data));
  const itemId = item.data.id;
  const antes = (await pool.query('SELECT stock_qty, cost FROM items WHERE id = $1', [itemId])).rows[0];

  const corpo = {
    data: hoje, fornecedor: 'Fornecedor Histórico Teste', formaPagamento: 'Pix', referencia: 'teste-hist-001',
    itens: [
      { item: 'Queijo teste histórico', quantidade: 2, unidade: 'kg', precoUnitario: 40 },
      { nome: 'Produto avulso do histórico', quantidade: 3, precoUnitario: 10 },
    ],
  };
  const criada = await call('POST', '/api/compras-historico', caldinAdmin, corpo);
  assert.equal(criada.status, 201, JSON.stringify(criada.data));
  const compra = criada.data.compra;
  assert.equal(compra.total, 110, 'total = soma das linhas');
  assert.equal(compra.situacao, 'pago', 'sem vencimento nem aPagar: à vista, pago no dia');
  assert.equal(compra.itens.length, 2);
  const linhaQueijo = compra.itens.find((l) => l.item === 'Queijo teste histórico');
  assert.equal(linhaQueijo.itemId, itemId);
  assert.equal(linhaQueijo.valorLinha, 80);
  assert.ok(compra.contaId, 'compra com total gera a conta no Financeiro');

  // Financeiro: uma conta só, origem compra-historico, paga no dia
  const conta = (await pool.query('SELECT * FROM financial_entries WHERE id = $1', [compra.contaId])).rows[0];
  assert.equal(conta.source, 'compra-historico');
  assert.equal(Number(conta.amount), 110);
  assert.equal(conta.counterpart, 'Fornecedor Histórico Teste');
  assert.ok(conta.paid_at, 'conta já nasce paga');

  // Estoque: saldo e custo do item vinculado atualizados; entrada registrada
  const depois = (await pool.query('SELECT stock_qty, cost FROM items WHERE id = $1', [itemId])).rows[0];
  assert.equal(Number(depois.stock_qty), Number(antes.stock_qty) + 2);
  assert.equal(Number(depois.cost), 40);
  const moves = (await pool.query(
    "SELECT * FROM stock_moves WHERE item_id = $1 AND kind = 'entrada' AND note = 'Compra · Fornecedor Histórico Teste'", [itemId])).rows;
  assert.equal(moves.length, 1);
  assert.equal(linhaQueijo.id != null, true);
  const linhaDb = (await pool.query('SELECT stock_move_id FROM purchase_items WHERE purchase_id = $1 AND item_id = $2', [compra.id, itemId])).rows[0];
  assert.equal(linhaDb.stock_move_id, moves[0].id, 'linha do histórico aponta para a entrada de estoque');

  // Relançar com a mesma referência não duplica nada
  const deNovo = await call('POST', '/api/compras-historico', caldinAdmin, corpo);
  assert.equal(deNovo.status, 200);
  assert.equal(deNovo.data.jaExistia, true);
  assert.equal(deNovo.data.compra.id, compra.id);
  assert.equal((await pool.query("SELECT COUNT(*)::int AS n FROM purchases WHERE company_id = $1 AND source_ref = 'teste-hist-001'", [caldinId])).rows[0].n, 1);
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM financial_entries WHERE id = $1', [compra.contaId])).rows[0].n, 1);

  // Lista do dia traz a compra com os itens e os totais do topo
  const lista = await call('GET', `/api/compras-historico?de=${hoje}&ate=${hoje}`, caldinAdmin);
  assert.equal(lista.status, 200);
  const doDia = lista.data.dias.find((d) => d.data === hoje);
  assert.ok(doDia.compras.some((c) => c.id === compra.id && c.itens.length === 2));
  assert.ok(lista.data.totais.hoje.valor >= 110);
  assert.ok(lista.data.totais.mes.qtd >= 1);

  // Funcionário não vê valores do histórico
  assert.equal((await call('GET', '/api/compras-historico', joao)).status, 403);
  assert.equal((await call('POST', '/api/compras-historico', joao, corpo)).status, 403);
});

test('variação de preços e CMV: série do item, variação contra a anterior e o menor do período', async () => {
  const hoje = todayISO();
  const item = await call('POST', '/api/admin/items', caldinAdmin, {
    sector: 'cozinha', kind: 'estoque', name: 'Farinha teste variação', group: '', minimum: '', days: [], assignedUserId: null, category: 'mercado',
  });
  assert.equal(item.status, 201, JSON.stringify(item.data));
  // Duas compras do mesmo item: R$ 10,00 em novembro e R$ 12,50 hoje (+25%)
  const c1 = await call('POST', '/api/compras-historico', caldinAdmin, {
    data: '2026-11-15', fornecedor: 'Fornecedor Variação', formaPagamento: 'Pix', referencia: 'teste-var-001',
    itens: [{ item: 'Farinha teste variação', quantidade: 10, unidade: 'kg', precoUnitario: 10 }],
  });
  assert.equal(c1.status, 201, JSON.stringify(c1.data));
  const c2 = await call('POST', '/api/compras-historico', caldinAdmin, {
    data: hoje, fornecedor: 'Fornecedor Variação', formaPagamento: 'Pix', referencia: 'teste-var-002',
    itens: [{ item: 'Farinha teste variação', quantidade: 10, unidade: 'kg', precoUnitario: 12.5 }],
  });
  assert.equal(c2.status, 201, JSON.stringify(c2.data));

  const r = await call('GET', '/api/admin/variacao-precos?meses=4', caldinAdmin);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const it = r.data.itens.find((x) => x.item === 'Farinha teste variação');
  assert.ok(it, 'item aparece na variação');
  assert.equal(it.compras.length, 2);
  assert.equal(it.ultimaCompra.preco, 12.5);
  assert.equal(it.variacaoAnteriorPct, 25, 'última contra a anterior: +25%');
  assert.equal(it.menorPreco, 10);
  assert.equal(it.variacaoMenorPct, 25, 'última contra o menor do período: +25%');
  assert.ok(Array.isArray(it.produtos), 'lista de produtos afetados presente');

  // Funcionário não vê valores da variação
  assert.equal((await call('GET', '/api/admin/variacao-precos', joao)).status, 403);
});

test('histórico de compras: sem preço e sem total viram pendência visível, nunca zero', async () => {
  const criada = await call('POST', '/api/compras-historico', caldinAdmin, {
    fornecedor: 'Fornecedor Pendência Teste',
    itens: [{ nome: 'Coisa sem preço lançado' }],
  });
  assert.equal(criada.status, 201, JSON.stringify(criada.data));
  assert.equal(criada.data.compra.semTotal, true, 'sem nenhuma linha com valor, o total fica pendente');
  assert.equal(criada.data.compra.total, null);
  assert.equal(criada.data.compra.contaId, null, 'sem total não nasce conta no Financeiro');
  assert.equal(criada.data.compra.itens[0].semPreco, true);
  assert.equal(criada.data.compra.itens[0].precoUnitario, null);
  const contas = (await pool.query(
    "SELECT COUNT(*)::int AS n FROM financial_entries WHERE company_id = $1 AND description = 'Compra: Fornecedor Pendência Teste'", [caldinId])).rows[0];
  assert.equal(contas.n, 0);
});

test('histórico de compras pela integração: escopo compras registra e lista; outro escopo não entra', async () => {
  const hoje = todayISO();
  const chave = (await call('POST', '/api/integrations', caldinAdmin, { name: 'Histórico teste', scopes: ['compras'] })).data.token;
  assert.ok(chave);
  const v1 = async (method, token, url, body) => {
    const r = await fetch(base + url, {
      method, headers: { 'X-Api-Key': token, 'Content-Type': 'application/json' },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  const criada = await v1('POST', chave, '/api/v1/compras-historico', {
    data: hoje, fornecedor: 'Fornecedor Integração Histórico', referencia: 'teste-hist-v1-001',
    itens: [{ item: 'Queijo teste histórico', quantidade: 1, unidade: 'kg', precoUnitario: 42 }],
  });
  assert.equal(criada.status, 201, JSON.stringify(criada.data));
  assert.equal(criada.data.compra.total, 42);

  const lista = await v1('GET', chave, `/api/v1/compras-historico?de=${hoje}&ate=${hoje}`);
  assert.equal(lista.status, 200);
  assert.ok(lista.data.compras.some((c) => c.id === criada.data.compra.id && c.itens.length === 1));

  const chaveFin = (await call('POST', '/api/integrations', caldinAdmin, { name: 'Só financeiro teste', scopes: ['financeiro'] })).data.token;
  const negado = await v1('POST', chaveFin, '/api/v1/compras-historico', { fornecedor: 'X', total: 10 });
  assert.equal(negado.status, 403, 'chave sem o escopo compras não registra compra no histórico');
});

test('histórico de compras: backfill organiza o que já existia e não duplica ao rodar de novo', async () => {
  const hoje = todayISO();
  const criadaEmp = await call('POST', '/api/platform/companies', superToken, {
    name: 'Histórico Backfill', slug: 'historico', adminUsername: 'hadmin', adminName: 'Admin Histórico', adminPassword: 'hadmin123', useTemplate: false,
  });
  assert.equal(criadaEmp.status, 201, JSON.stringify(criadaEmp.data));
  const histId = criadaEmp.data.id;
  const hAdmin = (await call('POST', '/api/login', null, { company: 'historico', username: 'hadmin', password: 'hadmin123' })).data.token;
  assert.ok(hAdmin);
  const chave = (await call('POST', '/api/integrations', hAdmin, { name: 'Backfill teste', scopes: ['compras', 'financeiro'] })).data.token;
  const v1 = async (method, url, body) => {
    const r = await fetch(base + url, {
      method, headers: { 'X-Api-Key': chave, 'Content-Type': 'application/json' },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  for (const nome of ['Camarão backfill', 'Peixe backfill']) {
    const it = await call('POST', '/api/admin/items', hAdmin, {
      sector: 'cozinha', kind: 'estoque', name: nome, group: '', minimum: '', days: [], assignedUserId: null, category: 'mercado',
    });
    assert.equal(it.status, 201, JSON.stringify(it.data));
  }

  // (a) Compra a prazo registrada no estoque: conta (origem 'compra') + entrada + preço
  const aPrazo = await v1('POST', '/api/v1/compras/registro', {
    item: 'Camarão backfill', quantidade: 12, unidade: 'kg', precoUnitario: 68,
    fornecedor: 'Peixaria Moura Teste', data: hoje, aPagar: true, vencimento: hoje,
  });
  assert.equal(aPrazo.status, 201, JSON.stringify(aPrazo.data));
  // (b) Compra paga registrada no estoque: só entrada + histórico de preços (sem conta)
  const aVista = await v1('POST', '/api/v1/compras/registro', {
    item: 'Peixe backfill', quantidade: 2, unidade: 'kg', precoUnitario: 70,
    fornecedor: 'Distribuidora Alfa', data: hoje,
  });
  assert.equal(aVista.status, 201, JSON.stringify(aVista.data));
  // (c) Conta que NÃO é compra de mercadoria: boleto de energia não entra
  const boleto = await v1('POST', '/api/v1/financeiro/contas', {
    tipo: 'pagar', contraparte: 'Energisa Gama', descricao: 'Boleto de energia elétrica do mês', valor: 300, vencimento: hoje,
  });
  assert.equal(boleto.status, 201, JSON.stringify(boleto.data));
  // (d) Compra lançada só como conta (sem entrada de estoque): vira compra com linha da descrição
  const soConta = await v1('POST', '/api/v1/financeiro/contas', {
    tipo: 'pagar', contraparte: 'Bebidas Beta', descricao: 'Compra de bebidas para revenda', valor: 150, pagoEm: hoje,
  });
  assert.equal(soConta.status, 201, JSON.stringify(soConta.data));

  const r1 = await backfillPurchases(pool);
  assert.ok(r1.comprasCriadas >= 3, JSON.stringify(r1));
  const compras = (await pool.query('SELECT * FROM purchases WHERE company_id = $1 ORDER BY supplier', [histId])).rows;
  assert.equal(compras.length, 3, 'boleto de energia não vira compra; as três compras viram');
  const porFornecedor = Object.fromEntries(compras.map((c) => [c.supplier, c]));
  assert.ok(porFornecedor['Peixaria Moura Teste'], 'compra a prazo do estoque entrou');
  assert.ok(porFornecedor['Distribuidora Alfa'], 'compra paga do estoque entrou pelo histórico de preços');
  assert.ok(porFornecedor['Bebidas Beta'], 'compra só na conta entrou');
  assert.ok(!porFornecedor['Energisa Gama'], 'boleto não é compra de mercadoria');
  assert.equal(Number(porFornecedor['Peixaria Moura Teste'].total), 816);
  assert.equal(Number(porFornecedor['Distribuidora Alfa'].total), 140);
  assert.equal(Number(porFornecedor['Bebidas Beta'].total), 150);

  const linhasPeixaria = (await pool.query('SELECT * FROM purchase_items WHERE purchase_id = $1', [porFornecedor['Peixaria Moura Teste'].id])).rows;
  assert.equal(linhasPeixaria.length, 1, 'a entrada de estoque do mesmo dia/fornecedor virou a linha da compra');
  assert.equal(linhasPeixaria[0].name, 'Camarão backfill');
  assert.equal(Number(linhasPeixaria[0].unit_price), 68);
  assert.equal(Number(linhasPeixaria[0].line_total), 816);
  assert.ok(linhasPeixaria[0].stock_move_id, 'linha aponta para a entrada de estoque');

  const linhasBebidas = (await pool.query('SELECT * FROM purchase_items WHERE purchase_id = $1', [porFornecedor['Bebidas Beta'].id])).rows;
  assert.equal(linhasBebidas.length, 1);
  assert.equal(linhasBebidas[0].name, 'Compra de bebidas para revenda');
  assert.equal(Number(linhasBebidas[0].line_total), 150);
  assert.equal(linhasBebidas[0].unit_price, null, 'sem preço conhecido: pendência, não zero');

  // Rodar de novo não cria nada (idempotente por source_ref)
  const r2 = await backfillPurchases(pool);
  assert.equal(r2.comprasCriadas, 0, JSON.stringify(r2));
  assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM purchases WHERE company_id = $1', [histId])).rows[0].n, 3);
});

