# Fechamento do dia — especificação operacional

Pedido do Elvis (24/12/2026): ao final de todos os dias, ver o fechamento de
caixa do Saipos (valores, o que ficou em aberto, se faltou confronto de cupom
da maquininha ou dinheiro no caixa) e, na mesma página do Financeiro, o
fechamento dos dois iFood — uma linha por conta com quantidade de vendas,
desconto, bônus, entrega e o número final, o que realmente é nosso no dia.
Rotina diária: **relatório às 23h20 (America/Campo_Grande)**, agendamento
`fechamento-do-dia-2320` no chat principal (não duplicar o agendamento).

Tela: Financeiro (PJ, só administradores) → **🧾 Fechamento do dia**.
Abre pelo veredito: faturamento do dia, nosso líquido iFood das duas contas,
diferenças de caixa e pendências em destaque. Histórico por dia na API
(`GET /api/admin/fechamento-dia/historico`).

## As quatro fontes (separadas, sem somar duplicado)

1. **Saipos — fechamento de caixa**, por loja/empresa. É o norte do
   faturamento diário.
2. **iFood conta Caldin** — login próprio.
3. **iFood conta Ôyakisoba** — login separado do Caldin; nunca atribuir uma
   conta à outra.
4. **Anota Aí — origem e balcão ocasional** (ver regras abaixo).

## Ordem de conferência (toda noite, antes do relatório das 23h20)

1. Saipos: o caixa do dia está fechado? Anotar total apurado, valores por
   forma de pagamento, dinheiro esperado x contado, sangria.
2. Maquininha: os cupons/comprovantes do dia foram confrontados com o caixa?
   (confrontado / faltando / sem movimento).
3. iFood Caldin: ler o dia na conta Caldin e preencher a linha do dia.
4. iFood Ôyakisoba: ler o dia na conta Ôyakisoba (login separado) e
   preencher a linha do dia.
5. Anota Aí: ler o total de origem do dia e conferir a cópia do robô no
   Saipos (origem x cópia); conferir o balcão (teve lançamento ou não).
6. Lançar tudo na tela Fechamento do dia e resolver/nomear as pendências.
7. Enviar o relatório curto ao Elvis às 23h20.

Regra de acesso: não fazer login novo no Saipos durante o horário de loja
(dois acessos simultâneos com o mesmo usuário travam a loja); a leitura do
fechamento é à noite, com a loja fechada, ou na sessão já aberta.

## Fórmulas

### Saipos (por caixa)
- `diferença = dinheiro contado − dinheiro esperado`
- Diferença ≠ 0 sem justificativa registrada = pendência nomeada.
- `faturamento do dia (norte) = soma dos totais apurados dos caixas`

### iFood (uma linha por conta e por dia)
```
nosso líquido do dia = valor bruto
  − desconto arcado pela loja
  − taxas e comissões
  − promoções e cupons arcados pela loja
  − serviços
  + bônus
  + ajustes
  − descontos do iFood Pago
```
- **Entrega fora da fórmula.** Os contratos são full service: toda entrega é
  por conta do iFood. A entrega é coluna informativa separada — nunca
  receita nossa, nunca custo nosso (salvo comprovante em contrário, que
  entra como ajuste lançado à parte, com observação).
- Desconto arcado pelo iFood **não** sai do líquido; desconto arcado pela
  loja sai. Por isso são colunas separadas.
- Bônus é acréscimo separado, entra somando.
- Componente que a fonte não mostrou fica vazio e o líquido **não calcula**:
  a linha mostra "falta: <componentes>" como pendência nomeada. Zero só
  quando a fonte diz zero e é lançado como zero.
- O líquido é o **apurado do dia**, não o dinheiro em conta: o iFood fecha a
  semana no domingo e paga na quarta seguinte. `nosso líquido iFood do dia
  = líquido Caldin + líquido Ôyakisoba`, e só aparece quando as duas contas
  foram lidas e calcularam.

