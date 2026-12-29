'use strict';

// Fichas técnicas: produto (ex.: Caldo) com os itens do checklist, a quantidade de cada um
// (com unidade), o custo calculado, o preço sugerido e o CMV.
const crypto = require('crypto');
const { todayISO } = require('./tasks');
const { UNITS, convert, ingredientCost, productEconomics, channelEconomics, family } = require('./custos');

const newId = () => crypto.randomUUID();
const { hasPerm } = require('./permissions');
const { parseSobaVariation, groupSobaProducts, marketSummaries } = require('./mercado');
const { groupFamiliasTamanhos } = require('./familias-tamanhos');

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

// Situação do ingrediente hoje, usando o checklist do dia
function ingredientStatus(r) {
  if (r.confirmed_at && !r.bought) return 'enviado'; // pedido já enviado ao supervisor
  if (r.bought) return 'comprado';
  if (r.status === 'comprar') return 'comprar';
  if (r.status === 'tem') return 'tem';
  return null;
}

const money = (v) => (v == null ? null : Math.round(Number(v) * 100) / 100);

// kg <-> litro com densidade 1 (óleo/shoyo/milho das fichas antigas vêm em
// kg de insumo cadastrado em litro, e vice-versa). É a mesma conversão do
// catálogo local; sem ela o custo some. Outras famílias não convertem.
function convertDensity(qty, fromUnit, toUnit, name = '') {
  const direct = convert(qty, fromUnit, toUnit);
  if (direct != null) return direct;
  const n = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (!/(oleo|shoyo|molho)/.test(n)) return null;
  const mass = { mg: 0.000001, g: 0.001, kg: 1 };
  const vol = { ml: 0.001, litro: 1 };
  if (fromUnit in mass && toUnit in vol) return (Number(qty) * mass[fromUnit]) / vol[toUnit];
  if (fromUnit in vol && toUnit in mass) return (Number(qty) * vol[fromUnit]) / mass[toUnit];
  return null;
}
const ROTULO_REFERENCIA = 'provisório — média/referência de mercado, confirmar preço nosso';

