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
