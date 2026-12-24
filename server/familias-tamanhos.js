'use strict';

// Regra de tamanhos confirmada pelo Elvis (24/12/2026):
// - Sobá: 3 tamanhos (P/M/G) — ver soba-variacoes.js
// - Yakisoba: 4 tamanhos (P/M/G/GG)
// - Yakimeshi: 4 tamanhos (P/M/G/GG Família)
// - Caldos: 2 tamanhos (P e G 1 litro)
// - Moqueca, bobó e dobradinha: 2 tamanhos (P e G 1 litro)
// Apresentação: produto + tamanho na linha, preços por canal, cálculo
// separado por variação. Preço só com fonte real datada (cardápios
// Saipos/iFood lidos em 19/12/2026); sem fonte = pendência nomeada.
const crypto = require('crypto');
const { ensurePackagingItem, findItem } = require('./cardapio-fichas');

const MIGRATION_NAME = 'familias-tamanhos-p-g-yakimeshi-v1';
const newId = () => crypto.randomUUID();
const norm = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/\s+/g, ' ').trim();

const REGRAS_TAMANHOS = {
  soba: ['P', 'M', 'G'],
  yakisoba: ['P', 'M', 'G', 'GG'],
  yakimeshi: ['P', 'M', 'G', 'GG'],
  caldos: ['P', 'G 1 litro'],
  moqueca: ['P', 'G 1 litro'],
  bobo: ['P', 'G 1 litro'],
  dobradinha: ['P', 'G 1 litro'],
};

// Variações cadastradas nesta passada (moqueca/bobó/dobradinha P e G,
// yakimeshi 4 tamanhos). Caldos: os sabores P já existem e o G 1 litro
// genérico também; cadastrar G por sabor é a próxima passada (preço
// varia por sabor), sem duplicar o que já está no sistema.
const VARIACOES = [
  { nome: 'Moqueca de Tilápia P', familia: 'moqueca', tamanho: 'P', porcaoMl: 500, direto: 49.90, ifood: 52.90, ingrediente: ['Tilápia', 'Peixe'], embalagem: ['marmitex9', 'sacolaM', 'garfo', 'guardanapo'] },
  { nome: 'Moqueca de Tilápia G 1 litro', familia: 'moqueca', tamanho: 'G 1 litro', porcaoMl: 1000, direto: 69.90, ifood: 72.90, ingrediente: ['Tilápia', 'Peixe'], embalagem: ['marmitex9', 'sacolaG', 'garfo', 'guardanapo'] },
  { nome: 'Bobó de Frango P', familia: 'bobo', tamanho: 'P', porcaoMl: 700, direto: 36.90, ifood: 39.90, ingrediente: ['Frango'], embalagem: ['marmitex9', 'sacolaM', 'garfo', 'guardanapo'],
    notaExtra: 'Porção P: 700ml no Saipos e 500ml no iFood (fontes de 19/12/2026) — confirmar volume por canal.' },
  { nome: 'Bobó de Frango G 1 litro', familia: 'bobo', tamanho: 'G 1 litro', porcaoMl: 1000, direto: 59.90, ifood: 59.90, ingrediente: ['Frango'], embalagem: ['marmitex9', 'sacolaG', 'garfo', 'guardanapo'] },
  { nome: 'Dobradinha P', familia: 'dobradinha', tamanho: 'P', porcaoMl: 500, direto: 49.90, ifood: 52.90, ingrediente: ['Dobradinha', 'Bucho'], embalagem: ['pote500', 'tampa500', 'sacolaM', 'colher', 'guardanapo'] },
  { nome: 'Dobradinha G 1 litro', familia: 'dobradinha', tamanho: 'G 1 litro', porcaoMl: 1000, direto: 75.90, ifood: 72.90, ingrediente: ['Dobradinha', 'Bucho'], embalagem: ['pote1l', 'tampa1l', 'sacolaM', 'colher', 'guardanapo'] },
  { nome: 'Yakimeshi P 500ml', familia: 'yakimeshi', tamanho: 'P', porcaoMl: 500, direto: 32.90, ifood: 32.90, ingrediente: ['Arroz 5 kg'], embalagem: ['marmitex8', 'sacolaM', 'hashi', 'guardanapo'] },
  { nome: 'Yakimeshi M 800ml', familia: 'yakimeshi', tamanho: 'M', porcaoMl: 800, direto: 42.90, ifood: 42.90, ingrediente: ['Arroz 5 kg'], embalagem: ['marmitex8', 'sacolaM', 'hashi', 'guardanapo'] },
  { nome: 'Yakimeshi G 1,1L', familia: 'yakimeshi', tamanho: 'G', porcaoMl: 1100, direto: 52.90, ifood: 62.90, ingrediente: ['Arroz 5 kg'], embalagem: ['marmitex9', 'sacolaG', 'hashi', 'guardanapo'] },
  { nome: 'Yakimeshi GG Família 1,3kg', familia: 'yakimeshi', tamanho: 'GG', porcaoMl: 1300, direto: null, ifood: 92.90, ingrediente: ['Arroz 5 kg'], embalagem: ['marmitex9', 'sacolaG', 'hashi', 'guardanapo'],
    notaExtra: 'Família só verificado no iFood; preço direto a confirmar (não copiado do iFood).' },
];