### Anota Aí — regra do robô (não é dúvida, é regra)
- O robô de vendas entra no Anota Aí e **copia as vendas para o Saipos**.
  Anota Aí é a ORIGEM; o Saipos já contém a cópia.
- **O Anota Aí NUNCA soma no faturamento consolidado.**
- A linha do Anota Aí é conferência **origem x cópia**: venda que está no
  Anota Aí e não apareceu no Saipos é a pendência nomeada
  **"robô não copiou"** (com pedidos e valor, quando houver).
- `faturamento consolidado = faturamento do Saipos` (e só). O líquido do
  iFood também não soma no faturamento: os pedidos do iFood já passam pelo
  caixa do Saipos (Pago Online).

### Anota Aí — balcão ocasional
- Lançamentos de balcão no Anota Aí acontecem **de vez em quando**.
- Dia sem lançamento de balcão = **"sem lançamento hoje"**: situação normal,
  nunca pendência e nunca zero escondido de venda.
- Pendência só quando a leitura do balcão falha ou não é feita.

## O que conta como "em aberto" no dia

Qualquer um destes deixa o dia **em aberto** (veredito da tela):
- caixa do Saipos não fechado (ou Saipos não lido);
- diferença de caixa sem justificativa;
- maquininha sem confronto (faltando ou não conferido);
- iFood sem leitura de uma das duas contas (ou linha sem calcular);
- Anota Aí sem leitura do dia;
- cópia do robô não conferida, ou venda que o robô não copiou;
- leitura do balcão do Anota Aí falhou/não foi feita (balcão sem lançamento
  NÃO é pendência);
- (desde a v2.66.0) qualquer caixa de verificação aplicável sem marcação e
  sem justificativa (ver seção própria abaixo);
- (desde a v2.66.0) formas de pagamento do Saipos cuja soma difere do
  total do caixa, ou fechamento de caixa sem loja identificada no rótulo.

Campo sem fonte real fica **pendência nomeada**, nunca zero escondido.

## Comparador por loja (desde a v2.66.0)

O caixa do Saipos é a **referência oficial** do fechamento: é nele que os
recepcionistas se baseiam para entregar o fechamento da noite. A tela do
fechamento traz o bloco **Comparador**, por dia e **por loja — Caldin e
Ôyakisoba sempre separadas e explícitas**, nunca só o consolidado:

- **Saipos (referência):** total, soma das formas de pagamento e diferença
  entre os dois; diferença de dinheiro (esperado x contado).
- **Anota Aí (só Caldin):** total de origem e a diferença do robô — o que
  ele não copiou para o Saipos. O Anota Aí **nunca soma** ao Saipos.
- **iFood da loja:** pedidos, bruto, nosso líquido e a retenção
  (bruto − líquido = taxas + descontos da conta no dia).

A loja de cada fechamento de caixa é identificada pelo rótulo livre
(loja/unidade): contém "oyak" → Ôyakisoba; "caldin/caldos" → Caldin; sem
identificação → pendência nomeada, sem atribuição por chute. Cada fonte
ganha situação (batido / com diferença / pendente / não lido / não se
aplica) e a loja ganha veredito próprio no comparador. A Ôyakisoba não
tem caixa Saipos próprio lançado (as vendas dela rodam dentro da sessão
Saipos da Caldin): o comparador mostra "não lido" para o Saipos dela sem
travar o veredito do dia por isso — quem segura o veredito são as fontes
e as verificações.

## Caixas de verificação (desde a v2.66.0)

Checklist marcável, **persistido por dia e por loja**
(tabela `daily_closing_checks`), na mesma tela do fechamento:

- Dinheiro contado confere (Caldin e Ôyakisoba);
- Maquininha conferida (Caldin e Ôyakisoba);
- iFood batido (Caldin e Ôyakisoba);
- Anota Aí batido / robô conectado (**só Caldin** — não se aplica à
  Ôyakisoba);
- Pagamentos identificados, sem "pagamento não cadastrado" pendente
  (Caldin e Ôyakisoba).

