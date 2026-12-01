'use strict';

// ---------- utilidades ----------
const WD = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const shiftDate = (iso, delta) => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
};
const fmtDate = (iso) => {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};
const fmtDateTime = (v) =>
  v ? new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const groupBy = (list, fn) => {
  const map = new Map();
  for (const x of list) {
    const k = fn(x);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(x);
  }
  return [...map.entries()];
};

const ACTION_LABELS = {
  login: 'Entrou no sistema',
  logout: 'Saiu do sistema',
  marcou: 'Marcou item',
  desmarcou: 'Desmarcou item',
  comprou: 'Deu baixa em compra',
  desfez_compra: 'Desfez baixa de compra',
  item_criado: 'Criou item',
  item_editado: 'Editou item',
  item_desativado: 'Desativou item',
  usuario_criado: 'Criou usuário',
  usuario_editado: 'Editou usuário',
  senha_alterada: 'Trocou a própria senha',
  empresa_criada: 'Criou empresa',
  empresa_ativada: 'Ativou empresa',
  empresa_desativada: 'Desativou empresa',
  senha_redefinida_plataforma: 'Redefiniu senha (plataforma)',
};

// ---------- estado ----------
const S = {
  token: null,
  user: null,
  tab: 'checklist',
  date: todayISO(),
  sector: null,
  data: null, // checklist do dia
  purchases: null,
  items: null, // admin: itens
  itemFilter: 'all',
  users: null, // admin: usuários
  logs: null,
  companies: null,
};
try {
  S.token = localStorage.getItem('cl_token');
} catch {
  S.token = null;
}

function toast(msg, type = 'ok') {
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3200);
}

function setToken(token) {
  S.token = token;
  try {
    if (token) localStorage.setItem('cl_token', token);
    else localStorage.removeItem('cl_token');
  } catch {
    /* navegador sem armazenamento: segue só com a memória da aba */
  }
}

// ---------- API ----------
async function api(method, url, body) {
  const opts = { method, headers: {} };
  if (S.token) opts.headers.Authorization = `Bearer ${S.token}`;
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(url, opts);
  } catch {
    throw new Error('Sem conexão com o servidor. Verifique a internet.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && S.token && !url.startsWith('/api/login')) {
    resetSession();
    render();
    throw new Error(data.error || 'Sessão expirada. Entre novamente.');
  }
  if (!res.ok) throw new Error(data.error || 'Não foi possível concluir a ação');
  return data;
}

function resetSession() {
  setToken(null);
  S.user = null;
  S.data = S.purchases = S.items = S.users = S.logs = S.companies = null;
  S.tab = 'checklist';
}

// ---------- carregamento por aba ----------
async function loadTab() {
  switch (S.tab) {
    case 'checklist':
      S.data = await api('GET', `/api/checklist?date=${S.date}`);
      break;
    case 'purchases':
      S.purchases = await api('GET', '/api/purchases');
      break;
    case 'items':
      S.items = await api('GET', '/api/admin/items');
      S.users = (await api('GET', '/api/admin/users')).users;
      break;
    case 'users':
      S.users = (await api('GET', '/api/admin/users')).users;
      break;
    case 'logs':
      S.logs = (await api('GET', '/api/admin/logs?limit=300')).logs;
      break;
    case 'platform':
      S.companies = (await api('GET', '/api/platform/companies')).companies;
      break;
    default:
      break;
  }
}

async function goTo(tab) {
  S.tab = tab;
  render();
  try {
    await loadTab();
  } catch (err) {
    toast(err.message, 'error');
  }
  render();
}

function tabsFor(user) {
  if (user.role === 'superadmin') {
    return [
      ['platform', 'Empresas', '🏢'],
      ['account', 'Conta', '👤'],
    ];
  }
  const tabs = [
    ['checklist', 'Checklist', '✅'],
    ['purchases', 'Compras', '🛒'],
  ];
  if (user.role === 'admin') {
    tabs.push(['items', 'Itens', '🧩'], ['users', 'Usuários', '👥'], ['logs', 'Registros', '📜']);
  }
  tabs.push(['account', 'Conta', '👤']);
  return tabs;
}

