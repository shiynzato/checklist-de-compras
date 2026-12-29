'use strict';

// Integrações (ex.: Muse): uma chave de acesso por integração, com permissões só para as áreas escolhidas.
// Escopos: "compras" (pedidos e baixa) e "checklist" (tem / comprar). Nada de usuários, senhas ou questionários.
const crypto = require('crypto');
const { dayBit } = require('./constants');

const { validateTask, assertAssignee, upsertTaskType } = require('./tasks');
const { ensureItem, registerPurchase, adjustStock, listStock, priceHistory, normalizeName, findByAlias, saveAlias, listAliases, setMarketPrice, updateItemUnit, setHistoricalCost, setPackagingUnitCost } = require('./estoque');
const { tempStatus, recordTemp, isValidDate } = require('./camara');
const { loadFichas, createFicha, updateFicha, mergeFichaIngredients, setIfoodDiscount } = require('./fichas');
const { registerMercadoIntegrationRoutes } = require('./mercado');
const { loadProduction, upsertProduction, generateActions } = require('./producao');
const { addDays } = require('./tasks');
const { createEntry, updateEntry, editAuditText, listEntries, listPurchasesByDay, settleEntry, unsettleEntry, findPendingEntry, entryJson } = require('./financeiro');
const { listSales, createSale } = require('./vendas');
const { createOccurrence, listOccurrences } = require('./ocorrencias');
const { listReadings, upsertReading, addAnexo: addUtilidadeAnexo, listAnexos: listUtilidadeAnexos } = require('./utilidades');
const fechamentoDia = require('./fechamento-dia');
const consumoEquipe = require('./consumo-equipe');
const comprasHistorico = require('./compras-historico');
const { addAnexo, listAnexos, findEntry: findFinanceiroEntry, KIND_LABEL: ANEXO_LABEL } = require('./financeiro-anexos');