Item resolvido = **marcado OU com justificativa registrada**. O veredito
do dia só vira **fechado** com as fontes batidas e todas as verificações
aplicáveis resolvidas; o que falta vira pendência nomeada por loja.
Marcar/desmarcar e justificar: `POST /api/admin/fechamento-dia/verificacoes`
com `{ data, loja: 'caldin'|'oyakisoba', item, marcado, justificativa }`
(só administradores, com auditoria).

## Navegação (desde a v2.66.0)

O fechamento é **item próprio do menu principal**: "🧾 Fechamento de
caixa", mesma tela e mesma rota de dados do Fechamento do dia. Dentro do
Financeiro PJ fica apenas o **atalho secundário** (🧾 Fechamento do dia).

## O que a rotina diária precisa ler em cada fonte (lista exata)

- **Saipos** (por loja): caixa aberto/fechado; total apurado; valor por
  forma de pagamento (incl. Pago Online, dinheiro, débito, crédito, Pix,
  voucher parceiro e "Pagamento não cadastrado" quando aparecer); dinheiro
  esperado; dinheiro contado; sangria; situação do confronto da maquininha.
- **iFood Caldin** (login da Caldin): pedidos do dia; valor bruto; desconto
  da loja; desconto do iFood; bônus; entrega (informativo); taxas/comissões;
  promoções e cupons da loja; serviços; ajustes; descontos do iFood Pago.
- **iFood Ôyakisoba** (login separado): os mesmos campos da Caldin, na
  conta do Ôyakisoba.
- **Anota Aí** (por loja): pedidos e total de origem do dia; formas de
  pagamento; conferência da cópia do robô (faltou copiar algo? quantos
  pedidos e quanto); balcão (teve lançamento? quantos e quanto; se não
  teve, "sem lançamento hoje").

## Formato curto do relatório ao Elvis (23h20)

```
Fechamento de <dia da semana, dd/mm> — <FECHADO ✓ | EM ABERTO ⚠>
Faturamento do dia (Saipos): R$ X
Nosso líquido iFood: Caldin R$ A · Ôyakisoba R$ B · total R$ A+B
Caixa: <sem diferença | diferença de R$ D em <loja> — <justificativa ou "sem justificativa">>
Maquininha: <confrontada ✓ | faltou confronto ⚠>
Anota Aí: robô conferido ✓ <ou "robô não copiou N pedidos / R$ Y"> · balcão: <R$ Z em N lançamentos | sem lançamento hoje>
Pendências: <lista curta, ou "nenhuma">
```

## Modelo de dados e API (genérico, replicável)

Tabelas: `daily_cash_closings`, `daily_ifood_closings`,
`daily_anotaai_closings` (por empresa, data, fonte e referência de origem
única — relançar a mesma referência atualiza, nunca duplica) e, desde a
v2.66.0, `daily_closing_checks` (verificações por empresa, data, loja e
item, única por combinação).
API (só administradores): `GET /api/admin/fechamento-dia?data=`,
`GET /api/admin/fechamento-dia/historico`,
`POST/PUT/DELETE /api/admin/fechamento-dia/{caixa|ifood|anotaai}`,
`POST /api/admin/fechamento-dia/verificacoes`. A resposta do GET traz
também `comparador` (por loja) e `verificacoes` (por loja).
API de integração (chave `X-Api-Key`, desde a v2.65.0):
`GET /api/v1/fechamento-dia?data=` e
`POST /api/v1/fechamento-dia/{caixa|ifood|anotaai}`, reusando o mesmo
serviço das rotas de administrador. A chave precisa do escopo
`fechamento` ou do escopo `financeiro` (legado, para a chave que já o
tem); sem o escopo, 403 e nada é lançado. É por essa rota que a rotina
das 23h20 registra o fechamento sem depender do login de tela.
Lançamento manual estruturado por enquanto; leitura/importação automática
das fontes é integração futura documentada aqui — não prometer API de
Saipos/iFood/Anota Aí que não existe neste sistema.