async function loadFichas(pool, companyId, opts = {}) {
  // Receita completa (modo de preparo) é conteúdo só de administrador: sem
  // opts.includeRecipeText (que a rota só liga com role 'admin'), o campo
  // recipeText nem entra no objeto da ficha — nunca trafega para os demais.
  const includeRecipeText = !!(opts && opts.includeRecipeText);
  const today = todayISO();
  const { rows: comp } = await pool.query(
    'SELECT ifood_discount_pct, ifood_discount_confirmed FROM companies WHERE id = $1', [companyId]
  );
  const ifoodDescontoPct = comp[0] ? Number(comp[0].ifood_discount_pct ?? 23) : 23;
  const ifoodDescontoConfirmado = !!(comp[0] && comp[0].ifood_discount_confirmed);
  const { rows: products } = await pool.query(
    'SELECT * FROM products WHERE company_id = $1 AND active ORDER BY name',
    [companyId]
  );
  const { rows: ings } = await pool.query(
    `SELECT pi.product_id, pi.item_id, pi.sub_product_id, pi.component_type,
            pi.quantity, pi.qty_num, pi.qty_unit, pi.per_portion,
            i.name, i.sector, i.minimum, i.unit AS item_unit, i.cost AS item_cost,
            i.cost_updated_at, i.cost_source, i.market_cost, i.market_cost_source, i.market_cost_updated_at,
            sp.name AS sub_name, sp.yield_qty AS sub_yield_qty, sp.yield_unit AS sub_yield_unit,
            sp.recipe_estimated AS sub_estimated,
            c.status, c.bought, c.confirmed_at,
            lp.bought_on AS last_bought_on, lp.supplier AS last_supplier,
            lp.unit_price AS last_unit_price, lp.quantity AS last_qty, lp.unit AS last_unit
       FROM product_ingredients pi
       JOIN products p ON p.id = pi.product_id
       LEFT JOIN items i ON i.id = pi.item_id
       LEFT JOIN products sp ON sp.id = pi.sub_product_id
       LEFT JOIN checks c ON c.item_id = i.id AND c.check_date = $2
       LEFT JOIN LATERAL (
         SELECT bought_on, supplier, unit_price, quantity, unit FROM price_history
          WHERE item_id = i.id ORDER BY bought_on DESC, created_at DESC LIMIT 1
       ) lp ON TRUE
      WHERE p.company_id = $1
      ORDER BY pi.sort_order, COALESCE(i.name, sp.name)`,
    [companyId, today]
  );
  let referencias = [];
  try {
    const { rows } = await pool.query(
      `SELECT * FROM product_price_references
        WHERE company_id = $1 AND superseded_at IS NULL`, [companyId]
    );
    referencias = rows;
  } catch { referencias = []; }
  const refPorProduto = new Map();
  for (const r of referencias) {
    if (!refPorProduto.has(r.product_id)) refPorProduto.set(r.product_id, {});
    refPorProduto.get(r.product_id)[r.channel] = {
      preco: Number(r.price), fonte: r.source, nota: r.note || '',
      n: r.sample_n == null ? null : Number(r.sample_n),
      menor: r.price_min == null ? null : Number(r.price_min),
      maior: r.price_max == null ? null : Number(r.price_max),
      observadoEm: r.observed_on ? String(r.observed_on).slice(0, 10) : null,
      rotulo: ROTULO_REFERENCIA, provisorio: true,
    };
  }
  const { rows: items } = await pool.query(
    `SELECT i.id, i.name, i.sector, i.minimum, i.unit, i.cost, i.market_cost,
            i.cost_source, i.cost_updated_at, i.market_cost_source, i.market_cost_updated_at,
            lp.bought_on AS last_bought_on, lp.supplier AS last_supplier,
            lp.unit_price AS last_unit_price, lp.quantity AS last_qty, lp.unit AS last_unit
       FROM items i
       LEFT JOIN LATERAL (
         SELECT bought_on, supplier, unit_price, quantity, unit FROM price_history
          WHERE item_id = i.id ORDER BY bought_on DESC, created_at DESC LIMIT 1
       ) lp ON TRUE
      WHERE i.company_id = $1 AND i.active ORDER BY i.sector, i.name`,
    [companyId]
  );

  const productById = new Map(products.map((p) => [p.id, p]));
  const ingsByProduct = new Map();
  for (const r of ings) {
    if (!ingsByProduct.has(r.product_id)) ingsByProduct.set(r.product_id, []);
    ingsByProduct.get(r.product_id).push(r);
  }
  const calcCache = new Map();
  // Cálculo recursivo produto -> preparação -> insumo, com rejeição de ciclo.
  // Compra nova muda items.cost e a próxima leitura recalcula tudo, inclusive
  // através das preparações, sem clique de confirmação.
  function computeProduct(p, stack = []) {
    if (calcCache.has(p.id) && !stack.includes(p.id)) return calcCache.get(p.id);
    const kind = ['manipulado', 'industrializado', 'preparacao'].includes(p.product_kind)
      ? p.product_kind : 'manipulado';
    const industrializado = kind === 'industrializado';
    const preparacao = kind === 'preparacao';
    const marginTarget = Number(p.margin_target) > 0 && Number(p.margin_target) < 100
      ? Number(p.margin_target) : 40;
    const ciclo = stack.includes(p.id);
    const mine = ciclo ? [] : (ingsByProduct.get(p.id) || []);
    const ingredients = mine.map((r) => {
      const qtyNum = Number(r.qty_num || 0);
      const componentType = r.sub_product_id ? 'preparacao'
        : (r.component_type === 'embalagem' || r.per_portion ? 'embalagem' : 'receita');
      const perPortion = componentType === 'embalagem';
      if (r.sub_product_id) {
        const sub = productById.get(r.sub_product_id);
        const subCalc = sub ? computeProduct(sub, [...stack, p.id]) : null;
        const unitCost = subCalc ? subCalc.custoPorUnidadeRendimento : null;
        const converted = qtyNum > 0 && sub ? convertDensity(qtyNum, r.qty_unit, sub.yield_unit, r.sub_name) : null;
        const cost = converted != null && unitCost != null ? converted * unitCost : null;
        return {
          itemId: null, subProductId: r.sub_product_id, componentType,
          name: r.sub_name || (sub && sub.name) || 'Preparação',
          perPortion: false, embalagem: false, sector: null, minimum: null,
          quantity: qtyNum > 0 ? `${qtyNum} ${r.qty_unit}` : r.quantity,
          qtyNum, qtyUnit: r.qty_unit, itemUnit: sub ? sub.yield_unit : '',
          itemCost: unitCost, cost: money(cost), status: null,
          semQuantidade: !(qtyNum > 0),
          semCusto: unitCost == null,
          custoReal: 0, custoMercado: 0,
          custoEstimado: !!(subCalc && (subCalc.temEstimativa || subCalc.receitaEstimada)),
          custoTipo: 'preparacao',
          mercadoFonte: '', mercadoAtualizadoEm: null,
          unidadeIncompativel: qtyNum > 0 && converted == null,
          custoAtualizadoEm: null, custoOrigem: 'preparação (sub-receita)',
          ultimaCompra: null,
          preparacaoIncompleta: !subCalc || !subCalc.custoConfiavel,
          preparacaoFaltas: subCalc ? subCalc.faltas : ['preparação não encontrada'],
          receitaEstimada: !!(subCalc && subCalc.receitaEstimada),
        };
      }
      const custoReal = Number(r.item_cost || 0);
      const custoMercado = Number(r.market_cost || 0);
      const itemCost = custoReal > 0 ? custoReal : custoMercado;
      const converted = qtyNum > 0 ? convertDensity(qtyNum, r.qty_unit, r.item_unit, r.name) : null;
      const cost = converted != null && itemCost > 0 ? converted * itemCost
        : converted != null ? 0 : null;
      return {
        itemId: r.item_id, subProductId: null, componentType,
        name: r.name,
        perPortion, embalagem: perPortion,
        sector: r.sector, minimum: r.minimum,
        quantity: qtyNum > 0 ? `${qtyNum} ${r.qty_unit}` : r.quantity,
        qtyNum, qtyUnit: r.qty_unit, itemUnit: r.item_unit,
        itemCost, cost: money(cost), status: ingredientStatus(r),
        semQuantidade: !(qtyNum > 0),
        semCusto: !(itemCost > 0),
        custoReal, custoMercado,
        custoEstimado: !(custoReal > 0) && custoMercado > 0,
        custoTipo: custoReal > 0 ? (String(r.cost_source || '').startsWith('compra') ? 'compra' : 'manual')
          : custoMercado > 0 ? 'mercado' : 'sem_custo',
        mercadoFonte: r.market_cost_source || '',
        mercadoAtualizadoEm: r.market_cost_updated_at || null,
        unidadeIncompativel: qtyNum > 0 && converted == null,
        custoAtualizadoEm: r.cost_updated_at || null,
        custoOrigem: r.cost_source || '',
        ultimaCompra: r.last_bought_on ? {
          data: r.last_bought_on instanceof Date ? r.last_bought_on.toISOString().slice(0, 10) : String(r.last_bought_on).slice(0, 10),
          fornecedor: r.last_supplier || '',
          precoUnitario: Number(r.last_unit_price || 0),
          quantidade: Number(r.last_qty || 0),
          unidade: r.last_unit || r.item_unit,
        } : null,
      };
    });
    const receita = ingredients.filter((x) => !x.perPortion);
    const embalagens = ingredients.filter((x) => x.perPortion);
    const custoEmbalagemPorPorcao = embalagens.length
      && embalagens.every((x) => x.cost != null && !x.semCusto && !x.semQuantidade)
      ? Math.round(embalagens.reduce((sum, x) => sum + x.cost, 0) * 100) / 100
      : null;
    const econReceita = productEconomics(
      {
        yieldQty: Number(p.yield_qty || 0), yieldUnit: p.yield_unit,
        portionQty: Number(p.portion_qty || 0), portionUnit: p.portion_unit,
        cmvTarget: Number(p.cmv_target || 30), salePrice: Number(p.sale_price || 0),
      },
      receita.map((x) => x.cost)
    );
    // Rendimento em unidade (1 prato) com porção em ml/g do cadastro antigo:
    // é 1 porção por unidade, custo da receita é o custo da porção.
    if (econReceita.costPerPortion == null && Number(p.yield_qty) > 0
      && p.yield_unit === 'unidade' && Number(p.portion_qty) > 0
      && receita.length && receita.every((x) => x.cost != null)) {
      econReceita.costPerPortion = Math.round((econReceita.total / Number(p.yield_qty)) * 100) / 100;
      econReceita.portionsPerYield = Number(p.yield_qty);
    }
    const econ = { ...econReceita, custoEmbalagemPorPorcao, embalagemPorPorcao: custoEmbalagemPorPorcao };
    const faltas = [];
    if (ciclo) faltas.push(`ciclo de sub-receita detectado: ${p.name} entra na própria receita`);
    for (const x of ingredients) {
      if (x.semQuantidade) faltas.push(x.componentType === 'preparacao'
        ? `preparação sem quantidade: ${x.name}`
        : x.perPortion ? `embalagem sem quantidade por porção: ${x.name}`
        : industrializado ? `sem quantidade de compra: ${x.name}`
        : `ingrediente sem quantidade: ${x.name}`);
      if (x.componentType === 'preparacao' && x.preparacaoIncompleta && !x.semQuantidade) {
        faltas.push(`preparação incompleta: ${x.name}${x.preparacaoFaltas && x.preparacaoFaltas.length ? ` (${x.preparacaoFaltas.join('; ')})` : ''}`);
      } else if (x.semCusto && x.componentType !== 'preparacao') {
        faltas.push(x.perPortion
          ? `embalagem sem custo (sem compra registrada): ${x.name}`
          : industrializado ? `sem preço de compra: ${x.name}`
          : `ingrediente sem custo (sem compra nem referência): ${x.name}`);
      }
      if (x.unidadeIncompativel) faltas.push(`unidade incompatível: ${x.name} (${x.qtyUnit} x ${x.itemUnit})`);
    }
    if (industrializado && !receita.length) faltas.push('sem preço de compra: nenhum item de compra vinculado');
    if (!industrializado && !(Number(p.yield_qty) > 0)) faltas.push('sem rendimento da receita');
    if (!industrializado && !(Number(p.portion_qty) > 0)) faltas.push('sem porção (pote)');
    const refs = refPorProduto.get(p.id) || {};
    if (!preparacao && !(Number(p.sale_price) > 0)) {
      faltas.push(refs.direto
        ? 'sem preço nosso direto — referência provisória de mercado aguardando preço nosso'
        : 'sem preço de venda WhatsApp (aguardando busca/preço nosso a confirmar)');
    }
    if (!preparacao && !(Number(p.sale_price_ifood) > 0)) {
      faltas.push(refs.ifood
        ? 'sem preço nosso iFood — referência provisória de mercado aguardando preço nosso'
        : 'sem preço de venda iFood (aguardando busca/preço nosso a confirmar)');
    }
    const componentesOk = !ciclo && ingredients.length > 0
      && ingredients.every((x) => !x.semQuantidade && !x.semCusto && !x.unidadeIncompativel && x.cost != null)
      && (embalagens.length === 0 || custoEmbalagemPorPorcao != null);
    const custoCompra = receita.length
      && receita.every((x) => x.cost != null && !x.semCusto && !x.semQuantidade && !x.unidadeIncompativel)
      ? Math.round(receita.reduce((sum, x) => sum + x.cost, 0) * 100) / 100 : null;
    const custoConfiavel = industrializado
      ? componentesOk && receita.length > 0 && custoCompra != null
      : componentesOk && Number(p.yield_qty) > 0 && Number(p.portion_qty) > 0
        && econ.costPerPortion != null;
    const custoFinalPorPorcao = !custoConfiavel ? null
      : industrializado
        ? Math.round((custoCompra + (custoEmbalagemPorPorcao || 0)) * 100) / 100
        : Math.round((econ.costPerPortion + (custoEmbalagemPorPorcao || 0)) * 100) / 100;
    // Custo por unidade de rendimento (para quem usa esta ficha como
    // preparação): total da receita do lote / rendimento. Embalagem por
    // porção não entra no custo da preparação.
    const custoPorUnidadeRendimento = custoConfiavel && Number(p.yield_qty) > 0 && !industrializado
      ? Math.round((econ.total / Number(p.yield_qty)) * 10000) / 10000 : null;
    const metaCusto = industrializado ? 100 - marginTarget : Number(p.cmv_target || 30);
    const economics = custoConfiavel
      ? {
        ...econ, custoCompleto: true, costPerPortion: custoFinalPorPorcao,
        total: industrializado ? custoCompra : econ.total,
        custoCompra: industrializado ? custoCompra : null,
        custoReceitaPorPorcao: industrializado ? null : econ.costPerPortion,
        custoPorUnidadeRendimento,
        marginTarget: industrializado ? marginTarget : null,
        suggestedPrice: preparacao ? null
          : Math.round((custoFinalPorPorcao / (metaCusto / 100)) * 100) / 100,
        precoIdeal: preparacao ? null
          : Math.round((custoFinalPorPorcao / (metaCusto / 100)) * 100) / 100,
        cmvNow: !preparacao && Number(p.sale_price) > 0
          ? Math.round((custoFinalPorPorcao / Number(p.sale_price)) * 1000) / 10 : null,
        marginNow: !preparacao && Number(p.sale_price) > 0
          ? Math.round((Number(p.sale_price) - custoFinalPorPorcao) * 100) / 100 : null,
        marginPctNow: !preparacao && Number(p.sale_price) > 0
          ? Math.round(((Number(p.sale_price) - custoFinalPorPorcao) / Number(p.sale_price)) * 1000) / 10 : null,
        status: preparacao ? 'preparação'
          : Number(p.sale_price) > 0
            ? ((custoFinalPorPorcao / Number(p.sale_price)) * 100 <= metaCusto ? 'bom'
              : (custoFinalPorPorcao / Number(p.sale_price)) * 100 <= metaCusto + 10 ? 'atenção' : 'alto')
            : 'sem preço',
      }
      : {
        ...econ, custoCompleto: false, costPerPortion: null, suggestedPrice: null,
        total: industrializado ? custoCompra : econ.total,
        custoCompra: industrializado ? custoCompra : null,
        custoPorUnidadeRendimento: null,
        marginTarget: industrializado ? marginTarget : null,
        precoIdeal: null, cmvNow: null, marginNow: null, marginPctNow: null,
        status: industrializado ? 'sem preço de compra' : 'incompleta',
      };
    const temEstimativa = ingredients.some((x) => x.custoEstimado);
    const receitaEstimada = !!p.recipe_estimated
      || ingredients.some((x) => x.componentType === 'preparacao' && x.receitaEstimada);
    const canalComReferencia = (precoAtual, desconto, ref) => {
      const usaRef = !(Number(precoAtual) > 0) && ref && ref.preco > 0;
      const base = channelEconomics({
        costPerPortion: custoFinalPorPorcao,
        price: usaRef ? ref.preco : Number(precoAtual || 0),
        discountPct: desconto, cmvTarget: metaCusto,
      });
      return usaRef
        ? { ...base, precoAtual: 0, precoReferenciaProvisorio: ref, cmvProvisorio: true, provisorio: true }
        : { ...base, precoAtual: Number(precoAtual || 0), precoReferenciaProvisorio: null, cmvProvisorio: false, provisorio: false };
    };
    const result = {
      id: p.id, name: p.name, catalogKey: p.catalog_key || null,
      kind, productKind: kind, tipo: kind, industrializado, preparacao,
      marginTarget: industrializado ? marginTarget : null,
      completa: faltas.length === 0, faltas,
      receitaEstimada, recipeEstimated: receitaEstimada,
      provisoria: receitaEstimada || temEstimativa,
      temEstimativa,
      ingredientesEstimados: ingredients.filter((x) => x.custoEstimado).map((x) => x.name),
      yieldText: p.yield_text, notes: p.notes,
      ...(includeRecipeText ? { recipeText: p.recipe_text || '' } : {}),
      yieldQty: Number(p.yield_qty || 0), yieldUnit: p.yield_unit,
      portionQty: Number(p.portion_qty || 0), portionUnit: p.portion_unit,
      cmvTarget: Number(p.cmv_target || 30),
      salePrice: Number(p.sale_price || 0),
      salePriceIfood: Number(p.sale_price_ifood || 0),
      precoReferencias: { direto: refs.direto || null, ifood: refs.ifood || null },
      mercado: {
        ifood: Number(p.market_price_ifood || 0) || null,
        direto: Number(p.market_price_direto || 0) || null,
        fonte: p.market_price_source || '', amostra: p.market_price_sample || '',
        atualizadoEm: p.market_price_updated_at || null,
      },
      economics, custoConfiavel, custoPorUnidadeRendimento,
      canais: {
        whatsapp: canalComReferencia(p.sale_price, 0, refs.direto),
        ifood: {
          ...canalComReferencia(p.sale_price_ifood, ifoodDescontoPct, refs.ifood),
          descontoConfirmado: ifoodDescontoConfirmado,
        },
      },
      ingredients,
    };
    if (!ciclo) calcCache.set(p.id, result);
    return result;
  }
  const montados = products.map((p) => computeProduct(p));
  // Mercado de concorrentes por variação (só iFood) + piloto sobá agrupado
  // por tamanho. Sem observação: "aguardando busca", sem zero inventado.
  const resumosMercado = await marketSummaries(pool, companyId, montados);
  for (const p of montados) {
    p.mercadoConcorrentes = resumosMercado.get(p.id);
    p.soba = p.preparacao ? null : parseSobaVariation(p.name);
  }
  const sobaPiloto = groupSobaProducts(montados);
  // Bônus do sobá (omelete em dobro): opcional sem preço extra, fora dos
  // sabores. Custo adicional só aparece se houver item de omelete com
  // custo; senão é pendência nomeada, nunca R$ 0,00 de custo.
  try {
    const { rows: bonusRows } = await pool.query(
      "SELECT * FROM product_bonuses WHERE company_id = $1 AND family = 'soba' AND active ORDER BY name",
      [companyId]
    );
    const byId = new Map(montados.map((x) => [x.id, x]));
    sobaPiloto.bonus = bonusRows.map((b) => {
      const prep = b.preparation_product_id ? byId.get(b.preparation_product_id) : null;
      const unitCost = prep ? prep.custoPorUnidadeRendimento : null;
      const custo = (q) => (unitCost != null && Number(q) > 0
        ? Math.round(Number(q) * unitCost * 100) / 100 : null);
      const custos = { P: custo(b.qty_p), M: custo(b.qty_m), G: custo(b.qty_g) };
      const temCusto = custos.P != null;
      return {
        nome: b.name, preco: Number(b.price), precoDefinidoZero: Number(b.price) === 0,
        quantidades: { P: Number(b.qty_p), M: Number(b.qty_m), G: Number(b.qty_g), unidade: b.qty_unit },
        ingrediente: b.ingredient_name, notas: b.notes,
        preparacaoId: b.preparation_product_id || null,
        preparacaoNome: prep ? prep.name : null,
        custoAdicional: temCusto ? custos : null,
        custoAdicionalProvisorio: temCusto && !!(prep && (prep.temEstimativa || prep.receitaEstimada)),
        pendencia: temCusto ? null
          : 'custo adicional do omelete a confirmar na preparação Omelete do Sobá',
      };
    });
  } catch { sobaPiloto.bonus = []; }
  const itens = items.map((i) => {
    const custoReal = Number(i.cost || 0);
    const custoMercado = Number(i.market_cost || 0);
    const preco = custoReal > 0 ? custoReal : custoMercado;
    return {
      id: i.id, name: i.name, sector: i.sector, minimum: i.minimum, unit: i.unit,
      // Preço lançado do produto (para ver e editar na ficha): compra real manda;
      // sem compra, estimativa de mercado marcada; sem nenhum, 0 = campo vazio.
      cost: preco, preco, custoReal, custoMercado,
      custoEstimado: !(custoReal > 0) && custoMercado > 0,
      semCusto: !(preco > 0),
      custoOrigem: i.cost_source || '',
      custoAtualizadoEm: i.cost_updated_at || null,
      mercadoFonte: i.market_cost_source || '',
      ultimaCompra: i.last_bought_on ? {
        data: i.last_bought_on instanceof Date ? i.last_bought_on.toISOString().slice(0, 10) : String(i.last_bought_on).slice(0, 10),
        fornecedor: i.last_supplier || '',
        precoUnitario: Number(i.last_unit_price || 0),
        quantidade: Number(i.last_qty || 0),
        unidade: i.last_unit || i.unit,
      } : null,
    };
  });
  return {
    today,
    products: montados,
    sobaPiloto,
    gruposTamanhos: groupFamiliasTamanhos(montados),
    items: itens,
    units: UNITS,
    painelCmv: { ifoodDescontoPct, ifoodDescontoConfirmado },
    resumo: {
      // Contadores separados por tipo: nenhum produto some nem duplica entre
      // as visões (manipulados + industrializados + preparações = total).
      totalProdutos: montados.length,
      manipulados: montados.filter((x) => x.kind === 'manipulado').length,
      industrializados: montados.filter((x) => x.kind === 'industrializado').length,
      preparacoes: montados.filter((x) => x.kind === 'preparacao').length,
      industrializadosSemPrecoCompra: montados.filter((x) => x.industrializado && !x.custoConfiavel).length,
      semPrecoDireto: montados.filter((x) => !x.preparacao && !(x.salePrice > 0)).length,
      semPrecoIfood: montados.filter((x) => !x.preparacao && !(x.salePriceIfood > 0)).length,
      semCusto: montados.filter((x) => !x.custoConfiavel).length,
      // "Fichas" = manipulados (os que têm receita); industrializado não é ficha incompleta.
      fichas: montados.filter((x) => x.kind === 'manipulado').length,
      fichasCompletas: montados.filter((x) => x.kind === 'manipulado' && x.completa).length,
      fichasProvisorias: montados.filter((x) => x.kind === 'manipulado' && x.provisoria).length,
      fichasReceitaEstimada: montados.filter((x) => x.kind === 'manipulado' && x.receitaEstimada).length,
      referenciasProvisorias: montados.filter((x) => !x.preparacao
        && ((!(x.salePrice > 0) && x.precoReferencias.direto) || (!(x.salePriceIfood > 0) && x.precoReferencias.ifood))).length,
      fichasIncompletas: montados.filter((x) => x.kind === 'manipulado' && !x.completa).length,
      itensComCusto: itens.filter((x) => x.cost > 0).length,
      itensComCustoEstimado: itens.filter((x) => x.custoEstimado).length,
      itensTotal: itens.length,
    },
  };
}