// ---------- telas ----------
function viewLogin() {
  return `
  <div class="login">
    <div class="card login-card">
      <div class="logo">✅</div>
      <h1>Checklist de Compras</h1>
      <form id="loginForm" class="form">
        <label>Empresa
          <input name="company" autocapitalize="off" autocomplete="organization" placeholder="código da empresa (vazio = plataforma)">
        </label>
        <label>Usuário
          <input name="username" autocapitalize="off" autocomplete="username" required>
        </label>
        <label>Senha
          <input name="password" type="password" autocomplete="current-password" required>
        </label>
        <button class="btn primary block" type="submit">Entrar</button>
      </form>
    </div>
  </div>`;
}

function viewChecklist() {
  const d = S.data;
  if (!d) return '<p class="muted pad">Carregando checklist…</p>';
  const keys = SECTOR_KEYS_UI.filter((k) => d.items.some((i) => i.sector === k));
  if (!keys.length) {
    return '<div class="card pad">Nenhum item para você. Peça ao administrador para liberar seu setor ou um item personalizado.</div>';
  }
  if (!S.sector || !keys.includes(S.sector)) S.sector = keys[0];

  const items = d.items.filter((i) => i.sector === S.sector);
  const done = items.filter((i) => i.status).length;
  const pct = items.length ? Math.round((done / items.length) * 100) : 0;
  const isToday = S.date === todayISO();
  const groups = groupBy(items, (i) => i.group || 'Itens');

  return `
  <div class="datebar">
    <button class="btn icon" data-act="day" data-delta="-1" aria-label="Dia anterior">‹</button>
    <input type="date" id="dateInput" value="${esc(S.date)}">
    <button class="btn icon" data-act="day" data-delta="1" aria-label="Próximo dia">›</button>
    ${isToday ? '' : '<button class="btn small" data-act="today">Hoje</button>'}
  </div>
  ${keys.length > 1 ? `
  <div class="seg">
    ${keys.map((k) => `<button class="${k === S.sector ? 'on' : ''}" data-act="sector" data-key="${k}">${esc(sectorLabel(k))}</button>`).join('')}
  </div>` : ''}
  <div class="progress-wrap">
    <div class="progress"><div style="width:${pct}%"></div></div>
    <p class="muted">${done} de ${items.length} marcados · ${fmtDate(S.date)}${isToday ? ' (hoje)' : ''} · ${WD[(new Date(S.date + 'T12:00:00').getDay() + 6) % 7]}</p>
  </div>
  ${groups.length ? groups.map(([g, list]) => `
    <section class="group">
      <h3>${esc(g)} <span>${list.filter((i) => i.status).length}/${list.length}</span></h3>
      ${list.map(itemCard).join('')}
    </section>`).join('') : '<p class="muted pad">Nenhum item para este dia.</p>'}
  `;
}

