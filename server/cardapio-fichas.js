'use strict';

// Produtos do cardápio iFood Caldos Caldin - R. Brilhante levantados em
// 18-19/12/2026, colocados nas fichas técnicas das duas empresas
// (Brilhante e Carandá, separadas) para Elvis/Anney/Gustavo abastecerem
// quantidades e rendimento. Preço lançado é só o de prateleira do iFood
// quando registrado; preço WhatsApp não é presumido igual ao iFood e
// produto sem preço registrado entra marcado "a confirmar", sem inventar.
//
// Embalagem entra como insumo POR PORÇÃO (per_portion): pote/marmita do
// tamanho do produto, tampa, sacola e talher/hashi quando aplicável.
// O custo vem da compra registrada do item de embalagem; sem compra
// registrada o custo fica zerado e a ficha mostra "embalagem sem custo".
// Itens de embalagem vendidos em pacote (sacola, colher, hashi...) ganham
// item próprio "(unidade — ficha)" para a compra ser lançada em unidades
// (quantidade de unidades x total = custo por unidade), sem apagar nem
// alterar o item de pacote que já existia no checklist.
const crypto = require('crypto');
const { ALL_DAYS } = require('./constants');

const MIGRATION_NAME = 'fichas-cardapio-ifood-embalagem-v1';
const newId = () => crypto.randomUUID();
const norm = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/\s+/g, ' ').trim();

// Embalagens usadas nas fichas. "buscar" acha o item já cadastrado no
// checklist (nome pode variar entre Brilhante e Carandá); sem achar, cria
// com o nome padrão, custo zerado (falta custo até registrar a compra).
const EMBALAGENS = {
  pote500: { nome: 'Pote cristal 500 ml', buscar: ['pote cristal 500', 'pote 500'], setor: 'cozinha' },
  tampa500: { nome: 'Tampa 500 ml', buscar: ['tampa 500'], setor: 'cozinha' },
  pote1l: { nome: 'Pote 1 L Meiwa (metatrom)', buscar: ['pote 1 l meiwa', 'pote 1l'], setor: 'cozinha' },
  tampa1l: { nome: 'Tampa 1 L Meiwa', buscar: ['tampa 1 l meiwa', 'tampa 1l'], setor: 'cozinha' },
  pote710: { nome: 'Potes 710 ml (fardos com tampa)', buscar: ['potes 710', 'pote 710'], setor: 'cozinha' },
  tampa710: { nome: 'Tampa 710 ml', buscar: ['tampa 710'], setor: 'cozinha' },
  pote200: { nome: 'Pote 200 ml cristal', buscar: ['pote 200'], setor: 'cozinha' },
  tampa200: { nome: 'Tampa 200 ml', buscar: ['tampa 200'], setor: 'cozinha' },
  marmitex8: { nome: 'Marmitex 8 HF 75', buscar: ['marmitex 8'], setor: 'cozinha' },
  marmitex9: { nome: 'Marmitex 9 HF 110', buscar: ['marmitex 9'], setor: 'cozinha' },
  embMousse: { nome: 'Embalagem para mousse', buscar: ['embalagem para mousse'], setor: 'cozinha' },
  embPave: { nome: 'Embalagem para pavê', buscar: ['embalagem para pave'], setor: 'cozinha' },
  sacolaP: { nome: 'Sacola papel Kraft P (sobremesa)', buscar: ['sacola papel kraft p'], setor: 'recepcao' },
  // Por unidade (o item de pacote continua no checklist; este é o da ficha)
  sacolaM: { nome: 'Sacola papel Kraft M (unidade — ficha)', buscar: ['sacola papel kraft m (unidade'], setor: 'recepcao', porUnidade: true },
  sacolaG: { nome: 'Sacola papel Kraft G (unidade — ficha)', buscar: ['sacola papel kraft g (unidade'], setor: 'recepcao', porUnidade: true },
  colher: { nome: 'Colher descartável (unidade — ficha)', buscar: ['colher descartavel (unidade'], setor: 'recepcao', porUnidade: true },
  garfo: { nome: 'Garfinho descartável (unidade — ficha)', buscar: ['garfinho descartavel (unidade'], setor: 'recepcao', porUnidade: true },
  hashi: { nome: 'Hashi (unidade — ficha)', buscar: ['hashi (unidade'], setor: 'recepcao', porUnidade: true },
  guardanapo: { nome: 'Guardanapo (unidade — ficha)', buscar: ['guardanapo (unidade'], setor: 'recepcao', porUnidade: true },
  sacolinhaBebida: { nome: 'Sacolinha para bebida (unidade — ficha)', buscar: ['sacolinha para bebida (unidade'], setor: 'recepcao', porUnidade: true },
};

