# Replicar alterações em outra instalação

Registro das mudanças para alimentar o mesmo programa em outro restaurante.
Regra genérica do programa fica separada do dado de cada restaurante
(produtos, preços, embalagens e metas são de cada instalação).

## v2.59.0 — Manipulados x Industrializados + desconto do iFood compacto (24/12/2026)

### Regra genérica
- Todo produto tem classificação explícita e editável (`products.product_kind`):
  `manipulado` (a cozinha faz, com receita/rendimento/porção/CMV),
  `industrializado` (comprado pronto, sem fabricação nem receita: só preço de
  compra, preço de venda, margem e preço ideal por canal) ou `preparacao`
  (componente de receita, fora dos vendáveis, sem preço de venda).
- Industrializado precifica por margem alvo sobre o líquido
  (`products.margin_target`, padrão 40%): preço ideal bruto =
  custo da unidade ÷ (1 − margem alvo) ÷ (1 − desconto do canal).
  Custo da unidade = preço de compra do item pronto + embalagem de expedição.
- Custo de compra faltante é pendência nomeada ("sem preço de compra"),
  nunca zero; industrializado não cobra rendimento/porção, não mostra
  receita e não entra na produção planejada.
- As visões são separadas com contadores e somam o total de produtos
  (manipulados + industrializados + preparações), sem sumir nem duplicar.
- Backfill de instalação existente marca só os conhecidos e só onde a
  classificação está vazia; escolha manual posterior nunca é desfeita.
  Em outro restaurante, ajustar a lista de nomes conhecidos do backfill
  (`server/db.js`) ou classificar pelo formulário (Tipo do produto).
- Bloco "Desconto total do iFood" compacto: só apresentação
  (`.ifood-desconto*` em `public/style.css`); valor/cálculo/salvar iguais.

### Arquivos
`server/db.js` (colunas + backfill), `server/fichas.js` (cálculo, faltas,
contadores, classificação editável), `server/cardapio-fichas.js` (seed marca
revenda/pururuca como industrializado), `server/producao.js` (industrializado
fora da produção), `server/integracoes.js` (`tipo`/`margemAlvo` na API),
`public/app.js` (grupos com contador, painel separado, formulário por tipo),
`public/style.css`, `tests/api.test.js`, `server/changelog.js`, `package.json`.

### Verificação
`npm test` — 83/83, incluindo o teste "industrializado separado do
manipulado" (sem custo zero, margem/ideal por canal, fora da produção,
classificação editável) e os contadores do seed do cardápio.

## v2.60.0 — Piloto sobá por tamanho + mercado de concorrentes (24/12/2026)

### Regra genérica
- Tela de resultado agrupada por tamanho primeiro (Grande, Médio,
  Pequeno; Família e "tamanho a confirmar" só quando há produto vendável
  neles), cada sabor com custo, preço atual, preço ideal e CMV próprios —
  agrupamento é só visual, nunca média entre sabores/tamanhos. A soma dos
  grupos fecha com o total de variações vendáveis, sem sumir nem duplicar.
