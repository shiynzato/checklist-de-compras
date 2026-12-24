'use strict';

// Início das fichas técnicas com preços conhecidos (pedido do Elvis,
// 24/12/2026: "colocar os preços já conhecidos... e já vamos começar
// nossas fichas técnicas"). Dados em fichas-iniciais-dados.json, recorte
// do catálogo local (fichas antigas + cardápios Saipos/iFood 19/12/2026 +
// custos reais do Elvis 22/12/2026): sobá 18, caldos 8 sabores P/G,
// moqueca/bobó/dobradinha P/G, yakimeshi 4, yakisoba 56 variações, com as
// preparações (sub-receitas) e insumos do fechamento.
//
// Regras (idempotente, só completa vazio, nunca sobrescreve manual):
// - preço nosso só de fonte datada; sem fonte fica vazio com pendência
//   nomeada "aguardando busca/preço nosso a confirmar" — nunca copiado de
//   outro sabor/tamanho/canal;
// - custo real do Elvis (22/12/2026) -> items.cost com fonte datada, só se
//   vazio e sem compra registrada; referência antiga de planilha ->
//   items.market_cost rotulada, só se custo e referência vazios; sem custo
//   -> vazio, pendência nomeada, nunca zero;
// - quantidade já lançada na ficha não é sobrescrita; componente novo só
//   entra se ainda não existir; classificação manual não é desfeita;
// - EMBALAGEM: um conjunto só, o do catálogo/ficha antiga (pote pedido já
//   com tampa + kits cebolinha/gengibre/torrada + hashi/sachê/sacola/
//   lacre/adesivo/guardanapo). As linhas de embalagem do cadastro anterior
//   de produção (tampa avulsa, colher/garfo, marmitex) que duplicariam o
//   conjunto são removidas SÓ nestes produtos semeados — somar os dois
//   conjuntos inflaria o custo (tampa contada 2x). Impacto: custo do sobá
//   suíno P/M/G fecha em R$ 8,50/10,71/13,25 como no catálogo;
// - referência provisória de preço: nenhuma criada nesta passada. Os
//   canais faltantes (sobá camarão direto, sem carne iFood, shitake
//   direto e iFood M/G, yakimeshi GG direto, yakisoba bovino iFood) não
//   têm média equivalente verificável em Campo Grande (busca 24/12/2026);
//   ficam "aguardando busca". A única observação datada equivalente é o
//   sobá tradicional direto do Hikari Ya (R$ 40/46/55, n=1, volume não
//   declarado, crawl 19/12/2026) — registrada como observação de mercado
//   no produto genérico Sobá Tradicional, sem fingir média de 15 e sem
//   virar preço nosso nem referência de outro sabor.
const crypto = require('crypto');
const DADOS = require('./fichas-iniciais-dados.json');
const { ALL_DAYS } = require('./constants');

const MIGRATION_NAME = 'fichas-iniciais-precos-conhecidos-v1';
const newId = () => crypto.randomUUID();
const norm = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/\s+/g, ' ').trim();
const FONTE_REFERENCIA_ANTIGA = 'referência antiga de planilha (19/12/2026) — provisório até a primeira compra';
const NOTA_SEED = 'Ficha abastecida 24/12/2026 do catálogo local (ficha antiga + cardápios 19/12/2026 + custos Elvis 22/12/2026).';
// Embalagens do cadastro de produção anterior que duplicam o conjunto do
// catálogo (removidas só nos produtos semeados, ver cabeçalho).
const EMBALAGEM_DUPLICADA = [
  'tampa 500', 'tampa 710', 'tampa 1 l', 'tampa 1l', 'colher descartavel',
  'garfinho descartavel', 'marmitex',
];