// compras e checklist: lançar e dar baixa. presenca: ler e marcar presença. tarefas: criar tarefa.
const SCOPES = ['compras', 'checklist', 'presenca', 'tarefas', 'financeiro', 'ocorrencias', 'utilidades', 'precos', 'fechamento', 'consumo'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function httpErr(status, msg) {
  const e = new Error(msg);
  e.status = status;
  return e;
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function registerIntegrationRoutes(app, { pool, auth, requireRole, requireCompany, audit, todayISO }) {
  // Chave da integração: autentica pelo cabeçalho X-Api-Key e libera só os escopos da chave
  async function apiKeyAuth(req, res, next) {
    const token = String(req.headers['x-api-key'] || '').trim();
    if (!token) throw httpErr(401, 'Chave de integração ausente (cabeçalho X-Api-Key)');
    const { rows } = await pool.query(
      `SELECT k.id, k.name, k.scopes, k.company_id, k.created_by
         FROM api_keys k JOIN users u ON u.id = k.created_by
        WHERE k.token_hash = $1 AND k.revoked_at IS NULL AND u.active`,
      [sha256(token)]
    );
    const k = rows[0];
    if (!k) throw httpErr(401, 'Chave inválida ou revogada');
    pool.query('UPDATE api_keys SET last_used_at = now() WHERE id = $1', [k.id]).catch(() => {});
    req.integration = {
      id: k.id,
      name: k.name,
      scopes: k.scopes || [],
      // Quem registra as ações: a chave aparece nos Registros como "muse:<nome>"
      actor: {
        id: k.created_by,
        username: `muse:${k.name}`,
        name: `${k.name} (integração)`,
        companyId: k.company_id,
        role: 'admin',
      },
    };
    next();
  }

  const needScope = (scope) => (req, res, next) => {
    if (!req.integration.scopes.includes(scope)) throw httpErr(403, `Esta chave não tem permissão de ${scope}`);
    next();
  };

  // Financeiro da integração: escopo "financeiro" ou "compras" (a chave atual do Muse,
  // criada pelo administrador com compras, já lança compra a prazo que vira conta a pagar).
  const needFinanceiro = (req, res, next) => {
    if (!req.integration.scopes.includes('financeiro') && !req.integration.scopes.includes('compras')) {
      throw httpErr(403, 'Esta chave não tem permissão de financeiro');
    }
    next();
  };

  // Livro de Ocorrências da integração: escopo "ocorrencias" ou "compras"
  // (a chave atual do Muse, criada pelo administrador, registra reclamações).
  const needOcorrencias = (req, res, next) => {
    if (!req.integration.scopes.includes('ocorrencias') && !req.integration.scopes.includes('compras')) {
      throw httpErr(403, 'Esta chave não tem permissão de ocorrências');
    }
    next();
  };

  // Energia e água da integração: escopo "utilidades", "financeiro" ou "compras"
  // (a chave atual do Muse, criada pelo administrador, registra as faturas).
  const needUtilidades = (req, res, next) => {
    if (!req.integration.scopes.includes('utilidades')
      && !req.integration.scopes.includes('financeiro')
      && !req.integration.scopes.includes('compras')) {
      throw httpErr(403, 'Esta chave não tem permissão de energia e água');
    }
    next();
  };

  // Fechamento do dia: escopo "fechamento" ou "financeiro" (a chave atual do Muse,
  // criada com financeiro, registra o fechamento das 23h20 sem precisar de tela de
  // administrador). Reusa exatamente o mesmo serviço das rotas /api/admin/fechamento-dia.
  const needFechamento = (req, res, next) => {
    if (!req.integration.scopes.includes('fechamento') && !req.integration.scopes.includes('financeiro')) {
      throw httpErr(403, 'Esta chave não tem permissão de fechamento do dia');
    }
    next();
  };

  app.get('/api/v1/fechamento-dia', apiKeyAuth, needFechamento, async (req, res) => {
    res.json(await fechamentoDia.getClosing(pool, req.integration.actor.companyId, String(req.query.data || todayISO()).slice(0, 10)));
  });

  const fechamentoTipos = {
    caixa: { save: fechamentoDia.saveCash, json: fechamentoDia.cashJson, rotulo: 'Fechamento de caixa (Saipos)' },
    ifood: { save: fechamentoDia.saveIfood, json: fechamentoDia.ifoodJson, rotulo: 'Fechamento iFood' },
    anotaai: { save: fechamentoDia.saveAnotaai, json: fechamentoDia.anotaJson, rotulo: 'Fechamento Anota Aí' },
  };
  for (const [tipo, cfg] of Object.entries(fechamentoTipos)) {
    app.post(`/api/v1/fechamento-dia/${tipo}`, apiKeyAuth, needFechamento, async (req, res) => {
      const actor = req.integration.actor;
      const { row, jaExistia } = await cfg.save(pool, {
        companyId: actor.companyId, actorId: actor.id, body: req.body || {}, today: todayISO(),
      });
      await audit(actor, 'fechamento_dia_registrado', `${cfg.rotulo} ${String(row.close_date).slice(0, 10)}${jaExistia ? ' (atualizado)' : ''} (via integração)`);
      res.status(jaExistia ? 200 : 201).json({ ok: true, registro: cfg.json(row), jaExistia });
    });
  }

  // Consumo da equipe: escopo "consumo" ou "presenca" (consumo é da equipe;
  // chave de presença já acompanha a rotina das pessoas). Reusa exatamente
  // o mesmo serviço das rotas /api/consumo-equipe: só quantidade, sem valor.
  const needConsumo = (req, res, next) => {
    if (!req.integration.scopes.includes('consumo') && !req.integration.scopes.includes('presenca')) {
      throw httpErr(403, 'Esta chave não tem permissão de consumo da equipe');
    }
    next();
  };

  app.get('/api/v1/consumo-equipe/opcoes', apiKeyAuth, needConsumo, async (req, res) => {
    res.json(await consumoEquipe.listOptions(pool, req.integration.actor.companyId));
  });

  app.get('/api/v1/consumo-equipe', apiKeyAuth, needConsumo, async (req, res) => {
    const period = consumoEquipe.parsePeriod(req.query, todayISO());
    res.json({ de: period.de, ate: period.ate, lancamentos: await consumoEquipe.listEntries(pool, req.integration.actor.companyId, period) });
  });

  app.post('/api/v1/consumo-equipe', apiKeyAuth, needConsumo, async (req, res) => {
    const actor = req.integration.actor;
    const row = await consumoEquipe.createEntry(pool, {
      companyId: actor.companyId, actor, body: req.body || {}, today: todayISO(),
    });
    await audit(actor, 'consumo_equipe_lancado',
      `${row.employee_name}: ${row.item_name} x${Number(row.qty)} em ${String(row.consumption_date).slice(0, 10)} (via integração)`);
    res.status(201).json({ ok: true, lancamento: consumoEquipe.entryJson(row) });
  });

  app.get('/api/v1/consumo-equipe/totais', apiKeyAuth, needConsumo, async (req, res) => {
    const period = consumoEquipe.parsePeriod(req.query, todayISO());
    res.json(await consumoEquipe.totals(pool, req.integration.actor.companyId, period));
  });

  // Baixa do consumo (v2.70.0): mesmo serviço da tela — encerra tudo que
  // está em aberto e guarda a baixa no histórico. As baixas também podem
  // ser consultadas pela integração.
  app.post('/api/v1/consumo-equipe/baixa', apiKeyAuth, needConsumo, async (req, res) => {
    const actor = req.integration.actor;
    const row = await consumoEquipe.settleConsumption(pool, {
      companyId: actor.companyId, actor, today: todayISO(),
    });
    await audit(actor, 'consumo_equipe_baixa',
      `Baixa do consumo da equipe: ${row.entries_count} lançamento(s), de ${String(row.period_start).slice(0, 10)} a ${String(row.period_end).slice(0, 10)} (via integração)`);
    res.status(201).json({ ok: true, baixa: consumoEquipe.settlementJson(row) });
  });

  app.get('/api/v1/consumo-equipe/baixas', apiKeyAuth, needConsumo, async (req, res) => {
    res.json({ baixas: await consumoEquipe.listSettlements(pool, req.integration.actor.companyId) });
  });

  app.get('/api/v1/consumo-equipe/baixas/:id', apiKeyAuth, needConsumo, async (req, res) => {
    res.json({ baixa: await consumoEquipe.getSettlement(pool, req.integration.actor.companyId, req.params.id) });
  });

  // Mercado de concorrentes (busca de sexta): só chave com escopo "precos".
  registerMercadoIntegrationRoutes(app, { pool, apiKeyAuth, needScope, audit });

  // ---------- administrador: criar e revogar chaves ----------
  app.get('/api/integrations', auth, requireRole('admin'), async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      `SELECT id, name, scopes, created_at, last_used_at, revoked_at FROM api_keys
        WHERE company_id = $1 ORDER BY created_at DESC`,
      [req.user.companyId]
    );
    res.json({
      scopes: SCOPES,
      integrations: rows.map((r) => ({
        id: r.id, name: r.name, scopes: r.scopes, createdAt: r.created_at,
        lastUsedAt: r.last_used_at, revokedAt: r.revoked_at,
      })),
    });
  });

  app.post('/api/integrations', auth, requireRole('admin'), async (req, res) => {
    requireCompany(req);
    const name = String(req.body.name || '').trim().slice(0, 60);
    if (!name) throw httpErr(400, 'Dê um nome para a integração (ex.: Muse)');
    const scopes = Array.isArray(req.body.scopes) ? req.body.scopes.filter((s) => SCOPES.includes(s)) : [];
    if (!scopes.length) throw httpErr(400, 'Escolha pelo menos uma área: compras ou checklist');
    const token = `ak_${crypto.randomBytes(24).toString('hex')}`;
    await pool.query(
      `INSERT INTO api_keys (id, company_id, name, token_hash, scopes, created_by) VALUES ($1,$2,$3,$4,$5,$6)`,
      [crypto.randomUUID(), req.user.companyId, name, sha256(token), scopes, req.user.id]
    );
    await audit(req.user, 'integracao_criada', `${name}: ${scopes.join(', ')}`);
    // O token aparece só nesta resposta; depois só o hash fica guardado
    res.status(201).json({ token });
  });

  app.delete('/api/integrations/:id', auth, requireRole('admin'), async (req, res) => {
    requireCompany(req);
    const { rows } = await pool.query(
      `UPDATE api_keys SET revoked_at = now() WHERE id = $1 AND company_id = $2 AND revoked_at IS NULL RETURNING name`,
      [req.params.id, req.user.companyId]
    );
    if (!rows[0]) throw httpErr(404, 'Integração não encontrada');
    await audit(req.user, 'integracao_revogada', rows[0].name);
    res.json({ ok: true });
  });

  // ---------- integração (chave) ----------
  // Acha o item pelo nome (sem diferenciar maiúsculas e acentos). Se houver mais de um, pede para escolher.
  async function findItem(companyId, value) {
    const text = String(value || '').trim();
    if (!text) throw httpErr(400, 'Informe o item');
    const { rows } = await pool.query(
      `SELECT id, name, kind, sector, frequency, days, month_day FROM items
        WHERE company_id = $1 AND active AND lower(name) = lower($2)`,
      [companyId, text]
    );
    if (rows.length === 1) return rows[0];
    const viaApelido = await findByAlias(pool, companyId, text);
    if (viaApelido) return viaApelido;
    if (rows.length > 1) throw httpErr(400, `Mais de um item com esse nome: ${rows.map((r) => r.name).join(' | ')}`);
    const { rows: parecidos } = await pool.query(
      `SELECT name FROM items WHERE company_id = $1 AND active AND name ILIKE $2 ORDER BY name LIMIT 5`,
      [companyId, `%${text}%`]
    );
    if (!parecidos.length) throw httpErr(404, `Item não encontrado: ${text}`);
    throw httpErr(400, `Item não encontrado com esse nome. Parecidos: ${parecidos.map((r) => r.name).join(' | ')}`);
  }

  // ----- compras -----
  app.get('/api/v1/compras', apiKeyAuth, needScope('compras'), async (req, res) => {
    const { rows } = await pool.query(
      `SELECT x.* FROM (
         SELECT DISTINCT ON (c.item_id)
                c.id AS check_id, c.check_date, c.status, c.qty, c.note, c.bought, c.confirmed_at, c.sent_at,
                i.name, i.sector, i.category, i.active
           FROM checks c JOIN items i ON i.id = c.item_id
          WHERE c.company_id = $1
          ORDER BY c.item_id, c.check_date DESC, c.checked_at DESC
       ) x
        WHERE x.status = 'comprar' AND NOT x.bought AND x.active AND x.confirmed_at IS NOT NULL
        ORDER BY x.sector, x.name`,
      [req.integration.actor.companyId]
    );
    res.json({
      pedidos: rows.map((r) => ({
        checkId: r.check_id, nome: r.name, setor: r.sector, categoria: r.category,
        quantidade: r.qty, observacao: r.note, data: r.check_date,
      })),
    });
  });

  // Lança um pedido de compra já confirmado (quem lança é a integração)
  app.post('/api/v1/compras/pedidos', apiKeyAuth, needScope('compras'), async (req, res) => {
    const actor = req.integration.actor;
    const { item } = req.body.criarSeNaoExistir
      ? await ensureItem(pool, actor.companyId, req.body)
      : { item: await findItem(actor.companyId, req.body.item) };
    if (item.kind === 'tarefa') throw httpErr(400, 'Tarefa não gera compra');
    const date = DATE_RE.test(req.body.data || '') ? req.body.data : todayISO();
    const qty = String(req.body.quantidade || '').slice(0, 80);
    const note = String(req.body.observacao || '').slice(0, 300);
    const { rows: sent } = await pool.query(
      'SELECT 1 FROM checks WHERE item_id = $1 AND check_date = $2 AND confirmed_at IS NOT NULL AND NOT bought',
      [item.id, date]
    );
    if (sent[0]) throw httpErr(409, `${item.name} já está em pedido e ainda não foi comprado`);
    const checkId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO checks (id, company_id, item_id, check_date, status, qty, note, checked_by, checked_at, confirmed_at, confirmed_by)
       VALUES ($1,$2,$3,$4,'comprar',$5,$6,$7,now(),now(),$7)
       ON CONFLICT (item_id, check_date) DO UPDATE SET
         status='comprar', qty=EXCLUDED.qty, note=EXCLUDED.note, bought=FALSE, bought_by=NULL, bought_at=NULL,
         checked_by=EXCLUDED.checked_by, checked_at=now(), confirmed_at=now(), confirmed_by=EXCLUDED.confirmed_by, sent_at=NULL`,
      [checkId, actor.companyId, item.id, date, qty, note, actor.id]
    );
    await audit(actor, 'pedido_integracao', `${item.name}${qty ? ` (${qty})` : ''} em ${date}`);
    res.status(201).json({ ok: true, item: item.name, data: date });
  });

  // Dá baixa (marca como comprado) em um pedido
  app.post('/api/v1/compras/:checkId/comprado', apiKeyAuth, needScope('compras'), async (req, res) => {
    const actor = req.integration.actor;
    const { rows } = await pool.query(
      `UPDATE checks c SET bought = TRUE, bought_by = $3::text, bought_at = now()
         FROM items i
        WHERE c.id = $1 AND c.company_id = $2 AND c.status = 'comprar' AND i.id = c.item_id
        RETURNING i.name`,
      [req.params.checkId, actor.companyId, actor.id]
    );
    if (!rows[0]) throw httpErr(404, 'Pedido não encontrado');
    await audit(actor, 'comprou', rows[0].name);
    res.json({ ok: true, item: rows[0].name });
  });


  // ----- histórico de compras (v2.75.0): a compra inteira de uma vez -----
  // Lista as compras realizadas da empresa no período (com os itens de cada
  // uma e os totais de hoje/7 dias/mês), e registra uma compra completa:
  // histórico + conta no Financeiro + estoque/preços das linhas vinculadas,
  // numa transação só — é o lançamento estruturado que alimenta a tela
  // "✓ Compras realizadas" da área Compras. Com "referencia", relançar a
  // mesma compra não duplica nada (jaExistia=true).
  app.get('/api/v1/compras-historico', apiKeyAuth, needScope('compras'), async (req, res) => {
    const period = comprasHistorico.parsePeriod(req.query, todayISO());
    res.json(await comprasHistorico.listPurchases(pool, req.integration.actor.companyId, { ...period, today: todayISO() }));
  });

  app.post('/api/v1/compras-historico', apiKeyAuth, needScope('compras'), async (req, res) => {
    const actor = req.integration.actor;
    const { purchase, jaExistia } = await comprasHistorico.createPurchase(pool, {
      companyId: actor.companyId, actorId: actor.id, body: req.body || {}, today: todayISO(),
    });
    if (!jaExistia) {
      await audit(actor, 'compra_historico_criada',
        `${purchase.fornecedor} · ${purchase.data}${purchase.total != null ? ` · R$ ${purchase.total.toFixed(2)}` : ' · sem total'} · ${purchase.itens.length} item(ns) (via integração)`);
    }
    res.status(jaExistia ? 200 : 201).json({ ok: true, jaExistia, compra: purchase });
  });

  // ----- compra registrada, item novo, estoque e histórico de preços -----
  // Registra a compra: cria o item se for novo, soma ao estoque, atualiza o custo,
  // guarda o preço no histórico e dá baixa no pedido pendente quando houver.
  app.post('/api/v1/compras/registro', apiKeyAuth, needScope('compras'), async (req, res) => {
    const actor = req.integration.actor;
    const r = await registerPurchase(pool, { companyId: actor.companyId, actorId: actor.id, body: req.body, today: todayISO() });
    await audit(actor, 'compra_registrada', `${r.nome}: ${r.quantidadeComprada} ${r.unidade}${r.precoTotal != null ? ` por R$ ${r.precoTotal.toFixed(2)}` : ''}${r.fornecedor ? ` · ${r.fornecedor}` : ''}`);
    res.status(201).json({ ok: true, ...r });
  });

  // Cadastra item novo no catálogo (ou devolve o existente), para virar lembrete de recompra
  app.post('/api/v1/itens', apiKeyAuth, needScope('compras'), async (req, res) => {
    const actor = req.integration.actor;
    const { item, created } = await ensureItem(pool, actor.companyId, req.body);
    if (created) await audit(actor, 'item_criado_integracao', item.name);
    res.status(created ? 201 : 200).json({
      ok: true, criadoAgora: created, nome: item.name, setor: item.sector,
      categoria: item.category, unidade: item.unit,
      estoque: Number(item.stock_qty || 0), estoqueMinimo: Number(item.stock_min || 0),
    });
  });

  // Apelidos: nome na nota do fornecedor -> item do catálogo (ingrediente da ficha)
  app.get('/api/v1/itens/apelidos', apiKeyAuth, needScope('compras'), async (req, res) => {
    res.json({ apelidos: await listAliases(pool, req.integration.actor.companyId) });
  });

  app.post('/api/v1/itens/apelidos', apiKeyAuth, needScope('compras'), async (req, res) => {
    const actor = req.integration.actor;
    const apelido = String(req.body.apelido || req.body.itemNota || req.body.nomeNaNota || '').trim();
    if (!apelido) throw httpErr(400, 'Informe o apelido (nome como vem na nota)');
    const item = await findItem(actor.companyId, req.body.item || req.body.itemCatalogo || req.body.catalogo);
    if (normalizeName(apelido) === normalizeName(item.name)) throw httpErr(400, 'Apelido igual ao nome do item; não precisa mapear');
    await saveAlias(pool, actor.companyId, apelido, item.id);
    await audit(actor, 'item_apelido', `${apelido} → ${item.name}`);
    res.status(201).json({ ok: true, apelido, item: item.name });
  });

  // Preço médio de mercado (estimativa) para ingrediente sem compra: fonte e data obrigatórias.
  // A compra real substitui e limpa a estimativa automaticamente.
  app.post('/api/v1/itens/preco-mercado', apiKeyAuth, needScope('compras'), async (req, res) => {
    const actor = req.integration.actor;
    const r = await setMarketPrice(pool, { companyId: actor.companyId, body: req.body });
    await audit(actor, 'preco_mercado', `${r.nome}: R$ ${r.precoMercado}/${r.unidade} (estimativa · ${r.fonte} · ${r.data})`);
    res.status(201).json({ ok: true, ...r });
  });

  // Corrige a unidade de medida do item (ex.: "unidade" -> kg) sem apagar dados;
  // com estoque/custo, só converte dentro da mesma família.
  app.post('/api/v1/itens/unidade', apiKeyAuth, needScope('compras'), async (req, res) => {
    const actor = req.integration.actor;
    const r = await updateItemUnit(pool, { companyId: actor.companyId, body: req.body });
    if (r.alterado) await audit(actor, 'item_unidade_corrigida', `${r.nome}: ${r.unidadeAnterior} → ${r.unidade}`);
    res.json({ ok: true, ...r });
  });

  // Custo real de nota antiga (preço que Elvis pagou, com data/fornecedor da nota):
  // vira custo do item e entra no histórico, SEM entrada de estoque nem baixa de pedido.
  app.post('/api/v1/itens/custo-real', apiKeyAuth, needScope('compras'), async (req, res) => {
    const actor = req.integration.actor;
    const r = await setHistoricalCost(pool, { companyId: actor.companyId, body: req.body });
    await audit(actor, 'custo_real_nota_antiga', `${r.nome}: R$ ${r.custo}/${r.unidade} · ${r.fornecedor} · nota de ${r.data} (sem entrada de estoque)`);
    res.status(201).json({ ok: true, ...r });
  });


  // Custo de embalagem por unidade (compra por caixa/pacote já registrada):
  // liga o custo/unidade ao item da ficha sem duplicar estoque nem compra.
  // origem 'informado' = preço informado por Elvis sem compra confirmada,
  // entra como estimativa marcada, nunca como compra.
  app.post('/api/v1/itens/custo-embalagem', apiKeyAuth, needScope('compras'), async (req, res) => {
    const actor = req.integration.actor;
    const r = await setPackagingUnitCost(pool, { companyId: actor.companyId, body: req.body });
    await audit(actor, 'custo_embalagem_unidade', `${r.nome}: R$ ${r.custoUnidade}/unidade · ${r.origem}`);
    res.status(201).json({ ok: true, ...r });
  });

  // Consulta o estoque de todos os itens (com custo, último preço e alerta de mínimo)
  app.get('/api/v1/estoque', apiKeyAuth, needScope('compras'), async (req, res) => {
    const itens = await listStock(pool, req.integration.actor.companyId);
    res.json({ itens, abaixoDoMinimo: itens.filter((i) => i.abaixoDoMinimo).map((i) => i.nome) });
  });

  // Entrada, saída/consumo ou ajuste de estoque
  app.post('/api/v1/estoque/ajuste', apiKeyAuth, needScope('compras'), async (req, res) => {
    const actor = req.integration.actor;
    const r = await adjustStock(pool, { companyId: actor.companyId, actorId: actor.id, body: req.body });
    await audit(actor, 'estoque_ajuste', `${r.nome}: ${r.variacao >= 0 ? '+' : ''}${r.variacao} → ${r.estoque} ${r.unidade}`);
    res.json({ ok: true, ...r });
  });

  // Histórico de preços pagos de um item
  app.get('/api/v1/precos', apiKeyAuth, needScope('compras'), async (req, res) => {
    res.json(await priceHistory(pool, req.integration.actor.companyId, req.query.item, Number(req.query.limite) || 20));
  });

  // ----- checklist -----
  app.get('/api/v1/checklist', apiKeyAuth, needScope('checklist'), async (req, res) => {
    const date = DATE_RE.test(req.query.data || '') ? req.query.data : todayISO();
    const dom = Number(date.slice(8, 10));
    const lastDom = new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0).getDate();
    const { rows } = await pool.query(
      `SELECT i.id, i.name, i.sector, i.kind, c.status, c.qty, c.note, c.bought
         FROM items i
         LEFT JOIN checks c ON c.item_id = i.id AND c.check_date = $2 AND (c.confirmed_at IS NULL OR c.bought)
        WHERE i.company_id = $1 AND i.active
          AND (i.frequency = 'diaria'
            OR (i.frequency = 'semanal' AND (i.days & $3::int) <> 0)
            OR (i.frequency = 'mensal' AND (i.month_day = $4::int OR (i.month_day > $5::int AND $4::int = $5::int))))
        ORDER BY i.sector, i.sort_order, i.name`,
      [req.integration.actor.companyId, date, dayBit(date), dom, lastDom]
    );
    res.json({
      data: date,
      itens: rows.map((r) => ({
        nome: r.name, setor: r.sector, tipo: r.kind, marcacao: r.status || null,
        quantidade: r.qty || '', observacao: r.note || '', comprado: !!r.bought,
      })),
    });
  });

  // ----- câmara fria: temperatura do dia (escopo checklist, mesma lógica/faixa da tela) -----
  // Aceita período "almoco"/"almoço"/"noite" e campos em português ou inglês.
  const normPeriod = (p) => String(p || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

  app.get('/api/v1/camara/temperatura', apiKeyAuth, needScope('checklist'), async (req, res) => {
    const date = isValidDate(req.query.data || req.query.date) ? (req.query.data || req.query.date) : todayISO();
    const s = await tempStatus(pool, req.integration.actor.companyId, date);
    res.json({
      data: s.date, hoje: s.today, agora: s.now,
      faixaAceita: { minima: s.range.min, maxima: s.range.max },
      verificacoes: s.slots.map((v) => ({
        periodo: v.period, rotulo: v.label, limite: v.deadline, atrasada: v.late,
        registro: v.record ? {
          temperatura: v.record.temp, observacao: v.record.note,
          registradoPor: v.record.by, registradoEm: v.record.at, foraDaFaixa: v.record.outOfRange,
        } : null,
      })),
    });
  });

  app.post('/api/v1/camara/temperatura', apiKeyAuth, needScope('checklist'), async (req, res) => {
    const actor = req.integration.actor;
    const r = await recordTemp(pool, audit, actor, {
      date: req.body.data || req.body.date,
      period: normPeriod(req.body.periodo || req.body.period),
      temp: req.body.temperatura !== undefined ? req.body.temperatura : req.body.temp,
      note: req.body.observacao || req.body.note,
      via: `Muse (${req.integration.name}), informado por Elvis`,
    });
    res.status(201).json({
      ok: true, data: r.date, periodo: r.period, temperatura: r.temp, observacao: r.note,
      foraDaFaixa: r.outOfRange, faixaAceita: { minima: r.range.min, maxima: r.range.max },
    });
  });


  // ----- fichas técnicas e produção planejada (escopo checklist) -----
  // Consultar fichas com custo/CMV/margem; criar ficha ditando os ingredientes pelo nome;
  // consultar/montar a produção de uma data e gerar tarefas/compras das faltas.
  const fichaJson = (p) => ({
    id: p.id, nome: p.name, tipo: p.kind, industrializado: !!p.industrializado,
    margemAlvo: p.marginTarget ?? null, custoCompra: p.economics.custoCompra ?? null,
    completa: p.completa, faltas: p.faltas, temEstimativa: p.temEstimativa, ingredientesEstimados: p.ingredientesEstimados,
    rendimento: p.yieldText, rendimentoQtd: p.yieldQty, rendimentoUnidade: p.yieldUnit,
    porcaoQtd: p.portionQty, porcaoUnidade: p.portionUnit,
    precoVenda: p.salePrice, precoWhatsApp: p.salePrice, precoIfood: p.salePriceIfood, cmvAlvo: p.cmvTarget,
    canais: p.canais,
    custoTotal: p.economics.total, custoPorPorcao: p.economics.costPerPortion, custoCompleto: p.economics.custoCompleto,
    custoEmbalagemPorPorcao: p.economics.custoEmbalagemPorPorcao ?? null,
    precoSugerido: p.economics.suggestedPrice, precoIdeal: p.economics.precoIdeal, cmvAtual: p.economics.cmvNow,
    precoIdealWhatsApp: p.canais.whatsapp.precoIdeal, precoIdealIfood: p.canais.ifood.precoIdeal,
    margemPorPorcao: p.economics.marginNow, situacaoCmv: p.economics.status,
    ingredientes: p.ingredients.map((i) => ({
      item: i.name, quantidade: i.qtyNum, unidade: i.qtyUnit, custo: i.cost, situacaoHoje: i.status,
      embalagemPorPorcao: !!i.perPortion,
      custoUnitarioItem: i.itemCost, unidadeItem: i.itemUnit,
      custoReal: i.custoReal, custoMercado: i.custoMercado, custoEstimado: i.custoEstimado, custoTipo: i.custoTipo,
      mercadoFonte: i.mercadoFonte, mercadoAtualizadoEm: i.mercadoAtualizadoEm,
      semQuantidade: i.semQuantidade, semCusto: i.semCusto, unidadeIncompativel: i.unidadeIncompativel,
      custoAtualizadoEm: i.custoAtualizadoEm, custoOrigem: i.custoOrigem, ultimaCompra: i.ultimaCompra,
    })),
  });

  // Margem de todas as fichas + o que falta abastecer em cada uma
  app.get('/api/v1/fichas', apiKeyAuth, needScope('checklist'), async (req, res) => {
    const data = await loadFichas(pool, req.integration.actor.companyId);
    res.json({ resumo: data.resumo, painelCmv: data.painelCmv, fichas: data.products.map(fichaJson) });
  });

  // Painel de CMV por canal: WhatsApp x iFood, com o desconto (hipótese até confirmar)
  app.get('/api/v1/fichas/painel-cmv', apiKeyAuth, needScope('checklist'), async (req, res) => {
    const data = await loadFichas(pool, req.integration.actor.companyId);
    res.json({
      descontoIfoodPct: data.painelCmv.ifoodDescontoPct,
      descontoIfoodConfirmado: data.painelCmv.ifoodDescontoConfirmado,
      aviso: data.painelCmv.ifoodDescontoConfirmado ? null
        : 'Desconto do iFood ainda é HIPÓTESE (não confirmado por Elvis); CMV/margem do canal iFood são estimativa.',
      resumo: data.resumo,
      pratos: data.products.filter((p) => !p.preparacao).map((p) => ({
        id: p.id, nome: p.name, tipo: p.kind, industrializado: !!p.industrializado, margemAlvo: p.marginTarget ?? null,
        completa: p.completa, faltas: p.faltas, temEstimativa: p.temEstimativa, ingredientesEstimados: p.ingredientesEstimados, cmvAlvo: p.cmvTarget,
        custoTotal: p.economics.total, custoPorPorcao: p.economics.costPerPortion, custoCompleto: p.economics.custoCompleto,
    custoEmbalagemPorPorcao: p.economics.custoEmbalagemPorPorcao ?? null,
        precoIdealWhatsApp: p.canais.whatsapp.precoIdeal, precoIdealIfood: p.canais.ifood.precoIdeal,
        whatsapp: p.canais.whatsapp, ifood: p.canais.ifood,
      })),
    });
  });

  // Atualizar o desconto total do iFood ditando por aqui (confirmado=true só com o valor real)
  app.put('/api/v1/fichas/config', apiKeyAuth, needScope('checklist'), async (req, res) => {
    const actor = req.integration.actor;
    const r = await setIfoodDiscount(pool, actor.companyId,
      req.body.descontoIfoodPct ?? req.body.ifoodDescontoPct ?? req.body.pct,
      req.body.confirmado ?? req.body.descontoIfoodConfirmado);
    await audit(actor, 'cmv_config', `desconto iFood ${r.ifoodDescontoPct}%${r.ifoodDescontoConfirmado ? ' (confirmado)' : ' (hipótese)'} (via integração)`);
    res.json({ ok: true, descontoIfoodPct: r.ifoodDescontoPct, descontoIfoodConfirmado: r.ifoodDescontoConfirmado });
  });

  // Ingredientes ditados pelo nome (aceita apelido da nota) -> formato interno
  async function ingredientesDitados(companyId, body) {
    const ings = Array.isArray(body.ingredientes || body.ingredients) ? (body.ingredientes || body.ingredients) : [];
    const out = [];
    for (const x of ings) {
      const item = x.itemId ? { id: x.itemId } : await findItem(companyId, x.item || x.nome || x.name);
      out.push({
        itemId: item.id,
        qtyNum: Number(x.quantidade ?? x.qtyNum ?? x.qty) || 0,
        qtyUnit: String(x.unidade || x.qtyUnit || x.unit || ''),
        quantity: String(x.quantidadeTexto || x.quantity || ''),
        perPortion: !!(x.embalagemPorPorcao || x.perPortion || x.embalagem),
      });
    }
    return out;
  }
  const fichaBody = async (companyId, body) => ({
    name: body.nome || body.name,
    yieldText: body.rendimentoTexto || body.yieldText || '',
    notes: body.observacoes || body.notes || '',
    yieldQty: body.rendimentoQtd ?? body.yieldQty,
    yieldUnit: body.rendimentoUnidade || body.yieldUnit,
    portionQty: body.porcaoQtd ?? body.portionQty,
    portionUnit: body.porcaoUnidade || body.portionUnit,
    cmvTarget: body.cmvAlvo ?? body.cmvTarget,
    kind: body.tipo ?? body.kind ?? body.productKind,
    marginTarget: body.margemAlvo ?? body.marginTarget,
    salePrice: body.precoWhatsApp ?? body.precoVenda ?? body.salePrice,
    salePriceIfood: body.precoIfood ?? body.precoVendaIfood ?? body.salePriceIfood,
    ingredients: await ingredientesDitados(companyId, body),
  });

  // Criar ficha; com "atualizarSeExistir": true, ficha de mesmo nome é atualizada (não duplica)
  app.post('/api/v1/fichas', apiKeyAuth, needScope('checklist'), async (req, res) => {
    const actor = req.integration.actor;
    const body = await fichaBody(actor.companyId, req.body);
    if (req.body.atualizarSeExistir) {
      const { rows } = await pool.query(
        'SELECT id FROM products WHERE company_id = $1 AND active AND lower(name) = lower($2) LIMIT 1',
        [actor.companyId, body.name || '']
      );
      if (rows[0]) {
        const { id, name } = await updateFicha(pool, actor.companyId, rows[0].id, body);
        await audit(actor, 'ficha_editada', `${name} (via integração)`);
        return res.json({ ok: true, id, nome: name, atualizada: true });
      }
    }
    const { id, name } = await createFicha(pool, actor.companyId, body);
    await audit(actor, 'ficha_criada', `${name} (via integração)`);
    res.status(201).json({ ok: true, id, nome: name, atualizada: false });
  });

  // Atualizar a ficha inteira ditando ingredientes e quantidades
  app.put('/api/v1/fichas/:id', apiKeyAuth, needScope('checklist'), async (req, res) => {
    const actor = req.integration.actor;
    const { id, name } = await updateFicha(pool, actor.companyId, req.params.id, await fichaBody(actor.companyId, req.body));
    await audit(actor, 'ficha_editada', `${name} (via integração)`);
    res.json({ ok: true, id, nome: name, atualizada: true });
  });

  // Abastecer aos poucos: mescla ingredientes ditados sem apagar os demais;
  // rendimento/porção/preço só mudam se forem informados. "remover": ["item"] tira ingrediente.
  app.put('/api/v1/fichas/:id/ingredientes', apiKeyAuth, needScope('checklist'), async (req, res) => {
    const actor = req.integration.actor;
    const removeItemIds = [];
    for (const nome of req.body.remover || req.body.remove || []) {
      removeItemIds.push((await findItem(actor.companyId, nome)).id);
    }
    const { id, name } = await mergeFichaIngredients(pool, actor.companyId, req.params.id, {
      name: req.body.nome || req.body.name,
      yieldText: req.body.rendimentoTexto || req.body.yieldText,
      notes: req.body.observacoes || req.body.notes,
      yieldQty: req.body.rendimentoQtd ?? req.body.yieldQty,
      yieldUnit: req.body.rendimentoUnidade || req.body.yieldUnit,
      portionQty: req.body.porcaoQtd ?? req.body.portionQty,
      portionUnit: req.body.porcaoUnidade || req.body.portionUnit,
      cmvTarget: req.body.cmvAlvo ?? req.body.cmvTarget,
      kind: req.body.tipo ?? req.body.kind ?? req.body.productKind,
      marginTarget: req.body.margemAlvo ?? req.body.marginTarget,
      salePrice: req.body.precoWhatsApp ?? req.body.precoVenda ?? req.body.salePrice,
      salePriceIfood: req.body.precoIfood ?? req.body.precoVendaIfood ?? req.body.salePriceIfood,
      ingredients: await ingredientesDitados(actor.companyId, req.body),
      removeItemIds,
    });
    await audit(actor, 'ficha_editada', `${name}: ingredientes abastecidos (via integração)`);
    const data = await loadFichas(pool, actor.companyId);
    res.json({ ok: true, id, nome: name, ficha: fichaJson(data.products.find((x) => x.id === id)) });
  });

  const producaoJson = (data) => ({
    data: data.date,
    producao: data.plan ? {
      id: data.plan.id, data: data.plan.date, observacoes: data.plan.notes,
      pratos: data.plan.items.map((i) => ({ ficha: i.name, quantidade: i.quantity })),
      tarefasGeradasEm: data.plan.tasksGeneratedAt,
      comprasGeradasEm: data.plan.purchasesGeneratedAt,
    } : null,
    necessidades: data.needs.map((n) => ({
      item: n.name, unidade: n.unit, precisa: n.need, estoque: n.stock,
      estoqueMinimo: n.stockMin, falta: n.missing, saldoApos: n.balanceAfter,
      situacao: n.status, usadosEm: n.usadosEm,
      custoNecessidade: n.needCost, custoFalta: n.missingCost,
    })),
    resumo: data.summary,
    fichasDisponiveis: data.products.map((p) => p.name),
  });

  app.get('/api/v1/producao', apiKeyAuth, needScope('checklist'), async (req, res) => {
    const date = isValidDate(req.query.data || req.query.date)
      ? (req.query.data || req.query.date) : addDays(todayISO(), 1);
    const data = await loadProduction(pool, req.integration.actor.companyId, date, { withCosts: true });
    res.json(producaoJson(data));
  });

  app.put('/api/v1/producao', apiKeyAuth, needScope('checklist'), async (req, res) => {
    const actor = req.integration.actor;
    const r = await upsertProduction(pool, { companyId: actor.companyId, actorId: actor.id, body: req.body });
    await audit(actor, 'producao_montada', `${r.date} (via integração): ${r.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}`);
    const data = await loadProduction(pool, actor.companyId, r.date, { withCosts: true });
    res.json({ ok: true, ...producaoJson(data) });
  });

  app.post('/api/v1/producao/:id/acoes', apiKeyAuth, needScope('tarefas'), async (req, res) => {
    const actor = req.integration.actor;
    if ((req.body.compras ?? req.body.purchases) && !req.integration.scopes.includes('compras')) {
      throw httpErr(403, 'Esta chave não tem permissão de compras');
    }
    const r = await generateActions(pool, {
      companyId: actor.companyId, actorId: actor.id, planId: req.params.id, body: req.body || {},
    });
    await audit(actor, 'producao_acoes', `${r.data} (via integração): ${r.tarefasCriadas} tarefa(s), ${r.comprasCriadas} compra(s)`);
    res.json({ ok: true, ...r });
  });


  // ----- financeiro (contas a pagar e a receber): lançar, editar, dar baixa, listar pendentes -----
  // Só a integração e os administradores enxergam; funcionário/supervisor não têm acesso.
  app.get('/api/v1/financeiro', apiKeyAuth, needFinanceiro, async (req, res) => {
    const data = await listEntries(pool, req.integration.actor.companyId, {
      today: todayISO(), tipo: req.query.tipo,
      situacao: req.query.situacao || 'pendentes', busca: req.query.busca, mes: req.query.mes,
      titularidade: req.query.titularidade,
    });
    res.json({ hoje: data.hoje, totais: data.totais, contas: data.contas });
  });

  // Compras por data (a mesma lista da tela Compras por data, dentro do
  // Financeiro): tudo que foi comprado no dia, PJ/PF separados, com total.
  app.get('/api/v1/financeiro/compras-dia', apiKeyAuth, needFinanceiro, async (req, res) => {
    res.json(await listPurchasesByDay(pool, req.integration.actor.companyId, {
      date: req.query.data || req.query.date,
      de: req.query.de, ate: req.query.ate, inicio: req.query.inicio, fim: req.query.fim,
      today: todayISO(),
    }));
  });

  // Lança uma conta (boleto etc.). Com "referencia", relançar a mesma conta não duplica.
  app.post('/api/v1/financeiro/contas', apiKeyAuth, needFinanceiro, async (req, res) => {
    const actor = req.integration.actor;
    const { entry, jaExistia } = await createEntry(pool, {
      companyId: actor.companyId, actorId: actor.id,
      body: { ...req.body, origem: req.body.origem || 'integracao' },
    });
    if (!jaExistia) {
      await audit(actor, 'conta_criada', `${entry.kind === 'receber' ? 'A receber' : 'A pagar'}: ${entry.counterpart || entry.description} R$ ${Number(entry.amount).toFixed(2)}${entry.due_date ? ` · vence ${entry.due_date}` : ''} (via integração)`);
    }
    res.status(jaExistia ? 200 : 201).json({ ok: true, jaExistia, conta: entryJson(entry, todayISO()) });
  });

  // Baixa pelo id ou pelo nome (fornecedor/descrição) da conta pendente: {"conta":"SPAL","data":"2026-12-19"}
  // ou {"contaId":"...","valorPago":685.84,"formaPagamento":"Pix"}. Ambíguo devolve as opções.
  app.post('/api/v1/financeiro/baixa', apiKeyAuth, needFinanceiro, async (req, res) => {
    const actor = req.integration.actor;
    let id = req.body.contaId || req.body.id;
    if (!id) {
      const achada = await findPendingEntry(pool, actor.companyId, req.body.conta || req.body.fornecedor || req.body.descricao, req.body.valor ?? req.body.valorPago);
      // Valor informado ajuda a escolher entre contas do mesmo fornecedor
      id = achada.id;
    }
    const entry = await settleEntry(pool, {
      companyId: actor.companyId, id, body: req.body || {}, today: todayISO(),
    });
    await audit(actor, 'conta_baixa', `${entry.kind === 'receber' ? 'Recebido' : 'Pago'}: ${entry.counterpart || entry.description} R$ ${Number(entry.paid_amount).toFixed(2)} em ${entry.paid_at} (via integração)`);
    res.json({ ok: true, conta: entryJson(entry, todayISO()) });
  });

  app.post('/api/v1/financeiro/:id/baixa', apiKeyAuth, needFinanceiro, async (req, res) => {
    const actor = req.integration.actor;
    const entry = await settleEntry(pool, {
      companyId: actor.companyId, id: req.params.id, body: req.body || {}, today: todayISO(),
    });
    await audit(actor, 'conta_baixa', `${entry.kind === 'receber' ? 'Recebido' : 'Pago'}: ${entry.counterpart || entry.description} R$ ${Number(entry.paid_amount).toFixed(2)} em ${entry.paid_at} (via integração)`);
    res.json({ ok: true, conta: entryJson(entry, todayISO()) });
  });

  app.post('/api/v1/financeiro/:id/desfazer-baixa', apiKeyAuth, needFinanceiro, async (req, res) => {
    const actor = req.integration.actor;
    const entry = await unsettleEntry(pool, { companyId: actor.companyId, id: req.params.id });
    await audit(actor, 'conta_baixa_desfeita', `${entry.counterpart || entry.description} (via integração)`);
    res.json({ ok: true, conta: entryJson(entry, todayISO()) });
  });

  // Edita conta já lançada pelo id, parcial: só muda o campo enviado (descricao,
  // fornecedor/contraparte, valor, vencimento, titularidade, observacoes).
  // A baixa já dada nunca é apagada pela edição.
  const editarConta = async (req, res) => {
    const actor = req.integration.actor;
    const { antes, entry } = await updateEntry(pool, {
      companyId: actor.companyId, id: req.params.id, body: req.body || {},
    });
    await audit(actor, 'conta_editada', `${editAuditText(antes, entry)} (via integração)`);
    res.json({ ok: true, conta: entryJson(entry, todayISO()) });
  };
  app.put('/api/v1/financeiro/:id', apiKeyAuth, needFinanceiro, editarConta);
  app.patch('/api/v1/financeiro/:id', apiKeyAuth, needFinanceiro, editarConta);

  // Anexos da conta (comprovante/nota/boleto/guia): o Muse anexa a imagem que
  // Elvis mandou à conta lançada/baixada. Id ou referência estável da conta;
  // mesma imagem/referência não duplica.
  app.get('/api/v1/financeiro/:id/anexos', apiKeyAuth, needFinanceiro, async (req, res) => {
    const actor = req.integration.actor;
    const entry = await findFinanceiroEntry(pool, actor.companyId, req.params.id);
    res.json({ contaId: entry.id, anexos: await listAnexos(pool, actor.companyId, entry.id) });
  });

  app.post('/api/v1/financeiro/:id/anexos', apiKeyAuth, needFinanceiro, async (req, res) => {
    const actor = req.integration.actor;
    const { entry, anexo, jaExistia } = await addAnexo(pool, {
      companyId: actor.companyId, actorId: actor.id,
      entryRef: req.params.id, body: req.body || {},
    });
    if (!jaExistia) {
      await audit(actor, 'conta_anexo', `${ANEXO_LABEL[anexo.tipo] || anexo.tipo} anexado: ${entry.counterpart || entry.description} R$ ${Number(entry.amount).toFixed(2)} (via integração)`);
    }
    res.status(jaExistia ? 200 : 201).json({ ok: true, jaExistia, contaId: entry.id, anexo });
  });

  // ----- vendas/repasse (Saipos, Anota Aí, iFood): ler o dia e lançar
  // fechamento sem duplicar. Com "referencia" estável (ex.:
  // saipos:2026-12-20:brilhante:janta), reimportar atualiza o mesmo
  // lançamento. Plataforma/unidade/forma de pagamento/taxas são opcionais.
  app.get('/api/v1/vendas', apiKeyAuth, needFinanceiro, async (req, res) => {
    const actor = req.integration.actor;
    res.json(await listSales(pool, actor.companyId, {
      date: req.query.data || req.query.date, today: todayISO(),
    }));
  });

  app.post('/api/v1/vendas', apiKeyAuth, needFinanceiro, async (req, res) => {
    const actor = req.integration.actor;
    const venda = await createSale(pool, {
      companyId: actor.companyId, actorId: actor.id,
      body: req.body || {}, today: todayISO(),
    });
    await audit(actor, venda.jaExistia ? 'venda_editada' : 'venda_registrada',
      `${venda.plataformaRotulo || venda.canalRotulo} ${venda.unidadeRotulo || ''} ${venda.turnoRotulo} ${venda.data}: bruto R$ ${venda.bruto.toFixed(2)} (via integração)`);
    res.status(venda.jaExistia ? 200 : 201).json({ ok: true, jaExistia: !!venda.jaExistia, venda });
  });

  // ----- presença: ler quem está e quem faltou, e marcar presença pelo nome -----
  // Marcar: { data?, nomes: ["kaua", ...] (ou nome), situacao?: "presente"|"ausente"|"falta",
  //           observacao? } — sem horário inventado: entrada/saída ficam vazias (ou as já
  // registradas). Quem já está marcado na mesma situação não é alterado. Nome que não
  // existe no cadastro (funcionários e freelancers ativos) derruba o pedido inteiro,
  // sem marcar ninguém pela metade.
  app.get('/api/v1/presenca', apiKeyAuth, needScope('presenca'), async (req, res) => {
    const companyId = req.integration.actor.companyId;
    const hoje = todayISO();
    const de = DATE_RE.test(req.query.de || '') ? req.query.de : hoje;
    const ate = DATE_RE.test(req.query.ate || '') ? req.query.ate : de;
    if (ate < de) throw httpErr(400, 'A data final deve ser igual ou depois da inicial');
    const dias = (new Date(ate) - new Date(de)) / 86400000 + 1;
    if (dias > 31) throw httpErr(400, 'Período máximo: 31 dias');
    const { rows } = await pool.query(
      `SELECT a.check_date, a.person_type, a.status, a.note, a.time_in, a.time_out,
              COALESCE(u.name, f.name) AS nome, COALESCE(u.role, 'freelancer') AS cargo
         FROM attendance a
         LEFT JOIN users u ON a.person_type = 'funcionario' AND u.id = a.person_id
         LEFT JOIN freelancers f ON a.person_type = 'freelancer' AND f.id = a.person_id
        WHERE a.company_id = $1 AND a.check_date BETWEEN $2 AND $3
        ORDER BY a.check_date, nome`,
      [companyId, de, ate]
    );
    const dia = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
    res.json({
      de, ate,
      registros: rows.map((r) => ({
        data: dia(r.check_date), nome: r.nome, tipo: r.person_type, cargo: r.cargo,
        situacao: r.status, observacao: r.note || '',
        entrada: r.time_in || '', saida: r.time_out || '',
      })),
    });
  });

  app.post('/api/v1/presenca', apiKeyAuth, needScope('presenca'), async (req, res) => {
    const actor = req.integration.actor;
    const companyId = actor.companyId;
    const data = req.body.data === undefined ? todayISO() : String(req.body.data || '');
    if (!DATE_RE.test(data) || !isValidDate(data)) throw httpErr(400, 'Data inválida');
    if (data > todayISO()) throw httpErr(400, 'Não dá para marcar presença em data futura');
    const situacao = String(req.body.situacao || 'presente');
    if (!['presente', 'ausente', 'falta'].includes(situacao)) throw httpErr(400, 'Situação inválida: presente, ausente ou falta');
    const observacao = String(req.body.observacao || '').trim().slice(0, 300);
    // Horário só quando informado (entrada/saída "HH:MM"); sem informar, fica vazio
    const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
    const cleanTime = (v, rotulo) => {
      if (v === undefined || v === null || v === '') return undefined;
      const t = String(v).trim();
      if (!TIME_RE.test(t)) throw httpErr(400, `Horário de ${rotulo} inválido: use o formato 10:30`);
      return t;
    };
    const entrada = cleanTime(req.body.entrada, 'entrada');
    const saida = cleanTime(req.body.saida, 'saída');
    const nomes = (Array.isArray(req.body.nomes) ? req.body.nomes : [req.body.nome])
      .map((n) => String(n || '').trim()).filter(Boolean);
    if (!nomes.length) throw httpErr(400, 'Informe quem veio: nomes: ["..."]');

    const { rows: users } = await pool.query(
      `SELECT id, name, role FROM users WHERE company_id = $1 AND active AND role IN ('admin','supervisor','user')`,
      [companyId]
    );
    const { rows: free } = await pool.query(
      'SELECT id, name, default_amount FROM freelancers WHERE company_id = $1 AND active',
      [companyId]
    );
    const cadastro = [
      ...users.map((u) => ({ id: u.id, nome: u.name, tipo: 'funcionario', cargo: u.role, valorPadrao: 0 })),
      ...free.map((f) => ({ id: f.id, nome: f.name, tipo: 'freelancer', cargo: 'freelancer', valorPadrao: Number(f.default_amount) || 0 })),
    ];
    const pessoas = nomes.map((nome) => {
      const achados = cadastro.filter((p) => normalizeName(p.nome) === normalizeName(nome));
      if (!achados.length) throw httpErr(404, `Não achei "${nome}" no cadastro de funcionários e freelancers`);
      if (achados.length > 1) throw httpErr(409, `Mais de uma pessoa chamada "${nome}" no cadastro; marque pela tela do app`);
      return achados[0];
    });

    const marcados = [];
    for (const p of pessoas) {
      const { rows: atual } = await pool.query(
        'SELECT status, amount, note, time_in, time_out FROM attendance WHERE company_id = $1 AND check_date = $2 AND person_type = $3 AND person_id = $4',
        [companyId, data, p.tipo, p.id]
      );
      const antes = atual[0] || null;
      if (antes && antes.status === situacao && entrada === undefined && saida === undefined) {
        marcados.push({ nome: p.nome, tipo: p.tipo, cargo: p.cargo, situacao, jaMarcado: true, observacao: antes.note || '', entrada: antes.time_in || '', saida: antes.time_out || '' });
        continue;
      }
      const valor = antes ? Number(antes.amount) || 0 : p.valorPadrao;
      const nota = observacao || (antes ? antes.note || '' : '');
      await pool.query(
        `INSERT INTO attendance (id, company_id, check_date, person_type, person_id, status, amount, note, time_in, time_out, marked_by, marked_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now())
         ON CONFLICT (company_id, check_date, person_type, person_id) DO UPDATE SET
           status = EXCLUDED.status, amount = EXCLUDED.amount, note = EXCLUDED.note,
           time_in = EXCLUDED.time_in, time_out = EXCLUDED.time_out,
           marked_by = EXCLUDED.marked_by, marked_at = now()`,
        [crypto.randomUUID(), companyId, data, p.tipo, p.id, situacao, valor, nota,
         entrada !== undefined ? entrada : antes ? antes.time_in || '' : '',
         saida !== undefined ? saida : antes ? antes.time_out || '' : '', actor.id]
      );
      await audit(actor, 'presenca_marcada', `${p.nome} ${data}: ${situacao}${nota ? ` (${nota})` : ''} (via integração)`);
      marcados.push({ nome: p.nome, tipo: p.tipo, cargo: p.cargo, situacao, jaMarcado: !!(antes && antes.status === situacao), observacao: nota, entrada: entrada !== undefined ? entrada : antes ? antes.time_in || '' : '', saida: saida !== undefined ? saida : antes ? antes.time_out || '' : '' });
    }
    res.status(201).json({ ok: true, data, marcados });
  });

  // ----- tarefas: criar uma tarefa (responsável pelo nome, ou setor) -----
  app.post('/api/v1/tarefas', apiKeyAuth, needScope('tarefas'), async (req, res) => {
    const actor = req.integration.actor;
    let assignedUserId = null;
    if (req.body.responsavel) {
      const nome = String(req.body.responsavel).trim();
      const { rows } = await pool.query(
        `SELECT id, name FROM users WHERE company_id = $1 AND active AND role IN ('admin','supervisor','user') AND lower(name) = lower($2)`,
        [actor.companyId, nome]
      );
      if (!rows[0]) throw httpErr(404, `Funcionário não encontrado: ${nome}`);
      assignedUserId = rows[0].id;
    }
    const v = validateTask({
      title: req.body.titulo,
      details: req.body.detalhes,
      sector: req.body.setor,
      assignedUserId,
      startDate: req.body.data || todayISO(),
      recurrence: req.body.repeticao || 'none',
      urgent: req.body.urgente,
      endDate: req.body.dataFim,
    });
    await assertAssignee(pool, actor.companyId, v.assignedUserId);
    await upsertTaskType(pool, actor.companyId, v.title, v.details);
    const { rows } = await pool.query(
      `INSERT INTO tasks (id, company_id, title, details, sector, assigned_user_id, start_date, recurrence, urgent, end_date)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [crypto.randomUUID(), actor.companyId, v.title, v.details, v.sector, v.assignedUserId, v.startDate, v.recurrence, v.urgent, v.endDate]
    );
    await audit(actor, 'tarefa_integracao', v.title);
    res.status(201).json({ ok: true, id: rows[0].id, titulo: v.title });
  });

  // Marca "tem" ou "comprar" (ou limpa com marcacao = null)
  app.put('/api/v1/checklist', apiKeyAuth, needScope('checklist'), async (req, res) => {
    const actor = req.integration.actor;
    const item = await findItem(actor.companyId, req.body.item);
    const date = DATE_RE.test(req.body.data || '') ? req.body.data : todayISO();
    const marcacao = req.body.marcacao === undefined ? null : req.body.marcacao;
    if (marcacao !== null && !['tem', 'comprar'].includes(marcacao)) throw httpErr(400, 'Marcação inválida (use tem, comprar ou null)');
    if (item.kind === 'tarefa' && marcacao === 'comprar') throw httpErr(400, 'Tarefa não gera compra');
    const { rows: sent } = await pool.query(
      'SELECT 1 FROM checks WHERE item_id = $1 AND check_date = $2 AND confirmed_at IS NOT NULL AND NOT bought',
      [item.id, date]
    );
    if (sent[0]) throw httpErr(409, `${item.name} já foi enviado para compra e ainda não foi comprado`);
    if (marcacao === null) {
      await pool.query('DELETE FROM checks WHERE item_id = $1 AND check_date = $2', [item.id, date]);
      await audit(actor, 'desmarcou', `${item.name} (${date})`);
      return res.json({ ok: true });
    }
    const qty = String(req.body.quantidade || '').slice(0, 80);
    const note = String(req.body.observacao || '').slice(0, 300);
    await pool.query(
      `INSERT INTO checks (id, company_id, item_id, check_date, status, qty, note, checked_by, checked_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now())
       ON CONFLICT (item_id, check_date) DO UPDATE SET
         status=EXCLUDED.status, qty=EXCLUDED.qty, note=EXCLUDED.note, bought=FALSE, bought_by=NULL, bought_at=NULL,
         checked_by=EXCLUDED.checked_by, checked_at=now(), confirmed_at=NULL, confirmed_by=NULL, sent_at=NULL`,
      [crypto.randomUUID(), actor.companyId, item.id, date, marcacao, qty, note, actor.id]
    );
    await audit(actor, 'marcou', `${item.name} → ${marcacao} em ${date}`);
    res.json({ ok: true });
  });

  // ----- livro de ocorrências: registrar reclamação e consultar (administração) -----
  // Com "referencia" estável, relançar o mesmo caso não duplica.
  app.post('/api/v1/ocorrencias', apiKeyAuth, needOcorrencias, async (req, res) => {
    const actor = req.integration.actor;
    const { occurrence, jaExistia } = await createOccurrence(pool, actor, req.body || {}, audit);
    res.status(jaExistia ? 200 : 201).json({ ok: true, jaExistia, ocorrencia: occurrence });
  });

  app.get('/api/v1/ocorrencias', apiKeyAuth, needOcorrencias, async (req, res) => {
    res.json(await listOccurrences(pool, req.integration.actor.companyId, req.query));
  });

  // ----- energia e água: monitoramento mensal (administração) -----
  // Idempotente por empresa + tipo + competência: relançar o mês atualiza.
  app.get('/api/v1/utilidades', apiKeyAuth, needUtilidades, async (req, res) => {
    res.json(await listReadings(pool, req.integration.actor.companyId, req.query));
  });

  app.post('/api/v1/utilidades', apiKeyAuth, needUtilidades, async (req, res) => {
    const actor = req.integration.actor;
    const { lancamento, jaExistia } = await upsertReading(pool, actor, req.body || {}, audit);
    res.status(jaExistia ? 200 : 201).json({ ok: true, jaExistia, lancamento });
  });

  app.get('/api/v1/utilidades/:id/anexos', apiKeyAuth, needUtilidades, async (req, res) => {
    const actor = req.integration.actor;
    res.json({ lancamentoId: req.params.id, anexos: await listUtilidadeAnexos(pool, actor.companyId, req.params.id) });
  });

  app.post('/api/v1/utilidades/:id/anexos', apiKeyAuth, needUtilidades, async (req, res) => {
    const actor = req.integration.actor;
    const { anexo, jaExistia } = await addUtilidadeAnexo(pool, {
      companyId: actor.companyId, actorId: actor.id,
      readingId: req.params.id, body: req.body || {},
    });
    if (!jaExistia) await audit(actor, 'utilidade_anexo', `${anexo.tipo} anexado em lançamento de energia/água (via integração)`);
    res.status(jaExistia ? 200 : 201).json({ ok: true, jaExistia, anexo });
  });
}

module.exports = { registerIntegrationRoutes, SCOPES };
