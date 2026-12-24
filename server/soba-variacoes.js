'use strict';

// Sobá: 6 sabores x 3 tamanhos = 18 variações (definição do Elvis,
// 24/12/2026). Yakisoba tem 4 tamanhos (P/M/G/GG) — regra registrada,
// fora deste piloto. "Omelete em dobro" NÃO é sabor: é bônus/opcional
// sem preço extra para o cliente (o custo do omelete é muito menor que
// qualquer proteína e o cliente já está pagando caro), com o custo
// adicional do omelete visível como pendência/cenário, nunca como
// 7º sabor nem 21 linhas.
//
// Preços só de fonte real datada (cardápios lidos em 19/12/2026:
// Saipos direto e iFood público da Caldos Caldin R. Brilhante, arquivos
// cardapio-atual.md / cardapio-ifood.md / comparativo no workspace).
// Preço sem fonte fica vazio (pendência nomeada), nunca copiado de
// outro sabor/tamanho/canal. Receita: quantidades de referência do
// catálogo local (fichas-para-saipos-23-12-2026) vão na observação da
// ficha; a ficha nasce incompleta até abastecer quantidades/custos no
// sistema — custo faltante nunca vira zero.
const crypto = require('crypto');
const { ensurePackagingItem, findItem } = require('./cardapio-fichas');

const MIGRATION_NAME = 'soba-6-sabores-3-tamanhos-v1';
const newId = () => crypto.randomUUID();
const norm = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/\s+/g, ' ').trim();

const SABORES = ['Bovino', 'Suíno', 'Frango', 'Camarão', 'Shitake', 'Sem Carne'];
const TAMANHOS = [
  { chave: 'P', rotulo: 'Pequeno', volume: '500ml', porcaoMl: 500, embalagem: ['pote500', 'tampa500', 'sacolaM', 'hashi', 'guardanapo'],
    macarraoKg: 0.28, caldoL: 0.212, omeleteKg: 0.0265, proteinaKg: 0.0424 },
  { chave: 'M', rotulo: 'Médio', volume: '800ml', porcaoMl: 800, embalagem: ['pote710', 'tampa710', 'sacolaM', 'hashi', 'guardanapo'],
    macarraoKg: 0.38, caldoL: 0.336, omeleteKg: 0.042, proteinaKg: 0.0672 },
  { chave: 'G', rotulo: 'Grande', volume: '1,1L', porcaoMl: 1100, embalagem: ['pote1l', 'tampa1l', 'sacolaG', 'hashi', 'guardanapo'],
    macarraoKg: 0.48, caldoL: 0.464, omeleteKg: 0.058, proteinaKg: 0.0928 },
];

// Preços por sabor/tamanho [P, M, G]; null = sem fonte verificável.
const PRECOS = {
  // "Sobá do Seu Jeito (bovina/frango/suína)" iFood 39,90/49,90/69,90 e
  // Saipos (Tradicional bovino+frango / Suíno) 38,90/48,90/63,90.
  Bovino: { direto: [38.90, 48.90, 63.90], ifood: [39.90, 49.90, 69.90] },
  'Suíno': { direto: [38.90, 48.90, 63.90], ifood: [39.90, 49.90, 69.90] },
  Frango: { direto: [38.90, 48.90, 63.90], ifood: [39.90, 49.90, 69.90] },
  // Camarão: só iFood verificado (49,90/59,90/79,90); direto era só
  // referência igual ao iFood — não lançado como preço direto real.
  'Camarão': { direto: [null, null, null], ifood: [49.90, 59.90, 79.90] },
  // Shitake: só o valor do grupo de proteína no iFood (47,90, provável
  // P); M/G e direto sem fonte — pendência, sem extrapolar.
  Shitake: { direto: [null, null, null], ifood: [47.90, null, null] },
  // Sem Carne: direto do Vegetariano no Saipos (38,90/48,90/63,90);
  // não aparecia no iFood lido — confirmar se é vendido lá e o preço.
  'Sem Carne': { direto: [38.90, 48.90, 63.90], ifood: [null, null, null] },
};

const INGREDIENTE_PRINCIPAL = {
  Bovino: ['Carne pacuzinho (confirmar nome do produto)', 'carne bovina', 'miolo de paleta'],
  'Suíno': ['Lombo de porco', 'carne suína'],
  Frango: ['Frango'],
  'Camarão': ['Camarão'],
  Shitake: ['Shitake'],
  'Sem Carne': ['Macarrão sobá seco'],
};