function itemCard(i) {
  const isTask = i.kind === 'tarefa';
  const buttons = isTask
    ? `<button class="btn ok ${i.status === 'tem' ? 'on' : ''}" data-act="mark" data-id="${i.id}" data-status="tem">✓ Feito</button>`
    : `<button class="btn ok ${i.status === 'tem' ? 'on' : ''}" data-act="mark" data-id="${i.id}" data-status="tem">✓ Tem</button>
       <button class="btn buy ${i.status === 'comprar' ? 'on' : ''}" data-act="mark" data-id="${i.id}" data-status="comprar">🛒 Comprar</button>`;
  const extra =
    !isTask && i.status === 'comprar'
      ? `<div class="extra">
           <input data-field="qty" data-id="${i.id}" value="${esc(i.qty)}" placeholder="Quantidade (ex.: 2 pacotes)" aria-label="Quantidade">
           <input data-field="note" data-id="${i.id}" value="${esc(i.note)}" placeholder="Observação" aria-label="Observação">
         </div>`
      : '';
  const badges = [
    i.personal ? '<span class="tag">Pessoal</span>' : '',
    i.bought ? '<span class="tag green">Comprado ✔</span>' : '',
    !i.bought && !isTask && i.status === 'comprar' ? '<span class="tag orange">Pedir compra</span>' : '',
  ].join('');
  const who = i.status && i.checkedBy ? `<div class="who">${esc(i.checkedBy)} · ${fmtDateTime(i.checkedAt)}</div>` : '';
  return `
  <article class="item ${i.status ? `st-${i.status}` : ''}">
    <div class="name">${esc(i.name)} ${badges}</div>
    ${i.minimum ? `<div class="min">Mínimo: ${esc(i.minimum)}</div>` : ''}
    <div class="btns">${buttons}</div>
    ${extra}
    ${who}
  </article>`;
}

function purchaseText() {
  const list = S.purchases?.purchases || [];
  const lines = [`Pedido de compras - ${fmtDate(todayISO())}`, ''];
  for (const [sector, rows] of groupBy(list, (p) => p.sector)) {
    lines.push(`*${sectorLabel(sector)}*`);
    for (const p of rows) {
      const extra = [p.qty, p.note].filter(Boolean).join(' - ');
      lines.push(`- ${p.name}${extra ? ` (${extra})` : ''}`);
    }
    lines.push('');
  }
  return lines.join('\n').trim();
}

const SECTOR_NAMES = { cozinha: 'Cozinha', recepcao: 'Recepção / Frente de caixa' };
const SECTOR_KEYS_UI = Object.keys(SECTOR_NAMES);
function sectorLabel(key) {
  return SECTOR_NAMES[key] || key;
}

function viewPurchases() {
  const d = S.purchases;
  if (!d) return '<p class="muted pad">Carregando pedidos…</p>';
  const list = d.purchases;
  return `
  <div class="row-between pad-top">
    <h2>Pedidos de compra <span class="count">${list.length}</span></h2>
    ${list.length ? '<button class="btn small" data-act="copyList">Copiar lista</button>' : ''}
  </div>
  <p class="muted">Itens marcados como “Comprar” no checklist e ainda não comprados.</p>
  ${list.length ? groupBy(list, (p) => p.sector).map(([sector, rows]) => `
    <section class="group">
      <h3>${esc(sectorLabel(sector))} <span>${rows.length}</span></h3>
      ${rows.map((p) => `
        <article class="item st-comprar">
          <div class="name">${esc(p.name)}</div>
          ${p.minimum ? `<div class="min">Mínimo: ${esc(p.minimum)}</div>` : ''}
          ${p.qty || p.note ? `<div class="extra-text">Qtd.: <b>${esc(p.qty || '—')}</b>${p.note ? ` · ${esc(p.note)}` : ''}</div>` : ''}
          <div class="who">${esc(p.group)} · pedido por ${esc(p.requestedBy || '—')} em ${fmtDate(p.date)}</div>
          ${S.user.canBuy ? `<div class="btns"><button class="btn ok" data-act="bought" data-id="${p.checkId}">✔ Comprado</button></div>` : ''}
        </article>`).join('')}
    </section>`).join('')
    : '<div class="card pad center">Nenhum pedido em aberto. 🎉</div>'}
  `;
}