// Conjuntos de embalagem por família de produto (quantidade por porção)
const EMB = {
  caldo500: [['pote500', 1], ['tampa500', 1], ['sacolaM', 1], ['colher', 1], ['guardanapo', 1]],
  caldoCongelado: [['pote500', 1], ['tampa500', 1], ['sacolaM', 1]],
  soba: [['pote710', 1], ['tampa710', 1], ['sacolaM', 1], ['hashi', 1], ['guardanapo', 1]],
  yakisoba: [['marmitex9', 1], ['sacolaM', 1], ['hashi', 1], ['guardanapo', 1]],
  prato: [['marmitex9', 1], ['sacolaM', 1], ['garfo', 1], ['guardanapo', 1]],
  yakimeshi: [['marmitex8', 1], ['sacolaM', 1], ['hashi', 1], ['guardanapo', 1]],
  casadinho: [['marmitex8', 1], ['pote500', 1], ['tampa500', 1], ['sacolaG', 1], ['colher', 1], ['hashi', 1], ['guardanapo', 1]],
  pururuca: [['sacolaP', 1]],
  sobremesa: [['pote200', 1], ['tampa200', 1], ['sacolaP', 1], ['colher', 1]],
  mousse: [['embMousse', 1], ['sacolaP', 1], ['colher', 1]],
  pave: [['embPave', 1], ['sacolaP', 1], ['colher', 1]],
  bebida: [['sacolinhaBebida', 1]],
  comboSobaCoca: [['pote710', 2], ['tampa710', 2], ['sacolaG', 1], ['hashi', 2], ['guardanapo', 2], ['sacolinhaBebida', 2]],
  comboSobaCoca1: [['pote710', 1], ['tampa710', 1], ['sacolaG', 1], ['hashi', 1], ['guardanapo', 1], ['sacolinhaBebida', 1]],
  comboCaldoCoca: [['pote1l', 1], ['tampa1l', 1], ['sacolaG', 1], ['colher', 1], ['guardanapo', 1], ['sacolinhaBebida', 1]],
  combo2CaldosCoca: [['pote1l', 2], ['tampa1l', 2], ['sacolaG', 1], ['colher', 2], ['guardanapo', 2], ['sacolinhaBebida', 2]],
  combo3Caldos: [['pote500', 3], ['tampa500', 3], ['sacolaG', 1], ['colher', 3], ['guardanapo', 3]],
  combo3Sobas: [['pote710', 3], ['tampa710', 3], ['sacolaG', 1], ['hashi', 3], ['guardanapo', 3]],
  combo5Congelados: [['pote500', 5], ['tampa500', 5], ['sacolaG', 1]],
};

