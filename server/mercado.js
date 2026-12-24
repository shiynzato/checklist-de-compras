'use strict';

// Mercado de concorrentes (piloto sobá, 24/12/2026): observações de preço
// do produto equivalente em outros restaurantes, por variação (sabor x
// tamanho). Regras:
// - só o preço NORMAL entra na média/menor/maior; promoção fica registrada
//   à parte e nunca mistura na média;
// - vale a ÚLTIMA coleta de cada concorrente para aquela variação, para o
//   mesmo restaurante não duplicar na média;
// - sem observação, o resultado é "aguardando busca" — nunca zero nem
//   número inventado;
// - mercado compara só o canal iFood; o canal direto não tem coluna de
//   mercado;
// - cada variação mantém custo, preço atual, preço ideal e CMV próprios:
//   nada de média entre sabores ou tamanhos (o agrupamento é só visual).
const crypto = require('crypto');

const newId = () => crypto.randomUUID();

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

const norm = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/\s+/g, ' ').trim();
const money = (v) => (v == null ? null : Math.round(Number(v) * 100) / 100);

// Tamanhos do piloto, na ordem da tela (resultado primeiro: Grande, Médio,
// Pequeno). Família e "tamanho a confirmar" só aparecem quando há produto
// vendável neles — nenhum produto some nem duplica entre os grupos.
const TAMANHOS = [
  { chave: 'grande', rotulo: 'Sobá Grande', sempre: true },
  { chave: 'medio', rotulo: 'Sobá Médio', sempre: true },
  { chave: 'pequeno', rotulo: 'Sobá Pequeno', sempre: true },
  { chave: 'familia', rotulo: 'Sobá Família', sempre: false },
  { chave: 'a-confirmar', rotulo: 'Sobá — tamanho a confirmar no cadastro', sempre: false },
];

// Lê sabor e tamanho do nome do produto (convenção do catálogo:
// "Sobá <Sabor> <P|M|G|Família> <volume>", ex.: "Sobá Camarão G 1,1L").
// Retorna null para o que não é sobá vendável (preparação, combo,
// adicional/extra, yakisoba, sobremesa).
function parseSobaVariation(name) {
  const original = String(name || '').trim();
  const n = norm(original);
  if (!/^sobas?\b/.test(n)) return null;
  if (/\b(combo|adicional|extra|preparacao|bonus|omelete em dobro)\b/.test(n)) return null;
  let tamanho = 'a-confirmar';
  if (/\bfamilia\b/.test(n) || /\b1[,.]5\s*l\b/.test(n)) tamanho = 'familia';
  else if (/\b(grande|g)\b/.test(n) || /\b1[,.]1\s*l\b/.test(n) || /\b1\s*l\b/.test(n)) tamanho = 'grande';
  else if (/\b(medio|m)\b/.test(n) || /\b(750|800)\s*ml\b/.test(n)) tamanho = 'medio';
  else if (/\b(pequeno|p)\b/.test(n) || /\b500\s*ml\b/.test(n)) tamanho = 'pequeno';
  // Sabor = o que sobra do nome sem "sobá", sem o tamanho e sem o volume.
  let sabor = original
    .replace(/^sob[aá]s?(?=\s|$)/i, '')
    .replace(/\b(família|familia|grande|médio|medio|pequeno)\b/gi, '')
    .replace(/\b[PMG]\b(?=\s|$)/g, '')
    .replace(/\b\d+(?:[,.]\d+)?\s*(?:ml|l)\b/gi, '')
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!sabor) sabor = 'Tradicional';
  // Capitaliza a primeira letra sem mexer no resto ("de Camarão" fica).
  sabor = sabor.charAt(0).toUpperCase() + sabor.slice(1);
  const def = TAMANHOS.find((t) => t.chave === tamanho);
  return { sabor, tamanho, tamanhoRotulo: def.rotulo };
}

function isSobaSellable(product) {
  if (!product || product.preparacao || product.kind === 'preparacao') return false;
  return parseSobaVariation(product.name) != null;
}