// Lista de ingredientes sem repetições e sem linhas vazias
function cleanIngredients(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const x of list) {
    const itemId = String(x.itemId || '');
    const subProductId = String(x.subProductId || x.sub_product_id || '');
    const chave = subProductId ? `sub:${subProductId}` : itemId ? `item:${itemId}` : '';
    if (!chave || seen.has(chave)) continue;
    seen.add(chave);
    const precoRaw = x.precoUnitario ?? x.preco ?? x.itemCost;
    const componentType = subProductId ? 'preparacao'
      : (x.componentType === 'embalagem' || x.perPortion || x.embalagem || x.porPorcao) ? 'embalagem' : 'receita';
    out.push({
      itemId: subProductId ? null : itemId,
      subProductId: subProductId || null,
      componentType,
      precoUnitario: subProductId || precoRaw === '' || precoRaw == null
        ? null : Number(String(precoRaw).replace(',', '.')),
      qtyNum: Number(x.qtyNum) || 0,
      qtyUnit: String(x.qtyUnit || '').trim(),
      quantity: String(x.quantity || '').trim().slice(0, 80),
      perPortion: componentType === 'embalagem',
    });
  }
  return out;
}

function cleanNumber(v, max = 999999) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) return null;
  return Math.round(n * 10000) / 10000;
}