async function seedCompany(client, company) {
  const stats = {
    empresa: company.name, slug: company.slug,
    itensCriados: 0, itensCompletados: 0, custosReais: 0, referenciasAntigas: 0,
    preparacoesCriadas: 0, produtosCriados: 0, produtosCompletados: 0,
    precosPreenchidos: 0, componentesInseridos: 0, embalagensDuplicadasRemovidas: 0,
    observacoesMercado: 0, referenciasProvisorias: 0,
  };
  // ---- Itens ----
  const { rows: itensDb } = await client.query(
    'SELECT * FROM items WHERE company_id = $1 AND active', [company.id]
  );
  const { rows: compras } = await client.query(
    'SELECT DISTINCT item_id FROM price_history WHERE company_id = $1', [company.id]
  );
  const comCompra = new Set(compras.map((r) => r.item_id));
  const itemIdPorChave = new Map();
  const porCatalogKey = new Map(itensDb.filter((i) => i.catalog_key).map((i) => [i.catalog_key, i]));
  const porNome = new Map(itensDb.map((i) => [norm(i.name), i]));
  let ordemItem = itensDb.length;
  for (const def of DADOS.items) {
    let item = porCatalogKey.get(def.catalogKey)
      || porNome.get(norm(def.name))
      || (def.aliases || []).map((a) => porNome.get(norm(a))).find(Boolean)
      || null;
    // Item existente com compra e unidade incompatível: não mexe nele;
    // cria o item da ficha separado para não quebrar a conversão.
    const familia = (u) => (['mg', 'g', 'kg'].includes(u) ? 'massa'
      : ['ml', 'litro'].includes(u) ? 'volume' : `contagem:${u}`);
    if (item && comCompra.has(item.id) && familia(item.unit) !== familia(def.unit)
      && !(familia(item.unit) === 'massa' && familia(def.unit) === 'volume')
      && !(familia(item.unit) === 'volume' && familia(def.unit) === 'massa')) {
      item = null;
    }
    if (!item) {
      const id = newId();
      await client.query(
        `INSERT INTO items (id, company_id, sector, group_name, kind, name, minimum, days,
           sort_order, active, unit, cost, cost_source, cost_updated_at,
           market_cost, market_cost_source, market_cost_updated_at, category, frequency, catalog_key)
         VALUES ($1,$2,$3,'Fichas técnicas','estoque',$4,'',$5,$6,TRUE,$7,$8,$9,
           CASE WHEN $8::numeric > 0 THEN now() ELSE NULL END,$10,$11,
           CASE WHEN $10::numeric > 0 THEN now() ELSE NULL END,$12,'mensal',$13)`,
        [id, company.id, def.sector || 'cozinha', def.name, ALL_DAYS, ordemItem++,
         def.unit,
         def.real && def.cost > 0 ? def.cost : 0,
         def.real && def.cost > 0 ? def.costSource : '',
         !def.real && def.cost > 0 ? def.cost : 0,
         !def.real && def.cost > 0 ? FONTE_REFERENCIA_ANTIGA : '',
         def.category || 'mercado', def.catalogKey]
      );
      item = { id, name: def.name, unit: def.unit, cost: def.real ? def.cost : 0, market_cost: def.real ? 0 : def.cost };
      stats.itensCriados += 1;
      if (def.real && def.cost > 0) stats.custosReais += 1;
      else if (def.cost > 0) stats.referenciasAntigas += 1;
    } else {
      const sets = [];
      const vals = [item.id, company.id];
      const add = (sql, v) => { vals.push(v); sets.push(sql.replace('$N', `$${vals.length}`)); };
      if (!item.catalog_key) add('catalog_key = $N', def.catalogKey);
      // Unidade só ajusta sem compra registrada (não quebra histórico).
      if (!comCompra.has(item.id) && item.unit !== def.unit
        && !(Number(item.cost) > 0)) add('unit = $N', def.unit);
      if (def.real && def.cost > 0 && !(Number(item.cost) > 0) && !comCompra.has(item.id)) {
        add('cost = $N', def.cost);
        add('cost_source = $N', def.costSource);
        sets.push('cost_updated_at = now()');
        stats.custosReais += 1;
      } else if (!def.real && def.cost > 0 && !(Number(item.cost) > 0)
        && !(Number(item.market_cost) > 0) && !comCompra.has(item.id)) {
        add('market_cost = $N', def.cost);
        add('market_cost_source = $N', FONTE_REFERENCIA_ANTIGA);
        sets.push('market_cost_updated_at = now()');
        stats.referenciasAntigas += 1;
      }
      if (sets.length) {
        await client.query(`UPDATE items SET ${sets.join(', ')} WHERE id = $1 AND company_id = $2`, vals);
        stats.itensCompletados += 1;
      }
    }
    itemIdPorChave.set(def.catalogKey, item.id);
  }
  // ---- Produtos (preparações primeiro, depois vendáveis) ----
  const { rows: produtosDb } = await client.query(
    'SELECT * FROM products WHERE company_id = $1 AND active', [company.id]
  );
  const prodPorCatalogKey = new Map(produtosDb.filter((p) => p.catalog_key).map((p) => [p.catalog_key, p]));
  const prodPorNome = new Map(produtosDb.map((p) => [norm(p.name), p]));
  const productIdPorChave = new Map();

  async function ensureProduct(def, { kind, targetName, direto, ifood, note }) {
    let prod = prodPorCatalogKey.get(def.catalogKey) || prodPorNome.get(norm(targetName)) || null;
    const nota = [NOTA_SEED, note || '',
      direto != null ? `Preço direto R$ ${Number(direto).toFixed(2).replace('.', ',')} (Saipos, lido 19/12/2026).`
        : kind !== 'preparacao' ? 'Preço direto a confirmar — aguardando busca/preço nosso (sem fonte equivalente; não copiado de outro sabor/tamanho/canal).' : '',
      ifood != null ? `Preço iFood R$ ${Number(ifood).toFixed(2).replace('.', ',')} (cardápio público iFood, lido 19/12/2026).`
        : kind !== 'preparacao' ? 'Preço iFood a confirmar — aguardando busca/preço nosso (sem fonte equivalente; não copiado de outro sabor/tamanho/canal).' : '',
      def.estimated ? 'Receita estimada/provisória — confirmar quantidades com a cozinha antes de mexer em preço.' : '',
    ].filter(Boolean).join(' ');
    if (!prod) {
      const id = newId();
      await client.query(
        `INSERT INTO products (id, company_id, name, yield_text, notes, active,
           yield_qty, yield_unit, portion_qty, portion_unit, cmv_target,
           sale_price, sale_price_ifood, product_kind, recipe_estimated, catalog_key)
         VALUES ($1,$2,$3,'',$4,TRUE,$5,$6,$7,$8,30,$9,$10,$11,$12,$13)`,
        [id, company.id, targetName, nota.slice(0, 900),
         def.yieldQty, def.yieldUnit, def.portionQty, def.portionUnit,
         direto || 0, ifood || 0, kind, !!def.estimated, def.catalogKey]
      );
      prod = { id, name: targetName, sale_price: direto || 0, sale_price_ifood: ifood || 0,
        yield_qty: def.yieldQty, portion_qty: def.portionQty, notes: nota, product_kind: kind };
      if (kind === 'preparacao') stats.preparacoesCriadas += 1;
      else stats.produtosCriados += 1;
      if (direto != null) stats.precosPreenchidos += 1;
      if (ifood != null) stats.precosPreenchidos += 1;
    } else {
      const sets = [];
      const vals = [prod.id, company.id];
      const add = (sql, v) => { vals.push(v); sets.push(sql.replace('$N', `$${vals.length}`)); };
      if (!prod.catalog_key) add('catalog_key = $N', def.catalogKey);
      if (!(Number(prod.sale_price) > 0) && direto != null) { add('sale_price = $N', direto); stats.precosPreenchidos += 1; }
      if (!(Number(prod.sale_price_ifood) > 0) && ifood != null) { add('sale_price_ifood = $N', ifood); stats.precosPreenchidos += 1; }
      if (!(Number(prod.yield_qty) > 0) && def.yieldQty > 0) { add('yield_qty = $N', def.yieldQty); add('yield_unit = $N', def.yieldUnit); }
      if (!(Number(prod.portion_qty) > 0) && def.portionQty > 0) { add('portion_qty = $N', def.portionQty); add('portion_unit = $N', def.portionUnit); }
      // Receita estimada só marca (nunca desmarca escolha manual de confirmar).
      if (def.estimated && !prod.recipe_estimated) sets.push('recipe_estimated = TRUE');
      if (!String(prod.notes || '').includes('Ficha abastecida 24/12/2026')) {
        add('notes = $N', [prod.notes, nota].filter(Boolean).join(' ').slice(0, 900));
      }
      if (sets.length) {
        await client.query(`UPDATE products SET ${sets.join(', ')} WHERE id = $1 AND company_id = $2`, vals);
        if (kind !== 'preparacao') stats.produtosCompletados += 1;
      }
    }
    productIdPorChave.set(def.catalogKey, prod.id);
    return prod;
  }

  async function ensureComponents(prod, components, { removerEmbalagemDuplicada = false } = {}) {
    const { rows: atuais } = await client.query(
      `SELECT pi.id, pi.item_id, pi.sub_product_id, pi.component_type, pi.per_portion, pi.qty_num, i.name AS item_name
         FROM product_ingredients pi LEFT JOIN items i ON i.id = pi.item_id
        WHERE pi.product_id = $1`, [prod.id]
    );
    const chavesAtuais = new Set(atuais.map((r) => (r.sub_product_id ? `sub:${r.sub_product_id}` : `item:${r.item_id}`)));
    if (removerEmbalagemDuplicada) {
      const idsCatalogo = new Set(components.filter((c) => c.type === 'embalagem')
        .map((c) => itemIdPorChave.get(c.item)));
      for (const r of atuais) {
        if (!r.item_id || !(r.component_type === 'embalagem' || r.per_portion) || idsCatalogo.has(r.item_id)) continue;
        const n = norm(r.item_name);
        if (EMBALAGEM_DUPLICADA.some((t) => n.includes(t))) {
          await client.query('DELETE FROM product_ingredients WHERE id = $1', [r.id]);
          chavesAtuais.delete(`item:${r.item_id}`);
          stats.embalagensDuplicadasRemovidas += 1;
        }
      }
    }
    let ordem = atuais.length;
    for (const c of components) {
      const isSub = !!c.preparation;
      const refId = isSub ? productIdPorChave.get(c.preparation) : itemIdPorChave.get(c.item);
      if (!refId) continue;
      const chave = isSub ? `sub:${refId}` : `item:${refId}`;
      if (chavesAtuais.has(chave)) continue; // quantidade lançada nunca é sobrescrita
      const componentType = isSub ? 'preparacao' : c.type === 'embalagem' ? 'embalagem' : 'receita';
      await client.query(
        `INSERT INTO product_ingredients (id, product_id, item_id, sub_product_id, component_type,
           quantity, sort_order, qty_num, qty_unit, per_portion)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT DO NOTHING`,
        [newId(), prod.id, isSub ? null : refId, isSub ? refId : null, componentType,
         c.qty > 0 ? `${c.qty} ${c.unit}` : '', ordem++, c.qty || 0, c.unit || '',
         componentType === 'embalagem']
      );
      chavesAtuais.add(chave);
      stats.componentesInseridos += 1;
    }
  }

  for (const def of DADOS.preparations) {
    const prod = await ensureProduct(def, { kind: 'preparacao', targetName: def.name, direto: null, ifood: null });
    await ensureComponents(prod, def.components);
  }
  for (const def of DADOS.products) {
    const prod = await ensureProduct(def, {
      kind: 'manipulado', targetName: def.targetName,
      direto: def.direto, ifood: def.ifood, note: def.note,
    });
    await ensureComponents(prod, def.components, { removerEmbalagemDuplicada: true });
  }
  // ---- Bônus omelete ligado à preparação ----
  const omeleteId = productIdPorChave.get('prep-omelete-soba');
  if (omeleteId) {
    await client.query(
      `UPDATE product_bonuses SET preparation_product_id = $2,
         notes = 'Bônus/opcional sem preço extra para o cliente (decisão do Elvis, 24/12/2026): não é sabor nem linha própria. Custo adicional = quantidade extra de omelete do tamanho x custo da preparação Omelete do Sobá (provisório enquanto o ovo estiver em referência antiga).'
       WHERE company_id = $1 AND family = 'soba' AND preparation_product_id IS NULL`,
      [company.id, omeleteId]
    );
  }
  // ---- Observação de mercado Hikari Ya (sobá tradicional direto, n=1) ----
  const tradicional = prodPorNome.get(norm('Sobá Tradicional'));
  if (tradicional) {
    const obs = [
      { tamanho: 'Pequeno', preco: 40 }, { tamanho: 'Médio', preco: 46 }, { tamanho: 'Grande', preco: 55 },
    ];
    for (const o of obs) {
      const { rows: existe } = await client.query(
        `SELECT 1 FROM market_observations WHERE company_id = $1 AND product_id = $2
           AND competitor_key = 'hikari ya' AND channel = 'direto' AND size_label = $3 LIMIT 1`,
        [company.id, tradicional.id, o.tamanho]
      );
      if (existe.length) continue;
      await client.query(
        `INSERT INTO market_observations (id, company_id, product_id, competitor_name, competitor_key,
           equivalent_product, size_label, flavor_label, channel, normal_price, observed_at,
           source_url, equivalence_criteria, note, created_by)
         VALUES ($1,$2,$3,'Hikari Ya','hikari ya','Sobá tradicional',$4,'Tradicional','direto',$5,
           '2026-12-19T12:00:00-04:00','https://app.cardapioweb.com/hikariya',
           'Sobá tradicional direto, tamanho pelo nome (volume não declarado no cardápio)',
           'Observação única (n=1) de cardápio web, crawl 19/12/2026, volume não declarado. Não é média de 15 nem preço nosso; não usar como referência de outro sabor.','sistema')`,
        [newId(), company.id, tradicional.id, o.tamanho, o.preco]
      );
      stats.observacoesMercado += 1;
    }
  }
  return stats;
}