- Variação lida do nome do produto ("Sobá <Sabor> <P|M|G|Família>
  <volume>"); preparação, combo e adicional/extra ficam fora do piloto.
  Produto sem tamanho no nome cai em "tamanho a confirmar", visível, em
  vez de sumir. Em outro restaurante, cadastrar as variações nesse padrão
  de nome (ou adaptar `parseSobaVariation` em `server/mercado.js`).
- Observações de mercado por variação em `market_observations`
  (migração idempotente em `server/db.js`): concorrente, produto
  equivalente, tamanho/sabor, preço normal, promocional separado,
  data/hora, fonte/URL, critério de equivalência e observação.
  Média/menor/maior/posição/`n`/última busca são derivados na leitura:
  só preço normal, última coleta por concorrente. Sem observação =
  "aguardando busca", nunca zero. Mercado compara só o iFood; a visão
  direta não tem coluna de mercado.
- Permissão: tela e API de mercado exigem a permissão de preços; a
  integração exige o novo escopo `precos` da chave. Sem permissão, os
  valores não vazam nem em `GET /api/fichas`.
- Protocolo da busca semanal em `docs/PROTOCOLO-BUSCA-MERCADO-SEXTA.md`
  (amostra fixa, equivalente mesmo tamanho/sabor, normal x promoção, sem
  entrega, fonte/data, `n` explícito) com a rota e os campos da API.

### Dado da Caldin (não vai no código)
- Sabores/tamanhos de sobá cadastrados, a lista dos 15 concorrentes perto
  da Brilhante e os preços coletados. Nenhum preço de venda, custo ou
  receita foi alterado nesta versão.

### Arquivos
`server/mercado.js` (parser, agrupamento, resumo, validação e rotas),
`server/db.js` (tabela `market_observations`), `server/fichas.js`
(resumo por produto, `sobaPiloto`, `GET /api/fichas/soba`, sem vazar sem
permissão), `server/app.js`, `server/integracoes.js` (escopo `precos`),
`public/app.js` (seção piloto iFood x direto, escopo na tela de chaves),
`public/style.css`, `docs/PROTOCOLO-BUSCA-MERCADO-SEXTA.md`,
`tests/api.test.js`, `server/changelog.js`, `package.json`.

### Verificação
`npm test` incluindo: agrupamento 3 tamanhos x 6 sabores = 18 sem
duplicar/sumir (mais Família em grupo próprio), média/menor/maior/
posição/`n` com última coleta por concorrente e promoção fora da média,
"aguardando busca" sem zero, direto sem mercado e permissão da API
(tela e integração).


## v2.61.0 — Sobá 6 sabores x 3 tamanhos + bônus omelete (24/12/2026)

- Regra genérica: família com sabores x tamanhos vira uma variação por
  combinação (custo/preço/CMV próprios, agrupamento visual por tamanho,
  sem média entre sabores). Bônus/opcional sem preço extra fica fora
  dos sabores, em `product_bonuses` (preço definido zero, quantidade
  extra por tamanho, custo adicional como pendência até ligar a
  preparação). Migração de cadastro idempotente por marcador em
  `app_migrations`, completa só campo vazio e nunca sobrescreve edição
  manual; produto genérico antigo é mantido como pendência visível.
- Dado da Caldin (não vai para outra instalação): sabores Bovino,
  Suíno, Frango, Camarão, Shitake e Sem Carne; tamanhos P 500ml /
  M 800ml / G 1,1L; preços dos cardápios Saipos/iFood lidos em
  19/12/2026 (sem fonte = pendência); quantidades de referência da
  base por tamanho; yakisoba com 4 tamanhos.
- Arquivos: `server/soba-variacoes.js` (cadastro), `server/db.js`
  (tabela `product_bonuses` + chamada da migração), `server/mercado.js`
  (ordem dos sabores, bônus fora dos vendáveis), `server/fichas.js` e
  `public/app.js` (bônus na tela/API do piloto).

- Complemento v2.61.0: `server/familias-tamanhos.js` guarda a regra de
  tamanhos por família (sobá 3, yakisoba/yakimeshi 4, caldos/moqueca/
  bobó/dobradinha P e G 1 litro), cadastra moqueca/bobó/dobradinha
  P/G e yakimeshi P/M/G/GG com preço de fonte datada e agrupa a tela
  de resultado por família/tamanho sem duplicar/sumir. Caldo G 1 litro
  por sabor é próxima passada (preço varia por sabor).

## v2.62.0 — Fichas técnicas abastecidas + referência provisória (24/12/2026)

### Regra genérica
- Sub-receita de verdade: `product_ingredients` aceita insumo
  (`component_type='receita'`), preparação (`'preparacao'`,
  `sub_product_id`) ou embalagem por porção (`'embalagem'`), exatamente
  um de `item_id`/`sub_product_id`. Cálculo recursivo produto ->
  preparação -> insumo, com rejeição de ciclo ao salvar e na leitura;
  compra nova do insumo recalcula todas as fichas que o usam, inclusive
  através das preparações. Produção planejada explode até o insumo.
  Conversão kg<->litro com densidade 1 só para óleo/shoyo/molho (fichas
  antigas); outras famílias não convertem e viram pendência nomeada.
- `products.recipe_estimated` marca receita estimada/provisória (selo na
  tela; não baixar preço nem subir sem confirmar com a cozinha).
  `catalog_key` estável em produtos e itens para seed/importação não
  duplicar quando o nome muda.
- Preço de referência provisório em `product_price_references` (produto,
  canal direto/ifood, preço, fonte obrigatória, nota, n, faixa,
  data, `superseded_at`): só aparece rotulado "provisório —
  média/referência de mercado, confirmar preço nosso" quando o preço
  atual do canal está vazio; CMV contra ele é marcado provisório.
  Lançar o preço real marca `superseded_at` (histórico fica) sem tocar
  `market_observations`. Sem fonte equivalente datada, nenhuma
  referência é criada — fica "aguardando busca/preço nosso a confirmar".
  Endpoint: `POST /api/admin/fichas/:id/preco-referencia` (permissão
  `precos`; sem permissão nada vaza na API).
- Bônus (`product_bonuses.preparation_product_id`) ligado à preparação:
  custo adicional por tamanho = quantidade extra x custo unitário da
  preparação, provisório enquanto houver custo estimado; preço do bônus
  é zero definido, nunca custo faltante.
- Seed de fichas idempotente por marcador, só completa vazio: preço,
  quantidade, custo e classificação manuais nunca são sobrescritos;
  rodar de novo não duplica produto/componente. Custo real datado entra
  em `items.cost` só sem compra; referência antiga entra em
  `items.market_cost` rotulada só se ambos vazios; sem custo é pendência
  nomeada, nunca zero. Backup (`npm run backup`) inclui as tabelas
  novas antes de qualquer seed em produção.

### Dado da Caldin (não vai para outra instalação)
- `server/fichas-iniciais-dados.json`: recorte do catálogo local
  (fichas antigas + cardápios Saipos/iFood 19/12/2026 + custos reais do
  Elvis 22/12/2026) — sobá 18, caldos 8 sabores P/G, moqueca/bobó/
  dobradinha P/G, yakimeshi 4, yakisoba 56 variações, 26 preparações,
  93 insumos (9 custos reais, 82 referências antigas, 2 sem custo:
  pote HF500 e batata palha). Em outra instalação, gerar o JSON do
  catálogo daquele restaurante ou cadastrar pela tela.
- Embalagem: um conjunto só, o do catálogo (pote pedido já com tampa +
  kits + hashi/sachê/sacola/lacre/adesivo/guardanapo); linhas de tampa
  avulsa/colher/garfo/marmitex do cadastro anterior são removidas só
  nos produtos semeados para não contar tampa 2x.
- Preços faltantes sem média equivalente verificável em Campo Grande
  (busca 24/12/2026) ficaram sem referência: sobá camarão direto, sem
  carne iFood, shitake direto e iFood M/G, yakimeshi GG direto,
  yakisoba bovino iFood. Única observação datada equivalente: sobá
  tradicional direto do Hikari Ya R$ 40/46/55 (n=1, volume não
  declarado, crawl 19/12/2026), registrada em `market_observations`
  no produto genérico, sem fingir média de 15. Snippets antigos
  (Kyoodai/Sumida iFood) não foram lançados como preço/média atual.

### Arquivos
`server/db.js` (schema), `server/fichas.js` (recursão, referência,
bônus, permissão), `server/fichas-iniciais.js` +
`server/fichas-iniciais-dados.json` (seed/dado), `server/producao.js`
(explosão recursiva), `scripts/backup.js`, `public/app.js` (selos,
referência rotulada, sub-receita preservada no formulário),
`tests/api.test.js`, `server/changelog.js`, `package.json`.

### Verificação
`npm test` 89/89, incluindo sub-receita recursiva/ciclo/compra que
recalcula via preparação, referência rotulada/substituível/sem fonte
não cria/sem vazar, receita estimada provisória, shitake sem receita
incompleto sem zero, bônus omelete com custo e preço 0, seed 2x sem
duplicar nem sobrescrever manual e contadores fechando nas duas
empresas.

## v2.63.0 — Fechamento do dia (Saipos + 2 contas iFood + Anota Aí)

### Regra genérica do programa
- Nova tela no Financeiro (PJ, só administradores): "🧾 Fechamento do
  dia", abrindo pelo veredito (faturamento, nosso líquido iFood,
  diferenças de caixa e pendências). Especificação operacional completa
  em `docs/FECHAMENTO-DO-DIA.md`.