// Rejeita ciclo de sub-receita: produto não pode entrar (direta ou
// indiretamente) na própria receita.
async function assertNoCycle(pool, companyId, productId, ingredients) {
  const subs = ingredients.filter((x) => x.subProductId).map((x) => x.subProductId);
  if (!subs.length) return;
  if (productId && subs.includes(productId)) {
    throw httpError(400, 'Ciclo de sub-receita: o produto não pode ser ingrediente dele mesmo');
  }
  const { rows } = await pool.query(
    `SELECT pi.product_id, pi.sub_product_id FROM product_ingredients pi
       JOIN products p ON p.id = pi.product_id
      WHERE p.company_id = $1 AND pi.sub_product_id IS NOT NULL`, [companyId]
  );
  const edges = new Map();
  for (const r of rows) {
    if (productId && r.product_id === productId) continue; // arestas novas substituem
    if (!edges.has(r.product_id)) edges.set(r.product_id, []);
    edges.get(r.product_id).push(r.sub_product_id);
  }
  if (productId) edges.set(productId, subs);
  const visit = (id, stack) => {
    if (stack.includes(id)) throw httpError(400, 'Ciclo de sub-receita detectado: preparação entra na própria receita');
    for (const next of edges.get(id) || []) visit(next, [...stack, id]);
  };
  for (const sub of subs) visit(sub, productId ? [productId] : []);
}

