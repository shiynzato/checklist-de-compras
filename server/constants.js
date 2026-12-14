'use strict';

// Setores (cada um tem sua lista de checklist). Para mudar, edite aqui.
const SECTORS = [
  { key: 'cozinha', label: 'Cozinha' },
  { key: 'recepcao', label: 'Recepção / Frente de caixa' },
  { key: 'producao', label: 'Produção Cozinha' },
];
const SECTOR_KEYS = SECTORS.map((s) => s.key);

// Dias da semana como bits: Seg=1 ... Sáb=32, Dom=64. Índice 0 = Seg.
const WEEKDAYS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const ALL_DAYS = 127;

// Bit do dia de uma data 'YYYY-MM-DD' (JS: 0 = domingo)
function dayBit(isoDate) {
  const dow = new Date(`${isoDate}T12:00:00`).getDay();
  return dow === 0 ? 64 : 1 << (dow - 1);
}

function daysToMask(indexes) {
  return indexes.reduce((m, i) => m | (1 << i), 0);
}

function maskToDays(mask) {
  return WEEKDAYS.map((_, i) => i).filter((i) => mask & (1 << i));
}

const KINDS = ['estoque', 'tarefa']; // estoque = tem/comprar; tarefa = feito

// Categorias da lista de compras (ordem do WhatsApp).
// via 'mercado' = quem compra vai ao mercado; 'entrega' = pedir para o fornecedor entregar.
const PURCHASE_CATEGORIES = [
  { key: 'embalagens', label: 'Embalagens', via: 'mercado' },
  { key: 'mercado', label: 'Mercado', via: 'mercado' },
  { key: 'limpeza', label: 'Limpeza', via: 'mercado' },
  { key: 'bebidas', label: 'Bebidas', via: 'entrega' },
  { key: 'carnes', label: 'Carnes e frios', via: 'entrega' },
  { key: 'hortifruti', label: 'Hortifruti', via: 'entrega' },
  { key: 'outros', label: 'Outros', via: 'mercado' },
];
const PURCHASE_CAT_KEYS = PURCHASE_CATEGORIES.map((c) => c.key);

// Frequência de conferência do item
const FREQUENCIES = ['diaria', 'semanal', 'mensal'];

module.exports = {
  FREQUENCIES,
  PURCHASE_CATEGORIES,
  PURCHASE_CAT_KEYS,
  SECTORS,
  SECTOR_KEYS,
  WEEKDAYS,
  ALL_DAYS,
  KINDS,
  dayBit,
  daysToMask,
  maskToDays,
};
