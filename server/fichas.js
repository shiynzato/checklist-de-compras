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

async function loadFichas(pool, companyId) {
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
    `SELECT pi.product_id, pi.item_id, pi.quantity, pi.qty_num, pi.qty_unit, pi.per_portion,
            i.name, i.sector, i.minimum, i.unit AS item_unit, i.cost AS item_cost,
            i.cost_updated_at, i.cost_source, i.market_cost, i.market_cost_source, i.market_cost_updated_at,
            c.status, c.bought, c.confirmed_at,
            lp.bought_on AS last_bought_on, lp.supplier AS last_supplier,
            lp.unit_price AS last_unit_price, lp.quantity AS last_qty, lp.unit AS last_unit
       FROM product_ingredients pi
       JOIN products p ON p.id = pi.product_id
       JOIN items i ON i.id = pi.item_id
       LEFT JOIN checks c ON c.item_id = i.id AND c.check_date = $2
       LEFT JOIN LATERAL (
         SELECT bought_on, supplier, unit_price, quantity, unit FROM price_history
          WHERE item_id = i.id ORDER BY bought_on DESC, created_at DESC LIMIT 1
       ) lp ON TRUE
      WHERE p.company_id = $1
      ORDER BY pi.sort_order, i.name`,
    [companyId, today]
  );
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

  const montados = products.map((p) => {
      const mine = ings.filter((r) => r.product_id === p.id);
      const ingredients = mine.map((r) => {
        const qtyNum = Number(r.qty_num || 0);
        // Custo efetivo: compra real manda; sem compra, preço médio de mercado (estimativa marcada)
        const custoReal = Number(r.item_cost || 0);
        const custoMercado = Number(r.market_cost || 0);
        const itemCost = custoReal > 0 ? custoReal : custoMercado;
        const cost = qtyNum > 0 ? ingredientCost(qtyNum, r.qty_unit, itemCost, r.item_unit) : null;
        return {
          itemId: r.item_id,
          name: r.name,
          // Embalagem por porção: entra no custo de cada pote, fora da receita
          perPortion: !!r.per_portion,
          embalagem: !!r.per_portion,
          sector: r.sector,
          minimum: r.minimum,
          quantity: qtyNum > 0 ? `${qtyNum} ${r.qty_unit}` : r.quantity,
          qtyNum,
          qtyUnit: r.qty_unit,
          itemUnit: r.item_unit,
          itemCost,
          cost: money(cost),
          status: ingredientStatus(r),
          // Abastecimento pela compra: o que falta e de onde veio o custo atual
          semQuantidade: !(qtyNum > 0),
          semCusto: !(itemCost > 0),
          custoReal, custoMercado,
          custoEstimado: !(custoReal > 0) && custoMercado > 0,
          custoTipo: custoReal > 0 ? (String(r.cost_source || '').startsWith('compra') ? 'compra' : 'manual')
            : custoMercado > 0 ? 'mercado' : 'sem_custo',
          mercadoFonte: r.market_cost_source || '',
          mercadoAtualizadoEm: r.market_cost_updated_at || null,
          unidadeIncompativel: qtyNum > 0 && cost == null,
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
      // Receita rende várias porções; embalagem é por porção (1 pote, 1 tampa,
      // 1 sacola...). Custo por pote = receita/porções + embalagem da porção.
      const receita = ingredients.filter((x) => !x.perPortion);
      const embalagens = ingredients.filter((x) => x.perPortion);
      // Manipulado (cozinha faz, com receita) x Industrializado (comprado
      // pronto, sem fabricação: só compra/revenda) x Preparação (componente).
      const kind = ['manipulado', 'industrializado', 'preparacao'].includes(p.product_kind)
        ? p.product_kind : 'manipulado';
      const industrializado = kind === 'industrializado';
      const preparacao = kind === 'preparacao';
      const marginTarget = Number(p.margin_target) > 0 && Number(p.margin_target) < 100
        ? Number(p.margin_target) : 40;
      const custoEmbalagemPorPorcao = embalagens.length
        && embalagens.every((x) => x.cost != null && !x.semCusto)
        ? Math.round(embalagens.reduce((sum, x) => sum + x.cost, 0) * 100) / 100
        : null;
      const econReceita = productEconomics(
        {
          yieldQty: Number(p.yield_qty || 0),
          yieldUnit: p.yield_unit,
          portionQty: Number(p.portion_qty || 0),
          portionUnit: p.portion_unit,
          cmvTarget: Number(p.cmv_target || 30),
          salePrice: Number(p.sale_price || 0),
        },
        receita.map((x) => x.cost)
      );
      const econ = { ...econReceita, custoEmbalagemPorPorcao, embalagemPorPorcao: custoEmbalagemPorPorcao };
      // O que falta abastecer nesta ficha (sem inventar dado: só sinaliza)
      const faltas = [];
      for (const x of ingredients) {
        if (x.semQuantidade) faltas.push(x.perPortion
          ? `embalagem sem quantidade por porção: ${x.name}`
          : industrializado ? `sem quantidade de compra: ${x.name}`
          : `ingrediente sem quantidade: ${x.name}`);
        if (x.semCusto) faltas.push(x.perPortion
          ? `embalagem sem custo (sem compra registrada): ${x.name}`
          : industrializado ? `sem preço de compra: ${x.name}`
          : `ingrediente sem custo (sem compra nem preço de mercado): ${x.name}`);
        if (x.unidadeIncompativel) faltas.push(`unidade incompatível: ${x.name} (${x.qtyUnit} x ${x.itemUnit})`);
      }
      if (industrializado && !receita.length) faltas.push('sem preço de compra: nenhum item de compra vinculado');
      // Industrializado não tem rendimento/porção de receita; preparação não
      // tem preço de venda. Só o manipulado cobra os quatro.
      if (!industrializado && !(Number(p.yield_qty) > 0)) faltas.push('sem rendimento da receita');
      if (!industrializado && !(Number(p.portion_qty) > 0)) faltas.push('sem porção (pote)');
      if (!preparacao && !(Number(p.sale_price) > 0)) faltas.push('sem preço de venda WhatsApp');
      if (!preparacao && !(Number(p.sale_price_ifood) > 0)) faltas.push('sem preço de venda iFood');
      // Custo confiável p/ CMV e preço ideal: todo ingrediente com quantidade e custo
      // (real ou estimativa marcada), rendimento e porção. Faltando qualquer um, o custo
      // total é só parcial conhecido e CMV/ideal ficam vazios — nada de número inventado.
      // Preço de venda faltando NÃO bloqueia: o preço ideal aparece para cadastrar.
      const componentesOk = ingredients.length > 0
        && ingredients.every((x) => !x.semQuantidade && !x.semCusto && !x.unidadeIncompativel && x.cost != null)
        && (embalagens.length === 0 || custoEmbalagemPorPorcao != null);
      // Industrializado: custo da unidade = preço de compra do item pronto
      // (+ embalagem de expedição, ex.: sacolinha). Sem rendimento/porção.
      const custoCompra = receita.length
        && receita.every((x) => x.cost != null && !x.semCusto && !x.semQuantidade && !x.unidadeIncompativel)
        ? Math.round(receita.reduce((sum, x) => sum + x.cost, 0) * 100) / 100 : null;
      const custoConfiavel = industrializado
        ? componentesOk && receita.length > 0 && custoCompra != null
        : componentesOk && Number(p.yield_qty) > 0 && Number(p.portion_qty) > 0
          && econ.costPerPortion != null;
      // Custo final por pote/unidade já com a embalagem; CMV/ideal/margem recalculam dele
      const custoFinalPorPorcao = !custoConfiavel ? null
        : industrializado
          ? Math.round((custoCompra + (custoEmbalagemPorPorcao || 0)) * 100) / 100
          : Math.round((econ.costPerPortion + (custoEmbalagemPorPorcao || 0)) * 100) / 100;
      // Meta de custo equivalente: manipulado usa o CMV alvo; industrializado
      // usa a margem alvo sobre o líquido (custo alvo = 100 − margem alvo).
      const metaCusto = industrializado ? 100 - marginTarget : Number(p.cmv_target || 30);
      const economics = custoConfiavel
        ? {
          ...econ, custoCompleto: true, costPerPortion: custoFinalPorPorcao,
          // Industrializado: "total" é o preço de compra da unidade pronta,
          // nunca custo de receita; sem compra, fica null (nunca R$ 0,00).
          total: industrializado ? custoCompra : econ.total,
          custoCompra: industrializado ? custoCompra : null,
          custoReceitaPorPorcao: industrializado ? null : econ.costPerPortion,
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
          marginTarget: industrializado ? marginTarget : null,
          precoIdeal: null, cmvNow: null, marginNow: null, marginPctNow: null,
          status: industrializado ? 'sem preço de compra' : 'incompleta',
        };
      return {
        id: p.id,
        name: p.name,
        kind,
        productKind: kind,
        tipo: kind,
        industrializado,
        preparacao,
        marginTarget: industrializado ? marginTarget : null,
        completa: faltas.length === 0,
        faltas,
        temEstimativa: ingredients.some((x) => x.custoEstimado),
        ingredientesEstimados: ingredients.filter((x) => x.custoEstimado).map((x) => x.name),
        yieldText: p.yield_text,
        notes: p.notes,
        yieldQty: Number(p.yield_qty || 0),
        yieldUnit: p.yield_unit,
        portionQty: Number(p.portion_qty || 0),
        portionUnit: p.portion_unit,
        cmvTarget: Number(p.cmv_target || 30),
        salePrice: Number(p.sale_price || 0), // preço WhatsApp (venda direta)
        salePriceIfood: Number(p.sale_price_ifood || 0),
        mercado: {
          ifood: Number(p.market_price_ifood || 0) || null,
          direto: Number(p.market_price_direto || 0) || null,
          fonte: p.market_price_source || '',
          amostra: p.market_price_sample || '',
          atualizadoEm: p.market_price_updated_at || null,
        },
        economics,
        custoConfiavel,
        // Resultado por canal: sem custo confiável não ganha CMV/ideal/margem inventados.
        // Compra nova de insumo muda items.cost e esta conta sai recalculada na próxima
        // leitura, para todas as fichas que usam o insumo, sem clique de confirmação.
        canais: {
          whatsapp: channelEconomics({
            costPerPortion: custoFinalPorPorcao,
            price: Number(p.sale_price || 0), discountPct: 0, cmvTarget: metaCusto,
          }),
          ifood: {
            ...channelEconomics({
              costPerPortion: custoFinalPorPorcao,
              price: Number(p.sale_price_ifood || 0), discountPct: ifoodDescontoPct, cmvTarget: metaCusto,
            }),
            descontoConfirmado: ifoodDescontoConfirmado,
          },
        },
        ingredients,
      };
  });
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
    sobaPiloto.bonus = bonusRows.map((b) => ({
      nome: b.name, preco: Number(b.price), precoDefinidoZero: Number(b.price) === 0,
      quantidades: { P: Number(b.qty_p), M: Number(b.qty_m), G: Number(b.qty_g), unidade: b.qty_unit },
      ingrediente: b.ingredient_name, notas: b.notes,
      custoAdicional: null,
      pendencia: 'custo adicional do omelete a confirmar na preparação Omelete do Sobá',
    }));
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
    if (!itemId || seen.has(itemId)) continue;
    seen.add(itemId);
    const precoRaw = x.precoUnitario ?? x.preco ?? x.itemCost;
    out.push({
      itemId,
      // Preço editado na ficha (por unidade do item). Ausente/vazio = não mexer
      // no preço lançado pelas compras; só vem quando Elvis digita um valor.
      precoUnitario: precoRaw === '' || precoRaw == null ? null : Number(String(precoRaw).replace(',', '.')),
      qtyNum: Number(x.qtyNum) || 0,
      qtyUnit: String(x.qtyUnit || '').trim(),
      quantity: String(x.quantity || '').trim().slice(0, 80),
      perPortion: !!(x.perPortion || x.embalagem || x.porPorcao),
    });
  }
  return out;
}

function cleanNumber(v, max = 999999) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) return null;
  return Math.round(n * 10000) / 10000;
}