- Quatro fontes separadas por dia/empresa, sem somar duplicado:
  (1) Saipos, fechamento de caixa (total, formas de pagamento, dinheiro
  esperado x contado, sangria, situação do caixa, confronto da
  maquininha); (2) e (3) iFood em DUAS contas distintas (ex.: loja A e
  loja B, logins separados), uma linha por conta/dia com pedidos, bruto,
  desconto da loja, desconto da plataforma, bônus, entrega, taxas,
  promoções da loja, serviços, ajustes e descontos do pagador da
  plataforma; (4) sistema de pedidos próprio (ex.: Anota Aí) como ORIGEM
  cujas vendas um robô copia para o PDV.
- Líquido iFood do dia = bruto − desconto da loja − taxas/comissões −
  promoções/cupons da loja − serviços + bônus + ajustes − descontos do
  iFood Pago. Contrato full service: entrega é coluna informativa e
  NUNCA entra na fórmula. Componente sem fonte = líquido não calcula e
  vira pendência nomeada (zero só se lançado como zero).
- Robô de cópia: a origem NUNCA soma no consolidado
  (`consolidado = total do PDV`); a linha da origem é conferência
  origem x cópia e o que faltou copiar é a pendência "robô não copiou".
- Lançamento ocasional na origem (balcão): dia sem lançamento é "sem
  lançamento hoje", situação normal — nunca pendência, nunca zero
  escondido; pendência só se a leitura falhar.
