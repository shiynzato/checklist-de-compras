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
    salePrice: round2(price),
    cmvNow: cmvNow == null ? null : round1(cmvNow),
    cmvTarget: target,
    marginNow: costPerPortion != null && price > 0 ? round2(price - costPerPortion) : null,
    status,
    incompatible,
    portionsPerYield: portionsPerYield == null ? null : round1(portionsPerYield),
  };
}

const round2 = (v) => Math.round(Number(v) * 100) / 100;
const round1 = (v) => Math.round(Number(v) * 10) / 10;

module.exports = { UNITS, COUNT_UNITS, convert, ingredientCost, productEconomics, family };
