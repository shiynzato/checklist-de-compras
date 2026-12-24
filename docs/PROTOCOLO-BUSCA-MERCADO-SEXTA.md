# Protocolo da busca de mercado de sexta-feira

Piloto: sobá agrupado por tamanho (Grande, Médio, Pequeno; Família e
"tamanho a confirmar" quando houver produto vendável nesses grupos).
Variações oficiais (Elvis, 24/12/2026): 6 sabores — Bovino, Suíno,
Frango, Camarão, Shitake e Sem Carne — x 3 tamanhos (P 500ml, M 800ml,
G 1,1L) = 18 linhas. Yakisoba tem 4 tamanhos (P/M/G/GG); sobá, 3.
"Omelete em dobro" é bônus sem preço extra, não é sabor: não coletar
mercado para ele nem criar linha própria.
A busca alimenta a coluna de mercado da visão iFood em
**Fichas técnicas → Resultado e preços → Piloto Sobá por tamanho**.
Mercado compara **só o iFood**; o canal direto não tem coluna de mercado.

## Quem entra na amostra

- **15 restaurantes fixos**, estabelecidos e bem avaliados, perto da
  unidade Brilhante (Campo Grande/MS). A lista é fixa para a média ser
  comparável semana a semana; troca de restaurante da lista só com
  registro do motivo.
- Excluir: Caldin Caldos e Ôyakisoba (nós mesmos), duplicados do mesmo
  restaurante (vale um cadastro por restaurante), restaurantes muito
  novos (começaram neste ano / sem histórico de avaliação) e quem não
  vende produto equivalente.
- O `n` mostrado na tela é o número de restaurantes com coleta vigente
  para aquela variação — nunca presumir 15 quando a coleta achou menos.

## O que coletar, por variação (sabor × tamanho)

- Produto **equivalente**: mesmo tamanho e mesmo sabor entre os 6
  oficiais (ex.: Sobá Camarão G compara com sobá grande de camarão;
  Sem Carne compara com sobá sem carne/vegetariano equivalente,
  registrando o critério; sem equivalente exato, não coletar aquela
  variação). Mapear cada coleta para o productId da variação
  `Sobá <Sabor> <P|M|G> <volume>` correspondente.
- **Preço normal** (de prateleira, sem promoção) — é ele que entra na
  média, no menor e no maior.
- **Preço promocional separado**, quando houver: registrado à parte,
  nunca misturado na média.
- **Sem taxa de entrega** e sem cupom: só o preço do produto.
- **Fonte/URL** de onde o preço foi visto e **data/hora da coleta**,
  obrigatórios. Preço sem fonte não entra.
- Critério de equivalência e observação livre quando algo fugir do padrão
  (ex.: tamanho anunciado em ml diferente, proteína trocada).

## Como o sistema calcula

- Vale a **última coleta de cada concorrente** para a variação: coletar
  de novo na sexta seguinte substitui a anterior na média, sem duplicar
  o restaurante.
- Média, menor, maior, `n`, data da última busca e "onde estamos"
  (% abaixo/acima da média e posição entre concorrentes + nós) são
  derivados das observações — não se digita média pronta.
- Sem observação, a linha mostra **"aguardando busca"**, sem zero e sem
  número inventado.
- Cada sabor/tamanho mantém custo, preço atual, preço ideal e CMV
  próprios; não há média entre sabores ou tamanhos.

## Como registrar (API)

Permissão: tela exige a permissão **preços**; integração exige chave com
escopo **`precos`** (criar/revogar em Integrações, só administrador).
Sem essa permissão os valores de mercado não aparecem nem pela API.

```http
POST /api/v1/mercado/observacoes
X-Api-Key: <chave com escopo precos>
Content-Type: application/json

{
  "productId": "<id da variação, ex.: o Sobá Camarão G>",
  "concorrente": "Nome do restaurante",
  "produtoEquivalente": "Sobá de Camarão Grande 1L",
  "tamanho": "grande",
  "sabor": "Camarão",
  "canal": "ifood",
  "precoNormal": 74.90,
  "precoPromocional": 64.90,
  "observadoEm": "2026-12-25T19:30:00-04:00",
  "fonteUrl": "https://www.ifood.com.br/delivery/...",
  "criterioEquivalencia": "mesmo tamanho (1L) e mesmo sabor (camarão)",
  "observacao": "promoção só no app, preço normal na prateleira"
}
```

- `precoPromocional`, `tamanho`, `sabor`, `criterioEquivalencia` e
  `observacao` são opcionais; os demais são obrigatórios.
- Leitura: `GET /api/v1/mercado/observacoes` (aceita `?productId=`).
- Pela tela (usuário logado com permissão de preços):
  `POST /api/admin/mercado/observacoes` com os mesmos campos.
- Resumo por variação: `GET /api/fichas/soba` (permissão de preços) e
  campo `mercadoConcorrentes` de cada produto em `GET /api/fichas`.
- Os IDs das variações vêm de `GET /api/fichas` (produtos com campo
  `soba`) ou de `GET /api/fichas/soba` (grupos por tamanho).

## Dado de cada restaurante x regra do programa

Regra genérica (vale para outra instalação): amostra fixa de
concorrentes estabelecidos, equivalente mesmo tamanho/sabor, preço
normal separado de promoção, sem entrega, fonte/data obrigatórias, `n`
explícito, última coleta por concorrente, mercado só no canal de
marketplace. Dado da Caldin: a lista dos 15 restaurantes perto da
Brilhante, os sabores/tamanhos de sobá cadastrados e os preços
coletados — nada disso vai no código.