- "Em aberto" = caixa não fechado, diferença sem justificativa,
  maquininha sem confronto, qualquer conta iFood sem leitura, origem
  sem leitura ou cópia do robô não conferida.
- Lançamento manual estruturado, idempotente por referência de origem;
  importação automática é integração futura (não há API das fontes
  neste sistema).

### Arquivos
`server/fechamento-dia.js` (novo: validação, cálculo, veredito, API),
`server/db.js` (tabelas `daily_cash_closings`, `daily_ifood_closings`,
`daily_anotaai_closings`), `server/app.js` (registro das rotas),
`public/app.js` (subaba, veredito, formulários), `public/sw.js` (cache),
`docs/FECHAMENTO-DO-DIA.md` (novo), `tests/api.test.js`,
`server/changelog.js`, `package.json`.

### Dado do negócio (não vai para outra instalação)
- Contas iFood: `caldin` (Caldos Caldin) e `oyakisoba` (Ôyakisoba),
  logins separados. Relatório diário ao Elvis às 23h20
  America/Campo_Grande (agendamento no chat principal, não no código).
- Ôyakisoba aparece zerado no Saipos: tratar por loja/empresa, nunca
  atribuir valores do Caldin ao Ôyakisoba.

## v2.64.0 — Custos informados: HF500 por tamanho, batata palha e camarão peso cru

### Regra genérica do programa
- Custo informado pelo dono (sem compra registrada) entra como custo
  atual com fonte datada ("informado pelo <dono> em <data>"), só se o
  item estiver sem custo real e sem compra registrada; a primeira compra
  registrada substitui. Nunca fingir compra.
- Embalagem vendida em pacote: registrar preço do pacote e quantidade
  por pacote na fonte, e lançar o custo unitário calculado (pacote ÷
  quantidade). Se a embalagem tem parte separada (pote + tampa), o custo
  do conjunto é a soma dos unitários, com a composição na fonte.
- Embalagem que acompanha o prato pode ter quantidade por tamanho:
  declarar a regra (ex.: 1 unidade no tamanho menor, 2 no tamanho de
  litro) e corrigir as fichas por ela. Correção declarada só se aplica
  enquanto a ficha ainda guarda o valor antigo que ela corrige; edição
  manual posterior é respeitada.
- Ingrediente com rendimento de preparo (fritura, cozimento): a ficha
  declara se a quantidade da receita é o peso CRU ou o peso
  SERVIDO/frito. Peso cru custeia direto pelo preço do kg cru, sem
  conversão — o rendimento fica registrado como regra de preparo. A
  conversão (servido ÷ rendimento) só se aplica a ficha cuja quantidade
  esteja declarada em peso servido; ao encontrar uma, sinalizar o
  critério na ficha em vez de converter silenciosamente. Rendimentos
  conhecidos ficam documentados junto dos custos (ex.: macarrão cru
  dobra ao cozinhar = rendimento 2,0; camarão ao fritar rende 0,40).
- Divergência de porção entre canais (ex.: mesmo produto com volumes
  diferentes em dois cardápios) fica sinalizada na nota da ficha com a
  leitura do dono; não é resolvida silenciosamente.

### Arquivos
`server/custos-elvis-24-12.js` (novo: migração única
`custos-elvis-hf500-batata-camarao-v1` — lança os custos, corrige as
quantidades guardadas pelo valor antigo e sinaliza os critérios),
`server/db.js` (chama a migração após o seed das fichas),
`server/fichas-iniciais-dados.json` (custos e quantidades já nascem
certos em instalação nova), `tests/api.test.js`, `server/changelog.js`,
`package.json`.

### Dado do negócio (não vai para outra instalação)
- Pote HF500 (potinho do arroz cozido): pote R$ 22,35/pacote com 50
  (R$ 0,447) + tampa R$ 13,75/pacote com 50 (R$ 0,275) = R$ 0,722 o
  conjunto; 1 potinho no P e 2 no G 1 litro de moqueca, dobradinha,
  karê e bobó; arroz extra = 1. Informado pelo Elvis em 24/12/2026.
- Batata palha: R$ 39,00/kg (Elvis, 24/12/2026); bobó usa 45 g por
  potinho — P 0,045 kg (R$ 1,76), G 0,090 kg (R$ 3,51).
