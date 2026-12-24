'use strict';

// Custos informados pelo Elvis em 24/12/2026 (não são compras registradas;
// valem como custo atual até a primeira compra, mesmo padrão dos custos
// que ele informou em 22/12/2026):
// - Pote HF500 (potinho do arroz cozido): pacote com 50 potes a R$ 22,35
//   (R$ 0,447) + pacote com 50 tampas a R$ 13,75 (R$ 0,275) = conjunto
//   R$ 0,722 por potinho. Uso: 1 potinho no tamanho menor (P) e 2 no
//   tamanho de litro (G 1 litro) — moqueca, dobradinha, karê, bobó e
//   arroz extra acompanham arroz nesse potinho.
// - Batata palha: R$ 39,00/kg. Uso no bobó: 45 g por potinho — P leva
//   1 potinho (0,045 kg) e G 1 litro leva 2 (0,090 kg). Antes constava
//   0,05 kg igual nos dois tamanhos (pacote antigo).
// - Camarão: R$ 70,00/kg confirmado como custo atual (antes era só
//   referência antiga de planilha no mesmo valor). A quantidade de
//   camarão por tamanho no sobá continua a faixa estimada de proteína —
//   a receita do sobá camarão segue estimada/provisória.
//
// Regras: custo só entra se o item estiver sem custo real e sem compra
// registrada (compra manda no custo; lançamento manual não é sobrescrito);
// quantidade de componente só é corrigida enquanto ainda estiver no valor
// antigo que esta correção declara (1 no G do HF500; 0,05 kg da batata
// palha no bobó) — edição manual posterior é respeitada.
const crypto = require('crypto');

const MIGRATION_NAME = 'custos-elvis-hf500-batata-camarao-v1';
const newId = () => crypto.randomUUID();
const norm = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/\s+/g, ' ').trim();

const CUSTOS = [
  {
    catalogKey: 'pote-hf500-pote-para-arroz', nome: 'Pote HF500 (pote para arroz)', cost: 0.722,
    costSource: 'Conjunto pote + tampa: pote R$ 22,35 o pacote com 50 (R$ 0,447 cada) + tampa R$ 13,75 o pacote com 50 (R$ 0,275 cada) = R$ 0,722 por potinho; custo atual informado pelo Elvis em 24/12/2026 (não é compra registrada; vale até a primeira compra)',
  },
  {
    catalogKey: 'batata-palha', nome: 'Batata palha', cost: 39,
    costSource: 'R$ 39,00/kg; custo atual informado pelo Elvis em 24/12/2026 (não é compra registrada; vale até a primeira compra). Uso no bobó: 45 g por potinho',
  },
  {
    catalogKey: 'camarao-congelado', nome: 'Camarão congelado', cost: 70,
    costSource: 'R$ 70,00/kg; custo atual informado pelo Elvis em 24/12/2026 (não é compra registrada; vale até a primeira compra)',
    promoveReferencia: true,
  },
];
const NOTA_BOBO_P = 'Elvis tratou o bobó menor como pote de 500 (24/12/2026); a divergência antiga Saipos 700ml x iFood 500ml fica sinalizada, não resolvida.';
const ehLitro = (nome) => /g 1 litro|1 litro|\b1l\b|1,1\s*l/.test(norm(nome));

// Camarão: peso CRU nas fichas (esclarecimento do Elvis, 24/12/2026).
// Na ficha técnica do sobá de camarão a quantidade da receita já é o
// peso do camarão cru — custeia direto a R$ 70,00/kg, SEM dividir por
// 0,40 e sem multiplicar por 2,5. O rendimento de 40% ao fritar fica
// registrado como regra de preparo (o que o cliente recebe frito é 40%
// do peso cru lançado), mas não altera o custo. A conversão (servido /
// 0,40) só se aplicaria a uma ficha com quantidade declarada em peso
// FRITO/servido; nenhuma ficha atual usa esse critério — o Kit Camarão
// Yakisoba também é quantidade crua (4 kg cru -> 4 kg de kit) —, então
// aqui nada é convertido, só sinalizado nas notas das fichas.
const FAIXA_SOBA_CAMARAO = [0.0424, 0.0672, 0.0928];
const NOTA_KIT_CAMARAO = 'Critério desta ficha: quantidade de camarão CRUA (4 kg cru -> 4 kg de kit), custeada a R$ 70,00/kg sem conversão. Rendimento de fritura de 40% (Elvis, 24/12/2026) é regra de preparo registrada, não entra no custo.';
const NOTA_SOBA_CAMARAO = 'Quantidade da receita é o peso do camarão CRU (Elvis, 24/12/2026): custeia direto a R$ 70,00/kg, sem conversão pelo rendimento. Ao fritar, rende 40% do peso cru (regra de preparo).';