async function seedFichasIniciais(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: marker } = await client.query(
      'SELECT 1 FROM app_migrations WHERE name = $1 LIMIT 1', [MIGRATION_NAME]
    );
    if (marker.length) { await client.query('COMMIT'); return { applied: false, reason: 'already-applied' }; }
    const { rows: companies } = await client.query(
      "SELECT id, name, slug FROM companies WHERE slug IN ('admin','caranda') AND active ORDER BY slug"
    );
    if (!companies.some((c) => c.slug === 'admin')) {
      await client.query('COMMIT');
      return { applied: false, reason: 'company-not-found' };
    }
    const resultados = [];
    for (const company of companies) {
      const r = await seedCompany(client, company);
      resultados.push(r);
      await client.query(
        `INSERT INTO audit_log (company_id, username, action, detail)
         VALUES ($1,'sistema','fichas_iniciais',$2)`,
        [company.id,
         `Fichas abastecidas (sobá 18, caldos P/G, moqueca/bobó/dobradinha, yakimeshi 4, yakisoba): ${r.produtosCriados} produto(s) criado(s), ${r.preparacoesCriadas} preparação(ões), ${r.precosPreenchidos} preço(s) de fonte datada, ${r.custosReais} custo(s) real(is) Elvis, ${r.referenciasAntigas} referência(s) antiga(s) rotulada(s); sem fonte equivalente, nenhuma referência provisória criada (aguardando busca)`.slice(0, 500)]
      );
    }
    await client.query(
      'INSERT INTO app_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING', [MIGRATION_NAME]
    );
    await client.query('COMMIT');
    return { applied: true, resultados };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { MIGRATION_NAME, seedFichasIniciais, DADOS };