// Produto: nome, preço iFood de prateleira registrado (0 = a confirmar),
// porção conhecida, embalagem, ingrediente principal já cadastrado no
// checklist (opcional, entra sem quantidade para abastecer) e observação.
const P = (nome, precoIfood, emb, extra = {}) => ({ nome, precoIfood, emb, ...extra });
const CALDO = { porcaoQtd: 500, porcaoUnidade: 'ml' };
const PRODUTOS = [
  // Caldos (500 ml; 1 L é o mesmo produto em outro tamanho — preço na observação)
  P('Caldo de Costela', 34.90, 'caldo500', { ...CALDO, nota: '1 L R$ 46,90 no iFood.' }),
  P('Caldo de Feijão', 34.90, 'caldo500', { ...CALDO, ingrediente: 'Feijão preto', nota: '1 L R$ 46,90 no iFood.' }),
  P('Caldo de Mandioca com Frango', 34.90, 'caldo500', { ...CALDO, ingrediente: 'Frango', nota: '1 L R$ 46,90 no iFood.' }),
  P('Caldo de Vaca Atolada', 34.90, 'caldo500', { ...CALDO, nota: '1 L R$ 46,90 no iFood.' }),
  P('Caldo de Mocotó', 34.90, 'caldo500', { ...CALDO, nota: '1 L R$ 46,90 no iFood; abaixo do piso da janta (R$ 38,90/R$ 48,90) — decisão de subir pendente.' }),
  P('Caldo Pantaneiro', 34.90, 'caldo500', { ...CALDO, nota: 'Preço conferido nos Queridinhos; abaixo do piso da janta — decisão de subir pendente. Confirmar o 1 L.' }),
  P('Caldo de Batata Doce', 32.90, 'caldo500', { ...CALDO, ingrediente: 'Batata-doce', nota: '1 L R$ 39,90 no iFood.' }),
  P('Caldo Verde', 32.90, 'caldo500', { ...CALDO, nota: 'Quinta Verde 500 ml R$ 32,90 / 1 L R$ 39,90; Terça Verde tem preço diferente — confirmar.' }),
  P('Caldo Canja de Galinha', 0, 'caldo500', { ...CALDO, nota: 'Preço iFood a confirmar (não verificado na leitura do cardápio).' }),
  P('Caldo Abóbora Carne Seca', 0, 'caldo500', { ...CALDO, nota: 'Preço iFood a confirmar.' }),
  P('Caldo Abóbora com Manjericão', 0, 'caldo500', { ...CALDO, nota: 'Preço iFood a confirmar.' }),
  P('Caldo de legumes com carne', 0, 'caldo500', { ...CALDO, nota: 'Preço iFood a confirmar.' }),
  P('Caldo Vegetariano de Mandioca', 32.90, 'caldo500', { ...CALDO, nota: '1 L R$ 38,90 no iFood.' }),
  P('Caldo Vegetariano de Feijão', 32.90, 'caldo500', { ...CALDO, ingrediente: 'Feijão preto', nota: '1 L R$ 38,90 no iFood.' }),
  P('Nossos Caldos (sabor à escolha)', 34.90, 'caldo500', { ...CALDO, nota: 'Item genérico do iFood com escolha de sabor (16 sabores no 500 ml, 17 no 1 L); 1 L R$ 46,90. Abastecer pela ficha do sabor.' }),
  P('Promoção do Dia (caldo do dia)', 30.90, 'caldo500', { ...CALDO, nota: 'Rodízio surpresa de sabor; 1 L R$ 42,90. Abastecer pela ficha do sabor do dia.' }),
  P('Dobradinha', 34.90, 'caldo500', { ...CALDO, nota: '1 L R$ 46,90 no iFood.' }),
  P('Dobradinha Completa', 0, 'prato', { nota: 'Preço iFood a confirmar (não verificado na leitura do cardápio).' }),
  P('Caldo Congelado 500 ml', 18.90, 'caldoCongelado', { ...CALDO, nota: 'Sabor à escolha; abastecer pela ficha do sabor.' }),
  P('Combo Compre 5 Caldos Congelados', 0, 'combo5Congelados', { nota: 'Preço final do combo a confirmar no iFood.' }),
  // Moquecas e bobó
  P('Moqueca de Tilápia', 0, 'prato', { nota: 'Preço iFood a confirmar (não verificado na leitura do cardápio).' }),
  P('Moqueca de Peixe', 0, 'prato', { nota: 'Citada no cardápio; confirmar se é produto separado da Moqueca de Tilápia e o preço iFood.' }),
  P('Bobó de Frango', 34.90, 'prato', { ingrediente: 'Frango', nota: 'Preço dos Queridinhos (500 ml); confirmar tamanho/porção do prato completo.' }),
  // Sobás (preço do tamanho P; M/G na observação)
  P('Sobá do Seu Jeito', 29.90, 'soba', { ingrediente: 'Macarrão sobá seco', nota: 'Tamanhos no iFood: P R$ 29,90 / M R$ 34,90 / G R$ 39,90. Caldo embalado separado.' }),
  P('Sobá de Camarão', 0, 'soba', { ingrediente: 'Camarão', nota: 'Preço iFood a confirmar (extra de camarão do sobá é +R$ 14,00).' }),
  P('Sobá Tradicional', 0, 'soba', { ingrediente: 'Macarrão sobá seco', nota: 'Preço iFood a confirmar por tamanho.' }),
  P('Sobás Deliciosos (almoço)', 0, 'soba', { ingrediente: 'Macarrão sobá seco', nota: 'Item do Almoço da Caldin; preço iFood a confirmar.' }),
  // Yakisobas (preço do tamanho P; demais tamanhos na observação)
  P('Yakisoba Tradicional Carne e Frango', 39.90, 'yakisoba', { ingrediente: 'Macarrão yakisoba seco', nota: 'Tamanhos: P R$ 39,90 / M R$ 49,90 / G R$ 69,90 / Família R$ 99,90; seco +R$ 9,90.' }),
  P('Yakisoba Tradicional ao molho', 0, 'yakisoba', { ingrediente: 'Macarrão yakisoba seco', nota: 'Item duplicado no Almoço/Queridinhos; preço iFood a confirmar.' }),
  P('Yakisoba Suíno', 39.90, 'yakisoba', { ingrediente: 'Carne suína', nota: 'Tamanhos: P R$ 39,90 / M R$ 49,90 / G R$ 69,90 / Família R$ 99,90; seco +R$ 9,90.' }),
  P('Yakisoba de Camarão', 49.90, 'yakisoba', { ingrediente: 'Camarão', nota: 'Tamanhos: P R$ 49,90 / M R$ 59,90 / G R$ 79,90 / Família R$ 109,90; seco +R$ 9,90.' }),
  P('Yakisoba de Carne com Bacon', 49.90, 'yakisoba', { ingrediente: 'Bacon (Seara)', nota: 'Tamanhos: P R$ 49,90 / M R$ 59,90 / G R$ 79,90 / Família R$ 109,90; seco +R$ 9,90.' }),
  P('Yakisoba de Shitake', 47.90, 'yakisoba', { ingrediente: 'Shitake', nota: 'Tamanhos: P R$ 47,90 / M R$ 57,90 / G R$ 77,90 / Família R$ 107,90; seco +R$ 9,90.' }),
  P('Yakisoba Vegetariano', 37.90, 'yakisoba', { ingrediente: 'Macarrão yakisoba seco', nota: 'Tamanhos: P R$ 37,90 / M R$ 47,90 / G R$ 62,90 / Família R$ 92,90; seco +R$ 9,90.' }),
  P('Yakimeshi', 0, 'yakimeshi', { ingrediente: 'Arroz 5 kg', nota: 'Preço iFood a confirmar (não verificado na leitura do cardápio).' }),
  P('Casadinho (Yakisoba Tradicional e Caldo de Feijão)', 55.90, 'casadinho', { nota: 'Preço dos Queridinhos; no Almoço havia duplicado pausado a R$ 36,90 — confirmar um preço só.' }),
  P('Pururuca Tradicional', 19.90, 'pururuca', { ingrediente: 'Pururuca tradicional', nota: 'Acompanhamento de 80 g no cardápio.' }),
  P('Pururuca Limão', 19.90, 'pururuca', { ingrediente: 'Pururuca limão', nota: 'Acompanhamento de 80 g no cardápio.' }),
  // Combos
  P('Combo 2 Sobás Grandes + 2 Coca-Cola 350 ml', 99.90, 'comboSobaCoca', { nota: 'Categoria Combos Coca-Cola pausada no iFood.' }),
  P('Combo Sobá Grande + Coca-Cola 350 ml', 43.90, 'comboSobaCoca1', { nota: 'Categoria Combos Coca-Cola pausada no iFood.' }),
  P('Combo Caldo 1 L + Coca-Cola 350 ml', 51.90, 'comboCaldoCoca', { nota: 'Categoria Combos Coca-Cola pausada no iFood.' }),
  P('Combo 2 Caldos 1 L + 2 Coca-Cola 350 ml', 102.90, 'combo2CaldosCoca', { nota: 'Categoria Combos Coca-Cola pausada no iFood.' }),
  P('Combo Compre 3 Caldos e Pague 2', 0, 'combo3Caldos', { nota: 'Combo do almoço pausado; preço iFood a confirmar.' }),
  P('Combo Compre 3 Sobás e Pague 2', 99.90, 'combo3Sobas', { nota: 'Combo do almoço pausado (de R$ 104,70 por R$ 99,90).' }),
  // Sobremesas
  P('Pudim de Leite', 14.90, 'sobremesa', {}),
  P('Mousse de Maracujá', 12.90, 'mousse', { ingrediente: 'Mousse de maracujá' }),
  P('Doce de Abóbora com Coco', 12.90, 'sobremesa', {}),
  P('Pavê com Ganache', 0, 'pave', { ingrediente: 'Pavê com ganache', nota: 'Preço iFood a confirmar.' }),
  // Bebidas (ficha de revenda: o próprio item, 1 unidade, + sacolinha)
  P('Coca-Cola lata 350 ml', 7.90, 'bebida', { revenda: 'Coca-Cola lata 310 ml', nota: 'Item do checklist ainda está como 310 ml (saiu do cardápio); confirmar cadastro da lata 350 ml.' }),
  P('Coca-Cola Zero lata 350 ml', 7.90, 'bebida', { revenda: 'Coca-Cola lata 310 ml zero', nota: 'Item do checklist ainda está como 310 ml; confirmar cadastro da lata 350 ml.' }),
  P('Fanta lata 350 ml', 6.90, 'bebida', { revenda: 'Fanta laranja 350 ml' }),
  P('Sprite Zero lata 350 ml', 6.90, 'bebida', { revenda: 'Sprite lata 350 ml zero' }),
  P('Schweppes lata 350 ml', 6.90, 'bebida', { revenda: 'Schweppes citrus 350 ml' }),
  P('Água Mineral Crystal 500 ml', 4.90, 'bebida', { revenda: 'Água sem gás 500 ml' }),
  P('Água Mineral com Gás Crystal 500 ml', 5.90, 'bebida', { revenda: 'Água com gás 500 ml' }),
  P('Monster 473 ml', 15.90, 'bebida', { revenda: 'Monster 475 ml', nota: 'Checklist cadastra 475 ml; cardápio 473 ml — confirmar.' }),
  P('Refrigerante PET 2 L (Fanta/Sprite/Kuat)', 17.90, 'bebida', { revenda: 'Fanta 2 L', nota: 'Mesmo preço para Fanta, Sprite e Kuat 2 L; abastecer o custo de cada um.' }),
  P('Suco Prat\'s 900 ml', 19.90, 'bebida', { revenda: 'Suco de laranja Prats', nota: 'Grupo de sucos pausado no cardápio.' }),
  P('Suco Natural', 0, 'bebida', { nota: 'Preço iFood a confirmar (opções não verificadas na leitura).' }),
];