async function validateFicha(pool, companyId, body, productId = null, opts = {}) {
  const name = String(body.name || '').trim().slice(0, 120);
  const yieldText = String(body.yieldText || '').trim().slice(0, 80);
  const notes = String(body.notes || '').trim().slice(0, 500);
  // Receita completa (modo de preparo): só administrador escreve (a rota liga
  // opts.canEditRecipe com role 'admin'). Sem a permissão ou sem o campo no
  // corpo, fica null = "não mexe": na edição o valor salvo é preservado e na
  // criação nasce vazio. Campo enviado por não-admin é ignorado, sem erro.
  const recipeRaw = body.recipeText !== undefined ? body.recipeText : body.recipe_text;
  const recipeText = opts.canEditRecipe && recipeRaw !== undefined
    ? String(recipeRaw || '').slice(0, 20000) : null;
  if (!name) throw httpError(400, 'Informe o nome do produto');
  const ingredients = cleanIngredients(body.ingredients);
  if (!ingredients.length) throw httpError(400, 'Inclua pelo menos um ingrediente');
  const ids = ingredients.filter((i) => i.itemId).map((i) => i.itemId);
  const unitOf = new Map();
  const nameOf = new Map();
  if (ids.length) {
    const { rows } = await pool.query(
      'SELECT id, unit, name FROM items WHERE company_id = $1 AND active AND id = ANY($2::text[])',
      [companyId, ids]
    );
    if (rows.length !== ids.length) throw httpError(400, 'Há um ingrediente inválido ou desativado');
    for (const r of rows) unitOf.set(r.id, r.unit);
    for (const r of rows) nameOf.set(r.id, r.name);
  }
  const subIds = ingredients.filter((i) => i.subProductId).map((i) => i.subProductId);
  if (subIds.length) {
    const { rows } = await pool.query(
      'SELECT id, yield_unit, name FROM products WHERE company_id = $1 AND active AND id = ANY($2::text[])',
      [companyId, subIds]
    );
    if (rows.length !== subIds.length) throw httpError(400, 'Há uma preparação inválida ou desativada');
    for (const r of rows) unitOf.set(r.id, r.yield_unit);
    for (const r of rows) nameOf.set(r.id, r.name);
    await assertNoCycle(pool, companyId, productId, ingredients);
  }
  for (const x of ingredients) {
    if (x.precoUnitario != null && (!Number.isFinite(x.precoUnitario) || x.precoUnitario <= 0 || x.precoUnitario > 999999)) {
      throw httpError(400, 'Preço do ingrediente inválido (informe um valor maior que zero)');
    }
    if (x.qtyNum > 0 && !UNITS.includes(x.qtyUnit)) throw httpError(400, 'Escolha a unidade de cada ingrediente');
    if (x.qtyNum > 0 && !family(x.qtyUnit)) throw httpError(400, 'Unidade inválida');
    const alvo = x.subProductId || x.itemId;
    if (x.qtyNum > 0 && unitOf.get(alvo) && convertDensity(1, x.qtyUnit, unitOf.get(alvo), nameOf.get(alvo)) == null) {
      throw httpError(400, 'Unidade do ingrediente não combina com a unidade do item/preparação');
    }
  }
  const yieldQty = cleanNumber(body.yieldQty) ?? 0;
  const yieldUnit = UNITS.includes(body.yieldUnit) ? body.yieldUnit : '';
  const portionQty = cleanNumber(body.portionQty) ?? 0;
  const portionUnit = UNITS.includes(body.portionUnit) ? body.portionUnit : '';
  if (yieldQty > 0 && portionQty > 0 && !(convert(1, yieldUnit, portionUnit) != null)) {
    throw httpError(400, 'Rendimento e porção precisam ser da mesma família (ex.: litro e ml)');
  }
  const cmvTarget = cleanNumber(body.cmvTarget == null || body.cmvTarget === '' ? 30 : body.cmvTarget, 100);
  if (cmvTarget == null || cmvTarget <= 0) throw httpError(400, 'CMV alvo inválido (use um número entre 1 e 100)');
  const salePrice = cleanNumber(body.salePrice ?? 0) ?? 0;
  const salePriceIfood = cleanNumber(body.salePriceIfood ?? 0) ?? 0;
  const kindRaw = String(body.kind || body.productKind || body.tipo || 'manipulado').trim().toLowerCase();
  const kind = { manipulado: 'manipulado', industrializado: 'industrializado', revenda: 'industrializado',
    preparacao: 'preparacao', 'preparação': 'preparacao' }[kindRaw];
  if (!kind) throw httpError(400, 'Tipo de produto inválido (manipulado, industrializado ou preparação)');
  const marginTarget = cleanNumber(
    body.marginTarget == null || body.marginTarget === '' ? 40 : body.marginTarget, 99);
  if (marginTarget == null || marginTarget <= 0) throw httpError(400, 'Margem alvo inválida (use um número entre 1 e 99)');
  return {
    name, kind, marginTarget, yieldText, notes, ingredients, recipeText,
    yieldQty, yieldUnit, portionQty, portionUnit, cmvTarget,
    salePrice, salePriceIfood,
    recipeEstimated: !!(body.recipeEstimated ?? body.receitaEstimada ?? body.estimated),
  };
}