// Agrupa os sobás vendáveis por tamanho primeiro; cada grupo lista os
// sabores. A soma dos grupos fecha com o total de sobás vendáveis.
function groupSobaProducts(products) {
  const sobas = (products || []).filter(isSobaSellable)
    .map((p) => ({ product: p, ...parseSobaVariation(p.name) }));
  const grupos = TAMANHOS
    .map((def) => ({
      chave: def.chave,
      rotulo: def.rotulo,
      linhas: sobas.filter((x) => x.tamanho === def.chave)
        .sort((a, b) => {
          // Ordem dos 6 sabores definidos pelo Elvis; outros depois, A-Z.
          const ordem = ['bovino', 'suino', 'frango', 'camarao', 'shitake', 'sem carne'];
          const ia = ordem.indexOf(norm(a.sabor)); const ib = ordem.indexOf(norm(b.sabor));
          if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
          return a.sabor.localeCompare(b.sabor, 'pt-BR');
        })
        .map((x) => ({ productId: x.product.id, nome: x.product.name, sabor: x.sabor, tamanho: x.tamanho })),
    }))
    .filter((g) => g.linhas.length > 0 || TAMANHOS.find((t) => t.chave === g.chave).sempre);
  return {
    total: sobas.length,
    sabores: [...new Set(sobas.map((x) => x.sabor))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    grupos,
  };
}

// Resumo de mercado de uma variação a partir das observações dela.
// obs: [{ concorrente, precoNormal, precoPromocional, observadoEm }]
// currentPrice: nosso preço atual no iFood (para "onde estamos").
function summarizeObservations(obs, currentPrice) {
  const lista = Array.isArray(obs) ? obs : [];
  // Última coleta por concorrente (nome normalizado), para não duplicar.
  const porConcorrente = new Map();
  for (const o of lista) {
    const chave = norm(o.concorrente);
    if (!chave || !(Number(o.precoNormal) > 0)) continue;
    const quando = o.observadoEm ? new Date(o.observadoEm).getTime() : 0;
    const atual = porConcorrente.get(chave);
    if (!atual || quando >= atual.quando) {
      porConcorrente.set(chave, { ...o, precoNormal: Number(o.precoNormal), quando });
    }
  }
  const vigentes = [...porConcorrente.values()];
  if (!vigentes.length) {
    return {
      status: 'aguardando busca', aguardandoBusca: true,
      media: null, menor: null, maior: null, n: 0, ultimaBusca: null,
      diferencaPct: null, posicao: null, posicaoTexto: null,
    };
  }
  const precos = vigentes.map((o) => o.precoNormal).sort((a, b) => a - b);
  const media = money(precos.reduce((s, v) => s + v, 0) / precos.length);
  const ultima = Math.max(...vigentes.map((o) => o.quando || 0));
  const atual = Number(currentPrice) > 0 ? Number(currentPrice) : null;
  let diferencaPct = null;
  let posicao = null;
  let posicaoTexto = null;
  if (atual != null && media > 0) {
    diferencaPct = Math.round(((atual - media) / media) * 1000) / 10;
    // Posição: 1 = mais barato entre concorrentes + nós.
    posicao = precos.filter((v) => v < atual).length + 1;
    posicaoTexto = `${posicao}º de ${precos.length + 1} (nós + ${precos.length} concorrentes)`;
  }
  return {
    status: 'com busca', aguardandoBusca: false,
    media, menor: money(precos[0]), maior: money(precos[precos.length - 1]),
    n: vigentes.length,
    ultimaBusca: ultima ? new Date(ultima).toISOString() : null,
    diferencaPct, posicao, posicaoTexto,
  };
}

// Valida uma observação vinda da tela ou da integração. Fonte e data são
// obrigatórias: preço de mercado sem fonte não entra.
function validateObservation(body) {
  const b = body || {};
  const texto = (v, max) => String(v || '').trim().slice(0, max);
  const concorrente = texto(b.concorrente || b.restaurante, 120);
  if (!concorrente) throw httpError(400, 'Informe o restaurante concorrente');
  const produtoEquivalente = texto(b.produtoEquivalente || b.produto, 160);
  if (!produtoEquivalente) throw httpError(400, 'Informe o produto equivalente do concorrente');
  const precoNormal = Number(String(b.precoNormal ?? b.preco ?? '').replace(',', '.'));
  if (!Number.isFinite(precoNormal) || precoNormal <= 0 || precoNormal > 99999) {
    throw httpError(400, 'Preço normal inválido (maior que zero, sem a promoção)');
  }
  let precoPromocional = null;
  if (b.precoPromocional != null && b.precoPromocional !== '') {
    precoPromocional = Number(String(b.precoPromocional).replace(',', '.'));
    if (!Number.isFinite(precoPromocional) || precoPromocional <= 0 || precoPromocional > 99999) {
      throw httpError(400, 'Preço promocional inválido');
    }
  }
  const fonteUrl = texto(b.fonteUrl || b.url || b.fonte, 500);
  if (!fonteUrl) throw httpError(400, 'Informe a fonte (URL ou onde foi visto)');
  const observadoEmRaw = b.observadoEm || b.dataHora || b.data;
  const observadoEm = observadoEmRaw ? new Date(observadoEmRaw) : null;
  if (!observadoEm || Number.isNaN(observadoEm.getTime())) {
    throw httpError(400, 'Informe a data/hora da coleta (observadoEm)');
  }
  const canal = texto(b.canal || 'ifood', 20).toLowerCase();
  if (canal !== 'ifood') throw httpError(400, 'Mercado compara só o iFood (canal deve ser ifood)');
  return {
    concorrente,
    concorrenteKey: norm(concorrente),
    produtoEquivalente,
    tamanho: texto(b.tamanho, 40),
    sabor: texto(b.sabor, 80),
    canal,
    precoNormal: money(precoNormal),
    precoPromocional: precoPromocional == null ? null : money(precoPromocional),
    observadoEm: observadoEm.toISOString(),
    fonteUrl,
    criterioEquivalencia: texto(b.criterioEquivalencia || b.criterio, 300),
    observacao: texto(b.observacao || b.nota, 500),
  };
}

async function createObservation(pool, companyId, productId, body, createdBy) {
  const v = validateObservation(body);
  const { rows: prod } = await pool.query(
    'SELECT id, name FROM products WHERE id = $1 AND company_id = $2 AND active', [productId, companyId]
  );
  if (!prod[0]) throw httpError(404, 'Produto (variação) não encontrado nesta empresa');
  const id = newId();
  await pool.query(
    `INSERT INTO market_observations
       (id, company_id, product_id, competitor_name, competitor_key, equivalent_product,
        size_label, flavor_label, channel, normal_price, promo_price, observed_at,
        source_url, equivalence_criteria, note, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [id, companyId, productId, v.concorrente, v.concorrenteKey, v.produtoEquivalente,
      v.tamanho, v.sabor, v.canal, v.precoNormal, v.precoPromocional, v.observadoEm,
      v.fonteUrl, v.criterioEquivalencia, v.observacao, createdBy || '']
  );
  return { id, produto: prod[0].name, ...v };
}

function observationJson(r) {
  return {
    id: r.id,
    productId: r.product_id,
    concorrente: r.competitor_name,
    produtoEquivalente: r.equivalent_product,
    tamanho: r.size_label,
    sabor: r.flavor_label,
    canal: r.channel,
    precoNormal: Number(r.normal_price),
    precoPromocional: r.promo_price == null ? null : Number(r.promo_price),
    observadoEm: r.observed_at instanceof Date ? r.observed_at.toISOString() : r.observed_at,
    fonteUrl: r.source_url,
    criterioEquivalencia: r.equivalence_criteria,
    observacao: r.note,
    registradoPor: r.created_by || '',
    criadoEm: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
  };
}

async function listObservations(pool, companyId, productId) {
  const params = [companyId];
  let where = 'company_id = $1';
  if (productId) { params.push(productId); where += ` AND product_id = $${params.length}`; }
  const { rows } = await pool.query(
    `SELECT * FROM market_observations WHERE ${where} ORDER BY observed_at DESC, created_at DESC LIMIT 1000`,
    params
  );
  return rows.map(observationJson);
}

// Resumo por produto para a tela de resultado (só iFood).
async function marketSummaries(pool, companyId, products) {
  const { rows } = await pool.query(
    `SELECT product_id, competitor_name, normal_price, promo_price, observed_at
       FROM market_observations WHERE company_id = $1 AND channel = 'ifood'`,
    [companyId]
  );
  const porProduto = new Map();
  for (const r of rows) {
    if (!porProduto.has(r.product_id)) porProduto.set(r.product_id, []);
    porProduto.get(r.product_id).push({
      concorrente: r.competitor_name,
      precoNormal: Number(r.normal_price),
      precoPromocional: r.promo_price == null ? null : Number(r.promo_price),
      observadoEm: r.observed_at,
    });
  }
  const out = new Map();
  for (const p of products || []) {
    out.set(p.id, summarizeObservations(porProduto.get(p.id) || [], p.salePriceIfood));
  }
  return out;
}

// Rotas da tela: só quem tem a permissão de preços vê ou registra mercado.
function registerMercadoRoutes(app, { pool, auth, requirePerm, requireCompany, audit }) {
  const precos = requirePerm('precos');
  app.get('/api/admin/mercado/observacoes', auth, precos, async (req, res) => {
    requireCompany(req);
    res.json({ observacoes: await listObservations(pool, req.user.companyId, req.query.productId || null) });
  });
  app.post('/api/admin/mercado/observacoes', auth, precos, async (req, res) => {
    requireCompany(req);
    const productId = String(req.body.productId || req.body.produtoId || '');
    if (!productId) throw httpError(400, 'Informe productId (a variação)');
    const r = await createObservation(pool, req.user.companyId, productId, req.body, req.user.username || '');
    await audit(req.user, 'mercado_observacao', `${r.produto} x ${r.concorrente}: normal R$ ${r.precoNormal.toFixed(2)}${r.precoPromocional ? ` (promo R$ ${r.precoPromocional.toFixed(2)})` : ''} · ${r.fonteUrl}`);
    res.status(201).json({ ok: true, observacao: r });
  });
}

// Rotas da integração (rotina de sexta): escopo "precos" da chave.
function registerMercadoIntegrationRoutes(app, { pool, apiKeyAuth, needScope, audit }) {
  app.get('/api/v1/mercado/observacoes', apiKeyAuth, needScope('precos'), async (req, res) => {
    res.json({ observacoes: await listObservations(pool, req.integration.actor.companyId, req.query.productId || null) });
  });
  app.post('/api/v1/mercado/observacoes', apiKeyAuth, needScope('precos'), async (req, res) => {
    const productId = String(req.body.productId || req.body.produtoId || '');
    if (!productId) throw httpError(400, 'Informe productId (a variação)');
    const r = await createObservation(
      pool, req.integration.actor.companyId, productId, req.body, req.integration.actor.username
    );
    await audit(req.integration.actor, 'mercado_observacao', `${r.produto} x ${r.concorrente}: normal R$ ${r.precoNormal.toFixed(2)}${r.precoPromocional ? ` (promo R$ ${r.precoPromocional.toFixed(2)})` : ''} · ${r.fonteUrl}`);
    res.status(201).json({ ok: true, observacao: r });
  });
}

module.exports = {
  TAMANHOS, parseSobaVariation, isSobaSellable, groupSobaProducts,
  summarizeObservations, validateObservation, createObservation,
  listObservations, marketSummaries,
  registerMercadoRoutes, registerMercadoIntegrationRoutes,
};