async function findItem(client, companyId, buscar) {
  const { rows } = await client.query(
    'SELECT id, name, unit, category FROM items WHERE company_id = $1 AND active', [companyId]
  );
  for (const termo of buscar) {
    const t = norm(termo);
    const exato = rows.find((r) => norm(r.name) === t);
    if (exato) return exato;
    const parcial = rows.filter((r) => norm(r.name).includes(t));
    if (parcial.length) return parcial.sort((a, b) => a.name.length - b.name.length)[0];
  }
  return null;
}

async function ensurePackagingItem(client, companyId, chave) {
  const def = EMBALAGENS[chave];
  const existente = await findItem(client, companyId, def.buscar);
  if (existente) {
    // Só classifica como embalagem; custo/estoque/nome ficam como estão.
    if (existente.category !== 'embalagens') {
      await client.query("UPDATE items SET category = 'embalagens' WHERE id = $1", [existente.id]);
    }
    return { id: existente.id, criado: false };
  }
  const id = newId();
  await client.query(
    `INSERT INTO items (id, company_id, sector, group_name, kind, name, minimum, days,
       sort_order, active, unit, cost, category, frequency, month_day, stock_qty, stock_min)
     VALUES ($1,$2,$3,'Embalagens por porção (ficha técnica)','estoque',$4,'',$5,
       COALESCE((SELECT MAX(sort_order) + 1 FROM items WHERE company_id = $2), 0),
       TRUE,'unidade',0,'embalagens','mensal',1,0,0)`,
    [id, companyId, def.setor, def.nome, ALL_DAYS]
  );
  return { id, criado: true };
}