function viewItems() {
  const d = S.items;
  if (!d) return '<p class="muted pad">Carregando itens…</p>';
  const sectors = d.sectors;
  const f = S.itemFilter;
  const list = d.items.filter((i) => f === 'all' || i.sector === f);
  return `
  <div class="row-between pad-top">
    <h2>Itens do checklist</h2>
    <button class="btn primary small" data-act="newItem">+ Novo</button>
  </div>
  <div class="seg">
    ${[{ key: 'all', label: 'Todos' }, ...sectors].map((s) => `<button class="${f === s.key ? 'on' : ''}" data-act="itemFilter" data-key="${esc(s.key)}">${esc(s.label)}</button>`).join('')}
  </div>
  <p class="muted">Toque em um item para editar. Itens com <b>👤</b> são personalizados para um funcionário.</p>
  ${groupBy(list, (i) => `${i.sector}|${i.group}`).map(([key, rows]) => {
    const [sector, group] = key.split('|');
    return `
    <section class="group">
      <h3>${esc(sectorLabel(sector))} · ${esc(group || 'Itens')} <span>${rows.length}</span></h3>
      ${rows.map((i) => `
        <div class="row ${i.active ? '' : 'off'}" data-act="editItem" data-id="${i.id}">
          <div>
            <div class="name">${esc(i.name)} ${i.kind === 'tarefa' ? '<span class="tag">tarefa</span>' : ''} ${i.assignedUserName ? `<span class="tag">👤 ${esc(i.assignedUserName)}</span>` : ''} ${i.active ? '' : '<span class="tag red">inativo</span>'}</div>
            <div class="min">${i.minimum ? esc(i.minimum) + ' · ' : ''}${i.days.map((x) => WD[x]).join(' ')}</div>
          </div>
        </div>`).join('')}
    </section>`;
  }).join('')}
  `;
}

function viewUsers() {
  const list = S.users;
  if (!list) return '<p class="muted pad">Carregando usuários…</p>';
  return `
  <div class="row-between pad-top">
    <h2>Usuários</h2>
    <button class="btn primary small" data-act="newUser">+ Novo</button>
  </div>
  <p class="muted">Setores definem o checklist de cada pessoa. “Pode dar baixa” permite marcar pedidos como comprados.</p>
  ${list.map((u) => `
    <div class="row ${u.active ? '' : 'off'}" data-act="editUser" data-id="${u.id}">
      <div>
        <div class="name">${esc(u.name)} <span class="tag">${u.role === 'admin' ? 'administrador' : 'funcionário'}</span> ${u.canBuy ? '<span class="tag green">baixa compras</span>' : ''} ${u.active ? '' : '<span class="tag red">inativo</span>'}</div>
        <div class="min">@${esc(u.username)} · ${u.sectors.map((s) => sectorLabel(s)).join(', ') || 'sem setor'}</div>
      </div>
    </div>`).join('')}
  `;
}

function viewLogs() {
  const list = S.logs;
  if (!list) return '<p class="muted pad">Carregando registros…</p>';
  return `
  <div class="row-between pad-top">
    <h2>Registros</h2>
    <button class="btn small" data-act="refreshLogs">Atualizar</button>
  </div>
  <p class="muted">Quem fez o quê e quando (últimos 300).</p>
  <div class="card list">
    ${list.length ? list.map((l) => `
      <div class="log">
        <div><b>${esc(l.username || '—')}</b> · ${esc(ACTION_LABELS[l.action] || l.action)}</div>
        ${l.detail ? `<div class="min">${esc(l.detail)}</div>` : ''}
        <div class="when">${fmtDateTime(l.at)}</div>
      </div>`).join('') : '<p class="muted pad">Nenhum registro ainda.</p>'}
  </div>`;
}