- Camarão: R$ 70,00/kg (Elvis, 24/12/2026); fichas em peso cru;
  rendimento de fritura 40% só como regra de preparo.
- Bobó menor tratado pelo Elvis como pote de 500; divergência Saipos
  700ml x iFood 500ml sinalizada, não resolvida.

## v2.65.0 — Fechamento do dia pela API de integração

### Regra genérica do programa
- Recurso que a rotina automática precisa escrever não pode depender só
  do login de tela: exponha as mesmas operações na API de integração
  (`/api/v1/...`), reusando o MESMO serviço/validadores das rotas de
  administrador — nunca uma segunda lógica que possa divergir.
- Escopo novo dedicado (`fechamento`) + aceite do escopo legado
  correlato (`financeiro`) para a chave já existente não travar: sem
  nenhum dos dois, 403; sem chave, 401. Supervisor sem chave não escreve
  por essa rota.
- Escrita idempotente pela mesma referência estável da tela: relançar
  atualiza, nunca duplica. A leitura de conferência é a mesma função que
  monta o veredito da tela.

### Arquivos
`server/integracoes.js` (escopo novo, guarda e rotas
`GET/POST /api/v1/fechamento-dia...`), `server/fechamento-dia.js`
(exporta `saveCash/saveIfood/saveAnotaai`), `tests/api.test.js`,
`server/changelog.js`, `package.json`, `docs/FECHAMENTO-DO-DIA.md`.

### Dado do negócio (não vai para outra instalação)
- Primeiro fechamento lançado pela integração: 23/12/2026 (leitura das
  plataformas em 24/12/2026), empresa Caldos Caldin – Brilhante.
  Veredito EM ABERTO, faturamento Saipos R$ 5.102,54.

## v2.66.0 — Fechamento de caixa no menu principal, comparador por loja e caixas de verificação

### Regra genérica do programa
- Ferramenta de uso diário e de primeiro nível ganha item próprio no menu
  principal, mesmo que a tela já exista dentro de outra área; na área
  antiga fica só um atalho secundário para a mesma tela/rota (uma única
  implementação, duas entradas).
- Comparador de fechamento: eleja UMA fonte como referência oficial (a
  que a equipe usa para entregar o fechamento) e bata as demais contra
  ela, por unidade/loja, sempre separadas e explícitas; consolidado só
  como visão extra. Diferença calculável aparece com número; o que não
  dá para calcular aparece como pendência nomeada — nunca zero escondido
  e nunca atribuição por chute (registro sem loja identificada no rótulo
  vira pendência nomeada).
- Fonte que é ORIGEM de outra (cópia automática entre sistemas) nunca
  soma no comparador/consolidado: a diferença dela é o que a cópia não
  levou, não um segundo faturamento.
- Checklist de verificação de fechamento: itens marcáveis persistidos por
  dia e por unidade, com aplicabilidade por unidade (item que não se
  aplica a uma unidade simplesmente não existe para ela). Item resolvido
  = marcado OU justificado. O veredito "fechado" exige fontes batidas E
  verificações resolvidas; o que falta vira pendência nomeada por
  unidade.

### Arquivos
`public/app.js` (aba própria `fechamentocaixa` no menu do administrador,
blocos Comparador e Verificação na tela do fechamento, ações
`fechCheck`/`fechCheckJust`, HOWTO), `public/style.css` (`.fech-check-row`),
`public/sw.js` (cache v84), `server/fechamento-dia.js` (`STORE_DEFS`,
`CHECK_DEFS`, `storeKeyOf`, `buildComparador`, `loadChecks`, `saveCheck`,
rota `POST /api/admin/fechamento-dia/verificacoes`, veredito integrando
comparador e verificações), `server/db.js` (tabela
`daily_closing_checks`), `tests/api.test.js`, `server/changelog.js`,
`package.json`, `docs/FECHAMENTO-DO-DIA.md`.

### Dado do negócio (não vai para outra instalação)
- Lojas do comparador: Caldin e Ôyakisoba (chaves `caldin`/`oyakisoba`);
  Anota Aí só existe na Caldin. Ôyakisoba não tem caixa Saipos próprio: as
  vendas dela rodam dentro da sessão Saipos da Caldin (96401).
- Referência oficial do fechamento: caixa do Saipos, porque é nele que os
  recepcionistas se baseiam para entregar o fechamento da noite ao Elvis.
- Itens de verificação definidos pelo Elvis em 25/12/2026: dinheiro
  contado confere; maquininha conferida; iFood batido; Anota Aí batido /
  robô conectado; pagamentos identificados (sem "pagamento não
  cadastrado" pendente).