async function validateFicha(pool, companyId, body) {
  const name = String(body.name || '').trim().slice(0, 120);
  const yieldText = String(body.yieldText || '').trim().slice(0, 80);
  const notes = String(body.notes || '').trim().slice(0, 500);
  if (!name) throw httpError(400, 'Informe o nome do produto');
  const ingredients = cleanIngredients(body.ingredients);
  if (!ingredients.length) throw httpError(400, 'Inclua pelo menos um ingrediente');
  const ids = ingredients.map((i) => i.itemId);
  const { rows } = await pool.query(
    'SELECT id, unit FROM items WHERE company_id = $1 AND active AND id = ANY($2::text[])',
    [companyId, ids]
  );
  if (rows.length !== ids.length) throw httpError(400, 'Há um ingrediente inválido ou desativado');
  const unitOf = new Map(rows.map((r) => [r.id, r.unit]));
  for (const x of ingredients) {
    if (x.precoUnitario != null && (!Number.isFinite(x.precoUnitario) || x.precoUnitario <= 0 || x.precoUnitario > 999999)) {
      throw httpError(400, 'Preço do ingrediente inválido (informe um valor maior que zero)');
    }
    if (x.qtyNum > 0 && !UNITS.includes(x.qtyUnit)) throw httpError(400, 'Escolha a unidade de cada ingrediente');
    if (x.qtyNum > 0 && !family(x.qtyUnit)) throw httpError(400, 'Unidade inválida');
    if (x.qtyNum > 0 && convert(1, x.qtyUnit, unitOf.get(x.itemId)) == null) {
      throw httpError(400, 'Unidade do ingrediente não combina com a unidade do item (ex.: kg com litro)');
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
  // Classificação explícita e editável; ausência = manipulado (comportamento antigo)
  const kindRaw = String(body.kind || body.productKind || body.tipo || 'manipulado').trim().toLowerCase();
  const kind = { manipulado: 'manipulado', industrializado: 'industrializado', revenda: 'industrializado',
    preparacao: 'preparacao', 'preparação': 'preparacao' }[kindRaw];
  if (!kind) throw httpError(400, 'Tipo de produto inválido (manipulado, industrializado ou preparação)');
  const marginTarget = cleanNumber(
    body.marginTarget == null || body.marginTarget === '' ? 40 : body.marginTarget, 99);
  if (marginTarget == null || marginTarget <= 0) throw httpError(400, 'Margem alvo inválida (use um número entre 1 e 99)');
  return {
    name,
    kind,
    marginTarget,
    yieldText,
    notes,
    ingredients,
    yieldQty,
    yieldUnit,
    portionQty,
    portionUnit,
    cmvTarget,
    salePrice,
    salePriceIfood,
  };
}

async function saveIngredients(client, productId, ingredients) {
  let order = 0;
  for (const x of ingredients) {
    const shown = x.qtyNum > 0 ? `${x.qtyNum} ${x.qtyUnit}` : x.quantity;
    await client.query(
      `INSERT INTO product_ingredients (id, product_id, item_id, quantity, sort_order, qty_num, qty_unit, per_portion)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [newId(), productId, x.itemId, shown, order++, x.qtyNum, x.qtyUnit, !!x.perPortion]
    );
  }
}

// Preço digitado na ficha vira o preço lançado do item (ajuste manual marcado),
// valendo para todas as fichas que usam o ingrediente. Compra real registrada
// depois substitui pelo preço pago. Sem preço digitado, nada muda.
async function applyIngredientPrices(client, companyId, ingredients) {
  const alterados = [];
  for (const x of ingredients) {
    if (x.precoUnitario == null) continue;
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
async function createFicha(pool, companyId, body) {
  const v = await validateFicha(pool, companyId, body);
  const id = newId();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO products (id, company_id, name, yield_text, notes, yield_qty, yield_unit, portion_qty, portion_unit, cmv_target, sale_price, sale_price_ifood, product_kind, margin_target)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [id, companyId, v.name, v.yieldText, v.notes, v.yieldQty, v.yieldUnit, v.portionQty, v.portionUnit, v.cmvTarget, v.salePrice, v.salePriceIfood, v.kind, v.marginTarget]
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
async function updateFicha(pool, companyId, id, body) {
  const v = await validateFicha(pool, companyId, body);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query(
      `UPDATE products SET name = $1, yield_text = $2, notes = $3, yield_qty = $4, yield_unit = $5,
              portion_qty = $6, portion_unit = $7, cmv_target = $8, sale_price = $9, sale_price_ifood = $12,
              product_kind = $13, margin_target = $14
        WHERE id = $10 AND company_id = $11`,
      [v.name, v.yieldText, v.notes, v.yieldQty, v.yieldUnit, v.portionQty, v.portionUnit, v.cmvTarget, v.salePrice, id, companyId, v.salePriceIfood, v.kind, v.marginTarget]
    );
    if (!rowCount) throw httpError(404, 'Ficha não encontrada');
    await client.query('DELETE FROM product_ingredients WHERE product_id = $1', [id]);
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

// Abastecer ditando: mescla ingredientes novos/alterados na ficha, sem apagar os demais.
// Campos não informados (rendimento, porção, preço...) mantêm o valor atual.
async function mergeFichaIngredients(pool, companyId, id, body) {
  const { rows } = await pool.query('SELECT * FROM products WHERE id = $1 AND company_id = $2 AND active', [id, companyId]);
  if (!rows[0]) throw httpError(404, 'Ficha não encontrada');
  const atual = rows[0];
  const { rows: ings } = await pool.query(
    'SELECT item_id, quantity, qty_num, qty_unit, per_portion FROM product_ingredients WHERE product_id = $1 ORDER BY sort_order', [id]
  );
  const byItem = new Map(ings.map((r) => [r.item_id, {
    itemId: r.item_id, qtyNum: Number(r.qty_num || 0), qtyUnit: r.qty_unit, quantity: r.quantity, perPortion: !!r.per_portion,
  }]));
  for (const x of cleanIngredients(body.ingredients)) byItem.set(x.itemId, x);
  for (const itemId of body.removeItemIds || []) byItem.delete(String(itemId));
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

async function loadGuiado(pool, companyId) {
  const data = await loadFichas(pool, companyId);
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
    const data = await loadFichas(pool, req.user.companyId);
    // Preços (custo, CMV, preço de venda) só para quem tem a permissão de preços
    if (hasPerm(req.user, 'precos')) return res.json(data);
    res.json({
      today: data.today,
      units: data.units,
      // Mercado de concorrentes também é preço: sem permissão, não vaza.
      products: data.products.map(({ economics, salePrice, salePriceIfood, canais, cmvTarget, ingredients, faltas, completa, mercado, mercadoConcorrentes, marginTarget, ...p }) => ({
        ...p,
        faltas: (faltas || []).filter((f) => !f.includes('sem custo') && !f.includes('preço de venda')),
        ingredients: ingredients.map(({ itemCost, cost, semCusto, custoReal, custoMercado, custoEstimado, custoTipo, mercadoFonte, mercadoAtualizadoEm, custoAtualizadoEm, custoOrigem, ultimaCompra, ...x }) => x),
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
    res.json(await loadGuiado(pool, req.user.companyId));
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
    res.json({ ok: true, guiado: await loadGuiado(pool, req.user.companyId) });
  });

  app.post('/api/admin/fichas', auth, manager, async (req, res) => {
    requireCompany(req);
    const { id, name, precosAlterados } = await createFicha(pool, req.user.companyId, req.body);
    await audit(req.user, 'ficha_criada', name + (precosAlterados?.length ? ` · preço editado: ${precosAlterados.map((x) => `${x.nome} R$ ${x.preco}/${x.unidade}`).join(', ')}` : ''));
    res.status(201).json({ id });
  });

  app.put('/api/admin/fichas/:id', auth, manager, async (req, res) => {
    requireCompany(req);
    const { name, precosAlterados } = await updateFicha(pool, req.user.companyId, req.params.id, req.body);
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
      `SELECT pi.quantity, pi.qty_num, pi.qty_unit, i.name FROM product_ingredients pi JOIN items i ON i.id = pi.item_id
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

module.exports = { registerFichaRoutes, loadFichas, loadGuiado, setEmbalagemCusto, setItemPreco, applyIngredientPrices, alertaCmv, PRINCIPAIS, createFicha, updateFicha, mergeFichaIngredients, validateFicha, setIfoodDiscount };