async function seedCompany(client, company) {
  const embalagemIds = {};
  let itensEmbalagemCriados = 0;
  for (const chave of Object.keys(EMBALAGENS)) {
    const r = await ensurePackagingItem(client, company.id, chave);
    embalagemIds[chave] = r.id;
    if (r.criado) itensEmbalagemCriados += 1;
  }
  const { rows: produtos } = await client.query(
    'SELECT * FROM products WHERE company_id = $1 AND active', [company.id]
  );
  const porNome = new Map(produtos.map((p) => [norm(p.name), p]));
  let fichasCriadas = 0;
  let fichasCompletadas = 0;
  let precosLancados = 0;
  for (const prod of PRODUTOS) {
    const notaBase = [
      'Cardápio iFood Caldos Caldin - R. Brilhante (leitura 18–19/12/2026).',
      prod.precoIfood > 0
        ? `Preço iFood de prateleira R$ ${prod.precoIfood.toFixed(2).replace('.', ',')}.`
        : 'Preço iFood a confirmar.',
      'Preço WhatsApp a confirmar (não presumido igual ao iFood).',
      'Abastecer quantidades dos ingredientes e rendimento; embalagem já entra por porção no CMV.',
      prod.nota || '',
      company.slug === 'caranda' ? 'Na Carandá, confirmar se o preço é o mesmo da Brilhante.' : '',
    ].filter(Boolean).join(' ');
    let ficha = porNome.get(norm(prod.nome));
    if (!ficha) {
      const id = newId();
      await client.query(
        `INSERT INTO products (id, company_id, name, yield_text, notes, active,
           yield_qty, yield_unit, portion_qty, portion_unit, cmv_target, sale_price, sale_price_ifood, product_kind)
         VALUES ($1,$2,$3,'',$4,TRUE,0,'',$5,$6,30,0,$7,$8)`,
        [id, company.id, prod.nome, notaBase, prod.porcaoQtd || 0, prod.porcaoUnidade || '', prod.precoIfood || 0,
         // Comprado pronto (bebida de revenda e pururuca): industrializado, sem receita
         (prod.revenda || norm(prod.nome).startsWith('pururuca')) ? 'industrializado' : 'manipulado']
      );
      ficha = { id, name: prod.nome, notes: notaBase, portion_qty: prod.porcaoQtd || 0, sale_price_ifood: prod.precoIfood || 0 };
      fichasCriadas += 1;
      if (prod.precoIfood > 0) precosLancados += 1;
    } else {
      // Completa a ficha existente sem apagar nada: preço iFood e porção só
      // se estiverem vazios; observação ganha a nota do cardápio uma vez.
      const sets = [];
      const vals = [ficha.id, company.id];
      if (!(Number(ficha.sale_price_ifood) > 0) && prod.precoIfood > 0) {
        vals.push(prod.precoIfood);
        sets.push(`sale_price_ifood = $${vals.length}`);
        precosLancados += 1;
      }
      if (!(Number(ficha.portion_qty) > 0) && prod.porcaoQtd > 0) {
        vals.push(prod.porcaoQtd, prod.porcaoUnidade);
        sets.push(`portion_qty = $${vals.length - 1}`, `portion_unit = $${vals.length}`);
      }
      if (!String(ficha.notes || '').includes('Cardápio iFood Caldos Caldin')) {
        vals.push([ficha.notes, notaBase].filter(Boolean).join(' ').slice(0, 500));
        sets.push(`notes = $${vals.length}`);
      }
      if (sets.length) {
        await client.query(
          `UPDATE products SET ${sets.join(', ')} WHERE id = $1 AND company_id = $2`, vals
        );
        fichasCompletadas += 1;
      }
    }
    // Ingrediente principal/revenda já cadastrado: entra sem quantidade
    // (revenda entra com 1 unidade e rendimento/porção de 1 unidade).
    const { rows: atuais } = await client.query(
      'SELECT item_id, qty_num, per_portion FROM product_ingredients WHERE product_id = $1', [ficha.id]
    );
    const jaTem = new Set(atuais.map((r) => r.item_id));
    let ordem = atuais.length;
    const inserir = async (itemId, qtyNum, qtyUnit, perPortion) => {
      if (jaTem.has(itemId)) {
        if (perPortion) {
          await client.query(
            'UPDATE product_ingredients SET per_portion = TRUE WHERE product_id = $1 AND item_id = $2',
            [ficha.id, itemId]
          );
        }
        return;
      }
      await client.query(
        `INSERT INTO product_ingredients (id, product_id, item_id, quantity, sort_order, qty_num, qty_unit, per_portion)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (product_id, item_id) DO NOTHING`,
        [newId(), ficha.id, itemId, qtyNum > 0 ? `${qtyNum} ${qtyUnit}` : '', ordem++, qtyNum, qtyUnit, perPortion]
      );
      jaTem.add(itemId);
    };
    if (prod.ingrediente || prod.revenda) {
      const item = await findItem(client, company.id, [prod.ingrediente || prod.revenda]);
      if (item) {
        if (prod.revenda) {
          await inserir(item.id, 1, item.unit || 'unidade', false);
          await client.query(
            `UPDATE products SET yield_qty = CASE WHEN yield_qty > 0 THEN yield_qty ELSE 1 END,
               yield_unit = CASE WHEN yield_unit <> '' THEN yield_unit ELSE $3 END,
               portion_qty = CASE WHEN portion_qty > 0 THEN portion_qty ELSE 1 END,
               portion_unit = CASE WHEN portion_unit <> '' THEN portion_unit ELSE $3 END
             WHERE id = $1 AND company_id = $2`,
            [ficha.id, company.id, item.unit || 'unidade']
          );
        } else {
          await inserir(item.id, 0, '', false);
        }
      }
    }
    for (const [chave, qtd] of EMB[prod.emb] || []) {
      await inserir(embalagemIds[chave], qtd, 'unidade', true);
    }
  }
  return {
    empresa: company.name, slug: company.slug,
    fichasCriadas, fichasCompletadas, precosLancados, itensEmbalagemCriados,
    totalProdutos: PRODUTOS.length,
  };
}