function viewPlatform() {
  const list = S.companies;
  if (!list) return '<p class="muted pad">Carregando empresas…</p>';
  return `
  <div class="row-between pad-top">
    <h2>Empresas</h2>
    <button class="btn primary small" data-act="newCompany">+ Nova</button>
  </div>
  <p class="muted">Cada empresa tem seus próprios usuários, itens e registros. Ao criar, o modelo padrão (Cozinha e Recepção) é copiado para ela.</p>
  ${list.map((c) => `
    <div class="row ${c.active ? '' : 'off'}">
      <div>
        <div class="name">${esc(c.name)} <span class="tag">${esc(c.slug)}</span> ${c.active ? '' : '<span class="tag red">desativada</span>'}</div>
        <div class="min">${c.users} usuários · ${c.items} itens ativos</div>
      </div>
      <div class="btns">
        <button class="btn small" data-act="toggleCompany" data-id="${c.id}" data-active="${c.active ? '0' : '1'}">${c.active ? 'Desativar' : 'Ativar'}</button>
        <button class="btn small" data-act="resetPassword" data-id="${c.id}">Senha</button>
      </div>
    </div>`).join('')}
  `;
}

function viewAccount() {
  const u = S.user;
  return `
  <div class="pad-top">
    <h2>Minha conta</h2>
    <div class="card pad">
      <div><b>${esc(u.name)}</b></div>
      <div class="muted">@${esc(u.username)}${u.companyName ? ` · ${esc(u.companyName)}` : ''}</div>
      <div class="muted">${u.role === 'superadmin' ? 'Administrador da plataforma' : u.role === 'admin' ? 'Administrador da empresa' : 'Funcionário'}</div>
    </div>
    <form id="passForm" class="card pad form">
      <h3>Trocar senha</h3>
      <label>Senha atual <input name="current" type="password" autocomplete="current-password" required></label>
      <label>Nova senha (mín. 6) <input name="new" type="password" autocomplete="new-password" minlength="6" required></label>
      <button class="btn primary" type="submit">Salvar nova senha</button>
    </form>
    <button class="btn danger block" data-act="logout">Sair</button>
  </div>`;
}

const VIEWS = {
  checklist: viewChecklist,
  purchases: viewPurchases,
  items: viewItems,
  users: viewUsers,
  logs: viewLogs,
  platform: viewPlatform,
  account: viewAccount,
};

// ---------- render ----------
function render() {
  const app = $('#app');
  if (!S.user) {
    app.innerHTML = viewLogin();
    return;
  }
  const tabs = tabsFor(S.user);
  const view = VIEWS[S.tab] || viewChecklist;
  app.innerHTML = `
    <header class="top">
      <div class="brand">
        <strong>${esc(S.user.companyName || 'Plataforma')}</strong>
        <span>${esc(S.user.name)}</span>
      </div>
    </header>
    <main class="content">${view()}</main>
    <nav class="bottom" aria-label="Menu">
      ${tabs.map(([key, label, icon]) => `
        <button class="${S.tab === key ? 'on' : ''}" data-act="tab" data-tab="${key}">
          <span class="ico">${icon}</span><span>${label}</span>
        </button>`).join('')}
    </nav>`;
}

// ---------- modal ----------
function closeModal() {
  document.querySelectorAll('.modal').forEach((m) => m.remove());
}

function openModal(title, bodyHtml, onSave) {
  closeModal();
  const m = document.createElement('div');
  m.className = 'modal';
  m.innerHTML = `
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <header><h2>${esc(title)}</h2><button class="btn icon" data-act="closeModal" aria-label="Fechar">✕</button></header>
      <form class="form">
        ${bodyHtml}
        <div class="actions">
          <button type="button" class="btn" data-act="closeModal">Cancelar</button>
          <button class="btn primary" type="submit">Salvar</button>
        </div>
      </form>
    </div>`;
  document.body.appendChild(m);
  m.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      await onSave(new FormData(e.target));
      closeModal();
      toast('Salvo com sucesso');
      render();
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  });
  m.addEventListener('click', (e) => {
    if (e.target === m) closeModal();
  });
  const first = m.querySelector('input,select');
  if (first) first.focus();
}