async function saveIngredients(client, productId, ingredients) {
  let order = 0;
  for (const x of ingredients) {
    const shown = x.qtyNum > 0 ? `${x.qtyNum} ${x.qtyUnit}` : x.quantity;
    await client.query(
      `INSERT INTO product_ingredients (id, product_id, item_id, sub_product_id, component_type, quantity, sort_order, qty_num, qty_unit, per_portion)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [newId(), productId, x.itemId, x.subProductId, x.componentType, shown, order++, x.qtyNum, x.qtyUnit, !!x.perPortion]
    );
  }
}

// Preço real lançado substitui a referência provisória do canal (histórico
// fica com superseded_at; market_observations não é tocado).
async function supersedeReferences(client, productId, { salePrice, salePriceIfood }) {
  if (Number(salePrice) > 0) {
    await client.query(
      `UPDATE product_price_references SET superseded_at = now()
        WHERE product_id = $1 AND channel = 'direto' AND superseded_at IS NULL`, [productId]
    );
  }
  if (Number(salePriceIfood) > 0) {
    await client.query(
      `UPDATE product_price_references SET superseded_at = now()
        WHERE product_id = $1 AND channel = 'ifood' AND superseded_at IS NULL`, [productId]
    );
  }
}

// Lança referência provisória de mercado. Fonte é obrigatória: sem fonte
// equivalente datada, nenhuma referência é criada.
async function setPriceReference(pool, companyId, productId, body) {
  const channel = String(body.channel || body.canal || '').toLowerCase();
  if (!['direto', 'ifood'].includes(channel)) throw httpError(400, 'Canal inválido (direto ou ifood)');
  const price = Number(String(body.price ?? body.preco ?? '').replace(',', '.'));
  if (!Number.isFinite(price) || price <= 0) throw httpError(400, 'Preço de referência inválido');
  const source = String(body.source || body.fonte || '').trim().slice(0, 500);
  if (!source) throw httpError(400, 'Informe a fonte datada da referência (sem fonte, nenhuma referência é criada)');
  const { rows: prod } = await pool.query(
    'SELECT id, name, sale_price, sale_price_ifood FROM products WHERE id = $1 AND company_id = $2 AND active',
    [productId, companyId]
  );
  if (!prod[0]) throw httpError(404, 'Produto não encontrado nesta empresa');
  const atual = channel === 'direto' ? Number(prod[0].sale_price) : Number(prod[0].sale_price_ifood);
  if (atual > 0) throw httpError(400, 'Este canal já tem preço nosso; referência provisória só entra onde o preço está vazio');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE product_price_references SET superseded_at = now()
        WHERE product_id = $1 AND channel = $2 AND superseded_at IS NULL`, [productId, channel]
    );
    const id = newId();
    await client.query(
      `INSERT INTO product_price_references
         (id, company_id, product_id, channel, price, source, note, sample_n, price_min, price_max, observed_on)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [id, companyId, productId, channel, Math.round(price * 100) / 100, source,
       String(body.note || body.nota || '').slice(0, 500),
       body.sampleN ?? body.n ?? null, body.priceMin ?? body.menor ?? null,
       body.priceMax ?? body.maior ?? null, body.observedOn || body.data || null]
    );
    await client.query('COMMIT');
    return { id, produto: prod[0].name, channel, price: Math.round(price * 100) / 100, source, rotulo: ROTULO_REFERENCIA };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally { client.release(); }
}

async function applyIngredientPrices(client, companyId, ingredients) {
  const alterados = [];
  for (const x of ingredients) {
    if (x.precoUnitario == null || !x.itemId) continue;
    const preco = Math.round(x.precoUnitario * 10000) / 10000;
    const { rows } = await client.query(
      `UPDATE items SET cost = $3::numeric, cost_updated_at = now(),
              cost_source = 'ajuste manual (ficha técnica)',
              market_cost = 0, market_cost_source = '', market_cost_updated_at = NULL
        WHERE id = $1 AND company_id = $2 AND active RETURNING name, unit`,
      [x.itemId, companyId, preco]
    );
    if (rows[0]) alterados.push({ nome: rows[0].name, unidade: rows[0].unit, preco });
  }
  return alterados;
}

// Cria a ficha (usado pela tela e pela integração do Muse)
async function createFicha(pool, companyId, body, opts = {}) {
  const v = await validateFicha(pool, companyId, body, null, opts);
  const id = newId();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO products (id, company_id, name, yield_text, notes, yield_qty, yield_unit, portion_qty, portion_unit, cmv_target, sale_price, sale_price_ifood, product_kind, margin_target, recipe_estimated, recipe_text)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [id, companyId, v.name, v.yieldText, v.notes, v.yieldQty, v.yieldUnit, v.portionQty, v.portionUnit, v.cmvTarget, v.salePrice, v.salePriceIfood, v.kind, v.marginTarget, v.recipeEstimated, v.recipeText ?? '']
    );
    await saveIngredients(client, id, v.ingredients);
    const precosAlterados = await applyIngredientPrices(client, companyId, v.ingredients);
    await client.query('COMMIT');
    return { id, name: v.name, precosAlterados };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Atualiza a ficha inteira (tela e integração)
async function updateFicha(pool, companyId, id, body, opts = {}) {
  const v = await validateFicha(pool, companyId, body, id, opts);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query(
      `UPDATE products SET name = $1, yield_text = $2, notes = $3, yield_qty = $4, yield_unit = $5,
              portion_qty = $6, portion_unit = $7, cmv_target = $8, sale_price = $9, sale_price_ifood = $12,
              product_kind = $13, margin_target = $14, recipe_estimated = $15,
              recipe_text = COALESCE($16, recipe_text)
        WHERE id = $10 AND company_id = $11`,
      [v.name, v.yieldText, v.notes, v.yieldQty, v.yieldUnit, v.portionQty, v.portionUnit, v.cmvTarget, v.salePrice, id, companyId, v.salePriceIfood, v.kind, v.marginTarget, v.recipeEstimated, v.recipeText]
    );
    if (!rowCount) throw httpError(404, 'Ficha não encontrada');
    await client.query('DELETE FROM product_ingredients WHERE product_id = $1', [id]);
    await saveIngredients(client, id, v.ingredients);
    await supersedeReferences(client, id, v);
    const precosAlterados = await applyIngredientPrices(client, companyId, v.ingredients);
    await client.query('COMMIT');
    return { id, name: v.name, precosAlterados };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Abastecer ditando: mescla ingredientes novos/alterados na ficha, sem apagar os demais.
// Campos não informados (rendimento, porção, preço...) mantêm o valor atual.
async function mergeFichaIngredients(pool, companyId, id, body) {
  const { rows } = await pool.query('SELECT * FROM products WHERE id = $1 AND company_id = $2 AND active', [id, companyId]);
  if (!rows[0]) throw httpError(404, 'Ficha não encontrada');
  const atual = rows[0];
  const { rows: ings } = await pool.query(
    'SELECT item_id, sub_product_id, component_type, quantity, qty_num, qty_unit, per_portion FROM product_ingredients WHERE product_id = $1 ORDER BY sort_order', [id]
  );
  const chaveDe = (r) => (r.sub_product_id ? `sub:${r.sub_product_id}` : `item:${r.item_id}`);
  const byItem = new Map(ings.map((r) => [chaveDe(r), {
    itemId: r.item_id, subProductId: r.sub_product_id, componentType: r.component_type,
    qtyNum: Number(r.qty_num || 0), qtyUnit: r.qty_unit, quantity: r.quantity, perPortion: !!r.per_portion,
  }]));
  for (const x of cleanIngredients(body.ingredients)) {
    byItem.set(x.subProductId ? `sub:${x.subProductId}` : `item:${x.itemId}`, x);
  }
  for (const itemId of body.removeItemIds || []) byItem.delete(`item:${itemId}`);
  return updateFicha(pool, companyId, id, {
    name: body.name ?? atual.name,
    yieldText: body.yieldText ?? atual.yield_text,
    notes: body.notes ?? atual.notes,
    yieldQty: body.yieldQty ?? Number(atual.yield_qty || 0),
    yieldUnit: body.yieldUnit ?? atual.yield_unit,
    portionQty: body.portionQty ?? Number(atual.portion_qty || 0),
    portionUnit: body.portionUnit ?? atual.portion_unit,
    cmvTarget: body.cmvTarget ?? Number(atual.cmv_target || 30),
    kind: body.kind ?? body.productKind ?? body.tipo ?? atual.product_kind ?? 'manipulado',
    marginTarget: body.marginTarget ?? Number(atual.margin_target || 40),
    salePrice: body.salePrice ?? Number(atual.sale_price || 0),
    salePriceIfood: body.salePriceIfood ?? Number(atual.sale_price_ifood || 0),
    recipeEstimated: body.recipeEstimated ?? body.receitaEstimada ?? !!atual.recipe_estimated,
    ingredients: [...byItem.values()],
  });
}

// Desconto total do iFood (%) da empresa; confirmado=false significa hipótese
async function setIfoodDiscount(pool, companyId, pct, confirmed) {
  const n = Number(pct);
  if (!Number.isFinite(n) || n < 0 || n > 90) throw httpError(400, 'Desconto do iFood inválido (0 a 90%)');
  await pool.query(
    'UPDATE companies SET ifood_discount_pct = $2, ifood_discount_confirmed = $3 WHERE id = $1',
    [companyId, Math.round(n * 100) / 100, !!confirmed]
  );
  return { ifoodDescontoPct: Math.round(n * 100) / 100, ifoodDescontoConfirmado: !!confirmed };
}


// ---- Abastecer ficha guiado: os 5 pratos principais ----
// Yakisoba Tradicional, Sobá Tradicional, caldo 500 ml, caldo 1 L e
// dobradinha. A tela guiada mostra o que falta em cada um (quantidade,
// rendimento, porção, preço WhatsApp, custo de embalagem) e salva sem
// inventar número; CMV acima da meta vira alerta na Resultado e preços.
const PRINCIPAIS = [
  { chave: 'yakisoba', rotulo: 'Yakisoba Tradicional', nomes: ['yakisoba tradicional carne e frango', 'yakisoba tradicional'] },
  { chave: 'soba', rotulo: 'Sobá Tradicional', nomes: ['soba tradicional'] },
  { chave: 'caldo500', rotulo: 'Caldo 500 ml', nomes: ['nossos caldos (sabor a escolha)'] },
  { chave: 'caldo1l', rotulo: 'Caldo 1 L', nomes: ['nossos caldos 1 l (sabor a escolha)'] },
  { chave: 'dobradinha', rotulo: 'Dobradinha', nomes: ['dobradinha'] },
];
const normNome = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/\s+/g, ' ').trim();

function alertaCmv(p) {
  const alertas = [];
  for (const [canal, rotulo] of [['whatsapp', 'WhatsApp'], ['ifood', 'iFood']]) {
    const c = p.canais && p.canais[canal];
    if (c && c.cmvPct != null && c.cmvPct > (p.cmvTarget || 30)) {
      alertas.push({
        canal, rotulo, cmvPct: c.cmvPct, meta: p.cmvTarget || 30,
        texto: `CMV ${rotulo} ${String(c.cmvPct).replace('.', ',')}% acima da meta de ${p.cmvTarget || 30}%`,
      });
    }
  }
  return alertas;
}

async function loadGuiado(pool, companyId, opts = {}) {
  const data = await loadFichas(pool, companyId, opts);
  const principais = PRINCIPAIS.map((def) => {
    const ficha = data.products.find((x) => def.nomes.includes(normNome(x.name))) || null;
    return {
      chave: def.chave, rotulo: def.rotulo,
      ficha: ficha ? { ...ficha, alertasCmv: alertaCmv(ficha) } : null,
      faltaFicha: !ficha,
    };
  });
  // As embalagens usadas nas fichas (por porção), com custo atual ou falta.
  const { rows: embs } = await pool.query(
    `SELECT DISTINCT i.id, i.name, i.unit, i.cost, i.market_cost, i.cost_source, i.stock_qty
       FROM product_ingredients pi
       JOIN products p ON p.id = pi.product_id
       JOIN items i ON i.id = pi.item_id
      WHERE p.company_id = $1 AND p.active AND pi.per_portion AND i.active
      ORDER BY i.name`,
    [companyId]
  );
  const embalagens = embs.map((i) => ({
    itemId: i.id, nome: i.name, unidade: i.unit,
    custo: Number(i.cost || 0) > 0 ? Number(i.cost) : Number(i.market_cost || 0),
    custoReal: Number(i.cost || 0),
    custoEstimado: !(Number(i.cost) > 0) && Number(i.market_cost) > 0,
    semCusto: !(Number(i.cost) > 0) && !(Number(i.market_cost) > 0),
    custoOrigem: i.cost_source || '',
    estoque: Number(i.stock_qty || 0),
  }));
  return {
    principais,
    embalagens,
    resumo: {
      principaisComFicha: principais.filter((x) => x.ficha).length,
      principaisCompletos: principais.filter((x) => x.ficha && x.ficha.completa).length,
      embalagensTotal: embalagens.length,
      embalagensSemCusto: embalagens.filter((x) => x.semCusto).length,
      alertasCmv: principais.reduce((n, x) => n + (x.ficha ? x.ficha.alertasCmv.length : 0), 0),
    },
    painelCmv: data.painelCmv,
    units: data.units,
    items: data.items,
  };
}

// Custo unitário de uma embalagem informado pela administração (quando a
// compra ainda não foi registrada em unidades). Fica marcado como ajuste
// manual; a compra real registrada depois substitui pelo preço pago.
async function setItemPreco(pool, companyId, itemId, custoRaw, origem = 'ajuste manual (ficha técnica)') {
  const custo = Number(String(custoRaw ?? '').replace(',', '.'));
  if (!Number.isFinite(custo) || custo < 0) throw httpError(400, 'Custo da embalagem inválido');
  const { rows } = await pool.query(
    `UPDATE items SET cost = $3::numeric,
            cost_updated_at = CASE WHEN $3::numeric > 0 THEN now() ELSE cost_updated_at END,
            cost_source = CASE WHEN $3::numeric > 0 THEN $4 ELSE cost_source END,
            market_cost = CASE WHEN $3::numeric > 0 THEN 0 ELSE market_cost END,
            market_cost_source = CASE WHEN $3::numeric > 0 THEN '' ELSE market_cost_source END,
            market_cost_updated_at = CASE WHEN $3::numeric > 0 THEN NULL ELSE market_cost_updated_at END
      WHERE id = $1 AND company_id = $2 AND active RETURNING id, name, unit, cost`,
    [itemId, companyId, Math.round(custo * 10000) / 10000, origem]
  );
  if (!rows[0]) throw httpError(404, 'Item não encontrado');
  return { itemId: rows[0].id, nome: rows[0].name, unidade: rows[0].unit, custo: Number(rows[0].cost), preco: Number(rows[0].cost) };
}
const setEmbalagemCusto = (pool, companyId, itemId, custoRaw) =>
  setItemPreco(pool, companyId, itemId, custoRaw, 'ajuste manual (embalagem)');

function registerFichaRoutes(app, { pool, auth, requireRole, requirePerm, requireCompany, audit }) {
  // Fichas e preços: quem tem a permissão de preços
  const manager = requirePerm('precos');
  // "Mandar produzir" cria tarefa para a produção: permissão de tarefas
  const tarefas = requirePerm('tarefas');

  app.get('/api/fichas', auth, async (req, res) => {
    requireCompany(req);
    // Receita completa (modo de preparo) só trafega para administrador
    const data = await loadFichas(pool, req.user.companyId, { includeRecipeText: req.user.role === 'admin' });
    // Preços (custo, CMV, preço de venda) só para quem tem a permissão de preços
    if (hasPerm(req.user, 'precos')) return res.json(data);
    res.json({
      today: data.today,
      units: data.units,
      // Mercado de concorrentes também é preço: sem permissão, não vaza.
      products: data.products.map(({ economics, salePrice, salePriceIfood, canais, cmvTarget, ingredients, faltas, completa, mercado, mercadoConcorrentes, marginTarget, precoReferencias, custoPorUnidadeRendimento, ...p }) => ({
        ...p,
        faltas: (faltas || []).filter((f) => !f.includes('sem custo') && !f.includes('preço de venda')),
        ingredients: ingredients.map(({ itemCost, cost, semCusto, custoReal, custoMercado, custoEstimado, custoTipo, mercadoFonte, mercadoAtualizadoEm, custoAtualizadoEm, custoOrigem, ultimaCompra, preparacaoFaltas, ...x }) => x),
      })),
      items: data.items.map(({ cost, preco, custoReal, custoMercado, custoEstimado, semCusto, custoOrigem, custoAtualizadoEm, mercadoFonte, ultimaCompra, ...i }) => i),
    });
  });

  // Piloto sobá: resultado agrupado por tamanho (Grande/Médio/Pequeno,
  // Família e tamanho a confirmar quando existirem), cada sabor com custo,
  // atual, ideal e CMV próprios e o mercado iFood da variação.
  app.get('/api/fichas/soba', auth, manager, async (req, res) => {
    requireCompany(req);
    const data = await loadFichas(pool, req.user.companyId);
    const byId = new Map(data.products.map((p) => [p.id, p]));
    res.json({
      total: data.sobaPiloto.total,
      sabores: data.sobaPiloto.sabores,
      bonus: data.sobaPiloto.bonus || [],
      grupos: data.sobaPiloto.grupos.map((g) => ({
        chave: g.chave, rotulo: g.rotulo,
        linhas: g.linhas.map((l) => {
          const p = byId.get(l.productId);
          return {
            ...l,
            custo: p.economics ? p.economics.costPerPortion : null,
            completa: p.completa, faltas: p.faltas, temEstimativa: p.temEstimativa,
            direto: p.canais.whatsapp,
            ifood: p.canais.ifood,
            mercado: p.mercadoConcorrentes,
          };
        }),
      })),
      painelCmv: data.painelCmv,
    });
  });

  // Painel de CMV: desconto total do iFood (hipótese até confirmar)
  app.put('/api/admin/fichas/config', auth, manager, async (req, res) => {
    requireCompany(req);
    const r = await setIfoodDiscount(pool, req.user.companyId,
      req.body.ifoodDescontoPct ?? req.body.descontoIfoodPct ?? req.body.pct,
      req.body.confirmado ?? req.body.ifoodDescontoConfirmado);
    await audit(req.user, 'cmv_config', `desconto iFood ${r.ifoodDescontoPct}%${r.ifoodDescontoConfirmado ? ' (confirmado)' : ' (hipótese)'}`);
    res.json({ ok: true, ...r });
  });

  // Abastecer guiado dos 5 pratos principais + custo das embalagens
  app.get('/api/fichas/guiado', auth, manager, async (req, res) => {
    requireCompany(req);
    res.json(await loadGuiado(pool, req.user.companyId, { includeRecipeText: req.user.role === 'admin' }));
  });

  app.put('/api/admin/fichas/embalagens/:itemId/custo', auth, manager, async (req, res) => {
    requireCompany(req);
    const r = await setEmbalagemCusto(pool, req.user.companyId, req.params.itemId,
      req.body.custo ?? req.body.custoUnitario ?? req.body.cost);
    await audit(req.user, 'embalagem_custo', `${r.nome}: custo R$ ${r.custo.toFixed(4)}/${r.unidade}`);
    res.json({ ok: true, embalagem: r });
  });

  // Preço lançado de um ingrediente, editável direto (mesmo campo da ficha)
  app.put('/api/admin/fichas/itens/:itemId/preco', auth, manager, async (req, res) => {
    requireCompany(req);
    const r = await setItemPreco(pool, req.user.companyId, req.params.itemId,
      req.body.preco ?? req.body.precoUnitario ?? req.body.custo ?? req.body.cost);
    await audit(req.user, 'item_preco_ficha', `${r.nome}: preço R$ ${r.preco.toFixed(4)}/${r.unidade}`);
    res.json({ ok: true, item: r });
  });

  // Salvar o abastecimento guiado de uma ficha: mescla quantidades,
  // rendimento, porção e preços sem apagar o resto da ficha.
  app.put('/api/admin/fichas/:id/guiado', auth, manager, async (req, res) => {
    requireCompany(req);
    const b = req.body || {};
    const { name, precosAlterados } = await mergeFichaIngredients(pool, req.user.companyId, req.params.id, {
      ingredients: b.ingredients,
      yieldQty: b.yieldQty, yieldUnit: b.yieldUnit,
      portionQty: b.portionQty, portionUnit: b.portionUnit,
      salePrice: b.salePrice, salePriceIfood: b.salePriceIfood,
      cmvTarget: b.cmvTarget,
    });
    await audit(req.user, 'ficha_guiado', name + (precosAlterados?.length ? ` · preço editado: ${precosAlterados.map((x) => `${x.nome} R$ ${x.preco}/${x.unidade}`).join(', ')}` : ''));
    res.json({ ok: true, guiado: await loadGuiado(pool, req.user.companyId, { includeRecipeText: req.user.role === 'admin' }) });
  });

  app.post('/api/admin/fichas/:id/preco-referencia', auth, manager, async (req, res) => {
    requireCompany(req);
    const r = await setPriceReference(pool, req.user.companyId, req.params.id, req.body || {});
    await audit(req.user, 'preco_referencia_provisorio',
      `${r.produto} ${r.channel}: R$ ${r.price.toFixed(2)} (${r.rotulo}) · ${r.source}`);
    res.status(201).json({ ok: true, referencia: r });
  });

  app.post('/api/admin/fichas', auth, manager, async (req, res) => {
    requireCompany(req);
    const { id, name, precosAlterados } = await createFicha(pool, req.user.companyId, req.body, { canEditRecipe: req.user.role === 'admin' });
    await audit(req.user, 'ficha_criada', name + (precosAlterados?.length ? ` · preço editado: ${precosAlterados.map((x) => `${x.nome} R$ ${x.preco}/${x.unidade}`).join(', ')}` : ''));
    res.status(201).json({ id });
  });

  app.put('/api/admin/fichas/:id', auth, manager, async (req, res) => {
    requireCompany(req);
    const { name, precosAlterados } = await updateFicha(pool, req.user.companyId, req.params.id, req.body, { canEditRecipe: req.user.role === 'admin' });
    await audit(req.user, 'ficha_editada', name + (precosAlterados?.length ? ` · preço editado: ${precosAlterados.map((x) => `${x.nome} R$ ${x.preco}/${x.unidade}`).join(', ')}` : ''));
    res.json({ ok: true });
  });

  app.delete('/api/admin/fichas/:id', auth, manager, async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query('SELECT name FROM products WHERE id = $1 AND company_id = $2', [
      req.params.id,
      req.user.companyId,
    ]);
    if (!rows[0]) throw httpError(404, 'Ficha não encontrada');
    await pool.query('DELETE FROM products WHERE id = $1 AND company_id = $2', [req.params.id, req.user.companyId]);
    await audit(req.user, 'ficha_excluida', rows[0].name);
    res.json({ ok: true });
  });

  // "Mandar produzir": cria uma tarefa de hoje para o setor de Produção, com a lista de ingredientes
  app.post('/api/fichas/:id/produzir', auth, tarefas, async (req, res) => {
    requireCompany(req);
    const { rows: prod } = await pool.query('SELECT * FROM products WHERE id = $1 AND company_id = $2', [
      req.params.id,
      req.user.companyId,
    ]);
    if (!prod[0]) throw httpError(404, 'Ficha não encontrada');
    if (prod[0].product_kind === 'industrializado') {
      throw httpError(400, 'Produto industrializado é comprado pronto: não vai para a produção');
    }
    const { rows: ings } = await pool.query(
      `SELECT pi.quantity, pi.qty_num, pi.qty_unit, COALESCE(i.name, sp.name) AS name
         FROM product_ingredients pi
         LEFT JOIN items i ON i.id = pi.item_id
         LEFT JOIN products sp ON sp.id = pi.sub_product_id
        WHERE pi.product_id = $1 ORDER BY pi.sort_order`,
      [req.params.id]
    );
    const details = [
      prod[0].yield_text ? `Rendimento: ${prod[0].yield_text}` : '',
      'Ingredientes:',
      ...ings.map((r) => `- ${r.name}${r.quantity ? `: ${r.quantity}` : ''}`),
    ]
      .filter(Boolean)
      .join('\n');
    const title = `Produzir: ${prod[0].name}`;
    const { rows } = await pool.query(
      `INSERT INTO tasks (id, company_id, title, details, sector, start_date, recurrence, urgent)
       VALUES ($1,$2,$3,$4,'producao',$5,'none',$6) RETURNING id`,
      [newId(), req.user.companyId, title.slice(0, 150), details.slice(0, 500), todayISO(), !!req.body.urgent]
    );
    await audit(req.user, 'ficha_produzir', prod[0].name);
    res.status(201).json({ taskId: rows[0].id });
  });
}

module.exports = { registerFichaRoutes, loadFichas, loadGuiado, setEmbalagemCusto, setItemPreco, applyIngredientPrices, alertaCmv, PRINCIPAIS, createFicha, updateFicha, mergeFichaIngredients, validateFicha, setIfoodDiscount, setPriceReference, assertNoCycle, convertDensity, ROTULO_REFERENCIA };