function notaVariacao(v) {
  return [
    `${v.nome}: variação por tamanho (regra do Elvis, 24/12/2026 — caldos/moqueca/bobó/dobradinha têm P e G 1 litro; yakimeshi e yakisoba têm 4 tamanhos; sobá tem 3).`,
    v.direto != null ? `Preço direto R$ ${v.direto.toFixed(2).replace('.', ',')} (Saipos, lido 19/12/2026).` : 'Preço direto a confirmar (sem fonte verificável).',
    v.ifood != null ? `Preço iFood R$ ${v.ifood.toFixed(2).replace('.', ',')} (cardápio público iFood, lido 19/12/2026).` : 'Preço iFood a confirmar (sem fonte verificável).',
    v.notaExtra || '',
    'Abastecer quantidades e custos na ficha; sem isso o custo fica incompleto (pendência), nunca zero.',
  ].filter(Boolean).join(' ');
}

// Lê família e tamanho do nome/porção para agrupar a tela de resultado.
// Retorna null para o que não é dessas famílias (sobá tem piloto próprio).
function parseFamiliaTamanho(product) {
  if (!product || product.preparacao || product.kind === 'preparacao') return null;
  const n = norm(product.name);
  if (/\b(combo|adicional|extra|preparacao|bonus)\b/.test(n)) return null;
  let familia = null;
  if (/^yakimeshi\b/.test(n)) familia = 'yakimeshi';
  else if (/^yakisoba\b/.test(n)) familia = 'yakisoba';
  else if (/^moqueca\b/.test(n)) familia = 'moqueca';
  else if (/^bobo\b/.test(n)) familia = 'bobo';
  else if (/^dobradinha\b/.test(n)) familia = 'dobradinha';
  else if (/^caldo\b/.test(n) && !/congelado/.test(n)) familia = 'caldos';
  else if (/^nossos caldos\b/.test(n)) familia = 'caldos';
  if (!familia) return null;
  const porcao = Number(product.portionQty || product.portion_qty || 0);
  let tamanho = 'a confirmar';
  if (familia === 'yakimeshi' || familia === 'yakisoba') {
    if (/\b(gg|familia)\b/.test(n) || /\b1[,.][38]\s*(l|kg)\b/.test(n)) tamanho = 'GG';
    else if (/\b(grande|g)\b/.test(n) || /\b1[,.]1\s*l\b/.test(n)) tamanho = 'G';
    else if (/\b(medio|m)\b/.test(n) || /\b800\s*ml\b/.test(n)) tamanho = 'M';
    else if (/\b(pequeno|p)\b/.test(n) || /\b500\s*ml\b/.test(n)) tamanho = 'P';
  } else {
    if (/\bg 1 litro\b/.test(n) || /\b1\s*l\b/.test(n) || porcao >= 1000) tamanho = 'G 1 litro';
    else if (/\bp\b/.test(n) || (porcao > 0 && porcao < 1000)) tamanho = 'P';
  }
  return { familia, tamanho };
}

const ROTULOS = {
  caldos: 'Caldos (P e G 1 litro)', moqueca: 'Moqueca (P e G 1 litro)',
  bobo: 'Bobó (P e G 1 litro)', dobradinha: 'Dobradinha (P e G 1 litro)',
  yakimeshi: 'Yakimeshi (4 tamanhos)', yakisoba: 'Yakisoba (4 tamanhos)',
};