function itemForm(item) {
  const sectors = S.items.sectors;
  const v = item || {
    sector: S.itemFilter !== 'all' ? S.itemFilter : sectors[0].key,
    kind: 'estoque',
    name: '',
    group: '',
    minimum: '',
    days: [0, 1, 2, 3, 4, 5, 6],
    assignedUserId: '',
    active: true,
  };
  const groups = [...new Set(S.items.items.filter((i) => i.sector === v.sector).map((i) => i.group).filter(Boolean))];
  const people = S.users || [];
  return `
    <label>Setor
      <select name="sector">${sectors.map((s) => `<option value="${esc(s.key)}" ${s.key === v.sector ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}</select>
    </label>
    <label>Tipo
      <select name="kind">
        <option value="estoque" ${v.kind === 'estoque' ? 'selected' : ''}>Estoque (tem / comprar)</option>
        <option value="tarefa" ${v.kind === 'tarefa' ? 'selected' : ''}>Tarefa (feito)</option>
      </select>
    </label>
    <label>Nome do item
      <input name="name" required maxlength="150" value="${esc(v.name)}">
    </label>
    <label>Grupo / seção
      <input name="group" list="groupList" maxlength="100" value="${esc(v.group)}">
      <datalist id="groupList">${groups.map((g) => `<option value="${esc(g)}">`).join('')}</datalist>
    </label>
    <label>Mínimo (texto livre)
      <input name="minimum" maxlength="100" value="${esc(v.minimum)}" placeholder="ex.: 2 pacotes">
    </label>
    <fieldset>
      <legend>Dias em que aparece</legend>
      <div class="days">${WD.map((d, i) => `<label class="chk"><input type="checkbox" name="days" value="${i}" ${v.days.includes(i) ? 'checked' : ''}> ${d}</label>`).join('')}</div>
    </fieldset>
    <label>Quem confere
      <select name="assignedUserId">
        <option value="">Todos do setor</option>
        ${people.filter((u) => u.active).map((u) => `<option value="${esc(u.id)}" ${u.id === v.assignedUserId ? 'selected' : ''}>👤 ${esc(u.name)} (só ele)</option>`).join('')}
      </select>
    </label>
    ${item ? `<label class="chk"><input type="checkbox" name="active" ${v.active ? 'checked' : ''}> Ativo (aparece no checklist)</label>` : ''}
  `;
}

function userForm(u) {
  const v = u || { username: '', name: '', role: 'user', sectors: [], canBuy: false, active: true };
  return `
    ${u ? '' : `<label>Usuário (login)
      <input name="username" required autocapitalize="off" pattern="[a-z0-9._\\-]{2,30}" title="2 a 30 letras minúsculas, números, ponto, traço ou _" value="${esc(v.username)}">
    </label>`}
    <label>Nome
      <input name="name" required maxlength="100" value="${esc(v.name)}">
    </label>
    <label>${u ? 'Nova senha (deixe em branco para manter)' : 'Senha inicial (mín. 6)'}
      <input name="password" type="text" autocomplete="new-password" ${u ? '' : 'required minlength="6"'} placeholder="${u ? '' : 'mínimo 6 caracteres'}">
    </label>
    <label>Função
      <select name="role">
        <option value="user" ${v.role === 'user' ? 'selected' : ''}>Funcionário (confere o checklist)</option>
        <option value="admin" ${v.role === 'admin' ? 'selected' : ''}>Administrador (gerencia itens e usuários)</option>
      </select>
    </label>
    <fieldset>
      <legend>Setores que confere</legend>
      ${['cozinha', 'recepcao'].map((k) => `<label class="chk"><input type="checkbox" name="sectors" value="${k}" ${v.sectors.includes(k) ? 'checked' : ''}> ${esc(k === 'cozinha' ? 'Cozinha' : 'Recepção / Frente de caixa')}</label>`).join('')}
    </fieldset>
    <label class="chk"><input type="checkbox" name="canBuy" ${v.canBuy ? 'checked' : ''}> Pode dar baixa nas compras (marcar “Comprado”)</label>
    ${u ? `<label class="chk"><input type="checkbox" name="active" ${v.active ? 'checked' : ''}> Ativo (pode entrar no sistema)</label>` : ''}
  `;
}

function companyForm() {
  return `
    <label>Nome da empresa <input name="name" required maxlength="100"></label>
    <label>Código de acesso (usado no login) <input name="slug" required pattern="[a-z0-9-]{2,40}" autocapitalize="off" placeholder="ex.: caldin"></label>
    <label>Usuário administrador <input name="adminUsername" required autocapitalize="off"></label>
    <label>Nome do administrador <input name="adminName" required></label>
    <label>Senha inicial do administrador (mín. 6) <input name="adminPassword" type="text" required minlength="6"></label>
    <label class="chk"><input type="checkbox" name="useTemplate" checked> Copiar o modelo padrão (Cozinha e Recepção)</label>
  `;
}

// ---------- ações (data-act) ----------
const ACT = {
  tab: (el) => goTo(el.dataset.tab),

  day: async (el) => {
    S.date = shiftDate(S.date, Number(el.dataset.delta));
    await loadTab();
    render();
  },
  today: async () => {
    S.date = todayISO();
    await loadTab();
    render();
  },
  sector: (el) => {
    S.sector = el.dataset.key;
    render();
  },

  mark: async (el) => {
    const item = S.data.items.find((i) => i.id === el.dataset.id);
    const status = el.dataset.status;
    const next = item.status === status ? null : status;
    await api('PUT', '/api/checks', {
      itemId: item.id,
      date: S.date,
      status: next,
      qty: next === 'comprar' ? item.qty : '',
      note: next === 'comprar' ? item.note : '',
    });
    await loadTab();
    render();
  },

  bought: async (el) => {
    await api('POST', `/api/purchases/${el.dataset.id}`, { bought: true });
    toast('Compra registrada');
    S.purchases = await api('GET', '/api/purchases');
    render();
  },

  copyList: async () => {
    const text = purchaseText();
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Pedido de compras', text });
        return;
      }
    } catch {
      /* usuário cancelou o compartilhamento: tenta copiar */
    }
    try {
      await navigator.clipboard.writeText(text);
      toast('Lista copiada');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      toast('Lista copiada');
    }
  },

  itemFilter: (el) => {
    S.itemFilter = el.dataset.key;
    render();
  },
  newItem: () => {
    openModal('Novo item', itemForm(null), async (fd) => {
      await api('POST', '/api/admin/items', itemBody(fd));
      S.items = await api('GET', '/api/admin/items');
    });
  },
  editItem: (el) => {
    const item = S.items.items.find((i) => i.id === el.dataset.id);
    openModal('Editar item', itemForm(item), async (fd) => {
      await api('PUT', `/api/admin/items/${item.id}`, { ...itemBody(fd), active: fd.has('active') });
      S.items = await api('GET', '/api/admin/items');
    });
  },

  newUser: () => {
    openModal('Novo usuário', userForm(null), async (fd) => {
      await api('POST', '/api/admin/users', userBody(fd));
      S.users = (await api('GET', '/api/admin/users')).users;
    });
  },
  editUser: (el) => {
    const u = S.users.find((x) => x.id === el.dataset.id);
    openModal('Editar usuário', userForm(u), async (fd) => {
      await api('PUT', `/api/admin/users/${u.id}`, { ...userBody(fd), active: fd.has('active') });
      S.users = (await api('GET', '/api/admin/users')).users;
    });
  },

  refreshLogs: async () => {
    S.logs = (await api('GET', '/api/admin/logs?limit=300')).logs;
    render();
  },

  newCompany: () => {
    openModal('Nova empresa', companyForm(), async (fd) => {
      await api('POST', '/api/platform/companies', {
        name: fd.get('name'),
        slug: fd.get('slug'),
        adminUsername: fd.get('adminUsername'),
        adminName: fd.get('adminName'),
        adminPassword: fd.get('adminPassword'),
        useTemplate: fd.has('useTemplate'),
      });
      S.companies = (await api('GET', '/api/platform/companies')).companies;
    });
  },
  toggleCompany: async (el) => {
    await api('PUT', `/api/platform/companies/${el.dataset.id}`, { active: el.dataset.active === '1' });
    S.companies = (await api('GET', '/api/platform/companies')).companies;
    render();
  },
  resetPassword: (el) => {
    const company = S.companies.find((c) => c.id === el.dataset.id);
    openModal(
      `Nova senha · ${company.name}`,
      `<label>Usuário da empresa <input name="username" required autocapitalize="off" value="admin"></label>
       <label>Nova senha (mín. 6) <input name="password" type="text" required minlength="6"></label>`,
      async (fd) => {
        await api('POST', `/api/platform/companies/${company.id}/reset-password`, {
          username: fd.get('username'),
          password: fd.get('password'),
        });
      }
    );
  },

  logout: async () => {
    try {
      await api('POST', '/api/logout', {});
    } catch {
      /* sessão já expirada */
    }
    resetSession();
    render();
  },

  closeModal: () => closeModal(),
};

function itemBody(fd) {
  return {
    sector: fd.get('sector'),
    kind: fd.get('kind'),
    name: fd.get('name'),
    group: fd.get('group'),
    minimum: fd.get('minimum'),
    days: fd.getAll('days').map(Number),
    assignedUserId: fd.get('assignedUserId') || null,
  };
}

function userBody(fd) {
  return {
    username: fd.get('username'),
    name: fd.get('name'),
    password: fd.get('password') || '',
    role: fd.get('role'),
    sectors: fd.getAll('sectors'),
    canBuy: fd.has('canBuy'),
  };
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = ACT[el.dataset.act];
  if (!fn) return;
  try {
    await fn(el);
  } catch (err) {
    toast(err.message, 'error');
  }
});

document.addEventListener('change', async (e) => {
  const el = e.target;
  try {
    if (el.id === 'dateInput') {
      S.date = el.value || todayISO();
      await loadTab();
      render();
    } else if (el.dataset.field) {
      const id = el.dataset.id;
      const qty = document.querySelector(`[data-field="qty"][data-id="${id}"]`)?.value ?? '';
      const note = document.querySelector(`[data-field="note"][data-id="${id}"]`)?.value ?? '';
      await api('PUT', '/api/checks', { itemId: id, date: S.date, status: 'comprar', qty, note });
      await loadTab();
      render();
    }
  } catch (err) {
    toast(err.message, 'error');
  }
});

document.addEventListener('submit', async (e) => {
  const form = e.target;
  if (form.id === 'loginForm') {
    e.preventDefault();
    const fd = new FormData(form);
    try {
      const data = await api('POST', '/api/login', {
        company: fd.get('company'),
        username: fd.get('username'),
        password: fd.get('password'),
      });
      setToken(data.token);
      S.user = data.user;
      S.sector = null;
      S.tab = data.user.role === 'superadmin' ? 'platform' : 'checklist';
      await goTo(S.tab);
    } catch (err) {
      toast(err.message, 'error');
    }
  } else if (form.id === 'passForm') {
    e.preventDefault();
    const fd = new FormData(form);
    try {
      await api('POST', '/api/me/password', { current: fd.get('current'), new: fd.get('new') });
      toast('Senha trocada com sucesso');
      form.reset();
    } catch (err) {
      toast(err.message, 'error');
    }
  }
});

// ---------- início ----------
async function start() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  if (S.token) {
    try {
      const { user } = await api('GET', '/api/me');
      S.user = user;
      S.tab = user.role === 'superadmin' ? 'platform' : 'checklist';
      await goTo(S.tab);
      return;
    } catch {
      resetSession();
    }
  }
  render();
}

start();