async function seedCustosElvis2412(pool) {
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
      const stats = {
        empresa: company.name, slug: company.slug,
        custosLancados: 0, hf500Corrigidos: 0, batataCorrigida: 0, notasBobo: 0, camaraoRendimento: 0,
      };
      const { rows: compras } = await client.query(
        'SELECT DISTINCT item_id FROM price_history WHERE company_id = $1', [company.id]
      );
      const comCompra = new Set(compras.map((r) => r.item_id));
      const itemPorChave = new Map();
      for (const def of CUSTOS) {
        const { rows } = await client.query(
          `SELECT * FROM items WHERE company_id = $1 AND active
             AND (catalog_key = $2 OR lower(name) = lower($3)) ORDER BY catalog_key NULLS LAST LIMIT 1`,
          [company.id, def.catalogKey, def.nome]
        );
        const item = rows[0];
        if (!item) continue;
        itemPorChave.set(def.catalogKey, item);
        if (comCompra.has(item.id) || Number(item.cost) > 0) continue;
        const sets = ['cost = $3', 'cost_source = $4', 'cost_updated_at = now()'];
        const vals = [item.id, company.id, def.cost, def.costSource];
        // Camarão: o mesmo R$ 70 que era referência antiga vira custo
        // informado; a referência é limpa para não ficar duplicada.
        if (def.promoveReferencia && Number(item.market_cost) > 0
          && Math.abs(Number(item.market_cost) - def.cost) < 0.001) {
          sets.push("market_cost = 0", "market_cost_source = ''", 'market_cost_updated_at = NULL');
        }
        await client.query(
          `UPDATE items SET ${sets.join(', ')} WHERE id = $1 AND company_id = $2`, vals
        );
        stats.custosLancados += 1;
      }
      // Quantidades do HF500: G 1 litro = 2 potinhos (só corrige quem
      // ainda está com o valor antigo 1; P fica 1).
      const hf = itemPorChave.get('pote-hf500-pote-para-arroz');
      if (hf) {
        const { rows: comps } = await client.query(
          `SELECT pi.id, pi.qty_num, p.name AS produto
             FROM product_ingredients pi JOIN products p ON p.id = pi.product_id
            WHERE pi.item_id = $1 AND p.company_id = $2 AND p.active`,
          [hf.id, company.id]
        );
        for (const c of comps) {
          if (ehLitro(c.produto) && Math.abs(Number(c.qty_num) - 1) < 0.0001) {
            await client.query(
              "UPDATE product_ingredients SET qty_num = 2, quantity = '2 unidade' WHERE id = $1",
              [c.id]
            );
            stats.hf500Corrigidos += 1;
          }
        }
      }
      // Batata palha no bobó: P 0,045 kg, G 0,090 kg (só do valor antigo 0,05).
      const bp = itemPorChave.get('batata-palha');
      if (bp) {
        const { rows: comps } = await client.query(
          `SELECT pi.id, pi.qty_num, p.name AS produto
             FROM product_ingredients pi JOIN products p ON p.id = pi.product_id
            WHERE pi.item_id = $1 AND p.company_id = $2 AND p.active AND lower(p.name) LIKE 'bobó%'`,
          [bp.id, company.id]
        );
        for (const c of comps) {
          if (Math.abs(Number(c.qty_num) - 0.05) >= 0.0001) continue;
          const alvo = ehLitro(c.produto) ? 0.09 : 0.045;
          await client.query(
            'UPDATE product_ingredients SET qty_num = $2, quantity = $3 WHERE id = $1',
            [c.id, alvo, `${String(alvo).replace('.', ',')} kg`]
          );
          stats.batataCorrigida += 1;
        }
      }
      // Camarão: quantidade das fichas é peso CRU (sobá e kit yakisoba),
      // sem conversão pelo rendimento de 40%. Só sinaliza o critério nas
      // notas e desfaz, se existir, uma conversão anterior para a
      // preparação de camarão frito (quantidade da faixa declarada).
      const camItem = itemPorChave.get('camarao-congelado');
      if (camItem) {
        const { rows: viaPrep } = await client.query(
          `SELECT pi.id, pi.qty_num, pi.sort_order, pi.product_id
             FROM product_ingredients pi
             JOIN products p ON p.id = pi.product_id
             JOIN products sub ON sub.id = pi.sub_product_id
            WHERE p.company_id = $1 AND p.active AND p.catalog_key LIKE 'soba-camarao-%'
              AND sub.catalog_key = 'prep-camarao-frito-soba'`,
          [company.id]
        );
        for (const c of viaPrep) {
          if (!FAIXA_SOBA_CAMARAO.some((f) => Math.abs(Number(c.qty_num) - f) < 0.0001)) continue;
          const { rows: jaTem } = await client.query(
            'SELECT 1 FROM product_ingredients WHERE product_id = $1 AND item_id = $2 LIMIT 1',
            [c.product_id, camItem.id]
          );
          await client.query('DELETE FROM product_ingredients WHERE id = $1', [c.id]);
          if (!jaTem.length) {
            await client.query(
              `INSERT INTO product_ingredients (id, product_id, item_id, sub_product_id, component_type,
                 quantity, sort_order, qty_num, qty_unit, per_portion)
               VALUES ($1,$2,$3,NULL,'receita',$4,$5,$6,'kg',FALSE)
               ON CONFLICT DO NOTHING`,
              [newId(), c.product_id, camItem.id,
               `${String(c.qty_num).replace('.', ',')} kg`, c.sort_order || 0, c.qty_num]
            );
          }
          stats.camaraoRendimento += 1;
        }
        const { rows: sobas } = await client.query(
          `SELECT id, notes FROM products WHERE company_id = $1 AND active
             AND catalog_key LIKE 'soba-camarao-%'`,
          [company.id]
        );
        for (const s of sobas) {
          if (!String(s.notes || '').includes('peso do camarão CRU')) {
            await client.query(
              'UPDATE products SET notes = $2 WHERE id = $1',
              [s.id, [s.notes, NOTA_SOBA_CAMARAO].filter(Boolean).join(' ').slice(0, 900)]
            );
          }
        }
        const { rows: kits } = await client.query(
          `SELECT id, notes FROM products WHERE company_id = $1 AND active
             AND (catalog_key = 'prep-kit-camarao-yakisoba' OR name = 'Preparação — Kit Camarão Yakisoba')`,
          [company.id]
        );
        for (const k of kits) {
          if (!String(k.notes || '').includes('quantidade de camarão CRUA')) {
            await client.query(
              'UPDATE products SET notes = $2 WHERE id = $1',
              [k.id, [k.notes, NOTA_KIT_CAMARAO].filter(Boolean).join(' ').slice(0, 900)]
            );
          }
        }
      }
      // Nota da divergência do bobó menor (sinalizada, não resolvida).
      const { rows: bobos } = await client.query(
        "SELECT id, notes FROM products WHERE company_id = $1 AND active AND name = 'Bobó de Frango P'",
        [company.id]
      );
      for (const b of bobos) {
        if (!String(b.notes || '').includes('pote de 500')) {
          await client.query(
            'UPDATE products SET notes = $2 WHERE id = $1',
            [b.id, [b.notes, NOTA_BOBO_P].filter(Boolean).join(' ').slice(0, 900)]
          );
          stats.notasBobo += 1;
        }
      }
      resultados.push(stats);
      await client.query(
        `INSERT INTO audit_log (company_id, username, action, detail)
         VALUES ($1,'sistema','custos_elvis_24_12',$2)`,
        [company.id,
         `Custos informados pelo Elvis em 24/12/2026: HF500 conjunto R$ 0,722 (pote R$ 22,35/50 + tampa R$ 13,75/50), batata palha R$ 39,00/kg, camarão R$ 70,00/kg confirmado; ${stats.custosLancados} custo(s) lançado(s), ${stats.hf500Corrigidos} ficha(s) com HF500 do G corrigida(s) para 2 potinhos, ${stats.batataCorrigida} ficha(s) do bobó com batata palha corrigida(s) (P 45 g, G 90 g), camarão com quantidade em peso cru custeada a R$ 70,00/kg sem conversão (rendimento de fritura de 40% só como regra de preparo)`.slice(0, 500)]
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

module.exports = { MIGRATION_NAME, CUSTOS, seedCustosElvis2412, newId };