// Migração única: sem a empresa da Brilhante no banco (instalação nova/teste)
// nada é criado e o marcador não é gravado.
async function seedCardapioFichas(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: marker } = await client.query(
      'SELECT 1 FROM app_migrations WHERE name = $1 LIMIT 1', [MIGRATION_NAME]
    );
    if (marker.length) {
      await client.query('COMMIT');
      return { applied: false, reason: 'already-applied' };
    }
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
         VALUES ($1,'sistema','fichas_cardapio_ifood',$2)`,
        [company.id,
         `Produtos do cardápio iFood nas fichas técnicas com embalagem por porção: ${r.fichasCriadas} ficha(s) criada(s), ${r.fichasCompletadas} completada(s), ${r.precosLancados} preço(s) iFood lançado(s)`.slice(0, 500)]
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

// Ficha própria do caldo 1 L (um dos 5 pratos principais do abastecimento
// guiado): o cardápio vende 500 ml e 1 L como tamanhos do mesmo caldo, mas
// porção, embalagem e preço são outros, então a ficha é separada. Nasce
// copiando os ingredientes de receita da ficha "Nossos Caldos (sabor à
// escolha)" sem quantidades inventadas, com embalagem de 1 L por porção e
// preço iFood de prateleira registrado (R$ 46,90); WhatsApp a confirmar.
const MIGRATION_CALDO_1L = 'ficha-caldo-1l-guiado-v1';
async function seedCaldo1L(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: marker } = await client.query(
      'SELECT 1 FROM app_migrations WHERE name = $1 LIMIT 1', [MIGRATION_CALDO_1L]
    );
    if (marker.length) { await client.query('COMMIT'); return { applied: false }; }
    const { rows: companies } = await client.query(
      "SELECT id, name, slug FROM companies WHERE slug IN ('admin','caranda') AND active ORDER BY slug"
    );
    if (!companies.some((c) => c.slug === 'admin')) {
      await client.query('COMMIT'); return { applied: false, reason: 'company-not-found' };
    }
    for (const company of companies) {
      const { rows: produtos } = await client.query(
        'SELECT * FROM products WHERE company_id = $1 AND active', [company.id]
      );
      if (produtos.some((x) => norm(x.name) === norm('Nossos Caldos 1 L (sabor à escolha)'))) continue;
      const base = produtos.find((x) => norm(x.name) === norm('Nossos Caldos (sabor à escolha)'));
      const id = newId();
      await client.query(
        `INSERT INTO products (id, company_id, name, yield_text, notes, active,
           yield_qty, yield_unit, portion_qty, portion_unit, cmv_target, sale_price, sale_price_ifood)
         VALUES ($1,$2,$3,'',$4,TRUE,0,'',1000,'ml',30,0,46.90)`,
        [id, company.id, 'Nossos Caldos 1 L (sabor à escolha)',
         'Tamanho 1 L do caldo (preço iFood de prateleira R$ 46,90 registrado; piso da janta R$ 48,90). Preço WhatsApp a confirmar. Abastecer quantidades e rendimento; embalagem de 1 L já entra por porção no CMV.']
      );
      let order = 0;
      if (base) {
        const { rows: ings } = await client.query(
          `SELECT item_id, quantity, qty_num, qty_unit FROM product_ingredients
            WHERE product_id = $1 AND NOT per_portion ORDER BY sort_order`, [base.id]
        );
        for (const ing of ings) {
          await client.query(
            `INSERT INTO product_ingredients (id, product_id, item_id, quantity, sort_order, qty_num, qty_unit, per_portion)
             VALUES ($1,$2,$3,$4,$5,$6,$7,FALSE)`,
            [newId(), id, ing.item_id, ing.quantity, order++, ing.qty_num, ing.qty_unit]
          );
        }
      }
      for (const chave of ['pote1l', 'tampa1l', 'sacolaM', 'colher', 'guardanapo']) {
        const emb = await ensurePackagingItem(client, company.id, chave);
        await client.query(
          `INSERT INTO product_ingredients (id, product_id, item_id, quantity, sort_order, qty_num, qty_unit, per_portion)
           VALUES ($1,$2,$3,'1 unidade',$4,1,'unidade',TRUE)`,
          [newId(), id, emb.id, order++]
        );
      }
    }
    await client.query(
      'INSERT INTO app_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING', [MIGRATION_CALDO_1L]
    );
    await client.query('COMMIT');
    return { applied: true };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { MIGRATION_NAME, PRODUTOS, EMBALAGENS, EMB, seedCardapioFichas, seedCaldo1L, findItem, ensurePackagingItem };