const RECEITA_NOTA = {
  Bovino: 'Receita de referência: base do sobá (macarrão Celina cozido, caldo principal, omelete) + recheio bovino; o Tradicional antigo era metade bovino/metade frango — confirmar com a cozinha a quantidade de proteína única.',
  'Suíno': 'Receita de referência completa no catálogo local (base + recheio suíno).',
  Frango: 'Receita de referência: base do sobá + recheio frango; o Tradicional antigo era metade bovino/metade frango — confirmar com a cozinha a quantidade de proteína única.',
  'Camarão': 'Receita estimada no catálogo local — confirmar quantidades com a cozinha.',
  Shitake: 'Sem receita verificável: confirmar quantidade de shitake e da base com a cozinha.',
  'Sem Carne': 'Mapeado do Sobá Vegetariano do catálogo local (receita estimada: base + kit legumes + omelete a mais) — confirmar se Sem Carne é essa receita.',
};

const VARIACOES = [];
for (const sabor of SABORES) {
  TAMANHOS.forEach((t, i) => {
    VARIACOES.push({
      nome: `Sobá ${sabor} ${t.chave} ${t.volume}`,
      sabor, tamanho: t.chave, tamanhoRotulo: t.rotulo, volume: t.volume,
      porcaoMl: t.porcaoMl, embalagem: t.embalagem,
      precoDireto: PRECOS[sabor].direto[i],
      precoIfood: PRECOS[sabor].ifood[i],
      ingrediente: INGREDIENTE_PRINCIPAL[sabor],
      nota: [
        `Sobá ${sabor} ${t.rotulo} (${t.volume}): 1 das 18 variações (6 sabores x 3 tamanhos P/M/G, definição do Elvis em 24/12/2026). Yakisoba tem 4 tamanhos; sobá, 3.`,
        PRECOS[sabor].direto[i] != null
          ? `Preço direto R$ ${PRECOS[sabor].direto[i].toFixed(2).replace('.', ',')} (Saipos, lido 19/12/2026).`
          : 'Preço direto a confirmar (sem fonte verificável; não copiado de outro canal).',
        PRECOS[sabor].ifood[i] != null
          ? `Preço iFood R$ ${PRECOS[sabor].ifood[i].toFixed(2).replace('.', ',')} (cardápio público iFood Caldos Caldin R. Brilhante, lido 19/12/2026${sabor === 'Shitake' ? '; valor do grupo de proteína, provável P — confirmar' : ''}).`
          : 'Preço iFood a confirmar (sem fonte verificável; não copiado de outro sabor/tamanho).',
        `Base de referência do tamanho: macarrão Celina cozido ${t.macarraoKg} kg, caldo principal ${t.caldoL} L, omelete ${t.omeleteKg} kg, proteína/recheio ${t.proteinaKg} kg (catálogo local 23/12/2026).`,
        RECEITA_NOTA[sabor],
        'Abastecer quantidades e custos na ficha; sem isso o custo fica incompleto (pendência), nunca zero.',
        'Bônus omelete em dobro: opcional sem preço extra para o cliente, fora dos sabores; custo adicional do omelete a confirmar na preparação.',
      ].join(' '),
    });
  });
}

const BONUS_OMELETE = {
  nome: 'Omelete em dobro (bônus)',
  familia: 'soba',
  preco: 0, // preço definido zero (bônus), não é custo faltante
  quantidadesKg: { P: 0.0265, M: 0.042, G: 0.058 },
  nota: 'Bônus/opcional sem preço extra para o cliente (decisão do Elvis, 24/12/2026): não é sabor nem linha própria. Custo adicional = mesma quantidade de omelete da base do tamanho; custo da preparação Omelete do Sobá ainda não ligado nesta ficha — pendência nomeada, sem inventar valor.',
};

const GENERICOS = [
  'Sobá do Seu Jeito', 'Sobá de Camarão', 'Sobá Tradicional', 'Sobás Deliciosos (almoço)',
];

