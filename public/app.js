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
const fmtCnpj = (value) => {
  const d = String(value || '').replace(/\D/g, '');
  return d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : '';
};
const companyCnpjText = (company) => {
  const cnpj = fmtCnpj(company?.cnpj || company?.companyCnpj || '');
  return cnpj ? `CNPJ ${cnpj}` : 'CNPJ ainda não cadastrado';
};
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
  pedido_incluido: 'Incluiu item na lista de compras',
  compra_historico_criada: 'Registrou compra no histórico de compras',
  item_tipo_alterado: 'Alterou o tipo do item',
  item_criado: 'Criou item',
  item_editado: 'Editou item',
  item_desativado: 'Desativou item',
  usuario_criado: 'Criou usuário',
  usuario_editado: 'Editou usuário',
  senha_alterada: 'Trocou a própria senha',
  senha_recuperacao_solicitada: 'Pediu recuperação de senha por e-mail',
  senha_redefinida_email: 'Redefiniu a senha pelo e-mail',
  senha_recuperacao_solicitada_whatsapp: 'Pediu recuperação de senha por WhatsApp',
  senha_redefinida_whatsapp: 'Redefiniu a senha pelo WhatsApp',
  email_alterado: 'Alterou o e-mail de recuperação',
  empresa_criada: 'Criou empresa',
  empresa_ativada: 'Ativou empresa',
  empresa_desativada: 'Desativou empresa',
  empresa_cnpj_alterado: 'Alterou o CNPJ da empresa',
  senha_redefinida_plataforma: 'Redefiniu senha (plataforma)',
  senha_redefinida_admin: 'Administrador redefiniu senha de usuário',
  temperatura_ajustada: 'Ajustou temperatura de dia anterior',
  conta_criada: 'Lançou conta no Financeiro',
  conta_editada: 'Editou conta do Financeiro',
  conta_baixa: 'Deu baixa em conta (pago/recebido)',
  conta_baixa_desfeita: 'Desfez baixa de conta',
  conta_excluida: 'Excluiu conta do Financeiro',
  conta_anexo: 'Anexou documento em conta do Financeiro',
  conta_anexo_excluido: 'Excluiu anexo de conta do Financeiro',
  venda_registrada: 'Registrou venda/repasse',
  venda_editada: 'Editou venda/repasse',
  venda_excluida: 'Excluiu venda/repasse',
  dia_fechado: 'Fechou o dia (vendas)',
  dia_reaberto: 'Reabriu o dia (vendas)',
  ocorrencia_criada: 'Registrou ocorrência',
  ocorrencia_editada: 'Editou ocorrência',
  ocorrencia_status: 'Mudou status de ocorrência',
  ocorrencia_excluida: 'Excluiu ocorrência',
  utilidade_lancada: 'Lançou energia/água do mês',
  utilidade_atualizada: 'Atualizou energia/água do mês',
  utilidade_excluida: 'Excluiu lançamento de energia/água',
  utilidade_anexo: 'Anexou fatura/comprovante de energia/água',
  utilidade_anexo_excluido: 'Excluiu anexo de energia/água',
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
  purchaseEdit: false, // lista de compras: modo Editar (separar por tipo, excluir, incluir)
  purchaseCatalog: null, // catálogo da empresa para o modo Editar (itens, tipos, unidades)
  purchaseQuery: '', // busca no catálogo do modo Editar
  purchaseNew: false, // formulário de item novo aberto no modo Editar
  items: null, // admin: itens
  itemFilter: 'all',
  users: null, // admin: usuários
  logs: null,
  companies: null,
  mine: null, // funcionário: tarefas de hoje + não verificadas
  alerts: null, // gestor: alertas
  board: null, // gestor: tarefas de hoje com status
  taskList: null, // gestor: tarefas cadastradas
  reportRange: { from: `${todayISO().slice(0, 8)}01`, to: todayISO() },
  reports: null,
  taskRange: { from: `${todayISO().slice(0, 8)}01`, to: todayISO(), filter: 'todas' }, // relatório: tarefas do período
  taskReport: null,
  fichas: null, // fichas técnicas e itens disponíveis
  fichaView: 'fichas', // fichas | guiado | painel | producao
  fichaGrupo: 'manipulado', // manipulado | industrializado | preparacao
  guiado: null, // abastecer guiado dos 5 pratos principais + embalagens
  embalagem: null, // contagem física, teto semanal e gasto de embalagem
  embalagemDate: todayISO(),
  auditoria: null, // auditoria de estoque: contagem física geral e conciliação
  auditoriaDate: todayISO(),
  producao: null, // produção planejada do dia escolhido
  prodDate: null, // data da produção (padrão: amanhã)
  notices: null, // gestor: avisos e quem leu
  // Abas agrupadas: qual tela está aberta dentro de cada aba
  sub: { checklist: 'checklist', items: 'itens', reports: 'relatorios', logs: 'logs', taskView: 'pessoa', painel: 'gestao' },
  camView: 'hoje', // câmara fria: hoje | producao | manut
  camHoje: null,
  camDate: todayISO(), // dia da temperatura que está na tela (o administrador pode voltar a dias anteriores)
  camLotes: null,
  camContagem: null,
  camManut: null,
  camAlertas: null,
  impTpl: 'pedido', // modelo de impressão escolhido
  impDate: todayISO(),
  impRange: { from: `${todayISO().slice(0, 8)}01`, to: todayISO() },
  impDays: 7,
  impHtml: null,
  impCsv: null,
  impFile: 'relatorio.csv',
  presenca: null, // administrador: presença do dia
  presencaDate: todayISO(),
  presencaView: 'dia', // dia | freelas | relatorio
  presencaRange: { from: `${todayISO().slice(0, 8)}01`, to: todayISO() },
  presencaReport: null,
  freelancersAdmin: null,
  about: null, // administrador: versão e histórico
  financeiro: null, // administrador: contas a pagar e a receber
  finView: 'contas', // dentro do Financeiro: contas | compras (compras por data) | vendas, fechamento e metas (só PJ)
  vendasDate: todayISO(), // dia aberto em Vendas e repasse (abre em hoje)
  vendas: null, // administrador: vendas do dia por canal e turno (PJ)
  fechamento: null, // administrador: fechamento do dia (Saipos + 2x iFood + Anota Aí)
  fechDetalhes: false, // fechamento do dia: pendências e notas das fontes recolhidas atrás do "+ Detalhes"
  consumo: null, // consumo da equipe: lançamentos do período aplicado
  consumoOpcoes: null, // consumo da equipe: funcionários e produtos da empresa
  consumoTotais: null, // consumo da equipe: totais por funcionário (só administrador)
  consumoAberto: null, // consumo da equipe: tudo em aberto, sem filtro de período (só administrador)
  consumoBaixas: null, // consumo da equipe: histórico de baixas (só administrador)
  consumoBaixaPendente: false, // consumo da equipe: confirmação da baixa aberta na tela
  consumoBaixaDetalhe: null, // consumo da equipe: baixa expandida no histórico (com os lançamentos)
  consumoPeriodo: { de: todayISO(), ate: todayISO(), deAplicado: todayISO(), ateAplicado: todayISO() },
  // Compras por data: período com data início e data fim (abre hoje/hoje),
  // aplicado no botão Filtrar — sem deslizar dia a dia (Elvis, 23/12/2026).
  comprasPeriodo: { de: todayISO(), ate: todayISO(), deAplicado: todayISO(), ateAplicado: todayISO() },
  comprasDia: null, // administrador: compras do período aplicado, agrupadas por dia
  // Histórico de compras (v2.75.0): dentro da aba Compras, a vista
  // "✓ Compras realizadas" (só administrador, tem valores). Abre no mês.
  comprasVista: 'pedidos', // pedidos | realizadas | variacao
  variacaoPrecos: null, // administrador: variação de preços e CMV (v2.77.0)
  variacaoMeses: 4, // período da variação (últimos N meses)
  comprasHistorico: null, // administrador: compras realizadas do período aplicado
  histPeriodo: { de: `${todayISO().slice(0, 8)}01`, ate: todayISO(), deAplicado: `${todayISO().slice(0, 8)}01`, ateAplicado: todayISO() },
  histAberta: null, // compra expandida (itens visíveis) no histórico
  // Financeiro: cada aba (PJ, PF, Duvidoso) é um financeiro próprio e completo,
  // com busca/mês/data só dela — nada de uma aba aparece nem filtra a outra.
  finFilter: {
    titularidade: 'pj',
    // Período de pagamentos/recebimentos: já abre em hoje (inicial e final) e
    // só muda ao tocar em Filtrar (de/ate = datas escolhidas nos campos;
    // deAplicado/ateAplicado = período que está valendo na lista).
    porAba: {
      pj: { busca: '', mes: '', de: todayISO(), ate: todayISO(), deAplicado: todayISO(), ateAplicado: todayISO() },
      pf: { busca: '', mes: '', de: todayISO(), ate: todayISO(), deAplicado: todayISO(), ateAplicado: todayISO() },
      duvidoso: { busca: '', mes: '', de: todayISO(), ate: todayISO(), deAplicado: todayISO(), ateAplicado: todayISO() },
    },
  },
  ocorrencias: null, // administrador: livro de ocorrências
  utilidades: null, // administrador: energia e água (consumo mensal)
  occFilter: { status: '', categoria: '', de: '', ate: '', busca: '' },
  occSent: false, // funcionário: confirmação de relato enviado (sem histórico)
  helpPrevTab: null, // aba de onde a pessoa abriu a Ajuda (para o botão Voltar)
  helpOpen: null, // assunto aberto na Ajuda (um por vez; fechado por padrão)
  version: null, // versão mostrada na tela de entrada
  passwordRecovery: null, // envio de e-mail configurado no servidor? (null = ainda não sabe)
  whatsappRecovery: null, // envio por WhatsApp configurado no servidor? (null = ainda não sabe)
  authView: 'login', // login | forgot | reset (telas antes de entrar)
  resetToken: null, // token do link "redefinir senha" recebido por e-mail
  forgotSent: false, // já pediu o link nesta visita à tela de recuperação
  forgotWaStep: 'ask', // ask | code (passos da recuperação por WhatsApp)
  forgotWa: null, // { company, identifier } guardados entre pedir o código e digitá-lo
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
async function loadTab(tab = S.tab) {
  switch (tab) {
    case 'checklist':
      if (S.sub.checklist === 'camara') return loadTab('camara');
      if (S.sub.checklist === 'fichas') return loadTab('fichas');
      S.data = await api('GET', `/api/checklist?date=${S.date}`);
      break;
    case 'questionarios':
      S.forms = await api('GET', '/api/forms');
      break;
    case 'utilidades':
      S.utilidades = await api('GET', '/api/admin/utilidades');
      break;
    case 'ocorrencias':
      // Só administrador lê o livro; os demais veem apenas o formulário de relato
      if (S.user.role === 'admin') {
        const q = new URLSearchParams(Object.entries(S.occFilter).filter(([, v]) => v));
        S.ocorrencias = await api('GET', `/api/ocorrencias${q.toString() ? `?${q}` : ''}`);
      }
      break;
    case 'purchases': {
      const [pedidos, comprados] = await Promise.all([
        api('GET', '/api/purchases'),
        api('GET', '/api/purchases/bought'),
      ]);
      S.purchases = pedidos;
      S.boughtRecent = comprados.bought;
      S.feedback = await api('GET', '/api/requests/feedback?days=7');
      // Histórico de compras (v2.75.0): só administrador (tem valores)
      if (S.user.role === 'admin' && S.comprasVista === 'realizadas' && S.comprasHistorico == null) {
        try {
          const { deAplicado: de, ateAplicado: ate } = S.histPeriodo;
          S.comprasHistorico = await api('GET', `/api/compras-historico?de=${de}&ate=${ate}`);
        } catch { S.comprasHistorico = null; }
      }
      // Variação de preços e CMV (v2.77.0): só administrador (tem valores)
      if (S.user.role === 'admin' && S.comprasVista === 'variacao' && S.variacaoPrecos == null) {
        try {
          S.variacaoPrecos = await api('GET', `/api/admin/variacao-precos?meses=${S.variacaoMeses}`);
        } catch { S.variacaoPrecos = null; }
      }
      break;
    }
    case 'items':
      if (S.sub.items === 'fichas') return loadTab('fichas');
      if (S.sub.items === 'embalagem') {
        S.embalagem = await api('GET', `/api/embalagem?data=${S.embalagemDate}`);
        break;
      }
      if (S.sub.items === 'auditoria') {
        S.auditoria = await api('GET', `/api/estoque/auditoria?data=${S.auditoriaDate}`);
        break;
      }
      S.items = await api('GET', '/api/admin/items');
      S.users = (await api('GET', '/api/admin/users')).users;
      break;
    case 'users':
      S.users = (await api('GET', '/api/admin/users')).users;
      break;
    case 'logs':
      if (S.sub.logs === 'presenca') return loadTab('presenca');
      if (S.sub.logs === 'ocorrencias') return loadTab('ocorrencias');
      if (S.sub.logs === 'questionarios') return loadTab('questionarios');
      S.logs = (await api('GET', '/api/admin/logs?limit=300')).logs;
      break;
    case 'account':
      if (S.user.role === 'admin') {
        S.about = await api('GET', '/api/about');
        S.integrations = await api('GET', '/api/integrations');
      }
      break;
    case 'hoje': {
      const [mine, msgs, bomDia] = await Promise.all([
        api('GET', '/api/tasks/mine'),
        api('GET', '/api/messages/today'),
        api('GET', '/api/bom-dia'),
      ]);
      S.mine = mine;
      S.msgs = msgs.messages;
      S.bomDia = bomDia;
      break;
    }
    case 'sobre':
      S.about = await api('GET', '/api/about');
      break;
    case 'fichas':
      S.fichas = await api('GET', '/api/fichas');
      if (S.fichaView === 'guiado' && hasPerm('precos')) {
        S.guiado = await api('GET', '/api/fichas/guiado');
      }
      if (S.fichaView === 'producao') {
        if (!S.prodDate) S.prodDate = shiftDate(todayISO(), 1);
        S.producao = await api('GET', `/api/producao?date=${S.prodDate}`);
      }
      break;
    case 'camara': {
      const [hoje, lotes, contagem, manut] = await Promise.all([
        api('GET', `/api/camara/hoje?date=${S.camDate}`),
        api('GET', '/api/camara/lotes'),
        api('GET', `/api/camara/contagem?date=${todayISO()}`),
        api('GET', '/api/camara/manutencao'),
      ]);
      S.camHoje = hoje;
      S.camLotes = lotes.batches;
      S.camContagem = contagem.items;
      S.camManut = manut.plans;
      S.camAlertas = null;
      if (hasPerm('camara')) {
        S.camAlertas = (await api('GET', '/api/camara/alertas')).alerts;
        maybeNotifyUrgent(S.camAlertas.filter((a) => a.urgent));
      }
      break;
    }
    case 'presenca':
      S.presenca = await api('GET', `/api/admin/presenca?date=${S.presencaDate}`);
      S.freelancersAdmin = (await api('GET', '/api/admin/freelancers')).freelancers;
      break;
    case 'painel': {
      // Energia e água fica dentro de Gestão (Elvis, 23/12/2026), só para
      // administradores: supervisor nunca carrega nem vê esses dados.
      if (S.sub.painel === 'utilidades' && S.user.role === 'admin') return loadTab('utilidades');
      const [alerts, board, tasks, users, types, notices] = await Promise.all([
        api('GET', '/api/tasks/alerts'),
        api('GET', `/api/tasks/board?date=${todayISO()}`),
        api('GET', '/api/admin/tasks'),
        api('GET', '/api/admin/users'),
        api('GET', '/api/admin/task-types'),
        hasPerm('avisos') ? api('GET', '/api/admin/notices') : Promise.resolve({ notices: [] }),
      ]);
      S.taskTypes = types.types;
      S.notices = notices.notices;
      S.alerts = alerts;
      S.board = board;
      S.taskList = tasks.tasks;
      S.users = users.users;
      S.adminMsgs = S.user.role === 'admin' ? (await api('GET', '/api/admin/messages')).messages : null;
      maybeNotifyUrgent(alerts.alerts);
      break;
    }
    case 'reports':
      if (S.sub.reports === 'impressos') break; // a aba Impressos não precisa de dados antes de gerar
      S.reports = await api('GET', `/api/reports?from=${S.reportRange.from}&to=${S.reportRange.to}`);
      S.taskReport = await api('GET', `/api/reports/tarefas?from=${S.taskRange.from}&to=${S.taskRange.to}&filter=${S.taskRange.filter}`);
      break;
    case 'platform':
      S.companies = (await api('GET', '/api/platform/companies')).companies;
      break;
    case 'fechamentocaixa': {
      // Item próprio do menu: mesma tela/rota do Fechamento do dia.
      S.fechamento = await api('GET', `/api/admin/fechamento-dia?data=${S.vendasDate}`);
      break;
    }
    case 'consumoequipe': {
      await consumoLoad();
      break;
    }
    case 'financeiro': {
      // Somente administradores: a API recusa os demais papéis (contas e
      // compras por data, que fica dentro do Financeiro)
      const [contas, comprasDia, vendas, fechamento] = await Promise.all([
        api('GET', '/api/admin/financeiro?situacao=todos'),
        api('GET', `/api/admin/financeiro/compras-dia?de=${S.comprasPeriodo.deAplicado}&ate=${S.comprasPeriodo.ateAplicado}`),
        api('GET', `/api/admin/vendas?data=${S.vendasDate}`),
        api('GET', `/api/admin/fechamento-dia?data=${S.vendasDate}`),
      ]);
      S.financeiro = contas;
      S.comprasDia = comprasDia;
      S.vendas = vendas;
      S.fechamento = fechamento;
      break;
    }
    default:
      break;
  }
}

async function goTo(tab) {
  // Abrir o Financeiro é sempre na Pessoa Jurídica, em primeiro plano, nas
  // Contas. Pessoa Física só aparece quando a pessoa clica na abinha dela.
  if (tab === 'financeiro' && S.tab !== 'financeiro') {
    S.finFilter.titularidade = 'pj';
    S.finView = 'contas';
  }
  S.tab = tab;
  miniMetasAutoRefresh();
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
  if (user.role === 'user') {
    return [
      ['hoje', 'Meu dia', '☀️'],
      ['checklist', 'Checklist', '✅'],
      ['purchases', 'Compras', '🛒'],
      ['ocorrencias', 'Ocorrência', '📕'],
      ['consumoequipe', 'Consumo da equipe', '🍽️'],
      ['account', 'Conta', '👤'],
    ];
  }
  // admin e supervisor: primeiro "Meu dia" (a própria lista); as demais abas dependem das permissões
  const tabs = [['hoje', 'Meu dia', '☀️']];
  if (hasPerm('tarefas', user)) tabs.push(['painel', 'Gestão', '🚨']);
  tabs.push(['checklist', 'Checklist', '✅'], ['purchases', 'Compras', '🛒']);
  // Consumo da equipe (v2.67.0): a equipe lança o próprio consumo; o
  // administrador vê a mesma tela e, só ele, os totais por funcionário.
  tabs.push(['consumoequipe', 'Consumo da equipe', '🍽️']);
  if (hasPerm('itens', user)) tabs.push(['items', 'Itens', '🧩']);
  if (hasPerm('relatorios', user)) tabs.push(['reports', 'Relatórios', '📊']);
  // Ocorrências faz parte dos Registros (Elvis, 23/12/2026): administrador
  // lê o livro em Registros → Ocorrências, sem aba própria na barra principal.
  // Supervisor não tem Registros, então mantém a aba só para relatar.
  if (user.role !== 'admin') tabs.push(['ocorrencias', 'Ocorrência', '📕']);
  if (user.role === 'admin') {
    // Energia e água fica dentro de Gestão (Elvis, 23/12/2026): Gestão → ⚡ Energia e água, só administrador.
    // Questionários dentro de Registros (Elvis, 23/12/2026): cadastra o freelancer
    // e pede para preencher o questionário, tudo nos Registros, sem aba própria.
    // Fechamento de caixa é item PRÓPRIO do menu principal (Elvis, 25/12/2026):
    // ferramenta diária de primeiro nível, fora do Financeiro (onde fica só
    // um atalho secundário em Financeiro PJ → 🧾 Fechamento do dia).
    tabs.push(['financeiro', 'Financeiro', '💰'], ['fechamentocaixa', 'Fechamento de caixa', '🧾'], ['users', 'Usuários', '👥'], ['logs', 'Registros', '📜']);
  }
  tabs.push(['account', 'Conta', '👤']);
  return tabs;
}

// ---------- telas ----------
function viewLogin() {
  return `
  <div class="login">
    <div class="card login-card">
      <img class="logo-img" src="logo.png" alt="Caldin Caldos">
      <h1>Checklist de Compras</h1>
      <form id="loginForm" class="form">
        ${companyField()}
        <label>Usuário
          <input name="username" autocapitalize="off" autocomplete="username" required>
        </label>
        <label>Senha
          <input name="password" type="password" autocomplete="current-password" required>
        </label>
        <button class="btn primary block" type="submit">Entrar</button>
      </form>
      <p class="center"><button type="button" class="link-btn" data-act="forgotPassword">Esqueci minha senha</button></p>
      <p class="muted center">Versão ${esc(S.version || '')}</p>
    </div>
  </div>`;
}

// Recuperação de senha: por e-mail (link) e/ou por WhatsApp (código de 6
// dígitos), conforme o canal configurado no servidor. Sem nenhum canal
// configurado, avisa honestamente em vez de fingir que enviou.
function viewForgot() {
  if (S.forgotWaStep === 'code') return viewForgotWhatsCode();
  const whatsForm = `
      <form id="forgotWaForm" class="form">
        ${companyField()}
        <label>Usuário ou celular cadastrado
          <input name="identifier" autocapitalize="off" autocomplete="username" required placeholder="ex.: admin ou (67) 99999-0000">
        </label>
        <button class="btn primary block" type="submit">💬 Receber código no WhatsApp</button>
      </form>`;
  const emailOff = S.passwordRecovery === false;
  const whatsOn = S.whatsappRecovery === true;
  const body = emailOff && !whatsOn
    ? `<p>A recuperação de senha <b>ainda não está ativada</b> neste sistema (nem por e-mail, nem por WhatsApp).</p>
       <p class="muted">Peça ao administrador para redefinir a sua senha. Depois de entrar, cadastre seu e-mail em <b>Minha conta</b> e confira se o seu celular está certo no seu cadastro: quando um dos envios for ativado no servidor, a recuperação passa a funcionar.</p>`
    : S.forgotSent
      ? `<p>Se houver uma conta com esses dados e e-mail cadastrado, enviamos um link para redefinir a senha.</p>
         <p class="muted">Confira sua caixa de entrada e também o spam. O link vale por 30 minutos. Não chegou? Confira se o usuário está certo e tente de novo em alguns minutos.</p>
         ${whatsOn ? `<p class="muted">Prefere pelo WhatsApp? Informe a empresa e o seu usuário ou o celular cadastrado:</p>${whatsForm}` : ''}`
      : `${emailOff
          ? `<p class="muted">A recuperação por e-mail ainda não está ativada neste sistema.</p>`
          : `<p class="muted">Informe a empresa e o seu usuário ou o e-mail cadastrado. Enviamos um link para você criar uma senha nova.</p>
      <form id="forgotForm" class="form">
        ${companyField()}
        <label>Usuário ou e-mail cadastrado
          <input name="identifier" autocapitalize="off" autocomplete="username" required placeholder="ex.: admin ou voce@email.com">
        </label>
        <button class="btn primary block" type="submit">Enviar e-mail de recuperação</button>
      </form>`}
      ${whatsOn ? `<p class="muted">Pelo WhatsApp: informe a empresa e o seu usuário ou o celular cadastrado. Enviamos um código de 6 dígitos para você criar uma senha nova.</p>${whatsForm}` : ''}`;
  return `
  <div class="login">
    <div class="card login-card">
      <img class="logo-img" src="logo.png" alt="Caldin Caldos">
      <h1>Recuperar senha</h1>
      ${body}
      <p class="center"><button type="button" class="link-btn" data-act="backToLogin">Voltar para entrar</button></p>
      <p class="muted center">Versão ${esc(S.version || '')}</p>
    </div>
  </div>`;
}

// Passo 2 da recuperação por WhatsApp: digitar o código de 6 dígitos que
// chegou na conversa e criar a senha nova (a empresa e o identificador
// informados no passo 1 vão guardados em S.forgotWa).
function viewForgotWhatsCode() {
  return `
  <div class="login">
    <div class="card login-card">
      <img class="logo-img" src="logo.png" alt="Caldin Caldos">
      <h1>Código do WhatsApp</h1>
      <p class="muted">Se houver uma conta com os dados informados e WhatsApp cadastrado, enviamos um código de 6 dígitos. Digite o código e crie a sua senha nova. O código vale por 10 minutos e só pode ser usado uma vez.</p>
      <form id="forgotWaCodeForm" class="form">
        <label>Código de 6 dígitos
          <input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required placeholder="000000">
        </label>
        <label>Nova senha (mín. 6)
          <input name="new" type="password" autocomplete="new-password" minlength="6" required>
        </label>
        <label>Repita a nova senha
          <input name="confirm" type="password" autocomplete="new-password" minlength="6" required>
        </label>
        <button class="btn primary block" type="submit">Salvar nova senha</button>
      </form>
      <p class="center"><button type="button" class="link-btn" data-act="forgotWaRetry">Não recebi o código</button></p>
      <p class="center"><button type="button" class="link-btn" data-act="backToLogin">Voltar para entrar</button></p>
      <p class="muted center">Versão ${esc(S.version || '')}</p>
    </div>
  </div>`;
}

// Tela aberta pelo link do e-mail (?redefinir=token): criar a senha nova
function viewReset() {
  return `
  <div class="login">
    <div class="card login-card">
      <img class="logo-img" src="logo.png" alt="Caldin Caldos">
      <h1>Criar senha nova</h1>
      <form id="resetForm" class="form">
        <label>Nova senha (mín. 6)
          <input name="new" type="password" autocomplete="new-password" minlength="6" required>
        </label>
        <label>Repita a nova senha
          <input name="confirm" type="password" autocomplete="new-password" minlength="6" required>
        </label>
        <button class="btn primary block" type="submit">Salvar nova senha</button>
      </form>
      <p class="muted center">O link vale por 30 minutos e só pode ser usado uma vez.</p>
      <p class="center"><button type="button" class="link-btn" data-act="backToLogin">Voltar para entrar</button></p>
    </div>
  </div>`;
}

function viewMustChangePassword() {
  const u = S.user;
  return `
  <div class="login">
    <div class="card login-card">
      <img class="logo-img" src="logo.png" alt="Caldin Caldos">
      <h1>Crie sua senha</h1>
      <p class="muted">Olá, <b>${esc(u.name)}</b>. Você entrou em <b>${esc(u.companyName || 'sua empresa')}</b> com uma senha provisória. Para continuar, crie agora a sua senha. Ela vale só para esta empresa.</p>
      <form id="passForm" class="form">
        <label>Senha provisória
          <input name="current" type="password" autocomplete="current-password" required>
        </label>
        <label>Sua nova senha (mín. 6)
          <input name="new" type="password" autocomplete="new-password" minlength="6" required>
        </label>
        <button class="btn primary block" type="submit">Salvar e entrar</button>
      </form>
      <p class="center"><button type="button" class="link-btn" data-act="logout">Sair</button></p>
    </div>
  </div>`;
}

function viewChecklist() {
  const d = S.data;
  if (!d) return '<p class="muted pad">Carregando checklist…</p>';
  // Abas = setores que a pessoa confere (administrador e supervisor veem os três), mesmo sem itens ainda
  const keys = (d.sectors || []).map((s) => s.key);
  if (!keys.length) {
    return '<div class="card pad">Nenhum item para você. Peça ao administrador para liberar seu setor ou um item personalizado.</div>';
  }
  if (!S.sector || !keys.includes(S.sector)) S.sector = keys[0];

  const isToday = S.date === todayISO();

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
  <div class="pad-top"><button class="btn primary block" data-act="reviewRequest">🧾 Revisar e confirmar solicitação</button></div>
  <div class="search-box"><input id="itemSearch" type="search" placeholder="🔎 Buscar produto (em todos os setores)" value="${esc(S.itemQuery || '')}" autocomplete="off" aria-label="Buscar produto"></div>
  <div id="checkList">${checkListBody(checkItems(d), !!normText(S.itemQuery))}</div>
  `;
}

// Sem busca: itens do setor escolhido. Com busca: itens de todos os setores que contêm o texto.
function checkItems(d) {
  const q = normText(S.itemQuery);
  if (q) return d.items.filter((i) => normText(i.name).includes(q));
  return d.items.filter((i) => i.sector === S.sector);
}

function normText(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

function checkListBody(items, searching) {
  const done = items.filter((i) => i.status).length;
  const pct = items.length ? Math.round((done / items.length) * 100) : 0;
  const isToday = S.date === todayISO();
  // Tarefas ficam sempre num grupo próprio, no fim, separadas dos itens de estoque
  const groupKey = (i) => (i.kind === 'tarefa'
    ? (searching ? `${sectorLabel(i.sector)} · Tarefas` : 'Tarefas')
    : (searching ? `${sectorLabel(i.sector)} · ${i.group || 'Itens'}` : (i.group || 'Itens')));
  const groups = groupBy(items, groupKey)
    .sort((a, b) => (a[0].endsWith('Tarefas') ? 1 : 0) - (b[0].endsWith('Tarefas') ? 1 : 0));
  return `
  <div class="progress-wrap">
    <div class="progress"><div style="width:${pct}%"></div></div>
    <p class="muted">${done} de ${items.length} marcados · ${fmtDate(S.date)}${isToday ? ' (hoje)' : ''} · ${WD[(new Date(S.date + 'T12:00:00').getDay() + 6) % 7]}</p>
  </div>
  ${groups.length ? groups.map(([g, list]) => `
    <section class="group">
      <h3>${esc(g)} <span>${list.filter((i) => i.status).length}/${list.length}</span></h3>
      ${list.map(itemCard).join('')}
    </section>`).join('') : `<p class="muted pad">${searching ? `Nenhum item encontrado para “${esc(S.itemQuery)}”.` : 'Nenhum item para este dia.'}</p>`}`;
}

// Busca: atualiza só a lista, para o campo não perder o foco ao digitar
document.addEventListener('input', (e) => {
  if (e.target.id === 'purchaseSearch') {
    S.purchaseQuery = e.target.value;
    const box = document.getElementById('purchaseCatalogList');
    if (box) box.innerHTML = purchaseCatalogList();
    return;
  }
  if (e.target.id !== 'itemSearch') return;
  S.itemQuery = e.target.value;
  const box = document.getElementById('checkList');
  if (box && S.data) box.innerHTML = checkListBody(checkItems(S.data), !!normText(S.itemQuery));
});

function itemCard(i) {
  const isTask = i.kind === 'tarefa';
  // Pedido já enviado para compra e ainda não comprado: quem pode dar baixa marca Comprei ou Recusar aqui
  const sent = !isTask && i.status === 'comprar' && i.confirmed && !i.bought;
  if (sent) {
    const acoes = S.user.canBuy
      ? `<div class="btns">
           <button class="btn ok icon-btn square-btn" data-act="bought" data-id="${i.checkId}" aria-label="Comprei" title="Comprei">✓</button>
           <button class="btn danger icon-btn square-btn" data-act="discardPurchase" data-id="${i.checkId}" aria-label="Recusar pedido" title="Recusar pedido">✕</button>
         </div>`
      : '<div class="btns"><span class="tag orange">aguardando compra</span></div>';
    return `
    <article class="item compact list-row st-comprar">
      <div class="name">${esc(i.name)} <span class="tag orange">Pedido enviado</span>${i.qty ? ` <span class="min-chip">${esc(i.qty)}</span>` : ''}</div>
      ${acoes}
      ${i.checkedBy ? `<div class="who">pedido por ${esc(i.checkedBy)} · ${fmtDateTime(i.checkedAt)}</div>` : ''}
    </article>`;
  }
  const buttons = isTask
    ? `<button class="btn ok ${i.status === 'tem' ? 'on' : ''}" data-act="mark" data-id="${i.id}" data-status="tem">✓ Feito</button>`
    : `<button class="btn ok icon-btn ${i.status === 'tem' ? 'on' : ''}" data-act="mark" data-id="${i.id}" data-status="tem" title="Tem" aria-label="Tem">✓ Tem</button>
       <button class="btn buy icon-btn ${i.status === 'comprar' ? 'on' : ''}" data-act="mark" data-id="${i.id}" data-status="comprar" title="Comprar" aria-label="Comprar">🛒</button>`;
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
    !i.bought && !isTask && i.status === 'comprar'
      ? (i.confirmed ? '<span class="tag orange">Confirmado</span>' : '<span class="tag">Rascunho</span>')
      : '',
  ].join('');
  const who = i.status && i.checkedBy ? `<div class="who">${esc(i.checkedBy)} · ${fmtDateTime(i.checkedAt)}</div>` : '';
  return `
  <article class="item compact list-row ${i.status ? `st-${i.status}` : ''}">
    <div class="name">${esc(i.name)} ${badges}${i.minimum ? ` <span class="min-chip">Mín.: ${esc(i.minimum)}</span>` : ''}</div>
    <div class="btns">${buttons}</div>
    ${extra}
    ${who}
  </article>`;
}

// Ordem alfabética A–Z ignorando acento e caixa (pt-BR): "Água" vem antes de "banana"
const alphaCmp = (a, b) => String(a ?? '').localeCompare(String(b ?? ''), 'pt-BR', { sensitivity: 'base' });
const byName = (list) => [...list].sort((x, y) => alphaCmp(x.name, y.name));

// Categorias na ordem do WhatsApp: primeiro o que vai ao mercado, depois o que pedir para entregar
function purchaseCategories() {
  return S.purchases?.categories || [];
}

function purchaseText() {
  const list = S.purchases?.purchases || [];
  const cats = purchaseCategories();
  const lines = [`*Pedido de compras - ${fmtDate(todayISO())}*`, ''];
  const block = (via, title) => {
    const groupsOfVia = cats.filter((c) => c.via === via).sort((a, b) => alphaCmp(a.label, b.label));
    const rowsOf = groupsOfVia.map((c) => [c, byName(list.filter((p) => p.category === c.key))]).filter(([, r]) => r.length);
    if (!rowsOf.length) return;
    lines.push(`*${title}*`);
    for (const [c, rows] of rowsOf) {
      lines.push(`_${c.label}_`);
      for (const p of rows) {
        const extra = [p.qty, p.note].filter(Boolean).join(' - ');
        lines.push(`- ${p.name}${extra ? ` (${extra})` : ''}`);
      }
    }
    lines.push('');
  };
  block('mercado', '🛒 COMPRAR NO MERCADO');
  block('entrega', '🚚 PEDIR PARA ENTREGAR');
  return lines.join('\n').trim();
}

const SECTOR_NAMES = { cozinha: 'Cozinha', recepcao: 'Recepção / Frente de caixa', producao: 'Produção Cozinha' };
const SECTOR_KEYS_UI = Object.keys(SECTOR_NAMES);
function sectorLabel(key) {
  return SECTOR_NAMES[key] || key;
}

// Uma linha por pedido. Quem pediu e quando só aparecem ao tocar no item.
function purchaseRow(p) {
  const open = S.purchaseOpen === p.checkId;
  const detail = open
    ? `<div class="purchase-detail">
         ${p.qty ? `<div>Quantidade: <b>${esc(p.qty)}</b></div>` : ''}
         ${p.note ? `<div>Observação: ${esc(p.note)}</div>` : ''}
         ${p.minimum ? `<div>Mínimo: ${esc(p.minimum)}</div>` : ''}
         <div>Setor: ${esc(sectorLabel(p.sector))}${p.group ? ` · Grupo: ${esc(p.group)}` : ''}
         <div>Pedido por <b>${esc(p.requestedBy || '—')}</b> em ${fmtDate(p.date)}</div>
         ${p.sentAt ? `<div>Enviado pelo WhatsApp em ${fmtDateTime(p.sentAt)}</div>` : ''}
       </div>`
    : '';
  return `
  <article class="item compact list-row clickable st-comprar ${open ? 'open' : ''}" data-act="purchaseToggle" data-id="${p.checkId}">
    <div class="name">${esc(p.name)}${p.qty ? ` <span class="min-chip">${esc(p.qty)}</span>` : ''}${p.sentAt ? ' <span class="tag orange">Enviado</span>' : ''}</div>
    ${S.user.canBuy ? `<div class="btns">
      <button class="btn ok icon-btn square-btn" data-act="bought" data-id="${p.checkId}" aria-label="Comprei" title="Comprei">✓</button>
      <button class="btn danger icon-btn square-btn" data-act="discardPurchase" data-id="${p.checkId}" aria-label="Recusar pedido" title="Recusar pedido">✕</button>
    </div>` : ''}
    ${detail}
  </article>`;
}

function viewPurchases() {
  const d = S.purchases;
  if (!d) return '<p class="muted pad">Carregando pedidos…</p>';
  const list = d.purchases;
  // Histórico de compras (v2.75.0): o administrador alterna entre os pedidos
  // em aberto e as compras JÁ realizadas (data, valor e itens de cada uma).
  const vistaSwitch = S.user.role === 'admin' ? `
  <div class="fin-view-switch hist-switch" role="group" aria-label="Vista de Compras">
    <button class="fin-view-btn ${S.comprasVista === 'pedidos' ? 'on' : ''}" data-act="comprasVista" data-vista="pedidos">🛒 Pedidos</button>
    <button class="fin-view-btn ${S.comprasVista === 'realizadas' ? 'on' : ''}" data-act="comprasVista" data-vista="realizadas">✓ Compras realizadas</button>
    <button class="fin-view-btn ${S.comprasVista === 'variacao' ? 'on' : ''}" data-act="comprasVista" data-vista="variacao">📈 Variação e CMV</button>
  </div>` : '';
  if (S.comprasVista === 'realizadas' && S.user.role === 'admin') {
    return vistaSwitch + viewComprasRealizadas();
  }
  if (S.comprasVista === 'variacao' && S.user.role === 'admin') {
    return vistaSwitch + viewVariacaoPrecos();
  }
  const editBtn = S.user.canBuy
    ? `<button class="btn small ${S.purchaseEdit ? 'primary' : ''}" data-act="purchaseEditToggle">${S.purchaseEdit ? '✓ Concluir edição' : '✏️ Editar'}</button>`
    : '';
  if (S.purchaseEdit && S.user.canBuy) return vistaSwitch + purchaseEditView(list, editBtn);
  return `
  ${vistaSwitch}
  <div class="row-between pad-top cabecalho-tela">
    <h2>Pedidos de compra <span class="count">${list.length}</span></h2>
    ${editBtn}
    ${list.length ? '<button class="btn small" data-act="copyList">Copiar lista</button>' : ''}
    ${S.user.canBuy ? '<button class="btn small" data-act="notaNova">📷 Nota</button>' : ''}
    ${S.user.role === 'admin' ? '<button class="btn small" data-act="notasLista">Notas</button>' : ''}
    ${list.length && S.user.canBuy ? '<button class="btn primary small" data-act="sendOrder">📤 Enviar WhatsApp</button>' : ''}
  </div>
  <p class="muted">Itens marcados como “Comprar” no checklist e ainda não comprados. Depois de comprar, toque em OK para tirar da lista.</p>
  ${list.length
    ? purchaseSection('mercado', 'Comprar no mercado') + purchaseSection('entrega', 'Pedir para entregar')
    : '<div class="card pad center">Nenhum pedido em aberto. 🎉</div>'}
  ${boughtBlock()}
  ${feedbackBlock()}
  `;
}

// ---------- Compras realizadas: histórico organizado (v2.75.0) ----------
// Pedido do Elvis (29/12/2026): TODA compra realizada aparece aqui, com data,
// valor e o que foi cada item comprado — antes as compras ficavam espalhadas
// entre o Financeiro e as entradas de estoque. Totais do período no topo
// (hoje, 7 dias, mês), compras agrupadas por dia (mais recente primeiro) e
// cada compra expande para as suas linhas. Linha sem preço e compra sem
// total aparecem como pendência nomeada ("⚠ sem preço" / "⚠ sem total"),
// nunca como R$ 0,00. Só administrador (tem valores), como o Financeiro.
function histTotalCard(rotulo, b) {
  return `<div class="card fin-total hist-stat">
    <span>${rotulo}</span>
    <b>${money(b.valor)}</b>
    <small>${b.qtd} compra${b.qtd === 1 ? '' : 's'}${b.semTotal ? ` · ⚠ ${b.semTotal} sem total` : ''}</small>
  </div>`;
}

function histCompraCard(c) {
  const aberta = S.histAberta === c.id;
  const status = c.situacao === 'pago'
    ? `<span class="tag green">Pago${c.pagoEm ? ` em ${fmtDate(c.pagoEm)}` : ''}</span>`
    : `<span class="tag orange">A pagar${c.vencimento ? ` · vence ${fmtDate(c.vencimento)}` : ''}</span>`;
  const linhas = aberta ? `
    <div class="hist-itens">
      ${c.itens.length ? c.itens.map((l) => `
        <div class="hist-linha">
          <span class="hist-linha-nome">${esc(l.item)}${l.semPreco ? ' <span class="tag orange">⚠ sem preço</span>' : ''}</span>
          <span class="hist-linha-qtd">${l.quantidade != null ? `${fmtQty(l.quantidade)} ${esc(l.unidade)}` : '—'}</span>
          <span class="hist-linha-unit">${l.precoUnitario != null ? `${money(l.precoUnitario)}/${esc(l.unidade)}` : '—'}</span>
          <span class="hist-linha-total">${l.valorLinha != null ? money(l.valorLinha) : '—'}</span>
        </div>`).join('')
      : '<p class="muted">Sem itens lançados nesta compra.</p>'}
      ${c.observacoes ? `<p class="muted hist-obs">${esc(c.observacoes)}</p>` : ''}
    </div>` : '';
  return `
  <article class="card hist-card">
    <button class="hist-head" data-act="histToggle" data-id="${c.id}" aria-expanded="${aberta}">
      <span class="hist-fornecedor">${esc(c.fornecedor || 'Fornecedor não informado')}</span>
      <span class="hist-total">${c.semTotal ? '<span class="tag orange">⚠ sem total</span>' : money(c.total)}</span>
      <span class="hist-meta">${status}${c.formaPagamento ? ` <span class="tag">${esc(c.formaPagamento)}</span>` : ''}${c.titularidade === 'pf' ? ' <span class="tag">PF</span>' : ''}${c.titularidade === 'duvidoso' ? ' <span class="tag orange">titularidade?</span>' : ''} <span class="hist-seta">${aberta ? '▲' : '▼'}</span></span>
    </button>
    ${linhas}
  </article>`;
}

function viewComprasRealizadas() {
  const h = S.comprasHistorico;
  const p = S.histPeriodo;
  if (!h) return '<p class="muted pad">Carregando compras realizadas…</p>';
  const t = h.totais;
  return `
  <div class="row-between pad-top cabecalho-tela">
    <h2>Compras realizadas</h2>
    <button class="btn small" data-act="histMes">Mês atual</button>
  </div>
  <p class="muted">Toda compra feita, com data, valor e os itens de cada uma. Toque numa compra para ver os itens. Compra sem total e item sem preço aparecem como pendência — nunca como R$ 0,00.</p>
  <div class="fin-totais hist-stats">
    ${histTotalCard('Hoje', t.hoje)}
    ${histTotalCard('Últimos 7 dias', t.seteDias)}
    ${histTotalCard('Mês', t.mes)}
    ${histTotalCard('Período abaixo', t.periodo)}
  </div>
  <div class="form fin-periodo hist-periodo">
    <label>De <input type="date" id="histDe" value="${esc(p.de)}"></label>
    <label>Até <input type="date" id="histAte" value="${esc(p.ate)}"></label>
    <button class="btn primary fin-filtrar" data-act="histFiltrar">Filtrar</button>
  </div>
  ${h.dias.length ? h.dias.map((dia) => `
    <section class="group">
      <h3>${fmtDate(dia.data)} <span>${dia.qtd} compra${dia.qtd === 1 ? '' : 's'} · ${money(dia.total)}${dia.semTotal ? ` · ⚠ ${dia.semTotal} sem total` : ''}</span></h3>
      ${dia.compras.map(histCompraCard).join('')}
    </section>`).join('')
  : '<div class="card pad center">Nenhuma compra realizada neste período.</div>'}
  `;
}

// ---------- modo Editar da lista de compras (v2.71.0) ----------
// Separar por tipo (group_name), excluir da lista e incluir itens — pedido do
// Elvis: hoje o item só tinha os botões "tem" e "comprar". Grupos e itens em
// ordem alfabética A–Z (ignorando acento e caixa).
// ---------- Variação de preços e CMV (v2.77.0) ----------
// Pedido do Elvis (30/12/2026): o histórico das compras dos últimos meses
// por item, com a variação de preço — e o CMV ATUAL dos produtos que usam
// o item (a última compra já manda no CMV, pela regra do CMV móvel), com
// alerta quando o CMV passa da meta e o preço de venda pede revisão.
function viewVariacaoPrecos() {
  const v = S.variacaoPrecos;
  if (!v) return '<p class="muted pad">Carregando variação de preços…</p>';
  const pctTxt = (p) => (p == null ? '—' : `${p > 0 ? '+' : ''}${String(p).replace('.', ',')}%`);
  const pctCls = (p) => (p == null ? '' : p > 0 ? 'var-up' : p < 0 ? 'var-down' : '');
  const mesesBtn = (m, rotulo) => `<button class="btn small ${S.variacaoMeses === m ? 'primary' : ''}" data-act="variacaoMeses" data-meses="${m}">${rotulo}</button>`;
  const prodLinha = (p) => {
    if (p.preparacao) {
      return `<div class="var-prod">
        <span class="var-prod-nome">${esc(p.nome)} <span class="muted">(preparação${p.via ? ` · entra em ${esc(p.via)}` : ''})</span></span>
        <span>${p.custo == null ? '<span class="var-pend">custo pendente</span>' : `custo ${money(p.custo)}`}</span>
      </div>`;
    }
    const cmv = (valor, preco, ideal, meta) => (valor == null
      ? '<span class="var-pend">sem CMV (ficha incompleta ou sem preço)</span>'
      : `<b class="${valor > meta ? 'var-up' : 'var-down'}">${String(valor).replace('.', ',')}%</b> de ${money(preco)}${ideal != null ? ` · ideal ${money(ideal)}` : ''}`);
    return `<div class="var-prod">
      <span class="var-prod-nome">${esc(p.nome)}${p.via ? ` <span class="muted">(via ${esc(p.via)})</span>` : ''}${p.acimaDaMeta ? ' <span class="var-alerta">⚠ rever preço</span>' : ''}</span>
      <span>${p.custo == null ? '<span class="var-pend">custo pendente</span>' : `custo ${money(p.custo)}`} · Direto: ${cmv(p.cmvDireto, p.precoDireto, p.idealDireto, p.meta)} · iFood: ${cmv(p.cmvIfood, p.precoIfood, p.idealIfood, p.meta)}</span>
    </div>`;
  };
  const itemCard = (it) => {
    const u = it.ultimaCompra;
    const serie = it.compras.slice(0, 6).map((c) => `<div class="var-compra"><span>${fmtDate(c.data)}</span><span>${c.preco == null ? '<span class="var-pend">sem preço</span>' : money(c.preco)}</span><span class="muted">${esc(c.fornecedor || 'fornecedor não informado')}</span></div>`).join('');
    return `<section class="card var-item">
    <div class="row-between">
      <h3>${esc(it.item)} <span class="count">${esc(it.unidade || '')}</span></h3>
      ${it.alertaPreco ? '<span class="var-alerta">⚠ tem produto acima da meta de CMV</span>' : ''}
    </div>
    ${u ? `<p class="var-ultima">Última compra: <b>${money(u.preco)}</b> em ${fmtDate(u.data)}${u.fornecedor ? ` · ${esc(u.fornecedor)}` : ''}
      · contra a anterior: <b class="${pctCls(it.variacaoAnteriorPct)}">${pctTxt(it.variacaoAnteriorPct)}</b>
      · menor do período: ${it.menorPreco == null ? '—' : money(it.menorPreco)} (<b class="${pctCls(it.variacaoMenorPct)}">${pctTxt(it.variacaoMenorPct)}</b>)</p>`
      : '<p class="var-pend">Compras do período sem preço — pendência nomeada, nunca zero.</p>'}
    <div class="var-compras">${serie}</div>
    ${it.produtos.length ? `<div class="var-prods"><div class="var-prods-titulo">Produtos que usam este item (CMV já é o da última compra):</div>${it.produtos.map(prodLinha).join('')}</div>`
      : '<p class="muted">Nenhuma ficha usa este item.</p>'}
  </section>`;
  };
  return `
  <div class="row-between pad-top cabecalho-tela">
    <h2>Variação de preços e CMV</h2>
    <span class="row-gap">${mesesBtn(2, '2 meses')}${mesesBtn(4, '4 meses')}${mesesBtn(6, '6 meses')}${mesesBtn(12, '12 meses')}</span>
  </div>
  <p class="muted">Toda compra alimenta o histórico de preços do item, e a ÚLTIMA compra define o custo (CMV móvel) que abastece as fichas técnicas. Aqui você vê a variação dos últimos ${v.meses} meses e o CMV atual de cada produto — quando passa da meta, o produto pede revisão do preço de venda.</p>
  ${v.itens.length ? v.itens.map(itemCard).join('') : '<div class="card pad center">Nenhuma compra com preço registrada no período. 🎉</div>'}`;
}

function purchaseEditView(list, editBtn) {
  return `
  <div class="row-between pad-top">
    <h2>Editar lista de compras</h2>
    ${editBtn}
  </div>
  <p class="muted">Separe por tipo, exclua o que não precisa mais e inclua itens novos. As mudanças valem na hora.</p>
  ${purchaseIncludeBox()}
  ${purchaseEditGroups(list)}
  `;
}

function purchaseEditGroups(list) {
  if (!list.length) return '<div class="card pad center">A lista está vazia. Inclua itens acima.</div>';
  const groups = groupBy(list, (p) => String(p.group || '').trim() || 'Sem tipo')
    .sort((a, b) => alphaCmp(a[0], b[0]));
  return groups.map(([g, rows]) => `
    <section class="group">
      <h3>${esc(g)} <span>${rows.length}</span></h3>
      ${byName(rows).map((p) => purchaseEditRow(p)).join('')}
    </section>`).join('');
}

function purchaseEditRow(p) {
  const groups = [...(S.purchaseCatalog?.groups || [])];
  if (p.group && !groups.includes(p.group)) groups.push(p.group);
  groups.sort(alphaCmp);
  return `
  <article class="item compact purchase-edit-row">
    <div class="name">${esc(p.name)}${p.qty ? ` <span class="min-chip">${esc(p.qty)}</span>` : ''}</div>
    <div class="edit-controls">
      <label class="edit-label">Tipo
        <select data-group-for="${p.itemId}" aria-label="Tipo de ${esc(p.name)}">
          <option value="" ${!p.group ? 'selected' : ''}>Sem tipo</option>
          ${groups.map((g) => `<option value="${esc(g)}" ${g === p.group ? 'selected' : ''}>${esc(g)}</option>`).join('')}
        </select>
      </label>
      <button class="btn danger small" data-act="discardPurchase" data-id="${p.checkId}" data-name="${esc(p.name)}">🗑 Excluir</button>
    </div>
  </article>`;
}

function purchaseIncludeBox() {
  return `
  <section class="group purchase-include">
    <h3>➕ Incluir item</h3>
    <div class="form">
      <input id="purchaseSearch" type="search" placeholder="Buscar no catálogo (ex.: arroz)" value="${esc(S.purchaseQuery)}" aria-label="Buscar item no catálogo" autocomplete="off">
    </div>
    <div id="purchaseCatalogList">${purchaseCatalogList()}</div>
    ${S.purchaseNew ? purchaseNewForm() : '<button class="btn small purchase-new-btn" data-act="purchaseNewToggle">+ Criar item novo</button>'}
  </section>`;
}

// Itens do catálogo que ainda NÃO estão na lista, filtrados pela busca, A–Z.
function purchaseCatalogList() {
  const cat = S.purchaseCatalog;
  if (!cat) return '<p class="muted">Carregando catálogo…</p>';
  const q = normText(S.purchaseQuery || '');
  const onList = new Set((S.purchases?.purchases || []).map((p) => p.itemId));
  let rows = cat.items.filter((i) => !onList.has(i.id));
  if (q) rows = rows.filter((i) => normText(i.name).includes(q));
  rows = byName(rows).slice(0, 30);
  if (!rows.length) {
    return `<p class="muted">${q
      ? `Nenhum item fora da lista encontrado para “${esc(S.purchaseQuery)}”. Se for item novo, toque em “Criar item novo”.`
      : 'Todos os itens do catálogo já estão na lista.'}</p>`;
  }
  return rows.map((i) => `
    <article class="item compact purchase-cat-row" data-item="${i.id}">
      <div class="name">${esc(i.name)} <span class="min">${esc(i.unit)}</span>${i.group ? ` <span class="tag">${esc(i.group)}</span>` : ''}</div>
      <div class="edit-controls">
        <input class="cat-qty" placeholder="Qtd (ex.: 2 pacotes)" aria-label="Quantidade" maxlength="80">
        <input class="cat-note" placeholder="Observação" aria-label="Observação" maxlength="300">
        <button class="btn ok small" data-act="purchaseInclude" data-id="${i.id}">Incluir</button>
      </div>
    </article>`).join('');
}

function purchaseNewForm() {
  const cat = S.purchaseCatalog;
  const units = cat?.units?.length ? cat.units : ['unidade'];
  const groups = cat?.groups || [];
  return `
  <form id="purchaseNewForm" class="form card pad">
    <b>Novo item</b>
    <label>Nome
      <input name="name" required maxlength="150" placeholder="Ex.: Papel toalha" value="${esc(S.purchaseQuery || '')}">
    </label>
    <label>Unidade
      <select name="unit">${units.map((u) => `<option value="${esc(u)}" ${u === 'unidade' ? 'selected' : ''}>${esc(u)}</option>`).join('')}</select>
    </label>
    <label>Tipo
      <input name="group" list="purchaseGroups" maxlength="100" placeholder="Ex.: Limpeza (escolha ou digite um novo)">
      <datalist id="purchaseGroups">${groups.map((g) => `<option value="${esc(g)}">`).join('')}</datalist>
    </label>
    <label>Quantidade (opcional)
      <input name="qty" maxlength="80" placeholder="Ex.: 2 pacotes">
    </label>
    <label>Observação (opcional)
      <input name="note" maxlength="300">
    </label>
    <div class="actions">
      <button type="button" class="btn" data-act="purchaseNewToggle">Cancelar</button>
      <button type="submit" class="btn primary">Criar e incluir</button>
    </div>
  </form>`;
}

// Uma seção por tipo de compra (mercado ou entrega), com uma caixa por categoria.
// Categorias e itens em ordem alfabética (v2.71.0).
function purchaseSection(via, title) {
  const list = S.purchases?.purchases || [];
  const groups = purchaseCategories()
    .filter((c) => c.via === via)
    .sort((a, b) => alphaCmp(a.label, b.label))
    .map((c) => [c, byName(list.filter((p) => p.category === c.key))])
    .filter(([, rows]) => rows.length);
  if (!groups.length) return '';
  return `<h2 class="pad-top">${title}</h2>` + groups.map(([c, rows]) => `
    <section class="group">
      <h3>${esc(c.label)} <span>${rows.length}</span></h3>
      ${rows.map((p) => purchaseRow(p)).join('')}
    </section>`).join('');
}

// Já comprado (últimos 7 dias): sai da lista de pedidos. "Desfazer" devolve se foi engano.
function boughtBlock() {
  const rows = S.boughtRecent || [];
  if (!rows.length) return '';
  return `
  <details class="group bought-group">
    <summary><h3>Já comprado (últimos 7 dias) <span>${rows.length}</span></h3></summary>
    <p class="muted">Estes itens já saíram da lista. Se foi engano, toque em “Desfazer”.</p>
    ${rows.map((x) => `
      <article class="item compact">
        <div class="name">${esc(x.name)}${x.qty ? ` <span class="min-chip">${esc(x.qty)}</span>` : ''} <span class="tag green">comprado</span></div>
        <div class="when">${fmtDateTime(x.boughtAt)}${x.boughtBy ? ` por ${esc(x.boughtBy)}` : ''}</div>
        ${S.user.canBuy ? `<div class="btns"><button class="btn small" data-act="undoBought" data-id="${x.checkId}">Desfazer</button></div>` : ''}
      </article>`).join('')}
  </details>`;
}

function viewItems() {
  const d = S.items;
  if (!d) return '<p class="muted pad">Carregando itens…</p>';
  const sectors = d.sectors;
  const f = S.itemFilter;
  const list = d.items.filter((i) => f === 'all' || i.sector === f);
  return `
  <div class="row-between pad-top cabecalho-tela">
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
        <div class="row compact ${i.active ? '' : 'off'} ${i.belowMin ? 'stock-low' : ''}" data-act="editItem" data-id="${i.id}">
          <div>
            <div class="name">${esc(i.name)} ${i.kind === 'tarefa' ? '<span class="tag">tarefa</span>' : ''} ${i.assignedUserName ? `<span class="tag">👤 ${esc(i.assignedUserName)}</span>` : ''} ${i.active ? '' : '<span class="tag red">inativo</span>'} ${i.belowMin ? '<span class="tag red">estoque baixo · comprar</span>' : ''}</div>
            <div class="min">${i.kind === 'tarefa' ? '' : `<span class="stock-tag ${i.belowMin ? 'low' : ''}">estoque ${fmtQty(i.stockQty)} ${esc(i.unit || 'unidade')}${i.stockMin ? ` · mín. ${fmtQty(i.stockMin)}` : ''}</span>`}
              ${i.minimum ? `<span class="min-chip">Mín.: ${esc(i.minimum)}</span>` : ''}
              ${hasPerm('precos') ? (i.custoEstimado
                ? `<span class="cost-tag estimativa">preço de mercado (estimativa) ${money(i.marketCost)} / ${esc(i.unit)}</span>`
                : `<span class="cost-tag">${i.priceHistory?.ultimo ? `último preço ${money(i.priceHistory.ultimo)} / ${esc(i.unit)}${i.priceHistory.ultimaData ? ` em ${fmtDate(i.priceHistory.ultimaData)}` : ''}` : i.cost ? `custo ${money(i.cost)} / ${esc(i.unit)}` : `sem custo · ${esc(i.unit || 'unidade')}`}</span>`) : ''}</div>
          </div>
          ${i.kind === 'tarefa' ? '' : `<div class="btns stock-btns">
            <button class="btn danger icon-btn square-btn" data-act="stockDelta" data-id="${i.id}" data-delta="-1" aria-label="Baixar 1 do estoque" title="Baixar 1 (consumo)">−</button>
            <button class="btn ok icon-btn square-btn" data-act="stockDelta" data-id="${i.id}" data-delta="1" aria-label="Somar 1 ao estoque" title="Somar 1 (entrada)">+</button>
          </div>`}
        </div>`).join('')}
    </section>`;
  }).join('')}
  `;
}

function viewUsers() {
  const list = S.users;
  if (!list) return '<p class="muted pad">Carregando usuários…</p>';
  const emailOn = S.passwordRecovery !== false;
  const whatsOn = S.whatsappRecovery === true;
  const recoveryCard = !emailOn && !whatsOn
    ? `<div class="card pad"><b>Recuperação de senha ainda não ativada no servidor.</b><div class="muted">Quem esquecer a senha não recebe link nem código por enquanto. Você, administrador logado, redefine a senha de qualquer pessoa desta empresa no botão <b>Redefinir senha</b> de cada usuário, sem precisar da senha antiga dela nem da sua. A senha que você definir é provisória: a pessoa entra com ela e o sistema obriga a criar a senha dela.</div></div>`
    : `<div class="card pad"><b>Recuperação de senha ativada${emailOn ? ' por e-mail' : ''}${whatsOn ? ' por WhatsApp (código de 6 dígitos)' : ''}.</b><div class="muted">Quem tiver e-mail ou celular cadastrado pode usar “Esqueci minha senha” na tela de entrada. Você também pode redefinir a senha de qualquer pessoa desta empresa no botão <b>Redefinir senha</b>, sem precisar da senha antiga dela nem da sua; a senha definida é provisória e a pessoa cria a dela no próximo acesso.</div></div>`;
  return `
  <div class="row-between pad-top cabecalho-tela">
    <h2>Usuários</h2>
    <button class="btn primary small" data-act="newUser">+ Novo</button>
  </div>
  <p class="muted">Setores definem o checklist de cada pessoa. “Pode dar baixa” permite marcar pedidos como comprados.</p>
  ${S.user.role === 'admin' ? recoveryCard : ''}
  ${list.map((u) => `
    <div class="row ${u.active ? '' : 'off'}" data-act="editUser" data-id="${u.id}">
      <div>
        <div class="name">${esc(u.name)} <span class="tag">${u.role === 'admin' ? 'administrador' : u.role === 'supervisor' ? 'supervisor' : 'funcionário'}</span> ${u.canBuy ? '<span class="tag green">baixa compras</span>' : ''} ${u.active ? '' : '<span class="tag red">inativo</span>'}</div>
        <div class="min">@${esc(u.username)} · ${u.sectors.map((s) => sectorLabel(s)).join(', ') || 'sem setor'}</div>
        ${u.address ? `<div class="min">📍 ${esc(u.address)}</div>` : ''}
        ${u.phone ? `<div class="min">📱 ${esc(u.phone)}</div>` : ''}
        <div class="btns user-btns">
          <button class="btn small" data-act="accessMsg" data-id="${u.id}">📩 Mensagem de acesso</button>
          ${S.user.role === 'admin' ? `<button class="btn small" data-act="resetUserPassword" data-id="${u.id}">🔑 Redefinir senha</button>` : ''}
          ${u.phone ? `<button class="btn small" data-act="whatsUser" data-phone="${esc(u.phone)}">💬 WhatsApp</button>` : ''}
        </div>
      </div>
    </div>`).join('')}
  `;
}

// Mensagem pronta de como entrar no Checklist, para o administrador mandar ao
// usuário (WhatsApp/copiar/compartilhar). Nunca leva a senha da pessoa.
function accessMessage(u) {
  const first = String(u.name || '').trim().split(/\s+/)[0] || '';
  const company = S.user?.companyName || 'a empresa';
  const forgot = S.whatsappRecovery === true
    ? 'Esqueceu a senha? Na tela de entrada, toque em "Esqueci minha senha" e peça o código de 6 dígitos no WhatsApp: ele chega no celular cadastrado, vale por 10 minutos e você digita o código para criar a senha nova. Se o código não chegar, peça ao administrador para redefinir a sua senha.'
    : S.passwordRecovery === false
      ? 'Esqueceu a senha? A recuperação automática ainda não está ativada: peça ao administrador para redefinir a sua senha. Depois de entrar, cadastre seu e-mail em Minha conta e confira seu celular no cadastro.'
      : 'Esqueceu a senha? Na tela de entrada, toque em "Esqueci minha senha" e siga o link que chega no seu e-mail cadastrado. Se não tiver e-mail cadastrado ou o link não chegar, peça ao administrador para redefinir a sua senha. Depois de entrar, confira seu e-mail em Minha conta.';
  return [
    `Olá${first ? `, ${first}` : ''}! Segue como entrar no sistema Checklist de Compras:`,
    '',
    'https://checklist-compras.onrender.com',
    '',
    'Passo a passo:',
    `1. Abra o link acima no celular.`,
    `2. Em Empresa, selecione: ${company}`,
    `3. Em Usuário, digite: ${u.username}`,
    '4. Digite a sua senha (a que a administração te passou — ela não vai nesta mensagem) e toque em Entrar.',
    '',
    'Para deixar o ícone na tela de início do celular:',
    '• iPhone: abra o link no Safari, toque no botão Compartilhar e depois em "Adicionar à Tela de Início".',
    '• Android: abra o link no Chrome, toque no menu (⋮) e depois em "Instalar app" ou "Adicionar à tela inicial".',
    '',
    forgot,
  ].join('\n');
}

function openAccessModal(u) {
  const text = accessMessage(u);
  S.accessMsg = { text, phone: u.phone || '', name: u.name || '' };
  closeModal();
  const m = document.createElement('div');
  m.className = 'modal';
  m.innerHTML = `
    <div class="sheet" role="dialog" aria-modal="true" aria-label="Mensagem de acesso de ${esc(u.name)}">
      <header><h2>Mensagem de acesso · ${esc(u.name)}</h2><button class="btn icon" data-act="closeModal" aria-label="Fechar">✕</button></header>
      <p class="muted">Mensagem pronta de como entrar no Checklist. A senha da pessoa não vai na mensagem. O envio é você quem faz, tocando em um dos botões.</p>
      <label class="access-msg-label">Mensagem
        <textarea class="access-msg" readonly rows="14">${esc(text)}</textarea>
      </label>
      ${u.phone ? '' : '<p class="muted">Sem celular cadastrado: copie ou compartilhe a mensagem. Cadastre o celular no usuário para abrir direto no WhatsApp dele.</p>'}
      <div class="actions access-actions">
        <button type="button" class="btn" data-act="copyAccessMsg">📋 Copiar mensagem</button>
        ${u.phone ? '<button type="button" class="btn primary" data-act="whatsAccessMsg">💬 Enviar no WhatsApp</button>' : ''}
        <button type="button" class="btn" data-act="shareAccessMsg">Compartilhar</button>
        <button type="button" class="btn" data-act="closeModal">Fechar</button>
      </div>
    </div>`;
  document.body.appendChild(m);
  m.addEventListener('click', (e) => {
    if (e.target === m) closeModal();
  });
}

function viewLogs() {
  const list = S.logs;
  if (!list) return '<p class="muted pad">Carregando registros…</p>';
  return `
  <div class="row-between pad-top cabecalho-tela">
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
  <div class="row-between pad-top cabecalho-tela">
    <h2>Empresas</h2>
    <button class="btn primary small" data-act="newCompany">+ Nova</button>
  </div>
  <p class="muted">Cada empresa tem seus próprios usuários, itens e registros. Ao criar, o modelo padrão (Cozinha e Recepção) é copiado para ela.</p>
  ${list.map((c) => `
    <div class="row ${c.active ? '' : 'off'}">
      <div>
        <div class="name">${esc(c.name)} <span class="tag">${esc(c.slug)}</span> ${c.active ? '' : '<span class="tag red">desativada</span>'}</div>
        <div class="min">${c.users} usuários · ${c.items} itens ativos · ${esc(companyCnpjText(c))}</div>
      </div>
      <div class="btns">
        <button class="btn small" data-act="companyCnpj" data-id="${c.id}">CNPJ</button>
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
    <div class="cabecalho-tela"><h2>Minha conta</h2></div>
    <div class="card pad">
      <div><b>${esc(u.name)}</b></div>
      <div class="muted">@${esc(u.username)}${u.companyName ? ` · ${esc(u.companyName)}` : ''}</div>
      <div class="muted">${u.role === 'superadmin' ? 'Administrador da plataforma' : u.role === 'admin' ? 'Administrador da empresa' : u.role === 'supervisor' ? 'Supervisor' : 'Funcionário'}</div>
    </div>
    <form id="passForm" class="card pad form">
      <h3>Trocar senha</h3>
      ${u.role === 'admin' || u.role === 'superadmin'
        ? '<p class="muted">Você é administrador e já está dentro do sistema: pode trocar a sua senha sem digitar a senha antiga.</p>'
        : '<label>Senha atual <input name="current" type="password" autocomplete="current-password" required></label>'}
      <label>Nova senha (mín. 6) <input name="new" type="password" autocomplete="new-password" minlength="6" required></label>
      <button class="btn primary" type="submit">Salvar nova senha</button>
    </form>
    <form id="emailForm" class="card pad form">
      <h3>E-mail de recuperação de senha</h3>
      <p class="muted">${u.email
        ? `Se esquecer a senha, o link para criar uma nova vai para <b>${esc(u.email)}</b>.`
        : 'Sem e-mail cadastrado, se esquecer a senha você não consegue recuperar sozinho: vai precisar do administrador.'}
      ${S.passwordRecovery === false ? ' O envio de e-mail ainda não está ativado neste sistema; deixe o e-mail cadastrado para quando ativar.' : ''}</p>
      <label>E-mail <input name="email" type="email" autocomplete="email" maxlength="160" value="${esc(u.email || '')}" placeholder="voce@email.com"></label>
      ${u.role === 'admin' || u.role === 'superadmin'
        ? '<p class="muted">Administrador logado salva o e-mail sem digitar a senha antiga.</p>'
        : '<label>Senha atual (para confirmar) <input name="current" type="password" autocomplete="current-password" required></label>'}
      <button class="btn primary" type="submit">Salvar e-mail</button>
    </form>
    ${u.role === 'admin' && u.companyName ? `
    <form id="companyDataForm" class="card pad form">
      <h3>Dados da empresa</h3>
      <p class="muted"><b>${esc(u.companyName)}</b> · código ${esc(u.companySlug || '')}. O financeiro, os boletos e os relatórios desta empresa ficam neste CNPJ, separado das outras empresas.</p>
      <label>CNPJ da empresa
        <input name="cnpj" inputmode="numeric" autocomplete="off" maxlength="18" value="${esc(fmtCnpj(u.companyCnpj))}" placeholder="00.000.000/0000-00">
      </label>
      <button class="btn primary" type="submit">Salvar CNPJ</button>
    </form>` : ''}
    ${u.role === 'admin' ? viewIntegrations() : ''}
    <button class="btn danger block" data-act="logout">Sair</button>
  </div>`;
}

// Integrações (ex.: Muse): chave própria, com permissão só para as áreas escolhidas
function viewIntegrations() {
  const d = S.integrations;
  if (!d) return '';
  const lista = d.integrations || [];
  const nomes = { compras: 'compras', checklist: 'checklist', presenca: 'presença (só leitura)', tarefas: 'tarefas', financeiro: 'financeiro (contas a pagar e a receber)', ocorrencias: 'ocorrências (livro)', utilidades: 'energia e água (consumo mensal)', precos: 'preços e mercado de concorrentes' };
  return `
  <section class="card pad">
    <h3>Integrações (Muse)</h3>
    <p class="muted">Cada integração tem uma chave própria. Ela só faz o que estiver liberado (compras, checklist) e aparece nos Registros como “muse:nome”. Para revogar, toque em “Revogar”.</p>
    ${lista.length ? lista.map((i) => `
      <div class="log">
        <b>${esc(i.name)}</b> · ${i.scopes.map((s) => esc(nomes[s] || s)).join(', ')}
        ${i.revokedAt ? '<span class="tag red">revogada</span>' : `<button class="btn small danger" data-act="revokeIntegration" data-id="${i.id}">Revogar</button>`}
        <div class="when">${i.lastUsedAt ? `último uso ${fmtDateTime(i.lastUsedAt)}` : 'ainda não usada'}</div>
      </div>`).join('') : '<p class="muted">Nenhuma integração criada.</p>'}
    <button class="btn primary small" data-act="newIntegration">+ Nova integração</button>
  </section>`;
}

// ---------- questionários (cadastro de funcionários e freelancers) ----------
// Perguntas escritas uma por linha. Termine com * para obrigatória e use [tipo] para o tipo da resposta.
const FORM_TYPE_HELP = 'Tipos: [texto] (padrão), [longo], [telefone], [numero], [data], [dias] (dias da semana), [sim_nao]';
// Modelos prontos. O administrador escolhe um, ajusta se quiser e salva.
const FORM_MODELS = {
  funcionario: {
    title: 'Cadastro de funcionário',
    questions: [
      'Nome completo *',
      'Data de nascimento [data] *',
      'Endereço completo *',
      'Telefone de contato [telefone] *',
      'Foi indicado por alguém? (se sim, quem?) [texto]',
      'Já trabalhou em cozinha? [sim_nao]',
      'Onde trabalhou antes (empresa e função) [texto]',
      'Está registrado em outra empresa atualmente? [sim_nao]',
      'Dias da semana em que tem disponibilidade [dias] *',
      'Turno disponível (manhã, tarde ou noite) [texto]',
    ],
  },
  freelancer: {
    title: 'Cadastro de freelancer',
    questions: [
      'Nome completo *',
      'Endereço completo *',
      'Telefone de contato [telefone] *',
      'Tipo de serviço (cozinha, limpeza, entrega...) [texto] *',
      'Já trabalhou em cozinha? [sim_nao]',
      'Referência de trabalho anterior (nome e telefone) [texto]',
      'Dias da semana em que tem disponibilidade [dias] *',
      'Valor cobrado por diária ou hora [texto]',
    ],
  },
  branco: { title: '', questions: [] },
};
const FORM_PRESET = FORM_MODELS.funcionario.questions.join('\n');

function formQuestionsText(questions) {
  return (questions || []).map((q) => `${q.label}${q.required ? ' *' : ''}${q.type && q.type !== 'texto' ? ` [${q.type}]` : ''}`).join('\n');
}

function parseFormQuestions(text) {
  return String(text || '').split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
    let s = line;
    let type = 'texto';
    const tm = s.match(/\[(\w+)\]\s*$/);
    if (tm) {
      type = tm[1];
      s = s.slice(0, tm.index).trim();
    }
    let required = false;
    if (s.endsWith('*')) {
      required = true;
      s = s.slice(0, -1).trim();
    }
    return { label: s, type, required };
  });
}

function formLink(token) {
  return `${location.origin}/questionario.html?t=${token}`;
}

function viewForms() {
  const d = S.forms;
  if (!d) return '<p class="muted pad">Carregando questionários…</p>';
  const list = d.forms || [];
  return `
  <div class="row-between pad-top cabecalho-tela">
    <h2>Questionários <span class="count">${list.length}</span></h2>
    <button class="btn primary small" data-act="formNew">+ Novo questionário</button>
  </div>
  <p class="muted">Crie um formulário, copie o link e envie para a pessoa. Ela responde pelo celular, sem precisar de login. As respostas ficam aqui, só para a administração.</p>
  ${list.length ? list.map((f) => `
    <article class="item">
      <div class="name">${esc(f.title)} ${f.active ? '' : '<span class="tag red">desativado</span>'} <span class="tag">${f.responses} resposta(s)</span></div>
      <div class="who">${esc(f.questions.length)} pergunta(s) · criado em ${fmtDate(String(f.createdAt).slice(0, 10))}</div>
      <div class="btns">
        <button class="btn small" data-act="formLink" data-token="${esc(f.token)}">Copiar link</button>
        <a class="btn small" href="https://wa.me/?text=${encodeURIComponent(`${f.title}: ${formLink(f.token)}`)}" target="_blank" rel="noopener">WhatsApp</a>
        <button class="btn small" data-act="formResponses" data-id="${f.id}">Ver respostas</button>
        <button class="btn small" data-act="formEdit" data-id="${f.id}">Editar</button>
      </div>
    </article>`).join('') : '<div class="card pad center">Nenhum questionário ainda. Toque em “+ Novo questionário”.</div>'}`;
}

const VIEWS = {
  ajuda: viewHelp,
  questionarios: viewForms,
  checklist: viewChecklist,
  purchases: viewPurchases,
  items: viewItems,
  users: viewUsers,
  logs: viewLogs,
  platform: viewPlatform,
  account: viewAccount,
};

// ---------- render ----------
// Dicas de cada aba: explicam, em linguagem simples, para que serve a tela.
// Ficam recolhidas no topo ("Como usar esta tela") para não atrapalhar o uso.
const HOWTO = {
  hoje: 'Esta é a sua tela inicial. Aqui aparece o que é seu para hoje, com as tarefas do dia primeiro. Toque no círculo ao lado da tarefa quando ela estiver feita. Pendências de dias anteriores ficam no bloco “Atrasadas”. Os recados do dia aparecem destacados no topo.',
  checklist: 'Escolha o setor no topo. Para cada item, toque em ✓ Tem se ele estiver no lugar, ou em 🛒 Comprar se precisa repor (escreva a quantidade). Para achar um produto rápido, use a busca. Quando terminar, toque em “Revisar e confirmar solicitação” para enviar o pedido de compras.',
  questionarios: 'Questionários (dentro da aba Registros, na subaba 📝 Questionários): crie um questionário (ex.: cadastro de funcionário ou freelancer), copie o link e envie. A pessoa responde pelo celular, sem login. As respostas aparecem em “Ver respostas”, só para a administração.',
  purchases: 'Lista do que precisa ser comprado, separada em “Comprar no mercado” e “Pedir para entregar”, com categorias e itens em ordem alfabética. Toque no item para ver quem pediu e quando. Quem compra toca em OK depois de comprar: o item sai da lista e aparece em “Já comprado”, onde dá para desfazer. O botão “Enviar WhatsApp” manda a lista já organizada por categoria, também em ordem alfabética. Quem cuida das compras pode tocar em “✏️ Editar” para organizar a lista: os itens aparecem separados por tipo e em ordem alfabética; dá para trocar o tipo de cada item (a troca vale no cadastro do item), excluir da lista o que não precisa mais — sem marcar como comprado e sem apagar o item do cadastro — e incluir itens novos, buscando no catálogo da empresa ou criando um item que ainda não existe (nome, unidade e tipo), que já entra na lista na hora. O administrador também vê a vista “✓ Compras realizadas”: o histórico organizado de todas as compras já feitas — data, fornecedor, valor total e os itens de cada compra — com os totais de hoje, dos últimos 7 dias e do mês no topo; toque numa compra para abrir os itens dela. Compra sem total e item sem preço aparecem como pendência, nunca como R$ 0,00. E a vista “📈 Variação e CMV”: por item, as compras dos últimos meses com a variação de preço (última contra a anterior e contra o menor do período) e os produtos que usam o item com o CMV atual no direto e no iFood — a última compra é quem define o custo das fichas (CMV móvel); quando o CMV de um produto passa da meta, ele aparece com o alerta “rever preço”, junto do preço ideal para voltar à meta.',
  painel: 'Acompanhe as tarefas da equipe e os alertas. “Nova tarefa” cria uma tarefa para uma pessoa ou um setor. “Recados do dia” são avisos que aparecem para a equipe nos dias que você escolher. Para o administrador, Energia e água fica aqui dentro, na subaba ⚡ Energia e água: monitoramento mensal de consumo e custo, só para administradores — lance a fatura do mês, confira variação e gráfico, e guarde fatura/comprovante de cada mês. Supervisor e funcionário não veem essa subaba nem os valores.',
  items: 'Cadastre os produtos que aparecem no checklist, separados por setor. “Novo item” inclui um produto. Para tirar um item da lista sem apagar o histórico, desmarque “ativo”.',
  reports: 'Escolha o período (de / até) e toque em “Gerar relatório”. Em Tarefas, use o filtro Feitas ou Pendentes. Dá para compartilhar ou imprimir o relatório.',
  camara: 'Registre a temperatura da câmara fria duas vezes ao dia (almoço e noite). Se estiver fora da faixa, aparece em vermelho. Lotes, contagem e manutenção também ficam aqui.',
  presenca: 'Marque quem veio: ✓ Presente, ✕ Ausente ou ⚠ Faltou (quando a pessoa tinha combinado de vir e não veio). Na falta, pode escrever o motivo.',
  users: 'Cadastre as pessoas e escolha o cargo. Funcionário faz o checklist. Supervisor e administrador podem gerenciar, conforme as permissões marcadas. No botão Mensagem de acesso de cada usuário, você copia ou manda no WhatsApp a mensagem pronta de como a pessoa entra no sistema (sem a senha dela). No botão Redefinir senha, o administrador logado define uma senha provisória para qualquer pessoa da empresa, sem precisar da senha antiga dela nem da própria; a pessoa cria a senha dela no próximo acesso.',
  logs: 'Histórico do que foi feito no sistema, com data e pessoa. Use para conferir quem fez cada coisa. Dentro de Registros também ficam Presença, o Livro de Ocorrências e os Questionários: cadastre o freelancer e peça para ele preencher o questionário pelo link, sem login, e veja as respostas na subaba 📝 Questionários.',
  fechamentocaixa: 'Fechamento de caixa do dia, em item próprio do menu (o mesmo Fechamento do dia que também aparece como atalho dentro do Financeiro PJ). Os recepcionistas fecham o caixa pelo Saipos, que é a referência oficial: o comparador bate o Saipos contra o Anota Aí e as duas contas iFood, sempre com Caldin e Ôyakisoba separadas, e nomeia a pendência quando algo não bate. O Anota Aí nunca soma no total (o robô copia as vendas dele para o Saipos). O veredito do dia fica sempre visível no topo; a lista de pendências e os detalhes de cada fonte (formas de pagamento, diferenças, componentes do líquido) ficam recolhidos atrás do botão “+ Detalhes” — toque nele para ver tudo, e em “− Detalhes” para recolher; ao trocar de dia, os detalhes voltam recolhidos, para as caixas de verificação aparecerem logo. No fim, marque as caixas de verificação de cada loja — dinheiro conferido, maquininha, iFood, Anota Aí/robô e pagamentos identificados — ou registre a justificativa: o dia só aparece como fechado com tudo marcado ou justificado. Só administradores veem esta tela.',
  metas: 'Mini Metas do dia (dentro do Financeiro, só na Pessoa Jurídica): a aba de fundo preto que mostra, em destaque, quanto FALTA para bater a meta do dia — pedidos e vendas brutas — com os números do fechamento do Saipos, que é a referência. Embaixo aparece quanto passou fora do iFood (total do Saipos menos a parte do iFood; o Anota Aí já está dentro do Saipos pelo robô e nunca soma de novo) e o gasto com entregas do dia (o do fechamento iFood mais o gasto direto lançado na tela, como motoboy próprio). A tela mostra também o MIX de canais: quantos % das vendas vieram do iFood e quantos % dos outros canais, por valor em destaque e por pedidos embaixo, com uma barra de proporção. O mix também é meta: o iFood pode ser no máximo 65% das vendas (teto editável por dia na própria tela) — passou do teto, a tela avisa em destaque “iFood acima do teto”; dentro do teto, mostra “Mix dentro da meta 🎉”. As metas são editáveis por dia: dia sem registro usa o padrão de 90 pedidos, R$ 6.000,00 de vendas brutas e teto do iFood de 65%. A tela se atualiza sozinha a cada minuto enquanto está aberta e mostra a hora da última atualização; sem fechamento lançado no dia, ela mostra a pendência nomeada em vez de número inventado. Só administradores veem esta aba.',
  consumoequipe: 'Aqui a equipe lança, na hora, o que cada funcionário pegou para consumo (uma bebida da geladeira, um caldo da janta...). É rapidinho: escolha quem consumiu (o seu nome já vem escolhido), digite o começo do nome do produto e toque na sugestão, informe a quantidade e toque em “Lançar consumo”. Só entra a quantidade — nenhum valor. Errou? Toque na lixeira do lançamento na lista (só quem lançou ou um administrador consegue excluir) e lance de novo. Embaixo aparecem os lançamentos do período. Só administradores veem o bloco “Totais por funcionário”, com a soma das quantidades por produto e o total de cada pessoa no período — é a conta que o Elvis confere no pagamento dos freelancers. Feito o pagamento, o administrador toca em “💰 Dar baixa (pagamento feito)”: tudo que está em aberto (de qualquer data) é encerrado de uma vez, as listas e os totais voltam a zero — senão o funcionário fica sempre devendo o que já pagou — e a baixa fica guardada no “Histórico de baixas”, com os totais por funcionário daquele momento e os lançamentos dela, para consultar quando precisar. Lançamento já baixado não aparece mais nas listas atuais nem pode ser excluído.',
  financeiro: 'Abas de formulário: Pessoa Jurídica (PJ Caldos Caldin, a primeira, que abre) mostra somente as coisas da loja; mudando para a aba Pessoa Física (PF Elvis), muda tudo, com o mesmo estilo, só com as coisas pessoais; o que ainda não foi classificado fica na aba Duvidoso, sem misturar nas duas. A data inicial e a data final já vêm preenchidas com hoje: toque em Filtrar para listar os pagamentos efetuados e os recebimentos do período, com o total gasto e o total recebido — assim dá para ver o que já foi pago hoje e quanto foi. No topo, o painel visual mostra o saldo previsto das contas em aberto, vencidos, o que vence hoje, amanhã e nos próximos 7 dias, as entradas previstas, a linha do tempo dos próximos 14 dias e o que aconteceu (últimas baixas). Tocando num cartão do painel (Vencidos, Vence hoje, Vence amanhã, Próximos 7 dias, Entradas em 7 dias ou Sem vencimento), abre logo abaixo dele a lista detalhada das contas daquele cartão, item por item, com valor, vencimento e os botões de baixa, edição e Detalhes — tocando de novo no mesmo cartão, fecha. Vencidos e atrasados (em vermelho) vêm primeiro, depois boletos a pagar e entradas previstas a receber, mostrando as contas em aberto da aba, com filtro por mês e busca. Só administradores veem esta tela. Toque em ✓ para dar baixa quando pagar ou receber, e em ✎ para editar ou reclassificar. No botão Detalhes de cada conta ficam todos os dados e os documentos guardados dela — comprovante de Pix, notinha, boleto, guia, foto ou PDF; o clipe 📎 mostra quando já há documento. Só administradores veem e mexem nos anexos. No botão Compras por data, dentro do Financeiro, você escolhe a data início e a data fim (hoje já vem nas duas) e toca em Filtrar: vê tudo que foi comprado no período só da aba aberta (PJ ou PF), item por item, agrupado por dia, com fornecedor, quantidade, valor, total de cada dia e total do período daquela aba, sem misturar com a outra. A linha do total da nota tem fundo laranja e selo “total da nota”, para não confundir com as linhas dos itens; os cabeçalhos e cartões de total do Financeiro seguem o mesmo padrão laranja. No botão Vendas e repasse, só na aba Pessoa Jurídica, registre a venda do dia por canal (iFood, Anota Aí, WhatsApp, balcão) e turno (almoço/janta): venda bruta separada do repasse líquido. Repasse real do iFood informado vira conta a receber PJ sem duplicar; sem informar, o líquido aparece como estimativa pela hipótese de desconto, marcada. Ao conferir o dia, toque em Fechar o dia. No botão 🎯 Mini Metas, também só na Pessoa Jurídica, a aba de fundo preto mostra quanto falta para bater a meta do dia (pedidos e vendas brutas), quanto passou fora do iFood e o gasto com entregas, atualizando sozinha a cada minuto.',
  account: 'Aqui você troca a sua senha, cadastra o CNPJ próprio da empresa (administrador) e o e-mail de recuperação: se esquecer a senha, na tela de entrada toque em "Esqueci minha senha" e o link para criar uma nova chega nesse e-mail. Se a recuperação por WhatsApp estiver ativada no servidor, dá também para receber um código de 6 dígitos no celular cadastrado no seu usuário — quem confere e corrige o celular é a administração, na aba Usuários.',
  utilidades: 'Energia e água (dentro da aba Gestão, na subaba ⚡ Energia e água): monitoramento mensal de consumo e custo, só para administradores. Lance a fatura do mês em + Lançar energia ou + Lançar água. Na água, informe a leitura anterior e a atual do hidrômetro: o consumo em m³ é calculado automaticamente (atual − anterior) e aparece em destaque no histórico e no gráfico; leitura atual menor que a anterior é recusada para conferência, e se a fatura informar m³ direto diferente da diferença, o sistema avisa a divergência sem apagar nenhum número. Na energia, lance consumo kWh, injeção própria, injeção solar/de terceiro, saldo acumulado, fatura, Pix ao fornecedor solar e tarifa do acordo. O painel mostra o mês mais recente, custo energia + água, variação contra o mês anterior, média dos meses anteriores e gráfico mensal; subida maior que 20% acende alerta. Campo sem dado fica vazio, nunca zero inventado; estimativa é marcada. A fatura e o comprovante ficam guardados no botão Fatura/comprovante de cada mês.',
  ocorrencias: 'Livro de Ocorrências (administrador: dentro da aba Registros, na subaba Ocorrências): toda reclamação ou problema fica registrado, com fotos, para futuras reuniões. Funcionário e supervisor só relatam: preenchem o formulário, anexam foto se tiver, e enviam — depois do envio não leem o livro. Somente administradores leem as ocorrências, veem as fotos, editam, mudam o status e registram a providência tomada.',
};

function howTo(tab) {
  const text = HOWTO[tab];
  if (!text) return '';
  const open = S.howOpen && S.howOpen[tab] ? 'open' : '';
  return `<details class="howto" ${open}><summary>ℹ️ Como usar esta tela</summary><p>${esc(text)}</p></details>`;
}

// ---------- Ajuda: como usar o sistema ----------
// Fica escondida atrás do botão discreto "❓ Ajuda" no topo: só aparece quando
// a pessoa toca para abrir. Dentro, cada assunto é uma aba que abre e fecha
// (uma por vez), fechada por padrão, sem poluir o uso normal do app.
// Visível para todos os usuários logados; assunto de administrador vem marcado
// como "só administradores" e não mostra valor nem dado de nenhuma empresa.
const HELP_SECTIONS = [
  ['Entrar e selecionar a empresa', '', [
    'Na tela de entrada, primeiro selecione a empresa: Caldos Caldin Brilhante ou Caldos Caldin Carandá.',
    'Depois digite o seu usuário e a sua senha e toque em Entrar. Cada empresa tem usuários, itens, estoque, compras, financeiro, tarefas e relatórios próprios: nada de uma aparece na outra.',
    'O aparelho lembra a última empresa usada e já deixa ela selecionada na próxima entrada. Confira sempre o nome da empresa no topo da tela antes de lançar qualquer coisa.',
    'Senha provisória: no primeiro acesso o sistema pede para você criar a sua senha antes de liberar as telas.',
    'Para deixar o ícone na tela de início: no iPhone, abra no Safari, toque em Compartilhar e em "Adicionar à Tela de Início"; no Android, abra no Chrome, toque no menu e em "Instalar app" ou "Adicionar à tela inicial".',
  ]],
  ['Meu dia e tarefas', '', [
    'É a tela inicial: mostra o que é seu para hoje, com as tarefas do dia primeiro e os recados destacados no topo.',
    'Toque no círculo ao lado da tarefa quando ela estiver feita. O que ficou de dias anteriores aparece no bloco "Atrasadas".',
    'Quem gerencia cria tarefas na aba Gestão, para uma pessoa ou um setor, e acompanha os alertas do que está atrasado ou sem verificar.',
  ]],
  ['Checklist do dia', '', [
    'Escolha o setor no topo (ex.: Cozinha ou Recepção) e confira item por item.',
    'Toque em ✓ Tem se o item estiver no lugar, ou em 🛒 Comprar se precisa repor, escrevendo a quantidade que falta.',
    'Use a busca para achar um produto rápido. Quando terminar, toque em "Revisar e confirmar solicitação" para enviar o pedido: os itens marcados para comprar vão para a lista de compras.',
  ]],
  ['Lista de compras e baixa', '', [
    'A aba Compras junta o que precisa ser comprado, separado em "Comprar no mercado" e "Pedir para entregar", com quem pediu e quando.',
    'Quem comprou toca em OK no item: ele sai da lista e aparece em "Já comprado", onde dá para desfazer se foi engano.',
    'O botão "Enviar WhatsApp" manda a lista já organizada por categoria.',
    'Compra registrada com preço entra no estoque e no histórico de preços do item, e atualiza o custo das fichas técnicas que usam aquele insumo.',
  ]],
  ['Estoque e preços dos itens', '', [
    'Na aba Itens ficam os produtos do checklist, por setor, com estoque atual, estoque mínimo e alerta quando está abaixo do mínimo.',
    'Cada compra registrada soma a quantidade no estoque e guarda o preço pago no histórico do item (data, quantidade, preço e fornecedor).',
    'Preço médio de mercado é estimativa e aparece com fundo laranja; a compra real substitui a estimativa automaticamente. Preço real nunca tem fundo laranja.',
    'Para tirar um item da lista sem apagar o histórico, desmarque "ativo" no cadastro dele.',
  ]],
  ['Câmara fria: temperatura', '', [
    'Registre a temperatura da câmara fria duas vezes ao dia: almoço e noite.',
    'Se a temperatura estiver fora da faixa, ela aparece em vermelho para a equipe agir na hora.',
    'Lotes, contagem e manutenção da câmara também ficam nessa área.',
  ]],
  ['Presença da equipe', '', [
    'Marque quem veio trabalhar: ✓ Presente, ✕ Ausente ou ⚠ Faltou, quando a pessoa tinha combinado de vir e não veio. Na falta, dá para escrever o motivo.',
    'Entrada e saída só são preenchidas quando o horário é informado de verdade; sem horário, ficam em branco.',
    'Freelancers são cadastrados à parte e entram na mesma marcação.',
  ]],
  ['Fichas técnicas', '', [
    'Cada ficha é a receita de um produto: ingredientes com quantidade, rendimento, porção e preço de venda no WhatsApp e no iFood. Os produtos do cardápio iFood já estão nas fichas das duas empresas, para abastecer quantidades e rendimento.',
    'Embalagem entra por porção (pote, tampa, sacola, talher/hashi): o custo dela soma no custo de cada pote e no CMV. Sem compra registrada da embalagem, a ficha mostra "embalagem sem custo" — registre a compra em unidades para o custo entrar.',
    'O custo de cada ingrediente vem da última compra registrada: comprou, a ficha recalcula custo, CMV, preço ideal e margem sozinha, sem clique de confirmação. Na edição da ficha, cada ingrediente mostra o preço lançado (com data e fornecedor da última compra) em campo editável: editou e salvou, vira o preço lançado do produto; sem compra registrada, o campo vem vazio para preencher.',
    'Ficha sem quantidade, sem custo, sem rendimento ou sem porção mostra o que falta e fica sem CMV e sem preço ideal: nenhum número é inventado.',
    'Na produção de amanhã, escolha os produtos e as quantidades: o sistema explode os ingredientes, cruza com o estoque e mostra o que falta comprar ou produzir.',
  ]],
  ['Resultado e preços: CMV e preço ideal', 'precos', [
    'A aba Resultado e preços, ao lado das fichas, reúne o resultado de cada produto: custo da receita e por pote, preço de venda no WhatsApp e no iFood lado a lado, receita líquida, CMV atual e margem por pote.',
    'CMV é quanto do preço de venda o custo dos ingredientes consome. O selo mostra se está bom, em atenção ou alto, comparado com a meta da ficha.',
    'Preço ideal é o preço que bate a meta de CMV: no WhatsApp, custo dividido pela meta; no iFood, já considerando o desconto total da plataforma, marcado como hipótese enquanto o repasse não confirmar o percentual real.',
    'Tudo que é comprado altera o CMV: compra nova de insumo muda o custo e recalcula o resultado de todas as fichas que usam aquele insumo.',
  ]],
  ['Financeiro: PF, PJ e boletos', 'admin', [
    'Só administradores veem o Financeiro e os valores. Funcionário e supervisor não veem nem a aba.',
    'São abas de formulário separadas: Pessoa Jurídica (PJ, a primeira, que abre) mostra só as coisas da loja; Pessoa Física (PF) muda tudo, com o mesmo estilo, só com as coisas pessoais; o que ainda não foi classificado fica em Duvidoso, sem misturar.',
    'Contas a pagar e a receber mostram o que está em aberto, com vencidos e atrasados em vermelho. Toque em ✓ para dar baixa quando pagar ou receber, e em ✎ para editar ou reclassificar.',
    'Boleto novo entra como conta a pagar com fornecedor, valor e vencimento. Pagamento nunca é presumido: a conta continua em aberto até o administrador confirmar e dar baixa.',
    'As datas inicial e final já vêm com hoje: toque em Filtrar para ver os pagamentos efetuados e os recebimentos do período, com o total gasto e o total recebido, e perceber o que faltou lançar.',
  ]],
  ['Compras por data', 'admin', [
    'Dentro do Financeiro, no botão Compras por data, só para administradores.',
    'Data início e data fim já vêm com hoje: escolha o período e toque em Filtrar, sem deslizar dia a dia.',
    'Mostra tudo que foi comprado no período, item por item, agrupado por dia, com fornecedor, quantidade, valor, total de cada dia e total do período, separado PJ, PF e Duvidoso.',
    'Compra a prazo aparece uma vez só, no dia da compra; a conta a pagar dela não entra de novo na lista.',
  ]],
  ['Energia e água', 'admin', [
    'Fica dentro da aba Gestão, na subaba ⚡ Energia e água, só para administradores. Supervisor e funcionário não veem a subaba nem os valores.',
    'Lance a fatura do mês em + Lançar energia ou + Lançar água. Na água, informe a leitura anterior e a atual do hidrômetro: o consumo em m³ é calculado automaticamente (atual − anterior).',
    'O painel mostra o mês mais recente, custo energia + água, variação contra o mês anterior, média dos meses anteriores e gráfico mensal; subida maior que 20% acende alerta. Campo sem dado fica vazio, nunca zero inventado; estimativa é marcada.',
    'A fatura e o comprovante ficam guardados no botão Fatura/comprovante de cada mês, só para administradores da empresa.',
  ]],
  ['Usuários e mensagem de acesso', 'admin', [
    'Na aba Usuários, o administrador cadastra as pessoas da empresa, escolhe o cargo e as permissões, e ativa ou desativa quem saiu.',
    'No botão Mensagem de acesso de cada usuário, o sistema monta a mensagem pronta de como a pessoa entra: link, empresa que ela deve selecionar, nome de usuário, passo a passo e instalação na tela de início. A senha da pessoa nunca vai na mensagem.',
    'Dá para copiar, compartilhar ou abrir direto no WhatsApp da pessoa com o texto preenchido. O sistema não dispara nada sozinho: quem envia é o administrador, tocando no botão.',
    'Esqueceu a senha: a pessoa pede ao administrador para redefinir, ou usa a recuperação da tela de entrada quando um canal estiver ativado no servidor — o link que chega no e-mail cadastrado em Minha conta, ou o código de 6 dígitos que chega no WhatsApp do celular cadastrado no usuário.',
  ]],
  ['O que cada perfil vê', '', [
    'Administrador: pode tudo na empresa dele — usuários, financeiro, preços e CMV, relatórios, registros e configurações. É o único que vê o Financeiro e a aba Usuários.',
    'Supervisor: gerencia conforme as permissões que o administrador ligar para ele (itens, preços e CMV, relatórios, tarefas, avisos, câmara fria, presença). Não vê Financeiro nem Usuários.',
    'Funcionário: vê o próprio dia, o checklist e a lista de compras do setor dele. Não vê valores, financeiro nem dados de outra empresa.',
    'Cada pessoa só enxerga a empresa em que entrou. Quem é administrador nas duas empresas escolhe a empresa na tela de entrada.',
  ]],
  ['Livro de Ocorrências', '', [
    'Toda reclamação de cliente ou problema da operação deve ser relatada na aba Ocorrência (funcionário e supervisor), com foto quando houver. Para o administrador, o livro fica dentro da aba Registros, na subaba 📕 Ocorrências. O registro fica guardado para futuras reuniões.',
    'Funcionário e supervisor só enviam o relato: depois de enviar, não leem o livro, não veem fotos e não alteram nada.',
    'Somente administradores leem as ocorrências, veem as fotos, editam, mudam o status (aberta, em apuração, resolvida, arquivada) e registram a providência tomada, o responsável e o prazo.',
  ]],
  ['Minha conta: senha e e-mail', '', [
    'Em Conta você troca a sua senha e cadastra o e-mail de recuperação: se esquecer a senha, o link para criar uma nova chega nesse e-mail, quando o envio estiver ativado. Com a recuperação por WhatsApp ativada no servidor, na tela de entrada também dá para pedir um código de 6 dígitos que chega no celular cadastrado no usuário.',
    'Administrador também cadastra ali o CNPJ próprio da empresa, separado do CNPJ da outra unidade.',
  ]],
];

function viewHelp() {
  const isAdmin = S.user && S.user.role === 'admin';
  const sections = HELP_SECTIONS.map(([title, scope, lines], i) => {
    const tag = scope === 'admin'
      ? '<span class="tag help-tag">só administradores</span>'
      : scope === 'precos' && !isAdmin
        ? '<span class="tag help-tag">quem tem permissão de preços</span>'
        : '';
    const open = S.helpOpen === i ? 'open' : '';
    return `<details class="help-acc" name="ajuda" data-help="${i}" ${open}>
      <summary><span class="help-title">${esc(title)}</span>${tag}</summary>
      <ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
    </details>`;
  }).join('');
  return `
  <div class="row-between pad-top">
    <h2>❓ Como usar o sistema</h2>
    <button class="btn small" data-act="helpBack">‹ Voltar</button>
  </div>
  <p class="muted">Toque em um assunto para abrir a explicação. Toque de novo para fechar.</p>
  ${sections}`;
}

// Guarda se a dica ficou aberta, para ela não fechar sozinha a cada toque;
// na Ajuda, abrir um assunto fecha os outros (um por vez, tela limpa).
document.addEventListener('toggle', (e) => {
  if (!e.target.matches) return;
  if (e.target.matches('details.howto')) {
    S.howOpen = S.howOpen || {};
    S.howOpen[S.tab] = e.target.open;
  } else if (e.target.matches('details.help-acc')) {
    if (e.target.open) {
      S.helpOpen = Number(e.target.dataset.help);
      document.querySelectorAll('details.help-acc[open]').forEach((d) => {
        if (d !== e.target) d.open = false;
      });
    } else if (S.helpOpen === Number(e.target.dataset.help)) {
      S.helpOpen = null;
    }
  }
}, true);

function render() {
  const app = $('#app');
  if (!S.user) {
    app.innerHTML = S.authView === 'forgot' ? viewForgot() : S.authView === 'reset' ? viewReset() : viewLogin();
    return;
  }
  if (S.user.mustChangePassword) {
    app.innerHTML = viewMustChangePassword();
    return;
  }
  const tabs = tabsFor(S.user);
  const view = VIEWS[S.tab] || viewChecklist;
  // Transição suave só ao trocar de aba (não a cada toque que redesenha a tela)
  const enter = S.lastTab !== S.tab;
  S.lastTab = S.tab;
  app.innerHTML = `
    <header class="top">
      <img class="top-logo" src="logo.png" alt="" aria-hidden="true">
      <div class="brand">
        <strong>${esc(S.user.companyName || 'Plataforma')}</strong>
        <span>${esc(S.user.name)}</span>
      </div>
      <button type="button" class="help-btn ${S.tab === 'ajuda' ? 'on' : ''}" data-act="help" aria-label="Ajuda: como usar o sistema">❓ Ajuda</button>
    </header>
    <main class="content ${enter ? 'page-enter' : ''}">${S.tab === 'ajuda' ? '' : howTo(S.tab)}${view()}</main>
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

function openModal(title, bodyHtml, onSave, saveLabel = 'Salvar') {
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
          <button class="btn primary" type="submit">${esc(saveLabel)}</button>
        </div>
      </form>
    </div>`;
  document.body.appendChild(m);
  if (m.querySelector('#ingList')) recalcFichaForm();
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
    category: 'mercado',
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
        <option value="tarefa" ${v.kind === 'tarefa' ? 'selected' : ''}>Tarefa: feito na casa, sem compra (ex.: fundo de sacola com papelão)</option>
      </select>
    </label>
    <label>Nome do item
      <input name="name" required maxlength="150" value="${esc(v.name)}">
    </label>
    <label>Grupo / seção
      <input name="group" list="groupList" maxlength="100" value="${esc(v.group)}">
      <datalist id="groupList">${groups.map((g) => `<option value="${esc(g)}">`).join('')}</datalist>
    </label>
    <label>Categoria na lista de compras
      <select name="category">${(S.items.categories || []).map((c) => `<option value="${esc(c.key)}" ${(v.category || 'mercado') === c.key ? 'selected' : ''}>${esc(c.via === 'entrega' ? `${c.label} (pedir para entregar)` : `${c.label} (mercado)`)}</option>`).join('')}</select>
    </label>
    <label>Quando conferir
      <select name="frequency">
        <option value="diaria" ${(v.frequency || 'diaria') === 'diaria' ? 'selected' : ''}>Todo dia</option>
        <option value="semanal" ${v.frequency === 'semanal' ? 'selected' : ''}>Semanal: nos dias marcados abaixo</option>
        <option value="mensal" ${v.frequency === 'mensal' ? 'selected' : ''}>Mensal: no dia do mês indicado abaixo</option>
      </select>
    </label>
    <div class="weekdays" aria-label="Dias da semana (para frequência semanal)">
      ${WD.map((w, i) => `<label class="chk"><input type="checkbox" name="days" value="${i}" ${(v.days || []).includes(i) ? 'checked' : ''}> ${w}</label>`).join('')}
    </div>
    <label>Dia do mês (para frequência mensal)
      <input name="monthDay" type="number" min="1" max="31" inputmode="numeric" value="${v.monthDay || ''}" placeholder="ex.: 5">
    </label>
    <label>Quantidade mínima desejada
      <input name="minimum" maxlength="100" value="${esc(v.minimum)}" placeholder="ex.: 2 pacotes, 10 unidades">
    </label>
    <div class="ing-row">
      <label>Unidade de medida
        <select name="unit">${(S.fichas?.units || ['unidade', 'kg', 'g', 'mg', 'litro', 'ml', 'pacote', 'pote', 'lata', 'garrafa', 'caixa', 'balde', 'maço', 'porção', 'fatia'])
          .map((u) => `<option value="${esc(u)}" ${(v.unit || 'unidade') === u ? 'selected' : ''}>${esc(u)}</option>`).join('')}</select>
      </label>
      ${hasPerm('precos') ? `<label>Custo por unidade (R$)
        <input name="cost" type="number" min="0" step="0.01" inputmode="decimal" value="${v.cost ? Number(v.cost).toFixed(2) : ''}" placeholder="ex.: 12,50">
      </label>` : ''}
    </div>
    <div class="ing-row">
      <label>Estoque atual
        <input name="stockQty" type="number" min="0" step="any" inputmode="decimal" value="${v.stockQty ?? ''}" placeholder="ex.: 12">
      </label>
      <label>Estoque mínimo (alerta)
        <input name="stockMin" type="number" min="0" step="any" inputmode="decimal" value="${v.stockMin ?? ''}" placeholder="ex.: 3">
      </label>
    </div>
    ${item && hasPerm('precos') && v.priceHistory ? `<div class="price-history">
      <b>Histórico de preços</b> · último ${money(v.priceHistory.ultimo)} · menor ${money(v.priceHistory.menor)} · maior ${money(v.priceHistory.maior)} (${v.priceHistory.registros} compra(s))
      ${(v.priceHistory.recentes || []).map((h) => `<div class="min">${fmtDate(h.bought_on)} · ${fmtQty(h.quantity)} × ${money(h.unit_price)}${h.supplier ? ` · ${esc(h.supplier)}` : ''}</div>`).join('')}
    </div>` : ''}
    <label>Quem confere
      <select name="assignedUserId">
        <option value="">Todos do setor</option>
        ${people.filter((u) => u.active).map((u) => `<option value="${esc(u.id)}" ${u.id === v.assignedUserId ? 'selected' : ''}>👤 ${esc(u.name)} (só ele)</option>`).join('')}
      </select>
    </label>
    ${item ? `<label class="chk"><input type="checkbox" name="active" ${v.active ? 'checked' : ''}> Ativo (aparece no checklist)</label>` : ''}
    ${item ? `<button type="button" class="btn danger block" data-act="deleteItem" data-id="${item.id}">🗑 Excluir item</button>` : ''}
  `;
}

function formFormHtml(f, editing = false) {
  const text = f.questions && f.questions.length ? formQuestionsText(f.questions) : FORM_PRESET;
  return `
    <label>Título (aparece para a pessoa)
      <input name="title" required maxlength="120" value="${esc(f.title || FORM_MODELS.funcionario.title)}">
    </label>
    ${editing ? '' : `<label>Modelo pronto (preenche as perguntas)
      <select id="formModel">
        <option value="">Escolha um modelo…</option>
        <option value="funcionario">Cadastro de funcionário</option>
        <option value="freelancer">Cadastro de freelancer</option>
        <option value="branco">Em branco (escrever do zero)</option>
      </select>
    </label>`}
    <label>Texto de apresentação (opcional)
      <textarea name="intro" maxlength="1000" rows="2">${esc(f.intro || '')}</textarea>
    </label>
    <label>Perguntas (uma por linha, como no papel)
      <textarea name="questions" required rows="12" maxlength="6000">${esc(text)}</textarea>
    </label>
    <p class="muted">${esc(FORM_TYPE_HELP)}. Use * no fim para obrigatória. Cada linha vira uma pergunta com espaço para a resposta.</p>
    ${editing ? `<label class="chk"><input type="checkbox" name="active" ${f.active ? 'checked' : ''}> Aceitando respostas (desmarque para fechar o link)</label>` : ''}`;
}

function formBody(fd) {
  return {
    title: fd.get('title'),
    intro: fd.get('intro') || '',
    questions: parseFormQuestions(fd.get('questions')),
  };
}

function userForm(u) {
  const v = u || { username: '', name: '', role: 'user', sectors: [], canBuy: false, active: true, perms: SUPERVISOR_DEFAULT_PERMS };
  const permsAtivas = v.perms || [];
  return `
    ${u ? '' : `<label>Usuário (login)
      <input name="username" required autocapitalize="off" pattern="[a-z0-9._\\-]{2,30}" title="2 a 30 letras minúsculas, números, ponto, traço ou _" value="${esc(v.username)}">
    </label>`}
    <label>Nome
      <input name="name" required maxlength="100" value="${esc(v.name)}">
    </label>
    <label>Endereço (opcional)
      <input name="address" maxlength="200" value="${esc(v.address || '')}" placeholder="rua, número, bairro">
    </label>
    <label>Celular com WhatsApp (opcional)
      <input name="phone" type="tel" inputmode="tel" maxlength="20" value="${esc(v.phone || '')}" placeholder="DDD + número, ex.: 11 91234-5678">
    </label>
    <label>E-mail de recuperação de senha (opcional)
      <input name="email" type="email" autocomplete="off" maxlength="160" value="${esc(v.email || '')}" placeholder="para onde vai o link se esquecer a senha">
    </label>
    ${shiftFields(v)}
    <label>${u ? 'Nova senha (deixe em branco para manter)' : 'Senha inicial (mín. 6)'}
      <input name="password" type="text" autocomplete="new-password" ${u ? '' : 'required minlength="6"'} placeholder="${u ? '' : 'mínimo 6 caracteres'}">
    </label>
    <label>Função
      <select name="role">
        <option value="user" ${v.role === 'user' ? 'selected' : ''}>Funcionário (confere o checklist)</option>
        <option value="admin" ${v.role === 'admin' ? 'selected' : ''}>Administrador (gerencia tudo)</option>
        <option value="supervisor" ${v.role === 'supervisor' ? 'selected' : ''}>Supervisor (cria tarefas, listas e alertas)</option>
      </select>
    </label>
    <fieldset>
      <legend>Setores que confere</legend>
      ${SECTOR_KEYS_UI.map((k) => `<label class="chk"><input type="checkbox" name="sectors" value="${k}" ${v.sectors.includes(k) ? 'checked' : ''}> ${esc(sectorLabel(k))}</label>`).join('')}
    </fieldset>
    <fieldset id="permsBox" ${v.role === 'supervisor' ? '' : 'hidden'}>
      <legend>Permissões do supervisor</legend>
      <p class="min">O administrador tem tudo. Marque o que este supervisor pode fazer.</p>
      ${PERM_OPTIONS.map(([k, label]) => `<label class="chk"><input type="checkbox" name="perms" value="${k}" ${permsAtivas.includes(k) ? 'checked' : ''}> ${esc(label)}</label>`).join('')}
    </fieldset>
    <label class="chk"><input type="checkbox" name="canBuy" ${v.canBuy ? 'checked' : ''}> Pode dar baixa nas compras (marcar “Comprado”)</label>
    ${photoFieldset(v.hasPhoto, 'funcionario', u ? u.id : '')}
    ${u ? `<label class="chk"><input type="checkbox" name="active" ${v.active ? 'checked' : ''}> Ativo (pode entrar no sistema)</label>` : ''}
  `;
}

function companyForm() {
  return `
    <label>Nome da empresa <input name="name" required maxlength="100"></label>
    <label>Código de acesso (usado no login) <input name="slug" required pattern="[a-z0-9-]{2,40}" autocapitalize="off" placeholder="ex.: caldin"></label>
    <label>CNPJ da empresa (opcional) <input name="cnpj" inputmode="numeric" maxlength="18" placeholder="00.000.000/0000-00"></label>
    <label>Usuário administrador <input name="adminUsername" required autocapitalize="off"></label>
    <label>Nome do administrador <input name="adminName" required></label>
    <label>Senha inicial do administrador (mín. 6) <input name="adminPassword" type="text" required minlength="6"></label>
    <label class="chk"><input type="checkbox" name="useTemplate" checked> Copiar o modelo padrão (Cozinha e Recepção)</label>
  `;
}

// ---------- ações (data-act) ----------
const ACT = {
  tab: (el) => goTo(el.dataset.tab),

  // Ajuda escondida: só abre quando a pessoa toca no botão discreto do topo
  help: () => {
    if (S.tab !== 'ajuda') S.helpPrevTab = S.tab;
    S.tab = 'ajuda';
    render();
  },
  helpBack: () => goTo(S.helpPrevTab || defaultTab(S.user)),

  newIntegration: () => {
    const body = `
      <label>Nome (ex.: Muse)
        <input name="name" required maxlength="60">
      </label>
      <fieldset class="chk-group">
        <legend>Áreas liberadas</legend>
        <label class="chk"><input type="checkbox" name="scopes" value="compras" checked> Compras (criar pedidos e dar baixa)</label>
        <label class="chk"><input type="checkbox" name="scopes" value="checklist"> Checklist (marcar tem ou comprar)</label>
        <label class="chk"><input type="checkbox" name="scopes" value="financeiro"> Financeiro (contas a pagar e a receber)</label>
        <label class="chk"><input type="checkbox" name="scopes" value="presenca"> Presença (só consultar quem está e quem faltou)</label>
        <label class="chk"><input type="checkbox" name="scopes" value="tarefas"> Tarefas (criar nova tarefa)</label>
        <label class="chk"><input type="checkbox" name="scopes" value="ocorrencias"> Ocorrências (registrar e consultar o livro)</label>
        <label class="chk"><input type="checkbox" name="scopes" value="utilidades"> Energia e água (consumo mensal)</label>
        <label class="chk"><input type="checkbox" name="scopes" value="precos"> Preços (mercado de concorrentes — busca de sexta)</label>
      </fieldset>
      <p class="muted">Não é possível liberar usuários, senhas, relatórios ou questionários.</p>`;
    openModal('Nova integração', body, async (fd) => {
      const r = await api('POST', '/api/integrations', { name: fd.get('name'), scopes: fd.getAll('scopes') });
      S.integrations = await api('GET', '/api/integrations');
      // Mostra a chave uma única vez, depois que este modal fechar
      setTimeout(() => openModal('Copie a chave agora', `
        <p>Esta chave não aparece de novo. Guarde-a no lugar seguro da integração.</p>
        <p><code class="keybox">${esc(r.token)}</code></p>`, async () => {}, 'Fechar'), 0);
    }, 'Criar');
  },

  revokeIntegration: async (el) => {
    if (!confirm('Revogar esta integração? Ela deixa de funcionar na hora.')) return;
    await api('DELETE', `/api/integrations/${el.dataset.id}`);
    S.integrations = await api('GET', '/api/integrations');
    toast('Integração revogada');
    render();
  },

  formNew: () => {
    openModal('Novo questionário', formFormHtml({ title: '', intro: '', questions: [] }), async (fd) => {
      await api('POST', '/api/forms', formBody(fd));
      S.forms = await api('GET', '/api/forms');
    }, 'Criar questionário');
  },

  formEdit: (el) => {
    const f = (S.forms?.forms || []).find((x) => x.id === el.dataset.id);
    if (!f) return;
    openModal('Editar questionário', formFormHtml(f, true), async (fd) => {
      await api('PUT', `/api/forms/${f.id}`, { ...formBody(fd), active: fd.has('active') });
      S.forms = await api('GET', '/api/forms');
    });
  },

  formLink: async (el) => {
    const link = formLink(el.dataset.token);
    try {
      await navigator.clipboard.writeText(link);
      toast('Link copiado. Pode colar no WhatsApp.');
    } catch {
      window.prompt('Copie o link:', link);
    }
  },

  formResponses: async (el) => {
    const d = await api('GET', `/api/forms/${el.dataset.id}/responses`);
    const f = (S.forms?.forms || []).find((x) => x.id === el.dataset.id);
    const body = d.responses.length
      ? d.responses.map((r) => `
          <article class="item">
            <div class="who">Respondido em ${fmtDateTime(r.createdAt)}</div>
            <table class="qa-table"><thead><tr><th scope="col">Informação</th><th scope="col">Resposta</th></tr></thead><tbody>
            ${r.answers.map((a) => `<tr><th scope="row">${esc(a.label)}</th><td>${esc(a.value || '—')}</td></tr>`).join('')}
            </tbody></table>
            <div class="btns"><button type="button" class="btn small" data-act="formDeleteResponse" data-id="${el.dataset.id}" data-rid="${r.id}">Excluir resposta</button></div>
          </article>`).join('')
      : '<p class="muted">Nenhuma resposta ainda.</p>';
    openModal(`Respostas: ${f ? f.title : ''}`, body, async () => {}, 'Fechar');
  },

  formDeleteResponse: async (el) => {
    if (!confirm('Excluir esta resposta? Não dá para desfazer.')) return;
    await api('DELETE', `/api/forms/${el.dataset.id}/responses/${el.dataset.rid}`);
    S.forms = await api('GET', '/api/forms');
    toast('Resposta excluída');
    el.closest('.item')?.remove();
  },

  day: async (el) => {
    S.date = shiftDate(S.date, Number(el.dataset.delta));
    await loadTab();
    render();
  },
  camDay: async (el) => {
    const d = shiftDate(S.camDate, Number(el.dataset.delta));
    S.camDate = d > todayISO() ? todayISO() : d;
    await loadTab();
    render();
  },
  camToday: async () => {
    S.camDate = todayISO();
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

  // Toca no item: abre ou fecha os detalhes (quem pediu e quando)
  purchaseToggle: (el) => {
    S.purchaseOpen = S.purchaseOpen === el.dataset.id ? null : el.dataset.id;
    render();
  },

  bought: async (el) => {
    await api('POST', `/api/purchases/${el.dataset.id}`, { bought: true });
    toast('Compra registrada');
    await loadTab();
    render();
  },

  discardPurchase: async (el) => {
    if (!confirm(el.dataset.name ? `Excluir “${el.dataset.name}” dos pendentes? Ele sai da lista sem ser comprado.` : 'Recusar este pedido? Ele sai da lista sem ser comprado.')) return;
    await api('DELETE', `/api/purchases/${el.dataset.id}`);
    toast('Pendente excluído');
    await loadTab();
    render();
  },

  undoBought: async (el) => {
    if (!confirm('Desfazer a compra? O item volta para a lista de pedidos.')) return;
    await api('POST', `/api/purchases/${el.dataset.id}`, { bought: false });
    toast('Compra desfeita');
    await loadTab();
    render();
  },

  // Modo Editar da lista de compras (v2.71.0): liga/desliga e carrega o catálogo
  purchaseEditToggle: async () => {
    S.purchaseEdit = !S.purchaseEdit;
    if (S.purchaseEdit && !S.purchaseCatalog) {
      S.purchaseCatalog = await api('GET', '/api/purchases/catalogo');
    }
    render();
  },

  purchaseNewToggle: () => {
    S.purchaseNew = !S.purchaseNew;
    render();
  },

  // Inclui um item do catálogo na lista (quantidade/observação da própria linha)
  purchaseInclude: async (el) => {
    const row = el.closest('[data-item]');
    const qty = row?.querySelector('.cat-qty')?.value ?? '';
    const note = row?.querySelector('.cat-note')?.value ?? '';
    await api('POST', '/api/purchases/incluir', { itemId: el.dataset.id, qty, note });
    toast('Item incluído na lista');
    await loadTab();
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

  stockDelta: async (el) => {
    const r = await api('POST', `/api/admin/items/${el.dataset.id}/estoque`, { delta: Number(el.dataset.delta) });
    toast(`Estoque de ${r.nome}: ${fmtQty(r.estoque)} ${r.unidade}${r.abaixoDoMinimo ? ' · abaixo do mínimo, comprar' : ''}`);
    S.items = await api('GET', '/api/admin/items');
    render();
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

  // Administrador redefine a senha de um usuário da própria empresa, sem
  // senha antiga de ninguém. Senha provisória + troca obrigatória no acesso.
  resetUserPassword: (el) => {
    const u = (S.users || []).find((x) => x.id === el.dataset.id);
    if (!u) return;
    const isSelf = u.id === S.user.id;
    openModal(
      `Redefinir senha · ${u.name}`,
      `<p class="muted">${isSelf
        ? 'Você é o administrador e já está dentro do sistema: pode trocar a sua senha sem digitar a senha antiga. Sua sessão atual continua aberta.'
        : `Você é o administrador e já está dentro do sistema: não precisa da senha antiga de <b>${esc(u.name)}</b> nem da sua. A senha abaixo é <b>provisória</b>: passe para a pessoa, ela entra com ela e o sistema obriga a criar a senha dela. As sessões abertas dela serão encerradas.`}</p>
       <label>${isSelf ? 'Nova senha (mín. 6)' : 'Senha provisória (mín. 6)'} <input name="password" type="text" required minlength="6" autocomplete="off"></label>
       <label class="check"><input type="checkbox" name="confirm" required> Confirmo que quero redefinir a senha de ${esc(u.name)} (@${esc(u.username)}) nesta empresa.</label>`,
      async (fd) => {
        const r = await api('POST', `/api/admin/users/${u.id}/reset-password`, { password: fd.get('password') });
        toast(r.self ? 'Sua senha foi trocada. Você continua dentro do sistema.' : `Senha provisória definida para ${u.name}. Passe para a pessoa: no próximo acesso ela cria a senha dela.`);
      }
    );
  },

  // Abre o WhatsApp com o número da pessoa (acrescenta 55 para celular brasileiro sem código do país)
  whatsUser: (el) => {
    const digits = String(el.dataset.phone || '').replace(/\D/g, '');
    const full = digits.length <= 11 ? `55${digits}` : digits;
    window.open(`https://wa.me/${full}`, '_blank');
  },

  // Mensagem de acesso: monta o texto pronto de como entrar no Checklist
  accessMsg: (el) => {
    const u = (S.users || []).find((x) => x.id === el.dataset.id);
    if (u) openAccessModal(u);
  },
  copyAccessMsg: async () => {
    const text = S.accessMsg?.text || '';
    try {
      await navigator.clipboard.writeText(text);
      toast('Mensagem copiada. Pode colar no WhatsApp.');
    } catch {
      const ta = document.querySelector('.access-msg');
      if (ta) {
        ta.focus();
        ta.select();
        document.execCommand('copy');
        toast('Mensagem copiada. Pode colar no WhatsApp.');
      }
    }
  },
  whatsAccessMsg: () => {
    const digits = String(S.accessMsg?.phone || '').replace(/\D/g, '');
    if (!digits) return;
    const full = digits.length <= 11 ? `55${digits}` : digits;
    window.open(`https://wa.me/${full}?text=${encodeURIComponent(S.accessMsg.text)}`, '_blank');
  },
  shareAccessMsg: async () => {
    const text = S.accessMsg?.text || '';
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Como entrar no Checklist de Compras', text });
        return;
      } catch {
        /* cancelou o compartilhamento: cai para copiar */
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      toast('Mensagem copiada. Pode colar onde quiser.');
    } catch {
      window.prompt('Copie a mensagem:', text);
    }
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
        cnpj: fd.get('cnpj') || '',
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
  companyCnpj: (el) => {
    const company = S.companies.find((c) => c.id === el.dataset.id);
    openModal(
      `CNPJ · ${company.name}`,
      `<p class="muted">CNPJ próprio desta empresa. Financeiro, boletos e relatórios dela ficam neste CNPJ.</p>
       <label>CNPJ <input name="cnpj" inputmode="numeric" maxlength="18" value="${esc(fmtCnpj(company.cnpj))}" placeholder="00.000.000/0000-00"></label>`,
      async (fd) => {
        await api('PUT', `/api/platform/companies/${company.id}`, { cnpj: fd.get('cnpj') || '' });
        S.companies = (await api('GET', '/api/platform/companies')).companies;
      }
    );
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

  forgotPassword: () => {
    S.authView = 'forgot';
    S.forgotSent = false;
    S.forgotWaStep = 'ask';
    S.forgotWa = null;
    render();
  },

  forgotWaRetry: () => {
    S.forgotWaStep = 'ask';
    render();
  },

  backToLogin: () => {
    S.authView = 'login';
    S.resetToken = null;
    S.forgotWaStep = 'ask';
    S.forgotWa = null;
    try { history.replaceState(null, '', location.pathname); } catch { /* segue sem limpar */ }
    render();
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
    unit: fd.get('unit') || 'unidade',
    category: fd.get('category') || 'mercado',
    frequency: fd.get('frequency') || 'diaria',
    monthDay: fd.get('monthDay') || null,
    days: fd.getAll('days').map(Number),
    cost: fd.get('cost') || 0,
    stockQty: fd.get('stockQty') === '' ? null : fd.get('stockQty'),
    stockMin: fd.get('stockMin') === '' ? null : fd.get('stockMin'),
    assignedUserId: fd.get('assignedUserId') || null,
  };
}

function userBody(fd) {
  return {
    ...photoPart(fd),
    username: fd.get('username'),
    name: fd.get('name'),
    address: fd.get('address') || '',
    phone: fd.get('phone') || '',
    email: fd.get('email') || '',
    shiftIn: fd.get('shiftIn') || '',
    shiftOut: fd.get('shiftOut') || '',
    password: fd.get('password') || '',
    role: fd.get('role'),
    sectors: fd.getAll('sectors'),
    perms: fd.getAll('perms'),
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
    } else if (el.dataset.groupFor) {
      // Modo Editar da lista de compras: trocar o tipo (group_name) do item
      await api('PUT', `/api/purchases/item/${el.dataset.groupFor}/grupo`, { group: el.value });
      toast('Tipo atualizado');
      S.purchaseCatalog = await api('GET', '/api/purchases/catalogo');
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
        company: fd.get('company') || '',
        username: fd.get('username'),
        password: fd.get('password'),
      });
      // Lembra a empresa neste aparelho para ela já vir selecionada na próxima entrada
      try {
        if (data.user.companySlug) localStorage.setItem('cl_company', data.user.companySlug);
      } catch {
        /* sem armazenamento: a primeira empresa da lista continua sendo o padrão */
      }
      setToken(data.token);
      S.user = data.user;
      S.sector = null;
      S.tab = defaultTab(data.user);
      if (data.user.mustChangePassword) render();
      else {
        await goTo(S.tab);
        checkNotices();
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  } else if (form.id === 'passForm') {
    e.preventDefault();
    const fd = new FormData(form);
    try {
      await api('POST', '/api/me/password', { current: fd.get('current'), new: fd.get('new') });
      const wasProvisional = !!S.user.mustChangePassword;
      S.user.mustChangePassword = false;
      toast(wasProvisional ? 'Senha criada. Bem-vindo!' : 'Senha trocada com sucesso');
      form.reset();
      if (wasProvisional) {
        S.tab = defaultTab(S.user);
        await goTo(S.tab);
        checkNotices();
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  } else if (form.id === 'companyDataForm') {
    e.preventDefault();
    const fd = new FormData(form);
    try {
      const data = await api('PUT', '/api/admin/company', { cnpj: fd.get('cnpj') || '' });
      S.user.companyCnpj = data.company.cnpj || '';
      S.user.companyCnpjFormatado = data.company.cnpjFormatado || '';
      toast(data.company.cnpj ? 'CNPJ da empresa salvo' : 'CNPJ removido');
      render();
    } catch (err) {
      toast(err.message, 'error');
    }
  } else if (form.id === 'forgotForm') {
    e.preventDefault();
    const fd = new FormData(form);
    try {
      await api('POST', '/api/forgot-password', {
        company: fd.get('company') || '',
        identifier: fd.get('identifier'),
      });
      S.forgotSent = true;
      render();
    } catch (err) {
      toast(err.message, 'error');
    }
  } else if (form.id === 'forgotWaForm') {
    e.preventDefault();
    const fd = new FormData(form);
    try {
      await api('POST', '/api/forgot-whatsapp', {
        company: fd.get('company') || '',
        identifier: fd.get('identifier'),
      });
      // Guarda empresa/identificador para o passo do código (a resposta é
      // genérica de propósito: a tela do código não confirma se a conta existe)
      S.forgotWa = { company: fd.get('company') || '', identifier: fd.get('identifier') };
      S.forgotWaStep = 'code';
      render();
    } catch (err) {
      toast(err.message, 'error');
    }
  } else if (form.id === 'forgotWaCodeForm') {
    e.preventDefault();
    const fd = new FormData(form);
    if (fd.get('new') !== fd.get('confirm')) {
      toast('As senhas não são iguais. Confira e tente de novo.', 'error');
      return;
    }
    try {
      await api('POST', '/api/reset-whatsapp', {
        company: S.forgotWa?.company || '',
        identifier: S.forgotWa?.identifier || '',
        code: fd.get('code'),
        newPassword: fd.get('new'),
      });
      S.forgotWa = null;
      S.forgotWaStep = 'ask';
      S.authView = 'login';
      render();
      toast('Senha nova salva. Entre com ela.');
    } catch (err) {
      toast(err.message, 'error');
    }
  } else if (form.id === 'resetForm') {
    e.preventDefault();
    const fd = new FormData(form);
    if (fd.get('new') !== fd.get('confirm')) {
      toast('As senhas não são iguais. Confira e tente de novo.', 'error');
      return;
    }
    try {
      await api('POST', '/api/reset-password', { token: S.resetToken, new: fd.get('new') });
      S.resetToken = null;
      S.authView = 'login';
      try { history.replaceState(null, '', location.pathname); } catch { /* segue sem limpar */ }
      render();
      toast('Senha nova salva. Entre com ela.');
    } catch (err) {
      toast(err.message, 'error');
    }
  } else if (form.id === 'emailForm') {
    e.preventDefault();
    const fd = new FormData(form);
    try {
      const data = await api('POST', '/api/me/email', { email: fd.get('email') || '', current: fd.get('current') });
      S.user.email = data.email;
      toast(data.email ? 'E-mail de recuperação salvo' : 'E-mail de recuperação removido');
      render();
    } catch (err) {
      toast(err.message, 'error');
    }
  } else if (form.id === 'purchaseNewForm') {
    // Modo Editar da lista de compras: cria o item no cadastro e já inclui na lista
    e.preventDefault();
    const fd = new FormData(form);
    try {
      await api('POST', '/api/purchases/item', {
        name: fd.get('name'), unit: fd.get('unit'), group: fd.get('group'),
        qty: fd.get('qty'), note: fd.get('note'),
      });
      S.purchaseNew = false;
      S.purchaseQuery = '';
      S.purchaseCatalog = await api('GET', '/api/purchases/catalogo');
      toast('Item criado e incluído na lista');
      await loadTab();
      render();
    } catch (err) {
      toast(err.message, 'error');
    }
  }
});

// ================= tarefas, painel, alertas, relatórios e envio do pedido =================
const MANAGER = ['admin', 'supervisor'];

// Permissões do supervisor (o administrador liga ou desliga cada uma). Administrador tem tudo; funcionário nenhuma.
function hasPerm(key, u = S.user) {
  return !!u && (u.role === 'admin' || (u.role === 'supervisor' && (u.perms || []).includes(key)));
}
const PERM_OPTIONS = [
  ['itens', 'Cadastrar e editar itens do checklist'],
  ['precos', 'Ver e alterar preços, custos e CMV das fichas'],
  ['relatorios', 'Ver e exportar relatórios'],
  ['tarefas', 'Criar e editar tarefas, ver a aba Gestão e alertas'],
  ['avisos', 'Publicar avisos'],
  ['camara', 'Câmara fria: temperaturas, lotes, contagem e manutenção'],
  ['nao_realizadas', 'Ver o relatório de tarefas não realizadas'],
  ['presenca', 'Presença da equipe e freelancers'],
];
const SUPERVISOR_DEFAULT_PERMS = ['itens', 'precos', 'relatorios', 'tarefas', 'avisos', 'camara'];
const TASK_STATUS = {
  pendente: { label: 'Pendente', cls: 'tag' },
  em_andamento: { label: 'Em andamento', cls: 'tag orange' },
  feito: { label: 'Feito', cls: 'tag green' },
  nao_realizado: { label: 'Não realizado', cls: 'tag red' },
};
const REC_LABEL = {
  daily: 'Todos os dias',
  none: 'Uma vez',
  weekly: 'Semanal',
  monthly: 'Mensal',
  period: 'Período (vários dias)',
};

function defaultTab(user) {
  if (user.role === 'superadmin') return 'platform';
  return 'hoje'; // todos abrem o próprio dia
}

Object.assign(ACTION_LABELS, {
  tarefa_criada: 'Criou tarefa',
  tarefa_editada: 'Editou tarefa',
  tarefa_desativada: 'Desativou tarefa',
  tarefa_excluida: 'Excluiu tarefa',
  tarefa_atualizada: 'Atualizou tarefa',
  pedido_enviado: 'Enviou pedido de compra',
});

// Aviso no navegador para tarefas urgentes não verificadas (aparece enquanto o app estiver aberto)
function maybeNotifyUrgent(alerts) {
  const urgent = alerts.filter((a) => a.urgent);
  if (!urgent.length || !('Notification' in window) || Notification.permission !== 'granted') return;
  const key = `cl_urgent_${todayISO()}_${urgent.length}`;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
  } catch {
    /* sem armazenamento: avisa de novo ao recarregar */
  }
  new Notification('Tarefa urgente não verificada', {
    body: urgent.map((a) => a.title).join('\n').slice(0, 200),
    tag: 'urgente',
  });
}

function findOcc(taskId, date) {
  const pool = [...(S.mine?.tasks || []), ...(S.mine?.overdue || []), ...(S.board?.tasks || [])];
  return pool.find((o) => o.taskId === taskId && o.dueDate === date);
}

function taskBtns(o) {
  const btn = (st, label, cls) =>
    `<button class="btn small ${cls} ${o.status === st ? 'on' : ''}" data-act="taskStatus" data-task="${o.taskId}" data-date="${o.dueDate}" data-status="${st}">${label}</button>`;
  return `<div class="btns">${btn('em_andamento', '▶ Em andamento', 'buy')}${btn('feito', '✓ Feito', 'ok')}${o.recurrence === 'period' ? '' : btn('nao_realizado', '✕ Não realizado', '')}</div>`;
}

function taskItem(o) {
  const st = TASK_STATUS[o.status] || TASK_STATUS.pendente;
  const badges = [
    o.urgent ? '<span class="tag red">URGENTE</span>' : '',
    `<span class="${st.cls}">${st.label}</span>`,
    o.recurrence !== 'none' ? `<span class="tag">${REC_LABEL[o.recurrence]}</span>` : '',
    o.endDate ? `<span class="tag">Até ${fmtDate(o.endDate)}</span>` : '',
    o.rescheduledFrom ? `<span class="tag">Remarcada de ${fmtDate(o.rescheduledFrom)}</span>` : '',
    o.rescheduleTo ? `<span class="tag orange">Remarcada para ${fmtDate(o.rescheduleTo)}</span>` : '',
  ].join(' ');
  const who = o.doneAt
    ? `<div class="who">${esc(o.doneBy || '')} · ${fmtDateTime(o.doneAt)}${o.note ? ` · ${esc(o.note)}` : ''}</div>`
    : o.note ? `<div class="who">${esc(o.note)}</div>` : '';
  return `
  <article class="item ${o.urgent ? 'st-urgent' : ''} ${o.status === 'feito' ? 'st-tem' : o.status === 'nao_realizado' ? 'st-comprar' : ''}">
    <div class="name">${o.status === 'feito' ? '<span class="check-ok" title="Feito">✓</span>' : ''}${esc(o.title)} ${badges}</div>
    ${o.details ? `<div class="min">${esc(o.details)}</div>` : ''}
    <div class="min">${esc(o.assignedName || sectorLabel(o.sector) || '')}</div>
    ${taskBtns(o)}
    ${who}
  </article>`;
}

// Saudação pelo horário LOCAL de quem está usando (pedido do Elvis em
// 30/12/2026: "tem que mudar para boa tarde, boa noite, depende do horário
// que a pessoa está") — usa a hora do aparelho da pessoa, não um fuso fixo.
function saudacao() {
  const h = new Date().getHours();
  if (h >= 6 && h < 12) return 'Bom dia';
  if (h >= 12 && h < 18) return 'Boa tarde';
  return 'Boa noite';
}

// Uma tarefa na tela "Meu dia": círculo grande para marcar como feita
function todoCard(o, { late = false } = {}) {
  const tags = [
    late ? `<span class="tag red">Atrasada · ${fmtDate(o.dueDate)}</span>` : '',
    o.personal ? '<span class="tag orange">Meu lembrete</span>' : '',
    o.status === 'em_andamento' ? '<span class="tag orange">Fazendo agora</span>' : '',
    o.status === 'nao_realizado' ? `<span class="tag">Remarcada${o.rescheduleTo ? ` para ${fmtDate(o.rescheduleTo)}` : ''}</span>` : '',
    o.recurrence === 'period' && o.endDate ? `<span class="tag">Até ${fmtDate(o.endDate)}</span>` : '',
  ].join(' ');
  const done = o.status === 'feito';
  return `
  <article class="todo ${done ? 'is-done' : ''} ${o.urgent ? 'is-urgent' : ''}">
    <button class="todo-check ${done ? 'on' : ''}" data-act="taskCheck" data-task="${o.taskId}" data-date="${o.dueDate}" aria-label="${done ? 'Desmarcar' : 'Marcar como feita'}">${done ? '✓' : ''}</button>
    <div class="todo-main">
      <div class="todo-title">${o.urgent ? '🚨 ' : ''}${esc(o.title)}</div>
      ${o.details ? `<div class="todo-sub">${esc(o.details)}</div>` : ''}
      ${o.sector && !o.assignedName ? `<div class="todo-sub">${esc(sectorLabel(o.sector))}</div>` : ''}
      ${tags ? `<div class="todo-meta">${tags}</div>` : ''}
      ${done ? '' : `<div class="todo-actions">
        ${o.status !== 'em_andamento' && o.recurrence !== 'period' ? `<button class="link" data-act="taskStatus" data-task="${o.taskId}" data-date="${o.dueDate}" data-status="em_andamento">▶ Estou fazendo</button>` : ''}
        ${o.personal ? `<button class="link danger-link" data-act="personalDelete" data-id="${o.taskId}">Excluir lembrete</button>` : ''}
        ${!o.personal && o.recurrence !== 'period' ? `<button class="link" data-act="taskNotDone" data-task="${o.taskId}" data-date="${o.dueDate}">Não vou conseguir</button>` : ''}
      </div>`}
    </div>
  </article>`;
}

// Atrasadas agrupadas por tarefa (ex.: "gás fechado" não marcado em 3 dias vira um cartão com 3 datas)
function lateGroups(late) {
  const map = new Map();
  for (const o of late) {
    if (!map.has(o.taskId)) map.set(o.taskId, { title: o.title, urgent: o.urgent, personal: o.personal, taskId: o.taskId, items: [] });
    map.get(o.taskId).items.push(o);
  }
  return [...map.values()].map((g) => ({ ...g, items: g.items.sort((a, b) => a.dueDate.localeCompare(b.dueDate)) }));
}

function lateCard(g) {
  return `
  <div class="late-card ${g.urgent ? 'is-urgent' : ''}">
    <div class="late-head">
      <div class="todo-title">${g.urgent ? '🚨 ' : ''}${esc(g.title)}</div>
      ${g.personal ? `<button class="link danger-link" data-act="personalDelete" data-id="${g.taskId}">Excluir</button>` : ''}
    </div>
    ${g.items.map((o) => `
      <div class="late-row">
        <span class="late-date">${fmtDate(o.dueDate)}</span>
        <button class="todo-check sm" data-act="taskCheck" data-task="${o.taskId}" data-date="${o.dueDate}" aria-label="Marcar como feita"></button>
      </div>`).join('')}
  </div>`;
}

// Mensagem do dia: incentivo e a passagem bíblica de apoio (livro, capítulo
// e versículo). O TÍTULO acompanha o horário de quem está usando (v2.76.1):
// de manhã "☀️ Bom dia", à tarde "🌤️ Boa tarde", à noite "🌙 Boa noite".
function bomDiaCard() {
  const b = S.bomDia;
  if (!b || !b.ref) return '';
  const s = saudacao();
  const emoji = s === 'Bom dia' ? '☀️' : s === 'Boa tarde' ? '🌤️' : '🌙';
  return `
  <section class="bom-dia">
    <div class="bom-dia-title">${emoji} ${s}</div>
    <p class="bom-dia-msg">${esc(b.mensagem)}</p>
    <blockquote class="bom-dia-verse">“${esc(b.texto)}”</blockquote>
    <div class="bom-dia-ref">📖 ${esc(b.ref)}</div>
  </section>`;
}

function viewHoje() {
  const d = S.mine;
  if (!d) return '<p class="muted pad">Carregando seu dia…</p>';
  const msgs = S.msgs || [];
  const late = d.overdue || [];
  const all = d.tasks || [];
  const pending = all.filter((o) => o.status !== 'feito' && o.status !== 'nao_realizado');
  const finished = all.filter((o) => o.status === 'feito' || o.status === 'nao_realizado');
  const feitas = all.filter((o) => o.status === 'feito').length;
  const pct = all.length ? Math.round((feitas / all.length) * 100) : 0;
  return `
  <section class="hello">
    <div class="hello-top">
      <div>
        <div class="hello-hi">${saudacao()}, ${esc((S.user.name || '').split(' ')[0])}!</div>
        <div class="hello-date">${fmtDate(d.date)}</div>
      </div>
      <button class="btn primary small" data-act="personalNew">+ Lembrete</button>
    </div>
    <div class="hello-progress">
      <div class="hello-bar"><div style="width:${pct}%"></div></div>
      <div class="hello-count">${feitas} de ${all.length} ${all.length === 1 ? 'feita' : 'feitas'} hoje</div>
    </div>
  </section>

  ${bomDiaCard()}
  ${msgs.map((m) => `
    <section class="notice-day">
      <div class="notice-day-title">📢 Recado do dia</div>
      <div class="notice-day-text">${esc(m.text)}</div>
      ${m.endDate !== m.startDate ? `<div class="notice-day-foot">Vale até ${fmtDate(m.endDate)}</div>` : ''}
    </section>`).join('')}

  <section class="group">
    <h3>Para fazer hoje <span>${pending.length}</span></h3>
    ${pending.length
      ? pending.map((o) => todoCard(o)).join('')
      : `<div class="card pad center cheer">${all.length ? 'Tudo feito por hoje! 🎉' : 'Nenhuma tarefa para hoje. Aproveite para organizar o dia. 🙂'}</div>`}
  </section>

  ${late.length ? `<details class="group late-box" ${late.length <= 3 ? 'open' : ''}>
    <summary>Atrasadas e pendentes <span>${late.length}</span></summary>
    <p class="muted">Não foram marcadas nos dias anteriores. Marque aqui quando fizer.</p>
    ${lateGroups(late).map(lateCard).join('')}
  </details>` : ''}

  ${finished.length ? `<details class="group done-box">
    <summary>Concluídas hoje <span>${finished.length}</span></summary>
    ${finished.map((o) => todoCard(o)).join('')}
  </details>` : ''}
  `;
}

function alertCard(x) {
  const late = x.kind === 'nao_verificado';
  return `
  <article class="alert ${late ? 'red' : 'orange'}">
    <div class="name">${x.urgent ? '🚨 ' : ''}${esc(x.title)}</div>
    <div class="min">${esc(x.assignedName || sectorLabel(x.sector) || '')} · data ${fmtDate(x.dueDate)}</div>
    <div class="alert-msg">${late
      ? 'NÃO VERIFICADO: a data passou sem ser feito'
      : `NÃO REALIZADO${x.rescheduleTo ? ` · remarcado para ${fmtDate(x.rescheduleTo)}` : ''}`}${x.note ? ` · ${esc(x.note)}` : ''}</div>
  </article>`;
}

function boardRow(o) {
  const st = TASK_STATUS[o.status] || TASK_STATUS.pendente;
  const done = o.status === 'feito';
  return `
  <div class="row board-row ${done ? 'is-done' : ''}">
    <div class="board-main">
      <div class="name">${done ? '<span class="check-ok" title="Feito">✓</span>' : '<span class="check-empty"></span>'}${o.urgent ? '🚨 ' : ''}${esc(o.title)} <span class="${st.cls}">${st.label}</span></div>
      <div class="min">${esc(o.assignedName || sectorLabel(o.sector) || '')}${o.doneAt ? ` · ${esc(o.doneBy || '')} em ${fmtDateTime(o.doneAt)}` : ''}${o.rescheduleTo ? ` · remarcada para ${fmtDate(o.rescheduleTo)}` : ''}</div>
      ${taskBtns(o)}
    </div>
  </div>`;
}

function taskAdminRow(t) {
  return `
  <div class="row ${t.active ? '' : 'off'}" data-act="editTask" data-id="${t.id}">
    <div>
      <div class="name">${t.urgent ? '🚨 ' : ''}${esc(t.title)} ${t.active ? '' : '<span class="tag red">inativa</span>'}</div>
      <div class="min">${esc(t.assignedName || sectorLabel(t.sector) || '—')} · ${REC_LABEL[t.recurrence]} · a partir de ${fmtDate(t.startDate)}${t.endDate ? ` até ${fmtDate(t.endDate)}` : ''}</div>
    </div>
  </div>`;
}

// Recados do dia (administrador): aparecem em "Meu dia" de todos, entre as datas escolhidas
function msgsBlock() {
  const list = S.adminMsgs || [];
  const hoje = todayISO();
  return `
  <section class="group">
    <div class="row-between"><h3>Recados do dia</h3><button class="btn primary small" data-act="msgNew">+ Novo recado</button></div>
    <p class="muted">Aparecem na tela "Meu dia" de todos, só nas datas escolhidas.</p>
    ${list.length ? list.map((m) => `
      <div class="row">
        <div style="min-width:0">
          <div class="name">${esc(m.text)}</div>
          <div class="min">${m.endDate < hoje ? 'encerrado · ' : m.startDate <= hoje && m.endDate >= hoje ? '<b>valendo hoje</b> · ' : ''}${fmtDate(m.startDate)}${m.endDate !== m.startDate ? ` até ${fmtDate(m.endDate)}` : ''}</div>
        </div>
        <button class="btn small danger" data-act="msgDel" data-id="${m.id}">Excluir</button>
      </div>`).join('') : '<p class="muted">Nenhum recado cadastrado.</p>'}
  </section>`;
}

function viewPainel() {
  const a = S.alerts;
  const b = S.board;
  if (!a || !b) return '<p class="muted pad">Carregando painel…</p>';
  const late = a.alerts.filter((x) => x.kind === 'nao_verificado');
  const notDone = a.alerts.filter((x) => x.kind === 'nao_realizado');
  const canNotify = 'Notification' in window && Notification.permission === 'default';
  const isAdmin = S.user.role === 'admin';
  return `
  <div class="row-between pad-top cabecalho-tela">
    <h2>Gestão</h2>
    ${canNotify ? '<button class="btn small" data-act="enableNotify">🔔 Avisos urgentes</button>' : ''}
  </div>
  <div class="quick-actions">
    <button class="btn primary" data-act="newTask">＋ Nova tarefa</button>
    ${isAdmin ? '<button class="btn" data-act="msgNew">📢 Novo recado</button>' : ''}
  </div>

  ${isAdmin ? msgsBlock() : ''}

  <section class="group">
    <div class="row-between">
      <h3>Tarefas cadastradas <span>${(S.taskList || []).length}</span></h3>
    </div>
    ${groupSeg('taskView', [['pessoa', 'Por funcionário'], ['lista', 'Lista geral']])}
    <p class="muted">Toque em uma tarefa para editar ou excluir. Tarefas inativas não aparecem para os funcionários.</p>
    ${S.taskList
      ? (S.sub.taskView === 'lista'
        ? (S.taskList.map(taskAdminRow).join('') || '<p class="muted">Nenhuma tarefa cadastrada.</p>')
        : (taskGroups(S.taskList).map(taskGroupCard).join('') || '<p class="muted">Nenhuma tarefa cadastrada.</p>'))
      : ''}
  </section>

  ${a.alerts.length
    ? `<section class="group"><h3 class="danger-title">⚠ Não verificado <span>${late.length}</span></h3>
         ${late.map(alertCard).join('') || '<p class="muted">Nenhuma tarefa atrasada. ✔</p>'}
       </section>
       <section class="group"><h3>Não realizado <span>${notDone.length}</span></h3>
         ${notDone.map(alertCard).join('') || '<p class="muted">Nada remarcado.</p>'}
       </section>`
    : '<div class="card pad center">Nenhuma tarefa atrasada. ✔</div>'}
  <section class="group"><h3>Hoje <span>${b.tasks.length}</span></h3>
    ${b.tasks.map(boardRow).join('') || '<p class="muted">Sem tarefas hoje.</p>'}
  </section>
  ${avisosBlock()}`;
}

// Tarefas cadastradas agrupadas por funcionário (tarefas sem pessoa ficam por setor)
function taskGroups(list) {
  const map = new Map();
  for (const t of list) {
    const key = t.assignedUserId ? `u|${t.assignedUserId}` : `s|${t.sector || ''}`;
    if (!map.has(key)) {
      map.set(key, {
        userId: t.assignedUserId || null,
        sector: t.assignedUserId ? null : t.sector || null,
        label: t.assignedUserId ? t.assignedName || 'Funcionário' : sectorLabel(t.sector || '') || 'Sem setor',
        tasks: [],
      });
    }
    map.get(key).tasks.push(t);
  }
  return [...map.values()].sort((a, b) => (a.userId ? 0 : 1) - (b.userId ? 0 : 1) || a.label.localeCompare(b.label));
}

function taskGroupCard(g) {
  const ativas = g.tasks.filter((t) => t.active).length;
  return `
  <div class="card pad task-group">
    <div class="row-between">
      <div style="min-width:0">
        <div class="name">${g.userId ? '👤' : '🏷️'} ${esc(g.label)}</div>
        <div class="min">${ativas} tarefa(s) ativa(s)${g.tasks.length > ativas ? ` · ${g.tasks.length - ativas} inativa(s)` : ''}</div>
      </div>
      <button class="btn small primary" data-act="newTaskFor" data-user="${esc(g.userId || '')}" data-sector="${esc(g.sector || '')}">+ Tarefa</button>
    </div>
    <div class="task-list">${g.tasks.map(taskAdminRow).join('')}</div>
  </div>`;
}

function taskForm(t, pre) {
  const v = t || { title: '', details: '', assignedUserId: '', sector: '', startDate: todayISO(), recurrence: 'none', urgent: false, active: true, ...(pre || {}) };
  const people = (S.users || []).filter((u) => u.active);
  const types = S.taskTypes || [];
  const inList = types.some((x) => x.title === v.title);
  return `
    <label>Tarefa
      <select name="typeTitle">
        ${types.map((t) => `<option value="${esc(t.title)}" ${inList && t.title === v.title ? 'selected' : ''}>${esc(t.title)}</option>`).join('')}
        <option value="__nova__" ${!types.length || (!inList && v.title) ? 'selected' : ''}>➕ Nova tarefa (digitar abaixo)</option>
      </select>
    </label>
    <label id="newTitleWrap" ${!types.length || (!inList && v.title) ? '' : 'style="display:none"'}>Nome da nova tarefa
      <input name="newTitle" maxlength="150" value="${inList ? '' : esc(v.title)}" placeholder="ex.: Conferir validade dos extintores">
    </label>
    <label>Detalhes (opcional)
      <input name="details" maxlength="500" value="${esc(v.details)}">
    </label>
    <label>Funcionário responsável
      <select name="assignedUserId">
        <option value="">— nenhum (vale para o setor abaixo)</option>
        ${people.map((u) => `<option value="${esc(u.id)}" ${u.id === v.assignedUserId ? 'selected' : ''}>👤 ${esc(u.name)}</option>`).join('')}
      </select>
    </label>
    <label>Setor (usado se não houver funcionário)
      <select name="sector">
        <option value="">—</option>
        ${SECTOR_KEYS_UI.map((k) => `<option value="${k}" ${k === v.sector ? 'selected' : ''}>${esc(sectorLabel(k))}</option>`).join('')}
      </select>
    </label>
    <label>Data de início
      <input name="startDate" type="date" required value="${esc(v.startDate)}">
    </label>
    <label>Até quando (data final, só para tarefa por período)
      <input name="endDate" type="date" value="${esc(v.endDate || '')}">
    </label>
    <label>Repetição
      <select name="recurrence">
        ${Object.entries(REC_LABEL).map(([k, l]) => `<option value="${k}" ${k === v.recurrence ? 'selected' : ''}>${l}</option>`).join('')}
      </select>
    </label>
    <label class="chk"><input type="checkbox" name="urgent" ${v.urgent ? 'checked' : ''}> Urgente (fica em destaque e gera aviso)</label>
    ${t ? `<label class="chk"><input type="checkbox" name="active" ${v.active ? 'checked' : ''}> Ativa</label>` : ''}
    ${t ? `<button type="button" class="btn danger block" data-act="deleteTask" data-id="${t.id}">🗑 Excluir tarefa</button>` : ''}
  `;
}

function taskBody(fd) {
  const pick = fd.get('typeTitle');
  return {
    title: pick && pick !== '__nova__' ? pick : fd.get('newTitle'),
    endDate: fd.get('endDate') || null,
    details: fd.get('details') || '',
    assignedUserId: fd.get('assignedUserId') || null,
    sector: fd.get('sector') || null,
    startDate: fd.get('startDate'),
    recurrence: fd.get('recurrence'),
    urgent: fd.has('urgent'),
  };
}

function openNotDone(taskId, date) {
  const next = shiftDate(date, 1);
  openModal(
    'Não realizada',
    `<p class="muted">Quando a tarefa será feita?</p>
     <label>Nova data
       <input name="newDate" type="date" required min="${next}" value="${next}">
     </label>
     <label>Motivo (opcional)
       <input name="note" maxlength="300" placeholder="ex.: falta de material">
     </label>`,
    async (fd) => {
      await api('PUT', `/api/tasks/${taskId}/occurrence`, {
        date,
        status: 'nao_realizado',
        newDate: fd.get('newDate'),
        note: fd.get('note') || '',
      });
      await loadTab();
    }
  );
}

function viewReports() {
  const range = S.reportRange;
  const form = `
  <form id="reportForm" class="card pad form pad-top">
    <div class="rel-cabecalho bleed"><h2>Relatórios</h2><span class="rel-empresa">${esc(S.user.companyName || '')} · ${esc(companyCnpjText(S.user))}</span></div>
    <div class="rel-datas">
      <label>De <input name="from" type="date" required value="${esc(range.from)}"></label>
      <label>Até <input name="to" type="date" required value="${esc(range.to)}"></label>
    </div>
    <button class="btn primary block" type="submit">Gerar relatório</button>
  </form>`;
  const r = S.reports;
  if (!r) return `${form}<p class="muted pad">Carregando…</p>`;
  const tr = S.taskRange;
  const tasks = S.taskReport ? S.taskReport.tasks : [];
  const list = (rows, fn, empty) =>
    rows.length ? `<div class="card list">${rows.map(fn).join('')}</div>` : `<div class="card pad muted">${empty}</div>`;
  return `${form}
  <section class="group"><h3>Produtos pedidos para comprar <span>${r.requested.length}</span></h3>
    ${list(r.requested, (x) => `<div class="log"><b>${esc(x.name)}</b>
      ${x.bought ? '<span class="tag green">comprado</span>' : x.sentAt ? '<span class="tag orange">enviado</span>' : '<span class="tag">aguardando</span>'}
      <div class="min">${esc(x.qty || '')}${x.note ? ` · ${esc(x.note)}` : ''}</div>
      <div class="when">${fmtDate(x.date)} · pedido por ${esc(x.requestedBy || '—')}</div></div>`, 'Nenhum pedido no período.')}
  </section>
  <section class="group"><h3>Itens comprados <span>${r.bought.length}</span></h3>
    ${list(r.bought, (x) => `<div class="log"><b>${esc(x.name)}</b>${x.qty ? ` · ${esc(x.qty)}` : ''}
      <div class="when">comprado em ${fmtDateTime(x.boughtAt)} por ${esc(x.boughtBy || '—')}</div></div>`, 'Nenhuma compra no período.')}
  </section>
  <form id="taskReportForm" class="card pad form">
    <h3>Tarefas do período</h3>
    <div class="rel-datas">
      <label>De <input name="from" type="date" required value="${esc(tr.from)}"></label>
      <label>Até <input name="to" type="date" required value="${esc(tr.to)}"></label>
    </div>
    <label>Mostrar
      <select name="filter">
        <option value="todas" ${tr.filter === 'todas' ? 'selected' : ''}>Todas</option>
        <option value="feitas" ${tr.filter === 'feitas' ? 'selected' : ''}>Feitas</option>
        <option value="pendentes" ${tr.filter === 'pendentes' ? 'selected' : ''}>Pendentes (não feitas)</option>
      </select>
    </label>
    <button class="btn primary block" type="submit">Filtrar tarefas</button>
  </form>
  <section class="group"><h3>${{ todas: 'Tarefas', feitas: 'Tarefas feitas', pendentes: 'Tarefas pendentes' }[tr.filter]} <span>${tasks.length}</span></h3>
    ${list(tasks, (o) => {
      const st = TASK_STATUS[o.status] || TASK_STATUS.pendente;
      const feita = o.status === 'feito';
      return `<div class="log"><b>${esc(o.title)}</b> <span class="${feita ? 'tag green' : st.cls}">${feita ? 'feito' : st.label}</span>
        <div class="when">data ${fmtDate(o.date)} · ${esc(o.assignedName || sectorLabel(o.sector) || '—')}${feita ? ` · ${esc(o.doneBy || '—')} · ${fmtDateTime(o.doneAt)}` : ''}${o.rescheduleTo ? ` · remarcada para ${fmtDate(o.rescheduleTo)}` : ''}</div></div>`;
    }, tr.filter === 'pendentes' ? 'Nenhuma tarefa pendente no período. 🎉' : 'Nenhuma tarefa no período.')}
  </section>
  ${r.tasks.notDone ? `<section class="group"><h3>Tarefas não feitas <span>${r.tasks.notDone.length}</span></h3>
    ${list(r.tasks.notDone, (o) => {
      const st = TASK_STATUS[o.status] || TASK_STATUS.pendente;
      return `<div class="log"><b>${esc(o.title)}</b> <span class="${st.cls}">${st.label}</span>
        <div class="when">data ${fmtDate(o.dueDate)} · ${esc(o.assignedName || sectorLabel(o.sector) || '—')}${o.rescheduleTo ? ` · remarcada para ${fmtDate(o.rescheduleTo)}` : ''}</div></div>`;
    }, 'Nenhuma tarefa atrasada no período.')}
  </section>` : ''}`;
}

function viewSobre() {
  const a = S.about;
  if (!a) return '<p class="muted pad">Carregando…</p>';
  return `
  <div class="pad-top">
    <div class="cabecalho-tela"><h2>Sobre</h2></div>
    <div class="card pad">
      <div><b>Checklist de Compras</b></div>
      <div class="muted">Versão <b>${esc(a.version)}</b></div>
      <div class="muted">Histórico de alterações, da mais recente para a mais antiga</div>
    </div>
  </div>
  ${a.changelog.map((r) => `
    <section class="group">
      <h3>Versão ${esc(r.version)} <span>${fmtDate(r.date)} às ${esc(r.time)}</span></h3>
      <div class="card pad">
        <ul class="changes">${r.changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
      </div>
    </section>`).join('')}
  `;
}

Object.assign(VIEWS, { hoje: viewHoje, painel: viewPainel, reports: viewReports, sobre: viewSobre });

Object.assign(ACT, {
  taskStatus: async (el) => {
    const { task: taskId, date, status } = el.dataset;
    if (status === 'nao_realizado') return openNotDone(taskId, date);
    const o = findOcc(taskId, date);
    const next = o && o.status === status ? 'pendente' : status; // clicar de novo desmarca
    await api('PUT', `/api/tasks/${taskId}/occurrence`, { date, status: next });
    await loadTab();
    render();
  },

  // Marcar como feita (toque de novo para desmarcar)
  taskCheck: async (el) => {
    const { task: taskId, date } = el.dataset;
    const o = findOcc(taskId, date);
    const done = o && o.status === 'feito';
    await api('PUT', `/api/tasks/${taskId}/occurrence`, { date, status: done ? 'pendente' : 'feito' });
    await loadTab();
    render();
  },

  taskNotDone: (el) => openNotDone(el.dataset.task, el.dataset.date),

  personalNew: () => {
    openModal(
      'Novo lembrete',
      `<label>O que precisa ser feito
         <input name="title" required maxlength="150" placeholder="ex.: Comprar embalagem">
       </label>
       <label>Dia em que quer ser lembrado
         <input name="date" type="date" required value="${todayISO()}">
       </label>
       <label>Detalhes (opcional)
         <input name="details" maxlength="500">
       </label>`,
      async (fd) => {
        await api('POST', '/api/tasks/personal', { title: fd.get('title'), date: fd.get('date'), details: fd.get('details') || '' });
        await loadTab();
        render();
      }
    );
  },

  personalDelete: async (el) => {
    if (!confirm('Excluir este lembrete?')) return;
    await api('DELETE', `/api/tasks/personal/${el.dataset.id}`);
    await loadTab();
    render();
  },

  msgNew: () => {
    const hoje = todayISO();
    openModal(
      'Novo recado do dia',
      `<label>Recado
         <textarea name="text" required maxlength="500" placeholder="ex.: Semana de muito movimento, capricho na limpeza!"></textarea>
       </label>
       <label>Mostrar a partir de
         <input name="startDate" type="date" required value="${hoje}">
       </label>
       <label>Até
         <input name="endDate" type="date" required value="${shiftDate(hoje, 6)}">
       </label>
       <p class="muted">Para um só dia, use a mesma data nos dois campos. Para uma semana, deixe 6 dias depois.</p>`,
      async (fd) => {
        await api('POST', '/api/admin/messages', { text: fd.get('text'), startDate: fd.get('startDate'), endDate: fd.get('endDate') });
        await loadTab();
        render();
      }
    );
  },

  msgDel: async (el) => {
    if (!confirm('Excluir este recado?')) return;
    await api('DELETE', `/api/admin/messages/${el.dataset.id}`);
    await loadTab();
    render();
  },

  sendOrder: async () => {
    const list = S.purchases?.purchases || [];
    if (!list.length) return toast('Não há itens para enviar', 'error');
    if (!confirm(`Enviar a lista com ${list.length} item(ns) pelo WhatsApp?`)) return;
    // Abre o WhatsApp direto no clique (evita bloqueio de pop-up) e depois registra o envio
    window.open(`https://wa.me/?text=${encodeURIComponent(purchaseText())}`, '_blank');
    await api('POST', '/api/purchases/send', {});
    S.purchases = await api('GET', '/api/purchases');
    toast('Pedido enviado');
    render();
  },

  taskView: (el) => {
    S.sub.taskView = el.dataset.key;
    render();
  },

  // Nova tarefa já com o funcionário (ou o setor) do grupo escolhido
  newTaskFor: (el) => {
    const pre = { assignedUserId: el.dataset.user || '', sector: el.dataset.sector || '' };
    openModal('Nova tarefa', taskForm(null, pre), async (fd) => {
      await api('POST', '/api/admin/tasks', taskBody(fd));
      await loadTab();
      render();
    });
  },

  newTask: () => {
    openModal('Nova tarefa', taskForm(null), async (fd) => {
      await api('POST', '/api/admin/tasks', taskBody(fd));
      await loadTab();
    });
  },
  editTask: (el) => {
    const t = S.taskList.find((x) => x.id === el.dataset.id);
    openModal('Editar tarefa', taskForm(t), async (fd) => {
      await api('PUT', `/api/admin/tasks/${t.id}`, { ...taskBody(fd), active: fd.has('active') });
      await loadTab();
    });
  },

  // Revisão da solicitação: o funcionário confere o que marcou e confirma. Só então vai ao supervisor.
  reviewRequest: async () => {
    const { drafts } = await api('GET', '/api/requests/draft');
    if (!drafts.length) return toast('Nada marcado para confirmar. Marque "Comprar" no checklist primeiro.', 'error');
    const body = `
      <p class="muted">Confira a lista. Para tirar algum item, desmarque-o no checklist. Ao confirmar, a lista vai para o supervisor.</p>
      <div class="card list">
        ${drafts.map((d) => `<div class="log"><b>${esc(d.name)}</b> <span class="tag">${esc(sectorLabel(d.sector))}</span>
          <div class="min">${esc(d.qty || 'sem quantidade')}${d.note ? ` · ${esc(d.note)}` : ''}</div>
          <div class="when">checklist de ${fmtDate(d.date)}</div></div>`).join('')}
      </div>`;
    openModal(
      `Confirmar solicitação (${drafts.length})`,
      body,
      async () => {
        await api('POST', '/api/requests/confirm', {});
        await loadTab();
      },
      'Confirmar solicitação'
    );
  },

  deleteItem: async (el) => {
    if (!confirm('Excluir este item? O histórico de compras dele também será apagado. Não dá para desfazer. (Se preferir, desmarque "Ativo" para só tirar do checklist.)')) return;
    await api('DELETE', `/api/admin/items/${el.dataset.id}`);
    closeModal();
    toast('Item excluído');
    S.items = await api('GET', '/api/admin/items');
    render();
  },

  deleteTask: async (el) => {
    if (!confirm('Excluir esta tarefa? Todo o histórico dela (feitos, não realizados e remarcações) será apagado. Não dá para desfazer.')) return;
    await api('DELETE', `/api/admin/tasks/${el.dataset.id}`);
    closeModal();
    toast('Tarefa excluída');
    await loadTab();
    render();
  },

  enableNotify: async () => {
    if (!('Notification' in window)) return toast('Este navegador não suporta avisos', 'error');
    await Notification.requestPermission();
    render();
  },
});

// Campo de nome só aparece quando a pessoa escolhe "Nova tarefa" no menu
document.addEventListener('change', (e) => {
  if (e.target.name !== 'typeTitle') return;
  const wrap = document.getElementById('newTitleWrap');
  if (wrap) wrap.style.display = e.target.value === '__nova__' ? '' : 'none';
});

document.addEventListener('submit', async (e) => {
  if (e.target.id === 'taskReportForm') {
    e.preventDefault();
    const fd = new FormData(e.target);
    S.taskRange = { from: fd.get('from'), to: fd.get('to'), filter: fd.get('filter') || 'todas' };
    try {
      S.taskReport = await api('GET', `/api/reports/tarefas?from=${S.taskRange.from}&to=${S.taskRange.to}&filter=${S.taskRange.filter}`);
      render();
    } catch (err) {
      toast(err.message, 'error');
    }
    return;
  }
  if (e.target.id !== 'reportForm') return;
  e.preventDefault();
  const fd = new FormData(e.target);
  S.reportRange = { from: fd.get('from'), to: fd.get('to') };
  try {
    await loadTab();
    render();
  } catch (err) {
    toast(err.message, 'error');
  }
});

// ---------- tela de entrada: lista de empresas ----------
// A empresa da loja vem selecionada por padrão: a última usada neste aparelho ou,
// sem registro, a primeira da lista. "Administrador da plataforma" nunca é o padrão
// quando existe empresa cadastrada — ele fica só como opção no fim da lista.
function savedCompany() {
  try {
    return localStorage.getItem('cl_company') || '';
  } catch {
    return '';
  }
}

function companyField() {
  const list = S.loginCompanies || [];
  const saved = savedCompany();
  const chosen = list.some((c) => c.slug === saved) ? saved : list[0]?.slug || '';
  const opts = list
    .map((c) => `<option value="${esc(c.slug)}" ${c.slug === chosen ? 'selected' : ''}>${esc(c.name)}</option>`)
    .join('');
  return `
    <label>Empresa
      <select name="company">
        ${opts}
        <option value="" ${list.length ? '' : 'selected'}>Administrador da plataforma</option>
      </select>
    </label>`;
}

async function loadLoginCompanies() {
  // Se a lista falhar ao carregar (servidor acordando, deploy em andamento), tenta
  // de novo em vez de deixar a tela só com "Administrador da plataforma".
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const data = await api('GET', '/api/companies');
      S.loginCompanies = data.companies;
      S.version = data.version;
      S.passwordRecovery = data.passwordRecovery === true;
      S.whatsappRecovery = data.whatsappRecovery === true;
      return;
    } catch {
      if (attempt < 4) await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
  }
  S.loginCompanies = [];
}

// ---------- retorno das compras para o setor que pediu ----------
function feedbackText(f) {
  const lines = [`Retorno das compras (últimos ${f.days} dias)`, ''];
  lines.push('*Comprados*');
  for (const x of f.bought) lines.push(`- ${x.name}${x.qty ? ` (${x.qty})` : ''} · comprado ${fmtDate(x.boughtAt?.slice(0, 10) || x.date)}`);
  if (!f.bought.length) lines.push('- nada ainda');
  lines.push('', '*Pendentes*');
  for (const x of f.pending) lines.push(`- ${x.name}${x.qty ? ` (${x.qty})` : ''} · pedido em ${fmtDate(x.date)}`);
  if (!f.pending.length) lines.push('- nenhum');
  return lines.join('\n');
}

function feedbackBlock() {
  const f = S.feedback;
  if (!f || (!f.bought.length && !f.pending.length)) return '';
  const row = (x, tag) => `
    <div class="row">
      <div>
        <div class="name">${esc(x.name)} <span class="${tag.cls}">${tag.label}</span></div>
        <div class="min">${esc(x.qty || '')}${x.note ? ` · ${esc(x.note)}` : ''}</div>
        <div class="when">${x.boughtAt
          ? `comprado em ${fmtDateTime(x.boughtAt)} por ${esc(x.boughtBy || '—')}`
          : `pedido em ${fmtDate(x.date)} · ainda não comprado`}</div>
      </div>
      ${!x.boughtAt && x.checkId && S.user.canBuy ? `<div class="btns">
        <button class="btn ok small" data-act="bought" data-id="${x.checkId}">✓ Comprei</button>
        <button class="btn danger small" data-act="discardPurchase" data-id="${x.checkId}" data-name="${esc(x.name)}">Excluir</button>
      </div>` : ''}
    </div>`;
  return `
  <section class="group">
    <div class="row-between">
      <h3>Retorno das compras <span>últimos ${f.days} dias</span></h3>
      <button class="btn small" data-act="shareFeedback">📤 WhatsApp</button>
    </div>
    <p class="muted">O que já foi comprado e o que ficou pendente. Quem pode dar baixa marca “Comprei” no pendente já comprado ou “Excluir” no que não precisa mais.</p>
    ${f.bought.length ? `<h3>Comprados <span>${f.bought.length}</span></h3>${f.bought.map((x) => row(x, { cls: 'tag green', label: 'comprado' })).join('')}` : ''}
    ${f.pending.length ? `<h3 class="danger-title">Pendentes <span>${f.pending.length}</span></h3>${f.pending.map((x) => row(x, { cls: 'tag orange', label: 'pendente' })).join('')}` : ''}
  </section>`;
}

Object.assign(ACT, {
  shareFeedback: () => {
    if (!S.feedback) return;
    window.open(`https://wa.me/?text=${encodeURIComponent(feedbackText(S.feedback))}`, '_blank');
  },
});

// ================= fichas técnicas =================
const ING_STATUS = {
  tem: { label: '✓ tem', cls: 'tag green' },
  comprar: { label: '🛒 comprar', cls: 'tag orange' },
  enviado: { label: 'pedido enviado', cls: 'tag' },
  comprado: { label: 'comprado ✔', cls: 'tag green' },
};

Object.assign(ACTION_LABELS, {
  ficha_criada: 'Criou ficha técnica',
  ficha_editada: 'Editou ficha técnica',
  ficha_excluida: 'Excluiu ficha técnica',
  ficha_produzir: 'Mandou produzir (ficha técnica)',
  ficha_guiado: 'Abasteceu ficha (guiado 5 principais)',
  embalagem_custo: 'Informou custo de embalagem',
  embalagem_teto: 'Definiu teto semanal de embalagem',
  embalagem_contagem: 'Contou embalagem (contagem física)',
  producao_montada: 'Montou a produção planejada',
  producao_excluida: 'Excluiu a produção planejada',
  producao_acoes: 'Gerou tarefas/compras das faltas da produção',
});

function fichaSeg() {
  const opts = [['fichas', 'Fichas técnicas'], ['guiado', 'Abastecer 5 principais'], ['painel', 'Resultado e preços'], ['producao', 'Produção de amanhã']];
  return `<div class="seg">${opts.map(([k, l]) =>
    `<button class="${S.fichaView === k ? 'on' : ''}" data-act="fichaView" data-key="${k}">${l}</button>`).join('')}</div>`;
}

// Resultado e preços por canal, lado a lado: preço de venda, custo, CMV atual,
// preço ideal na meta e margem — WhatsApp (direto) x iFood (líquido do desconto).
// Compra nova de insumo recalcula tudo na hora; estimativa de mercado fica laranja;
// ficha sem custo confiável mostra — e o que falta, sem número inventado.
function refProvisoriaHtml(ref) {
  if (!ref) return '';
  const faixa = ref.menor != null && ref.maior != null
    ? ` · faixa ${money(ref.menor)}–${money(ref.maior)}` : '';
  const n = ref.n != null ? ` · n=${ref.n}` : '';
  const data = ref.observadoEm ? ` · ${fmtDate(ref.observadoEm)}` : '';
  return `<span class="estimativa">${money(ref.preco)}</span><br><span class="tag estimativa">provisório — média/referência de mercado, confirmar preço nosso</span><br><span class="min">${esc(ref.fonte || '')}${n}${faixa}${data}</span>`;
}
function seloProvisorio(p) {
  if (!p) return '';
  return `${p.receitaEstimada ? ' <span class="tag estimativa">receita estimada — provisória</span>' : ''}${p.temEstimativa ? ' <span class="tag estimativa">custo estimado</span>' : ''}`;
}
function cmvComparativo(p) {
  const w = p.canais && p.canais.whatsapp;
  const i = p.canais && p.canais.ifood;
  if (!w && !i) return '';
  const est = (v) => (p.temEstimativa ? `<span class="estimativa">${v}</span>` : v);
  const pct = (v) => (v == null ? '—' : v.toFixed(1).replace('.', ',') + '%');
  const val = (v) => (v == null ? '—' : money(v));
  const cmvCel = (c) => {
    if (!c || c.cmvPct == null) return '—';
    const cls = c.situacao === 'bom' ? 'green' : c.situacao === 'atenção' ? 'orange' : c.situacao === 'alto' ? 'red' : '';
    return `<span class="tag ${cls}${p.temEstimativa ? ' estimativa' : ''}">${pct(c.cmvPct)}${c.cmvProvisorio ? ' provisório' : ''}</span>`;
  };
  const difCel = (c) => {
    if (!c || c.diferencaParaIdeal == null) return '—';
    return c.diferencaParaIdeal >= 0
      ? `<span class="min">folga ${money(c.diferencaParaIdeal)}</span>`
      : `<span class="min">falta subir ${money(-c.diferencaParaIdeal)}</span>`;
  };
  const linha = (rotulo, fw, fi) =>
    `<div class="cmv-rotulo">${rotulo}</div><div>${fw(w)}</div><div>${fi(i)}</div>`;
  const meta = String(p.cmvTarget || 30).replace('.', ',');
  return `<div class="cmv-table">
    <div class="cmv-head">Resultado por ${p.industrializado ? 'unidade' : 'pote'}</div><div class="cmv-head">WhatsApp</div>
    <div class="cmv-head">iFood${i && !i.descontoConfirmado ? ' <span class="tag orange">hipótese</span>' : ''}</div>
    ${linha('Preço de venda', (c) => (c && c.precoReferenciaProvisorio ? refProvisoriaHtml(c.precoReferenciaProvisorio) : c && c.preco ? money(c.preco) : '—'), (c) => (c && c.precoReferenciaProvisorio ? refProvisoriaHtml(c.precoReferenciaProvisorio) : c && c.preco ? money(c.preco) : '—'))}
    ${linha('Receita líquida', (c) => val(c && c.receitaLiquida), (c) => (c && c.receitaLiquida != null ? `${money(c.receitaLiquida)}<br><span class="min">−${String(c.descontoPct).replace('.', ',')}%${c.descontoConfirmado ? '' : ' (hipótese)'}</span>` : '—'))}
    ${linha(p.industrializado ? 'Custo da unidade' : 'Custo da ficha', (c) => (c && c.custo != null ? est(money(c.custo)) : '—'), (c) => (c && c.custo != null ? est(money(c.custo)) : '—'))}
    ${linha(p.industrializado ? `Custo sobre o líquido (alvo ${100 - (p.marginTarget || 40)}%)` : `CMV atual (meta ${meta}%)`, cmvCel, cmvCel)}
    ${linha(p.industrializado ? `Preço ideal (margem ${p.marginTarget || 40}%)` : `Preço ideal (CMV ${meta}%)`, (c) => (c && c.precoIdeal != null ? `<span class="cmv-ideal">${est(money(c.precoIdeal))}</span><br>${difCel(c)}` : '—'),
      (c) => (c && c.precoIdeal != null ? `<span class="cmv-ideal">${est(money(c.precoIdeal))}</span><br>${difCel(c)}` : '—'))}
    ${linha(p.industrializado ? 'Margem por unidade' : 'Margem por pote', (c) => (c && c.margem != null ? `${est(money(c.margem))}<br><span class="min">${est(pct(c.margemPct))}</span>` : '—'),
      (c) => (c && c.margem != null ? `${est(money(c.margem))}<br><span class="min">${est(pct(c.margemPct))}</span>` : '—'))}
  </div>`;
}

function viewPainelCmv() {
  const d = S.fichas;
  if (!d) return '<p class="muted pad">Carregando painel…</p>';
  if (!hasPerm('precos')) return '<div class="card pad center">Resultado e preços só para quem tem a permissão de preços.</div>';
  const cfg = d.painelCmv || { ifoodDescontoPct: 23, ifoodDescontoConfirmado: false };
  // Visualização final em lista (22/12/2026): Nome do Produto, Valor Atual,
  // Valor Ideal e Margem comparativa do Mercado, separada em duas partes —
  // iFood e WhatsApp/Anota Aí/Saipos. Valor ideal = preço para o CMV bater a
  // meta (proposta, fase de relatórios: nada muda preço sozinho). Margem
  // comparativa = quanto o valor atual está acima/abaixo da média de mercado
  // do mesmo produto nos 15 restaurantes da região com ótima reputação e
  // estabelecidos; sem busca lançada, mostra "aguardando busca", sem inventar.
  const pct1 = (v) => v.toFixed(1).replace('.', ',') + '%';
  const margemMercado = (atual, mercado) => {
    if (!mercado) return '<span class="tag orange">aguardando busca</span><br><span class="min">15 restaurantes da região</span>';
    if (!atual) return `média ${money(mercado)}<br><span class="min">sem valor atual</span>`;
    const dif = atual - mercado;
    const pctDif = (dif / mercado) * 100;
    return `<span class="min">média ${money(mercado)}<br>${dif >= 0 ? '+' : '−'}${money(Math.abs(dif))} (${dif >= 0 ? '+' : '−'}${pct1(Math.abs(pctDif))})</span>`;
  };
  const abaixoAcima = (atual, mercado) => {
    if (!mercado || !atual) return '<span class="min">aguardando busca</span>';
    const pctDif = ((atual - mercado) / mercado) * 100;
    if (Math.abs(pctDif) <= 5) return `<span class="tag green">na média</span><br><span class="min">${pctDif >= 0 ? '+' : '−'}${pct1(Math.abs(pctDif))}</span>`;
    return pctDif < 0
      ? `<span class="tag orange">▼ abaixo da média</span><br><span class="min">−${pct1(Math.abs(pctDif))}</span>`
      : `<span class="tag red">▲ acima da média</span><br><span class="min">+${pct1(pctDif)}</span>`;
  };
  // Opinião curta: cruza mercado x ideal (CMV). Sem busca, não inventa.
  const opiniao = (atual, ideal, mercado) => {
    if (!mercado) return '<span class="min">Aguardando busca de mercado para opinar.</span>';
    if (!atual) return '<span class="min">Sem valor atual: cadastrar preço antes de opinar.</span>';
    const pctDif = ((atual - mercado) / mercado) * 100;
    if (ideal != null && atual < ideal && pctDif < -5)
      return '<b>Subir:</b> abaixo da média e abaixo do ideal — espaço para subir sem sair do mercado.';
    if (ideal != null && atual < ideal && Math.abs(pctDif) <= 5)
      return '<b>Subir com cuidado:</b> na média, mas abaixo do ideal — subir pouco ou baixar custo.';
    if (ideal != null && atual < ideal && pctDif > 5)
      return '<b>Manter:</b> acima da média e ainda abaixo do ideal — preço não resolve, baixar custo.';
    if (pctDif > 10)
      return '<b>Descer ou justificar:</b> bem acima da média — risco de perder pedido.';
    if (pctDif < -10)
      return '<b>Subir:</b> bem abaixo da média — deixando dinheiro na mesa.';
    return '<b>Manter:</b> perto da média e do ideal.';
  };
  const lista = (titulo, canal, mercadoKey, produtos) => `
    <h3 class="pad-top">${titulo}</h3>
    <div class="card lista-precos">
      <div class="lp-head"><div>Nome do Produto</div><div>Valor Atual</div><div>Valor Ideal</div><div>Margem comparativa do Mercado</div><div>Abaixo/Acima da média</div><div>Opinião</div></div>
      ${produtos.length ? produtos.map((p) => {
        const c = p.canais && p.canais[canal];
        const atual = c && c.preco ? c.preco : null;
        const ideal = c && c.precoIdeal != null ? c.precoIdeal : null;
        const mercado = p.mercado ? p.mercado[mercadoKey] : null;
        return `<div class="lp-row" data-act="openFicha" data-id="${p.id}" title="Abrir ficha">
          <div class="lp-nome">${esc(p.name)}${p.industrializado ? ' <span class="tag">industrializado</span>' : ''}${p.completa ? '' : ` <span class="tag orange">${p.industrializado ? 'sem preço de compra' : 'incompleta'}</span>`}${seloProvisorio(p)}${c && c.margemPct != null && p.industrializado ? `<br><span class="min">margem ${pct1(c.margemPct)} (alvo ${p.marginTarget}%) · compra ${p.economics && p.economics.custoCompra != null ? money(p.economics.custoCompra) : '—'}</span>` : c && c.cmvPct != null ? `<br><span class="min">CMV ${pct1(c.cmvPct)} (meta ${p.cmvTarget}%)</span>` : `<br><span class="min">${p.industrializado ? 'sem margem — falta' : 'sem CMV — falta'}: ${p.faltas.map(esc).join(' · ')}</span>`}</div>
          <div>${atual ? money(atual) : c && c.precoReferenciaProvisorio ? refProvisoriaHtml(c.precoReferenciaProvisorio) : '<span class="min">a confirmar — aguardando busca</span>'}</div>
          <div>${ideal != null ? `<span class="cmv-ideal">${money(ideal)}</span>` : '<span class="min">—</span>'}</div>
          <div>${margemMercado(atual, mercado)}${mercado && p.mercado.fonte ? `<br><span class="min">${esc(p.mercado.fonte)}</span>` : ''}</div>
          <div>${abaixoAcima(atual, mercado)}</div>
          <div class="lp-opiniao">${opiniao(atual, ideal, mercado)}</div>
        </div>`;
      }).join('') : '<div class="pad center">Nenhum produto neste grupo ainda.</div>'}
    </div>`;
  // Piloto sobá (24/12/2026): resultado agrupado por tamanho primeiro
  // (Grande, Médio, Pequeno; Família e tamanho a confirmar quando houver
  // produto), cada sabor com custo/atual/ideal/CMV próprios — sem média
  // entre sabores ou tamanhos. Mercado compara só o iFood; a visão direta
  // não tem coluna de mercado. Sem coleta: "aguardando busca".
  const sobaPilotoHtml = (() => {
    const piloto = d.sobaPiloto;
    if (!piloto) return '';
    const byId = new Map(d.products.map((p) => [p.id, p]));
    const cel = (rotulo, valor) => `<div class="soba-cel"><span>${rotulo}</span><b>${valor}</b></div>`;
    const val = (v) => (v == null ? '—' : money(v));
    const linhaIfood = (l) => {
      const p = byId.get(l.productId);
      if (!p) return '';
      const c = p.canais && p.canais.ifood;
      const m = p.mercadoConcorrentes || { aguardandoBusca: true, n: 0 };
      const onde = m.aguardandoBusca
        ? '<span class="tag orange">aguardando busca</span>'
        : m.diferencaPct == null ? '<span class="min">sem preço atual</span>'
        : `${m.diferencaPct <= 0 ? '▼' : '▲'} ${pct1(Math.abs(m.diferencaPct))} ${m.diferencaPct <= 0 ? 'abaixo' : 'acima'} da média<br><span class="min">${esc(m.posicaoTexto || '')}</span>`;
      return `<div class="soba-linha" data-act="openFicha" data-id="${p.id}" title="Abrir ficha">
        <div class="soba-sabor">${esc(l.sabor)}<br><span class="min">${esc(p.name)}${p.completa ? '' : ' · incompleta'}${p.receitaEstimada ? ' · receita estimada (provisória)' : ''}${p.temEstimativa ? ' · custo estimado' : ''}${p.faltas && p.faltas.length ? `<br><span class="min">${p.faltas.map(esc).join(' · ')}</span>` : ''}</span></div>
        ${cel('Custo', val(p.economics && p.economics.costPerPortion))}
        ${cel('Atual iFood', c && c.precoReferenciaProvisorio ? refProvisoriaHtml(c.precoReferenciaProvisorio) : c && c.preco ? money(c.preco) : 'a confirmar — aguardando busca')}
        ${cel('Ideal iFood', c && c.precoIdeal != null ? money(c.precoIdeal) : '—')}
        ${cel('CMV iFood', c && c.cmvPct != null ? pct1(c.cmvPct) + (c.cmvProvisorio ? ' provisório' : '') : '—')}
        ${cel('Mercado médio', m.aguardandoBusca ? '<span class="tag orange">aguardando busca</span>' : money(m.media))}
        ${cel('Menor – maior', m.aguardandoBusca ? 'aguardando busca' : `${money(m.menor)} – ${money(m.maior)}`)}
        <div class="soba-cel"><span>Onde estamos</span><b>${onde}</b></div>
        ${cel('Restaurantes / busca', m.aguardandoBusca ? 'aguardando busca de sexta' : `n=${m.n} · ${fmtDate(String(m.ultimaBusca).slice(0, 10))}`)}
      </div>`;
    };
    const linhaDireto = (l) => {
      const p = byId.get(l.productId);
      if (!p) return '';
      const c = p.canais && p.canais.whatsapp;
      return `<div class="soba-linha soba-linha-direto" data-act="openFicha" data-id="${p.id}" title="Abrir ficha">
        <div class="soba-sabor">${esc(l.sabor)}<br><span class="min">${esc(p.name)}${p.completa ? '' : ' · incompleta'}${p.receitaEstimada ? ' · receita estimada (provisória)' : ''}</span></div>
        ${cel('Custo', val(p.economics && p.economics.costPerPortion))}
        ${cel('Atual direto', c && c.precoReferenciaProvisorio ? refProvisoriaHtml(c.precoReferenciaProvisorio) : c && c.preco ? money(c.preco) : 'a confirmar — aguardando busca')}
        ${cel('Ideal direto', c && c.precoIdeal != null ? money(c.precoIdeal) : '—')}
        ${cel('CMV direto', c && c.cmvPct != null ? pct1(c.cmvPct) + (c.cmvProvisorio ? ' provisório' : '') : '—')}
      </div>`;
    };
    const gruposHtml = (linhaFn) => piloto.grupos.map((g) => `
      <h4 class="soba-grupo">${esc(g.rotulo)} (${g.linhas.length})</h4>
      <div class="card soba-card">${g.linhas.length ? g.linhas.map(linhaFn).join('')
        : '<div class="pad center">Nenhuma variação deste tamanho cadastrada ainda.</div>'}</div>`).join('');
    return `
  <h3 class="pad-top">Piloto Sobá por tamanho (${piloto.total} ${piloto.total === 1 ? 'variação' : 'variações'}${piloto.sabores.length ? ` · sabores: ${piloto.sabores.map(esc).join(', ')}` : ''})</h3>
  <p class="muted">Agrupado por tamanho primeiro; cada sabor mantém custo, preço atual, preço ideal e CMV próprios. Mercado de concorrentes compara só o iFood (preço normal, sem entrega, última coleta por restaurante); sem coleta mostra “aguardando busca”, sem número inventado. Toque na linha para abrir a ficha.</p>
  <h4 class="pad-top">Sobá no iFood — com mercado de concorrentes</h4>
  ${gruposHtml(linhaIfood)}
  <h4 class="pad-top">Sobá direto (WhatsApp, Anota Aí e Saipos) — sem mercado</h4>
  ${gruposHtml(linhaDireto)}
  ${(piloto.bonus || []).map((b) => `<p class="muted"><b>${esc(b.nome)}</b> — bônus/opcional sem preço extra para o cliente (preço definido R$ 0,00), fora dos sabores. Quantidade extra de omelete: P ${String(b.quantidades.P).replace('.', ',')} ${esc(b.quantidades.unidade)} · M ${String(b.quantidades.M).replace('.', ',')} ${esc(b.quantidades.unidade)} · G ${String(b.quantidades.G).replace('.', ',')} ${esc(b.quantidades.unidade)}. ${b.custoAdicional ? `Custo adicional do omelete: P ${money(b.custoAdicional.P)} · M ${money(b.custoAdicional.M)} · G ${money(b.custoAdicional.G)}${b.custoAdicionalProvisorio ? ' <span class="tag estimativa">provisório (ovo em referência antiga)</span>' : ''}` : `<span class="tag orange">${esc(b.pendencia || '')}</span>`}</p>`).join('')}`;
  })();
  const manipulados = d.products.filter((x) => !x.industrializado && !x.preparacao);
  const industrializados = d.products.filter((x) => x.industrializado);
  return `
  <div class="row-between pad-top cabecalho-tela"><h2>Resultado e preços</h2></div>
  <p class="muted">Visualização final em lista, separada por canal. <b>Valor Ideal</b> é proposta para o CMV bater a meta — fase de relatórios, nenhum preço muda sem você mandar. <b>Margem comparativa do Mercado</b> compara o valor atual com a média do mesmo produto em 15 restaurantes da região com ótima reputação e estabelecidos (nada de restaurante que começou neste ano); produto ainda sem busca mostra “aguardando busca”, sem número inventado. Toque num produto para abrir a ficha.</p>
  <div class="card ifood-desconto">
    <div class="ifood-desconto-linha">
      <span>Desconto total do iFood: <b>${String(cfg.ifoodDescontoPct).replace('.', ',')}%</b>
      ${cfg.ifoodDescontoConfirmado ? '<span class="tag green">confirmado</span>' : '<span class="tag orange">⚠ hipótese</span>'}</span>
      <span class="ifood-desconto-form">
        <input id="ifoodDesconto" type="number" min="0" max="90" step="any" inputmode="decimal" value="${cfg.ifoodDescontoPct}" aria-label="Desconto total do iFood em %"><span aria-hidden="true">%</span>
        <label><input id="ifoodConfirmado" type="checkbox" ${cfg.ifoodDescontoConfirmado ? 'checked' : ''}> valor real confirmado</label>
        <button class="btn primary ifood-desconto-salvar" data-act="saveIfoodDesconto">Salvar</button>
      </span>
    </div>
    <div class="ifood-desconto-nota">Comissão + pagamento + imposto + promoção/cupom, somados.${cfg.ifoodDescontoConfirmado ? '' : ' Enquanto for hipótese, o valor ideal do iFood é estimativa.'}</div>
  </div>
  ${sobaPilotoHtml}
  ${(d.gruposTamanhos || []).length ? `<h3 class="pad-top">Tamanhos por família</h3>
  <p class="muted">Caldos, moqueca, bobó e dobradinha: P e G 1 litro. Yakimeshi e yakisoba: 4 tamanhos. Sobá: 3 tamanhos, no piloto acima. Cada linha é produto + tamanho, com cálculo próprio; preço sem fonte aparece como a confirmar.</p>
  ${d.gruposTamanhos.map((g) => `<h4 class="soba-grupo">${esc(g.rotulo)} (${g.linhas.length})</h4>
  <div class="card soba-card">${g.linhas.map((l) => { const p = d.products.find((x) => x.id === l.productId); if (!p) return '';
    const dir = p.canais && p.canais.whatsapp; const ifd = p.canais && p.canais.ifood;
    return `<div class="soba-linha soba-linha-direto" data-act="openFicha" data-id="${p.id}" title="Abrir ficha">
      <div class="soba-sabor">${esc(p.name)}<br><span class="min">tamanho ${esc(l.tamanho)}${p.completa ? '' : ' · incompleta'}${p.receitaEstimada ? ' · receita estimada (provisória)' : ''}${p.faltas && p.faltas.length ? `<br>${p.faltas.map(esc).join(' · ')}` : ''}</span></div>
      <div class="soba-cel"><span>Custo</span><b>${p.economics && p.economics.costPerPortion != null ? money(p.economics.costPerPortion) : '—'}</b></div>
      <div class="soba-cel"><span>Atual direto</span><b>${dir && dir.precoReferenciaProvisorio ? refProvisoriaHtml(dir.precoReferenciaProvisorio) : dir && dir.preco ? money(dir.preco) : 'a confirmar — aguardando busca'}</b></div>
      <div class="soba-cel"><span>Ideal direto</span><b>${dir && dir.precoIdeal != null ? money(dir.precoIdeal) : '—'}</b></div>
      <div class="soba-cel"><span>Atual iFood</span><b>${ifd && ifd.precoReferenciaProvisorio ? refProvisoriaHtml(ifd.precoReferenciaProvisorio) : ifd && ifd.preco ? money(ifd.preco) : 'a confirmar — aguardando busca'}</b></div>
      <div class="soba-cel"><span>Ideal iFood</span><b>${ifd && ifd.precoIdeal != null ? money(ifd.precoIdeal) : '—'}</b></div>
    </div>`; }).join('')}</div>`).join('')}` : ''}
  <h3 class="pad-top">Manipulados (${manipulados.length}) — a cozinha faz, com receita e CMV</h3>
  ${lista('Preço para iFood', 'ifood', 'ifood', manipulados)}
  ${lista('Preço para WhatsApp, Anota Aí e Saipos', 'whatsapp', 'direto', manipulados)}
  <h3 class="pad-top">Industrializados (${industrializados.length}) — comprado pronto, sem receita: compra, venda e margem</h3>
  ${lista('Preço para iFood', 'ifood', 'ifood', industrializados)}
  ${lista('Preço para WhatsApp, Anota Aí e Saipos', 'whatsapp', 'direto', industrializados)}
  `;
}

function viewGuiado() {
  if (!hasPerm('precos')) return '<div class="card pad center">Abastecer ficha guiado só para quem tem a permissão de preços.</div>';
  const d = S.guiado;
  if (!d) return '<p class="muted pad">Carregando os 5 pratos principais…</p>';
  const r = d.resumo;
  return `
  <div class="row-between pad-top cabecalho-tela"><h2>Abastecer os 5 pratos principais</h2></div>
  <p class="muted">Yakisoba Tradicional, Sobá Tradicional, caldo 500 ml, caldo 1 L e dobradinha. Preencha quantidade de cada ingrediente, rendimento, porção e preço WhatsApp; o custo das embalagens entra logo abaixo. Sem número inventado: o que falta fica marcado, e CMV acima da meta de 30% vira alerta aqui e em Resultado e preços.</p>
  <div class="card pad">
    <div class="name">${r.principaisCompletos} de 5 prato(s) completo(s)${r.alertasCmv ? ` · <span class="tag red">⚠ ${r.alertasCmv} alerta(s) de CMV acima da meta</span>` : ''}</div>
    <div class="min">Embalagens usadas nas fichas: ${r.embalagensTotal} · sem custo: ${r.embalagensSemCusto}. Custo de embalagem vem da compra registrada em unidades ou do valor informado abaixo; compra real depois substitui.</div>
  </div>
  ${d.principais.map((x) => {
    const f = x.ficha;
    if (!f) return `<div class="card pad"><div class="name">${esc(x.rotulo)} <span class="tag red">ficha não encontrada</span></div><div class="min">Cadastre a ficha deste prato em Fichas técnicas para abastecer aqui.</div></div>`;
    return `
    <div class="card pad">
      <div class="name">${esc(x.rotulo)} — ${esc(f.name)} ${f.completa ? '<span class="tag green">✓ completa</span>' : `<span class="tag orange">⚠ ${f.faltas.length} falta(s)</span>`}</div>
      ${(f.alertasCmv || []).map((a) => `<div class="min"><span class="tag red">⚠ ${esc(a.texto)}</span></div>`).join('')}
      <div class="min">${f.yieldQty ? `rende ${f.yieldQty} ${esc(f.yieldUnit)}` : 'sem rendimento'}${f.portionQty ? ` · porção ${f.portionQty} ${esc(f.portionUnit)}` : ' · sem porção'} · WhatsApp ${f.salePrice ? money(f.salePrice) : 'a confirmar'} · iFood ${f.salePriceIfood ? money(f.salePriceIfood) : 'a confirmar'}${f.economics && f.economics.costPerPortion != null ? ` · custo por pote ${money(f.economics.costPerPortion)}` : ''}</div>
      ${f.completa ? '' : `<div class="min">Falta: ${f.faltas.map(esc).join(' · ')}</div>`}
      <button class="btn primary small" data-act="guiadoOpen" data-id="${f.id}">Abastecer ${esc(x.rotulo)}</button>
    </div>`;
  }).join('')}
  <section class="group">
    <h3>Custo das embalagens (${d.embalagens.length})</h3>
    <p class="muted">Informe o custo por unidade de cada embalagem (pote, tampa, sacola, talher/hashi). Deixe vazio o que ainda não souber: fica marcado sem custo, sem inventar. Registrando a compra em unidades, o custo real entra sozinho e substitui este valor.</p>
    ${d.embalagens.map((e) => `
    <div class="row">
      <div>
        <div class="name">${esc(e.nome)} ${e.semCusto ? '<span class="tag red">sem custo</span>' : e.custoEstimado ? '<span class="tag estimativa">estimativa</span>' : '<span class="tag green">com custo</span>'}</div>
        <div class="min">estoque ${fmtQty(e.estoque)} ${esc(e.unidade)}${e.custoOrigem ? ` · origem: ${esc(e.custoOrigem)}` : ''}</div>
      </div>
      <div class="btns">
        <input class="emb-custo" type="number" min="0" step="any" inputmode="decimal" data-item="${e.itemId}"
          value="${e.custoReal > 0 ? e.custoReal : ''}" placeholder="R$/un" aria-label="Custo por unidade de ${esc(e.nome)}">
      </div>
    </div>`).join('')}
    <button class="btn primary" data-act="embalagensSalvar">Salvar custos das embalagens</button>
  </section>`;
}

function viewFichas() {
  if (S.fichaView === 'producao') return fichaSeg() + viewProducao();
  if (S.fichaView === 'painel') return fichaSeg() + viewPainelCmv();
  if (S.fichaView === 'guiado') return fichaSeg() + viewGuiado();
  const d = S.fichas;
  if (!d) return '<p class="muted pad">Carregando fichas…</p>';
  const manager = hasPerm('precos');
  const r = d.resumo;
  // Manipulados x Industrializados x Preparações: visões separadas, com
  // contador. Água/Coca (comprado pronto) não aparece como ficha incompleta
  // nem com ingrediente/custo R$ 0,00: só compra, venda, margem e ideal.
  const grupos = [
    ['manipulado', 'Manipulados'],
    ['industrializado', 'Industrializados'],
    ['preparacao', 'Preparações'],
  ];
  const doGrupo = (k) => d.products.filter((x) => (x.kind || 'manipulado') === k);
  if (!grupos.some(([k]) => k === S.fichaGrupo)) S.fichaGrupo = 'manipulado';
  const grupo = S.fichaGrupo;
  const produtos = doGrupo(grupo);
  const segGrupos = `<div class="seg wrap ficha-grupos">${grupos.map(([k, l]) =>
    `<button class="${grupo === k ? 'on' : ''}" data-act="fichaGrupo" data-key="${k}">${l} (${doGrupo(k).length})</button>`).join('')}</div>`;
  const intro = grupo === 'industrializado'
    ? 'Produto comprado pronto e só revendido (água, Coca, bebidas, pururuca): sem fabricação e sem receita. Aqui só preço de compra, preço de venda, margem e preço ideal por canal. Sem preço de compra fica como pendência nomeada, nunca R$ 0,00.'
    : grupo === 'preparacao'
      ? 'Componentes que entram nas receitas dos manipulados (molho, caldo principal, recheio). Não são vendidos sozinhos: sem preço de venda.'
      : 'O que a cozinha faz seguindo receita. O custo de cada ingrediente vem da última compra registrada: comprou, a ficha recalcula custo, CMV, preço ideal e margem sozinha. Na aba Resultado e preços, ao lado, o resultado de todos os produtos. Toque em um produto para ver o que falta abastecer.';
  const resumo = manager && r ? (grupo === 'industrializado'
    ? `<div class="card pad">
        <div class="name">${r.industrializados} industrializado(s)${r.industrializadosSemPrecoCompra ? ` · <span class="tag orange">${r.industrializadosSemPrecoCompra} sem preço de compra</span>` : ' · <span class="tag green">todos com preço de compra</span>'}</div>
        <div class="min">Preço de compra vem da última compra registrada do item; sem compra, é pendência — não entra como custo zero.</div>
      </div>`
    : grupo === 'preparacao'
      ? `<div class="card pad"><div class="name">${r.preparacoes} preparação(ões)</div>
          <div class="min">Componente de receita, fora da lista de vendáveis e da produção de industrializados.</div></div>`
      : `<div class="card pad">
          <div class="name">${r.fichasCompletas} de ${r.fichas} ficha(s) completa(s)${r.fichasIncompletas ? ` · <span class="tag orange">${r.fichasIncompletas} incompleta(s)</span>` : ' · <span class="tag green">tudo abastecido</span>'}</div>
          <div class="min">Itens do catálogo com custo: ${r.itensComCusto} de ${r.itensTotal}${r.itensComCustoEstimado ? ` (${r.itensComCustoEstimado} por preço de mercado, estimativa)` : ''}. Ingrediente sem custo = sem compra e sem preço de mercado.</div>
        </div>`) : '';
  const linha = (p) => {
    const e = p.economics;
    const est = (v) => (p.temEstimativa ? `<span class="estimativa">${v}</span>` : v);
    if (p.industrializado) {
      const compra = manager && e
        ? (e.custoCompra != null ? `compra ${est(money(e.custoCompra))}` : '<span class="tag orange">sem preço de compra</span>')
          + (e.costPerPortion != null ? ` · custo un. ${est(money(e.costPerPortion))}` : '')
          + (p.salePrice > 0 ? ` · venda WhatsApp ${money(p.salePrice)}` : ' · sem preço WhatsApp')
          + (p.salePriceIfood > 0 ? ` · iFood ${money(p.salePriceIfood)}` : ' · sem preço iFood')
          + (e.marginNow != null ? ` · margem ${est(money(e.marginNow))}${e.marginPctNow != null ? ` (${String(e.marginPctNow).replace('.', ',')}%)` : ''}` : '')
          + (p.canais?.whatsapp?.precoIdeal != null ? ` · ideal WhatsApp ${est(money(p.canais.whatsapp.precoIdeal))}` : '')
          + (p.canais?.ifood?.precoIdeal != null ? ` · ideal iFood ${est(money(p.canais.ifood.precoIdeal))}` : '')
        : 'comprado pronto, sem receita';
      const selo = manager && !p.completa
        ? `<span class="tag orange">⚠ ${p.faltas.length} pendência(s)</span>` : '';
      return `
      <div class="row" data-act="openFicha" data-id="${p.id}">
        <div>
          <div class="name">${esc(p.name)} ${selo}</div>
          <div class="min">${compra}</div>
        </div>
      </div>`;
    }
    const econ = manager && e ? ` · custo ${est(money(e.total))}${e.costPerPortion != null ? ` · pote ${est(money(e.costPerPortion))}` : ''}${e.cmvNow != null ? ` · CMV ${est(e.cmvNow.toFixed(1).replace('.', ',') + '%')}` : ''}${e.marginNow != null ? ` · margem ${est(money(e.marginNow))}` : ''}${p.canais && p.canais.whatsapp && p.canais.whatsapp.precoIdeal != null ? ` · ideal WhatsApp ${est(money(p.canais.whatsapp.precoIdeal))}` : ''}${p.canais && p.canais.ifood && p.canais.ifood.precoIdeal != null ? ` · ideal iFood ${est(money(p.canais.ifood.precoIdeal))}` : ''}` : '';
    const selo = manager
      ? (p.completa ? '<span class="tag green">✓ completa</span>' : `<span class="tag orange">⚠ incompleta · ${p.faltas.length} falta(s)</span>`)
      : ((p.faltas || []).length ? `<span class="tag orange">⚠ ${p.faltas.length} falta(s)</span>` : '');
    return `
      <div class="row" data-act="openFicha" data-id="${p.id}">
        <div>
          <div class="name">${esc(p.name)} ${selo}${seloProvisorio(p)}</div>
          <div class="min">${p.ingredients.length} ingrediente(s)${p.yieldText ? ` · rende ${esc(p.yieldText)}` : ''}${econ}</div>
        </div>
      </div>`;
  };
  return `
  ${fichaSeg()}
  <div class="row-between pad-top cabecalho-tela">
    <h2>${grupo === 'industrializado' ? 'Industrializados' : grupo === 'preparacao' ? 'Preparações' : 'Fichas técnicas — Manipulados'}</h2>
    ${manager ? '<button class="btn primary small" data-act="newFicha">+ Nova</button>' : ''}
  </div>
  ${segGrupos}
  <p class="muted">${intro}</p>
  ${resumo}
  ${produtos.length
    ? produtos.map(linha).join('')
    : `<div class="card pad center">Nenhum produto em ${grupos.find(([k]) => k === grupo)[1]} ainda.</div>`}
  `;
}

// Produção planejada: montar os pratos do dia, ver a lista total de ingredientes
// cruzada com o estoque e gerar tarefas/compras das faltas.
const NEED_STATUS = {
  tem: { label: '✓ tem', cls: 'tag green' },
  falta: { label: '✕ falta', cls: 'tag red' },
  abaixo_minimo: { label: '⚠ abaixo do mínimo', cls: 'tag orange' },
  sem_quantidade: { label: '? conferir ficha', cls: 'tag orange' },
};

function viewProducao() {
  const d = S.producao;
  if (!d) return '<p class="muted pad">Carregando produção…</p>';
  const manager = d.podeEditar;
  const planned = new Map((d.plan?.items || []).map((i) => [i.productId, i.quantity]));
  const dateLabel = d.date === shiftDate(todayISO(), 1) ? 'amanhã' : fmtDate(d.date);
  const form = manager ? `
    <div class="card pad">
      <label>Data da produção
        <input type="date" id="prodDate" value="${esc(d.date)}">
      </label>
      <p class="muted">Quantidade de cada prato (vezes a receita da ficha). Deixe vazio o que não vai produzir.</p>
      ${d.products.length ? d.products.map((p) => `
        <div class="row">
          <div><div class="name">${esc(p.name)}</div>${p.yieldText ? `<div class="min">rende ${esc(p.yieldText)}</div>` : ''}</div>
          <div class="btns"><input class="prod-qty" type="number" min="0" step="any" inputmode="decimal"
            data-product="${p.id}" value="${planned.get(p.id) || ''}" placeholder="qtd" aria-label="Quantidade de ${esc(p.name)}"></div>
        </div>`).join('')
        : '<p class="muted">Nenhuma ficha cadastrada ainda. Cadastre as fichas primeiro.</p>'}
      <div class="btns">
        <button class="btn primary" data-act="saveProducao">Salvar produção</button>
        ${d.plan ? '<button class="btn danger" data-act="deleteProducao">Excluir</button>' : ''}
      </div>
    </div>` : `
    <div class="card pad">
      <label>Data da produção
        <input type="date" id="prodDate" value="${esc(d.date)}">
      </label>
    </div>`;

  if (!d.plan) {
    return `
    <div class="row-between pad-top cabecalho-tela"><h2>Produção de ${dateLabel}</h2></div>
    ${form}
    <div class="card pad center">Nenhuma produção montada para ${fmtDate(d.date)} ainda.${manager ? ' Informe as quantidades acima e toque em Salvar.' : ''}</div>`;
  }

  const needs = d.needs.map((n) => {
    const st = NEED_STATUS[n.status];
    const detail = n.status === 'sem_quantidade'
      ? `ficha sem quantidade · estoque ${fmtQty(n.stock)} ${esc(n.unit)}`
      : `precisa ${fmtQty(n.need)} · estoque ${fmtQty(n.stock)}${n.missing > 0 ? ` · <b>falta ${fmtQty(n.missing)} ${esc(n.unit)}</b>` : ''}${n.stockMin > 0 ? ` · mínimo ${fmtQty(n.stockMin)}` : ''}${n.needCost != null ? ` · custo ${money(n.needCost)}` : ''}`;
    return `
      <div class="row ${n.status === 'falta' ? 'stock-low' : ''}">
        <div>
          <div class="name">${esc(n.name)} <span class="${st.cls}">${st.label}</span></div>
          <div class="min">${detail} · ${esc(sectorLabel(n.sector))}</div>
        </div>
      </div>`;
  }).join('');

  const actions = manager ? `
    <div class="card pad">
      <h3>Providenciar as faltas</h3>
      <p class="muted">Escolha quem recebe a tarefa (sem escolher ninguém, vai para o setor Produção Cozinha). Cada ação só é gerada uma vez por produção.</p>
      <div class="prod-users">
        ${(d.users || []).map((u) => `
          <label class="prod-user"><input type="checkbox" class="prod-resp" value="${u.id}"> ${esc(u.name)}</label>`).join('')}
      </div>
      <div class="btns">
        <button class="btn primary" data-act="prodAcoes" data-kind="tarefas" ${d.plan.tasksGeneratedAt ? 'disabled' : ''}>
          ${d.plan.tasksGeneratedAt ? '✓ Tarefas já geradas' : 'Gerar tarefas'}</button>
        <button class="btn" data-act="prodAcoes" data-kind="compras" ${d.plan.purchasesGeneratedAt ? 'disabled' : ''}>
          ${d.plan.purchasesGeneratedAt ? '✓ Compras já geradas' : 'Gerar compras das faltas'}</button>
      </div>
    </div>` : '';

  return `
  <div class="row-between pad-top cabecalho-tela"><h2>Produção de ${dateLabel}</h2></div>
  ${form}
  <p class="muted">${d.plan.items.map((i) => `${fmtQty(i.quantity)}× ${esc(i.name)}`).join(' · ')}</p>
  <p class="muted">Lista total de ingredientes × estoque:
    <b>${d.summary.faltas} falta(m)</b> · ${d.summary.abaixoMinimo} abaixo do mínimo ·
    ${d.summary.semQuantidade} para conferir · ${d.summary.tem} ok</p>
  ${needs || '<div class="card pad center">Sem ingredientes nas fichas desta produção.</div>'}
  ${actions}`;
}

const unitOptions = (sel) =>
  (S.fichas.units || []).map((u) => `<option value="${esc(u)}" ${u === sel ? 'selected' : ''}>${esc(u)}</option>`).join('');

function ingLabel(i) {
  return `${i.name}${hasPerm('precos') ? ` (R$ ${Number(i.cost || 0).toFixed(2).replace('.', ',')}/${i.unit || 'un'})` : ` (${i.unit || 'un'})`}`;
}

function ingOptions(filter) {
  const q = normText(filter || '');
  return groupBy(S.fichas.items, (i) => i.sector)
    .map(([sector, list]) => {
      const rows = list.filter((i) => !q || normText(i.name).includes(q));
      if (!rows.length) return '';
      return `<div class="ing-group">${esc(sectorLabel(sector))}</div>` + rows
        .map((i) => `<button type="button" class="ing-option" data-ing-id="${esc(i.id)}" data-ing-label="${esc(ingLabel(i))}">${esc(ingLabel(i))}</button>`)
        .join('');
    })
    .join('') || '<div class="ing-empty">Nenhum item encontrado</div>';
}

// Preço lançado do ingrediente (das compras), visível e editável na ficha.
// Sem compra registrada o campo vem vazio para preencher manual — sem inventar.
const ING_FATORES = { mg: 0.001, g: 1, kg: 1000, ml: 1, litro: 1000 };
function ingConverte(qty, de, para) {
  if (de === para) return qty;
  const massa = ['mg', 'g', 'kg']; const volume = ['ml', 'litro'];
  if ((massa.includes(de) && massa.includes(para)) || (volume.includes(de) && volume.includes(para))) {
    return (qty * ING_FATORES[de]) / ING_FATORES[para];
  }
  return null;
}
function ingPrecoInfo(item) {
  if (!item) return 'escolha o ingrediente para ver o preço lançado das compras';
  const un = item.unit || 'unidade';
  if (item.custoEstimado) return `preço de mercado (estimativa)${item.mercadoFonte ? `: ${item.mercadoFonte}` : ''} — sem compra registrada; edite se quiser lançar o preço real`;
  if (item.ultimaCompra) {
    const u = item.ultimaCompra;
    return `última compra ${fmtDate(u.data)}${u.fornecedor ? ` · ${u.fornecedor}` : ''} · ${money(u.precoUnitario)}/${u.unidade || un}`;
  }
  if (Number(item.preco ?? item.cost) > 0) return `preço lançado${item.custoOrigem ? ` · origem: ${item.custoOrigem}` : ''} · nenhuma compra registrada`;
  return 'sem compra registrada — preencha o preço para calcular o custo';
}
function ingRow(itemId, qtyNum, qtyUnit, perPortion) {
  const selected = (S.fichas.items || []).find((i) => i.id === itemId);
  const preco = selected ? Number(selected.preco ?? selected.cost ?? 0) : 0;
  const un = selected?.unit || 'unidade';
  return `
    <div class="ing-block">
    <div class="ing-row ing-item-row">
      <div class="ing-picker">
        <input class="ing-search" type="search" autocomplete="off" value="${selected ? esc(ingLabel(selected)) : ''}" placeholder="Buscar ingrediente…" aria-label="Buscar ingrediente">
        <input type="hidden" name="ingItem" value="${esc(itemId || '')}">
        <input type="hidden" name="ingSub" value="">
        <div class="ing-list" hidden>${ingOptions('')}</div>
      </div>
      <input name="ingQtyNum" type="number" min="0" step="any" inputmode="decimal" value="${qtyNum || ''}" placeholder="qtd" aria-label="Quantidade">
      <select name="ingQtyUnit" aria-label="Unidade">${unitOptions(qtyUnit || 'g')}</select>
      <select name="ingKind" aria-label="Receita ou embalagem por porção">
        <option value="receita" ${perPortion ? '' : 'selected'}>receita</option>
        <option value="embalagem" ${perPortion ? 'selected' : ''}>embalagem/porção</option>
      </select>
    </div>
    <div class="ing-price-row">
      <label class="ing-price-label">Preço R$
        <input name="ingPreco" class="ing-preco${selected?.custoEstimado ? ' estimativa' : ''}" type="number" min="0" step="0.01" inputmode="decimal"
          value="${preco > 0 ? preco.toFixed(2) : ''}" placeholder="sem preço" data-item-unit="${esc(un)}" aria-label="Preço do ingrediente por ${esc(un)}">
      </label>
      <span class="ing-price-unit">/ <span class="ing-unit-name">${esc(un)}</span></span>
      <span class="ing-cost">custo na ficha: <b class="ing-cost-value">—</b></span>
    </div>
    <div class="min ing-price-info${selected?.custoEstimado ? ' estimativa' : ''}">${esc(ingPrecoInfo(selected))}</div>
    </div>`;
}
// Recalcula custo de cada ingrediente e o total da ficha enquanto digita
function recalcFichaForm() {
  const list = document.querySelector('#ingList');
  if (!list) return;
  let receita = 0; let embalagem = 0; let incompleto = false;
  list.querySelectorAll('.ing-block').forEach((block) => {
    const itemId = block.querySelector('input[name="ingItem"]')?.value;
    const qty = Number(block.querySelector('input[name="ingQtyNum"]')?.value || 0);
    const qtyUnit = block.querySelector('select[name="ingQtyUnit"]')?.value || '';
    const kind = block.querySelector('select[name="ingKind"]')?.value;
    const precoInput = block.querySelector('.ing-preco');
    const preco = Number(String(precoInput?.value || '').replace(',', '.')) || 0;
    const itemUnit = precoInput?.dataset.itemUnit || '';
    const out = block.querySelector('.ing-cost-value');
    if (!itemId) { if (out) out.textContent = '—'; return; }
    const convertido = qty > 0 ? ingConverte(qty, qtyUnit, itemUnit) : null;
    if (!(qty > 0)) { if (out) out.textContent = 'sem quantidade'; incompleto = true; return; }
    if (!(preco > 0)) { if (out) out.textContent = 'sem preço'; incompleto = true; return; }
    if (convertido == null) { if (out) out.textContent = 'unidade incompatível'; incompleto = true; return; }
    const custo = convertido * preco;
    if (out) out.textContent = money(custo);
    if (kind === 'embalagem') embalagem += custo; else receita += custo;
  });
  const resumo = document.querySelector('#fichaCustoResumo');
  if (!resumo) return;
  const form = list.closest('form') || document;
  const yieldQty = Number(form.querySelector('input[name="yieldQty"]')?.value || 0);
  const yieldUnit = form.querySelector('select[name="yieldUnit"]')?.value || '';
  const portionQty = Number(form.querySelector('input[name="portionQty"]')?.value || 0);
  const portionUnit = form.querySelector('select[name="portionUnit"]')?.value || '';
  const cmv = Number(form.querySelector('input[name="cmvTarget"]')?.value || 30) || 30;
  const rendimento = yieldQty > 0 ? ingConverte(yieldQty, yieldUnit, portionUnit) : null;
  const porcoes = rendimento && portionQty > 0 ? rendimento / portionQty : null;
  const custoPorcao = porcoes ? receita / porcoes + embalagem : null;
  resumo.innerHTML = `
    <div class="econ-row"><span>Custo total da receita${incompleto ? ' (parcial — falta quantidade/preço)' : ''}</span><b>${money(receita)}</b></div>
    <div class="econ-row"><span>Embalagem por porção</span><b>${money(embalagem)}</b></div>
    <div class="econ-row"><span>Custo por porção (receita + embalagem)</span><b>${custoPorcao == null ? '— informe rendimento e porção' : money(custoPorcao)}</b></div>
    ${custoPorcao != null && !incompleto ? `<div class="econ-row"><span>Preço ideal direto (CMV ${String(cmv).replace('.', ',')}%)</span><b>${money(custoPorcao / (cmv / 100))}</b></div>` : ''}`;
}

// Lista de ingredientes com pesquisa: tamanho fixo, fonte menor, sempre do mesmo jeito
document.addEventListener('change', async (e) => {
  if (e.target.closest?.('#ingList') || ['yieldUnit', 'portionUnit'].includes(e.target.name)) recalcFichaForm();
  if (e.target.id !== 'prodDate') return;
  S.prodDate = e.target.value;
  await loadTab();
  render();
});
document.addEventListener('focusin', (e) => {
  if (!e.target.classList?.contains('ing-search')) return;
  const list = e.target.closest('.ing-picker')?.querySelector('.ing-list');
  if (list) { list.innerHTML = ingOptions(''); list.hidden = false; }
});
document.addEventListener('input', (e) => {
  if (e.target.classList?.contains('ing-preco')) e.target.dataset.editado = '1';
  if (e.target.closest?.('#ingList') || ['yieldQty', 'portionQty', 'cmvTarget'].includes(e.target.name)) recalcFichaForm();
  if (!e.target.classList?.contains('ing-search')) return;
  const picker = e.target.closest('.ing-picker');
  const list = picker?.querySelector('.ing-list');
  const hidden = picker?.querySelector('input[name="ingItem"]');
  if (hidden) hidden.value = '';
  if (list) { list.innerHTML = ingOptions(e.target.value); list.hidden = false; }
});
document.addEventListener('click', (e) => {
  const option = e.target.closest?.('.ing-option');
  if (option) {
    const picker = option.closest('.ing-picker');
    picker.querySelector('.ing-search').value = option.dataset.ingLabel;
    picker.querySelector('input[name="ingItem"]').value = option.dataset.ingId;
    picker.querySelector('.ing-list').hidden = true;
    const block = option.closest('.ing-block');
    const item = (S.fichas?.items || []).find((i) => i.id === option.dataset.ingId);
    if (block && item) {
      const precoInput = block.querySelector('.ing-preco');
      const preco = Number(item.preco ?? item.cost ?? 0);
      precoInput.value = preco > 0 ? preco : '';
      delete precoInput.dataset.editado;
      precoInput.dataset.itemUnit = item.unit || 'unidade';
      precoInput.classList.toggle('estimativa', !!item.custoEstimado);
      const unName = block.querySelector('.ing-unit-name');
      if (unName) unName.textContent = item.unit || 'unidade';
      const info = block.querySelector('.ing-price-info');
      if (info) { info.textContent = ingPrecoInfo(item); info.classList.toggle('estimativa', !!item.custoEstimado); }
    }
    recalcFichaForm();
    return;
  }
  if (!e.target.closest?.('.ing-picker')) {
    document.querySelectorAll('.ing-list').forEach((list) => { list.hidden = true; });
  }
});

function fichaForm(f) {
  const v = f || { name: '', yieldText: '', notes: '', ingredients: [], yieldQty: '', yieldUnit: 'litro', portionQty: '', portionUnit: 'ml', cmvTarget: 30, salePrice: '', salePriceIfood: '', kind: S.fichaGrupo || 'manipulado', marginTarget: 40, recipeText: S.user && S.user.role === 'admin' ? '' : undefined };
  // Receita completa só existe no formulário quando a ficha veio com o campo
  // (o servidor só manda para administrador) ou numa ficha nova de admin.
  const showRecipe = v.recipeText !== undefined;
  const kind = v.kind || 'manipulado';
  const industrializado = kind === 'industrializado';
  const rows = v.ingredients.length
    ? v.ingredients.map((x) => (x.subProductId
      ? `<div class="ing-block"><div class="ing-row ing-item-row">
           <span><b>${esc(x.name || 'Preparação')}</b> <span class="tag">preparação (sub-receita)</span></span>
           <input type="hidden" name="ingItem" value="">
           <input type="hidden" name="ingSub" value="${esc(x.subProductId)}">
           <input name="ingQtyNum" type="number" min="0" step="any" inputmode="decimal" value="${x.qtyNum || ''}" aria-label="Quantidade da preparação">
           <select name="ingQtyUnit" aria-label="Unidade">${unitOptions(x.qtyUnit || 'kg')}</select>
           <input type="hidden" name="ingKind" value="preparacao">
         </div><div class="min">Custo vem da preparação${x.cost != null ? `: ${money(x.cost)} nesta ficha` : ' (incompleta — pendência nomeada)'}. Edite a receita na ficha da preparação.</div></div>`
      : ingRow(x.itemId, x.qtyNum, x.qtyUnit, x.perPortion))).join('')
    : ingRow('', '', 'g');
  return `
    <label>Nome do produto
      <input name="name" required maxlength="120" value="${esc(v.name)}" placeholder="ex.: Caldo de galinha">
    </label>
    <label>Tipo do produto
      <select name="kind">
        <option value="manipulado" ${kind === 'manipulado' ? 'selected' : ''}>Manipulado — a cozinha faz, com receita</option>
        <option value="industrializado" ${industrializado ? 'selected' : ''}>Industrializado — comprado pronto, sem receita</option>
        <option value="preparacao" ${kind === 'preparacao' ? 'selected' : ''}>Preparação — componente de receita, não vende sozinho</option>
      </select>
    </label>
    ${industrializado ? '<p class="min">Industrializado não tem fabricação nem rendimento: informe o item comprado pronto (1 unidade), a embalagem de expedição se houver, os preços de venda e a margem alvo. O preço de compra vem da última compra registrada.</p>' : ''}
    <fieldset ${industrializado ? 'hidden' : ''}>
      <legend>Rendimento e porção (para calcular o preço de cada pote)</legend>
      <div class="ing-row">
        <input name="yieldQty" type="number" min="0" step="any" inputmode="decimal" value="${v.yieldQty || ''}" placeholder="rende (ex.: 10)">
        <select name="yieldUnit">${unitOptions(v.yieldUnit || 'litro')}</select>
      </div>
      <div class="ing-row">
        <input name="portionQty" type="number" min="0" step="any" inputmode="decimal" value="${v.portionQty || ''}" placeholder="porção (ex.: 500)">
        <select name="portionUnit">${unitOptions(v.portionUnit || 'ml')}</select>
      </div>
    </fieldset>
    <div class="ing-row">
      ${industrializado
        ? `<label>Margem alvo (%)<input name="marginTarget" type="number" min="1" max="99" step="any" inputmode="decimal" value="${v.marginTarget || 40}"></label><input type="hidden" name="cmvTarget" value="${v.cmvTarget || 30}">`
        : `<label>CMV alvo (%)<input name="cmvTarget" type="number" min="1" max="100" step="any" inputmode="decimal" value="${v.cmvTarget || 30}"></label><input type="hidden" name="marginTarget" value="${v.marginTarget || 40}">`}
      <label>Preço WhatsApp (R$)<input name="salePrice" type="number" min="0" step="0.01" inputmode="decimal" value="${Number(v.salePrice) > 0 ? Number(v.salePrice).toFixed(2) : ''}"></label>
      <label>Preço iFood (R$)<input name="salePriceIfood" type="number" min="0" step="0.01" inputmode="decimal" value="${Number(v.salePriceIfood) > 0 ? Number(v.salePriceIfood).toFixed(2) : ''}"></label>
    </div>
    <label><input type="checkbox" name="recipeEstimated" value="1" ${v.recipeEstimated ? 'checked' : ''}> Receita estimada/provisória (confirmar quantidades com a cozinha)</label>
    <label>Observações (opcional)
      <input name="notes" maxlength="500" value="${esc(v.notes)}">
    </label>
    ${showRecipe ? `
    <label>📖 Receita completa — só administradores (ingredientes e modo de preparo)
      <textarea name="recipeText" rows="10" maxlength="20000" placeholder="Escreva a receita completa: os ingredientes, as quantidades e o passo a passo de como fazer. Este texto só aparece para administradores.">${esc(v.recipeText || '')}</textarea>
    </label>` : ''}
    <fieldset>
      <legend>${industrializado ? 'Item comprado pronto e embalagem de expedição — preço de compra das compras, editável' : 'Ingredientes e embalagem — preço lançado das compras, editável (embalagem/porção = pote, tampa, sacola, talher de cada pote)'}</legend>
      <div id="ingList">${rows}</div>
      <button type="button" class="btn small" data-act="addIng">${industrializado ? '+ Item/embalagem' : '+ Ingrediente'}</button>
      <p class="min">O preço de cada ingrediente vem da última compra registrada e pode ser editado aqui: ao salvar, o preço editado vira o preço lançado do produto e recalcula o custo de todas as fichas que usam ele. Compra nova registrada depois substitui pelo preço pago. Sem compra, o campo vem vazio para preencher.</p>
      <div class="econ" id="fichaCustoResumo"></div>
    </fieldset>
    ${f ? `<button type="button" class="btn danger block" data-act="deleteFicha" data-id="${f.id}">🗑 Excluir ficha</button>` : ''}
  `;
}

function fichaBody(fd) {
  const ids = fd.getAll('ingItem');
  const subs = fd.getAll('ingSub');
  const nums = fd.getAll('ingQtyNum');
  const units = fd.getAll('ingQtyUnit');
  const kinds = fd.getAll('ingKind');
  const precoInputs = [...document.querySelectorAll('#ingList .ing-preco')];
  return {
    name: fd.get('name'),
    notes: fd.get('notes') || '',
    // Receita completa: só vai no corpo quando o campo existiu no formulário
    // (só administrador vê o campo); sem campo, o servidor preserva o salvo.
    ...(fd.get('recipeText') != null ? { recipeText: fd.get('recipeText') || '' } : {}),
    yieldQty: Number(fd.get('yieldQty') || 0),
    yieldUnit: fd.get('yieldUnit') || '',
    portionQty: Number(fd.get('portionQty') || 0),
    portionUnit: fd.get('portionUnit') || '',
    cmvTarget: Number(fd.get('cmvTarget') || 30),
    kind: fd.get('kind') || 'manipulado',
    marginTarget: Number(fd.get('marginTarget') || 40),
    salePrice: Number(fd.get('salePrice') || 0),
    salePriceIfood: Number(fd.get('salePriceIfood') || 0),
    recipeEstimated: fd.get('recipeEstimated') === '1',
    ingredients: ids.map((itemId, i) => ({
      itemId: subs[i] ? '' : itemId, subProductId: subs[i] || '',
      qtyNum: Number(nums[i] || 0), qtyUnit: units[i] || '', perPortion: kinds[i] === 'embalagem',
      // Só manda o preço quando Elvis digitou no campo; sem tocar, vale o das compras
      ...(precoInputs[i]?.dataset.editado && Number(String(precoInputs[i].value).replace(',', '.')) > 0
        ? { precoUnitario: Number(String(precoInputs[i].value).replace(',', '.')) } : {}),
    })).filter((x) => x.itemId || x.subProductId),
  };
}

// Dentro da ficha: custo atual, preço de venda, CMV e preço ideal lado a lado
// (WhatsApp x iFood), recalculado a cada compra de insumo.
function economicsPanel(p) {
  const e = p.economics;
  if (!e) return ''; // sem preços (funcionário): não mostra o painel de custo
  const r = (v) => (v == null ? '—' : money(v));
  const est = (v) => (p.temEstimativa ? `<span class="estimativa">${v}</span>` : v);
  return `
  <div class="econ">
    ${p.industrializado ? `
    <div class="econ-row"><span>Preço de compra da unidade pronta${p.temEstimativa ? ' <span class="tag estimativa">com estimativa</span>' : ''}</span><b>${e.custoCompra != null ? est(r(e.custoCompra)) : 'sem preço de compra'}</b></div>
    <div class="econ-row"><span>Embalagem de expedição (ex.: sacolinha)</span><b>${e.custoEmbalagemPorPorcao != null ? est(r(e.custoEmbalagemPorPorcao)) : 'sem custo registrado'}</b></div>
    <div class="econ-row"><span>Custo da unidade (compra + embalagem)</span><b>${est(r(e.costPerPortion))}</b></div>` : `
    <div class="econ-row"><span>Custo total da receita${e.custoCompleto ? '' : ' (parcial conhecido)'}${p.temEstimativa ? ' <span class="tag estimativa">com estimativa</span>' : ''}</span><b>${est(r(e.total))}</b></div>
    <div class="econ-row"><span>Embalagem por pote (pote, tampa, sacola, talher)</span><b>${e.custoEmbalagemPorPorcao != null ? est(r(e.custoEmbalagemPorPorcao)) : 'sem custo registrado'}</b></div>
    <div class="econ-row"><span>Custo por pote (receita + embalagem)</span><b>${est(r(e.costPerPortion))}</b></div>`}
    ${p.preparacao ? '' : cmvComparativo(p)}
    <p class="min">${p.industrializado
      ? `Preço ideal = preço de prateleira para a margem bater o alvo de ${String(p.marginTarget || 40).replace('.', ',')}% sobre o líquido; no iFood já desconta o desconto total${p.canais && p.canais.ifood && !p.canais.ifood.descontoConfirmado ? ' (hipótese, ainda não confirmado no repasse)' : ''}. Compra nova do item pronto recalcula custo, margem e preço ideal na hora.`
      : `Preço ideal = preço de prateleira para o CMV bater a meta de ${String(e.cmvTarget).replace('.', ',')}%; no iFood já desconta o desconto total${p.canais && p.canais.ifood && !p.canais.ifood.descontoConfirmado ? ' (hipótese, ainda não confirmado no repasse)' : ''}. Compra nova de qualquer ingrediente recalcula custo, CMV e preço ideal na hora.`}</p>
    ${e.custoCompleto ? '' : `<p class="min">⚠ ${p.industrializado ? 'Sem margem nem preço ideal ainda: falta o preço de compra (veja acima).' : 'Sem CMV nem preço ideal ainda: falta abastecer a ficha (veja acima).'} Nenhum número foi inventado.</p>`}
  </div>`;
}

function openFicha(id) {
  const p = S.fichas.products.find((x) => x.id === id);
  if (!p) return;
  const manager = hasPerm('precos');
  const list = p.ingredients.length
    ? p.ingredients.map((x) => {
        const st = x.status ? ING_STATUS[x.status] : null;
        return `
          <div class="row">
            <div>
              <div class="name">${esc(x.name)} ${st ? `<span class="${st.cls}">${st.label}</span>` : '<span class="tag">sem marcação hoje</span>'}${x.componentType === 'preparacao' ? ' <span class="tag">preparação (sub-receita)</span>' : ''}${x.perPortion ? ' <span class="tag">embalagem/porção</span>' : ''}${x.semQuantidade ? ' <span class="tag orange">sem quantidade</span>' : ''}${x.semCusto ? ' <span class="tag red">sem custo</span>' : ''}${x.custoEstimado ? ' <span class="tag estimativa">preço de mercado (estimativa)</span>' : ''}</div>
              <div class="min">${esc(x.quantity || 'quantidade não informada')}${x.cost != null ? ` · custo ${x.custoEstimado ? `<span class="estimativa">${money(x.cost)}</span>` : money(x.cost)}` : ''}${x.minimum ? ` · mínimo: ${esc(x.minimum)}` : ''} · ${esc(sectorLabel(x.sector))}</div>
              ${manager ? `<div class="min${x.custoEstimado ? ' estimativa' : ''}">${x.itemCost > 0 ? `custo atual ${money(x.itemCost)}/${esc(x.itemUnit)}` : 'sem custo registrado'}${x.custoEstimado ? ` · estimativa: ${esc(x.mercadoFonte || 'preço de mercado')} — a compra real substitui` : x.ultimaCompra ? ` · última compra ${fmtDate(x.ultimaCompra.data)}${x.ultimaCompra.fornecedor ? ` · ${esc(x.ultimaCompra.fornecedor)}` : ''} · ${money(x.ultimaCompra.precoUnitario)}/${esc(x.ultimaCompra.unidade)}` : ' · nenhuma compra registrada'}${!x.custoEstimado && x.custoOrigem ? ` · origem: ${esc(x.custoOrigem)}` : ''}</div>` : ''}
            </div>
          </div>`;
      }).join('')
    : '<p class="muted">Sem ingredientes.</p>';
  openModal(
    p.name,
    `
    ${p.industrializado ? '<p class="muted"><span class="tag">industrializado</span> Comprado pronto, sem fabricação e sem receita: só preço de compra, preço de venda, margem e preço ideal.</p>'
      : p.yieldQty ? `<p class="muted">Rende <b>${p.yieldQty} ${esc(p.yieldUnit)}</b>${p.portionQty ? ` · porção de <b>${p.portionQty} ${esc(p.portionUnit)}</b>` : ''}</p>` : ''}
    ${p.receitaEstimada ? '<p><span class="tag estimativa">receita estimada — provisória: confirmar quantidades com a cozinha antes de mexer em preço</span></p>' : ''}
    ${p.notes ? `<p class="muted">${esc(p.notes)}</p>` : ''}
    ${p.recipeText !== undefined ? `<div class="card pad"><div class="name">📖 Receita completa — só administradores</div>${p.recipeText ? `<div class="notice-text">${esc(p.recipeText)}</div>` : '<div class="min">⚠ Receita completa ainda não escrita</div>'}</div>` : ''}
    ${(p.faltas || []).length ? `<div class="card pad"><div class="name">⚠ ${p.industrializado ? 'Pendências' : 'Falta abastecer'}</div>${p.faltas.map((f) => `<div class="min">• ${esc(f)}</div>`).join('')}</div>` : (manager ? `<p><span class="tag green">✓ ${p.industrializado ? 'com preço de compra e de venda' : 'ficha completa'}</span></p>` : '')}
    ${economicsPanel(p)}
    <p class="muted">${p.industrializado ? 'Item comprado pronto e embalagem:' : 'Situação dos ingredientes hoje (pelo checklist):'}</p>
    ${list}
    ${manager
      ? `<div class="btns">
           ${p.industrializado ? '' : `<button type="button" class="btn primary block" data-act="produceFicha" data-id="${p.id}">📣 Mandar a produção fazer</button>`}
           <button type="button" class="btn block" data-act="editFicha" data-id="${p.id}">✏️ Editar ${p.industrializado ? 'produto' : 'ficha'}</button>
         </div>`
      : ''}
    `,
    async () => {},
    'Fechar'
  );
}

Object.assign(VIEWS, { fichas: viewFichas });

// Notas de compra: a foto é reduzida no celular (até 1280 px, JPEG) antes de ir ao servidor
function reduzirFoto(file, maxLado = 1280, qualidade = 0.7) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, maxLado / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', qualidade));
    };
    img.onerror = () => reject(new Error('Não foi possível ler a foto'));
    img.src = URL.createObjectURL(file);
  });
}

function notasHtml(notas, configurado) {
  if (!configurado) return '<p class="muted">Armazenamento de notas não configurado. Peça ao administrador para conferir o Supabase no Render.</p>';
  if (!notas.length) return '<p class="muted">Nenhuma nota guardada ainda.</p>';
  return notas.map((n) => `
    <div class="row">
      <div>
        <div class="name">${n.note ? esc(n.note) : 'Nota sem observação'}</div>
        <div class="when">${fmtDateTime(n.createdAt)} · ${esc(n.byName)} · ${n.kb} KB</div>
      </div>
      <div class="btns">
        <button class="btn small" data-act="notaVer" data-id="${n.id}">Ver</button>
        <button class="btn small danger" data-act="notaExcluir" data-id="${n.id}">Excluir</button>
      </div>
    </div>`).join('');
}

Object.assign(ACT, {
  openFicha: (el) => openFicha(el.dataset.id),

  notaNova: () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.capture = 'environment';
    input.onchange = async () => {
      const file = input.files[0];
      if (!file) return;
      try {
        const photo = await reduzirFoto(file);
        const note = prompt('Observação (fornecedor, data), se quiser:', '') || '';
        await api('POST', '/api/notas', { photo, note });
        toast('Nota guardada');
      } catch (err) {
        toast(err.message);
      }
    };
    input.click();
  },

  notasLista: async () => {
    const d = await api('GET', '/api/notas');
    openModal('Notas de compra', notasHtml(d.notas, d.configured), async () => {}, 'Fechar');
  },

  notaVer: async (el) => {
    const d = await api('GET', `/api/notas/${el.dataset.id}/link`);
    window.open(d.url, '_blank');
  },

  notaExcluir: async (el) => {
    if (!confirm('Excluir esta nota? A foto some do armazenamento e não dá para desfazer.')) return;
    await api('DELETE', `/api/notas/${el.dataset.id}`);
    toast('Nota excluída');
    const d = await api('GET', '/api/notas');
    closeModal();
    openModal('Notas de compra', notasHtml(d.notas, d.configured), async () => {}, 'Fechar');
  },


  guiadoOpen: (el) => {
    const x = (S.guiado?.principais || []).find((g) => g.ficha && g.ficha.id === el.dataset.id);
    const p = x?.ficha || (S.fichas?.products || []).find((y) => y.id === el.dataset.id);
    if (!p) return;
    const f = {
      id: p.id, name: p.name, yieldText: p.yieldText, notes: p.notes,
      yieldQty: p.yieldQty, yieldUnit: p.yieldUnit,
      portionQty: p.portionQty, portionUnit: p.portionUnit,
      cmvTarget: p.cmvTarget, kind: p.kind || 'manipulado', marginTarget: p.marginTarget || 40, salePrice: p.salePrice, salePriceIfood: p.salePriceIfood,
      recipeEstimated: !!p.receitaEstimada, ingredients: p.ingredients.map((i) => ({ itemId: i.itemId, subProductId: i.subProductId, name: i.name, cost: i.cost, qtyNum: i.qtyNum, qtyUnit: i.qtyUnit, perPortion: i.perPortion })),
    };
    openModal(`Abastecer — ${x ? x.rotulo : p.name}`, `
      <p class="muted">Preencha quantidade de cada ingrediente, rendimento da receita, porção e preço WhatsApp. O que ficar vazio continua marcado como falta, sem número inventado.</p>
      ${(p.faltas || []).length ? `<div class="card pad"><div class="name">⚠ Falta abastecer</div>${p.faltas.map((falta) => `<div class="min">• ${esc(falta)}</div>`).join('')}</div>` : ''}
      ${fichaForm(f)}`, async (fd) => {
      const body = fichaBody(fd);
      const r = await api('PUT', `/api/admin/fichas/${f.id}/guiado`, body);
      S.guiado = r.guiado;
      await loadTab('fichas');
    }, 'Salvar abastecimento');
    setTimeout(recalcFichaForm, 0);
  },

  embTetoSalvar: async () => {
    const valor = document.getElementById('embTeto')?.value;
    if (valor === '' || valor == null) { toast('Informe o teto semanal ou toque em Remover teto', 'error'); return; }
    const r = await api('PUT', '/api/admin/embalagem/teto', { tetoSemanal: valor });
    S.embalagem = r.embalagem;
    toast('Teto semanal salvo');
    render();
  },
  embTetoRemover: async () => {
    if (!confirm('Remover o teto semanal de embalagem? A trava de compra deixa de valer.')) return;
    const r = await api('PUT', '/api/admin/embalagem/teto', { tetoSemanal: null });
    S.embalagem = r.embalagem;
    toast('Teto removido');
    render();
  },
  embContagemSalvar: async () => {
    const contagens = [...document.querySelectorAll('.emb-contagem')]
      .filter((i) => i.value !== '')
      .map((i) => ({ itemId: i.dataset.item, quantidadeFisica: i.value }));
    if (!contagens.length) { toast('Informe a quantidade contada de pelo menos um item', 'error'); return; }
    const ajustarEstoque = !!document.getElementById('embAjustar')?.checked;
    await api('POST', '/api/embalagem/contagem', { data: S.embalagemDate, contagens, ajustarEstoque });
    toast('Contagem física salva');
    await loadTab('items');
    render();
  },
  audContagemSalvar: async () => {
    const contagens = [...document.querySelectorAll('.aud-contagem')]
      .filter((i) => i.value !== '')
      .map((i) => ({ itemId: i.dataset.item, quantidadeFisica: i.value }));
    if (!contagens.length) { toast('Informe a quantidade contada de pelo menos um item', 'error'); return; }
    const ajustarEstoque = !!document.getElementById('audAjustar')?.checked;
    const r = await api('POST', '/api/estoque/auditoria/contagem', { data: S.auditoriaDate, contagens, ajustarEstoque });
    const comDif = (r.contagens || []).filter((c) => c.diferenca !== 0).length;
    toast(`Auditoria salva: ${contagens.length} item(ns) contados, ${comDif} com diferença${ajustarEstoque ? ' · estoque ajustado' : ''}`);
    await loadTab('items');
    render();
  },
  embalagensSalvar: async () => {
    const inputs = [...document.querySelectorAll('.emb-custo')].filter((i) => i.value !== '');
    if (!inputs.length) { toast('Informe o custo de pelo menos uma embalagem', 'error'); return; }
    for (const input of inputs) {
      await api('PUT', `/api/admin/fichas/embalagens/${input.dataset.item}/custo`, { custo: input.value });
    }
    toast('Custos das embalagens salvos');
    await loadTab('fichas');
    render();
  },

  saveIfoodDesconto: async () => {
    const pct = Number(document.getElementById('ifoodDesconto').value);
    const confirmado = document.getElementById('ifoodConfirmado').checked;
    await api('PUT', '/api/admin/fichas/config', { ifoodDescontoPct: pct, confirmado });
    await loadTab('fichas');
    render();
  },
  fichaView: async (el) => {
    S.fichaView = el.dataset.key;
    await loadTab();
    render();
  },
  fichaGrupo: (el) => {
    S.fichaGrupo = el.dataset.key;
    render();
  },

  saveProducao: async () => {
    const date = document.querySelector('#prodDate')?.value || S.prodDate;
    const items = [...document.querySelectorAll('.prod-qty')]
      .map((input) => ({ productId: input.dataset.product, quantity: Number(input.value || 0) }))
      .filter((i) => i.quantity > 0);
    if (!items.length) { toast('Informe a quantidade de pelo menos um prato', 'error'); return; }
    await api('PUT', '/api/producao', { date, items });
    S.prodDate = date;
    toast('Produção salva');
    await loadTab();
    render();
  },

  deleteProducao: async () => {
    if (!S.producao?.plan) return;
    if (!confirm('Excluir a produção deste dia? As tarefas e compras já geradas não são apagadas.')) return;
    await api('DELETE', `/api/producao/${S.producao.plan.id}`);
    toast('Produção excluída');
    await loadTab();
    render();
  },

  prodAcoes: async (el) => {
    const plan = S.producao?.plan;
    if (!plan) return;
    const responsaveis = [...document.querySelectorAll('.prod-resp:checked')].map((c) => c.value);
    const body = el.dataset.kind === 'compras'
      ? { tarefas: false, compras: true }
      : { tarefas: true, compras: false, responsaveis };
    const r = await api('POST', `/api/producao/${plan.id}/acoes`, body);
    toast(r.tarefasCriadas ? `${r.tarefasCriadas} tarefa(s) criada(s)` :
      r.comprasCriadas ? `${r.comprasCriadas} compra(s) lançada(s)` : 'Já tinha sido gerado');
    await loadTab();
    render();
  },

  newFicha: () => {
    openModal('Nova ficha técnica', fichaForm(null), async (fd) => {
      await api('POST', '/api/admin/fichas', fichaBody(fd));
      await loadTab();
    });
  },

  editFicha: (el) => {
    const p = S.fichas.products.find((x) => x.id === el.dataset.id);
    const f = {
      id: p.id,
      name: p.name,
      yieldText: p.yieldText,
      notes: p.notes,
      yieldQty: p.yieldQty,
      yieldUnit: p.yieldUnit,
      portionQty: p.portionQty,
      portionUnit: p.portionUnit,
      cmvTarget: p.cmvTarget,
      kind: p.kind || 'manipulado',
      marginTarget: p.marginTarget || 40,
      salePrice: p.salePrice,
      salePriceIfood: p.salePriceIfood,
      recipeEstimated: !!p.receitaEstimada, recipeText: p.recipeText, ingredients: p.ingredients.map((x) => ({ itemId: x.itemId, subProductId: x.subProductId, name: x.name, cost: x.cost, qtyNum: x.qtyNum, qtyUnit: x.qtyUnit, perPortion: x.perPortion })),
    };
    openModal('Editar ficha técnica', fichaForm(f), async (fd) => {
      await api('PUT', `/api/admin/fichas/${f.id}`, fichaBody(fd));
      await loadTab();
    });
  },

  addIng: () => {
    document.querySelector('#ingList')?.insertAdjacentHTML('beforeend', ingRow('', '', 'g'));
    recalcFichaForm();
  },

  produceFicha: async (el) => {
    const p = S.fichas.products.find((x) => x.id === el.dataset.id);
    if (!confirm(`Mandar a produção fazer "${p.name}"? Vai aparecer como tarefa de hoje para o setor Produção Cozinha.`)) return;
    await api('POST', `/api/fichas/${p.id}/produzir`, { urgent: false });
    closeModal();
    toast('Tarefa enviada para a produção');
    await loadTab();
    render();
  },

  deleteFicha: async (el) => {
    if (!confirm('Excluir esta ficha técnica? Não dá para desfazer. As tarefas já criadas não são apagadas.')) return;
    await api('DELETE', `/api/admin/fichas/${el.dataset.id}`);
    closeModal();
    toast('Ficha excluída');
    await loadTab();
    render();
  },
});

// ================= presença (somente administrador; uso interno) =================
Object.assign(ACTION_LABELS, {
  presenca_marcada: 'Marcou presença',
  presenca_limpa: 'Limpou marcação de presença',
  freelancer_criado: 'Cadastrou freelancer',
  freelancer_editado: 'Editou freelancer',
  freelancer_desativado: 'Desativou freelancer',
});

function fmtQty(v) { const n = Number(v || 0); return Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/0+$/, '').replace(/\.$/, '').replace('.', ','); }
const money = (v) => `R$ ${Number(v || 0).toFixed(2).replace('.', ',')}`;

function presSeg() {
  const opts = [
    ['dia', 'Dia'],
    ['freelas', 'Freelancers'],
    ['relatorio', 'Relatório'],
  ];
  return `<div class="seg">${opts
    .map(([k, l]) => `<button class="${S.presencaView === k ? 'on' : ''}" data-act="presView" data-key="${k}">${l}</button>`)
    .join('')}</div>`;
}

function presStatusBtns(type, id, status) {
  const b = (st, label, cls) =>
    `<button class="btn small ${cls} ${status === st ? 'on' : ''}" data-act="presMark" data-type="${type}" data-id="${id}" data-status="${st}">${label}</button>`;
  return `<div class="btns">${b('presente', '✓ Presente', 'ok')}${b('ausente', '✕ Ausente', '')}${b('falta', '⚠ Faltou', 'buy')}</div>`;
}

// Motivo da falta (ex.: não avisou, avisou em cima da hora). Salva ao sair do campo.
function presFaltaNote(type, id, status, note) {
  if (status !== 'falta') return '';
  return `<div class="extra"><input id="pnote-${type}-${id}" value="${esc(note || '')}" placeholder="Motivo da falta (ex.: não avisou)" aria-label="Motivo da falta"></div>`;
}

const PRES_STATUS_TEXT = { presente: 'presente', ausente: 'ausente', falta: 'faltou' };

// Turno pelo horário de entrada: antes das 12:00 é manhã, a partir daí é tarde
const TURNO_ORDER = ['Turno da manhã', 'Turno da tarde', 'Sem horário cadastrado'];
function turnoOf(p) {
  const tin = p.timeIn || p.shiftIn || '';
  if (!tin) return 'Sem horário cadastrado';
  return Number(tin.slice(0, 2)) < 12 ? 'Turno da manhã' : 'Turno da tarde';
}

function presHorarioLine(p) {
  const i = p.timeIn || p.shiftIn || '';
  const o = p.timeOut || p.shiftOut || '';
  return i || o ? `🕒 Entrada ${i || '—'} · Saída ${o || '—'}` : '🕒 sem horário cadastrado';
}

// Horário do dia (já vem preenchido com o horário do cadastro; pode ser ajustado)
function presTimeInputs(type, id, p) {
  return `
  <div class="extra">
    <input type="time" id="tin-${type}-${id}" value="${esc(p.timeIn || p.shiftIn || '')}" aria-label="Entrada" data-pres-time="${type}|${id}">
    <input type="time" id="tout-${type}-${id}" value="${esc(p.timeOut || p.shiftOut || '')}" aria-label="Saída" data-pres-time="${type}|${id}">
  </div>`;
}

function presFuncRow(e) {
  return `
  <article class="item ${e.status === 'presente' ? 'st-tem' : e.status === 'falta' ? 'st-urgent' : ''}">
    <div class="name">${esc(e.name)}</div>
    <div class="min">${presHorarioLine(e)}</div>
    <div class="min">${PRES_STATUS_TEXT[e.status] || 'sem marcação'}${e.note && e.status !== 'falta' ? ` · ${esc(e.note)}` : ''}</div>
    ${presStatusBtns('funcionario', e.id, e.status)}
    ${e.status === 'presente' ? presTimeInputs('funcionario', e.id, e) : ''}
    ${presFaltaNote('funcionario', e.id, e.status, e.note)}
  </article>`;
}

function presFreeRow(f) {
  const amount = f.amount ?? f.defaultAmount;
  return `
  <article class="item ${f.status === 'presente' ? 'st-tem' : ''}">
    <div class="name">${esc(f.name)} ${f.status === 'presente' ? `<span class="tag green">${money(f.amount)}</span>` : ''}</div>
    <div class="min">${f.phone ? `📱 ${esc(f.phone)}` : ''}${f.address ? ` · 📍 ${esc(f.address)}` : ''}</div>
    <div class="min">${presHorarioLine(f)}</div>
    ${presStatusBtns('freelancer', f.id, f.status)}
    ${presFaltaNote('freelancer', f.id, f.status, f.note)}
    ${f.status === 'presente' ? `
      ${presTimeInputs('freelancer', f.id, f)}
      <div class="extra">
        <input id="amt-${f.id}" type="number" min="0" step="0.01" inputmode="decimal" value="${amount ?? ''}" aria-label="Valor do dia" data-pres-save="${f.id}">
        <input id="note-${f.id}" value="${esc(f.note || '')}" placeholder="ex.: feriado, domingo, bônus" aria-label="Observação" data-pres-save="${f.id}">
      </div>` : ''}
  </article>`;
}

function viewPresenca() {
  if (S.presencaView === 'relatorio') return `${presSeg()}${viewPresRelatorio()}`;
  if (S.presencaView === 'freelas') return `${presSeg()}${viewFreelas()}`;
  const d = S.presenca;
  if (!d) return `${presSeg()}<p class="muted pad">Carregando…</p>`;
  const isToday = d.date === todayISO();
  const presentesF = d.freelancers.filter((f) => f.status === 'presente');
  const totalDia = presentesF.reduce((s, f) => s + (f.amount || 0), 0);
  return `
  <div class="pad-top">
    <div class="cabecalho-tela"><h2>Presença</h2></div>
    <p class="muted">Uso interno do administrador. Este registro não é ponto eletrônico.</p>
  </div>
  ${presSeg()}
  <div class="datebar">
    <button class="btn icon" data-act="presDay" data-delta="-1" aria-label="Dia anterior">‹</button>
    <input type="date" id="presDate" value="${esc(d.date)}">
    <button class="btn icon" data-act="presDay" data-delta="1" aria-label="Próximo dia">›</button>
    ${isToday ? '' : '<button class="btn small" data-act="presToday">Hoje</button>'}
  </div>
  <p class="muted">Freelancers presentes: <b>${presentesF.length}</b> · total do dia: <b>${money(totalDia)}</b></p>
  <div class="btns"><button class="btn small" data-act="presPrint" data-kind="dia">🖨️ Imprimir este dia (A4)</button></div>
  ${presTurnos(d)}`;
}

// Lista do dia separada por turno (funcionários e freelancers juntos)
function presTurnos(d) {
  const all = [
    ...d.employees.map((p) => ({ kind: 'funcionario', p })),
    ...d.freelancers.map((p) => ({ kind: 'freelancer', p })),
  ];
  if (!all.length) return '<p class="muted">Nenhum funcionário nem freelancer cadastrado. Cadastre em "Freelancers" ou na aba Usuários.</p>';
  return TURNO_ORDER.map((t) => {
    const list = all.filter((x) => turnoOf(x.p) === t);
    if (!list.length) return '';
    const presentes = list.filter((x) => x.p.status === 'presente').length;
    return `
    <section class="group">
      <h3>${t} <span>${presentes}/${list.length}</span></h3>
      ${list.map((x) => (x.kind === 'funcionario' ? presFuncRow(x.p) : presFreeRow(x.p))).join('')}
    </section>`;
  }).join('');
}

// Dados de uma marcação de presença; inclui o horário do dia se estiver na tela
function presBody(type, id, status) {
  const d = S.presenca;
  const body = { date: d.date, personType: type, personId: id, status };
  const tin = document.getElementById(`tin-${type}-${id}`);
  const tout = document.getElementById(`tout-${type}-${id}`);
  if (tin) body.timeIn = tin.value;
  if (tout) body.timeOut = tout.value;
  if (status === 'falta') {
    const motivo = document.getElementById(`pnote-${type}-${id}`);
    body.note = motivo ? motivo.value : '';
  }
  if (type === 'freelancer' && status === 'presente') {
    const amt = document.getElementById(`amt-${id}`);
    const note = document.getElementById(`note-${id}`);
    const row = d.freelancers.find((x) => x.id === id);
    body.amount = amt ? amt.value : row ? row.defaultAmount : 0;
    body.note = note ? note.value : '';
  }
  return body;
}

function viewFreelas() {
  const list = S.freelancersAdmin;
  if (!list) return '<p class="muted pad">Carregando…</p>';
  return `
  <div class="row-between pad-top cabecalho-tela">
    <h2>Freelancers</h2>
    <button class="btn primary small" data-act="newFreela">+ Novo</button>
  </div>
  <p class="muted">Cadastre nome, celular e endereço. O valor do dia é ajustado na aba Dia (feriado, domingo, bônus).</p>
  ${list.length ? list.map((f) => `
    <div class="row ${f.active ? '' : 'off'}" data-act="editFreela" data-id="${f.id}">
      <div style="min-width:0">
        <div class="name">${esc(f.name)} ${f.active ? '' : '<span class="tag red">inativo</span>'}</div>
        <div class="min">${f.phone ? `📱 ${esc(f.phone)}` : 'sem celular'} · valor padrão ${money(f.defaultAmount)}</div>
        ${f.address ? `<div class="min">📍 ${esc(f.address)}</div>` : ''}
        ${f.notes ? `<div class="min">${esc(f.notes)}</div>` : ''}
      </div>
    </div>`).join('') : '<div class="card pad center">Nenhum freelancer cadastrado.</div>'}
  `;
}

// Horário de trabalho (entrada e saída) de cada pessoa; aparece na presença e na impressão
function shiftFields(v) {
  return `
    <fieldset>
      <legend>Horário de trabalho (opcional)</legend>
      <div class="ing-row">
        <label>Entrada <input name="shiftIn" type="time" value="${esc(v.shiftIn || '')}"></label>
        <label>Saída <input name="shiftOut" type="time" value="${esc(v.shiftOut || '')}"></label>
      </div>
      <p class="muted">Ex.: manhã 07:00 às 15:00; tarde 16:00 às 23:00.</p>
    </fieldset>`;
}

function freelaForm(f) {
  const v = f || { name: '', phone: '', address: '', defaultAmount: 0, notes: '', active: true };
  return `
    <label>Nome <input name="name" required maxlength="100" value="${esc(v.name)}"></label>
    <label>Celular com WhatsApp <input name="phone" type="tel" inputmode="tel" maxlength="20" value="${esc(v.phone)}" placeholder="DDD + número"></label>
    <label>Endereço <input name="address" maxlength="200" value="${esc(v.address)}"></label>
    ${shiftFields(v)}
    <label>Valor padrão por dia (R$) <input name="defaultAmount" type="number" min="0" step="0.01" inputmode="decimal" value="${v.defaultAmount}"></label>
    <label><input type="checkbox" name="recipeEstimated" value="1" ${v.recipeEstimated ? 'checked' : ''}> Receita estimada/provisória (confirmar quantidades com a cozinha)</label>
    <label>Observações (opcional) <input name="notes" maxlength="300" value="${esc(v.notes)}" placeholder="ex.: bom na cozinha"></label>
    ${photoFieldset(v.hasPhoto, 'freelancer', f ? f.id : '')}
    ${f ? `<label class="chk"><input type="checkbox" name="active" ${v.active ? 'checked' : ''}> Ativo</label>` : ''}
  `;
}

// Foto do cadastro: só com autorização da pessoa; uso interno (visível só ao administrador)
function photoFieldset(hasPhoto, type, id) {
  return `
  <fieldset>
    <legend>Foto do cadastro (opcional)</legend>
    <p class="muted">Tire ou escolha a foto só se a pessoa autorizar. Visível apenas para o administrador.</p>
    <div id="photoBox" class="photo-box"><span class="min">${hasPhoto ? 'Já existe uma foto guardada.' : 'Sem foto.'}</span></div>
    <div class="btns">
      <button type="button" class="btn small" data-act="pickPhoto" data-mode="camera">📷 Tirar foto</button>
      <button type="button" class="btn small" data-act="pickPhoto" data-mode="gallery">🖼️ Galeria</button>
      ${hasPhoto && id ? `<button type="button" class="btn small" data-act="viewPhoto" data-type="${type}" data-id="${id}">👁 Ver foto</button>` : ''}
      <button type="button" class="btn small danger" data-act="removePhoto">Remover foto</button>
    </div>
    <label class="chk"><input type="checkbox" name="photoConsent"> A pessoa autorizou guardar esta foto no cadastro, para uso interno da empresa</label>
    <input type="hidden" name="photoAction" id="photoAction" value="keep">
    <input type="hidden" name="photo" id="photoData" value="">
  </fieldset>`;
}

// Reduz a imagem no celular (JPEG, lado maior de 640 px) antes de enviar
function resizeImage(file, max = 640) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.7));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Não foi possível abrir essa imagem'));
    };
    img.src = url;
  });
}

function photoPart(fd) {
  const act = fd.get('photoAction') || 'keep';
  return {
    photo: act === 'keep' ? undefined : act === 'remove' ? '' : fd.get('photo'),
    photoConsent: fd.has('photoConsent'),
  };
}

function viewPresRelatorio() {
  const r = S.presencaReport;
  const range = S.presencaRange;
  const form = `
  <form id="presReportForm" class="card pad form pad-top">
    <div class="rel-cabecalho bleed"><h2>Relatório de presença</h2><span class="rel-empresa">${esc(S.user.companyName || '')} · ${esc(companyCnpjText(S.user))}</span></div>
    <div class="rel-datas">
      <label>De <input name="from" type="date" required value="${esc(range.from)}"></label>
      <label>Até <input name="to" type="date" required value="${esc(range.to)}"></label>
    </div>
    <button class="btn primary block" type="submit">Gerar relatório</button>
  </form>`;
  if (!r) return `${form}<p class="muted pad">Escolha o período e gere o relatório.</p>`;
  const totalGeral = r.freelancers.reduce((s, f) => s + f.total, 0);
  const byDay = presDayGroups(r);
  return `${form}
  <div class="btns"><button class="btn" data-act="presPrint" data-kind="periodo">🖨️ Imprimir relatório (A4)</button></div>
  <section class="group">
    <h3>Por dia: quem veio <span>${byDay.length} dia(s)</span></h3>
    ${byDay.length ? byDay.map((g) => `
      <div class="card pad" style="margin:8px 0">
        <div class="name">${fmtDate(g.date)} <span class="tag">${g.people.length} pessoa(s)</span></div>
        ${g.people.map((p) => `<div class="when">${esc(p.name)} · ${p.tipo}${p.valor != null ? ` · ${money(p.valor)}` : ''}${p.obs ? ` · ${esc(p.obs)}` : ''}</div>`).join('')}
      </div>`).join('') : '<p class="muted">Nenhuma presença no período.</p>'}
  </section>
  <section class="group">
    <h3>Faltas <span>${(r.absences || []).length}</span></h3>
    ${(r.absences || []).length ? (r.absences || []).map((a) => `
      <div class="card pad" style="margin:8px 0">
        <div class="name">${fmtDate(a.date)} · ${esc(a.name)} <span class="tag orange">faltou</span></div>
        ${a.note ? `<div class="when">${esc(a.note)}</div>` : ''}
      </div>`).join('') : '<p class="muted">Nenhuma falta no período.</p>'}
  </section>
  <section class="group">
    <h3>Freelancers <span>${money(totalGeral)}</span></h3>
    ${r.freelancers.length ? r.freelancers.map((f) => `
      <div class="card pad" style="margin:8px 0">
        <div class="name">${esc(f.name)} <span class="tag green">${money(f.total)}</span></div>
        <div class="min">${f.days} dia(s)${f.phone ? ` · 📱 ${esc(f.phone)}` : ''}</div>
        ${f.entries.map((e) => `<div class="when">${fmtDate(e.date)} · ${money(e.amount)}${e.note ? ` · ${esc(e.note)}` : ''}</div>`).join('')}
      </div>`).join('') : '<p class="muted">Nenhum freelancer presente no período.</p>'}
  </section>
  <section class="group">
    <h3>Funcionários <span>${r.employees.length}</span></h3>
    ${r.employees.length ? r.employees.map((e) => `
      <div class="card pad" style="margin:8px 0">
        <div class="name">${esc(e.name)} <span class="tag">${e.days} dia(s)</span></div>
        <div class="when">${e.dates.map((d) => fmtDate(d)).join(' · ')}</div>
      </div>`).join('') : '<p class="muted">Nenhuma presença marcada no período.</p>'}
  </section>`;
}

Object.assign(VIEWS, { presenca: viewPresenca });

Object.assign(ACT, {
  pickPhoto: (el) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    if (el.dataset.mode === 'camera') inp.setAttribute('capture', 'environment');
    inp.addEventListener('change', async () => {
      const file = inp.files && inp.files[0];
      if (!file) return;
      try {
        const dataUrl = await resizeImage(file);
        document.getElementById('photoData').value = dataUrl;
        document.getElementById('photoAction').value = 'set';
        document.getElementById('photoBox').innerHTML =
          `<img class="photo-preview" src="${dataUrl}" alt="Foto nova"><div class="min">Nova foto (será guardada ao salvar)</div>`;
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    inp.click();
  },

  removePhoto: () => {
    document.getElementById('photoAction').value = 'remove';
    document.getElementById('photoData').value = '';
    document.getElementById('photoBox').innerHTML = '<span class="min">A foto será removida ao salvar.</span>';
  },

  viewPhoto: async (el) => {
    const { photo } = await api('GET', `/api/admin/fotos/${el.dataset.type}/${el.dataset.id}`);
    document.getElementById('photoBox').innerHTML = photo
      ? `<img class="photo-preview" src="${photo}" alt="Foto do cadastro">`
      : '<span class="min">Sem foto.</span>';
  },

  presView: async (el) => {
    S.presencaView = el.dataset.key;
    if (S.presencaView === 'relatorio' && !S.presencaReport) await loadPresReport();
    if (S.presencaView !== 'dia' && !S.freelancersAdmin) await loadTab();
    render();
  },

  presDay: async (el) => {
    S.presencaDate = shiftDate(S.presenca.date, Number(el.dataset.delta));
    await loadTab();
    render();
  },

  presToday: async () => {
    S.presencaDate = todayISO();
    await loadTab();
    render();
  },

  presMark: async (el) => {
    const { type, id, status } = el.dataset;
    const d = S.presenca;
    const row = type === 'funcionario' ? d.employees.find((x) => x.id === id) : d.freelancers.find((x) => x.id === id);
    const next = row.status === status ? null : status;
    await api('PUT', '/api/admin/presenca', presBody(type, id, next));
    await loadTab();
    render();
  },

  newFreela: () => {
    openModal('Novo freelancer', freelaForm(null), async (fd) => {
      await api('POST', '/api/admin/freelancers', freelaBody(fd));
      await loadTab();
    });
  },

  editFreela: (el) => {
    const f = S.freelancersAdmin.find((x) => x.id === el.dataset.id);
    openModal('Editar freelancer', freelaForm(f), async (fd) => {
      await api('PUT', `/api/admin/freelancers/${f.id}`, { ...freelaBody(fd), active: fd.has('active') });
      await loadTab();
    });
  },
});

function freelaBody(fd) {
  return {
    ...photoPart(fd),
    name: fd.get('name'),
    phone: fd.get('phone') || '',
    address: fd.get('address') || '',
    defaultAmount: Number(fd.get('defaultAmount') || 0),
    notes: fd.get('notes') || '',
    shiftIn: fd.get('shiftIn') || '',
    shiftOut: fd.get('shiftOut') || '',
  };
}

async function loadPresReport() {
  const r = S.presencaRange;
  S.presencaReport = await api('GET', `/api/admin/presenca/relatorio?from=${r.from}&to=${r.to}`);
}

// Data da presença e valores do freelancer salvos ao mudar um campo
document.addEventListener('change', async (e) => {
  const el = e.target;
  try {
    if (el.id === 'presDate') {
      S.presencaDate = el.value || todayISO();
      await loadTab();
      render();
    } else if (el.dataset.presSave) {
      const id = el.dataset.presSave;
      await api('PUT', '/api/admin/presenca', presBody('freelancer', id, 'presente'));
      await loadTab();
      render();
    } else if (el.dataset.presTime) {
      const [type, id] = el.dataset.presTime.split('|');
      await api('PUT', '/api/admin/presenca', presBody(type, id, 'presente'));
      await loadTab();
      render();
    }
  } catch (err) {
    toast(err.message, 'error');
  }
});

document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'presReportForm') return;
  e.preventDefault();
  const fd = new FormData(e.target);
  S.presencaRange = { from: fd.get('from'), to: fd.get('to') };
  try {
    await loadPresReport();
    render();
  } catch (err) {
    toast(err.message, 'error');
  }
});

// ================= presença: quem veio em cada dia =================
function presDayGroups(r) {
  const map = new Map();
  const add = (date, item) => {
    if (!map.has(date)) map.set(date, []);
    map.get(date).push(item);
  };
  r.employees.forEach((e) => e.dates.forEach((d) => add(d, { name: e.name, tipo: 'Funcionário', valor: null, obs: '' })));
  r.freelancers.forEach((f) => f.entries.forEach((x) => add(x.date, { name: f.name, tipo: 'Freelancer', valor: x.amount, obs: x.note })));
  return [...map.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, people]) => ({ date, people: people.sort((a, b) => a.name.localeCompare(b.name)) }));
}

// ================= impressos (A4) e exportação para Excel (CSV) =================
const PRINT_TEMPLATES = [
  { key: 'presenca-dia', label: 'Presença do dia', kind: 'date', adminOnly: true },
  { key: 'presenca-periodo', label: 'Presença e freelancers do período', kind: 'range', adminOnly: true },
  { key: 'pedido', label: 'Pedido de compras (lista atual)', kind: 'none' },
  { key: 'retorno', label: 'Retorno das compras', kind: 'days' },
  { key: 'tarefas', label: 'Tarefas do dia', kind: 'date' },
  { key: 'fichas', label: 'Fichas técnicas', kind: 'none' },
  { key: 'vigilancia', label: 'Câmara fria: relatório para vigilância sanitária', kind: 'range' },
  { key: 'manutencao', label: 'Manutenção dos equipamentos', kind: 'range' },
];

const csvNum = (v) => (v == null || v === '' ? '' : Number(v).toFixed(2).replace('.', ','));
const SIT = { presente: 'Presente', ausente: 'Ausente', falta: 'Faltou' };

function paperHeader(title, subtitle) {
  return `
  <header class="paper-head">
    <div>
      <h1>${esc(S.user.companyName || 'Empresa')}</h1>
      <div class="paper-sub">${esc(title)}</div>
    </div>
    <div class="paper-sub right">${esc(subtitle)}<br>Emitido em ${new Date().toLocaleString('pt-BR')}</div>
  </header>`;
}

function paperTable(headers, rows) {
  if (!rows.length) return '<p class="paper-muted">Nada para mostrar.</p>';
  return `<table>
    <thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c ?? ''}</td>`).join('')}</tr>`).join('')}</tbody>
  </table>`;
}

const paperSign = (label) => `<div class="paper-sign">${esc(label)}: ______________________________________________</div>`;

function csvText(rows) {
  const cell = (v) => {
    const s = String(v ?? '');
    return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
}

// Gerador de PDF carregado sob demanda (só quando a pessoa pede um PDF)
const PDF_SCRIPTS = [
  'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
];
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Não foi possível preparar o PDF. Verifique a internet e tente de novo.'));
    document.head.appendChild(s);
  });
}

// Monta o PDF A4 a partir da folha que está na tela (mesmo visual da impressão)
async function reportPdfFile() {
  if (!window.html2canvas) await loadScript(PDF_SCRIPTS[0]);
  if (!window.jspdf) await loadScript(PDF_SCRIPTS[1]);
  const area = document.getElementById('printArea');
  if (!area || !S.impHtml) throw new Error('Gere a folha antes de criar o PDF');
  const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  await doc.html(area, {
    x: 10,
    y: 10,
    width: 190,
    windowWidth: 760,
    autoPaging: 'text',
    html2canvas: { scale: 0.3, useCORS: true },
  });
  const name = S.impFile.replace(/\.csv$/, '.pdf');
  return new File([doc.output('blob')], name, { type: 'application/pdf' });
}

function downloadFile(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

// Baixa o PDF (computador) ou abre o menu de compartilhar do celular com o PDF (WhatsApp, e-mail etc.)
async function shareReport() {
  const title = S.impFile.replace(/\.csv$/, '').replace(/[-_]/g, ' ');
  toast('Gerando o PDF…');
  let file;
  try {
    file = await reportPdfFile();
  } catch (err) {
    return toast(err.message, 'error');
  }
  try {
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ title, files: [file] });
      return;
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return; // a pessoa cancelou
  }
  downloadFile(file);
  toast('PDF baixado. Anexe o arquivo no WhatsApp ou imprima.');
}

async function downloadPdf() {
  toast('Gerando o PDF…');
  try {
    downloadFile(await reportPdfFile());
  } catch (err) {
    toast(err.message, 'error');
  }
}

function downloadCsv(name, rows) {
  const text = csvText(rows);
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

// Monta a folha (HTML) e as linhas do CSV a partir dos dados do sistema
async function buildPrint(key) {
  if (key === 'presenca-dia') {
    const d = await api('GET', `/api/admin/presenca?date=${S.impDate}`);
    // Só quem esteve presente entra na folha: ausentes e sem marcação não são impressos
    const horario = (p) => `${p.timeIn || p.shiftIn || '—'} às ${p.timeOut || p.shiftOut || '—'}`;
    const todos = [
      ...d.employees.map((e) => ({ name: e.name, tipo: 'Funcionário', sit: e.status, valor: null, obs: e.note, hor: horario(e), turno: turnoOf(e) })),
      ...d.freelancers.map((f) => ({ name: f.name, tipo: 'Freelancer', sit: f.status, valor: f.status === 'presente' ? f.amount : null, obs: f.note, hor: horario(f), turno: turnoOf(f) })),
    ];
    // Ordena por turno (manhã, tarde, sem horário) e depois por nome
    const rows = todos
      .filter((r) => r.sit === 'presente')
      .sort((a, b) => TURNO_ORDER.indexOf(a.turno) - TURNO_ORDER.indexOf(b.turno) || a.name.localeCompare(b.name));
    const total = d.freelancers.filter((f) => f.status === 'presente').reduce((s, f) => s + (f.amount || 0), 0);
    const freelasPresentes = rows.filter((r) => r.tipo === 'Freelancer').length;
    const html = `
      ${paperHeader('Presença do dia', fmtDate(d.date))}
      <p class="paper-sum">Presentes: <b>${rows.length}</b> (${rows.length - freelasPresentes} funcionário(s) e ${freelasPresentes} freelancer(s)) · Total pago a freelancers no dia: <b>${money(total)}</b></p>
      <p class="paper-muted">Só são listadas as pessoas que estiveram presentes neste dia.</p>
      ${paperTable(['Nome', 'Turno', 'Horário', 'Tipo', 'Valor', 'Observação'],
        rows.map((r) => [esc(r.name), esc(r.turno), esc(r.hor), r.tipo, r.valor != null ? money(r.valor) : '', esc(r.obs || '')]))}
      ${paperSign('Responsável pelo registro')}`;
    const csv = [['Nome', 'Turno', 'Entrada e saída', 'Tipo', 'Valor (R$)', 'Observação'],
      ...rows.map((r) => [r.name, r.turno, r.hor, r.tipo, csvNum(r.valor), r.obs || ''])];
    // (CSV também só com os presentes)
    return { html, csv, file: `presenca-${d.date}.csv` };
  }

  if (key === 'presenca-periodo') {
    const { from, to } = S.impRange;
    const r = await api('GET', `/api/admin/presenca/relatorio?from=${from}&to=${to}`);
    const days = presDayGroups(r);
    const totalGeral = r.freelancers.reduce((s, f) => s + f.total, 0);
    const html = `
      ${paperHeader('Presença do período', `${fmtDate(from)} a ${fmtDate(to)}`)}
      <h2 class="paper-h2">Freelancers</h2>
      ${paperTable(['Nome', 'Celular', 'Dias', 'Total'],
        r.freelancers.map((f) => [esc(f.name), esc(f.phone || '—'), f.days, money(f.total)]))}
      <p class="paper-sum">Total pago a freelancers no período: <b>${money(totalGeral)}</b></p>
      <h2 class="paper-h2">Funcionários</h2>
      ${paperTable(['Nome', 'Dias presentes'], r.employees.map((e) => [esc(e.name), e.days]))}
      <h2 class="paper-h2">Quem veio em cada dia</h2>
      ${paperTable(['Data', 'Pessoas presentes'],
        days.map((g) => [fmtDate(g.date), g.people.map((p) => `${esc(p.name)}${p.valor != null ? ` (${money(p.valor)})` : ''}`).join(', ')]))}
      ${paperSign('Conferido por')}`;
    const csv = [['Data', 'Nome', 'Tipo', 'Valor (R$)', 'Observação'],
      ...days.flatMap((g) => g.people.map((p) => [fmtDate(g.date), p.name, p.tipo, csvNum(p.valor), p.obs || ''])),
    ];
    return { html, csv, file: `presenca-${from}-a-${to}.csv` };
  }

  if (key === 'pedido') {
    const { purchases } = await api('GET', '/api/purchases');
    const groups = groupBy(purchases, (p) => p.sector);
    const html = `
      ${paperHeader('Pedido de compras', `${purchases.length} item(ns)`)}
      ${groups.map(([sector, list]) => `
        <h2 class="paper-h2">${esc(sectorLabel(sector))}</h2>
        ${paperTable(['Item', 'Quantidade', 'Mínimo', 'Pedido por', 'Data'],
          list.map((p) => [esc(p.name), esc(p.qty || '—'), esc(p.minimum || '—'), esc(p.requestedBy || '—'), fmtDate(p.date)]))}
      `).join('') || '<p class="paper-muted">Nenhum pedido em aberto.</p>'}
      ${paperSign('Recebido por')}`;
    const csv = [['Setor', 'Item', 'Quantidade', 'Mínimo', 'Pedido por', 'Data'],
      ...purchases.map((p) => [sectorLabel(p.sector), p.name, p.qty || '', p.minimum || '', p.requestedBy || '', fmtDate(p.date)])];
    return { html, csv, file: `pedido-compras-${todayISO()}.csv` };
  }

  if (key === 'retorno') {
    const f = await api('GET', `/api/requests/feedback?days=${S.impDays}`);
    const html = `
      ${paperHeader('Retorno das compras', `últimos ${f.days} dias`)}
      <h2 class="paper-h2">Comprados</h2>
      ${paperTable(['Item', 'Quantidade', 'Pedido em', 'Comprado em', 'Por'],
        f.bought.map((x) => [esc(x.name), esc(x.qty || '—'), fmtDate(x.date), fmtDateTime(x.boughtAt), esc(x.boughtBy || '—')]))}
      <h2 class="paper-h2">Pendentes</h2>
      ${paperTable(['Item', 'Quantidade', 'Pedido em', 'Setor'],
        f.pending.map((x) => [esc(x.name), esc(x.qty || '—'), fmtDate(x.date), esc(sectorLabel(x.sector))]))}`;
    const csv = [['Situação', 'Item', 'Quantidade', 'Pedido em', 'Comprado em', 'Por'],
      ...f.bought.map((x) => ['Comprado', x.name, x.qty || '', fmtDate(x.date), x.boughtAt || '', x.boughtBy || '']),
      ...f.pending.map((x) => ['Pendente', x.name, x.qty || '', fmtDate(x.date), '', '']),
    ];
    return { html, csv, file: `retorno-compras-${todayISO()}.csv` };
  }

  if (key === 'tarefas') {
    const b = await api('GET', `/api/tasks/board?date=${S.impDate}`);
    const html = `
      ${paperHeader('Tarefas do dia', fmtDate(b.date))}
      ${paperTable(['Tarefa', 'Responsável', 'Situação', 'Feito por / hora', 'Observação'],
        b.tasks.map((o) => [esc(o.title), esc(o.assignedName || sectorLabel(o.sector) || '—'),
          (TASK_STATUS[o.status] || TASK_STATUS.pendente).label,
          o.doneAt ? `${esc(o.doneBy || '')} · ${fmtDateTime(o.doneAt)}` : '—',
          esc(o.note || '')]))}`;
    const csv = [['Tarefa', 'Responsável', 'Situação', 'Feito por', 'Hora', 'Observação'],
      ...b.tasks.map((o) => [o.title, o.assignedName || sectorLabel(o.sector) || '', (TASK_STATUS[o.status] || TASK_STATUS.pendente).label,
        o.doneBy || '', o.doneAt ? fmtDateTime(o.doneAt) : '', o.note || ''])];
    return { html, csv, file: `tarefas-${b.date}.csv` };
  }

  if (key === 'fichas') {
    const { products } = await api('GET', '/api/fichas');
    const html = `
      ${paperHeader('Fichas técnicas', `${products.length} produto(s)`)}
      ${products.map((p) => `
        <h2 class="paper-h2">${esc(p.name)}${p.yieldText ? ` <span class="paper-muted">· rende ${esc(p.yieldText)}</span>` : ''}</h2>
        ${paperTable(['Ingrediente', 'Quantidade', 'Setor'],
          p.ingredients.map((x) => [esc(x.name), esc(x.quantity || '—'), esc(sectorLabel(x.sector))]))}
        ${p.notes ? `<p class="paper-muted">${esc(p.notes)}</p>` : ''}
      `).join('') || '<p class="paper-muted">Nenhuma ficha cadastrada.</p>'}`;
    const csv = [['Produto', 'Rendimento', 'Ingrediente', 'Quantidade', 'Setor'],
      ...products.flatMap((p) => p.ingredients.map((x) => [p.name, p.yieldText || '', x.name, x.quantity || '', sectorLabel(x.sector)]))];
    return { html, csv, file: 'fichas-tecnicas.csv' };
  }
  if (key === 'vigilancia') {
    const { from, to } = S.impRange;
    const r = await api('GET', `/api/camara/relatorio?from=${from}&to=${to}`);
    const situ = (t) => (t.outOfRange ? 'FORA DA FAIXA' : 'Dentro da faixa');
    const html = `
      ${paperHeader('Controle da câmara fria', `${fmtDate(from)} a ${fmtDate(to)} · faixa ${r.range.min} °C a ${r.range.max} °C`)}
      <h2 class="paper-h2">Temperaturas registradas</h2>
      ${paperTable(['Data', 'Período', 'Temperatura', 'Situação', 'Registrado por', 'Hora'],
        r.temps.map((t) => [fmtDate(t.date), t.period === 'almoco' ? 'Almoço' : 'Noite', `${t.temp} °C`, situ(t), esc(t.by || '—'), fmtDateTime(t.at)]))}
      <h2 class="paper-h2">Produção e lotes (potes)</h2>
      ${paperTable(['Produto', 'Recipiente', 'Lote', 'Fabricação', 'Validade', 'Produzido', 'Atual', 'Situação'],
        r.batches.map((b) => [esc(b.product), esc(b.container || '—'), esc(b.lot || '—'), fmtDate(b.producedDate), fmtDate(b.expiryDate),
          b.qtyProduced, b.qtyCurrent, b.status === 'descartado' ? 'Descartado' : b.validity === 'vencido' ? 'Vencido' : b.status === 'esgotado' ? 'Esgotado' : 'Ativo']))}
      ${paperSign('Responsável técnico')}`;
    const csv = [['Data', 'Período', 'Temperatura (°C)', 'Situação', 'Registrado por', 'Hora'],
      ...r.temps.map((t) => [t.date, t.period, csvNum(t.temp), t.outOfRange ? 'Fora da faixa' : 'Dentro', t.by || '', fmtDateTime(t.at)])];
    return { html, csv, file: `camara-fria-${from}-a-${to}.csv` };
  }
  if (key === 'manutencao') {
    const { from, to } = S.impRange;
    const r = await api('GET', `/api/manutencao/relatorio?from=${from}&to=${to}`);
    const stLabel = { vencida: 'Vencida', proxima: 'Próxima', ok: 'Em dia' };
    const html = `
      ${paperHeader('Manutenção dos equipamentos', `${fmtDate(from)} a ${fmtDate(to)}`)}
      <h2 class="paper-h2">Situação atual</h2>
      ${paperTable(['Equipamento', 'Manutenção', 'Intervalo', 'Última', 'Próxima', 'Situação'],
        r.status.map((s) => [esc(s.equipment), esc(s.name), `${s.intervalMonths} mês(es)`, s.lastDone ? fmtDate(s.lastDone) : 'nunca', fmtDate(s.nextDue), stLabel[s.status]]))}
      <h2 class="paper-h2">Manutenções realizadas no período</h2>
      ${paperTable(['Data', 'Equipamento', 'Manutenção', 'Por', 'Observação'],
        r.done.map((m) => [fmtDate(m.date), esc(m.equipment), esc(m.name), esc(m.by || '—'), esc(m.note || '')]))}
      ${paperSign('Responsável pela manutenção')}`;
    const csv = [['Data', 'Equipamento', 'Manutenção', 'Por', 'Observação'],
      ...r.done.map((m) => [m.date, m.equipment, m.name, m.by || '', m.note || ''])];
    return { html, csv, file: `manutencao-${from}-a-${to}.csv` };
  }
  throw new Error('Modelo desconhecido');
}

function viewImpressos() {
  const isAdmin = S.user.role === 'admin';
  const tpls = PRINT_TEMPLATES.filter((t) => !t.adminOnly || isAdmin);
  const cur = tpls.find((t) => t.key === S.impTpl) || tpls[0];
  return `
  <div class="pad-top no-print">
    <div class="rel-cabecalho"><h2>Impressos</h2><span class="rel-empresa">${esc(S.user.companyName || '')} · ${esc(companyCnpjText(S.user))}</span></div>
    <p class="muted">Escolha o modelo, gere a folha e imprima em A4 ou exporte para o Excel (CSV).</p>
  </div>
  <div class="card pad no-print">
    <div class="seg wrap">${tpls.map((t) => `<button class="${cur.key === t.key ? 'on' : ''}" data-act="impPick" data-tpl="${t.key}">${esc(t.label)}</button>`).join('')}</div>
    ${cur.kind === 'date' ? `<label class="pad-top">Dia <input type="date" id="impDate" value="${S.impDate}"></label>` : ''}
    ${cur.kind === 'days' ? `<label class="pad-top">Últimos dias <input type="number" id="impDays" min="1" max="60" value="${S.impDays}"></label>` : ''}
    ${cur.kind === 'range' ? `
      <form id="impRangeForm" class="form pad-top">
        <div class="rel-datas">
          <label>De <input name="from" type="date" required value="${S.impRange.from}"></label>
          <label>Até <input name="to" type="date" required value="${S.impRange.to}"></label>
        </div>
        <button class="btn" type="submit">Atualizar período</button>
      </form>` : ''}
    <div class="btns pad-top">
      <button class="btn primary" data-act="impGen">Gerar folha</button>
      ${S.impHtml ? '<button class="btn" data-act="impPrint">🖨️ Imprimir (A4)</button>' : ''}
      ${S.impCsv ? '<button class="btn" data-act="impCsv">⬇️ Exportar CSV (Excel)</button>' : ''}
      ${S.impHtml ? '<button class="btn primary" data-act="impPdf">📄 Gerar PDF</button>' : ''}
      ${S.impHtml ? '<button class="btn ok" data-act="impShare">📤 Compartilhar PDF</button>' : ''}
    </div>
  </div>
  <div id="printArea" class="paper">${S.impHtml || '<p class="paper-muted center">Escolha um modelo e toque em "Gerar folha".</p>'}</div>`;
}

Object.assign(VIEWS, { impressos: viewImpressos });

async function generatePrint() {
  try {
    const out = await buildPrint(S.impTpl);
    S.impHtml = `${out.html}`;
    S.impCsv = out.csv;
    S.impFile = out.file;
  } catch (err) {
    toast(err.message, 'error');
  }
  render();
}

Object.assign(ACT, {
  impPick: (el) => {
    S.impTpl = el.dataset.tpl;
    S.impHtml = null;
    S.impCsv = null;
    render();
  },
  impGen: () => generatePrint(),
  impPrint: () => window.print(),
  impCsv: () => downloadCsv(S.impFile, S.impCsv),
  impShare: () => shareReport(),
  impPdf: () => downloadPdf(),
  presPrint: async (el) => {
    if (el.dataset.kind === 'dia') {
      S.impTpl = 'presenca-dia';
      S.impDate = S.presenca ? S.presenca.date : todayISO();
    } else {
      S.impTpl = 'presenca-periodo';
      S.impRange = { ...S.presencaRange };
    }
    S.tab = 'reports';
    S.sub.reports = 'impressos';
    S.impHtml = null;
    S.impCsv = null;
    render();
    await generatePrint();
  },
});

// Escolher um modelo preenche as perguntas (e o título, se estiver vazio)
document.addEventListener('change', (e) => {
  if (e.target.id !== 'formModel') return;
  const m = FORM_MODELS[e.target.value];
  if (!m) return;
  const form = e.target.form;
  form.querySelector('[name="questions"]').value = m.questions.join('\n');
  const title = form.querySelector('[name="title"]');
  if (m.title && !title.value.trim()) title.value = m.title;
});

document.addEventListener('change', async (e) => {
  const el = e.target;
  // Formulário de usuário: as permissões só aparecem para o cargo supervisor
  if (el.name === 'role') {
    const box = document.getElementById('permsBox');
    if (box) box.hidden = el.value !== 'supervisor';
  }
  // Motivo da falta: salva quando a pessoa sai do campo
  const motivo = el.id && el.id.match(/^pnote-(funcionario|freelancer)-(.+)$/);
  if (motivo) {
    await api('PUT', '/api/admin/presenca', presBody(motivo[1], motivo[2], 'falta'));
    await loadTab();
    render();
    return;
  }
  if (el.id === 'camDate') {
    if (!el.value) return;
    S.camDate = el.value > todayISO() ? todayISO() : el.value;
    await loadTab();
    render();
    return;
  }
  if (el.id === 'impDate') S.impDate = el.value || todayISO();
  if (el.id === 'impDays') S.impDays = Math.min(60, Math.max(1, Number(el.value) || 7));
});

document.addEventListener('submit', (e) => {
  if (e.target.id !== 'impRangeForm') return;
  e.preventDefault();
  const fd = new FormData(e.target);
  S.impRange = { from: fd.get('from'), to: fd.get('to') };
  generatePrint();
});

// ================= abas agrupadas =================
function groupSeg(grp, options, wrap = false) {
  const cur = S.sub[grp];
  return `<div class="seg${wrap ? ' wrap' : ''}">${options
    .map(([k, l]) => `<button class="${cur === k ? 'on' : ''}" data-act="grpSet" data-grp="${grp}" data-key="${k}">${esc(l)}</button>`)
    .join('')}</div>`;
}

function viewChecklistGrp() {
  const opts = [['checklist', 'Checklist'], ['camara', 'Câmara fria']];
  if (S.user.role === 'user') opts.push(['fichas', 'Fichas técnicas']);
  const cur = S.sub.checklist;
  const body = cur === 'camara' ? viewCamara() : cur === 'fichas' ? viewFichas() : viewChecklist();
  return groupSeg('checklist', opts) + body;
}

function viewItensGrp() {
  const body = S.sub.items === 'fichas' ? viewFichas()
    : S.sub.items === 'embalagem' ? viewEmbalagem()
    : S.sub.items === 'auditoria' ? viewAuditoriaEstoque() : viewItems();
  return groupSeg('items', [['itens', 'Itens'], ['fichas', 'Fichas técnicas'], ['embalagem', 'Embalagem'], ['auditoria', 'Auditoria de estoque']]) + body;
}

// Auditoria de estoque: todos os itens com o estoque do sistema e o campo da
// contagem física real; a conciliação mostra a diferença da última contagem
// (contra o sistema na hora da contagem) e, para administradores, a diferença
// em reais. Contar não muda o estoque; ajustar é opção separada do admin.
function viewAuditoriaEstoque() {
  const d = S.auditoria;
  if (!d) return '<p class="muted pad">Carregando auditoria de estoque…</p>';
  const admin = S.user.role === 'admin';
  const difTag = (i) => (i.diferenca != null && i.diferenca !== 0
    ? `<span class="tag ${i.diferenca < 0 ? 'red' : 'orange'}">diferença ${i.diferenca > 0 ? '+' : ''}${fmtQty(i.diferenca)}${i.impacto != null ? ` · ${money(i.impacto)}` : ''}</span>` : '');
  return `
  <div class="row-between pad-top cabecalho-tela"><h2>Auditoria de estoque</h2></div>
  <p class="muted">Conte o estoque de verdade, item por item, e digite a quantidade no campo "contado". Contar não muda o estoque do sistema — a diferença fica registrada na conciliação.${admin ? ' Se a contagem estiver certa, marque ajustar o estoque ao salvar: o sistema acerta o estoque e o ajuste fica registrado como movimento de auditoria.' : ''}</p>
  <div class="card pad">
    <label>Data da contagem
      <input id="audData" type="date" value="${esc(S.auditoriaDate)}">
    </label>
    <div class="min">${d.resumo.contados} de ${d.resumo.itens} item(ns) com contagem · ${d.resumo.comDiferenca} com diferença · ${d.resumo.semCusto} sem custo${admin && d.resumo.impactoTotal != null && d.resumo.comDiferenca ? ` · <b>diferenças somam ${money(d.resumo.impactoTotal)}</b> (contado − sistema, ao custo atual)` : ''}</div>
  </div>
  ${d.itens.length ? d.itens.map((i) => `
  <div class="row">
    <div>
      <div class="name">${esc(i.nome)} ${i.grupo ? `<span class="tag">${esc(i.grupo)}</span>` : ''} ${i.semCusto ? '<span class="tag red">sem custo</span>' : ''} ${difTag(i)}</div>
      <div class="min">estoque do sistema <b>${fmtQty(i.estoqueSistema)}</b> ${esc(i.unidade)}${i.estoqueMinimo ? ` · mín. ${fmtQty(i.estoqueMinimo)}` : ''}${i.contagemFisica != null ? ` · última contagem ${fmtQty(i.contagemFisica)} em ${fmtDate(i.contagemData)} (sistema era ${fmtQty(i.sistemaNaContagem)})${i.contagemAjustada ? ' · ajustado' : ''}` : ' · nunca contado'}${admin && i.custo ? ` · custo ${money(i.custo)}/${esc(i.unidade)}` : ''}</div>
    </div>
    <div class="btns">
      <input class="aud-contagem" type="number" min="0" step="any" inputmode="decimal" data-item="${i.itemId}"
        placeholder="contado" aria-label="Quantidade contada de ${esc(i.nome)}">
    </div>
  </div>`).join('') : '<div class="card pad center">Nenhum item de estoque cadastrado ainda.</div>'}
  ${admin ? '<label class="chk"><input type="checkbox" id="audAjustar"> Ajustar o estoque do sistema para a contagem (administrador)</label>' : ''}
  <button class="btn primary" data-act="audContagemSalvar">Salvar contagem e conciliar</button>`;
}

// Embalagem: contagem física separada do estoque do sistema, teto semanal
// de gasto (administrador define e vê valores) e consumo por pedido quando
// houver venda registrada na semana. Contar não muda o estoque do sistema.
function viewEmbalagem() {
  const d = S.embalagem;
  if (!d) return '<p class="muted pad">Carregando embalagem…</p>';
  const admin = S.user.role === 'admin';
  const tetoCard = admin ? `
  <div class="card pad">
    <div class="name">Teto semanal de embalagem ${d.tetoSemanal != null ? money(d.tetoSemanal) : '<span class="tag orange">não definido</span>'}</div>
    <div class="min">Semana de ${fmtDate(d.semana.inicio)} a ${fmtDate(d.semana.fim)} · gasto ${money(d.gastoSemana)} em ${d.comprasSemana} compra(s)${d.tetoSemanal != null ? ` · restante ${money(d.restanteTeto)} (${String(d.pctTeto).replace('.', ',')}% do teto)` : ''}${d.acimaDoTeto ? ' · <span class="tag red">⚠ acima do teto</span>' : ''}</div>
    <div class="min">Compra de embalagem que estourar o teto só registra com aprovação de um administrador. ${d.pedidosSemana != null ? `Pedidos registrados na semana: ${d.pedidosSemana}${d.consumoPorPedido != null ? ` · consumo de embalagem por pedido ${money(d.consumoPorPedido)}` : ''}.` : 'Sem venda com pedidos registrada na semana, o consumo por pedido ainda não aparece.'}</div>
    <div class="ing-row" style="margin-top:8px">
      <input id="embTeto" type="number" min="0" step="any" inputmode="decimal" value="${d.tetoSemanal != null ? d.tetoSemanal : ''}" placeholder="Teto da semana (R$)" aria-label="Teto semanal de embalagem em reais">
      <button class="btn primary small" data-act="embTetoSalvar">Salvar teto</button>
      ${d.tetoSemanal != null ? '<button class="btn small" data-act="embTetoRemover">Remover teto</button>' : ''}
    </div>
  </div>` : '';
  return `
  <div class="row-between pad-top cabecalho-tela"><h2>Embalagem</h2></div>
  <p class="muted">Contagem física separada do estoque do sistema: conte o que tem na prateleira e informe aqui. Contar não muda o estoque — a diferença fica registrada para conferir consumo, perda ou lançamento.${admin ? ' Se a contagem estiver certa, marque ajustar o estoque ao salvar.' : ''}</p>
  ${tetoCard}
  <div class="card pad">
    <label>Data da contagem
      <input id="embData" type="date" value="${esc(S.embalagemDate)}">
    </label>
    <div class="min">${d.resumo.contados} de ${d.resumo.itens} item(ns) com contagem · ${d.resumo.comDiferenca} com diferença para o sistema · ${d.resumo.semCusto} sem custo</div>
  </div>
  ${d.itens.length ? d.itens.map((i) => `
  <div class="row">
    <div>
      <div class="name">${esc(i.nome)} ${i.semCusto ? '<span class="tag red">sem custo</span>' : ''}${i.diferenca != null && i.diferenca !== 0 ? `<span class="tag orange">diferença ${i.diferenca > 0 ? '+' : ''}${fmtQty(i.diferenca)}</span>` : ''}</div>
      <div class="min">estoque do sistema ${fmtQty(i.estoqueSistema)} ${esc(i.unidade)}${i.contagemFisica != null ? ` · última contagem ${fmtQty(i.contagemFisica)} em ${fmtDate(i.contagemData)}` : ' · nunca contado'}${admin && i.custo ? ` · custo ${money(i.custo)}/${esc(i.unidade)}` : ''}</div>
    </div>
    <div class="btns">
      <input class="emb-contagem" type="number" min="0" step="any" inputmode="decimal" data-item="${i.itemId}"
        placeholder="contado" aria-label="Quantidade contada de ${esc(i.nome)}">
    </div>
  </div>`).join('') : '<div class="card pad center">Nenhum item de embalagem cadastrado ainda.</div>'}
  ${admin ? '<label class="chk"><input type="checkbox" id="embAjustar"> Ajustar o estoque do sistema para a contagem (administrador)</label>' : ''}
  <button class="btn primary" data-act="embContagemSalvar">Salvar contagem física</button>`;
}

function viewRelatoriosGrp() {
  return groupSeg('reports', [['relatorios', 'Relatórios'], ['impressos', 'Impressos']]) +
    (S.sub.reports === 'impressos' ? viewImpressos() : viewReports());
}

function viewGestaoGrp() {
  // Energia e água dentro de Gestão (Elvis, 23/12/2026), só administrador:
  // supervisor com Gestão vê só tarefas/alertas, sem a subaba nem os dados.
  if (!S.user || S.user.role !== 'admin') return viewPainel();
  return groupSeg('painel', [['gestao', 'Gestão'], ['utilidades', '⚡ Energia e água']]) +
    (S.sub.painel === 'utilidades' ? viewUtilidades() : viewPainel());
}

function viewRegistrosGrp() {
  // Questionários faz parte dos Registros (Elvis, 23/12/2026): cadastra o
  // freelancer e pede para preencher o questionário, tudo dentro de Registros.
  return groupSeg('logs', [['logs', 'Registros'], ['presenca', 'Presença'], ['ocorrencias', '📕 Ocorrências'], ['questionarios', '📝 Questionários']], true) +
    (S.sub.logs === 'presenca' ? viewPresenca() : S.sub.logs === 'ocorrencias' ? viewOcorrencias() : S.sub.logs === 'questionarios' ? viewForms() : viewLogs());
}

function viewContaGrp() {
  return viewAccount() + (S.user.role === 'admin' ? viewSobre() : '');
}

Object.assign(VIEWS, {
  painel: viewGestaoGrp,
  checklist: viewChecklistGrp,
  items: viewItensGrp,
  reports: viewRelatoriosGrp,
  logs: viewRegistrosGrp,
  account: viewContaGrp,
});

Object.assign(ACT, {
  grpSet: async (el) => {
    S.sub[el.dataset.grp] = el.dataset.key;
    await loadTab();
    render();
  },
});

// ================= câmara fria =================
const CAT_OPTIONS = [
  'Caldo', 'Carne frita e temperada', 'Carne suína', 'Carne bovina cortada', 'Frango frito e temperado',
  'Verduras', 'Molho verde', 'Bacon cortado', 'Calabresa', 'Base para sobá', 'Alho descascado', 'Carne de sol', 'Outro',
];

function camaraSeg() {
  const opts = [['hoje', 'Hoje'], ['producao', 'Produção'], ['manut', 'Manutenção']];
  return `<div class="seg">${opts.map(([k, l]) => `<button class="${S.camView === k ? 'on' : ''}" data-act="camView" data-key="${k}">${l}</button>`).join('')}</div>`;
}

function camAlertsBlock() {
  const list = S.camAlertas || [];
  if (!list.length) return '';
  return `<section class="group">
    <h3 class="danger-title">⚠ Câmara fria: pendências <span>${list.length}</span></h3>
    ${list.map((a) => `
      <article class="alert ${a.urgent ? 'red' : 'orange'}">
        <div class="name">${a.urgent ? '🚨 ' : ''}${esc(a.title)}</div>
        <div class="min">${esc(a.detail)}</div>
      </article>`).join('')}
  </section>`;
}

function camSlot(s, date) {
  const r = s.record;
  const status = r
    ? `<div class="${r.outOfRange ? 'danger-title' : ''}"><b>${r.temp.toFixed(1).replace('.', ',')} °C</b> ${r.outOfRange ? '· FORA DA FAIXA' : '· dentro da faixa'} · ${esc(r.by || '—')} às ${fmtDateTime(r.at).slice(-5)}</div>`
    : s.late
      ? `<div class="danger-title"><b>ATRASADA</b> · limite era ${s.deadline}</div>`
      : `<div class="min">${date === todayISO() ? `Verificar até ${s.deadline}` : 'Sem registro neste dia'}</div>`;
  return `
  <article class="item ${r ? (r.outOfRange ? 'st-urgent' : 'st-tem') : ''}">
    <div class="name">${esc(s.label)}</div>
    ${status}
    <form class="extra" data-cam-form="${s.period}" data-cam-date="${date}">
      <input name="temp" type="number" step="0.1" inputmode="decimal" placeholder="°C (ex.: -10)" value="${r ? r.temp : ''}" required>
      <input name="note" placeholder="observação (opcional)" value="${r ? esc(r.note) : ''}">
      <button class="btn primary" type="submit">${r ? 'Corrigir' : 'Salvar'} temperatura</button>
    </form>
  </article>`;
}

// Seletor de dia: só o administrador muda para dias anteriores
function camDayBar(h) {
  if (S.user.role !== 'admin') return ''; // só o administrador troca de dia
  const passado = h.date !== h.today;
  return `
  <div class="datebar">
    <button class="btn icon" data-act="camDay" data-delta="-1" aria-label="Dia anterior">‹</button>
    <input type="date" id="camDate" value="${esc(h.date)}" max="${h.today}">
    <button class="btn icon" data-act="camDay" data-delta="1" aria-label="Próximo dia" ${h.date >= h.today ? 'disabled' : ''}>›</button>
    ${passado ? '<button class="btn small" data-act="camToday">Hoje</button>' : ''}
  </div>
  ${passado ? `<p class="muted"><b>Ajuste de dia anterior.</b> Só o administrador pode registrar ou corrigir este dia.</p>` : ''}`;
}

function viewCamara() {
  const h = S.camHoje;
  if (!h) return `${camaraSeg()}<p class="muted pad">Carregando…</p>`;
  const manager = hasPerm('camara');
  if (S.camView === 'producao') return `${camaraSeg()}${viewCamProducao()}`;
  if (S.camView === 'manut') return `${camaraSeg()}${viewCamManut()}`;
  const contagem = S.camContagem || [];
  const hoje = h.date === h.today;
  return `${camaraSeg()}
  <div class="pad-top">
    <div class="cabecalho-tela"><h2>Câmara fria · ${fmtDate(h.date)}</h2></div>
    <p class="muted">Faixa aceita: <b>${h.range.min} °C a ${h.range.max} °C</b>. Verifique no almoço e à noite.</p>
  </div>
  ${camDayBar(h)}
  ${manager && hoje ? camAlertsBlock() : ''}
  <section class="group"><h3>Temperatura ${hoje ? 'de hoje' : `de ${fmtDate(h.date)}`}</h3>${h.slots.map((s) => camSlot(s, h.date)).join('')}</section>
  ${hoje ? `<section class="group">
    <h3>Contagem do estoque <span>${contagem.filter((i) => i.counted != null).length}/${contagem.length}</span></h3>
    <p class="muted">Conte os potes de cada lote e confirme. Lotes com quantidade 0 saem do estoque.</p>
    ${contagem.length ? `
      <div class="card list pad">
        ${contagem.map((i) => `
          <div class="log cam-row">
            <div style="flex:1; min-width:0">
              <div class="name">${esc(i.product)} <span class="tag">${esc(i.container || '')}</span></div>
              <div class="min">lote ${esc(i.lot || '—')} · fab. ${fmtDate(i.producedDate)} · val. ${fmtDate(i.expiryDate)} ${i.validity === 'vencido' ? '<span class="tag red">vencido</span>' : i.validity === 'vence_breve' ? '<span class="tag orange">vence logo</span>' : ''}</div>
            </div>
            <input id="cnt-${i.id}" type="number" min="0" step="1" inputmode="numeric" value="${i.counted ?? i.qtyCurrent}" aria-label="Quantidade contada" style="width:90px">
          </div>`).join('')}
        <div class="btns"><button class="btn primary" data-act="camSaveCount">Salvar contagem de hoje</button></div>
      </div>` : '<div class="card pad center">Nenhum lote em estoque. Registre a produção em "Produção".</div>'}
  </section>` : ''}`;
}

function viewCamProducao() {
  const lotes = S.camLotes || [];
  const groups = groupBy(lotes, (b) => b.product);
  return `
  <div class="row-between pad-top cabecalho-tela">
    <h2>Produção (potes)</h2>
    <button class="btn primary small" data-act="camNewLote">+ Registrar produção</button>
  </div>
  <p class="muted">Validade padrão de 7 meses a partir da fabricação. Organizado do que vence primeiro.</p>
  ${groups.length ? groups.map(([prod, list]) => `
    <section class="group">
      <h3>${esc(prod)} <span>${list.reduce((s, b) => s + b.qtyCurrent, 0)} un.</span></h3>
      ${list.map((b) => `
        <div class="row">
          <div style="flex:1; min-width:0">
            <div class="name">lote ${esc(b.lot || '—')} ${b.validity === 'vencido' ? '<span class="tag red">vencido</span>' : b.validity === 'vence_breve' ? '<span class="tag orange">vence em ' + b.daysToExpiry + ' dia(s)</span>' : ''}</div>
            <div class="min">${esc(b.container || '')} · fab. ${fmtDate(b.producedDate)} · val. ${fmtDate(b.expiryDate)} · ${b.qtyCurrent} de ${b.qtyProduced} un.</div>
          </div>
          ${MANAGER.includes(S.user.role) ? `<button class="btn small danger" data-act="camDiscard" data-id="${b.id}">Descartar</button>` : ''}
        </div>`).join('')}
    </section>`).join('') : '<div class="card pad center">Nenhum lote em estoque.</div>'}
  `;
}

// Equipamentos sugeridos no cadastro (pode digitar outro nome)
const EQUIPMENT_SUGGESTIONS = ['Câmara fria', 'Freezer', 'Geladeira', 'Ventiladores', 'Climatizador', 'Ar condicionado', 'Coifa', 'Motor da coifa', 'Exaustor', 'Fogão', 'Forno', 'Fritadeira', 'Máquina de gelo', 'Compressor', 'Balança', 'Liquidificador industrial'];

function viewCamManut() {
  const plans = S.camManut || [];
  const manager = hasPerm('camara');
  const groups = groupBy(plans, (p) => p.equipment || 'Câmara fria');
  return `
  <div class="row-between pad-top cabecalho-tela">
    <h2>Manutenção dos equipamentos</h2>
    ${manager ? '<button class="btn primary small" data-act="camNewManut">+ Nova</button>' : ''}
  </div>
  <p class="muted">Cada manutenção se repete no intervalo indicado (padrão: a cada 3 meses). O relatório de manutenção fica em Impressos.</p>
  ${groups.length ? groups.map(([equip, list]) => `
    <section class="group">
      <h3>${esc(equip)} <span>${list.length}</span></h3>
      ${list.map((p) => `
        <div class="row">
          <div style="flex:1; min-width:0">
            <div class="name">${esc(p.name)} ${p.status === 'vencida' ? '<span class="tag red">vencida</span>' : p.status === 'proxima' ? '<span class="tag orange">próxima</span>' : '<span class="tag green">em dia</span>'}</div>
            <div class="min">a cada ${p.intervalMonths} mês(es) · última: ${p.lastDone ? fmtDate(p.lastDone) : 'nunca'} · próxima: ${fmtDate(p.nextDue)}</div>
            ${p.logs.length ? `<div class="when">Últimas: ${p.logs.map((l) => `${fmtDate(l.date)} (${esc(l.by || '—')})`).join(' · ')}</div>` : ''}
          </div>
          ${manager ? `<button class="btn small ok" data-act="camManutDone" data-id="${p.id}">✓ Feita hoje</button>` : ''}
        </div>`).join('')}
    </section>`).join('') : '<div class="card pad center">Nenhuma manutenção cadastrada.</div>'}
  `;
}

Object.assign(VIEWS, { camara: viewCamara });

Object.assign(ACT, {
  camView: (el) => {
    S.camView = el.dataset.key;
    render();
  },

  camNewLote: () => {
    const prods = [...new Set((S.camLotes || []).map((b) => b.product))];
    openModal('Registrar produção', `
      <label>Produto
        <input name="product" required maxlength="120" list="prodList" placeholder="ex.: Caldo de galinha">
        <datalist id="prodList">${prods.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
      </label>
      <label>Categoria
        <select name="category">${CAT_OPTIONS.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select>
      </label>
      <label>Recipiente
        <input name="container" value="Pote 500ml" maxlength="60">
      </label>
      <label>Lote
        <input name="lot" maxlength="60" placeholder="ex.: 30/11-01">
      </label>
      <label>Data de fabricação
        <input name="producedDate" type="date" required value="${todayISO()}">
      </label>
      <label>Validade (vazio = 7 meses após a fabricação)
        <input name="expiryDate" type="date">
      </label>
      <label>Quantidade de potes produzidos
        <input name="qtyProduced" type="number" min="1" step="1" required inputmode="numeric">
      </label>`,
      async (fd) => {
        await api('POST', '/api/camara/lotes', {
          product: fd.get('product'),
          category: fd.get('category'),
          container: fd.get('container'),
          lot: fd.get('lot'),
          producedDate: fd.get('producedDate'),
          expiryDate: fd.get('expiryDate') || undefined,
          qtyProduced: Number(fd.get('qtyProduced')),
        });
        await loadTab();
      }
    );
  },

  camDiscard: async (el) => {
    if (!confirm('Descartar este lote? Ele sai do estoque e fica registrado.')) return;
    await api('PUT', `/api/camara/lotes/${el.dataset.id}/descartar`, {});
    toast('Lote descartado');
    await loadTab();
    render();
  },

  camSaveCount: async () => {
    const items = S.camContagem || [];
    const counts = items.map((i) => {
      const el = document.getElementById(`cnt-${i.id}`);
      return { batchId: i.id, qty: el ? Number(el.value) : i.qtyCurrent };
    });
    await api('POST', '/api/camara/contagem', { date: todayISO(), counts });
    toast('Contagem salva');
    await loadTab();
    render();
  },

  camNewManut: () => {
    const jaCadastrados = [...new Set((S.camManut || []).map((p) => p.equipment).filter(Boolean))];
    const sugestoes = [...new Set([...jaCadastrados, ...EQUIPMENT_SUGGESTIONS])];
    openModal('Nova manutenção', `
      <label>Equipamento
        <input name="equipment" required maxlength="80" list="equipList" placeholder="Digite qualquer equipamento: ex.: Freezer 1, Coifa, Forno">
        <datalist id="equipList">${sugestoes.map((e) => `<option value="${esc(e)}">`).join('')}</datalist>
        <span class="min">Campo livre: vale qualquer equipamento da loja, não só a câmara fria. As sugestões são só atalhos e incluem os equipamentos já cadastrados.</span>
      </label>
      <label>O que deve ser feito
        <input name="name" required maxlength="120" placeholder="ex.: Limpeza do evaporador e borrachas">
      </label>
      <label>Repetir a cada (meses)
        <input name="intervalMonths" type="number" min="1" max="24" value="3" required>
      </label>`,
      async (fd) => {
        await api('POST', '/api/manutencao', {
          equipment: fd.get('equipment'),
          name: fd.get('name'),
          intervalMonths: Number(fd.get('intervalMonths')),
        });
        await loadTab();
      }
    );
  },

  camManutDone: async (el) => {
    await api('POST', `/api/camara/manutencao/${el.dataset.id}/feita`, { note: '' });
    toast('Manutenção registrada');
    await loadTab();
    render();
  },
});

// Temperatura: salva ao enviar o formulário de cada período
document.addEventListener('submit', async (e) => {
  const period = e.target.dataset.camForm;
  if (!period) return;
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    const r = await api('POST', '/api/camara/temperatura', {
      period,
      date: e.target.dataset.camDate,
      temp: Number(fd.get('temp')),
      note: fd.get('note') || '',
    });
    toast(r.outOfRange ? 'Temperatura FORA da faixa. O administrador foi avisado.' : 'Temperatura registrada');
    await loadTab();
    render();
  } catch (err) {
    toast(err.message, 'error');
  }
});

// ================= avisos com confirmação de leitura =================
// Ao entrar, a pessoa vê cada aviso pendente em tela cheia e só segue depois de "Li e estou ciente".
async function checkNotices() {
  if (!S.user || S.user.role === 'superadmin') return;
  try {
    const { notices } = await api('GET', '/api/notices/pending');
    if (notices.length) showNotice(notices, 0);
  } catch {
    /* sem conexão agora: tenta de novo na próxima entrada */
  }
}

function showNotice(list, i) {
  document.getElementById('noticeOverlay')?.remove();
  const n = list[i];
  const el = document.createElement('div');
  el.id = 'noticeOverlay';
  el.className = 'notice-overlay';
  el.innerHTML = `
    <div class="notice-card" role="alertdialog" aria-modal="true" aria-labelledby="noticeTitle">
      <div class="notice-badge">⚠ AVISO IMPORTANTE${list.length > 1 ? ` · ${i + 1} de ${list.length}` : ''}</div>
      <h2 id="noticeTitle">${esc(n.title)}</h2>
      <p class="notice-text">${esc(n.body)}</p>
      <p class="muted">Leia com atenção. Ao tocar no botão, você confirma que está ciente.</p>
      <button class="btn primary block" id="noticeOk">Li e estou ciente</button>
    </div>`;
  document.body.appendChild(el);
  el.querySelector('#noticeOk').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await api('POST', `/api/notices/${n.id}/read`, {});
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
      return;
    }
    if (i + 1 < list.length) showNotice(list, i + 1);
    else el.remove();
  });
}

function avisosBlock() {
  if (!hasPerm('avisos')) return '';
  const list = S.notices;
  return `
  <section class="group">
    <div class="row-between">
      <h3>Avisos com confirmação de leitura</h3>
      <button class="btn primary small" data-act="newNotice">+ Novo aviso</button>
    </div>
    <p class="muted">Quem entrar no sistema precisa tocar em "Li e estou ciente". Aqui você vê quem já leu.</p>
    ${list ? (list.length ? list.map(noticeAdminCard).join('') : '<p class="muted">Nenhum aviso publicado.</p>') : ''}
  </section>`;
}

function noticeAdminCard(n) {
  const total = n.read.length + n.pending.length;
  return `
  <div class="card pad notice-admin">
    <div class="name">${esc(n.title)} <span class="tag">${n.target === 'pessoa' ? `👤 ${esc(n.targetName || '')}` : n.target === 'setor' ? esc(sectorLabel(n.sector)) : 'Todos'}</span></div>
    <div class="min">${fmtDateTime(n.createdAt)} · lido por ${n.read.length} de ${total}</div>
    <p class="notice-text">${esc(n.body)}</p>
    ${n.pending.length
      ? `<div class="pending-list"><b>Ainda não leram:</b> ${n.pending.map((p) => esc(p)).join(', ')}</div>`
      : '<div class="ok-text">Todos leram ✔</div>'}
    <details>
      <summary>Quem leu</summary>
      ${n.read.map((r) => `<div class="min">${esc(r.name)} · ${fmtDateTime(r.at)}</div>`).join('') || '<div class="min">ninguém ainda</div>'}
    </details>
    <div class="btns"><button class="btn danger small" data-act="deleteNotice" data-id="${n.id}">Excluir aviso</button></div>
  </div>`;
}

Object.assign(ACT, {
  newNotice: () => {
    const sectors = SECTOR_KEYS_UI.map((k) => `<option value="setor:${k}">${esc(sectorLabel(k))}</option>`).join('');
    const people = (S.users || [])
      .filter((u) => u.active)
      .map((u) => `<option value="pessoa:${esc(u.id)}">${esc(u.name)}</option>`)
      .join('');
    openModal(
      'Novo aviso',
      `<label>Título
         <input name="title" required maxlength="150" placeholder="ex.: Mudança no preparo do caldo">
       </label>
       <label>Texto do aviso
         <textarea name="body" required maxlength="2000" placeholder="Escreva a informação completa"></textarea>
       </label>
       <label>Para quem
         <select name="target">
           <option value="">Todos os funcionários</option>
           <optgroup label="Setor">${sectors}</optgroup>
           <optgroup label="Pessoa">${people}</optgroup>
         </select>
       </label>`,
      async (fd) => {
        const [kind, id] = String(fd.get('target') || '').split(':');
        await api('POST', '/api/admin/notices', {
          title: fd.get('title'),
          body: fd.get('body'),
          sector: kind === 'setor' ? id : null,
          userId: kind === 'pessoa' ? id : null,
        });
        await loadTab();
      }
    );
  },

  deleteNotice: async (el) => {
    if (!confirm('Excluir este aviso? Os registros de leitura também serão apagados.')) return;
    await api('DELETE', `/api/admin/notices/${el.dataset.id}`);
    toast('Aviso excluído');
    await loadTab();
    render();
  },
});


// ================= financeiro (somente administradores) =================
// Contas a pagar e a receber com baixa. A aba só existe para admin e a API recusa
// supervisor/funcionário: funcionário comum não vê valores nem a aba.
const finMoney = (v) => `R$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
// Valor grande diminui a fonte para caber dentro do cartão/linha sem vazar no celular.
const finValorClass = (txt) => (txt.length >= 14 ? ' fin-muito-longo' : txt.length >= 12 ? ' fin-longo' : '');
const finTotal = (label, valor, small, alert) => {
  const txt = finMoney(valor);
  return `<div class="card fin-total ${alert ? 'alert' : ''}"><span>${label}</span><b class="${finValorClass(txt).trim()}">${txt}</b><small>${small}</small></div>`;
};
// Titularidade PF x PJ: Elvis e Anney lançam separados (PJ Caldin x PF Elvis)
const FIN_TIT = {
  pj: ['PJ Caldin', ''],
  pf: ['PF Elvis', 'orange'],
  duvidoso: ['Duvidoso', 'red'],
};
const FIN_SIT = {
  vencido: ['vencido', 'red'],
  vence_hoje: ['vence hoje', 'orange'],
  a_vencer: ['a vencer', ''],
  sem_vencimento: ['sem vencimento', 'orange'],
  pago: ['pago', 'green'],
  recebido: ['recebido', 'green'],
};

// Data que vale para o filtro por mês das contas em aberto: o vencimento.
const finDataRef = (c) => c.vencimento || '';
const finSoma = (list) => list.reduce((acc, c) => acc + Number(c.valor || 0), 0);
// Total gasto/recebido no período: o valor que realmente foi pago/recebido.
const finSomaPago = (list) => list.reduce((acc, c) => acc + Number(c.valorPago != null ? c.valorPago : c.valor || 0), 0);

// Filtros da aba aberta — cada aba tem os seus, sem misturar. As datas inicial
// e final já vêm como hoje e o período já abre aplicado em hoje; trocar as
// datas nos campos não muda a lista até tocar no botão Filtrar.
function finFiltroAba() {
  const f = S.finFilter;
  if (!FIN_TIT[f.titularidade]) f.titularidade = 'pj';
  const hoje = todayISO();
  if (!f.porAba[f.titularidade]) {
    f.porAba[f.titularidade] = { busca: '', mes: '', de: hoje, ate: hoje, deAplicado: hoje, ateAplicado: hoje };
  }
  const aba = f.porAba[f.titularidade];
  if (!aba.de) aba.de = hoje;
  if (!aba.ate) aba.ate = hoje;
  if (!aba.deAplicado) aba.deAplicado = aba.de;
  if (!aba.ateAplicado) aba.ateAplicado = aba.ate;
  return aba;
}

// Contas só da aba aberta (PJ, PF ou Duvidoso). Nada da outra titularidade
// entra aqui: totais, blocos, vencidos e pagos da tela nascem todos daqui.
function finContasDaAba() {
  const d = S.financeiro;
  if (!d) return [];
  return (d.contas || []).filter((c) => (c.titularidade || 'pj') === S.finFilter.titularidade);
}

function finComBusca(list) {
  const q = normText(finFiltroAba().busca || '');
  if (!q) return list;
  return list.filter((c) => normText(`${c.descricao} ${c.contraparte}`).includes(q));
}

// Contas em aberto da aba (a pagar, a receber e vencidas): filtro por mês do
// vencimento e busca. O período de datas NÃO esconde conta em aberto.
function finPendentes() {
  const f = finFiltroAba();
  let list = finContasDaAba().filter((c) => !c.pagoEm);
  if (f.mes) list = list.filter((c) => finDataRef(c).slice(0, 7) === f.mes);
  return finComBusca(list);
}

// Pagamentos efetuados e recebimentos da aba no período aplicado (data da
// baixa entre a data inicial e a data final), do mais recente para o mais antigo.
function finPagosPeriodo() {
  const f = finFiltroAba();
  const list = finContasDaAba().filter((c) => c.pagoEm && c.pagoEm >= f.deAplicado && c.pagoEm <= f.ateAplicado);
  return finComBusca(list).sort((a, b) => (a.pagoEm < b.pagoEm ? 1 : a.pagoEm > b.pagoEm ? -1 : 0));
}

// Dias de atraso de uma conta vencida (para o aviso em vermelho ficar claro).
function finDiasAtraso(c) {
  const hoje = S.financeiro?.hoje || todayISO();
  if (!c.vencimento || c.pagoEm) return 0;
  const dias = Math.round((new Date(`${hoje}T12:00:00`) - new Date(`${c.vencimento}T12:00:00`)) / 86400000);
  return dias > 0 ? dias : 0;
}

function finRow(c) {
  const vencido = c.situacao === 'vencido' && !c.pagoEm;
  const [sitLabel, sitClass] = FIN_SIT[c.situacao] || [c.situacao, ''];
  const titulo = c.contraparte || c.descricao;
  const detalhe = c.contraparte && c.descricao !== c.contraparte ? c.descricao : '';
  const dias = vencido ? finDiasAtraso(c) : 0;
  return `
  <article class="item compact list-row fin-row ${vencido ? 'fin-vencido' : ''} ${c.pagoEm ? 'fin-pago' : ''}">
    <div class="name">${esc(titulo)} ${vencido
      ? `<span class="tag fin-tag-vencido">⚠ VENCIDO${dias ? ` há ${dias} dia${dias > 1 ? 's' : ''}` : ''}</span>`
      : `<span class="tag ${sitClass}">${sitLabel}</span>`}
      <span class="tag">${c.tipo === 'receber' ? 'a receber' : 'a pagar'}</span>${c.anexos ? ` <span class="tag" title="${c.anexos} documento(s) guardado(s)">📎 ${c.anexos}</span>` : ''}</div>
    <div class="btns fin-btns">
      <span class="fin-valor${finValorClass(finMoney(c.valor))}">${finMoney(c.valor)}</span>
      ${c.pagoEm
        ? `<button class="btn icon-btn square-btn" data-act="finUndo" data-id="${c.id}" title="Desfazer baixa" aria-label="Desfazer baixa">↩</button>`
        : `<button class="btn ok icon-btn square-btn" data-act="finBaixa" data-id="${c.id}" title="Dar baixa (${c.tipo === 'receber' ? 'recebido' : 'pago'})" aria-label="Dar baixa">✓</button>`}
      <button class="btn icon-btn square-btn" data-act="finEdit" data-id="${c.id}" title="Editar conta" aria-label="Editar conta">✎</button>
      <button class="btn small" data-act="finDetalhes" data-id="${c.id}" title="Detalhes e comprovantes">Detalhes</button>
    </div>
    <div class="who fin-meta">${detalhe ? `${esc(detalhe)} · ` : ''}${c.vencimento ? `vence ${fmtDate(c.vencimento)}` : 'sem vencimento'}${vencido ? ` · <b class="fin-atraso">atrasado${dias ? ` há ${dias} dia${dias > 1 ? 's' : ''}` : ''}</b>` : ''}${c.pagoEm ? ` · ${c.tipo === 'receber' ? 'recebido' : 'pago'} em ${fmtDate(c.pagoEm)}${c.valorPago != null && c.valorPago !== c.valor ? ` (${finMoney(c.valorPago)})` : ''}${c.formaPagamento ? ` · ${esc(c.formaPagamento)}` : ''}` : ''}${c.observacoes ? ` · ${esc(c.observacoes)}` : ''}</div>
  </article>`;
}

// Bloco repetido igual nas abas: título, quantidade e total sempre no mesmo lugar.
function finBloco(titulo, list, vazio, classe = '', soma = finSoma) {
  return `
  <section class="group fin-bloco ${classe}">
    <h3 class="fin-bloco-titulo"><span>${titulo} <span class="fin-bloco-qtd">${list.length}</span></span><b class="${finValorClass(finMoney(soma(list))).trim()}">${finMoney(soma(list))}</b></h3>
    ${list.length ? list.map(finRow).join('') : `<div class="card pad center">${vazio}</div>`}
  </section>`;
}

// Dentro do Financeiro: Contas (abas PJ/PF/Duvidoso) ou Compras por data.
// As duas telas são só de administradores; funcionário não vê nem os valores.
function finViewSwitch() {
  const btn = (key, label) => `<button class="fin-view-btn ${S.finView === key ? 'on' : ''}" role="tab" aria-selected="${S.finView === key}" data-act="finView" data-key="${key}">${label}</button>`;
  // Vendas são da loja: só existem na aba Pessoa Jurídica, nunca na PF.
  const vendas = S.finFilter.titularidade === 'pj' ? btn('vendas', '📈 Vendas e repasse') + btn('fechamento', '🧾 Fechamento do dia') + btn('metas', '🎯 Mini Metas') : '';
  return `<div class="fin-view-switch" role="tablist" aria-label="Contas, compras por data ou vendas">${btn('contas', 'Contas')}${btn('compras', '🛒 Compras por data')}${vendas}</div>`;
}

const VENDA_CANAL = { ifood: 'iFood', anotaai: 'Anota Aí', whatsapp: 'WhatsApp', balcao: 'Balcão' };
const VENDA_TURNO = { almoco: 'Almoço', janta: 'Janta' };

function vendaRow(v) {
  const liq = v.liquido != null
    ? `líquido ${finMoney(v.liquido)}${v.descontoRealPct != null ? ` (−${String(v.descontoRealPct).replace('.', ',')}%)` : ''}${v.dataRepasse ? ` · repasse ${fmtDate(v.dataRepasse)}` : ''}${v.contaReceberId ? ' · em Contas a receber' : ''}`
    : v.liquidoEstimado != null
      ? `<span class="estimativa">líquido estimado ${finMoney(v.liquidoEstimado)} (hipótese)</span> · repasse real não informado`
      : 'repasse líquido não informado';
  return `
  <article class="item compact list-row fin-row">
    <div class="name">${esc(v.canalRotulo)} · ${esc(v.turnoRotulo)}${v.pedidos != null ? ` <span class="tag">${v.pedidos} pedido(s)</span>` : ''}</div>
    <div class="btns fin-btns">
      <span class="fin-valor${finValorClass(finMoney(v.bruto))}">${finMoney(v.bruto)}</span>
      <button class="btn icon-btn square-btn" data-act="vendaEdit" data-id="${v.id}" title="Editar venda" aria-label="Editar venda">✎</button>
    </div>
    <div class="who fin-meta">bruto ${finMoney(v.bruto)}${v.ticketMedio != null ? ` · ticket ${finMoney(v.ticketMedio)}` : ''} · ${liq}${v.observacoes ? ` · ${esc(v.observacoes)}` : ''}</div>
  </article>`;
}

function viewVendas() {
  const d = S.vendas;
  const data = S.vendasDate;
  const hoje = todayISO();
  const nav = `
  <div class="fin-compras-nav${data !== hoje ? ' com-hoje' : ''}" aria-label="Escolher o dia das vendas">
    <button class="btn fin-dia-btn" data-act="vendasDay" data-delta="-1" aria-label="Dia anterior">‹ Anterior</button>
    <label class="fin-dia-campo"><input id="vendasData" type="date" value="${esc(data)}" aria-label="Data das vendas">
    </label>
    <button class="btn fin-dia-btn" data-act="vendasDay" data-delta="1" aria-label="Dia seguinte">Seguinte ›</button>
    ${data !== hoje ? '<button class="btn small fin-compras-hoje" data-act="vendasToday">Voltar para hoje</button>' : ''}
  </div>`;
  if (!d || d.data !== data) return `${nav}<p class="muted pad">Carregando vendas de ${fmtDate(data)}…</p>`;
  const t = d.totais;
  const grupoRows = (grupo) => Object.values(grupo).map((g) => `
    <article class="item compact list-row fin-row">
      <div class="name">${esc(g.rotulo)}</div>
      <div class="btns fin-btns"><span class="fin-valor${finValorClass(finMoney(g.bruto))}">${finMoney(g.bruto)}</span></div>
      <div class="who fin-meta">${g.lancamentos} lançamento(s)${g.pedidos != null ? ` · ${g.pedidos} pedido(s)` : ''} · líquido informado ${finMoney(g.liquidoInformado)}${g.liquidoEstimado ? ` · <span class="estimativa">estimado ${finMoney(g.liquidoEstimado)} (hipótese)</span>` : ''}</div>
    </article>`).join('');
  const fech = d.fechamento;
  return `
  ${nav}
  <div class="row-between pad-top">
    <h3>Vendas e repasse — PJ</h3>
    <button class="btn primary small" data-act="vendaNew">+ Registrar venda</button>
  </div>
  <p class="muted fin-filtro-nota">Venda do dia por canal e turno, só da loja (PJ). Bruto separado do repasse líquido: repasse real do iFood informado entra em Contas a receber sem duplicar; sem informar, o líquido é estimativa marcada.</p>
  ${d.avisoDesconto ? `<p class="muted fin-filtro-nota">⚠ ${esc(d.avisoDesconto)}</p>` : ''}
  <div class="fin-totais">
    ${finTotal('Venda bruta do dia', t.bruto, `${t.lancamentos} lançamento(s) · ${fmtDate(data)}`)}
    ${finTotal('Pedidos', 0, t.pedidos != null ? `${t.pedidos} pedido(s)${t.ticketMedio != null ? ` · ticket ${finMoney(t.ticketMedio)}` : ''}` : 'pedidos não informados').replace(finMoney(0), t.pedidos != null ? String(t.pedidos) : '—')}
    ${finTotal('Líquido informado', t.liquidoInformado, 'repasse real registrado')}
    ${finTotal('Líquido estimado (hipótese)', t.liquidoEstimado, 'iFood sem repasse informado')}
  </div>
  <section class="group fin-bloco">
    <h3 class="fin-bloco-titulo"><span>Por canal</span></h3>
    ${grupoRows(d.porCanal)}
  </section>
  <section class="group fin-bloco">
    <h3 class="fin-bloco-titulo"><span>Por turno</span></h3>
    ${grupoRows(d.porTurno)}
  </section>
  <section class="group fin-bloco">
    <h3 class="fin-bloco-titulo"><span>Lançamentos do dia <span class="fin-bloco-qtd">${d.vendas.length}</span></span><b>${finMoney(t.bruto)}</b></h3>
    ${d.vendas.length ? d.vendas.map(vendaRow).join('') : '<div class="card pad center">Nenhuma venda registrada neste dia. Toque em Registrar venda e informe canal, turno e valor bruto.</div>'}
  </section>
  <div class="card pad">
    ${fech.fechado
      ? `<div class="name">✓ Dia fechado${fech.fechadoPor ? ` por ${esc(fech.fechadoPor)}` : ''}</div>
         <div class="min">Fechamento simples: o dia foi conferido. Ainda dá para corrigir um lançamento; depois feche de novo.</div>
         <button class="btn small" data-act="vendasReabrir">Reabrir o dia</button>`
      : `<div class="name">Fechamento do dia</div>
         <div class="min">Confira as vendas de ${fmtDate(data)} e feche o dia para a administração saber que já foi conferido.</div>
         <button class="btn primary small" data-act="vendasFechar">Fechar o dia ✓</button>`}
  </div>`;
}

function vendaForm(v) {
  const x = v || { data: S.vendasDate, canal: 'ifood', turno: 'janta', bruto: '', pedidos: '', liquido: '', dataRepasse: '', observacoes: '' };
  const opt = (val, label, sel) => `<option value="${val}" ${sel === val ? 'selected' : ''}>${label}</option>`;
  return `
    <label>Data da venda
      <input name="data" type="date" required value="${esc(x.data)}">
    </label>
    <label>Canal
      <select name="canal">${Object.entries(VENDA_CANAL).map(([k, l]) => opt(k, l, x.canal)).join('')}</select>
    </label>
    <label>Turno
      <select name="turno">${Object.entries(VENDA_TURNO).map(([k, l]) => opt(k, l, x.turno)).join('')}</select>
    </label>
    <label>Venda bruta (R$)
      <input name="bruto" inputmode="decimal" required value="${x.bruto === '' ? '' : esc(String(x.bruto).replace('.', ','))}" placeholder="ex.: 5.120,00">
    </label>
    <label>Pedidos (se souber)
      <input name="pedidos" type="number" min="0" step="1" inputmode="numeric" value="${x.pedidos == null ? '' : esc(String(x.pedidos))}" placeholder="ex.: 74">
    </label>
    <label>Repasse líquido real (R$) — deixe vazio se ainda não souber
      <input name="liquido" inputmode="decimal" value="${x.liquido == null || x.liquido === '' ? '' : esc(String(x.liquido).replace('.', ','))}" placeholder="ex.: 3.942,40">
    </label>
    <label>Data do repasse (quando cai na conta)
      <input name="dataRepasse" type="date" value="${esc(x.dataRepasse || '')}">
    </label>
    <label>Observações
      <input name="observacoes" maxlength="500" value="${esc(x.observacoes || '')}">
    </label>
    <p class="muted">Repasse real do iFood vira conta a receber PJ sem duplicar. Sem repasse informado, o líquido aparece como estimativa pela hipótese de desconto, marcada.</p>
    ${v ? `<button type="button" class="btn danger small" data-act="vendaDelete" data-id="${v.id}">✕ Excluir este lançamento</button>` : ''}`;
}

function vendaBody(fd) {
  return {
    data: fd.get('data'), canal: fd.get('canal'), turno: fd.get('turno'),
    bruto: fd.get('bruto'),
    pedidos: fd.get('pedidos') === '' ? null : fd.get('pedidos'),
    liquido: fd.get('liquido') === '' ? null : fd.get('liquido'),
    dataRepasse: fd.get('dataRepasse') || null,
    observacoes: fd.get('observacoes'),
  };
}


// ================= fechamento do dia (Saipos + 2 contas iFood + Anota Aí) =================
// Abre pelo veredito: faturamento (norte do Saipos), nosso líquido iFood das
// duas contas, diferenças de caixa e pendências. Campo sem fonte real aparece
// como pendência nomeada, nunca como zero. Rotina diária: relatório às 23h20.
const FECH_CASH_STATUS = { fechado: 'Fechado', aberto: 'Aberto', sem_movimento: 'Sem movimento', nao_lido: 'Não lido' };
const FECH_CARD_STATUS = { confrontado: 'Cupons confrontados', faltando: 'Faltou confronto', sem_movimento: 'Sem movimento', nao_lido: 'Não conferido' };
const FECH_READ_STATUS = { lido: 'Lido', parcial: 'Leitura parcial', nao_lido: 'Não lido' };
const FECH_OVERLAP = { nao_conferida: 'Cópia do robô a conferir', conferido: 'Cópia do robô conferida', copia_faltando: 'Robô não copiou tudo' };
const FECH_BALCAO = { com_lancamento: 'Teve lançamento de balcão', sem_lancamento: 'Sem lançamento hoje', nao_lido: 'Balcão não conferido' };
const fechMoneyOr = (v) => (v == null ? 'pendente' : finMoney(v));

function fechRowSaipos(c) {
  const dif = c.diferenca == null ? 'dinheiro esperado x contado pendente'
    : c.diferenca === 0 ? 'dinheiro conferido, sem diferença'
    : `diferença ${finMoney(c.diferenca)}${c.justificativaDiferenca ? ` · ${esc(c.justificativaDiferenca)}` : ' · sem justificativa'}`;
  return `
  <article class="item compact list-row fin-row">
    <div class="name">Saipos ${esc(c.loja || c.unidade || '')} <span class="tag">${esc(c.statusCaixaRotulo)}</span></div>
    <div class="btns fin-btns"><span class="fin-valor">${fechMoneyOr(c.total)}</span>
      <button class="btn icon-btn square-btn" data-act="fechEditCaixa" data-id="${c.id}" title="Editar fechamento de caixa" aria-label="Editar fechamento de caixa">✎</button></div>
    ${S.fechDetalhes ? `<div class="who fin-meta">${c.formas.length ? c.formas.map((f) => `${esc(f.forma)} ${finMoney(f.valor)}`).join(' · ') : 'formas de pagamento pendentes'} · ${dif} · maquininha: ${esc(c.statusMaquininhaRotulo)}</div>` : ''}
  </article>`;
}

function fechRowIfood(f) {
  return `
  <article class="item compact list-row fin-row">
    <div class="name">${esc(f.contaRotulo)} <span class="tag">${esc(f.statusLeituraRotulo)}</span></div>
    <div class="btns fin-btns"><span class="fin-valor">${fechMoneyOr(f.liquido)}</span>
      <button class="btn icon-btn square-btn" data-act="fechEditIfood" data-id="${f.id}" title="Editar fechamento iFood" aria-label="Editar fechamento iFood">✎</button></div>
    ${S.fechDetalhes ? `<div class="who fin-meta">${f.pedidos != null ? `${f.pedidos} pedido(s) · ` : 'pedidos pendentes · '}bruto ${fechMoneyOr(f.bruto)} · desconto da loja ${fechMoneyOr(f.descontoLoja)} · desconto do iFood ${fechMoneyOr(f.descontoIfood)} (não sai do líquido) · bônus ${fechMoneyOr(f.bonus)} · entrega ${fechMoneyOr(f.entrega)} (do iFood, fora da conta) · taxas ${fechMoneyOr(f.taxas)} · promoções da loja ${fechMoneyOr(f.promocoesLoja)} · serviços ${fechMoneyOr(f.servicos)} · ajustes ${fechMoneyOr(f.ajustes)} · iFood Pago ${fechMoneyOr(f.descontoIfoodPago)} · líquido do dia ${fechMoneyOr(f.liquido)}${f.componentesFaltantes && f.componentesFaltantes.length ? ` · falta: ${esc(f.componentesFaltantes.join(', '))}` : ''}</div>` : ''}
  </article>`;
}

function fechRowAnota(a) {
  const balcao = a.statusBalcao === 'com_lancamento'
    ? `balcão: ${a.pedidosBalcao != null ? `${a.pedidosBalcao} lançamento(s)` : 'com lançamento'} ${fechMoneyOr(a.valorBalcao)}`
    : a.statusBalcao === 'sem_lancamento' ? 'balcão: sem lançamento hoje' : 'balcão: não conferido';
  const robo = a.statusRobo === 'copia_faltando'
    ? `robô não copiou: ${a.pedidosNaoCopiados != null ? `${a.pedidosNaoCopiados} pedido(s)` : ''} ${a.valorNaoCopiado != null ? finMoney(a.valorNaoCopiado) : ''}`
    : `robô: ${esc(a.statusRoboRotulo)}`;
  return `
  <article class="item compact list-row fin-row">
    <div class="name">Anota Aí ${esc(a.loja || a.unidade || '')} <span class="tag">${esc(a.statusLeituraRotulo)}</span></div>
    <div class="btns fin-btns"><span class="fin-valor">${fechMoneyOr(a.total)}</span>
      <button class="btn icon-btn square-btn" data-act="fechEditAnota" data-id="${a.id}" title="Editar Anota Aí" aria-label="Editar Anota Aí">✎</button></div>
    ${S.fechDetalhes ? `<div class="who fin-meta">${a.pedidos != null ? `${a.pedidos} pedido(s) de origem · ` : ''}${a.formas.length ? a.formas.map((f) => `${esc(f.forma)} ${finMoney(f.valor)}`).join(' · ') + ' · ' : ''}${robo} · ${balcao} · nunca soma no consolidado (robô copia para o Saipos)</div>` : ''}
  </article>`;
}

// Comparador por loja (v2.66.0): o caixa do Saipos é a referência oficial
// (os recepcionistas se baseiam nele para entregar o fechamento da noite).
// Caldin e Ôyakisoba sempre separadas; diferença destacada; o que falta
// aparece como pendência nomeada, nunca como zero.
const FECH_FONTE_STATUS = { batido: '✓ batido', diferenca: '⚠ com diferença', pendente: 'pendente', nao_lido: 'não lido', nao_se_aplica: 'não se aplica' };
function fechComparadorHtml(d) {
  const comp = d.comparador || {};
  const bloco = (c) => {
    if (!c) return '';
    const s = c.saipos; const a = c.anotaai; const f = c.ifood;
    const difFormas = s.diferencaFormas == null ? 'formas pendentes'
      : s.diferencaFormas === 0 ? 'formas batem com o total' : `formas somam ${finMoney(s.formasTotal)} — diferença de ${finMoney(s.diferencaFormas)}`;
    const difDin = s.diferencaDinheiro == null ? 'dinheiro esperado x contado pendente'
      : s.diferencaDinheiro === 0 ? 'dinheiro confere' : `diferença de dinheiro ${finMoney(s.diferencaDinheiro)}`;
    const anotaLinha = !a.aplicavel
      ? `<div class="who fin-meta">Anota Aí: não se aplica a esta loja (canal só da Caldin)</div>`
      : `<div class="who fin-meta">Anota Aí (origem, nunca soma): ${fechMoneyOr(a.total)} · robô: ${a.diferencaRobo == null ? 'cópia a conferir' : a.diferencaRobo === 0 ? 'copiou tudo, diferença R$ 0,00' : `não copiou ${finMoney(a.diferencaRobo)}`} · ${esc(FECH_FONTE_STATUS[a.status] || a.status)}</div>`;
    // Linhas de conferência são detalhe: só aparecem com o "+ Detalhes" aberto
    const detalhes = S.fechDetalhes ? `
    <div class="who fin-meta">Saipos (referência): ${s.registros ? `${s.registros} fechamento(s) · ` : 'sem fechamento lançado · '}${difFormas} · ${difDin} · ${esc(FECH_FONTE_STATUS[s.status] || s.status)}</div>
    ${anotaLinha}
    <div class="who fin-meta">${esc(f.contaRotulo)}: ${f.pedidos != null ? `${f.pedidos} pedido(s) · ` : 'pedidos pendentes · '}bruto ${fechMoneyOr(f.bruto)} · nosso líquido ${fechMoneyOr(f.liquido)} · retenção do iFood (bruto − líquido) ${fechMoneyOr(f.retencao)} · ${esc(FECH_FONTE_STATUS[f.status] || f.status)}</div>` : '';
    return `
  <article class="item compact list-row fin-row">
    <div class="name">${esc(c.lojaRotulo)} <span class="tag">${c.veredito === 'batido' ? '✓ comparador batido' : '⚠ comparador com pendências'}</span></div>
    <div class="btns fin-btns"><span class="fin-valor">${fechMoneyOr(s.total)}</span></div>${detalhes}
  </article>`;
  };
  return `
  <section class="group fin-bloco">
    <h3 class="fin-bloco-titulo"><span>Comparador — Saipos é a referência</span></h3>
    <p class="muted fin-filtro-nota">Os recepcionistas fecham pelo caixa do Saipos; aqui ele é batido contra Anota Aí e os dois iFood, <b>loja por loja</b>. O Anota Aí nunca soma (o robô copia para o Saipos): a diferença dele é o que o robô não copiou.</p>
    ${bloco(comp.caldin)}
    ${bloco(comp.oyakisoba)}
  </section>`;
}

// Caixas de verificação por loja (v2.66.0): marcáveis e persistidas.
// O dia só vira "fechado" com cada item marcado ou justificado.
function fechVerificacoesHtml(d) {
  const ver = d.verificacoes || {};
  const loja = (key, rotulo) => {
    const itens = ver[key] || [];
    if (!itens.length) return '';
    return `
    <article class="item compact list-row fin-row">
      <div class="name">${esc(rotulo)}</div>
      ${itens.map((i) => `
      <div class="fech-check-row">
        <button class="btn icon-btn square-btn" data-act="fechCheck" data-loja="${key}" data-item="${esc(i.item)}" title="${i.marcado ? 'Desmarcar' : 'Marcar'}: ${esc(i.rotulo)}" aria-label="${i.marcado ? 'Desmarcar' : 'Marcar'}: ${esc(i.rotulo)}">${i.marcado ? '☑' : '☐'}</button>
        <span class="${i.marcado ? '' : 'muted'}">${esc(i.rotulo)}${i.justificativa ? ` — justificado: ${esc(i.justificativa)}` : ''}</span>
        ${!i.marcado ? `<button class="btn small" data-act="fechCheckJust" data-loja="${key}" data-item="${esc(i.item)}">Justificar</button>` : ''}
      </div>`).join('')}
    </article>`;
  };
  return `
  <section class="group fin-bloco">
    <h3 class="fin-bloco-titulo"><span>Verificação do fechamento</span></h3>
    <p class="muted fin-filtro-nota">Marque o que foi conferido, por loja. O que não puder ser marcado, justifique. O dia só aparece como <b>fechado</b> com tudo marcado ou justificado.</p>
    ${loja('caldin', 'Caldin')}
    ${loja('oyakisoba', 'Ôyakisoba')}
  </section>`;
}

function viewFechamentoDia() {
  const d = S.fechamento;
  const data = S.vendasDate;
  const hoje = todayISO();
  const nav = `
  <div class="fin-compras-nav${data !== hoje ? ' com-hoje' : ''}" aria-label="Escolher o dia do fechamento">
    <button class="btn fin-dia-btn" data-act="fechDay" data-delta="-1" aria-label="Dia anterior">‹ Anterior</button>
    <label class="fin-dia-campo"><input id="fechData" type="date" value="${esc(data)}" aria-label="Data do fechamento">
    </label>
    <button class="btn fin-dia-btn" data-act="fechDay" data-delta="1" aria-label="Dia seguinte">Seguinte ›</button>
    ${data !== hoje ? '<button class="btn small fin-compras-hoje" data-act="fechToday">Voltar para hoje</button>' : ''}
  </div>`;
  if (!d || d.data !== data) return `${nav}<p class="muted pad">Carregando o fechamento de ${fmtDate(data)}…</p>`;
  const contasFaltando = ['caldin', 'oyakisoba'].filter((c) => !d.ifood.some((f) => f.conta === c));
  return `
  ${nav}
  <div class="row-between pad-top cabecalho-tela">
    <h3>Fechamento do dia — ${fmtDate(data)}</h3>
  </div>
  <p class="muted fin-filtro-nota">Quatro fontes separadas, sem somar duplicado: caixa do Saipos (norte do faturamento), iFood Caldin, iFood Ôyakisoba e balcão do Anota Aí. Relatório diário da rotina: <b>23h20</b>. Contrato iFood full service: a entrega é por conta do iFood e não entra no nosso líquido.</p>
  <div class="card pad fech-veredito ${d.veredito === 'fechado' ? 'fech-veredito-fechado' : 'fin-alerta fech-veredito-aberto'}">
    <div class="fech-veredito-linha">
      <div class="name">${d.veredito === 'fechado' ? '✓' : '⚠'} ${esc(d.vereditoRotulo)}</div>
      <button class="btn small fech-detalhes-btn" data-act="fechDetalhesToggle" aria-expanded="${S.fechDetalhes}">${S.fechDetalhes ? '− Detalhes' : '+ Detalhes'}</button>
    </div>
    ${d.pendencias.length
      ? (S.fechDetalhes ? `<div class="min">${d.pendencias.map((p) => `• ${esc(p)}`).join('<br>')}</div>` : '')
      : '<div class="min">Nenhuma pendência neste dia.</div>'}
  </div>
  <div class="fin-totais fech-totais">
    ${finTotal('Faturamento do dia (Saipos)', d.faturamentoSaipos == null ? 0 : d.faturamentoSaipos, 'norte do faturamento diário').replace(finMoney(d.faturamentoSaipos == null ? 0 : d.faturamentoSaipos), fechMoneyOr(d.faturamentoSaipos))}
    ${finTotal('Faturamento consolidado', d.faturamentoConsolidado == null ? 0 : d.faturamentoConsolidado, d.consolidadoCompleto ? 'só o Saipos (Anota Aí nunca soma)' : (d.consolidadoRessalva || 'conferir pendências')).replace(finMoney(d.faturamentoConsolidado == null ? 0 : d.faturamentoConsolidado), fechMoneyOr(d.faturamentoConsolidado))}
    ${finTotal('Nosso líquido iFood do dia', d.nossoLiquidoIfood == null ? 0 : d.nossoLiquidoIfood, d.nossoLiquidoIfoodCompleto ? 'Caldin + Ôyakisoba (fecha domingo, paga quarta)' : 'falta ler as duas contas').replace(finMoney(d.nossoLiquidoIfood == null ? 0 : d.nossoLiquidoIfood), fechMoneyOr(d.nossoLiquidoIfood))}
    ${finTotal('Diferenças de caixa', 0, d.diferencasCaixa.length ? d.diferencasCaixa.map((x) => `${esc(x.loja)} ${finMoney(x.diferenca)}${x.justificada ? ' (justificada)' : ' (sem justificativa)'}`).join(' · ') : 'nenhuma diferença registrada').replace(finMoney(0), d.diferencasCaixa.length ? String(d.diferencasCaixa.length) : '0')}
  </div>
  ${fechComparadorHtml(d)}
  ${fechVerificacoesHtml(d)}
  <section class="group fin-bloco">
    <h3 class="fin-bloco-titulo"><span>Caixa — Saipos</span><button class="btn small" data-act="fechNewCaixa">+ Registrar caixa</button></h3>
    ${d.saipos.length ? d.saipos.map(fechRowSaipos).join('') : '<div class="card pad center">Nenhum fechamento de caixa registrado neste dia. Pendência: Saipos não lido.</div>'}
  </section>
  <section class="group fin-bloco">
    <h3 class="fin-bloco-titulo"><span>iFood — duas contas</span></h3>
    ${d.ifood.map(fechRowIfood).join('')}
    ${contasFaltando.map((c) => `<div class="card pad center">Conta ${c === 'caldin' ? 'iFood Caldin' : 'iFood Ôyakisoba'} não lida neste dia. <button class="btn small" data-act="fechNewIfood" data-conta="${c}">+ Registrar</button></div>`).join('')}
  </section>
  <section class="group fin-bloco">
    <h3 class="fin-bloco-titulo"><span>Anota Aí — origem e balcão ocasional</span><button class="btn small" data-act="fechNewAnota">+ Registrar Anota Aí</button></h3>
    ${d.anotaai.length ? d.anotaai.map(fechRowAnota).join('') : '<div class="card pad center">Leitura do Anota Aí não registrada neste dia (pendência). Balcão sem lançamento é normal e não é pendência.</div>'}
  </section>
  <p class="muted fin-filtro-nota">Fórmulas: líquido iFood = bruto − desconto da loja − taxas/comissões − promoções e cupons da loja − serviços + bônus + ajustes − descontos do iFood Pago. Entrega fica fora (full service). Consolidado = Saipos. O Anota Aí nunca soma: o robô de vendas copia as vendas dele para o Saipos, e a linha do Anota Aí é conferência origem x cópia (o que o robô não copiou vira pendência). O líquido do iFood também não soma, porque os pedidos do iFood já passam pelo caixa do Saipos. Balcão no Anota Aí é ocasional: sem lançamento no dia é situação normal.</p>`;
}

function fechFormasTexto(formas) {
  return (formas || []).map((f) => `${f.forma}; ${String(f.valor).replace('.', ',')}`).join('\n');
}
function fechFormasParse(texto) {
  return String(texto || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const [forma, valor] = l.split(';').map((x) => (x || '').trim());
    return { forma, valor };
  });
}
const fechOpt = (map, sel) => Object.entries(map).map(([k, l]) => `<option value="${k}" ${sel === k ? 'selected' : ''}>${l}</option>`).join('');
const fechVal = (v) => (v == null || v === '' ? '' : esc(String(v).replace('.', ',')));

function fechCaixaForm(c) {
  const x = c || { data: S.vendasDate, statusCaixa: 'fechado', statusMaquininha: 'nao_lido' };
  return `
    <label>Data <input name="data" type="date" required value="${esc(x.data)}"></label>
    <label>Loja/unidade <input name="loja" maxlength="120" value="${esc(x.loja || x.unidade || '')}" placeholder="ex.: Caldin Brilhante"></label>
    <label>Situação do caixa <select name="statusCaixa">${fechOpt(FECH_CASH_STATUS, x.statusCaixa)}</select></label>
    <label>Total apurado no Saipos (R$) <input name="total" inputmode="decimal" value="${fechVal(x.total)}" placeholder="vazio = pendente"></label>
    <label>Formas de pagamento (uma por linha: forma; valor)
      <textarea name="formas" rows="4" placeholder="Pago Online; 1.234,56&#10;Dinheiro; 160,73">${esc(fechFormasTexto(x.formas))}</textarea></label>
    <label>Dinheiro esperado (R$) <input name="dinheiroEsperado" inputmode="decimal" value="${fechVal(x.dinheiroEsperado)}"></label>
    <label>Dinheiro contado (R$) <input name="dinheiroContado" inputmode="decimal" value="${fechVal(x.dinheiroContado)}"></label>
    <label>Sangria (R$) <input name="sangria" inputmode="decimal" value="${fechVal(x.sangria)}"></label>
    <label>Maquininha <select name="statusMaquininha">${fechOpt(FECH_CARD_STATUS, x.statusMaquininha)}</select></label>
    <label>Justificativa da diferença (se houver) <input name="justificativaDiferenca" maxlength="500" value="${esc(x.justificativaDiferenca || '')}"></label>
    <label>Observações <input name="observacoes" maxlength="1000" value="${esc(x.observacoes || '')}"></label>
    ${c ? `<button type="button" class="btn danger small" data-act="fechDeleteCaixa" data-id="${c.id}">✕ Excluir este registro</button>` : ''}`;
}
function fechCaixaBody(fd) {
  const vazio = (k) => (fd.get(k) === '' ? null : fd.get(k));
  return { data: fd.get('data'), loja: fd.get('loja'), statusCaixa: fd.get('statusCaixa'),
    total: vazio('total'), formas: fechFormasParse(fd.get('formas')),
    dinheiroEsperado: vazio('dinheiroEsperado'), dinheiroContado: vazio('dinheiroContado'), sangria: vazio('sangria'),
    statusMaquininha: fd.get('statusMaquininha'), justificativaDiferenca: fd.get('justificativaDiferenca'), observacoes: fd.get('observacoes') };
}

function fechIfoodForm(f, conta) {
  const x = f || { data: S.vendasDate, conta, statusLeitura: 'lido' };
  return `
    <label>Data <input name="data" type="date" required value="${esc(x.data)}"></label>
    <label>Conta <select name="conta"><option value="caldin" ${x.conta === 'caldin' ? 'selected' : ''}>iFood Caldin</option><option value="oyakisoba" ${x.conta === 'oyakisoba' ? 'selected' : ''}>iFood Ôyakisoba</option></select></label>
    <label>Leitura <select name="statusLeitura">${fechOpt(FECH_READ_STATUS, x.statusLeitura)}</select></label>
    <label>Pedidos <input name="pedidos" type="number" min="0" step="1" value="${x.pedidos == null ? '' : esc(String(x.pedidos))}"></label>
    <label>Valor bruto (R$) <input name="bruto" inputmode="decimal" value="${fechVal(x.bruto)}"></label>
    <label>Desconto arcado pela loja (R$) <input name="descontoLoja" inputmode="decimal" value="${fechVal(x.descontoLoja)}"></label>
    <label>Desconto arcado pelo iFood (R$) — não sai do líquido <input name="descontoIfood" inputmode="decimal" value="${fechVal(x.descontoIfood)}"></label>
    <label>Bônus (R$) <input name="bonus" inputmode="decimal" value="${fechVal(x.bonus)}"></label>
    <label>Entrega (R$) — informativo, do iFood (full service) <input name="entrega" inputmode="decimal" value="${fechVal(x.entrega)}"></label>
    <label>Taxas e comissões (R$) <input name="taxas" inputmode="decimal" value="${fechVal(x.taxas)}"></label>
    <label>Promoções e cupons da loja (R$) <input name="promocoesLoja" inputmode="decimal" value="${fechVal(x.promocoesLoja)}"></label>
    <label>Serviços (R$) <input name="servicos" inputmode="decimal" value="${fechVal(x.servicos)}"></label>
    <label>Ajustes (R$, pode ser negativo) <input name="ajustes" inputmode="decimal" value="${fechVal(x.ajustes)}"></label>
    <label>Descontos do iFood Pago (R$) <input name="descontoIfoodPago" inputmode="decimal" value="${fechVal(x.descontoIfoodPago)}"></label>
    <label>Observações <input name="observacoes" maxlength="1000" value="${esc(x.observacoes || '')}"></label>
    <p class="muted">Deixe vazio o que a fonte não mostrou: vira pendência nomeada, nunca zero. O líquido só calcula com todos os componentes.</p>
    ${f ? `<button type="button" class="btn danger small" data-act="fechDeleteIfood" data-id="${f.id}">✕ Excluir este registro</button>` : ''}`;
}
function fechIfoodBody(fd) {
  const vazio = (k) => (fd.get(k) === '' ? null : fd.get(k));
  return { data: fd.get('data'), conta: fd.get('conta'), statusLeitura: fd.get('statusLeitura'),
    pedidos: fd.get('pedidos') === '' ? null : fd.get('pedidos'), bruto: vazio('bruto'),
    descontoLoja: vazio('descontoLoja'), descontoIfood: vazio('descontoIfood'), bonus: vazio('bonus'),
    entrega: vazio('entrega'), taxas: vazio('taxas'), promocoesLoja: vazio('promocoesLoja'),
    servicos: vazio('servicos'), ajustes: vazio('ajustes'), descontoIfoodPago: vazio('descontoIfoodPago'),
    observacoes: fd.get('observacoes') };
}

function fechAnotaForm(a) {
  const x = a || { data: S.vendasDate, statusLeitura: 'lido', statusRobo: 'nao_conferido', statusBalcao: 'nao_lido' };
  return `
    <label>Data <input name="data" type="date" required value="${esc(x.data)}"></label>
    <label>Loja/unidade <input name="loja" maxlength="120" value="${esc(x.loja || x.unidade || '')}" placeholder="ex.: Caldos Caldín"></label>
    <label>Leitura do dia <select name="statusLeitura">${fechOpt(FECH_READ_STATUS, x.statusLeitura)}</select></label>
    <label>Pedidos de origem no Anota Aí <input name="pedidos" type="number" min="0" step="1" value="${x.pedidos == null ? '' : esc(String(x.pedidos))}"></label>
    <label>Total de origem do dia (R$) <input name="total" inputmode="decimal" value="${fechVal(x.total)}"></label>
    <label>Formas de pagamento (uma por linha: forma; valor)
      <textarea name="formas" rows="4" placeholder="Online-Pix; 500,00&#10;Dinheiro; 60,00">${esc(fechFormasTexto(x.formas))}</textarea></label>
    <label>Cópia do robô para o Saipos <select name="statusRobo">${fechOpt(FECH_OVERLAP, x.statusRobo)}</select></label>
    <label>Pedidos que o robô não copiou <input name="pedidosNaoCopiados" type="number" min="0" step="1" value="${x.pedidosNaoCopiados == null ? '' : esc(String(x.pedidosNaoCopiados))}"></label>
    <label>Valor que o robô não copiou (R$) <input name="valorNaoCopiado" inputmode="decimal" value="${fechVal(x.valorNaoCopiado)}"></label>
    <label>Balcão (ocasional) <select name="statusBalcao">${fechOpt(FECH_BALCAO, x.statusBalcao)}</select></label>
    <label>Lançamentos de balcão <input name="pedidosBalcao" type="number" min="0" step="1" value="${x.pedidosBalcao == null ? '' : esc(String(x.pedidosBalcao))}"></label>
    <label>Valor de balcão (R$) <input name="valorBalcao" inputmode="decimal" value="${fechVal(x.valorBalcao)}"></label>
    <label>Observações <input name="observacoes" maxlength="1000" value="${esc(x.observacoes || '')}"></label>
    <p class="muted">O robô copia as vendas do Anota Aí para o Saipos: o Anota Aí nunca soma no faturamento consolidado. Balcão é ocasional: "sem lançamento hoje" é situação normal, não pendência.</p>
    ${a ? `<button type="button" class="btn danger small" data-act="fechDeleteAnota" data-id="${a.id}">✕ Excluir este registro</button>` : ''}`;
}
function fechAnotaBody(fd) {
  const vazio = (k) => (fd.get(k) === '' ? null : fd.get(k));
  const numOuNull = (k) => (fd.get(k) === '' ? null : fd.get(k));
  return { data: fd.get('data'), loja: fd.get('loja'), statusLeitura: fd.get('statusLeitura'),
    pedidos: numOuNull('pedidos'), total: vazio('total'),
    formas: fechFormasParse(fd.get('formas')), statusRobo: fd.get('statusRobo'),
    pedidosNaoCopiados: numOuNull('pedidosNaoCopiados'), valorNaoCopiado: vazio('valorNaoCopiado'),
    statusBalcao: fd.get('statusBalcao'), pedidosBalcao: numOuNull('pedidosBalcao'), valorBalcao: vazio('valorBalcao'),
    observacoes: fd.get('observacoes') };
}

async function fechLoad() {
  S.fechamento = await api('GET', `/api/admin/fechamento-dia?data=${S.vendasDate}`);
}

// ================= mini metas do dia (v2.68.0) =================
// Aba PRETA do Financeiro PJ (pedido do Elvis em 27/12/2026): quanto falta
// para bater a meta do dia — pedidos e vendas brutas —, o que passou fora
// do iFood, o gasto com entregas e o mix de canais (% iFood x outros, com
// teto-meta de 65% para o iFood, v2.69.0). Os números vêm do mesmo GET do
// fechamento do dia (bloco miniMetas): Saipos é a referência, Anota Aí
// nunca soma, e campo sem fonte real aparece como pendência nomeada.
// A tela se atualiza sozinha a cada 60s enquanto está aberta.
let miniMetasTimer = null;
function miniMetasAutoRefresh() {
  const ativo = S.tab === 'financeiro' && S.finView === 'metas' && S.finFilter.titularidade === 'pj';
  if (ativo && !miniMetasTimer) {
    miniMetasTimer = setInterval(async () => {
      if (S.tab !== 'financeiro' || S.finView !== 'metas') { miniMetasAutoRefresh(); return; }
      // Não interrompe quem está editando metas ou gasto na tela
      const ae = document.activeElement;
      if (ae && ae.closest && ae.closest('.mini-metas')) return;
      try { await fechLoad(); render(); } catch { /* tenta de novo no próximo ciclo */ }
    }, 60000);
  } else if (!ativo && miniMetasTimer) {
    clearInterval(miniMetasTimer);
    miniMetasTimer = null;
  }
}

const mmHora = (iso) => {
  if (!iso) return null;
  const dt = new Date(iso);
  return Number.isNaN(dt.getTime()) ? null : dt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
};
const mmBar = (feito, meta) => {
  const pct = meta > 0 && feito != null ? Math.max(0, Math.min(100, (feito / meta) * 100)) : 0;
  return `<div class="mm-bar" role="progressbar" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100"><div class="mm-bar-fill" style="width:${pct}%"></div></div>`;
};
const mmValorInput = (v) => (v == null || v === '' ? '' : esc(String(v).replace('.', ',')));
const mmPct = (v) => (v == null ? null : `${String(v).replace('.', ',')}%`);

function miniMetasForm(m) {
  return `
  <section class="mm-card">
    <h3 class="mm-card-titulo">Metas e entregas deste dia</h3>
    <div class="mm-form">
      <label>Meta de pedidos
        <input id="mmMetaPedidos" type="number" min="0" step="1" inputmode="numeric" value="${m.metaPedidos}">
      </label>
      <label>Meta de vendas brutas (R$)
        <input id="mmMetaVendas" inputmode="decimal" value="${mmValorInput(m.metaVendas)}">
      </label>
      <label>Gasto com entregas do dia (R$) — motoboy/direto, vazio = não lançado
        <input id="mmGastoEntregas" inputmode="decimal" value="${mmValorInput(m.gastoEntregasManual)}" placeholder="não lançado">
      </label>
      <label>Teto do iFood no mix (% das vendas) — acima dele, o mix fica acima da meta
        <input id="mmTetoIfood" inputmode="decimal" value="${mmValorInput(m.ifoodMaxPct)}" placeholder="65">
      </label>
    </div>
    <button class="btn primary mm-salvar" data-act="metasSave">Salvar metas e gasto</button>
    <p class="mm-sub">As metas valem para o dia exibido. Dia sem registro usa o padrão do Elvis: 90 pedidos, R$ 6.000,00 e teto do iFood em 65% das vendas. O gasto com entregas do iFood entra sozinho quando o fechamento iFood do dia é lançado; o campo acima é só o gasto direto (motoboy próprio etc.).</p>
  </section>`;
}

function viewMiniMetas() {
  const d = S.fechamento;
  const data = S.vendasDate;
  const hoje = todayISO();
  const nav = `
  <div class="fin-compras-nav mm-nav${data !== hoje ? ' com-hoje' : ''}" aria-label="Escolher o dia das mini metas">
    <button class="btn fin-dia-btn" data-act="fechDay" data-delta="-1" aria-label="Dia anterior">‹ Anterior</button>
    <label class="fin-dia-campo"><input id="mmData" type="date" value="${esc(data)}" aria-label="Data das mini metas">
    </label>
    <button class="btn fin-dia-btn" data-act="fechDay" data-delta="1" aria-label="Dia seguinte">Seguinte ›</button>
    ${data !== hoje ? '<button class="btn small fin-compras-hoje" data-act="fechToday">Voltar para hoje</button>' : ''}
  </div>`;
  const wrap = (inner) => `<div class="mini-metas">${nav}<h3 class="mm-titulo">🎯 Mini Metas — ${fmtDate(data)}</h3>${inner}</div>`;
  if (!d || d.data !== data) return wrap(`<p class="mm-sub pad">Carregando as mini metas de ${fmtDate(data)}…</p>`);
  const m = d.miniMetas || {};
  const hora = mmHora(d.ultimaAtualizacao);
  const atualizacao = hora ? `<p class="mm-atualizacao">Última atualização: ${hora} · a tela se atualiza sozinha a cada minuto</p>` : '';
  const form = miniMetasForm(m);

  if (!d.saipos.length) {
    return wrap(`
    <section class="mm-card mm-alerta">
      <div class="mm-grande">⚠ Fechamento do dia ainda não lançado</div>
      <p class="mm-sub">Sem o fechamento de caixa do Saipos de ${fmtDate(data)}, as mini metas não têm número real para mostrar — aqui nada é zero inventado. Lance o fechamento (aba 🧾 Fechamento do dia ou a rotina das 23h20) e esta tela passa a mostrar quanto falta para bater a meta.</p>
    </section>
    ${form}
    ${atualizacao}`);
  }

  const pedidosBloco = m.pedidosSaipos == null
    ? `<section class="mm-card">
        <div class="mm-rotulo">Pedidos do dia (Saipos)</div>
        <div class="mm-grande">Pendente</div>
        <p class="mm-sub">Pendência: pedidos do dia ainda não informados no fechamento do Saipos — sem eles, não dá para dizer quanto falta para a meta de ${m.metaPedidos} pedidos.</p>
      </section>`
    : `<section class="mm-card">
        <div class="mm-rotulo">Pedidos do dia (Saipos)</div>
        <div class="mm-grande">${m.pedidosSaipos} <span class="mm-de">de ${m.metaPedidos}</span></div>
        ${m.faltaPedidos > 0
          ? `<div class="mm-falta">FALTAM ${m.faltaPedidos} pedidos</div>`
          : '<div class="mm-batida">META BATIDA 🎉</div>'}
        ${mmBar(m.pedidosSaipos, m.metaPedidos)}
      </section>`;

  const vendasBloco = m.vendasSaipos == null
    ? `<section class="mm-card">
        <div class="mm-rotulo">Vendas brutas do dia (Saipos)</div>
        <div class="mm-grande">Pendente</div>
        <p class="mm-sub">Pendência: total do Saipos não informado neste dia — sem ele, não dá para dizer quanto falta para a meta de ${finMoney(m.metaVendas)}.</p>
      </section>`
    : `<section class="mm-card">
        <div class="mm-rotulo">Vendas brutas do dia (Saipos)</div>
        <div class="mm-grande">${finMoney(m.vendasSaipos)} <span class="mm-de">de ${finMoney(m.metaVendas)}</span></div>
        ${m.faltaVendas > 0
          ? `<div class="mm-falta">FALTAM ${finMoney(m.faltaVendas)}</div>`
          : '<div class="mm-batida">META BATIDA 🎉</div>'}
        ${mmBar(m.vendasSaipos, m.metaVendas)}
      </section>`;

  const ifoodFonte = m.ifood && m.ifood.fonte === 'saipos' ? 'canais do Saipos'
    : m.ifood && m.ifood.fonte === 'fechamento_ifood' ? 'fechamento iFood (duas contas)' : null;
  const ifoodBloco = !ifoodFonte
    ? `<section class="mm-card">
        <div class="mm-rotulo">iFood</div>
        <div class="mm-grande">Pendente</div>
        <p class="mm-sub">Pendência: nem os canais do Saipos nem o fechamento iFood do dia foram lançados — o iFood do dia não dá para separar ainda.</p>
      </section>`
    : `<section class="mm-card">
        <div class="mm-rotulo">iFood</div>
        <div class="mm-grande">${finMoney(m.ifood.valor)}</div>
        <p class="mm-sub">${m.ifood.pedidos != null ? `${m.ifood.pedidos} pedido(s) · ` : 'pedidos pendentes · '}fonte: ${ifoodFonte}</p>
      </section>`;
  const foraBloco = m.foraIfood && (m.foraIfood.pedidos != null || m.foraIfood.valor != null)
    ? `<section class="mm-card">
        <div class="mm-rotulo">Fora do iFood (direto, balcão, Anota Aí, WhatsApp…)</div>
        <div class="mm-grande">${m.foraIfood.valor != null ? finMoney(m.foraIfood.valor) : '—'}</div>
        <p class="mm-sub">${m.foraIfood.pedidos != null ? `${m.foraIfood.pedidos} pedido(s)` : 'pedidos pendentes'} · total do Saipos menos o iFood (o Anota Aí já está dentro do Saipos pelo robô; nunca soma de novo)</p>
      </section>`
    : `<section class="mm-card">
        <div class="mm-rotulo">Fora do iFood</div>
        <div class="mm-grande">Pendente</div>
        <p class="mm-sub">Pendência: falta o total do Saipos ou a parte do iFood para separar o que passou fora do iFood.</p>
      </section>`;

  // Mix de canais (v2.69.0): % iFood x % outros canais, por valor em
  // destaque e por pedidos embaixo. O mix também é meta: iFood acima do
  // teto do dia (padrão 65%) aparece em destaque âmbar; dentro, em verde.
  const mix = m.mix || {};
  const mixTeto = mix.ifoodMaxPct != null ? mix.ifoodMaxPct : m.ifoodMaxPct;
  const mixBloco = mix.pctIfoodValor == null
    ? `<section class="mm-card">
        <div class="mm-rotulo">Mix de canais</div>
        <div class="mm-grande">Pendente</div>
        <p class="mm-sub">Pendência: falta o total do Saipos ou a parte do iFood para calcular quantos % das vendas são iFood e quantos % são outros canais.</p>
      </section>`
    : `<section class="mm-card">
        <div class="mm-rotulo">Mix de canais (por valor) — teto do iFood: ${mmPct(mixTeto)}</div>
        <div class="mm-mix-numeros">
          <div class="mm-mix-lado">
            <div class="mm-mix-num">${mmPct(mix.pctIfoodValor)}</div>
            <div class="mm-mix-leg">iFood</div>
          </div>
          <div class="mm-mix-lado">
            <div class="mm-mix-num">${mmPct(mix.pctOutrosValor)}</div>
            <div class="mm-mix-leg">Outros canais</div>
          </div>
        </div>
        <div class="mm-mix-bar" role="img" aria-label="Proporção do mix: iFood ${mmPct(mix.pctIfoodValor)}, outros canais ${mmPct(mix.pctOutrosValor)}, teto do iFood em ${mmPct(mixTeto)}">
          <div class="mm-mix-track">
            <div class="mm-mix-seg-ifood" style="width:${mix.pctIfoodValor}%"></div>
            <div class="mm-mix-seg-outros" style="width:${mix.pctOutrosValor}%"></div>
          </div>
          <div class="mm-mix-teto" style="left:${mixTeto}%" title="Teto do iFood: ${mmPct(mixTeto)}"></div>
        </div>
        ${mix.status === 'acima'
          ? `<div class="mm-falta">⚠ iFood acima do teto de ${mmPct(mixTeto)}</div>`
          : '<div class="mm-batida">Mix dentro da meta 🎉</div>'}
        <p class="mm-sub">${mix.pctIfoodPedidos != null
          ? `Por pedidos: iFood ${mmPct(mix.pctIfoodPedidos)} · outros canais ${mmPct(mix.pctOutrosPedidos)} · `
          : 'Por pedidos: pendente (pedidos do dia não informados) · '}fonte do iFood: ${ifoodFonte || '—'}</p>
      </section>`;

  const g = m.gastoEntregas || { ifood: null, manual: null, total: null };
  const entregasBloco = `
  <section class="mm-card">
    <div class="mm-rotulo">Gasto com entregas do dia</div>
    <div class="mm-grande">${g.total != null ? finMoney(g.total) : 'Não lançado'}</div>
    <p class="mm-sub">${g.ifood != null ? `entregas no fechamento iFood: ${finMoney(g.ifood)} · ` : ''}${g.manual != null ? `gasto direto lançado: ${finMoney(g.manual)}` : 'gasto direto (motoboy) não lançado — lance no campo abaixo'}${g.total == null ? ' · nada de entrega lançado neste dia' : ''}</p>
  </section>`;

  const canaisBloco = (m.canaisSaipos || []).length ? `
  <section class="mm-card">
    <div class="mm-rotulo">Canais do Saipos no dia</div>
    ${m.canaisSaipos.map((c) => `<div class="mm-canal"><span>${esc(c.canal)}</span><b>${c.pedidos != null ? `${c.pedidos} pedido(s) · ` : ''}${finMoney(c.valor)}</b></div>`).join('')}
  </section>` : '';

  return wrap(`
  ${pedidosBloco}
  ${vendasBloco}
  <div class="mm-grid">
    ${foraBloco}
    ${ifoodBloco}
  </div>
  ${mixBloco}
  ${entregasBloco}
  ${canaisBloco}
  ${form}
  ${atualizacao}`);
}

// ================= consumo da equipe (v2.67.0) =================
// Lançamento simples do que cada funcionário pegou para consumo: só
// quantidade, sem valor. Totais por funcionário só para administradores.
async function consumoLoad() {
  const p = S.consumoPeriodo;
  const [opcoes, lista] = await Promise.all([
    api('GET', '/api/consumo-equipe/opcoes'),
    api('GET', `/api/consumo-equipe?de=${p.deAplicado}&ate=${p.ateAplicado}`),
  ]);
  S.consumoOpcoes = opcoes;
  S.consumo = lista;
  if (S.user.role === 'admin') {
    S.consumoTotais = await api('GET', `/api/consumo-equipe/totais?de=${p.deAplicado}&ate=${p.ateAplicado}`);
    // Em aberto = tudo que ainda não foi baixado, de qualquer data: é o
    // que a baixa encerra (a baixa não olha o filtro de período da tela).
    S.consumoAberto = await api('GET', `/api/consumo-equipe/totais?de=2000-01-01&ate=${todayISO()}`);
    S.consumoBaixas = (await api('GET', '/api/consumo-equipe/baixas')).baixas;
  } else {
    S.consumoTotais = null;
    S.consumoAberto = null;
    S.consumoBaixas = null;
  }
}

function consumoQtd(n) {
  return String(Number(n)).replace('.', ',');
}

// "27/12/2026 às 18:05" no fuso de quem está vendo a tela.
function consumoBaixaQuando(v) {
  if (!v) return '';
  const d = new Date(v);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} às ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function consumoTotaisLinhas(funcionarios) {
  return funcionarios.map((f) => `
    <article class="item compact list-row fin-row">
      <div class="name">${esc(f.funcionario)} — total: ${consumoQtd(f.totalGeral)} itens (${f.lancamentos} lançamento(s))</div>
      <div class="who fin-meta">${f.porProduto.map((pp) => `${esc(pp.item)} × ${consumoQtd(pp.quantidade)} ${esc(pp.unidade)}`).join(' · ')}</div>
    </article>`).join('');
}

function viewConsumoEquipe() {
  const op = S.consumoOpcoes;
  const lista = S.consumo?.lancamentos || [];
  const p = S.consumoPeriodo;
  const souAdmin = S.user.role === 'admin';
  if (!op) return '<p class="muted pad">Carregando o consumo da equipe…</p>';
  const form = `
  <div class="card pad">
    <h3>🍽️ Lançar consumo</h3>
    <div class="form">
      <label>Quem consumiu?
        <select id="consumoFuncionario">
          ${op.funcionarios.map((f) => `<option value="${f.id}" ${f.id === S.user.id ? 'selected' : ''}>${esc(f.nome)}</option>`).join('')}
        </select>
      </label>
      <label>O que pegou? (digite o começo e toque na sugestão)
        <input id="consumoProduto" list="consumoProdutos" autocomplete="off" placeholder="ex.: Coca-Cola">
        <datalist id="consumoProdutos">
          ${op.produtos.map((i) => `<option value="${esc(i.nome)}"></option>`).join('')}
        </datalist>
      </label>
      <label>Quantidade
        <input id="consumoQtd" type="number" inputmode="decimal" step="any" min="0" placeholder="ex.: 1">
      </label>
      <button class="btn primary block" data-act="consumoSalvar">✔ Lançar consumo</button>
      <p class="muted">Só a quantidade — nenhum valor. Errou? Exclua o lançamento na lista e lance de novo.</p>
    </div>
  </div>`;
  const filtro = `
  <div class="fin-compras-nav" aria-label="Escolher o período do consumo">
    <label class="fin-dia-campo">De
      <input id="consumoDe" type="date" value="${esc(p.de)}" aria-label="Data inicial">
    </label>
    <label class="fin-dia-campo">Até
      <input id="consumoAte" type="date" value="${esc(p.ate)}" aria-label="Data final">
    </label>
    <button class="btn fin-dia-btn" data-act="consumoFiltrar">Filtrar</button>
    <button class="btn fin-dia-btn" data-act="consumoHoje">Hoje</button>
  </div>`;
  const linhas = lista.length ? lista.map((l) => {
    const podeExcluir = souAdmin || l.lancadoPorId === S.user.id;
    return `<article class="item compact list-row">
      <div class="name">${esc(l.funcionario)} — ${esc(l.item)} × ${consumoQtd(l.quantidade)} ${esc(l.unidade)}</div>
      <div class="who">${fmtDate(l.data)} · lançado por ${esc(l.lancadoPor || '—')}</div>
      ${podeExcluir ? `<div class="btns"><button class="btn icon-btn square-btn" data-act="consumoExcluir" data-id="${l.id}" title="Excluir lançamento" aria-label="Excluir lançamento">🗑</button></div>` : ''}
    </article>`;
  }).join('') : '<div class="card pad center">Nenhum consumo lançado neste período.</div>';
  let totais = '';
  if (souAdmin && S.consumoTotais) {
    const t = S.consumoTotais;
    totais = `
    <h3 class="fin-bloco-titulo"><span>Totais por funcionário — ${fmtDate(t.de)} a ${fmtDate(t.ate)}</span></h3>
    ${t.funcionarios.length ? consumoTotaisLinhas(t.funcionarios) : '<div class="card pad center">Sem consumo de ninguém neste período.</div>'}
    <p class="muted pad">Só quantidades, sem valor — a soma para descontar no pagamento dos freelancers é feita pelo Elvis a partir daqui.</p>`;
  }
  // Baixa do pagamento (v2.70.0, só administrador): encerra TUDO que está
  // em aberto (de qualquer data, sem olhar o filtro de período) e guarda
  // no histórico. Sem nada em aberto, mostra quando foi a última baixa.
  let baixa = '';
  if (souAdmin && S.consumoAberto) {
    const aberto = S.consumoAberto.funcionarios || [];
    const ultima = (S.consumoBaixas || [])[0];
    if (S.consumoBaixaPendente && aberto.length) {
      baixa = `
    <div class="card pad">
      <h3>💰 Dar baixa no consumo da equipe?</h3>
      <p>Feito o pagamento, a baixa encerra <b>tudo que está em aberto</b> (de qualquer data, não só do período do filtro) e guarda no histórico. As telas atuais voltam a zero. Vai ser baixado:</p>
      ${consumoTotaisLinhas(aberto)}
      <div class="btns">
        <button class="btn primary" data-act="consumoBaixaConfirmar">✔ Confirmar baixa</button>
        <button class="btn" data-act="consumoBaixaCancelar">Cancelar</button>
      </div>
    </div>`;
    } else if (aberto.length) {
      baixa = `
    <div class="pad-top">
      <button class="btn primary block" data-act="consumoBaixaPedir">💰 Dar baixa (pagamento feito)</button>
      <p class="muted">A baixa encerra tudo que está em aberto e guarda no histórico de baixas, aqui embaixo.</p>
    </div>`;
    } else {
      baixa = `
    <div class="card pad center">Nada em aberto${ultima ? ` · última baixa em ${consumoBaixaQuando(ultima.dataHora)} por ${esc(ultima.baixadoPor || '—')}` : ''}</div>`;
    }
  }
  // Histórico de baixas (v2.70.0, só administrador): cada baixa com os
  // totais por funcionário daquele momento e, expandindo, os lançamentos.
  let historico = '';
  if (souAdmin && S.consumoBaixas) {
    const det = S.consumoBaixaDetalhe;
    historico = `
    <h3 class="fin-bloco-titulo"><span>Histórico de baixas</span></h3>
    ${S.consumoBaixas.length ? S.consumoBaixas.map((b) => `
    <article class="item compact list-row fin-row">
      <div class="name">Baixa de ${consumoBaixaQuando(b.dataHora)} — ${b.lancamentos} lançamento(s)</div>
      <div class="who fin-meta">por ${esc(b.baixadoPor || '—')} · período de ${b.periodoDe ? fmtDate(b.periodoDe) : '—'} a ${b.periodoAte ? fmtDate(b.periodoAte) : '—'}</div>
      <div class="who fin-meta">${(b.totais || []).map((t) => `${esc(t.funcionario)}: ${consumoQtd(t.totalQuantidade)} itens (${(t.itens || []).map((i) => `${esc(i.item)} × ${consumoQtd(i.quantidade)} ${esc(i.unidade)}`).join(' · ')})`).join('<br>')}</div>
      <div class="btns"><button class="btn icon-btn" data-act="consumoBaixaVer" data-id="${b.id}">${det && det.id === b.id ? 'Fechar' : 'Ver lançamentos'}</button></div>
      ${det && det.id === b.id ? `<div class="who fin-meta">${(det.lancamentosDetalhe || []).map((l) => `${fmtDate(l.data)} · ${esc(l.funcionario)} — ${esc(l.item)} × ${consumoQtd(l.quantidade)} ${esc(l.unidade)} (lançado por ${esc(l.lancadoPor || '—')})`).join('<br>') || 'Sem lançamentos.'}</div>` : ''}
    </article>`).join('') : '<div class="card pad center">Nenhuma baixa feita ainda.</div>'}`;
  }
  return `
  ${howTo('consumoequipe')}
  ${form}
  ${filtro}
  <h3 class="fin-bloco-titulo"><span>Lançamentos de ${fmtDate(p.deAplicado)} a ${fmtDate(p.ateAplicado)}</span></h3>
  ${linhas}
  ${totais}
  ${baixa}
  ${historico}`;
}

async function vendasLoad() {
  S.vendas = await api('GET', `/api/admin/vendas?data=${S.vendasDate}`);
}

const FIN_COMPRA_SIT = {
  pago: ['pago', 'green'],
  a_pagar: ['a pagar', 'orange'],
  registrada: ['comprado', 'green'],
};

function finCompraRow(c) {
  const [sitLabel, sitClass] = FIN_COMPRA_SIT[c.situacao] || [c.situacao, ''];
  const qtd = c.quantidade != null
    ? `${fmtQty(c.quantidade)} ${esc(c.unidade || 'unidade')}${c.precoUnitario != null ? ` × ${finMoney(c.precoUnitario)}` : ''}`
    : 'quantidade não informada';
  const meta = [
    c.fornecedor ? esc(c.fornecedor) : 'fornecedor não informado',
    qtd,
    c.pagoEm ? `pago em ${fmtDate(c.pagoEm)}${c.formaPagamento ? ` · ${esc(c.formaPagamento)}` : ''}` : '',
    !c.pagoEm && c.vencimento ? `vence ${fmtDate(c.vencimento)}` : '',
    c.descricao ? esc(c.descricao) : '',
  ].filter(Boolean).join(' · ');
  // Linha do total da nota (conta do Financeiro, com Detalhes): fundo
  // laranja para não confundir com as linhas dos itens da compra.
  const ehTotalNota = !!c.contaId;
  return `
  <article class="item compact list-row fin-row fin-compra-row${ehTotalNota ? ' fin-compra-total' : ''}">
    <div class="name">${esc(c.item)} ${ehTotalNota ? '<span class="tag fin-tag-total">total da nota</span>' : ''}<span class="tag ${sitClass}">${sitLabel}</span>${c.anexos ? ` <span class="tag" title="${c.anexos} documento(s) guardado(s)">📎 ${c.anexos}</span>` : ''}</div>
    <div class="btns fin-btns"><span class="fin-valor${finValorClass(finMoney(c.valor))}">${finMoney(c.valor)}</span>${c.contaId ? `<button class="btn small" data-act="finDetalhes" data-id="${c.contaId}" title="Detalhes e comprovantes">Detalhes</button>` : ''}</div>
    <div class="who fin-meta">${meta}</div>
  </article>`;
}

function viewComprasDia() {
  const d = S.comprasDia;
  const per = S.comprasPeriodo;
  const hoje = todayISO();
  // Compras por data vive dentro da aba aberta: na aba PJ só compras PJ, na
  // aba PF só compras PF, em Duvidoso só duvidosas. Nada da outra
  // titularidade aparece aqui, nem no total.
  const key = S.finFilter.titularidade;
  const rotulo = { pj: 'Pessoa Jurídica — PJ Caldos Caldin', pf: 'Pessoa Física — PF Elvis', duvidoso: 'Duvidoso — classificar' }[key];
  const periodoTxt = per.deAplicado === per.ateAplicado
    ? (per.deAplicado === hoje ? `hoje, ${fmtDate(per.deAplicado)}` : fmtDate(per.deAplicado))
    : `${fmtDate(per.deAplicado)} a ${fmtDate(per.ateAplicado)}`;
  const datasPendentes = per.de !== per.deAplicado || per.ate !== per.ateAplicado;
  const nav = `
  <section class="fin-periodo" aria-label="Período das compras">
    <h3 class="fin-periodo-titulo">Compras do período</h3>
    <div class="fin-periodo-campos">
      <label>Data início
        <input id="finComprasDe" type="date" value="${esc(per.de)}" aria-label="Data início das compras">
      </label>
      <label>Data fim
        <input id="finComprasAte" type="date" value="${esc(per.ate)}" aria-label="Data fim das compras">
      </label>
      <button class="btn primary fin-filtrar" data-act="finComprasFiltrar">Filtrar</button>
      <button class="btn fin-hoje" data-act="finComprasHoje">Hoje</button>
    </div>
    <p class="muted fin-filtro-nota" id="finComprasPeriodoNota">${datasPendentes
      ? 'Datas alteradas: toque em <b>Filtrar</b> para listar as compras desse período.'
      : `Mostrando compras de <b>${periodoTxt}</b>, só de ${rotulo}.`}</p>
  </section>`;
  if (!d || d.de !== per.deAplicado || d.ate !== per.ateAplicado) {
    return `${nav}<p class="muted pad">Carregando compras de ${periodoTxt}…</p>`;
  }
  const list = (d.compras || []).filter((c) => (c.titularidade || 'pj') === key);
  const total = list.reduce((sum, c) => sum + Number(c.valor || 0), 0);
  // Agrupado por dia, do mais recente para o mais antigo, com o total do dia.
  const dias = [...new Set(list.map((c) => c.dataCompra || per.deAplicado))].sort().reverse();
  const blocoDia = (data) => {
    const doDia = list.filter((c) => (c.dataCompra || per.deAplicado) === data);
    const totalDia = doDia.reduce((sum, c) => sum + Number(c.valor || 0), 0);
    const titulo = data === hoje ? `Hoje · ${fmtDate(data)}` : fmtDate(data);
    return `
  <section class="group fin-bloco">
    <h3 class="fin-bloco-titulo"><span>${titulo} <span class="fin-bloco-qtd">${doDia.length} compra(s)</span></span><b class="${finValorClass(finMoney(totalDia)).trim()}">${finMoney(totalDia)}</b></h3>
    ${doDia.map(finCompraRow).join('')}
  </section>`;
  };
  return `
  ${nav}
  <div class="fin-totais fin-compras-totais">
    ${finTotal(`Total comprado no período — ${rotulo}`, total, `${list.length} compra(s) · ${periodoTxt}`)}
  </div>
  <p class="muted fin-filtro-nota">Tudo que foi comprado de <b>${fmtDate(per.deAplicado)}</b> a <b>${fmtDate(per.ateAplicado)}</b> em <b>${rotulo}</b>, item por item, agrupado por dia. Compra a prazo aparece no dia da compra, sem duplicar quando a conta vencer ou for paga.</p>
  ${list.length ? dias.map(blocoDia).join('') : `<section class="group fin-bloco"><div class="card pad center">Nenhuma compra ${key === 'pj' ? 'da loja (PJ)' : key === 'pf' ? 'pessoal (PF)' : 'duvidosa'} neste período.</div></section>`}`;
}

// Painel visual do Financeiro (23/12/2026, pedido do Elvis): de relance,
// o que aconteceu, quais boletos vencem e quais entradas caem na conta.
// Só usa contas já lançadas da aba aberta — nenhum valor inventado e
// nenhuma baixa presumida: aberto continua aberto até ele dar baixa.
function finPainelVisual(daAba, rotuloAba) {
  const hoje = S.financeiro?.hoje || todayISO();
  const dia = (offset) => {
    const d = new Date(`${hoje}T12:00:00`);
    d.setDate(d.getDate() + offset);
    return d.toISOString().slice(0, 10);
  };
  const amanha = dia(1);
  const abertos = daAba.filter((c) => !c.pagoEm);
  const pagar = abertos.filter((c) => c.tipo !== 'receber');
  const receber = abertos.filter((c) => c.tipo === 'receber');
  const vencidos = pagar.filter((c) => c.situacao === 'vencido');
  const vencemHoje = pagar.filter((c) => c.vencimento === hoje);
  const vencemAmanha = pagar.filter((c) => c.vencimento === amanha);
  const proximos7 = pagar.filter((c) => c.vencimento > hoje && c.vencimento <= dia(7));
  const entradas7 = receber.filter((c) => c.vencimento && c.vencimento <= dia(7));
  const semData = abertos.filter((c) => !c.vencimento);
  const saldoPrevisto = finSoma(receber) - finSoma(pagar);
  const maior = Math.max(finSoma(pagar), finSoma(receber), 1);
  const pctPagar = Math.round((finSoma(pagar) / maior) * 100);
  const pctReceber = Math.round((finSoma(receber) / maior) * 100);
  // Cartões do painel: tocar num cartão abre logo abaixo a lista detalhada
  // das contas dele (pedido do Elvis em 29/12/2026, com print: "qdo clico em
  // cima para ver mais detalhes ele nao explode... deveria vir embaixo
  // organizado"). As listas são as MESMAS dos cartões — total do detalhe é
  // sempre o total do cartão, sem filtro de mês/busca no meio.
  const ordenaVencimento = (a, b) => {
    const va = a.vencimento || '9999-12-31';
    const vb = b.vencimento || '9999-12-31';
    if (va !== vb) return va < vb ? -1 : 1;
    return (b.valor || 0) - (a.valor || 0);
  };
  const categorias = [
    { key: 'vencidos', rotulo: '⚠ Vencidos', lista: vencidos, classe: 'vencido', nota: 'pagar primeiro', titulo: '⚠ Vencidos e atrasados' },
    { key: 'hoje', rotulo: 'Vence hoje', lista: vencemHoje, classe: 'hoje', titulo: 'Vence hoje' },
    { key: 'amanha', rotulo: 'Vence amanhã', lista: vencemAmanha, classe: 'amanha', titulo: 'Vence amanhã' },
    { key: 'prox7', rotulo: 'Próximos 7 dias', lista: proximos7, classe: 'proximos', titulo: 'Próximos 7 dias' },
    { key: 'entradas7', rotulo: 'Entradas em 7 dias', lista: entradas7, classe: 'entradas', nota: 'repasse e recebíveis', titulo: 'Entradas em 7 dias' },
    { key: 'semdata', rotulo: 'Sem vencimento', lista: semData, classe: 'semdata', nota: 'confirmar a data', titulo: 'Sem vencimento', ordenar: (a, b) => normText(a.contraparte || a.descricao).localeCompare(normText(b.contraparte || b.descricao)) },
  ];
  const kpi = (cat) => {
    const aberto = S.finKpiAberto === cat.key;
    return `
    <button type="button" class="fin-kpi ${cat.classe} ${aberto ? 'aberto' : ''}" data-act="finKpi" data-key="${cat.key}" aria-expanded="${aberto}" title="Toque para ${aberto ? 'fechar' : 'ver'} os itens deste cartão">
      <span>${cat.rotulo} ${aberto ? '▾' : '▸'}</span>
      <b class="${finValorClass(finMoney(finSoma(cat.lista))).trim()}">${finMoney(finSoma(cat.lista))}</b>
      <small>${cat.lista.length} conta(s)${cat.nota ? ` · ${cat.nota}` : ''} · ${aberto ? 'toque p/ fechar' : 'toque p/ ver'}</small>
    </button>`;
  };
  const catAberta = categorias.find((c) => c.key === S.finKpiAberto);
  const detalhe = catAberta ? `
    <section class="fin-kpi-detalhe ${catAberta.classe}" aria-label="Detalhe do cartão ${catAberta.titulo}">
      <h3 class="fin-bloco-titulo"><span>${catAberta.titulo} <span class="fin-bloco-qtd">${catAberta.lista.length} conta(s)</span></span><b class="${finValorClass(finMoney(finSoma(catAberta.lista))).trim()}">${finMoney(finSoma(catAberta.lista))}</b></h3>
      ${catAberta.lista.length ? [...catAberta.lista].sort(catAberta.ordenar || ordenaVencimento).map(finRow).join('') : '<div class="card pad center">Nenhuma conta neste cartão.</div>'}
    </section>` : '';
  // Linha do tempo: próximos 14 dias, dia a dia, saída vermelha e
  // entrada verde (repasse iFood e outras contas a receber lançadas).
  const dias = [];
  for (let i = 0; i < 14; i += 1) {
    const data = dia(i);
    const sai = pagar.filter((c) => c.vencimento === data);
    const entra = receber.filter((c) => c.vencimento === data);
    if (!sai.length && !entra.length) continue;
    const rotulo = i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : fmtDate(data);
    dias.push(`
      <div class="fin-dia ${i === 0 ? 'hoje' : ''}">
        <div class="fin-dia-data"><b>${rotulo}</b><small>${fmtDate(data)}</small></div>
        <div class="fin-dia-valores">
          ${sai.length ? `<span class="fin-sai">− ${finMoney(finSoma(sai))}<small>${sai.length} a pagar</small></span>` : ''}
          ${entra.length ? `<span class="fin-entra">+ ${finMoney(finSoma(entra))}<small>${entra.length} entrada(s)</small></span>` : ''}
        </div>
      </div>`);
  }
  // O que aconteceu: últimas baixas da aba, da mais recente para a antiga.
  const movimentos = daAba.filter((c) => c.pagoEm)
    .sort((a, b) => (a.pagoEm < b.pagoEm ? 1 : -1)).slice(0, 8);
  const movimento = (c) => `
    <div class="fin-mov">
      <span class="fin-mov-icone ${c.tipo === 'receber' ? 'entra' : 'sai'}">${c.tipo === 'receber' ? '↓' : '↑'}</span>
      <span class="fin-mov-nome">${esc(c.contraparte || c.descricao)}<small>${c.tipo === 'receber' ? 'recebido' : 'pago'} em ${fmtDate(c.pagoEm)}${c.formaPagamento ? ` · ${esc(c.formaPagamento)}` : ''}</small></span>
      <b class="${c.tipo === 'receber' ? 'fin-entra-txt' : 'fin-sai-txt'}">${c.tipo === 'receber' ? '+' : '−'} ${finMoney(c.valorPago != null ? c.valorPago : c.valor)}</b>
    </div>`;
  return `
  <section class="fin-dashboard" aria-label="Resumo visual do financeiro de ${rotuloAba}">
    <div class="fin-hero ${saldoPrevisto < 0 ? 'negativo' : ''}">
      <span>Saldo previsto das contas em aberto · ${rotuloAba}</span>
      <b class="${finValorClass(finMoney(Math.abs(saldoPrevisto))).trim()}">${saldoPrevisto < 0 ? '− ' : ''}${finMoney(Math.abs(saldoPrevisto))}</b>
      <small>entradas previstas menos boletos a pagar já lançados — sem presumir pagamento</small>
      <div class="fin-barras" aria-hidden="true">
        <div class="fin-barra sai" style="width:${pctPagar}%"></div>
        <div class="fin-barra entra" style="width:${pctReceber}%"></div>
      </div>
      <div class="fin-legenda"><span><i class="sai"></i>A pagar ${finMoney(finSoma(pagar))}</span><span><i class="entra"></i>A receber ${finMoney(finSoma(receber))}</span></div>
    </div>
    <div class="fin-kpis">
      ${categorias.map(kpi).join('')}
    </div>
    ${detalhe}
    <div class="fin-colunas">
      <section class="fin-cartao">
        <h3>📅 Próximos 14 dias</h3>
        ${dias.length ? dias.join('') : '<p class="muted">Nenhum vencimento nem entrada lançados nos próximos 14 dias.</p>'}
      </section>
      <section class="fin-cartao">
        <h3>🧾 O que aconteceu</h3>
        ${movimentos.length ? movimentos.map(movimento).join('') : '<p class="muted">Nenhum pagamento ou recebimento com baixa ainda nesta aba.</p>'}
      </section>
    </div>
  </section>`;
}

function viewFinanceiro() {
  if (S.user.role !== 'admin') return '<div class="card pad center">Financeiro só para administradores.</div>';
  const d = S.financeiro;
  if (!d) return '<p class="muted pad">Carregando financeiro…</p>';
  const f = finFiltroAba();
  const titularidade = S.finFilter.titularidade;
  const todas = d.contas || [];
  // Abas de formulário com separação total: na aba PJ a visualização é somente
  // coisas da PJ; mudando de aba muda tudo, com o mesmo estilo. Nada da outra
  // titularidade aparece nem filtra aqui.
  const daAba = finContasDaAba();
  // Meses só das contas em aberto desta aba + mês atual, para o filtro por mês
  const meses = [...new Set([todayISO().slice(0, 7), ...daAba.filter((c) => !c.pagoEm).map((c) => finDataRef(c).slice(0, 7)).filter(Boolean)])].sort().reverse();
  const mesLabel = (m) => { const [y, mm] = m.split('-'); return `${mm}/${y}`; };
  const rotuloAba = { pj: 'Pessoa Jurídica', pf: 'Pessoa Física', duvidoso: 'Duvidoso' }[titularidade];
  // Abas de formulário, nesta ordem: Pessoa Jurídica (a que abre), Pessoa
  // Física e Duvidoso ao lado. O selo vermelho, dentro da própria aba, mostra
  // quantas contas vencidas há nela, mesmo sem abrir.
  const aba = (key, titulo, sub) => {
    const vencidas = titularidade === key
      ? todas.filter((c) => (c.titularidade || 'pj') === key && c.situacao === 'vencido' && !c.pagoEm).length
      : 0;
    return `<button class="fin-aba ${titularidade === key ? 'on' : ''}" role="tab" aria-selected="${titularidade === key}" data-act="finFilter" data-group="titularidade" data-key="${key}" aria-label="${titulo}${vencidas ? `, ${vencidas} conta(s) vencida(s)` : ''}">
      ${vencidas ? `<span class="fin-aba-vencidas" title="${vencidas} conta(s) vencida(s)">⚠ ${vencidas}</span>` : ''}
      <span class="fin-aba-titulo">${titulo}</span>
      <small>${sub}</small></button>`;
  };
  const pendentes = finPendentes();
  const aPagar = pendentes.filter((c) => c.tipo !== 'receber' && c.situacao !== 'vencido');
  const aReceber = pendentes.filter((c) => c.tipo === 'receber' && c.situacao !== 'vencido');
  const vencidos = pendentes.filter((c) => c.situacao === 'vencido');
  // Pagamentos efetuados e recebimentos do período aplicado (abre em hoje)
  const baixados = finPagosPeriodo();
  const pagamentos = baixados.filter((c) => c.tipo !== 'receber');
  const recebimentos = baixados.filter((c) => c.tipo === 'receber');
  const periodoTxt = f.deAplicado === f.ateAplicado
    ? (f.deAplicado === todayISO() ? `hoje, ${fmtDate(f.deAplicado)}` : fmtDate(f.deAplicado))
    : `${fmtDate(f.deAplicado)} a ${fmtDate(f.ateAplicado)}`;
  const datasPendentes = f.de !== f.deAplicado || f.ate !== f.ateAplicado;
  const temFiltro = !!(f.busca || f.mes || f.deAplicado !== todayISO() || f.ateAplicado !== todayISO());
  return `
  <div class="row-between pad-top cabecalho-tela">
    <h2>Financeiro</h2>
    <button class="btn primary small" data-act="finNew">+ Nova conta</button>
  </div>
  <p class="muted">${esc(d.empresa?.nome || S.user.companyName || '')} · ${esc(companyCnpjText(d.empresa || S.user))}</p>
  <div class="fin-abas" role="tablist" aria-label="Pessoa jurídica, pessoa física ou duvidoso">
    ${aba('pj', 'Pessoa Jurídica', 'PJ Caldos Caldin')}
    ${aba('pf', 'Pessoa Física', 'PF Elvis')}
    ${aba('duvidoso', 'Duvidoso', 'classificar')}
  </div>
  <div class="fin-painel" role="tabpanel" aria-label="Financeiro de ${rotuloAba}">
  ${finViewSwitch()}
  ${S.finView === 'metas' && titularidade === 'pj' ? viewMiniMetas() : S.finView === 'fechamento' && titularidade === 'pj' ? viewFechamentoDia() : S.finView === 'vendas' && titularidade === 'pj' ? viewVendas() : S.finView === 'compras' ? viewComprasDia() : `
  ${finPainelVisual(daAba, rotuloAba)}
  <div class="fin-totais">
    ${finTotal('A pagar', finSoma(pendentes.filter((c) => c.tipo !== 'receber')), `${pendentes.filter((c) => c.tipo !== 'receber').length} conta(s) em aberto`)}
    ${finTotal('Vencido / atrasado', finSoma(vencidos), `${vencidos.length} conta(s)`, vencidos.length > 0)}
    ${finTotal('A receber', finSoma(pendentes.filter((c) => c.tipo === 'receber')), `${pendentes.filter((c) => c.tipo === 'receber').length} conta(s) em aberto`)}
    ${finTotal('Pagos e recebidos', finSomaPago(baixados), `${baixados.length} conta(s) · ${periodoTxt}`)}
  </div>
  <section class="fin-periodo" aria-label="Período de pagamentos e recebimentos">
    <h3 class="fin-periodo-titulo">Pagamentos e recebimentos do período</h3>
    <div class="fin-periodo-campos">
      <label>Data inicial
        <input id="finDe" data-fin-field="de" type="date" value="${esc(f.de)}">
      </label>
      <label>Data final
        <input id="finAte" data-fin-field="ate" type="date" value="${esc(f.ate)}">
      </label>
      <button class="btn primary fin-filtrar" data-act="finFiltrar">Filtrar</button>
      <button class="btn fin-hoje" data-act="finHoje">Hoje</button>
    </div>
    <p class="muted fin-filtro-nota" id="finPeriodoNota">${datasPendentes
      ? 'Datas alteradas: toque em <b>Filtrar</b> para listar os pagamentos e recebimentos desse período.'
      : `Mostrando pagamentos efetuados e recebimentos de <b>${periodoTxt}</b>, só de ${rotuloAba}.`}</p>
    <div class="fin-totais fin-totais-periodo">
      ${finTotal('Total gasto no período', finSomaPago(pagamentos), `${pagamentos.length} pagamento(s) efetuado(s)`)}
      ${finTotal('Total recebido no período', finSomaPago(recebimentos), `${recebimentos.length} recebimento(s)`)}
    </div>
  </section>
  <div class="fin-filtros">
    <label>Mês (contas em aberto)
      <select id="finMes" data-fin-field="mes">
        <option value="">Todos os meses</option>
        ${meses.map((m) => `<option value="${m}" ${f.mes === m ? 'selected' : ''}>${mesLabel(m)}</option>`).join('')}
      </select>
    </label>
    ${temFiltro ? '<button class="btn small fin-limpar" data-act="finClearFilters">Limpar filtros</button>' : ''}
  </div>
  <div class="search-box"><input id="finSearch" type="search" placeholder="Buscar fornecedor, cliente ou descrição…" value="${esc(f.busca || '')}"></div>
  ${finBloco('⚠ Vencidos e atrasados', vencidos, `Nenhuma conta vencida de ${rotuloAba}. 🎉`, 'fin-bloco-vencidos')}
  ${finBloco('🧾 Boletos e contas a pagar', aPagar, `Nenhuma conta a pagar de ${rotuloAba} neste filtro.`)}
  ${finBloco('💚 Entradas previstas — contas a receber', aReceber, `Nenhuma conta a receber de ${rotuloAba} neste filtro.`, 'fin-bloco-entradas')}
  ${finBloco('Pagamentos efetuados', pagamentos, `Nenhum pagamento efetuado de ${rotuloAba} em ${periodoTxt}.`, '', finSomaPago)}
  ${finBloco('Recebimentos', recebimentos, `Nenhum recebimento de ${rotuloAba} em ${periodoTxt}.`, '', finSomaPago)}
  `}
  </div>`;
}

function finForm(c, titularidadePadrao) {
  const v = c || { tipo: 'pagar', titularidade: titularidadePadrao || 'pj', descricao: '', contraparte: '', valor: '', vencimento: '', pagoEm: '', valorPago: '', formaPagamento: '', observacoes: '' };
  return `
    <label>Tipo
      <select name="tipo">
        <option value="pagar" ${v.tipo === 'pagar' ? 'selected' : ''}>A pagar (fornecedor)</option>
        <option value="receber" ${v.tipo === 'receber' ? 'selected' : ''}>A receber (cliente)</option>
      </select>
    </label>
    <label>Titularidade (de quem é a conta)
      <select name="titularidade">
        <option value="pj" ${(v.titularidade || 'pj') === 'pj' ? 'selected' : ''}>PJ Caldos Caldin (loja)</option>
        <option value="pf" ${v.titularidade === 'pf' ? 'selected' : ''}>PF Elvis (pessoal/família)</option>
        <option value="duvidoso" ${v.titularidade === 'duvidoso' ? 'selected' : ''}>Duvidoso (classificar depois)</option>
      </select>
    </label>
    <label>Fornecedor / cliente
      <input name="contraparte" maxlength="150" value="${esc(v.contraparte || '')}" placeholder="ex.: SPAL, Bello Alimentos">
    </label>
    <label>Descrição
      <input name="descricao" maxlength="200" value="${esc(v.descricao || '')}" placeholder="ex.: Boleto Coca-Cola, aluguel">
    </label>
    <label>Valor (R$)
      <input name="valor" inputmode="decimal" required value="${v.valor === '' ? '' : esc(String(v.valor).replace('.', ','))}" placeholder="ex.: 685,84">
    </label>
    <label>Vencimento (deixe vazio se não tiver data)
      <input name="vencimento" type="date" value="${esc(v.vencimento || '')}">
    </label>
    <label class="chk"><input type="checkbox" name="compra" ${v.origem === 'compra-manual' || v.compra ? 'checked' : ''}> É compra (aparece em Compras por data)</label>
    <label>Data da compra (se for compra)
      <input name="dataCompra" type="date" value="${esc(v.dataCompra || v.pagoEm || todayISO())}">
    </label>
    <label>Observações
      <input name="observacoes" maxlength="500" value="${esc(v.observacoes || '')}">
    </label>
    ${c ? `<button type="button" class="btn danger small" data-act="finDelete" data-id="${c.id}">✕ Excluir esta conta</button>` : ''}`;
}

function finBody(fd) {
  return {
    tipo: fd.get('tipo'),
    titularidade: fd.get('titularidade') || 'pj',
    contraparte: fd.get('contraparte'),
    descricao: fd.get('descricao'),
    valor: fd.get('valor'),
    vencimento: fd.get('vencimento') || null,
    compra: fd.has('compra'),
    dataCompra: fd.get('dataCompra') || null,
    observacoes: fd.get('observacoes'),
  };
}

async function finReload() {
  const [contas, comprasDia, vendas] = await Promise.all([
    api('GET', '/api/admin/financeiro?situacao=todos'),
    api('GET', `/api/admin/financeiro/compras-dia?de=${S.comprasPeriodo.deAplicado}&ate=${S.comprasPeriodo.ateAplicado}`),
    api('GET', `/api/admin/vendas?data=${S.vendasDate}`),
  ]);
  S.financeiro = contas;
  S.comprasDia = comprasDia;
  S.vendas = vendas;
}

async function finComprasLoad() {
  S.comprasDia = await api('GET', `/api/admin/financeiro/compras-dia?de=${S.comprasPeriodo.deAplicado}&ate=${S.comprasPeriodo.ateAplicado}`);
}

Object.assign(VIEWS, { financeiro: viewFinanceiro, fechamentocaixa: viewFechamentoDia, consumoequipe: viewConsumoEquipe });
Object.assign(ACT, {
  consumoSalvar: async () => {
    const funcionarioId = document.getElementById('consumoFuncionario')?.value || '';
    const produtoNome = (document.getElementById('consumoProduto')?.value || '').trim();
    const qtdRaw = document.getElementById('consumoQtd')?.value || '';
    if (!funcionarioId) { toast('Escolha quem consumiu', 'error'); return; }
    const prod = (S.consumoOpcoes?.produtos || [])
      .find((i) => i.nome.toLowerCase() === produtoNome.toLowerCase());
    if (!prod) { toast('Digite o produto e toque na sugestão da lista', 'error'); return; }
    const quantidade = Number(String(qtdRaw).replace(',', '.'));
    if (!quantidade || quantidade <= 0) { toast('Informe a quantidade (maior que zero)', 'error'); return; }
    await api('POST', '/api/consumo-equipe', { funcionarioId, itemId: prod.id, quantidade });
    toast(`Consumo lançado: ${prod.nome} × ${consumoQtd(quantidade)} ✔`);
    await consumoLoad();
    render();
  },
  consumoExcluir: async (el) => {
    if (!confirm('Excluir este lançamento de consumo?')) return;
    await api('DELETE', `/api/consumo-equipe/${el.dataset.id}`);
    await consumoLoad();
    render();
    toast('Lançamento excluído');
  },
  consumoFiltrar: async () => {
    const de = document.getElementById('consumoDe')?.value;
    const ate = document.getElementById('consumoAte')?.value;
    if (de) S.consumoPeriodo.de = de;
    if (ate) S.consumoPeriodo.ate = ate;
    S.consumoPeriodo.deAplicado = S.consumoPeriodo.de;
    S.consumoPeriodo.ateAplicado = S.consumoPeriodo.ate;
    await consumoLoad();
    render();
  },
  consumoHoje: async () => {
    const h = todayISO();
    S.consumoPeriodo = { de: h, ate: h, deAplicado: h, ateAplicado: h };
    await consumoLoad();
    render();
  },
  consumoBaixaPedir: () => {
    S.consumoBaixaPendente = true;
    render();
  },
  consumoBaixaCancelar: () => {
    S.consumoBaixaPendente = false;
    render();
  },
  consumoBaixaConfirmar: async () => {
    const r = await api('POST', '/api/consumo-equipe/baixa');
    S.consumoBaixaPendente = false;
    S.consumoBaixaDetalhe = null;
    await consumoLoad();
    render();
    toast(`Baixa feita: ${r.baixa.lancamentos} lançamento(s) encerrados e guardados no histórico ✔`);
  },
  consumoBaixaVer: async (el) => {
    if (S.consumoBaixaDetalhe && S.consumoBaixaDetalhe.id === el.dataset.id) {
      S.consumoBaixaDetalhe = null;
      render();
      return;
    }
    const d = await api('GET', `/api/consumo-equipe/baixas/${el.dataset.id}`);
    S.consumoBaixaDetalhe = d.baixa;
    render();
  },
});
Object.assign(ACT, {
  finView: async (el) => {
    S.finView = ['compras', 'vendas', 'fechamento', 'metas'].includes(el.dataset.key) ? el.dataset.key : 'contas';
    render();
    if (S.finView === 'compras' && (S.comprasDia?.de !== S.comprasPeriodo.deAplicado || S.comprasDia?.ate !== S.comprasPeriodo.ateAplicado)) {
      await finComprasLoad();
      render();
    }
    if (S.finView === 'vendas' && S.vendas?.data !== S.vendasDate) {
      await vendasLoad();
      render();
    }
    if (S.finView === 'fechamento' && S.fechamento?.data !== S.vendasDate) {
      await fechLoad();
      render();
    }
    if (S.finView === 'metas' && S.fechamento?.data !== S.vendasDate) {
      await fechLoad();
      render();
    }
    miniMetasAutoRefresh();
  },
  metasSave: async () => {
    const pedidos = document.getElementById('mmMetaPedidos')?.value;
    const vendas = document.getElementById('mmMetaVendas')?.value;
    const gasto = document.getElementById('mmGastoEntregas')?.value;
    const teto = document.getElementById('mmTetoIfood')?.value;
    await api('POST', '/api/admin/mini-metas', {
      data: S.vendasDate,
      // Campo de meta vazio mantém o valor atual/padrão; gasto vazio limpa
      // para "não lançado" (o servidor trata '' como null).
      metaPedidos: pedidos === '' || pedidos == null ? undefined : Number(pedidos),
      metaVendas: vendas === '' || vendas == null ? undefined : vendas,
      gastoEntregas: gasto == null ? undefined : gasto,
      ifoodMaxPct: teto === '' || teto == null ? undefined : teto,
    });
    await fechLoad();
    toast('Mini metas salvas');
    render();
  },
  vendasDay: async (el) => {
    S.vendasDate = shiftDate(S.vendasDate, Number(el.dataset.delta) || 0);
    S.vendas = null;
    render();
    await vendasLoad();
    render();
  },
  vendasToday: async () => {
    S.vendasDate = todayISO();
    S.vendas = null;
    render();
    await vendasLoad();
    render();
  },
  vendaNew: () => {
    openModal('Registrar venda do dia', vendaForm(null), async (fd) => {
      const body = vendaBody(fd);
      await api('POST', '/api/admin/vendas', body);
      S.vendasDate = body.data;
      await finReload();
    }, 'Registrar venda');
  },
  vendaEdit: (el) => {
    const v = (S.vendas?.vendas || []).find((x) => x.id === el.dataset.id);
    if (!v) return;
    openModal('Editar venda', vendaForm(v), async (fd) => {
      const body = vendaBody(fd);
      await api('PUT', `/api/admin/vendas/${v.id}`, body);
      S.vendasDate = body.data;
      await finReload();
    });
  },
  vendaDelete: async (el) => {
    if (!confirm('Excluir este lançamento de venda? A conta a receber do repasse ainda não recebida sai junto.')) return;
    await api('DELETE', `/api/admin/vendas/${el.dataset.id}`);
    closeModal();
    await finReload();
    toast('Venda excluída');
    render();
  },

  fechDay: async (el) => {
    S.vendasDate = shiftDate(S.vendasDate, Number(el.dataset.delta) || 0);
    S.fechamento = null;
    S.fechDetalhes = false; // ao trocar de dia, os detalhes voltam recolhidos
    render();
    await fechLoad();
    render();
  },
  fechToday: async () => {
    S.vendasDate = todayISO();
    S.fechamento = null;
    S.fechDetalhes = false;
    render();
    await fechLoad();
    render();
  },
  // "+ Detalhes" do fechamento do dia: mostra/esconde pendências e notas das fontes
  fechDetalhesToggle: () => {
    S.fechDetalhes = !S.fechDetalhes;
    render();
  },
  fechCheck: async (el) => {
    const loja = el.dataset.loja; const item = el.dataset.item;
    const atual = (S.fechamento?.verificacoes?.[loja] || []).find((i) => i.item === item);
    await api('POST', '/api/admin/fechamento-dia/verificacoes', {
      data: S.vendasDate, loja, item, marcado: !(atual && atual.marcado),
      justificativa: atual?.justificativa || '',
    });
    await fechLoad();
    render();
  },
  fechCheckJust: (el) => {
    const loja = el.dataset.loja; const item = el.dataset.item;
    const atual = (S.fechamento?.verificacoes?.[loja] || []).find((i) => i.item === item);
    openModal(`Justificar — ${atual?.rotulo || item} (${loja === 'caldin' ? 'Caldin' : 'Ôyakisoba'})`, `
      <label>Justificativa da pendência
        <textarea name="justificativa" rows="3" maxlength="500" placeholder="ex.: maquininha conferida no dia seguinte">${esc(atual?.justificativa || '')}</textarea></label>
      <p class="muted">Com a justificativa registrada, o item conta como resolvido para o veredito do dia, sem precisar marcar a caixa.</p>`, async (fd) => {
      await api('POST', '/api/admin/fechamento-dia/verificacoes', {
        data: S.vendasDate, loja, item, marcado: false, justificativa: fd.get('justificativa'),
      });
      await fechLoad();
    }, 'Salvar justificativa');
  },
  fechNewCaixa: () => {
    openModal('Registrar fechamento de caixa (Saipos)', fechCaixaForm(null), async (fd) => {
      const body = fechCaixaBody(fd);
      await api('POST', '/api/admin/fechamento-dia/caixa', body);
      S.vendasDate = body.data;
      await fechLoad();
    }, 'Registrar caixa');
  },
  fechEditCaixa: (el) => {
    const c = (S.fechamento?.saipos || []).find((x) => x.id === el.dataset.id);
    if (!c) return;
    openModal('Editar fechamento de caixa (Saipos)', fechCaixaForm(c), async (fd) => {
      const body = fechCaixaBody(fd);
      await api('PUT', `/api/admin/fechamento-dia/caixa/${c.id}`, body);
      S.vendasDate = body.data;
      await fechLoad();
    });
  },
  fechDeleteCaixa: async (el) => {
    if (!confirm('Excluir este registro de caixa do fechamento do dia?')) return;
    await api('DELETE', `/api/admin/fechamento-dia/caixa/${el.dataset.id}`);
    closeModal();
    await fechLoad();
    toast('Registro excluído');
    render();
  },
  fechNewIfood: (el) => {
    openModal('Registrar fechamento iFood do dia', fechIfoodForm(null, el.dataset.conta || 'caldin'), async (fd) => {
      const body = fechIfoodBody(fd);
      await api('POST', '/api/admin/fechamento-dia/ifood', body);
      S.vendasDate = body.data;
      await fechLoad();
    }, 'Registrar iFood');
  },
  fechEditIfood: (el) => {
    const f = (S.fechamento?.ifood || []).find((x) => x.id === el.dataset.id);
    if (!f) return;
    openModal('Editar fechamento iFood do dia', fechIfoodForm(f), async (fd) => {
      const body = fechIfoodBody(fd);
      await api('PUT', `/api/admin/fechamento-dia/ifood/${f.id}`, body);
      S.vendasDate = body.data;
      await fechLoad();
    });
  },
  fechDeleteIfood: async (el) => {
    if (!confirm('Excluir este registro iFood do fechamento do dia?')) return;
    await api('DELETE', `/api/admin/fechamento-dia/ifood/${el.dataset.id}`);
    closeModal();
    await fechLoad();
    toast('Registro excluído');
    render();
  },
  fechNewAnota: () => {
    openModal('Registrar balcão do Anota Aí', fechAnotaForm(null), async (fd) => {
      const body = fechAnotaBody(fd);
      await api('POST', '/api/admin/fechamento-dia/anotaai', body);
      S.vendasDate = body.data;
      await fechLoad();
    }, 'Registrar Anota Aí');
  },
  fechEditAnota: (el) => {
    const a = (S.fechamento?.anotaai || []).find((x) => x.id === el.dataset.id);
    if (!a) return;
    openModal('Editar balcão do Anota Aí', fechAnotaForm(a), async (fd) => {
      const body = fechAnotaBody(fd);
      await api('PUT', `/api/admin/fechamento-dia/anotaai/${a.id}`, body);
      S.vendasDate = body.data;
      await fechLoad();
    });
  },
  fechDeleteAnota: async (el) => {
    if (!confirm('Excluir este registro do Anota Aí do fechamento do dia?')) return;
    await api('DELETE', `/api/admin/fechamento-dia/anotaai/${el.dataset.id}`);
    closeModal();
    await fechLoad();
    toast('Registro excluído');
    render();
  },
  vendasFechar: async () => {
    S.vendas = await api('POST', '/api/admin/vendas/fechamento', { data: S.vendasDate });
    toast('Dia fechado ✓');
    render();
  },
  vendasReabrir: async () => {
    S.vendas = await api('DELETE', `/api/admin/vendas/fechamento?data=${S.vendasDate}`);
    toast('Dia reaberto');
    render();
  },
  // Botão Filtrar das Compras por data: só aqui o período passa a valer
  // Histórico de compras (v2.75.0): alterna Pedidos x Compras realizadas
  // Variação e CMV (v2.77.0): terceira vista da área Compras
  comprasVista: async (el) => {
    const vista = ['realizadas', 'variacao'].includes(el.dataset.vista) ? el.dataset.vista : 'pedidos';
    if (S.comprasVista === vista) return;
    S.comprasVista = vista;
    S.histAberta = null;
    render();
    if (vista === 'realizadas' && S.comprasHistorico == null) {
      try {
        const { deAplicado: de, ateAplicado: ate } = S.histPeriodo;
        S.comprasHistorico = await api('GET', `/api/compras-historico?de=${de}&ate=${ate}`);
      } catch (err) { toast(err.message, 'error'); }
      render();
    }
    if (vista === 'variacao' && S.variacaoPrecos == null) {
      try {
        S.variacaoPrecos = await api('GET', `/api/admin/variacao-precos?meses=${S.variacaoMeses}`);
      } catch (err) { toast(err.message, 'error'); }
      render();
    }
  },
  // Período da variação de preços (últimos N meses)
  variacaoMeses: async (el) => {
    const m = Number(el.dataset.meses) || 4;
    if (S.variacaoMeses === m && S.variacaoPrecos) return;
    S.variacaoMeses = m;
    S.variacaoPrecos = null;
    render();
    try {
      S.variacaoPrecos = await api('GET', `/api/admin/variacao-precos?meses=${m}`);
    } catch (err) { toast(err.message, 'error'); }
    render();
  },
  // Botão Filtrar do histórico: só aqui o período escolhido passa a valer
  histFiltrar: async () => {
    const per = S.histPeriodo;
    const de = document.querySelector('#histDe')?.value || per.de;
    const ate = document.querySelector('#histAte')?.value || per.ate;
    if (!de || !ate) { toast('Preencha a data início e a data fim.', 'error'); return; }
    if (de > ate) { toast('A data inicial está maior que a data final. Confira as datas.', 'error'); return; }
    per.de = de; per.ate = ate; per.deAplicado = de; per.ateAplicado = ate;
    S.histAberta = null;
    S.comprasHistorico = null;
    render();
    try {
      S.comprasHistorico = await api('GET', `/api/compras-historico?de=${de}&ate=${ate}`);
    } catch (err) { toast(err.message, 'error'); }
    render();
  },
  // Volta o período do histórico para o mês atual, já filtrado
  histMes: async () => {
    const hoje = todayISO();
    const ini = `${hoje.slice(0, 8)}01`;
    S.histPeriodo = { de: ini, ate: hoje, deAplicado: ini, ateAplicado: hoje };
    S.histAberta = null;
    S.comprasHistorico = null;
    render();
    try {
      S.comprasHistorico = await api('GET', `/api/compras-historico?de=${ini}&ate=${hoje}`);
    } catch (err) { toast(err.message, 'error'); }
    render();
  },
  // Expande/recolhe os itens de uma compra do histórico
  histToggle: (el) => {
    S.histAberta = S.histAberta === el.dataset.id ? null : el.dataset.id;
    render();
  },
  finComprasFiltrar: async () => {
    const per = S.comprasPeriodo;
    const de = document.querySelector('#finComprasDe')?.value || per.de;
    const ate = document.querySelector('#finComprasAte')?.value || per.ate;
    if (!de || !ate) { toast('Preencha a data início e a data fim.', 'error'); return; }
    if (de > ate) { toast('A data inicial está maior que a data final. Confira as datas.', 'error'); return; }
    per.de = de; per.ate = ate; per.deAplicado = de; per.ateAplicado = ate;
    S.comprasDia = null;
    render();
    try { await finComprasLoad(); } catch (err) { toast(err.message, 'error'); }
    render();
  },
  // Volta o período das compras para hoje (início e fim de hoje), já filtrado
  finComprasHoje: async () => {
    const hoje = todayISO();
    S.comprasPeriodo = { de: hoje, ate: hoje, deAplicado: hoje, ateAplicado: hoje };
    S.comprasDia = null;
    render();
    try { await finComprasLoad(); } catch (err) { toast(err.message, 'error'); }
    render();
  },
  finFilter: (el) => {
    S.finFilter[el.dataset.group] = el.dataset.key;
    if (el.dataset.group === 'titularidade') S.finKpiAberto = null;
    if (S.finFilter.titularidade !== 'pj' && (S.finView === 'vendas' || S.finView === 'metas')) S.finView = 'contas';
    render();
    miniMetasAutoRefresh();
  },
  // Cartão do painel visual: abre/fecha o detalhe daquele cartão logo
  // abaixo dos cartões (vencidos, vence hoje, amanhã, próximos 7 dias,
  // entradas em 7 dias, sem vencimento).
  finKpi: (el) => {
    const key = el.dataset.key;
    S.finKpiAberto = S.finKpiAberto === key ? null : key;
    render();
    if (S.finKpiAberto) document.querySelector('.fin-kpi-detalhe')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  },
  // Botão Filtrar: só aqui o período escolhido nas datas passa a valer
  finFiltrar: () => {
    const f = finFiltroAba();
    const de = document.querySelector('#finDe')?.value || f.de;
    const ate = document.querySelector('#finAte')?.value || f.ate;
    if (!de || !ate) { toast('Preencha a data inicial e a data final.', 'error'); return; }
    if (de > ate) { toast('A data inicial está maior que a data final. Confira as datas.', 'error'); return; }
    f.de = de; f.ate = ate; f.deAplicado = de; f.ateAplicado = ate;
    render();
  },
  // Volta o período para hoje (data inicial e final de hoje), já filtrado
  finHoje: () => {
    const f = finFiltroAba();
    const hoje = todayISO();
    f.de = hoje; f.ate = hoje; f.deAplicado = hoje; f.ateAplicado = hoje;
    render();
  },
  finClearFilters: () => {
    const f = finFiltroAba();
    const hoje = todayISO();
    f.busca = ''; f.mes = '';
    f.de = hoje; f.ate = hoje; f.deAplicado = hoje; f.ateAplicado = hoje;
    render();
  },
  finNew: () => {
    openModal('Nova conta', finForm(null, S.finFilter.titularidade), async (fd) => {
      await api('POST', '/api/admin/financeiro', finBody(fd));
      await finReload();
    }, 'Lançar conta');
  },
  finEdit: (el) => {
    const c = (S.financeiro?.contas || []).find((x) => x.id === el.dataset.id);
    if (!c) return;
    openModal('Editar conta', finForm(c), async (fd) => {
      await api('PUT', `/api/admin/financeiro/${c.id}`, {
        ...finBody(fd),
        pagoEm: c.pagoEm || null, valorPago: c.valorPago, formaPagamento: c.formaPagamento,
      });
      await finReload();
    });
  },
  finDelete: async (el) => {
    if (!confirm('Excluir esta conta do Financeiro? Não dá para desfazer.')) return;
    await api('DELETE', `/api/admin/financeiro/${el.dataset.id}`);
    closeModal();
    await finReload();
    toast('Conta excluída');
    render();
  },
  finBaixa: (el) => {
    const c = (S.financeiro?.contas || []).find((x) => x.id === el.dataset.id);
    if (!c) return;
    const verbo = c.tipo === 'receber' ? 'recebido' : 'pago';
    openModal(`Dar baixa — ${c.contraparte || c.descricao}`, `
      <p class="muted">Valor da conta: <b>${finMoney(c.valor)}</b>${c.vencimento ? ` · vence ${fmtDate(c.vencimento)}` : ''}</p>
      <label>Data em que foi ${verbo}
        <input name="pagoEm" type="date" required value="${todayISO()}">
      </label>
      <label>Valor ${verbo} (R$)
        <input name="valorPago" inputmode="decimal" required value="${esc(String(c.valor).replace('.', ','))}">
      </label>
      <label>Forma de pagamento
        <select name="formaPagamento">
          <option value="">Não informar</option>
          ${['Pix', 'Boleto', 'Dinheiro', 'Cartão', 'Transferência'].map((x) => `<option value="${x}">${x}</option>`).join('')}
        </select>
      </label>`, async (fd) => {
      await api('POST', `/api/admin/financeiro/${c.id}/baixa`, {
        pagoEm: fd.get('pagoEm'), valorPago: fd.get('valorPago'), formaPagamento: fd.get('formaPagamento'),
      });
      await finReload();
    }, `Marcar ${verbo} ✓`);
  },

  // Detalhes da conta: dados completos + comprovantes/notas/boletos guardados.
  finDetalhes: async (el) => {
    const { conta: c, anexos } = await api('GET', `/api/admin/financeiro/${el.dataset.id}/detalhes`);
    const linha = (rotulo, valor) => valor ? `<div class="fin-det-linha"><span>${rotulo}</span><b>${valor}</b></div>` : '';
    const lista = anexos.length ? anexos.map((a) => `
      <div class="fin-anexo" id="finAnexo-${a.id}">
        <div class="name">${a.mime === 'application/pdf' ? '📄' : '🖼️'} ${esc(a.tipoRotulo)}${a.nome ? ` · ${esc(a.nome)}` : ''}</div>
        <div class="min">${fmtDateTime(a.criadoEm)} · ${Math.max(1, Math.round(a.tamanho / 1024))} KB</div>
        <div class="fin-anexo-view min">Carregando…</div>
        <div class="btns">
          <button type="button" class="btn small" data-act="finAnexoAbrir" data-conta="${c.id}" data-id="${a.id}">Abrir / baixar</button>
          <button type="button" class="btn small danger" data-act="finAnexoExcluir" data-conta="${c.id}" data-id="${a.id}">Excluir anexo</button>
        </div>
      </div>`).join('') : '<p class="muted">Nenhum comprovante guardado nesta conta ainda.</p>';
    openModal('Detalhes da conta', `
      <div class="fin-det">
        ${linha(c.tipo === 'receber' ? 'Cliente' : 'Fornecedor', esc(c.contraparte || '—'))}
        ${linha('Descrição', esc(c.descricao || '—'))}
        ${linha('Valor', finMoney(c.valor))}
        ${linha('Titularidade', esc(c.titularidadeRotulo || ''))}
        ${linha('Situação', esc((FIN_SIT[c.situacao] || [c.situacao])[0]))}
        ${linha('Vencimento', c.vencimento ? fmtDate(c.vencimento) : 'sem vencimento')}
        ${linha(c.tipo === 'receber' ? 'Recebido em' : 'Pago em', c.pagoEm ? `${fmtDate(c.pagoEm)}${c.valorPago != null ? ` · ${finMoney(c.valorPago)}` : ''}${c.formaPagamento ? ` · ${esc(c.formaPagamento)}` : ''}` : '')}
        ${linha('Data da compra', c.dataCompra ? fmtDate(c.dataCompra) : '')}
        ${linha('Observações', esc(c.observacoes || ''))}
        ${linha('Lançada em', c.criadoEm ? fmtDateTime(c.criadoEm) : '')}
      </div>
      <fieldset>
        <legend>Comprovantes e documentos (${anexos.length})</legend>
        <div id="finAnexosLista">${lista}</div>
        <label>Tipo do documento
          <select id="finAnexoTipo">
            <option value="comprovante">Comprovante de pagamento (Pix etc.)</option>
            <option value="nota">Nota / notinha</option>
            <option value="boleto">Boleto</option>
            <option value="guia">Guia (DARF etc.)</option>
            <option value="foto">Foto</option>
            <option value="outro">Outro documento</option>
          </select>
        </label>
        <div class="btns">
          <button type="button" class="btn small" data-act="finAnexoPick" data-mode="camera" data-id="${c.id}">📷 Tirar foto</button>
          <button type="button" class="btn small" data-act="finAnexoPick" data-mode="gallery" data-id="${c.id}">🖼️ Galeria</button>
          <button type="button" class="btn small" data-act="finAnexoPick" data-mode="file" data-id="${c.id}">📎 Arquivo / PDF</button>
        </div>
        <p class="muted">Só administradores veem estes documentos. Foto é reduzida no celular antes de guardar.</p>
      </fieldset>`, async () => { await finReload(); }, 'Fechar');
    for (const a of anexos) {
      const box = document.querySelector(`#finAnexo-${a.id} .fin-anexo-view`);
      if (!box) continue;
      if (a.mime === 'application/pdf') { box.textContent = 'Documento PDF — toque em Abrir / baixar.'; continue; }
      try {
        const { anexo } = await api('GET', `/api/admin/financeiro/${c.id}/anexos/${a.id}`);
        box.innerHTML = `<img class="fin-anexo-img" src="${anexo.arquivo}" alt="${esc(a.tipoRotulo)}">`;
      } catch { box.textContent = 'Não foi possível carregar esta imagem.'; }
    }
  },
  finAnexoPick: (el) => {
    const contaId = el.dataset.id;
    const tipo = document.getElementById('finAnexoTipo')?.value || 'comprovante';
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = el.dataset.mode === 'file' ? 'image/*,application/pdf' : 'image/*';
    if (el.dataset.mode === 'camera') inp.setAttribute('capture', 'environment');
    inp.addEventListener('change', async () => {
      const file = inp.files && inp.files[0];
      if (!file) return;
      try {
        let arquivo;
        if (file.type === 'application/pdf') {
          if (file.size > 3 * 1024 * 1024) { toast('PDF muito grande (máximo 3 MB)', 'error'); return; }
          arquivo = await new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(r.result);
            r.onerror = () => reject(new Error('Não foi possível ler o PDF'));
            r.readAsDataURL(file);
          });
        } else {
          arquivo = await resizeImage(file, 1600);
        }
        await api('POST', `/api/admin/financeiro/${contaId}/anexos`, { tipo, nome: file.name || '', arquivo });
        toast('Documento guardado na conta 📎');
        await finReload();
        closeModal();
        render();
        // Reabre os detalhes já com o anexo novo
        const btn = document.createElement('button');
        btn.dataset.id = contaId;
        await ACT.finDetalhes(btn);
      } catch (err) { toast(err.message, 'error'); }
    });
    inp.click();
  },
  finAnexoAbrir: async (el) => {
    const { anexo } = await api('GET', `/api/admin/financeiro/${el.dataset.conta}/anexos/${el.dataset.id}`);
    const a = document.createElement('a');
    a.href = anexo.arquivo;
    a.download = anexo.nome || `documento${anexo.mime === 'application/pdf' ? '.pdf' : '.jpg'}`;
    a.target = '_blank';
    document.body.appendChild(a);
    a.click();
    a.remove();
  },
  finAnexoExcluir: async (el) => {
    if (!confirm('Excluir este documento da conta? Não dá para desfazer.')) return;
    await api('DELETE', `/api/admin/financeiro/${el.dataset.conta}/anexos/${el.dataset.id}`);
    toast('Anexo excluído');
    await finReload();
    closeModal();
    render();
    const btn = document.createElement('button');
    btn.dataset.id = el.dataset.conta;
    await ACT.finDetalhes(btn);
  },
  finUndo: async (el) => {
    if (!confirm('Desfazer a baixa? A conta volta a ficar pendente.')) return;
    await api('POST', `/api/admin/financeiro/${el.dataset.id}/desfazer-baixa`, {});
    await finReload();
    toast('Baixa desfeita');
    render();
  },
});

// Busca do Financeiro: filtra sem recarregar a tela inteira a cada letra
document.addEventListener('input', (e) => {
  if (e.target.id !== 'finSearch') return;
  finFiltroAba().busca = e.target.value;
  const pos = e.target.selectionStart;
  render();
  const input = document.querySelector('#finSearch');
  if (input) { input.focus(); input.setSelectionRange(pos, pos); }
});
// Filtros do Financeiro: o mês das contas em aberto aplica na hora; as datas
// inicial/final só guardam a escolha — o período só muda no botão Filtrar.
document.addEventListener('change', async (e) => {
  if (e.target.id === 'embData') {
    if (!e.target.value) return;
    S.embalagemDate = e.target.value;
    S.embalagem = null;
    render();
    try {
      S.embalagem = await api('GET', `/api/embalagem?data=${S.embalagemDate}`);
    } catch (err) {
      toast(err.message, 'error');
    }
    render();
    return;
  }
  if (e.target.id === 'audData') {
    if (!e.target.value) return;
    S.auditoriaDate = e.target.value;
    S.auditoria = null;
    render();
    try {
      S.auditoria = await api('GET', `/api/estoque/auditoria?data=${S.auditoriaDate}`);
    } catch (err) {
      toast(err.message, 'error');
    }
    render();
    return;
  }
  if (e.target.id === 'vendasData') {
    if (!e.target.value) return;
    S.vendasDate = e.target.value;
    S.vendas = null;
    render();
    try {
      await vendasLoad();
    } catch (err) {
      toast(err.message, 'error');
    }
    render();
    return;
  }
  if (e.target.id === 'mmData') {
    // Mini Metas usa os mesmos dados do fechamento do dia (S.fechamento)
    if (!e.target.value) return;
    S.vendasDate = e.target.value;
    S.fechamento = null;
    render();
    try {
      await fechLoad();
    } catch (err) {
      toast(err.message, 'error');
    }
    render();
    return;
  }
  if (e.target.id === 'finComprasDe' || e.target.id === 'finComprasAte') {
    // Só guarda a escolha: o período só muda no botão Filtrar.
    if (e.target.id === 'finComprasDe') S.comprasPeriodo.de = e.target.value;
    else S.comprasPeriodo.ate = e.target.value;
    const per = S.comprasPeriodo;
    const nota = document.querySelector('#finComprasPeriodoNota');
    if (nota && (per.de !== per.deAplicado || per.ate !== per.ateAplicado)) {
      nota.innerHTML = 'Datas alteradas: toque em <b>Filtrar</b> para listar as compras desse período.';
    }
    return;
  }
  const field = e.target.dataset && e.target.dataset.finField;
  if (!field) return;
  const f = finFiltroAba();
  f[field] = e.target.value || '';
  if (field === 'mes') { render(); return; }
  const nota = document.querySelector('#finPeriodoNota');
  if (nota && (f.de !== f.deAplicado || f.ate !== f.ateAplicado)) {
    nota.innerHTML = 'Datas alteradas: toque em <b>Filtrar</b> para listar os pagamentos e recebimentos desse período.';
  }
});


// ---------- livro de ocorrências ----------
// Administrador lê, vê fotos, edita e muda status. Funcionário/supervisor
// só relata: formulário de envio, sem histórico depois de enviar.
const OCC_CHANNELS = [['ifood', 'iFood'], ['whatsapp', 'WhatsApp'], ['saipos', 'Saipos'], ['anotaai', 'Anota Aí'], ['balcao', 'Balcão'], ['outro', 'Outro']];
const OCC_CATEGORIES = [['qualidade', 'Qualidade / corpo estranho'], ['demora', 'Demora'], ['item_faltante', 'Item faltante'], ['embalagem', 'Embalagem'], ['atendimento', 'Atendimento'], ['outro', 'Outro']];
const OCC_SEVERITIES = [['baixa', 'Baixa'], ['media', 'Média'], ['alta', 'Alta'], ['critica', 'Crítica']];
const OCC_STATUSES = [['aberta', 'Aberta'], ['em_apuracao', 'Em apuração'], ['resolvida', 'Resolvida'], ['arquivada', 'Arquivada']];
const occLabel = (list, key) => (list.find(([k]) => k === key) || [key, key])[1];
const occOptions = (list, value, allLabel) =>
  `${allLabel ? `<option value="">${allLabel}</option>` : ''}${list.map(([k, label]) =>
    `<option value="${k}" ${value === k ? 'selected' : ''}>${label}</option>`).join('')}`;

function occLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function occFormFields(o, admin) {
  const v = o || {};
  return `
    <label>Data e hora da ocorrência
      <input name="occurredAt" type="datetime-local" value="${esc(occLocalInput(v.occurredAt) || occLocalInput(new Date().toISOString()))}">
    </label>
    <div class="ing-row">
      <label>Canal
        <select name="channel">${occOptions(OCC_CHANNELS, v.channel || 'outro')}</select>
      </label>
      <label>Categoria / motivo
        <select name="category">${occOptions(OCC_CATEGORIES, v.category || 'qualidade')}</select>
      </label>
    </div>
    <div class="ing-row">
      <label>Nº do pedido (se houver)
        <input name="orderRef" maxlength="80" value="${esc(v.orderRef || '')}" placeholder="ex.: 8840">
      </label>
      <label>Cliente (se houver)
        <input name="customerName" maxlength="120" value="${esc(v.customerName || '')}">
      </label>
    </div>
    <label>Produto (se houver)
      <input name="product" maxlength="200" value="${esc(v.product || '')}" placeholder="ex.: Yakisoba de Shitake">
    </label>
    <label>Descrição da ocorrência
      <textarea name="description" required maxlength="4000" rows="4" placeholder="O que aconteceu, com as palavras do cliente quando for reclamação">${esc(v.description || '')}</textarea>
    </label>
    <div class="ing-row">
      <label>Gravidade
        <select name="severity">${occOptions(OCC_SEVERITIES, v.severity || 'media')}</select>
      </label>
      <label>Valor do pedido (R$, opcional)
        <input name="amount" type="number" min="0" step="0.01" inputmode="decimal" value="${v.amount ?? ''}">
      </label>
    </div>
    ${admin ? `
    <div class="ing-row">
      <label>Status
        <select name="status">${occOptions(OCC_STATUSES, v.status || 'aberta')}</select>
      </label>
      <label>Responsável pela providência
        <input name="responsible" maxlength="120" value="${esc(v.responsible || '')}">
      </label>
    </div>
    <label>Providência tomada / pendente
      <textarea name="actionTaken" maxlength="4000" rows="3" placeholder="Ex.: responder cliente, reembolsar, conferir produção do turno">${esc(v.actionTaken || '')}</textarea>
    </label>
    <label>Prazo para concluir
      <input name="dueDate" type="date" value="${esc(v.dueDate || '')}">
    </label>` : ''}
    <fieldset>
      <legend>Fotos (até 4)</legend>
      <p class="muted">Anexe foto do prato, da embalagem ou do print da reclamação. As fotos ficam só para a administração.</p>
      <div id="occPhotoBox" class="occ-photos"><span class="min">Sem foto anexada.</span></div>
      <div class="btns">
        <button type="button" class="btn small" data-act="occPickPhoto" data-mode="camera">📷 Tirar foto</button>
        <button type="button" class="btn small" data-act="occPickPhoto" data-mode="gallery">🖼️ Galeria</button>
      </div>
      <input type="hidden" name="occPhotos" id="occPhotosData" value="[]">
    </fieldset>`;
}

function occBody(fd) {
  let photos = [];
  try { photos = JSON.parse(fd.get('occPhotos') || '[]'); } catch { photos = []; }
  return {
    occurredAt: fd.get('occurredAt') || '',
    channel: fd.get('channel'),
    category: fd.get('category'),
    orderRef: fd.get('orderRef') || '',
    customerName: fd.get('customerName') || '',
    product: fd.get('product') || '',
    description: fd.get('description') || '',
    severity: fd.get('severity'),
    amount: fd.get('amount') || '',
    status: fd.get('status') || undefined,
    responsible: fd.get('responsible') || '',
    actionTaken: fd.get('actionTaken') || '',
    dueDate: fd.get('dueDate') || '',
    photos,
  };
}

function viewOcorrencias() {
  if (S.user.role !== 'admin') {
    return `
    <div class="pad-top"><h2>📕 Relatar ocorrência</h2></div>
    <p class="muted">Reclamação de cliente ou problema na operação: relate aqui, com foto se tiver.
    O registro vai para o Livro de Ocorrências da administração, para futuras reuniões.
    Depois de enviar, o histórico fica só com a administração.</p>
    ${S.occSent ? '<div class="card pad center"><b>✅ Ocorrência registrada.</b><br><span class="muted">Obrigado pelo relato. A administração vai apurar.</span></div>' : ''}
    <form id="occReportForm" class="card pad form">
      ${occFormFields(null, false)}
      <button class="btn primary block" type="submit">Enviar ocorrência</button>
    </form>`;
  }
  const d = S.ocorrencias;
  if (!d) return '<p class="muted pad">Carregando o livro de ocorrências…</p>';
  const f = S.occFilter;
  const r = d.resumo || {};
  const statusTag = (s) => s === 'aberta' ? 'red' : s === 'em_apuracao' ? 'orange' : s === 'resolvida' ? 'green' : '';
  return `
  <div class="row-between pad-top cabecalho-tela">
    <h2>📕 Livro de Ocorrências <span class="count">${r.total || 0}</span></h2>
    <button class="btn primary small" data-act="occNew">+ Nova ocorrência</button>
  </div>
  <p class="muted">Somente administradores leem este livro e veem as fotos. Funcionário e supervisor só relatam.
  Abertas: <b>${r.aberta || 0}</b> · Em apuração: <b>${r.em_apuracao || 0}</b> · Resolvidas: <b>${r.resolvida || 0}</b> · Arquivadas: <b>${r.arquivada || 0}</b></p>
  <form id="occFilterForm" class="card pad form">
    <div class="ing-row">
      <label>Status <select name="status">${occOptions(OCC_STATUSES, f.status, 'Todos')}</select></label>
      <label>Categoria <select name="categoria">${occOptions(OCC_CATEGORIES, f.categoria, 'Todas')}</select></label>
    </div>
    <div class="ing-row">
      <label>De <input name="de" type="date" value="${esc(f.de)}"></label>
      <label>Até <input name="ate" type="date" value="${esc(f.ate)}"></label>
    </div>
    <label>Buscar (cliente, pedido, produto ou descrição)
      <input name="busca" maxlength="120" value="${esc(f.busca)}">
    </label>
    <button class="btn block" type="submit">Filtrar</button>
  </form>
  ${d.ocorrencias.length ? d.ocorrencias.map((o) => `
    <article class="item">
      <div class="name">${esc(occLabel(OCC_CATEGORIES, o.category))}
        <span class="tag ${statusTag(o.status)}">${esc(occLabel(OCC_STATUSES, o.status))}</span>
        <span class="tag ${o.severity === 'critica' || o.severity === 'alta' ? 'red' : o.severity === 'media' ? 'orange' : ''}">${esc(occLabel(OCC_SEVERITIES, o.severity))}</span>
        ${o.photoCount ? `<span class="tag">📷 ${o.photoCount}</span>` : ''}
      </div>
      <div class="who">${fmtDateTime(o.occurredAt)} · ${esc(occLabel(OCC_CHANNELS, o.channel))}${o.orderRef ? ` · pedido ${esc(o.orderRef)}` : ''}${o.customerName ? ` · ${esc(o.customerName)}` : ''}${o.product ? ` · ${esc(o.product)}` : ''}${o.amount != null ? ` · ${money(o.amount)}` : ''}</div>
      <div class="when">${esc(o.description)}</div>
      ${o.actionTaken ? `<div class="min"><b>Providência:</b> ${esc(o.actionTaken)}</div>` : ''}
      <div class="min">Relatado por ${esc(o.reportedBy || '—')} em ${fmtDateTime(o.reportedAt)}${o.responsible ? ` · responsável: ${esc(o.responsible)}` : ''}${o.dueDate ? ` · prazo: ${fmtDate(o.dueDate)}` : ''}</div>
      <div class="btns">
        <button class="btn small" data-act="occOpen" data-id="${o.id}">Abrir / editar</button>
        <button class="btn small danger" data-act="occDelete" data-id="${o.id}">Excluir</button>
      </div>
    </article>`).join('') : '<div class="card pad center">Nenhuma ocorrência neste filtro.</div>'}`;
}

Object.assign(VIEWS, { ocorrencias: viewOcorrencias });

async function occReload() {
  await loadTab('ocorrencias');
  render();
}

Object.assign(ACT, {
  occPickPhoto: (el) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.multiple = true;
    if (el.dataset.mode === 'camera') inp.setAttribute('capture', 'environment');
    inp.addEventListener('change', async () => {
      const files = [...(inp.files || [])];
      if (!files.length) return;
      const hidden = document.getElementById('occPhotosData');
      const box = document.getElementById('occPhotoBox');
      let photos = [];
      try { photos = JSON.parse(hidden.value || '[]'); } catch { photos = []; }
      try {
        for (const file of files) {
          if (photos.length >= 4) { toast('No máximo 4 fotos por ocorrência', 'error'); break; }
          photos.push(await resizeImage(file, 1000));
        }
        hidden.value = JSON.stringify(photos);
        box.innerHTML = photos.map((p) => `<img class="photo-preview" src="${p}" alt="Foto da ocorrência">`).join('')
          + `<div class="min">${photos.length} foto(s) anexada(s)</div>`;
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    inp.click();
  },

  occNew: () => {
    openModal('Nova ocorrência', occFormFields(null, true), async (fd) => {
      await api('POST', '/api/ocorrencias', occBody(fd));
      await occReload();
    }, 'Registrar ocorrência');
  },

  occOpen: async (el) => {
    const { ocorrencia: o } = await api('GET', `/api/ocorrencias/${el.dataset.id}`);
    const existing = (o.photos || []).map((p) => `
      <div class="occ-photo-item">
        <div id="occPhoto-${p.id}" class="min">Carregando foto…</div>
        <label class="chk"><input type="checkbox" name="removePhoto" value="${p.id}"> Remover esta foto</label>
      </div>`).join('');
    openModal('Ocorrência', `
      <p class="muted">Relatado por ${esc(o.reportedBy || '—')} em ${fmtDateTime(o.reportedAt)}.
      ${o.concludedAt ? `Concluída em ${fmtDateTime(o.concludedAt)}.` : ''}</p>
      ${existing ? `<fieldset><legend>Fotos guardadas (${o.photos.length})</legend><div class="occ-photos">${existing}</div></fieldset>` : ''}
      ${occFormFields(o, true)}`, async (fd) => {
      await api('PUT', `/api/ocorrencias/${o.id}`, {
        ...occBody(fd),
        removePhotoIds: fd.getAll('removePhoto'),
      });
      await occReload();
    }, 'Salvar ocorrência');
    for (const p of o.photos || []) {
      try {
        const { photo } = await api('GET', `/api/ocorrencias/${o.id}/fotos/${p.id}`);
        const box = document.getElementById(`occPhoto-${p.id}`);
        if (box) box.innerHTML = `<img class="photo-preview occ-photo-full" src="${photo}" alt="Foto da ocorrência">`;
      } catch {
        const box = document.getElementById(`occPhoto-${p.id}`);
        if (box) box.textContent = 'Não foi possível carregar esta foto.';
      }
    }
  },

  occDelete: async (el) => {
    if (!confirm('Excluir esta ocorrência e as fotos dela? Para guardar o histórico, prefira arquivar.')) return;
    await api('DELETE', `/api/ocorrencias/${el.dataset.id}`);
    toast('Ocorrência excluída');
    await occReload();
  },
});

document.addEventListener('submit', async (e) => {
  if (e.target.id === 'occReportForm') {
    e.preventDefault();
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      await api('POST', '/api/ocorrencias', occBody(new FormData(e.target)));
      S.occSent = true;
      toast('Ocorrência registrada');
      render();
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  } else if (e.target.id === 'occFilterForm') {
    e.preventDefault();
    const fd = new FormData(e.target);
    S.occFilter = {
      status: fd.get('status') || '',
      categoria: fd.get('categoria') || '',
      de: fd.get('de') || '',
      ate: fd.get('ate') || '',
      busca: fd.get('busca') || '',
    };
    await occReload();
  }
});



// ---------- energia e água (somente administradores) ----------
const UTIL_PAGO = { pago: 'Pago', nao_confirmado: 'Pagamento não confirmado', a_vencer: 'A vencer' };
const utilNum = (v, dec = 0) => v === null || v === undefined
  ? '—'
  : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
const utilPct = (v) => v === null || v === undefined ? '' : ` (${v > 0 ? '+' : ''}${String(v).replace('.', ',')}% vs mês anterior)`;
const utilComp = (c) => { const [y, m] = String(c).split('-'); return `${m}/${y}`; };

function utilFormFields(v, tipoFixo) {
  v = v || {};
  const tipo = tipoFixo || v.tipo || 'energia';
  const val = (x) => x === null || x === undefined ? '' : esc(x);
  return `
    <input type="hidden" name="tipo" value="${esc(tipo)}">
    <div class="ing-row">
      <label>Competência (mês da fatura)
        <input name="competencia" type="month" required value="${esc(v.competencia || todayISO().slice(0, 7))}" ${v.id ? 'readonly' : ''}>
      </label>
      <label>Unidade / instalação
        <input name="unidade" maxlength="120" value="${val(v.unidade)}" placeholder="${tipo === 'energia' ? 'Ex.: Brilhante' : 'Ex.: Brilhante — instalação'}">
      </label>
    </div>
    ${tipo === 'agua' ? `
    <div class="ing-row">
      <label>Leitura anterior do hidrômetro (m³)
        <input name="leituraAnterior" type="number" step="0.001" min="0" inputmode="decimal" value="${val(v.leituraAnterior)}">
      </label>
      <label>Leitura atual do hidrômetro (m³)
        <input name="leituraAtual" type="number" step="0.001" min="0" inputmode="decimal" value="${val(v.leituraAtual)}">
      </label>
    </div>
    <p class="muted">O consumo em m³ é calculado automaticamente: leitura atual − leitura anterior.
    Se a fatura informar o consumo direto, lance abaixo para conferir com a diferença.</p>
    <label>Consumo informado na fatura (m³, se houver)
      <input name="consumoInformado" type="number" step="0.001" min="0" inputmode="decimal" value="${val(v.consumoInformado)}">
    </label>` : `
    <label>Consumo total (kWh)
      <input name="consumo" type="number" step="0.001" min="0" inputmode="decimal" value="${val(v.consumo)}">
    </label>
    <div class="ing-row">
      <label>Energia injetada própria (kWh)
        <input name="injecaoPropria" type="number" step="0.001" min="0" inputmode="decimal" value="${val(v.injecaoPropria)}">
      </label>
      <label>Energia injetada de terceiro / solar (kWh)
        <input name="injecaoTerceiro" type="number" step="0.001" min="0" inputmode="decimal" value="${val(v.injecaoTerceiro)}">
      </label>
    </div>
    <div class="ing-row">
      <label>Saldo acumulado (kWh)
        <input name="saldoAcumulado" type="number" step="0.001" min="0" inputmode="decimal" value="${val(v.saldoAcumulado)}">
      </label>
      <label>Potência dos painéis próprios (kWp)
        <input name="potenciaPaineisKwp" type="number" step="0.001" min="0" inputmode="decimal" value="${val(v.potenciaPaineisKwp)}" placeholder="Ex.: 12,3">
      </label>
    </div>`}
    <div class="ing-row">
      <label>Valor da fatura (R$)
        <input name="valorFatura" type="number" step="0.01" min="0" inputmode="decimal" value="${val(v.valorFatura)}">
      </label>
      <label>Vencimento
        <input name="vencimento" type="date" value="${val(v.vencimento)}">
      </label>
    </div>
    <label>Situação do pagamento
      <select name="situacaoPagamento">
        ${Object.entries(UTIL_PAGO).map(([k, label]) => `<option value="${k}" ${(v.situacaoPagamento || 'nao_confirmado') === k ? 'selected' : ''}>${label}</option>`).join('')}
      </select>
    </label>
    ${tipo === 'energia' ? `
    <div class="ing-row">
      <label>Pix ao fornecedor solar (R$)
        <input name="valorPixSolar" type="number" step="0.01" min="0" inputmode="decimal" value="${val(v.valorPixSolar)}">
      </label>
      <label>Tarifa do acordo solar (R$/kWh)
        <input name="tarifaSolar" type="number" step="0.0001" min="0" inputmode="decimal" value="${val(v.tarifaSolar)}" placeholder="Ex.: 0,88">
      </label>
    </div>` : ''}
    <div class="ing-row">
      <label>Custo total do mês (R$, vazio = fatura${tipo === 'energia' ? ' + Pix solar' : ''})
        <input name="custoTotal" type="number" step="0.01" min="0" inputmode="decimal" value="${val(v.custoTotal)}">
      </label>
      <label>Leitura do medidor
        <input name="leitura" type="number" step="0.001" min="0" inputmode="decimal" value="${val(v.leitura)}">
      </label>
    </div>
    <label class="chk"><input type="checkbox" name="estimativa" ${v.estimativa ? 'checked' : ''}> Valor estimado (ainda não é a fatura real)</label>
    <label>Observações
      <textarea name="observacoes" maxlength="4000" rows="3">${esc(v.observacoes || '')}</textarea>
    </label>
    <p class="muted">Campo que você ainda não tem, deixe vazio: fica registrado como “sem dado”, nunca como zero.</p>`;
}

function utilBody(fd) {
  const num = (name) => { const x = fd.get(name); return x === null || x === '' ? null : Number(x); };
  return {
    tipo: fd.get('tipo'),
    competencia: fd.get('competencia'),
    unidade: fd.get('unidade') || '',
    consumo: num('consumo'),
    consumoInformado: num('consumoInformado'),
    leituraAnterior: num('leituraAnterior'),
    leituraAtual: num('leituraAtual'),
    injecaoPropria: num('injecaoPropria'),
    injecaoTerceiro: num('injecaoTerceiro'),
    saldoAcumulado: num('saldoAcumulado'),
    potenciaPaineisKwp: num('potenciaPaineisKwp'),
    valorFatura: num('valorFatura'),
    vencimento: fd.get('vencimento') || null,
    situacaoPagamento: fd.get('situacaoPagamento'),
    valorPixSolar: num('valorPixSolar'),
    tarifaSolar: num('tarifaSolar'),
    custoTotal: num('custoTotal'),
    leitura: num('leitura'),
    estimativa: fd.has('estimativa'),
    observacoes: fd.get('observacoes') || '',
  };
}

function utilChart(list, tipo) {
  const series = list.filter((r) => r.tipo === tipo && r.consumo !== null)
    .sort((a, b) => a.competencia.localeCompare(b.competencia)).slice(-12);
  if (!series.length) return '<p class="muted">Sem consumo lançado ainda para o gráfico.</p>';
  const max = Math.max(...series.map((r) => r.consumo), 1);
  const unit = tipo === 'energia' ? 'kWh' : 'm³';
  return `<div class="util-chart" role="img" aria-label="Gráfico mensal de consumo de ${tipo === 'energia' ? 'energia' : 'água'}">
    ${series.map((r) => `
      <div class="util-bar-wrap" title="${utilComp(r.competencia)}: ${utilNum(r.consumo)} ${unit}${r.custoTotal !== null ? ` · ${money(r.custoTotal)}` : ''}">
        <div class="util-bar-val">${utilNum(r.consumo)}</div>
        <div class="util-bar ${r.alertaConsumo ? 'alert' : ''}" style="height:${Math.max(4, Math.round((r.consumo / max) * 100))}%"></div>
        <div class="util-bar-label">${utilComp(r.competencia)}</div>
      </div>`).join('')}
  </div>`;
}

function utilCard(r) {
  if (!r) return '<div class="card pad center">Nenhum lançamento ainda.</div>';
  const unit = r.tipo === 'energia' ? 'kWh' : 'm³';
  return `<div class="card pad">
    <div class="name">${r.tipo === 'energia' ? '⚡ Energia' : '💧 Água'} · ${utilComp(r.competencia)}${r.estimativa ? ' <span class="tag orange">estimativa</span>' : ''}</div>
    <div class="util-big">${utilNum(r.consumo)} ${unit}</div>
    <div class="who">Consumo${utilPct(r.variacaoConsumoPct)}${r.mediaConsumoMesesAnteriores ? ` · média meses anteriores: ${utilNum(Math.round(r.mediaConsumoMesesAnteriores))} ${unit}` : ''}</div>
    <div class="who">Custo total: <b>${r.custoTotal !== null ? money(r.custoTotal) : '—'}</b>${utilPct(r.variacaoCustoPct)}${r.custoPorUnidade !== null ? ` · ${money(r.custoPorUnidade)}/${unit}` : ''}</div>
    ${r.alertaConsumo || r.alertaCusto ? '<div class="tag red">⚠️ Subiu mais de 20% vs mês anterior: conferir vazamento, equipamento ou leitura</div>' : ''}
    ${r.divergenciaConsumo ? `<div class="tag red">⚠️ Fatura informa ${utilNum(r.consumoInformado)} m³, diferença das leituras é ${utilNum(r.consumo)} m³</div>` : ''}
  </div>`;
}

function viewUtilidades() {
  const d = S.utilidades;
  if (!d) return '<p class="muted pad">Carregando energia e água…</p>';
  const r = d.resumo || {};
  const list = d.lancamentos || [];
  return `
  <div class="row-between pad-top cabecalho-tela">
    <h2>⚡💧 Energia e água</h2>
  </div>
  <p class="muted">Monitoramento mensal de consumo e custo, só para administradores.
  ${r.ultimaCompetencia ? `Última competência lançada: <b>${utilComp(r.ultimaCompetencia)}</b> · custo energia + água: <b>${r.custoTotalUltimaCompetencia !== null ? money(r.custoTotalUltimaCompetencia) : '—'}</b>.` : 'Nenhum mês lançado ainda.'}</p>
  <div class="btns">
    <button class="btn primary small" data-act="utilNew" data-tipo="energia">+ Lançar energia</button>
    <button class="btn primary small" data-act="utilNew" data-tipo="agua">+ Lançar água</button>
  </div>
  <div class="util-grid">${utilCard(r.energia && r.energia.atual)}${utilCard(r.agua && r.agua.atual)}</div>
  <div class="card pad"><h3>⚡ Consumo de energia (kWh/mês)</h3>${utilChart(list, 'energia')}</div>
  <div class="card pad"><h3>💧 Consumo de água (m³/mês)</h3>${utilChart(list, 'agua')}</div>
  <h3 class="pad-top">Histórico mensal</h3>
  ${list.length ? list.map((x) => `
    <article class="item">
      <div class="name">${x.tipo === 'energia' ? '⚡ Energia' : '💧 Água'} · ${utilComp(x.competencia)}
        <span class="tag ${x.situacaoPagamento === 'pago' ? 'green' : 'orange'}">${esc(UTIL_PAGO[x.situacaoPagamento] || x.situacaoPagamento)}</span>
        ${x.estimativa ? '<span class="tag orange">estimativa</span>' : ''}
        ${x.anexos ? `<span class="tag">📎 ${x.anexos}</span>` : ''}
        ${x.alertaConsumo || x.alertaCusto ? '<span class="tag red">⚠️ +20%</span>' : ''}
      </div>
      <div class="util-big-sm">${utilNum(x.consumo)} ${x.unidadeConsumo}${x.custoTotal !== null ? ` · ${money(x.custoTotal)}` : ''}${x.custoPorUnidade !== null ? ` · ${money(x.custoPorUnidade)}/${x.unidadeConsumo}` : ''}</div>
      <div class="who">${x.unidade ? `${esc(x.unidade)} · ` : ''}fatura ${x.valorFatura !== null ? money(x.valorFatura) : '—'}${x.vencimento ? ` · vence ${fmtDate(x.vencimento)}` : ''}${utilPct(x.variacaoConsumoPct)}</div>
      ${x.tipo === 'agua' && (x.leituraAnterior !== null || x.leituraAtual !== null) ? `<div class="when">Hidrômetro: leitura anterior <b>${utilNum(x.leituraAnterior)}</b> → atual <b>${utilNum(x.leituraAtual)}</b> = <b>${utilNum(x.consumo)} m³</b>${x.consumoInformado !== null ? ` · fatura informa ${utilNum(x.consumoInformado)} m³` : ''}${x.divergenciaConsumo ? ' <span class="tag red">divergência: conferir</span>' : ''}</div>` : ''}
      ${x.tipo === 'energia' ? `<div class="when">Injeção própria ${utilNum(x.injecaoPropria)} kWh · injeção solar/terceiro ${utilNum(x.injecaoTerceiro)} kWh · saldo acumulado ${utilNum(x.saldoAcumulado)} kWh${x.valorPixSolar !== null ? ` · Pix solar ${money(x.valorPixSolar)}` : ''}${x.tarifaSolar !== null ? ` a R$ ${String(x.tarifaSolar).replace('.', ',')}/kWh` : ''}${x.potenciaPaineisKwp !== null ? ` · painéis próprios ${utilNum(x.potenciaPaineisKwp, 1)} kWp` : ''}</div>` : ''}
      ${x.observacoes ? `<div class="min">${esc(x.observacoes)}</div>` : ''}
      <div class="btns">
        <button class="btn small" data-act="utilEdit" data-id="${x.id}">Editar</button>
        <button class="btn small" data-act="utilAnexos" data-id="${x.id}">📎 Fatura/comprovante</button>
        <button class="btn small danger" data-act="utilDelete" data-id="${x.id}">Excluir</button>
      </div>
    </article>`).join('') : '<div class="card pad center">Nenhum lançamento de energia ou água ainda.</div>'}`;
}

Object.assign(VIEWS, { utilidades: viewUtilidades });

async function utilReload() {
  await loadTab('utilidades');
  render();
}

Object.assign(ACT, {
  utilNew: (el) => {
    const tipo = el.dataset.tipo;
    openModal(tipo === 'energia' ? 'Lançar energia do mês' : 'Lançar água do mês',
      utilFormFields(null, tipo), async (fd) => {
        await api('POST', '/api/admin/utilidades', utilBody(fd));
        await utilReload();
      }, 'Salvar lançamento');
  },
  utilEdit: (el) => {
    const x = (S.utilidades.lancamentos || []).find((r) => r.id === el.dataset.id);
    if (!x) return;
    openModal(`${x.tipo === 'energia' ? 'Energia' : 'Água'} · ${utilComp(x.competencia)}`,
      utilFormFields(x, x.tipo), async (fd) => {
        await api('PUT', `/api/admin/utilidades/${x.id}`, utilBody(fd));
        await utilReload();
      }, 'Salvar lançamento');
  },
  utilDelete: async (el) => {
    if (!confirm('Excluir este lançamento mensal e os anexos dele?')) return;
    await api('DELETE', `/api/admin/utilidades/${el.dataset.id}`);
    toast('Lançamento excluído');
    await utilReload();
  },
  utilAnexos: async (el) => {
    const id = el.dataset.id;
    const { anexos } = await api('GET', `/api/admin/utilidades/${id}/anexos`);
    openModal('Fatura e comprovantes', `
      <div id="utilAnexoBox">
        ${anexos.length ? anexos.map((a) => `
          <div class="occ-photo-item">
            <div class="min">${esc(a.tipo)} · ${esc(a.nome)} · ${Math.round(a.tamanho / 1024)} KB</div>
            <div id="utilAnexo-${a.id}" class="min">Carregando…</div>
            <div class="btns">
              <button type="button" class="btn small" data-act="utilAnexoOpen" data-id="${id}" data-anexo="${a.id}">Abrir</button>
              <button type="button" class="btn small danger" data-act="utilAnexoDelete" data-id="${id}" data-anexo="${a.id}">Excluir</button>
            </div>
          </div>`).join('') : '<p class="muted">Nenhum documento guardado neste lançamento.</p>'}
      </div>
      <label>Tipo do documento
        <select name="utilAnexoTipo">
          <option value="fatura">Fatura</option>
          <option value="comprovante">Comprovante de pagamento</option>
          <option value="foto">Foto do medidor</option>
          <option value="outro">Outro</option>
        </select>
      </label>
      <div class="btns">
        <button type="button" class="btn small" data-act="utilAnexoPick" data-id="${id}" data-mode="camera">📷 Tirar foto</button>
        <button type="button" class="btn small" data-act="utilAnexoPick" data-id="${id}" data-mode="gallery">🖼️ Galeria</button>
        <button type="button" class="btn small" data-act="utilAnexoPick" data-id="${id}" data-mode="file">📎 Arquivo / PDF</button>
      </div>`, async () => { await utilReload(); }, 'Fechar');
    for (const a of anexos) {
      if (!a.mime.startsWith('image/')) {
        const box = document.getElementById(`utilAnexo-${a.id}`);
        if (box) box.textContent = 'PDF guardado — toque em Abrir.';
        continue;
      }
      try {
        const { anexo } = await api('GET', `/api/admin/utilidades/${id}/anexos/${a.id}`);
        const box = document.getElementById(`utilAnexo-${a.id}`);
        if (box) box.innerHTML = `<img class="photo-preview occ-photo-full" src="${anexo.arquivo}" alt="Documento do lançamento">`;
      } catch {
        const box = document.getElementById(`utilAnexo-${a.id}`);
        if (box) box.textContent = 'Não foi possível carregar.';
      }
    }
  },
  utilAnexoPick: (el) => {
    const id = el.dataset.id;
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = el.dataset.mode === 'file' ? 'image/*,application/pdf' : 'image/*';
    if (el.dataset.mode === 'camera') inp.setAttribute('capture', 'environment');
    inp.addEventListener('change', async () => {
      const file = inp.files && inp.files[0];
      if (!file) return;
      try {
        let arquivo;
        if (file.type === 'application/pdf') {
          arquivo = await new Promise((resolve, reject) => {
            const rd = new FileReader();
            rd.onload = () => resolve(rd.result);
            rd.onerror = () => reject(new Error('Não foi possível ler o arquivo'));
            rd.readAsDataURL(file);
          });
        } else {
          arquivo = await resizeImage(file, 1400);
        }
        const tipoSel = document.querySelector('select[name="utilAnexoTipo"]');
        await api('POST', `/api/admin/utilidades/${id}/anexos`, {
          tipo: tipoSel ? tipoSel.value : 'fatura', nome: file.name, arquivo,
        });
        toast('Documento guardado');
        closeModal();
        await utilReload();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    inp.click();
  },
  utilAnexoOpen: async (el) => {
    const { anexo } = await api('GET', `/api/admin/utilidades/${el.dataset.id}/anexos/${el.dataset.anexo}`);
    const w = window.open();
    if (w) {
      w.document.write(anexo.mime === 'application/pdf'
        ? `<iframe src="${anexo.arquivo}" style="border:0;width:100%;height:100vh"></iframe>`
        : `<img src="${anexo.arquivo}" style="max-width:100%">`);
      w.document.close();
    }
  },
  utilAnexoDelete: async (el) => {
    if (!confirm('Excluir este documento guardado?')) return;
    await api('DELETE', `/api/admin/utilidades/${el.dataset.id}/anexos/${el.dataset.anexo}`);
    toast('Documento excluído');
    closeModal();
    await utilReload();
  },
});


// ---------- início ----------
async function start() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  // Link de recuperação recebido por e-mail: abre direto a tela de senha nova
  try {
    const token = new URLSearchParams(location.search).get('redefinir');
    if (token) {
      S.resetToken = token;
      S.authView = 'reset';
    }
  } catch { /* sem parâmetros: entrada normal */ }
  await loadLoginCompanies();
  if (S.authView === 'reset') {
    render();
    return;
  }
  if (S.token) {
    try {
      const { user } = await api('GET', '/api/me');
      S.user = user;
      S.tab = defaultTab(user);
      if (user.mustChangePassword) render();
      else {
        await goTo(S.tab);
        checkNotices();
      }
      return;
    } catch {
      resetSession();
    }
  }
  render();
}

start();
