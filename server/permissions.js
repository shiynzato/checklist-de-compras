'use strict';

// Hierarquia de acesso:
// - administrador: pode tudo na empresa;
// - supervisor: o administrador liga ou desliga cada permissão abaixo (quase tudo, por padrão);
// - funcionário: não tem nenhuma destas permissões (vê só o próprio dia, checklist e compras do setor).
// Usuários, registros (log) e configurações da empresa continuam só com o administrador.

const PERMISSIONS = [
  { key: 'itens', label: 'Cadastrar e editar itens do checklist' },
  { key: 'precos', label: 'Ver e alterar preços, custos e CMV das fichas' },
  { key: 'relatorios', label: 'Ver e exportar relatórios' },
  { key: 'tarefas', label: 'Criar e editar tarefas, ver a aba Gestão e alertas' },
  { key: 'avisos', label: 'Publicar avisos' },
  { key: 'camara', label: 'Câmara fria: temperaturas, lotes, contagem e manutenção' },
  { key: 'nao_realizadas', label: 'Ver o relatório de tarefas não realizadas' },
  { key: 'presenca', label: 'Presença da equipe e freelancers' },
];

const PERM_KEYS = PERMISSIONS.map((p) => p.key);

// Padrão de um supervisor novo ou existente: tudo, exceto não realizadas e presença (uso do administrador)
const SUPERVISOR_DEFAULT_PERMS = ['itens', 'precos', 'relatorios', 'tarefas', 'avisos', 'camara'];

function parsePerms(text) {
  return String(text || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => PERM_KEYS.includes(s));
}

// Lista de permissões válidas vinda do formulário; sem lista, usa o padrão do supervisor
function cleanPerms(list) {
  if (!Array.isArray(list)) return SUPERVISOR_DEFAULT_PERMS;
  return list.filter((p) => PERM_KEYS.includes(p));
}

function hasPerm(user, key) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'supervisor') return (user.perms || []).includes(key);
  return false;
}

module.exports = { PERMISSIONS, PERM_KEYS, SUPERVISOR_DEFAULT_PERMS, parsePerms, cleanPerms, hasPerm };