async function seedCompany(client, company) {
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
        [id, company.id, v.nome, v.nota.slice(0, 900), v.porcaoMl, v.precoDireto || 0, v.precoIfood || 0]
      );
      ficha = { id, name: v.nome, notes: v.nota, portion_qty: v.porcaoMl, sale_price: v.precoDireto || 0, sale_price_ifood: v.precoIfood || 0 };
      criadas += 1;
    } else {
      // Completa só o que está vazio; escolha manual nunca é sobrescrita.
      const sets = [];
      const vals = [ficha.id, company.id];
      if (!(Number(ficha.sale_price) > 0) && v.precoDireto) { vals.push(v.precoDireto); sets.push(`sale_price = $${vals.length}`); }
      if (!(Number(ficha.sale_price_ifood) > 0) && v.precoIfood) { vals.push(v.precoIfood); sets.push(`sale_price_ifood = $${vals.length}`); }
      if (!(Number(ficha.portion_qty) > 0)) { vals.push(v.porcaoMl, 'ml'); sets.push(`portion_qty = $${vals.length - 1}`, `portion_unit = $${vals.length}`); }
      if (!String(ficha.notes || '').includes('18 variações')) {
        vals.push([ficha.notes, v.nota].filter(Boolean).join(' ').slice(0, 900));
        sets.push(`notes = $${vals.length}`);
      }
      if (sets.length) {
        await client.query(`UPDATE products SET ${sets.join(', ')} WHERE id = $1 AND company_id = $2`, vals);
        completadas += 1;
      }
    }
    // Ingredientes: principal + macarrão, sem quantidade (abastecer);
    // embalagem do tamanho por porção. Nada duplicado.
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
    const macarrao = await findItem(client, company.id, ['Macarrão sobá seco']);
    if (macarrao) await inserir(macarrao.id, 0, '', false);
    for (const chave of v.embalagem) {
      const emb = await ensurePackagingItem(client, company.id, chave);
      await inserir(emb.id, 1, 'unidade', true);
    }
  }
  // Genéricos e Família: não apagar nem esconder; marcar a pendência.
  let genericosMarcados = 0;
  for (const p of produtos) {
    const n = norm(p.name);
    const ehGenerico = GENERICOS.some((g) => norm(g) === n);
    const ehFamilia = /^sobas?\b/.test(n) && (/\bfamilia\b/.test(n) || /\b1[,.]5\s*l\b/.test(n));
    if (!ehGenerico && !ehFamilia) continue;
    const marca = ehFamilia
      ? 'Pendência (24/12/2026): Elvis definiu sobá com 3 tamanhos (P/M/G); confirmar se Família 1,5L é o Grande ou sai — não entrou como 4º tamanho no cadastro das 18 variações.'
      : 'Pendência (24/12/2026): produto genérico de sobá, sabor/tamanho a confirmar; as 18 variações (6 sabores x P/M/G) foram cadastradas separadas, sem apagar este histórico.';
    if (!String(p.notes || '').includes('Pendência (24/12/2026)')) {
      await client.query(
        'UPDATE products SET notes = $3 WHERE id = $1 AND company_id = $2',
        [p.id, company.id, [p.notes, marca].filter(Boolean).join(' ').slice(0, 900)]
      );
      genericosMarcados += 1;
    }
  }
  // Bônus omelete em dobro: um registro por empresa, preço zero definido.
  const { rows: bonusExistente } = await client.query(
    'SELECT id FROM product_bonuses WHERE company_id = $1 AND family = $2 AND lower(name) = lower($3)',
    [company.id, BONUS_OMELETE.familia, BONUS_OMELETE.nome]
  );
  if (!bonusExistente.length) {
    await client.query(
      `INSERT INTO product_bonuses (id, company_id, family, name, price, qty_p, qty_m, qty_g, qty_unit, ingredient_name, notes, active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'kg','Preparação — Omelete do Sobá',$9,TRUE)`,
      [newId(), company.id, BONUS_OMELETE.familia, BONUS_OMELETE.nome, BONUS_OMELETE.preco,
       BONUS_OMELETE.quantidadesKg.P, BONUS_OMELETE.quantidadesKg.M, BONUS_OMELETE.quantidadesKg.G,
       BONUS_OMELETE.nota]
    );
  }
  return { empresa: company.name, slug: company.slug, criadas, completadas, genericosMarcados, totalVariacoes: VARIACOES.length };
}

async function seedSobaVariacoes(pool) {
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
         VALUES ($1,'sistema','soba_variacoes',$2)`,
        [company.id,
         `Sobá 6 sabores x 3 tamanhos (18 variações) cadastrado: ${r.criadas} criada(s), ${r.completadas} completada(s); omelete em dobro como bônus sem preço extra; genéricos mantidos como pendência`.slice(0, 500)]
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

module.exports = { MIGRATION_NAME, SABORES, TAMANHOS, VARIACOES, BONUS_OMELETE, seedSobaVariacoes };
