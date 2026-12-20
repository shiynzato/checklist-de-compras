'use strict';

// Unidades de medida e cálculo de custo / CMV.
// Famílias: massa (mg, g, kg), volume (ml, litro) e contagem (unidade, pote, pacote, etc.).
// Dentro da mesma família converte; entre famílias diferentes não converte.

const MASS = { mg: 0.001, g: 1, kg: 1000 }; // base: grama
const VOLUME = { ml: 1, litro: 1000 }; // base: mililitro
const COUNT_UNITS = ['unidade', 'pacote', 'pote', 'lata', 'garrafa', 'caixa', 'balde', 'maço', 'porção', 'fatia'];
const UNITS = [...Object.keys(MASS), ...Object.keys(VOLUME), ...COUNT_UNITS];

function family(unit) {
  if (unit in MASS) return { name: 'massa', base: 'g', factor: MASS[unit] };
  if (unit in VOLUME) return { name: 'volume', base: 'ml', factor: VOLUME[unit] };
  if (COUNT_UNITS.includes(unit)) return { name: `contagem:${unit}`, base: unit, factor: 1 };
  return null;
}

// Converte uma quantidade de uma unidade para outra. Retorna null se não for compatível.
function convert(qty, fromUnit, toUnit) {
  const a = family(fromUnit);
  const b = family(toUnit);
  if (!a || !b || a.name !== b.name) return null;
  return (Number(qty) * a.factor) / b.factor;
}

// Custo de uma quantidade de ingrediente, sendo o custo do item por unidade de medida dele
function ingredientCost(qty, qtyUnit, itemCost, itemUnit) {
  const q = convert(qty, qtyUnit, itemUnit);
  if (q == null) return null;
  return q * Number(itemCost || 0);
}

// Cálculo do produto: custo total, custo por porção, preço sugerido e CMV atual
function productEconomics(p, ingredientCosts) {
  const incompatible = ingredientCosts.some((c) => c == null);
  const total = ingredientCosts.reduce((s, c) => s + (c || 0), 0);
  // Quanto de porção sai de um rendimento (ex.: rende 10 litros, porção de 500 ml)
  const yieldInPortion = convert(p.yieldQty, p.yieldUnit, p.portionUnit);
  const portionsPerYield = p.portionQty > 0 && yieldInPortion ? yieldInPortion / p.portionQty : null;
  const costPerPortion = portionsPerYield ? total / portionsPerYield : null;
  const target = Number(p.cmvTarget) > 0 ? Number(p.cmvTarget) : 30;
  const suggested = costPerPortion != null ? costPerPortion / (target / 100) : null;
  const price = Number(p.salePrice) || 0;
  const cmvNow = costPerPortion != null && price > 0 ? (costPerPortion / price) * 100 : null;
  let status = 'sem preço';
  if (cmvNow != null) status = cmvNow <= target ? 'bom' : cmvNow <= target + 10 ? 'atenção' : 'alto';
  return {
    total: round2(total),
    costPerPortion: costPerPortion == null ? null : round2(costPerPortion),
    suggestedPrice: suggested == null ? null : round2(suggested),
    precoIdeal: suggested == null ? null : round2(suggested),
    salePrice: round2(price),
    cmvNow: cmvNow == null ? null : round1(cmvNow),
    cmvTarget: target,
    marginNow: costPerPortion != null && price > 0 ? round2(price - costPerPortion) : null,
    status,
    incompatible,
    portionsPerYield: portionsPerYield == null ? null : round1(portionsPerYield),
  };
}

// CMV e margem de contribuição por canal de venda.
// WhatsApp (direto): sem desconto. iFood: receita líquida = preço x (1 - desconto total%).
// CMV% e margem% são sobre a receita líquida do canal; margem R$ = receita líquida - custo.
// Sem custo/porção/preço (ficha incompleta) não inventa margem: devolve null.
function channelEconomics({ costPerPortion, price, discountPct = 0, cmvTarget = 30 }) {
  const preco = Number(price) || 0;
  const desconto = Math.min(90, Math.max(0, Number(discountPct) || 0));
  const liquido = preco > 0 ? preco * (1 - desconto / 100) : null;
  const target = Number(cmvTarget) > 0 ? Number(cmvTarget) : 30;
  // Preço ideal de prateleira para bater a meta de CMV sobre a receita líquida do canal:
  // WhatsApp (sem desconto): custo / meta. iFood: custo / meta / (1 - desconto total).
  // Com custo conhecido, o ideal existe mesmo sem preço de venda cadastrado;
  // sem custo confiável (ficha incompleta) não inventa: fica null.
  const precoIdeal = costPerPortion == null
    ? null
    : round2(costPerPortion / (target / 100) / (1 - desconto / 100));
  if (costPerPortion == null || !(preco > 0) || !(liquido > 0)) {
    return {
      preco: round2(preco), descontoPct: desconto, cmvTarget: target,
      receitaLiquida: liquido == null ? null : round2(liquido),
      custo: costPerPortion == null ? null : round2(costPerPortion),
      cmvPct: null, margem: null, margemPct: null,
      precoIdeal, diferencaParaIdeal: null,
      situacao: costPerPortion == null ? 'incompleta' : 'sem preço',
    };
  }
  const cmvPct = (costPerPortion / liquido) * 100;
  const margem = liquido - costPerPortion;
  return {
    preco: round2(preco), descontoPct: desconto, cmvTarget: target, receitaLiquida: round2(liquido),
    custo: round2(costPerPortion), cmvPct: round1(cmvPct),
    margem: round2(margem), margemPct: round1((margem / liquido) * 100),
    precoIdeal,
    // Positivo: preço atual acima do ideal (folga). Negativo: falta subir esse tanto.
    diferencaParaIdeal: round2(preco - precoIdeal),
    situacao: cmvPct <= target ? 'bom' : cmvPct <= target + 10 ? 'atenção' : 'alto',
  };
}

const round2 = (v) => Math.round(Number(v) * 100) / 100;
const round1 = (v) => Math.round(Number(v) * 10) / 10;

module.exports = { UNITS, COUNT_UNITS, convert, ingredientCost, productEconomics, channelEconomics, family };
