'use strict';

// Variação de preços e CMV (v2.77.0, pedido do Elvis em 30/12/2026):
// "preciso do histórico das compras dos últimos meses para ver a variação
// de preços, e a última compra precisa me dar o CMV do produto para saber
// se temos que alterar os preços de venda".
//
// A tela (Compras → "📈 Variação e CMV", só administrador) junta, por item:
// - a série de compras do período (price_history: data, fornecedor, preço
//   unitário), com a variação da última compra contra a anterior e contra
//   o menor preço do período;
// - os produtos (fichas) que usam o item — direto ou via preparação — com
//   o CMV ATUAL de cada um (que já é o da última compra, pela regra do CMV
//   móvel) nos canais direto e iFood, o preço ideal para a meta e o alerta
//   "rever preço" quando o CMV passa da meta do produto.
// Nada é estimado aqui: item sem compra no período não aparece, ficha sem
// custo confiável aparece como pendência nomeada (custo null), nunca zero.
const { loadFichas } = require('./fichas');

const round2 = (n) => Math.round(n * 100) / 100;
const round1 = (n) => Math.round(n * 10) / 10;
const dateStr = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v || '').slice(0, 10));

function variacaoPct(atual, base) {
  if (atual == null || base == null || !(Number(base) > 0)) return null;
  return round1(((Number(atual) - Number(base)) / Number(base)) * 100);
}

async function buildVariacao(pool, companyId, meses) {
  const m = Math.min(12, Math.max(1, Number(meses) || 4));
  const corte = new Date();
  corte.setMonth(corte.getMonth() - m);
  const corteISO = corte.toISOString().slice(0, 10);

  const { rows } = await pool.query(
    `SELECT ph.item_id, ph.bought_on, ph.unit_price, ph.supplier, ph.quantity, ph.unit,
            i.name AS item_name, i.unit AS item_unit
       FROM price_history ph
       JOIN items i ON i.id = ph.item_id
      WHERE ph.company_id = $1 AND ph.bought_on >= $2
      ORDER BY ph.item_id, ph.bought_on DESC, ph.created_at DESC`,
    [companyId, corteISO]
  );

  // Agrupa a série de compras por item (já vem da mais recente pra mais antiga)
  const porItem = new Map();
  for (const r of rows) {
    if (!porItem.has(r.item_id)) {
      porItem.set(r.item_id, { itemId: r.item_id, item: r.item_name, unidade: r.item_unit || '', compras: [] });
    }
    porItem.get(r.item_id).compras.push({
      data: dateStr(r.bought_on),
      preco: r.unit_price == null ? null : Number(r.unit_price),
      fornecedor: r.supplier || '',
      quantidade: r.quantity == null ? null : Number(r.quantity),
      unidadeCompra: r.unit || '',
    });
  }

  // Produtos afetados por item: lê as fichas uma vez e monta o mapa
  // item -> produtos. Preparação entra como afetada direta; o produto final
  // que usa a preparação entra como afetado "via <preparação>".
  const data = await loadFichas(pool, companyId);
  const produtos = data.products || [];
  const porId = new Map(produtos.map((p) => [p.id, p]));
  const afetados = new Map(); // itemId -> Map(produtoId -> {produto, via})
  const addAfetado = (itemId, produto, via) => {
    if (!afetados.has(itemId)) afetados.set(itemId, new Map());
    const mapa = afetados.get(itemId);
    if (!mapa.has(produto.id)) mapa.set(produto.id, { produto, via });
  };
  for (const p of produtos) {
    for (const ing of p.ingredients || []) {
      if (ing.itemId) addAfetado(ing.itemId, p, null);
    }
  }
  for (const p of produtos) {
    for (const ing of p.ingredients || []) {
      if (!ing.subProductId) continue;
      const prep = porId.get(ing.subProductId);
      if (!prep) continue;
      for (const ingPrep of prep.ingredients || []) {
        if (ingPrep.itemId) addAfetado(ingPrep.itemId, p, prep.name);
      }
    }
  }

  const resumoProduto = ({ produto, via }) => {
    const econ = produto.economics || {};
    const dir = (produto.canais && produto.canais.whatsapp) || {};
    const ifood = (produto.canais && produto.canais.ifood) || {};
    const meta = Number(produto.cmvTarget || 30);
    const cmvDireto = dir.cmvPct == null ? null : round1(dir.cmvPct);
    const cmvIfood = ifood.cmvPct == null ? null : round1(ifood.cmvPct);
    return {
      id: produto.id,
      nome: produto.name,
      preparacao: !!produto.preparacao,
      via: via || null,
      custo: econ.costPerPortion == null ? null : round2(econ.costPerPortion),
      meta,
      precoDireto: dir.preco == null ? null : round2(dir.preco),
      cmvDireto,
      idealDireto: dir.precoIdeal == null ? null : round2(dir.precoIdeal),
      precoIfood: ifood.preco == null ? null : round2(ifood.preco),
      cmvIfood,
      idealIfood: ifood.precoIdeal == null ? null : round2(ifood.precoIdeal),
      acimaDaMeta: !produto.preparacao
        && ((cmvDireto != null && cmvDireto > meta) || (cmvIfood != null && cmvIfood > meta)),
    };
  };

  const itens = [];
  for (const entrada of porItem.values()) {
    const comPreco = entrada.compras.filter((c) => c.preco != null && c.preco > 0);
    const ultima = comPreco[0] || null;
    const anterior = comPreco[1] || null;
    const menor = comPreco.length
      ? comPreco.reduce((a, b) => (b.preco < a.preco ? b : a))
      : null;
    const prods = [...(afetados.get(entrada.itemId) || new Map()).values()].map(resumoProduto);
    // Finais primeiro (são os que vendem), preparações depois; alerta no topo
    prods.sort((a, b) => (Number(b.acimaDaMeta) - Number(a.acimaDaMeta))
      || (Number(a.preparacao) - Number(b.preparacao))
      || a.nome.localeCompare(b.nome));
    itens.push({
      ...entrada,
      ultimaCompra: ultima,
      variacaoAnteriorPct: ultima && anterior ? variacaoPct(ultima.preco, anterior.preco) : null,
      menorPreco: menor ? menor.preco : null,
      variacaoMenorPct: ultima && menor ? variacaoPct(ultima.preco, menor.preco) : null,
      produtos: prods,
      alertaPreco: prods.some((p) => p.acimaDaMeta),
    });
  }
  // Quem pede atenção primeiro: alerta de preço, depois maior alta recente
  itens.sort((a, b) => (Number(b.alertaPreco) - Number(a.alertaPreco))
    || (Math.abs(b.variacaoAnteriorPct || 0) - Math.abs(a.variacaoAnteriorPct || 0))
    || a.item.localeCompare(b.item));

  return { meses: m, desde: corteISO, itens };
}

function registerVariacaoPrecosRoutes(app, { pool, auth, requireRole, requireCompany }) {
  const adminOnly = [auth, requireRole('admin')];
  app.get('/api/admin/variacao-precos', ...adminOnly, async (req, res) => {
    requireCompany(req);
    res.json(await buildVariacao(pool, req.user.companyId, req.query.meses));
  });
}

module.exports = { registerVariacaoPrecosRoutes, buildVariacao };