function groupFamiliasTamanhos(products) {
  const ordemFamilia = ['caldos', 'moqueca', 'bobo', 'dobradinha', 'yakimeshi', 'yakisoba'];
  const ordemTamanho = ['P', 'M', 'G', 'GG', 'G 1 litro', 'a confirmar'];
  const grupos = [];
  for (const familia of ordemFamilia) {
    const linhas = (products || [])
      .map((p) => ({ p, parsed: parseFamiliaTamanho(p) }))
      .filter((x) => x.parsed && x.parsed.familia === familia)
      .sort((a, b) => (ordemTamanho.indexOf(a.parsed.tamanho) - ordemTamanho.indexOf(b.parsed.tamanho))
        || a.p.name.localeCompare(b.p.name, 'pt-BR'))
      .map((x) => ({ productId: x.p.id, nome: x.p.name, familia, tamanho: x.parsed.tamanho }));
    if (linhas.length) grupos.push({ familia, rotulo: ROTULOS[familia], linhas });
  }
  return grupos;
}

async function seedFamiliasTamanhos(pool) {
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
      const { rows: produtos } = await client.query(
        'SELECT * FROM products WHERE company_id = $1 AND active', [company.id]
      );
      const porNome = new Map(produtos.map((p) => [norm(p.name), p]));
      let criadas = 0;
      let completadas = 0;
      for (const v of VARIACOES) {
        let ficha = porNome.get(norm(v.nome));
        if (!ficha) {
          const id = newId();
          await client.query(
            `INSERT INTO products (id, company_id, name, yield_text, notes, active,
               yield_qty, yield_unit, portion_qty, portion_unit, cmv_target, sale_price, sale_price_ifood, product_kind)
             VALUES ($1,$2,$3,'',$4,TRUE,0,'',$5,'ml',30,$6,$7,'manipulado')`,
            [id, company.id, v.nome, notaVariacao(v).slice(0, 900), v.porcaoMl, v.direto || 0, v.ifood || 0]
          );
          ficha = { id, name: v.nome };
          criadas += 1;
        } else {
          const sets = [];
          const vals = [ficha.id, company.id];
          if (!(Number(ficha.sale_price) > 0) && v.direto) { vals.push(v.direto); sets.push(`sale_price = $${vals.length}`); }
          if (!(Number(ficha.sale_price_ifood) > 0) && v.ifood) { vals.push(v.ifood); sets.push(`sale_price_ifood = $${vals.length}`); }
          if (!(Number(ficha.portion_qty) > 0)) { vals.push(v.porcaoMl, 'ml'); sets.push(`portion_qty = $${vals.length - 1}`, `portion_unit = $${vals.length}`); }
          if (sets.length) {
            await client.query(`UPDATE products SET ${sets.join(', ')} WHERE id = $1 AND company_id = $2`, vals);
            completadas += 1;
          }
        }
        const { rows: atuais } = await client.query(
          'SELECT item_id FROM product_ingredients WHERE product_id = $1', [ficha.id]
        );
        const jaTem = new Set(atuais.map((r) => r.item_id));
        let ordem = atuais.length;
        const inserir = async (itemId, qtyNum, qtyUnit, perPortion) => {
          if (!itemId || jaTem.has(itemId)) return;
          await client.query(
            `INSERT INTO product_ingredients (id, product_id, item_id, quantity, sort_order, qty_num, qty_unit, per_portion)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (product_id, item_id) DO NOTHING`,
            [newId(), ficha.id, itemId, qtyNum > 0 ? `${qtyNum} ${qtyUnit}` : '', ordem++, qtyNum, qtyUnit, perPortion]
          );
          jaTem.add(itemId);
        };
        const principal = await findItem(client, company.id, v.ingrediente);
        if (principal) await inserir(principal.id, 0, '', false);
        for (const chave of v.embalagem) {
          const emb = await ensurePackagingItem(client, company.id, chave);
          await inserir(emb.id, 1, 'unidade', true);
        }
      }
      resultados.push({ empresa: company.name, slug: company.slug, criadas, completadas, totalVariacoes: VARIACOES.length });
      await client.query(
        `INSERT INTO audit_log (company_id, username, action, detail)
         VALUES ($1,'sistema','familias_tamanhos',$2)`,
        [company.id,
         `Tamanhos por família cadastrados (moqueca/bobó/dobradinha P e G 1 litro, yakimeshi 4 tamanhos): ${criadas} criada(s), ${completadas} completada(s)`.slice(0, 500)]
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

module.exports = {
  MIGRATION_NAME, REGRAS_TAMANHOS, VARIACOES,
  parseFamiliaTamanho, groupFamiliasTamanhos, seedFamiliasTamanhos,
};
