'use strict';

// Histórico de alterações do sistema (o mais recente primeiro).
// Para cada mudança: aumente a versão em package.json (e aqui), e adicione uma entrada com
// a data (AAAA-MM-DD), a hora (HH:MM) e o que foi feito. Esse histórico aparece na aba "Sobre".
const CHANGELOG = [
  {
    version: '2.77.0',
    date: '2026-12-30',
    time: '01:35',
    changes: [
      'NOVA TELA em Compras: "📈 Variação e CMV" (só administrador), pedido do Elvis em 30/12/2026. Onde se vê cada compra feita continua sendo o "✓ Compras realizadas"; a cadeia segue a mesma — toda compra alimenta o histórico de preços do item, a última compra define o custo (CMV móvel) e as fichas técnicas recalculam com ele. A tela nova junta o que faltava enxergar: por item, as compras dos últimos meses (2, 4, 6 ou 12, à escolha) com data, fornecedor e preço, a variação da última compra contra a anterior e contra o menor preço do período, e a lista dos produtos que usam o item — direto ou via preparação — com o CMV ATUAL de cada um no direto e no iFood, o preço de venda e o preço ideal para a meta. Produto com CMV acima da meta aparece com o alerta "⚠ rever preço". Item sem compra no período não aparece; ficha sem custo aparece como pendência nomeada, nunca como zero.',
    ],
  },
  {
    version: '2.76.1',
    date: '2026-12-30',
    time: '00:50',
    changes: [
      'A saudação do "Meu dia" agora acompanha o horário de quem está usando (pedido do Elvis em 30/12/2026): o cartão da mensagem do dia, que ficava sempre "☀️ Bom dia", agora mostra "☀️ Bom dia" de manhã (6h–12h), "🌤️ Boa tarde" à tarde (12h–18h) e "🌙 Boa noite" à noite e de madrugada (18h–6h). A saudação do cartão de abertura ("Bom dia, fulano!") já mudava, mas usava o horário fixo de Brasília; agora as duas usam o horário LOCAL do aparelho da pessoa.',
    ],
  },
  {
    version: '2.76.0',
    date: '2026-12-29',
    time: '22:15',
    changes: [
      'As faixas de destaque do sistema agora são em VINHO, não mais em preto (direção do Elvis em 29/12/2026): é o mesmo degradê do banner "Saldo previsto" do Financeiro — começa num preto avermelhado, passa pelo vinho e clareia até o vermelho-vinho. Entraram no vinho: os cabeçalhos de todas as telas (Relatórios, Impressos e os títulos das demais), o cartão de saudação do Meu dia, os botões e o campo da navegação de data e o painel inteiro das Mini Metas (que era todo preto, com os cartões internos em vinho escuro). Pela regra que o Elvis definiu, o PRETO fica reservado só para o que precisa chamar MUITA atenção.',
    ],
  },
  {
    version: '2.75.9',
    date: '2026-12-29',
    time: '22:05',
    changes: [
      'Relatórios: o "De" e o "Até" agora ficam NA MESMA LINHA do campo da data (pedido do Elvis em 29/12/2026) — o nome ao lado do campo, não mais em cima dele, e o campo encolhe para caber os dois lados na tela. Vale para o relatório principal, o de Tarefas do período, o período dos Impressos e o Relatório de presença.',
      'Relatórios: a seção "Mais pedidos" SAIU da tela (decisão do Elvis em 29/12/2026: não precisamos dela). A seção "Produtos pedidos para comprar" FICA, como ele confirmou, e as demais (Itens comprados e Tarefas) seguem como estavam.',
    ],
  },
  {
    version: '2.75.8',
    date: '2026-12-29',
    time: '21:55',
    changes: [
      'Navegação de data (Vendas e repasse, Fechamento do dia e Mini Metas) sem o nome "Data" sobre o campo — pedido do Elvis em 29/12/2026: é óbvio que o campo é uma data, o nome só ocupava altura e quebrava a linha. A linha ficou mais baixa e limpa. E a cor mudou para combinar com a faixa escura das telas: botões Anterior/Seguinte e o campo da data agora são pretos (degradê cinza-escuro/preto) com letras brancas, e o botão "Voltar para hoje" ficou no laranja da marca para se destacar. A navegação do Consumo da equipe (De/Até e botões) ganhou o mesmo esquema escuro.',
    ],
  },
  {
    version: '2.75.7',
    date: '2026-12-29',
    time: '21:50',
    changes: [
      'PILOTO VISUAL no painel do Financeiro (Contas), do modelo de tela que o Elvis aprovou em 29/12/2026 ("a ideia é sempre pegar coisas boas e melhorar o nosso"): fundo creme suave no painel, banner do saldo previsto com o degradê laranja mais profundo do modelo, cartões de resumo (Vencidos, Vence hoje, Vence amanhã, Próximos 7 dias, Entradas em 7 dias, Sem vencimento) maiores e bem arredondados, cada um com a sua cor — fundo rosé e borda rosa nos vencidos, âmbar no vence hoje, amarelo claro no amanhã, laranja claro nos próximos 7 dias, verde nas entradas e cinza no sem vencimento — números mais fortes e sombras suaves. Os cartões de "Próximos 14 dias" e "O que aconteceu" ganharam o mesmo arredondamento, e o dia de hoje na linha do tempo ganhou destaque laranja. NENHUMA conta, regra ou comportamento mudou: os cartões continuam clicáveis abrindo o detalhe, e as abas PJ / PF / Duvidoso seguem iguais. Se o Elvis aprovar o piloto, o mesmo visual vai para as outras telas.',
    ],
  },
  {
    version: '2.75.6',
    date: '2026-12-29',
    time: '21:40',
    changes: [
      'A faixa ESCURA de cabeçalho dos Relatórios agora é o padrão de TODAS as telas (escolha do Elvis em 29/12/2026): Gestão, Financeiro, Fechamento do dia, Pedidos de compra, Compras realizadas, Itens do checklist, Fichas técnicas, Resultado e preços, Auditoria de estoque, Embalagem, Câmara fria, Produção, Manutenção, Presença, Freelancers, Usuários, Registros, Empresas, Questionários, Ocorrências, Energia e água, Minha conta e Sobre ganharam a faixa preta/cinza-escuro com o título em branco (e o contador em laranja claro). O cartão de saudação do Meu dia também trocou o fundo laranja pelo mesmo escuro. A barra laranja do topo do sistema (com o nome da empresa) não mudou.',
      'Relatório de presença no mesmo padrão dos Relatórios: faixa escura com título, empresa e CNPJ em uma linha e a busca De / Até lado a lado, em uma linha só.',
    ],
  },
  {
    version: '2.75.5',
    date: '2026-12-29',
    time: '21:24',
    changes: [
      'Relatórios com cabeçalho NOVO (pedidos do Elvis em 29/12/2026): título, empresa e CNPJ agora ficam em UMA LINHA SÓ, sobre uma faixa ESCURA (preto/cinza bem escuro) que realça a tela — "Relatórios — Caldos Caldin - Brilhante · CNPJ ..." — e a busca do período (De / Até) ficou lado a lado, numa linha só, em vez de um campo embaixo do outro. O formulário de Tarefas do período ganhou a mesma busca em uma linha.',
      'A aba Impressos ganhou o mesmo cabeçalho escuro em uma linha (título + empresa · CNPJ) e o período dela (De / Até) também ficou em uma linha só.',
    ],
  },
  {
    version: '2.75.4',
    date: '2026-12-29',
    time: '21:00',
    changes: [
      'Fechamento do dia, Vendas e Mini Metas: a navegação de data agora cabe em UMA linha só (pedido do Elvis em 29/12/2026, com print): Anterior, Data, Seguinte e o botão "Voltar para hoje" ficam lado a lado na mesma linha, com botões e campo de data um pouco menores. Antes o "Voltar para hoje" caía sozinho na linha de baixo.',
      'Fechamento do dia: o aviso do veredito ("Dia em aberto: ver as pendências abaixo") e o botão "+ Detalhes" agora ficam na MESMA linha — o aviso à esquerda e o botão à direita; as pendências continuam abrindo embaixo ao tocar no botão.',
      'Fechamento do dia com CORES VIVAS (pedido do Elvis em 29/12/2026: a tela estava "muito opaca"): o cartão do veredito virou gradiente forte com letras brancas — laranja/âmbar quando o dia está em aberto e verde quando está fechado — e os 4 cartões de total ganharam cores próprias, também com letras brancas: Faturamento do dia (Saipos) em laranja da marca, Faturamento consolidado em índigo, Nosso líquido iFood no vermelho do iFood e Diferenças de caixa em ardósia. Só a tela do Fechamento mudou; as demais telas do Financeiro seguem como estavam.',
      'Compras por data: corrigida a linha do "total da nota" que aparecia com LETRAS BRANCAS SEM FUNDO, ilegível (print do Elvis em 29/12/2026), e o cartão do total do período saiu do tom opaco: o fundo laranja da linha do total foi blindado (cor e gradiente separados, com prioridade sobre as regras de linha em lista) e o cartão "Total comprado no período" ganhou o mesmo gradiente laranja forte com letras brancas do Fechamento.',
    ],
  },
  {
    version: '2.75.3',
    date: '2026-12-29',
    time: '20:55',
    changes: [
      'Financeiro: os cartões do painel (Vencidos, Vence hoje, Vence amanhã, Próximos 7 dias, Entradas em 7 dias e Sem vencimento) agora ABREM o detalhe (pedido do Elvis em 29/12/2026, com print: ao tocar no cartão, ele não abria nada). Tocando num cartão, aparece logo abaixo dele a lista organizada das contas daquele cartão, item por item — fornecedor/cliente, descrição, valor, vencimento (com os dias de atraso nos vencidos) e os mesmos botões de baixa ✓, edição ✎ e Detalhes com os comprovantes. Tocando de novo no mesmo cartão, fecha; tocando em outro cartão, troca o detalhe. O total do detalhe é exatamente o total do cartão, e trocar de aba (PJ/PF/Duvidoso) fecha o detalhe aberto.',
      'Financeiro: botões das vistas (Contas, Compras por data, Vendas e repasse, Fechamento do dia e Mini Metas) menores (pedido do Elvis em 29/12/2026, com print): agora são três por linha, com altura e letra reduzidas — as cinco vistas cabem em no máximo DUAS linhas.',
    ],
  },
  {
    version: '2.75.2',
    date: '2026-12-29',
    time: '12:50',
    changes: [
      'Ficha técnica salvando sem erro (relato do Elvis em 29/12/2026): o campo Preço do ingrediente na ficha mostrava o custo com 4 casas decimais (ex.: 0,0625, 15,8987) num campo de 2 casas — o navegador bloqueava o salvamento da ficha. Agora o padrão é DUAS casas decimais em todo preço de ficha: o campo já abre formatado com 2 casas (ingrediente, Preço WhatsApp e Preço iFood) e o servidor arredonda para 2 casas ao gravar o preço lançado pela ficha (antes arredondava para 4).',
      'Nada muda em quantidades e rendimentos (kg, potes e porções seguem com a precisão deles); a mudança é só no campo de preço das fichas técnicas e no preço de item/embalagem editado por dentro da ficha.',
    ],
  },
  {
    version: '2.75.1',
    date: '2026-12-29',
    time: '11:57',
    changes: [
      'Manutenção de QUALQUER equipamento (pedido do Elvis em 29/12/2026, com print): no cadastro de nova manutenção, o campo Equipamento vinha preenchido com “Câmara fria” e a lista de sugestões filtrada por esse texto — na tela parecia travado só para a câmara fria. Agora o campo abre VAZIO e livre: aceita qualquer equipamento da loja (freezer, coifa, forno, fritadeira, máquina de gelo…), com placeholder explicando e a frase “Campo livre: vale qualquer equipamento da loja, não só a câmara fria”.',
      'As sugestões do campo viraram atalhos de verdade: juntam os equipamentos JÁ CADASTRADOS na empresa (vindos das manutenções existentes) com uma lista maior de sugestões (Câmara fria, Freezer, Geladeira, Ventiladores, Climatizador, Ar condicionado, Coifa, Motor da coifa, Exaustor, Fogão, Forno, Fritadeira, Máquina de gelo, Compressor, Balança, Liquidificador industrial). O servidor já aceitava qualquer equipamento e a tela de Manutenção já agrupava por equipamento — nada muda nos dados já cadastrados.',
    ],
  },
  {
    version: '2.75.0',
    date: '2026-12-29',
    time: '11:15',
    changes: [
      'Financeiro › Compras por data: a linha do total da nota voltou a ficar legível (print do Elvis em 29/12/2026: título e observação apareciam em branco sobre o fundo claro). A regra da linha em lista vencia o fundo laranja da linha do total, mas as letras brancas continuavam valendo — texto branco sem fundo. Com a correção, a linha do total volta a ser o cartão laranja com letras brancas, como foi desenhado, no tema claro e no escuro.',
      'Compras realizadas: nova vista dentro da aba Compras (pedido do Elvis em 29/12/2026: "toda vez que faço uma compra cria no item compras uma organização de todas as compras realizadas, com data, valor e o que foi cada item comprado"). O administrador alterna entre "🛒 Pedidos" e "✓ Compras realizadas": o histórico mostra TODA compra feita, com os totais de hoje, dos últimos 7 dias e do mês no topo, as compras agrupadas por dia (mais recente primeiro) e cada compra como um cartão com data, fornecedor, valor total, forma de pagamento e situação (pago ou a pagar); tocando na compra, abrem os itens dela — nome, quantidade, unidade, preço unitário e valor da linha. Compra sem total aparece como "⚠ sem total" e item sem preço como "⚠ sem preço": pendência nomeada, nunca R$ 0,00 escondido. Empresas sempre separadas, como em todo o sistema.',
      'Compra registrada de uma vez só: lançar uma compra (pela integração, com o escopo "compras", em /api/v1/compras-historico) grava junto o histórico, a conta no Financeiro e a entrada de estoque com atualização de saldo e custo dos itens — um lançamento alimenta os três lugares, sem retrabalho e sem divergência. Relançar a mesma compra com a mesma referência não duplica nada.',
      'Histórico retroativo: na primeira subida desta versão, as compras que já existiam viram histórico automaticamente — as contas de mercadoria do Financeiro (contas de consumo, impostos, empréstimos e pagamentos de equipe NÃO entram) e as compras pagas registradas direto no estoque, com os itens casados pelas entradas de estoque do mesmo dia e fornecedor; o que não dá para casar vira uma linha com a descrição da conta, e o que não tem preço fica marcado como pendência. Nada do Financeiro ou do estoque é apagado ou alterado por essa organização.',
    ],
  },
  {
    version: '2.74.2',
    date: '2026-12-29',
    time: '11:35',
    changes: [
      'Auditoria de estoque (pedido do Elvis em 29/12/2026): nova aba “Auditoria de estoque” dentro de Itens. Ela lista TODOS os itens de estoque com a quantidade do sistema e um campo “contado” para digitar a contagem física real, item por item — é a tela para visualizar o estoque e contar de verdade, sem caçar item por item.',
      'Ao salvar, a contagem fica gravada com o estoque do sistema daquele momento e a tela faz a CONCILIAÇÃO: cada item mostra a diferença da última contagem (contado − sistema na hora da contagem), com selo vermelho quando falta e laranja quando sobra; para administradores, a diferença também aparece em reais (diferença × custo) e o topo soma o total das diferenças. Contar NÃO muda o estoque do sistema.',
      'Com a caixa “Ajustar o estoque do sistema para a contagem” marcada (só administrador), o sistema acerta o estoque para o valor contado e registra cada ajuste como movimento de estoque nomeado (“Ajuste pela auditoria de estoque de <data>”), rastreável no histórico do item. Sem a caixa, nada muda no estoque — igual à contagem de embalagem. Por dentro: tabela nova stock_counts e endpoints GET /api/estoque/auditoria e POST /api/estoque/auditoria/contagem, com a ação registrada na auditoria do sistema.',    ],
  },
  {
    version: '2.74.1',
    date: '2026-12-29',
    time: '11:22',
    changes: [
      'Financeiro: botões de ação das contas menores (pedido do Elvis em 29/12/2026, com print: "não dá para ler o título"). O botão verde de baixa (✓) tinha 74px de largura e, somado ao lápis de editar (✎) e ao botão Detalhes, espremia o nome da conta a ponto de cortar o título (na foto, "Prefeitura" aparecia como "Pref ei..."). Agora, só nas linhas do Financeiro: o ✓ e o ✎ viram quadradinhos de 32×30px, o Detalhes fica com fonte e respiro menores e o espaço entre os botões cai de 8px para 4px — o título da conta ganha cerca de 80px e volta a caber inteiro. As demais listas (compras, checklist) não mudam.',
      'Republicação: esta correção tinha saído como 2.73.1 por cima da 2.73.0, sem enxergar a 2.74.0 (foto da nota nas Compras) publicada na mesma manhã; a 2.74.1 junta as duas, sem perder nenhuma mudança.',
    ],
  },
  {
    version: '2.74.0',
    date: '2026-12-29',
    time: '10:00',
    changes: [
      'Compras: botão 📷 Nota para enviar a foto da nota fiscal (reduzida no celular). A foto é guardada no Supabase Storage, em bucket privado.',
      'Notas: o administrador vê a lista, abre a foto por um link que vale 5 minutos e pode excluir a nota.',
    ],
  },
  {
    version: '2.73.0',
    date: '2026-12-28',
    time: '22:24',
    changes: [
      'A ficha técnica ganhou a RECEITA COMPLETA (pedido do Elvis em 28/12/2026): além dos ingredientes com quantidades e custos, a ficha agora guarda também o texto da receita inteira — os ingredientes e o modo de preparo, o passo a passo de como fazer. Na tela da ficha, a seção “📖 Receita completa — só administradores” mostra o texto com as quebras de linha; no formulário de editar a ficha, o administrador escreve ou ajusta a receita no campo grande e salva junto com o resto da ficha.',
      'A receita completa é informação administrativa: SOMENTE administradores veem. O servidor nem envia o texto para supervisor e funcionário — não é só esconder na tela: quem não é administrador não recebe a receita em nenhuma resposta do sistema, e se alguém sem ser administrador tentar salvar uma receita por fora, ela é ignorada e a receita guardada não muda. Editar a ficha sem mexer na receita (por exemplo, pelo abastecer guiado) também não apaga a receita salva.',
      'Enquanto a receita de uma ficha não for escrita, o administrador vê a pendência nomeada na própria seção: “⚠ Receita completa ainda não escrita”. Por dentro: coluna nova recipe_text em products; o campo recipeText só entra no payload de GET /api/fichas e do guiado quando o usuário é role admin, e POST/PUT de ficha só aceitam o campo de administrador (COALESCE preserva o valor nas edições dos demais).',
    ],
  },
  {
    version: '2.72.0',
    date: '2026-12-27',
    time: '22:55',
    changes: [
      'Recuperação de senha ganhou o canal WhatsApp (pedido do Elvis em 27/12/2026): em “Esqueci minha senha”, além do link por e-mail, aparece o botão “💬 Receber código no WhatsApp” — a pessoa informa a empresa e o usuário ou o celular cadastrado, recebe um código de 6 dígitos na conversa, digita o código na tela seguinte junto com a senha nova e pronto. O código vale por 10 minutos, é de uso único e aceita no máximo 5 tentativas erradas antes de ser cancelado; ao redefinir, todas as sessões abertas da pessoa são encerradas, como já acontecia no e-mail. A resposta ao pedir o código é sempre a mesma, exista a conta ou não (não revela cadastro).',
      'O canal ativa sozinho quando as variáveis do WhatsApp forem cadastradas no servidor (Render): WHATSAPP_TOKEN e WHATSAPP_PHONE_NUMBER_ID (obrigatórias) e WHATSAPP_TEMPLATE_NAME (opcional, o modelo de autenticação aprovado na Meta; sem ele, o código vai como mensagem de texto comum, que funciona na janela de atendimento/teste). O envio é pela API oficial da Meta (WhatsApp Cloud API). Enquanto não estiver configurado, a tela de entrada avisa honestamente que a recuperação ainda não está ativada — o sistema não finge que enviou. Vale conferir se o celular de cada usuário está certo no cadastro (aba Usuários), porque é para ele que o código vai.',
      'Por dentro: módulo novo server/whatsapp.js espelhando o de e-mail (mailer.js); os pedidos guardam o canal na tabela de redefinições (coluna channel: email ou whatsapp) e o contador de tentativas (attempts), e o banco continua guardando só o hash do código, nunca o código puro. A tela de entrada passou a receber também a flag whatsappRecovery, e o estado da recuperação para o administrador (GET /api/admin/password-recovery) ganhou a chave whatsapp com configurado/provedor e quantos usuários têm celular cadastrado, sem mudar os campos do e-mail.',
    ],
  },
  {
    version: '2.71.0',
    date: '2026-12-27',
    time: '22:35',
    changes: [
      'Lista de compras ganhou o botão “✏️ Editar” (pedido do Elvis em 27/12/2026): antes o item só tinha os botões “tem” e “comprar”. No modo Editar, quem cuida das compras (quem pode dar baixa) separa a lista por TIPO, exclui itens e inclui itens novos. Os itens aparecem agrupados pelo tipo do cadastro (group_name; quem está sem tipo fica em “Sem tipo”), com uma caixa de seleção para trocar o tipo de cada item — a troca salva no cadastro do item e vale para a lista, o checklist e a tela Itens.',
      'Excluir no modo Editar tira o item da lista de compras SEM marcar como comprado (não vai para “Já comprado”) e sem apagar o item do cadastro — é o mesmo descarte que já existia no ✕ da lista. Incluir tem busca no catálogo de itens da empresa (itens que já estão na lista não se repetem), com quantidade e observação opcionais, e o item entra na lista de hoje já confirmado; se o item não existir, o botão “Criar item novo” cadastra na hora (nome, unidade e tipo) e já inclui na lista.',
      'Ordem alfabética em tudo (pedido do Elvis): tipos e itens de A a Z no modo Editar, categorias e itens de A a Z nas seções “Comprar no mercado”/“Pedir para entregar” e também no texto do “Enviar WhatsApp” — sempre ignorando acento e caixa (“Água” antes de “banana”). Por dentro: endpoints novos na área de compras (GET /api/purchases/catalogo, POST /api/purchases/incluir, PUT /api/purchases/item/:itemId/grupo e POST /api/purchases/item), todos com a permissão de quem dá baixa nas compras e registrados na auditoria (pedido_incluido, item_tipo_alterado, item_criado).',
      'Fechamento do dia mais leve (pedido do Elvis em 27/12/2026, com print): as pendências e os detalhes das fontes ocupavam muito espaço e empurravam as caixas de verificação para baixo. Agora o veredito do dia (ex.: “⚠ Dia em aberto”) fica sempre visível e o resto — lista de pendências, linhas de conferência do comparador e as notas de Saipos, iFood e Anota Aí — fica recolhido atrás do botão “+ Detalhes”: quem quiser ver, toca e abre (“− Detalhes”); ao trocar de dia, volta recolhido. As caixas de verificação e os botões da tela aparecem logo, sem rolar pelo textão.',
    ],
  },
  {
    version: '2.70.0',
    date: '2026-12-27',
    time: '18:15',
    changes: [
      'Consumo da equipe ganhou a BAIXA (pedido do Elvis em 27/12/2026): depois que o pagamento dos funcionários é feito, o administrador toca em “💰 Dar baixa (pagamento feito)” na tela 🍽️ Consumo da equipe, confere o resumo do que está em aberto e confirma — tudo é encerrado de uma vez e as listas e os totais atuais voltam a zero. Sem a baixa, o funcionário ficava “sempre devendo” o consumo que já tinha sido pago.',
      'A baixa não apaga nada: ela fica guardada no “Histórico de baixas” da mesma tela (só administradores), com data e hora, quem deu a baixa, o período coberto, quantos lançamentos foram encerrados e os totais por funcionário daquele momento; tocando em “Ver lançamentos”, dá para ver lançamento por lançamento daquela baixa. Lançamento novo depois da baixa entra em aberto normalmente, sem misturar com a baixa anterior, e lançamento já baixado não pode ser excluído (faz parte do histórico).',
      'Por dentro: os lançamentos ganharam a marca da baixa (coluna settlement_id em staff_consumption; em aberto = sem marca) e as baixas ficam na tabela nova staff_consumption_settlements, com a foto dos totais em JSON. Lista e totais atuais passaram a considerar só o que está em aberto. A baixa também entrou na API de integração (POST /api/v1/consumo-equipe/baixa e GET /api/v1/consumo-equipe/baixas, no escopo “consumo”), reusando o mesmo serviço da tela, e cada baixa fica registrada na auditoria.',
    ],
  },
  {
    version: '2.69.0',
    date: '2026-12-27',
    time: '16:00',
    changes: [
      'Mini Metas ganhou o MIX DE CANAIS (pedido do Elvis em 27/12/2026): a aba preta do Financeiro PJ agora mostra, em destaque, quantos % das vendas do dia são iFood e quantos % são outros canais (direto, balcão, Anota Aí, WhatsApp…), calculados por valor e também por pedidos, com uma barra de proporção e a marca do teto. Os percentuais usam a mesma fonte do iFood já mostrada na tela (canal iFood dos canais do Saipos ou, sem canais lançados, a soma das duas contas do fechamento iFood, sempre com a fonte rotulada); sem os dois lados da conta, o bloco mostra a pendência nomeada em vez de número inventado.',
      'O mix também virou META: o iFood pode ser no máximo 65% das vendas do dia — passou do teto, a tela avisa em destaque “iFood acima do teto de 65%”; dentro do teto, mostra “Mix dentro da meta 🎉”. A ideia é saúde financeira: quanto menos depender do iFood (que fica com a maior taxa), melhor. O teto é editável por dia no mesmo formulário das metas (campo novo ifood_max_pct na tabela daily_goals, padrão 65%) e vale para o dia exibido, como as metas de pedidos e de vendas.',
    ],
  },
  {
    version: '2.68.0',
    date: '2026-12-27',
    time: '18:00',
    changes: [
      'Nova aba 🎯 Mini Metas no Financeiro (só Pessoa Jurídica), pedido do Elvis em 27/12/2026: é a tela do dia a dia para acompanhar a meta em tempo real — quantos pedidos faltam para 90 e quantos reais faltam para R$ 6.000,00 de vendas brutas, com barra de progresso e o valor que falta em destaque (quando bate, aparece “META BATIDA 🎉”). A aba tem fundo PRETO, só ela, para se destacar das demais. Os números vêm do fechamento do Saipos do dia, que continua sendo a referência; a tela se atualiza sozinha a cada minuto enquanto está aberta e mostra a hora da última atualização.',
      'Na mesma tela: quanto passou FORA do iFood (pedidos e R$ = total do Saipos menos a parte do iFood; o Anota Aí já está dentro do Saipos pelo robô e nunca soma de novo), a parte do iFood separada com a fonte rotulada (canais do Saipos ou, sem canais lançados, a soma das duas contas do fechamento iFood) e o gasto com entregas do dia (o valor de entrega registrado no fechamento iFood mais o gasto direto lançado na tela, como motoboy próprio). Para isso, o fechamento de caixa do Saipos passou a guardar também os pedidos do dia e a quebra por canal (colunas novas orders e channels), e o lançamento do fechamento — pela tela, pela API de integração e pela rotina das 23h20 — aceita os campos pedidos/canais (ou orders/channels).',
      'Metas editáveis por dia na própria tela (tabela nova daily_goals): dá para mudar a meta de pedidos e de vendas brutas do dia exibido e lançar o gasto direto com entregas; dia sem registro usa o padrão do Elvis, 90 pedidos e R$ 6.000,00, e gasto não lançado fica “não lançado”, nunca zero escondido. Sem fechamento lançado no dia, a aba mostra a pendência nomeada “Fechamento do dia ainda não lançado” em vez de número inventado; pedidos não informados no fechamento também viram pendência nomeada. Nada mudou no Saipos, no iFood ou no Anota Aí.',
    ],
  },
  {
    version: '2.67.0',
    date: '2026-12-27',
    time: '11:30',
    changes: [
      'Nova tela 🍽️ Consumo da equipe, item próprio do menu para todo mundo da empresa (pedido do Elvis em 27/12/2026): é onde se lança, na hora, o que cada funcionário pegou para consumo — uma bebida da geladeira, um caldo da janta. Quem lança no dia a dia são os próprios funcionários (Roni e Fabrício), em poucos toques: escolher quem consumiu (o próprio nome já vem escolhido), digitar o começo do nome do produto e tocar na sugestão, informar a quantidade e tocar em Lançar consumo. Administradores (Elvis e Anney) veem e lançam pela mesma tela.',
      'No consumo entra SÓ a quantidade, nenhum valor — decisão do Elvis. Cada lançamento guarda quem consumiu, o produto, a quantidade, o dia e quem lançou (tabela nova staff_consumption, criada automaticamente na subida do sistema). Errou, exclui e lança de novo: só quem lançou ou um administrador consegue excluir um lançamento.',
      'Bloco “Totais por funcionário” na mesma tela, visível só para administradores: escolhendo o período, mostra a soma das quantidades por produto e o total de itens de cada pessoa — é a conta que o Elvis soma no pagamento dos freelancers para descontar o consumo. A lista de lançamentos do período fica visível para toda a equipe.',
      'Consumo da equipe também entrou na API de integração (/api/v1/consumo-equipe): opções, lançar, listar e totais, reusando as mesmas regras da tela. A chave precisa do escopo novo "consumo" ou do escopo "presenca"; sem ele, a rota responde 403 e nada é lançado.',
    ],
  },
  {
    version: '2.66.1',
    date: '2026-12-27',
    time: '14:50',
    changes: [
      'Correção visual na tela Fechamento de caixa (print do Elvis em 27/12/2026): as linhas da "Verificação do fechamento" apareciam sobrepostas e com o botão Justificar duplicado lado a lado. A causa era só de apresentação: as linhas de verificação ficam dentro de um cartão em grade de duas colunas e não ocupavam a linha inteira, então o navegador encaixava duas verificações na mesma faixa e os textos se atropelavam. Agora cada verificação ocupa a linha inteira do cartão, uma embaixo da outra, como já acontecia com as linhas do comparador. Nenhum dado de fechamento ou de verificação mudou: os itens, as marcações e as justificativas guardadas são exatamente os mesmos.',
    ],
  },
  {
    version: '2.66.0',
    date: '2026-12-25',
    time: '14:15',
    changes: [
      'Fechamento de caixa virou item PRÓPRIO do menu principal (🧾 Fechamento de caixa), fora do Financeiro — pedido do Elvis em 25/12/2026, para ser a ferramenta diária de primeiro nível dele e da Anney. É a mesma tela e a mesma rota de dados do Fechamento do dia, que continua existindo como atalho secundário dentro de Financeiro PJ → 🧾 Fechamento do dia.',
      'Comparador novo na tela do fechamento, por dia e POR LOJA (Caldin e Ôyakisoba sempre separadas e explícitas, nunca só o consolidado): o caixa do Saipos é a referência oficial — é nele que os recepcionistas se baseiam para entregar o fechamento da noite — batido contra o Anota Aí e as duas contas iFood. Mostra total do Saipos x soma das formas de pagamento, diferença de dinheiro, o que o robô do Anota Aí não copiou (o Anota Aí nunca soma: o robô copia dele para o Saipos) e bruto x líquido de cada iFood com a retenção. Diferença aparece destacada e o que falta vira pendência nomeada, nunca zero escondido; fechamento de caixa sem loja identificada no rótulo também vira pendência nomeada, sem atribuição por chute.',
      'Caixas de verificação do fechamento, marcáveis e guardadas por dia e por loja (tabela nova daily_closing_checks): dinheiro contado confere; maquininha conferida; iFood batido; Anota Aí batido / robô conectado (só Caldin — na Ôyakisoba não se aplica); pagamentos identificados (sem “pagamento não cadastrado” pendente). Cada item conta como resolvido quando marcado OU quando tem justificativa registrada. O veredito do dia só vira “fechado” com as fontes batidas e todas as verificações aplicáveis marcadas ou justificadas; o que falta aparece como pendência nomeada por loja.',
    ],
  },
  {
    version: '2.65.0',
    date: '2026-12-24',
    time: '17:45',
    changes: [
      'Fechamento do dia agora também entra pela API de integração (/api/v1/fechamento-dia): POST de caixa, iFood e Anota Aí e GET de conferência por data, reusando exatamente as mesmas regras da tela de administrador. A chave de integração precisa do escopo novo "fechamento" ou do escopo "financeiro" que ela já pode ter — sem o escopo, a rota responde 403 e nada é lançado. Com isso a rotina das 23h20 consegue registrar o fechamento sozinha, sem depender do login de tela de administrador. Relançar com a mesma referência atualiza o registro, nunca duplica.',
      'Primeiro fechamento registrado pela integração: o dia 23/12/2026, lido nas plataformas em 24/12, ficou EM ABERTO com faturamento Saipos de R$ 5.102,54 e as pendências nomeadas (diferença de caixa, maquininha não conferida, caixa do Ôyakisoba não lido e contas iFood sem a quebra completa do dia).',
    ],
  },
  {
    version: '2.64.0',
    date: '2026-12-24',
    time: '12:47',
    changes: [
      'Custos informados pelo Elvis em 24/12/2026, lançados como custo atual (não são compra registrada; valem até a primeira compra, que substitui): Pote HF500, o potinho do arroz cozido que acompanha moqueca, dobradinha, karê e bobó — conjunto pote + tampa R$ 0,722 (pote R$ 22,35 o pacote com 50 = R$ 0,447; tampa R$ 13,75 o pacote com 50 = R$ 0,275); batata palha R$ 39,00/kg; camarão R$ 70,00/kg confirmado (era referência antiga no mesmo valor, virou custo informado). Com isso moqueca, dobradinha e bobó voltaram a calcular custo, CMV e preço ideal por canal (bobó e moqueca provisórios, porque as preparações deles são estimadas; a dobradinha tem receita confirmada). O bobó estava travado só pela batata palha e pelo HF500 — os dois resolvidos.',
      'Quantidade do potinho HF500 corrigida pela regra do tamanho: 1 potinho no tamanho menor e 2 potinhos no tamanho de litro (G 1 litro) — o Bobó G estava com 1 e passou a 2, igual a moqueca e dobradinha G; arroz extra leva 1 potinho. Batata palha do bobó corrigida de 50 g iguais nos dois tamanhos para 45 g por potinho: P 0,045 kg (R$ 1,76) e G 0,090 kg (R$ 3,51). Correção só vale enquanto a ficha ainda está com o valor antigo; edição manual é respeitada.',
      'Camarão é peso CRU na ficha (esclarecimento do Elvis): no sobá de camarão a quantidade da receita já é o peso cru, custeado direto a R$ 70,00/kg, sem converter pelo rendimento. O rendimento de 40% ao fritar ficou registrado como regra de preparo (o cliente recebe frito 40% do peso cru lançado), sem mudar o custo; a conversão só se aplicaria a uma ficha com quantidade em peso frito/servido, e nenhuma ficha atual usa esse critério — o Kit Camarão do yakisoba também é quantidade crua e ficou sinalizado. A receita do sobá camarão segue estimada (gramas por tamanho a confirmar com a cozinha). Registrado também: o Elvis tratou o bobó menor como pote de 500; a divergência antiga Saipos 700ml x iFood 500ml fica sinalizada na ficha, não resolvida.',
    ],
  },
  {
    version: '2.63.0',
    date: '2026-12-24',
    time: '12:10',
    changes: [
      'Fechamento do dia, pedido pelo Elvis: nova subaba no Financeiro (PJ) que abre pelo veredito do dia — faturamento, nosso líquido iFood das duas contas, diferenças de caixa e pendências em destaque. Quatro fontes separadas, sem somar duplicado: (1) Saipos, fechamento de caixa com total por forma de pagamento, dinheiro esperado x contado, sangria e confronto da maquininha; (2) iFood Caldin e (3) iFood Ôyakisoba, contas de logins separados, uma linha por dia com pedidos, bruto, desconto da loja, desconto do iFood, bônus, entrega, taxas, promoções da loja, serviços, ajustes e iFood Pago; (4) Anota Aí como origem. O relatório diário da rotina sai às 23h20.',
      'Nosso líquido iFood do dia = bruto − desconto da loja − taxas/comissões − promoções e cupons da loja − serviços + bônus + ajustes − descontos do iFood Pago. Contrato full service: a entrega é por conta do iFood, fica como coluna informativa e nunca entra na conta. É o líquido apurado do dia (o iFood fecha domingo e paga quarta), não o dinheiro em conta. Componente que a fonte não mostrou fica vazio, o líquido não calcula e vira pendência nomeada — nunca zero escondido.',
      'Regra do robô, corrigida pelo Elvis: o robô de vendas copia as vendas do Anota Aí para o Saipos, então o Anota Aí nunca soma no faturamento consolidado (consolidado = Saipos, o norte do dia). A linha do Anota Aí virou conferência origem x cópia: venda que o robô não copiou é pendência nomeada. Lançamento de balcão no Anota Aí é ocasional: dia sem lançamento aparece "sem lançamento hoje", situação normal, nunca pendência. Dia em aberto = caixa não fechado, diferença sem justificativa, maquininha sem confronto, alguma conta iFood sem leitura, Anota Aí sem leitura ou cópia do robô não conferida. Especificação em docs/FECHAMENTO-DO-DIA.md. Nada foi alterado no Saipos, no iFood ou no Anota Aí.',
    ],
  },
  {
    version: '2.62.0',
    date: '2026-12-24',
    time: '15:00',
    changes: [
      'Fichas técnicas abastecidas de verdade, como o Elvis pediu ("colocar os preços já conhecidos... e já vamos começar nossas fichas técnicas"): sobá 18 variações, caldos de 8 sabores em P e G 1 litro, moqueca/bobó/dobradinha P e G, yakimeshi nos 4 tamanhos e yakisoba nas 56 variações (sabor x tamanho x ao molho/seco), com as preparações (caldo principal, macarrão cozido, omelete, recheios, kits) ligadas como sub-receita — produto, preparação e insumo — e a embalagem de cada porção no custo. Cada ficha calcula custo (ingredientes + embalagem), CMV e preço ideal direto e iFood (desconto confirmado de 23%); compra nova de insumo recalcula tudo sozinha, inclusive através das preparações. Preço só entrou de fonte datada (cardápios Saipos/iFood de 19/12/2026): o que não tem fonte ficou vazio como pendência nomeada "aguardando busca/preço nosso a confirmar", nunca copiado de outro sabor, tamanho ou canal. Receita estimada e custo de referência antiga aparecem com selo provisório; ficha incompleta mostra o que falta, nunca custo R$ 0,00. Omelete em dobro segue bônus sem preço extra, agora com o custo adicional por tamanho visível (provisório enquanto o ovo estiver em referência antiga).',
      'Preço de referência provisório de mercado: quando um canal ainda não tem preço nosso e existe média/referência equivalente com fonte datada, ela aparece rotulada "provisório — média/referência de mercado, confirmar preço nosso", com fonte, data, quantidade de restaurantes e faixa, e o CMV contra ela é marcado provisório; lançar o preço real substitui a referência sem apagar o histórico. Nesta passada nenhuma referência foi criada: para os preços faltantes (sobá camarão direto, sem carne no iFood, shitake direto e iFood M/G, yakimeshi GG direto) a busca de 24/12/2026 não achou média equivalente verificável em Campo Grande, então ficaram "aguardando busca", sem número inventado. A única observação datada equivalente, sobá tradicional direto do Hikari Ya (R$ 40/46/55, um restaurante só, volume não declarado), ficou registrada como observação de mercado, sem fingir média de 15. Nenhum preço foi alterado nos canais externos.',
    ],
  },
  {
    version: '2.61.0',
    date: '2026-12-24',
    time: '10:26',
    changes: [
      'Sobá cadastrado do jeito que o Elvis definiu: 6 sabores (Bovino, Suíno, Frango, Camarão, Shitake e Sem Carne) x 3 tamanhos (P, M e G) = 18 variações, cada uma com custo, preço atual, preço ideal e CMV próprios, agrupadas por tamanho primeiro na tela de resultado. Yakisoba tem 4 tamanhos; sobá, 3 — Família não entrou como quarto tamanho e ficou como pendência de confirmação quando existir. Preço só entrou com fonte real datada (cardápios Saipos/iFood lidos em 19/12/2026); preço ou custo sem fonte fica como pendência nomeada, nunca zero nem cópia de outro sabor, tamanho ou canal. Os sobás genéricos antigos não foram apagados: ficaram visíveis como sabor/tamanho a confirmar.',
      'Tamanhos por família na tela de resultado: caldos, moqueca, bobó e dobradinha em P e G 1 litro, yakimeshi e yakisoba com 4 tamanhos, cada linha produto + tamanho com preços por canal e cálculo próprio. Moqueca, bobó e dobradinha ganharam as linhas P e G 1 litro e o yakimeshi os 4 tamanhos, com preço só de fonte datada; caldo G por sabor fica para a próxima passada, sem duplicar o que já existe.',
      'Omelete em dobro virou bônus, não sabor: opcional sem preço extra para o cliente (preço definido R$ 0,00), fora das 18 linhas, com a quantidade extra de omelete por tamanho e o custo adicional como pendência nomeada até ligar o custo da preparação. A busca de mercado de sexta passa a mapear equivalentes aos 6 sabores x 3 tamanhos.',
    ],
  },
  {
    version: '2.60.0',
    date: '2026-12-24',
    time: '14:05',
    changes: [
      'Piloto do sobá em Resultado e preços, pedido pelo Elvis ("começa pelo sobá e prepara a busca de sexta"): a tela abre agrupada por tamanho primeiro — Sobá Grande, Sobá Médio, Sobá Pequeno (e Família ou tamanho a confirmar quando houver produto nesses grupos) — com cada sabor em sua linha, mantendo custo, preço atual, preço ideal e CMV próprios, sem média entre sabores ou tamanhos. Toque na linha abre a ficha.',
      'Mercado de concorrentes só no iFood: cada linha mostra atual e ideal do iFood, mercado médio, menor e maior, onde estamos (% abaixo/acima da média e posição), quantos restaurantes entraram (n) e a data da última busca. A visão direta (WhatsApp, Anota Aí e Saipos) fica separada, sem coluna de mercado. Sem coleta lançada, a linha mostra "aguardando busca" — nenhum número inventado; a busca de sexta alimenta produto a produto, com preço normal separado da promoção, fonte e data obrigatórias, valendo a última coleta de cada restaurante. Só quem tem permissão de preços vê ou registra mercado, na tela e na integração. Nenhum preço de venda, custo ou receita foi alterado.',
    ],
  },
  {
    version: '2.59.0',
    date: '2026-12-24',
    time: '09:39',
    changes: [
      'Manipulados x Industrializados separados de verdade, pedido pelo Elvis: produto comprado pronto (água, Coca, bebidas, pururuca) não tem fabricação nem receita, então saiu da lista de fichas e ganhou visão própria com contador — só preço de compra, preço de venda, margem e preço ideal por canal (direto e iFood com o desconto confirmado), com margem alvo editável (padrão 40% sobre o líquido). Não aparece mais como "ficha incompleta" com ingrediente e custo R$ 0,00: sem compra registrada é pendência nomeada "sem preço de compra". Manipulados continuam com receita, rendimento, porção e CMV; Preparações ficam em grupo próprio, fora dos vendáveis. A classificação é explícita no cadastro e editável no formulário (Tipo do produto); os conhecidos já entraram marcados e escolha manual nunca é desfeita. Industrializado também não entra na produção planejada. Resultado e preços separa os dois grupos, e nenhum produto some nem duplica entre as visões.',
      'Bloco do desconto total do iFood compacto, pedido pelo Elvis: fonte menor e mais fina, campo do percentual estreito, checkbox "valor real confirmado" e botão Salvar discretos, ocupando bem menos altura. Valor, cálculo, confirmação e comportamento de salvar continuam os mesmos.',
    ],
  },
  {
    version: '2.58.0',
    date: '2026-12-23',
    time: '19:17',
    changes: [
      'Questionário para preencher em colunas, pedido pelo Elvis: o formulário que o freelancer abre pelo link agora é uma tabela de duas colunas — na primeira coluna o campo (Nome completo, Endereço, Telefone...) e na coluna seguinte, em branco, o espaço para preencher, com cabeçalho "Informação | Preencha aqui". Vale para todos os tipos de pergunta (texto, telefone, data, número, texto longo, sim/não e dias da semana) e a tela de respostas da administração segue o mesmo padrão de colunas. Dados, permissões e o fluxo de cadastrar o freelancer e pedir para preencher continuam os mesmos.',
    ],
  },
  {
    version: '2.57.0',
    date: '2026-12-23',
    time: '19:16',
    changes: [
      'Questionários dentro de Registros, pedido pelo Elvis: saiu da barra principal e virou subaba da aba Registros (Registros → 📝 Questionários), ao lado de Registros, Presença e Ocorrências, porque cadastramos os freelancers e pedimos para preencher o questionário. O fluxo continua o mesmo: criar o questionário de cadastro do freelancer, copiar o link ou enviar no WhatsApp, a pessoa responde pelo celular sem login e as respostas ficam só para a administração. Nenhum questionário nem resposta foi perdido.',
    ],
  },
  {
    version: '2.56.0',
    date: '2026-12-23',
    time: '19:14',
    changes: [
      'Energia e água dentro de Gestão, pedido pelo Elvis: saiu da barra principal e virou subaba da aba Gestão (Gestão → ⚡ Energia e água), ao lado das tarefas e alertas. Dados, lançamentos, gráficos e faturas/comprovantes continuam os mesmos, sem perder nada. Continua só para administradores: supervisor e funcionário não veem a subaba nem os valores, e o Financeiro segue só de administradores.',
    ],
  },
  {
    version: '2.55.0',
    date: '2026-12-23',
    time: '20:15',
    changes: [
      'Ocorrências dentro de Registros, pedido pelo Elvis: o Livro de Ocorrências saiu da barra principal do administrador e virou subaba da aba Registros (Registros → 📕 Ocorrências), ao lado de Registros e Presença, porque ocorrência faz parte dos registros. Nenhum registro foi perdido e as regras continuam as mesmas: administrador lê e edita o livro da empresa dele, com fotos; funcionário e supervisor só relatam na aba Ocorrência deles, sem ler nem o próprio relato.',
    ],
  },
  {
    version: '2.54.0',
    date: '2026-12-23',
    time: '19:20',
    changes: [
      'Botões nos pendentes do Retorno das compras, pedido pelo Elvis: cada item pendente agora tem “✓ Comprei”, que dá baixa marcando comprado com quem comprou e quando (sem inventar preço nem fornecedor), e “Excluir”, com confirmação, que só remove aquele pendente da lista. Só aparece para quem pode dar baixa nas compras, sempre só na empresa aberta.',
    ],
  },
  {
    version: '2.53.0',
    date: '2026-12-23',
    time: '19:15',
    changes: [
      'Preço do ingrediente na ficha técnica, pedido pelo Elvis: cada ingrediente da ficha agora mostra o preço lançado de acordo com as compras (com data e fornecedor da última compra) em campo editável, ao lado da quantidade. O custo daquele ingrediente na ficha e o custo total do produto recalculam enquanto digita, com custo por porção e preço ideal direto (CMV alvo) no resumo da ficha.',
      'Editou o preço e salvou, ele vira o preço lançado do produto (marcado como ajuste manual na ficha) e vale para todas as fichas que usam o ingrediente; compra nova registrada depois substitui pelo preço pago. Sem compra registrada, o campo vem vazio para preencher manual, sem número inventado; estimativa de mercado continua laranja e só vira preço lançado se Elvis digitar um valor.',
    ],
  },
  {
    version: '2.52.0',
    date: '2026-12-23',
    time: '17:45',
    changes: [
      'Total com fundo laranja no Financeiro, pedido pelo Elvis: em Compras por data, a linha do total da nota (a que tem o botão Detalhes) agora tem fundo laranja forte e selo “total da nota”, bem diferente das linhas dos itens. Os cabeçalhos de bloco e de cada dia e os cartões de total seguem o mesmo padrão laranja; vencidos continuam vermelhos e entradas continuam verdes.',
    ],
  },
  {
    version: '2.51.0',
    date: '2026-12-23',
    time: '17:40',
    changes: [
      'Compras por data com período, pedido pelo Elvis: data início e data fim (hoje já vem nas duas) com botão Filtrar, sem deslizar dia a dia com Anterior e Seguinte. A lista mostra o total do período e as compras agrupadas por dia, com o total de cada dia, sempre só da aba aberta (PJ, PF ou Duvidoso, sem misturar) e só para administradores.',
    ],
  },
  {
    version: '2.50.0',
    date: '2026-12-23',
    time: '17:05',
    changes: [
      'Logotipo oficial novo da Caldin Caldos (enviado pelo Elvis) em todo o sistema: tela de entrada, cabeçalho, ícone do app instalado e favicon, sem distorcer a imagem.',
    ],
  },
  {
    version: '2.49.0',
    date: '2026-12-23',
    time: '17:30',
    changes: [
      'Embalagem no custo do produto, confirmado pelo Elvis: o custo por unidade das embalagens compradas por caixa/pacote (pote e tampa de 1 L, marmitex, colher, garfo, pote/tampa de 200 ml) entra nas fichas técnicas, então CMV, margem e preço ideal do iFood e do delivery direto passam a contar a embalagem. Nenhum preço de venda foi mudado (fase de relatórios).',
      'Ligar o custo não duplica nada: estoque continua em caixas/pacotes no item da compra, a conta do Financeiro continua uma só e Compras por data não conta a mesma compra duas vezes. Preço informado pelo Elvis sem compra/fornecedor confirmados (pote/tampa HF500) entra marcado como estimativa, nunca como compra fingida; embalagem sem custo real continua "sem custo", sem número inventado.',
    ],
  },
  {
    version: '2.48.0',
    date: '2026-12-23',
    time: '15:40',
    changes: [
      'Energia e água, pedido pelo Elvis: nova aba só para administradores para monitorar o consumo e o custo mensal, separada por empresa (Brilhante e Carandá não se misturam). Funcionário e supervisor não veem valores nem contrato — a API nega.',
      'Energia: competência, unidade, consumo kWh, injeção própria, injeção solar/de terceiro, saldo acumulado, fatura, vencimento, situação do pagamento, Pix ao fornecedor solar, tarifa do acordo, custo total, custo efetivo por kWh, leitura, potência dos painéis e fatura/comprovante anexados. Água: leitura anterior e atual do hidrômetro com consumo em m³ calculado automaticamente (atual − anterior) em destaque no histórico e no gráfico; leitura atual menor que a anterior é recusada para conferência e divergência com o m³ informado na fatura acende aviso sem apagar nenhum número.',
      'Painel com o mês mais recente, custo energia + água, variação contra o mês anterior, média dos meses anteriores e gráfico mensal de consumo; subida maior que 20% acende alerta. Campo sem dado fica vazio, nunca zero inventado, e estimativa é marcada. Lançar o mesmo mês de novo atualiza, sem duplicar, e nada cria conta nova no Financeiro.',
    ],
  },
  {
    version: '2.47.0',
    date: '2026-12-23',
    time: '13:20',
    changes: [
      'Comprovantes guardados no Financeiro, pedido pelo Elvis: cada conta a pagar e a receber ganhou o botão Detalhes, com todos os dados da conta e os anexos dela — comprovante de Pix/pagamento, notinha/nota, boleto, guia, foto ou PDF. O clipe 📎 na lista e em Compras por data mostra quando já há documento guardado.',
      'Administrador anexa pela câmera, galeria ou arquivo, vê a imagem ampliada, abre/baixa o PDF e exclui anexo com confirmação; tudo registrado em Registros. Funcionário e supervisor não listam, não abrem, não anexam e não excluem anexo do Financeiro — a API nega, não é só botão escondido. Brilhante e Carandá continuam separadas, PF/PJ/Duvidoso também.',
      'Quando o Muse lança ou baixa uma conta a partir de comprovante, nota ou boleto que o Elvis manda, ele anexa a imagem na conta correspondente, sem duplicar a mesma imagem.',
    ],
  },
  {
    version: '2.46.0',
    date: '2026-12-23',
    time: '12:00',
    changes: [
      'Livro de Ocorrências, pedido pelo Elvis: toda reclamação ou problema fica registrado, com fotos, para futuras reuniões. Nova aba Ocorrências, separada por empresa (Brilhante e Carandá não se misturam).',
      'Somente administradores leem o livro, veem as fotos, editam, excluem/arquivam, mudam o status (aberta, em apuração, resolvida, arquivada) e registram providência, responsável e prazo. Funcionário e supervisor apenas relatam pelo formulário, inclusive com foto, e depois do envio não leem nada — a API nega a leitura, não é só botão escondido.',
      'Cada ocorrência guarda data/hora, quem relatou, canal (iFood, WhatsApp, Saipos, Anota Aí, balcão), pedido, cliente, produto, categoria, descrição, gravidade, valor e até 4 fotos comprimidas, sem URL pública. Filtros por status, categoria e período para a reunião, e tudo registrado em Registros.',
    ],
  },
  {
    version: '2.45.0',
    date: '2026-12-23',
    time: '10:05',
    changes: [
      'Administrador nunca fica trancado fora, pedido pelo Elvis: em Usuários, cada pessoa ganhou o botão Redefinir senha. O administrador já logado define uma senha provisória para qualquer usuário da própria empresa sem digitar a senha antiga da pessoa nem a dele, com confirmação na tela. A pessoa entra com a provisória e o sistema obriga a criar a senha dela; as sessões abertas e links de recuperação antigos dela são encerrados, e a redefinição fica registrada em Registros.',
      'Redefinindo a própria senha, o administrador continua dentro do sistema na mesma sessão. Em Minha conta, administrador também troca a própria senha e salva o e-mail de recuperação sem digitar a senha antiga. Funcionário e supervisor continuam confirmando com a senha atual.',
      'Recuperação por e-mail ("Esqueci minha senha"): o link de uso único válido por 30 minutos já funciona quando o envio de e-mail está configurado no servidor (Resend ou SMTP nas variáveis do Render). Enquanto não estiver configurado, a tela de entrada e a aba Usuários avisam honestamente que ainda não está ativada e que o administrador redefine a senha pelo botão novo — o sistema não finge que enviou e-mail.',
    ],
  },
  {
    version: '2.44.0',
    date: '2026-12-23',
    time: '01:45',
    changes: [
      'Financeiro visual novo, pedido pelo Elvis: painel moderno no topo das Contas com saldo previsto das contas em aberto (entradas previstas menos boletos a pagar lançados, sem presumir pagamento), barras de a pagar x a receber e cartões de vencidos (vermelho), vence hoje (amarelo), vence amanhã, próximos 7 dias, entradas em 7 dias (verde, repasse e recebíveis) e sem vencimento.',
      'Linha do tempo dos próximos 14 dias, dia a dia, com saídas em vermelho e entradas em verde, e cartão "O que aconteceu" com as últimas baixas da aba (pago/recebido, data e forma). Vencidos vêm primeiro na lista, depois boletos a pagar e entradas previstas a receber.',
      'Nada muda nas regras: só administradores veem valores, PJ/PF/Duvidoso continuam totalmente separados, nenhum valor foi inventado e nenhuma conta ganha baixa sozinha.',
    ],
  },
  {
    version: '2.43.0',
    date: '2026-12-22',
    time: '12:10',
    changes: [
      'Fichas técnicas → Resultado e preços virou a visualização final em lista pedida pelo Elvis: Nome do Produto, Valor Atual, Valor Ideal e Margem comparativa do Mercado, separada em duas partes — Preço para iFood e Preço para WhatsApp, Anota Aí e Saipos. Toque num produto para abrir a ficha.',
      'Margem comparativa do Mercado compara o valor atual com a média do mesmo produto em 15 restaurantes da região com ótima reputação e estabelecidos (nada de restaurante que começou neste ano). Produto ainda sem busca lançada mostra "aguardando busca", sem número inventado; a busca de mercado alimenta a coluna produto a produto.',
      'Valor Ideal continua proposta para o CMV bater a meta de 30% (iFood com desconto de 23% ainda como hipótese): fase de relatórios, nenhum preço foi mudado.',
    ],
  },
  {
    version: '2.42.0',
    date: '2026-12-21',
    time: '00:20',
    changes: [
      'Vendas preparadas para Saipos e Anota Aí: cada lançamento pode guardar plataforma, unidade (Brilhante, Carandá, Oyakisoba, Monte Castelo), canal, turno, forma de pagamento, pedidos, ticket médio, bruto, taxas, descontos, líquido/repasse e origem da importação. Campos novos são opcionais; lançamento antigo continua válido.',
      'Integração de vendas: a chave do Muse pode ler o dia e lançar o fechamento (comando venda/vendas). Com referência estável do fechamento, reimportar o mesmo dia atualiza o lançamento em vez de duplicar. Repasse a receber só vira conta quando informado como a receber (iFood continua como antes). Nenhum preço foi mudado.',
    ],
  },
  {
    version: '2.41.0',
    date: '2026-12-20',
    time: '16:00',
    changes: [
      'Embalagem com contagem, teto semanal e trava de compra, em Itens → Embalagem, nas duas empresas separadas. A contagem física fica separada do estoque do sistema: contar o que tem na prateleira não muda o estoque, só registra a diferença para conferir consumo, perda ou lançamento. Ajustar o estoque do sistema para a contagem é ação separada, só de administrador.',
      'Teto semanal de gasto com embalagem definido pelo administrador (semana de segunda a domingo), com gasto da semana, restante e percentual do teto na tela. Compra de embalagem que estourar o teto só registra com aprovação de um administrador antes; sem aprovação, a compra é recusada com o valor do teto, o já gasto e quanto a compra levaria.',
      'Consumo por pedido: com venda e pedidos registrados na semana em Vendas e repasse, a tela mostra o gasto de embalagem por pedido. Sem venda registrada, nenhum número é inventado.',
    ],
  },
  {
    version: '2.40.0',
    date: '2026-12-20',
    time: '15:45',
    changes: [
      'Abastecer ficha guiado dos 5 pratos principais, em Fichas técnicas → Abastecer 5 principais: Yakisoba Tradicional, Sobá Tradicional, caldo 500 ml, caldo 1 L e dobradinha, nas duas empresas separadas. Cada prato mostra o que falta — quantidade dos ingredientes, rendimento, porção, preço WhatsApp, custo de embalagem — e o botão Abastecer abre o preenchimento guiado, salvando sem apagar o resto da ficha e sem inventar número.',
      'O caldo 1 L ganhou ficha própria, separada do 500 ml, com porção de 1.000 ml, embalagem de 1 L por porção e preço iFood de prateleira registrado; preço WhatsApp continua a confirmar.',
      'Custo das embalagens na mesma tela: informe o custo por unidade de cada embalagem usada nas fichas (pote, tampa, sacola, talher/hashi). O que ficar vazio continua marcado sem custo; registrando a compra em unidades, o custo real substitui o valor informado.',
      'Alerta de CMV acima da meta de 30%: quando o CMV calculado passa da meta, aparece selo vermelho no prato guiado e na aba Resultado e preços, por canal (WhatsApp/iFood). É relatório para enxergar; nenhum preço foi mudado.',
    ],
  },
  {
    version: '2.39.0',
    date: '2026-12-20',
    time: '15:30',
    changes: [
      'Vendas e repasse por canal, turno e empresa, dentro do Financeiro na aba Pessoa Jurídica, só para administradores: registre a venda do dia por canal (iFood, Anota Aí, WhatsApp, balcão) e turno (almoço/janta), com pedidos e ticket médio, nas duas empresas separadas. É fase de relatórios: medir e enxergar, sem mudar preço de nada.',
      'Venda bruta separada do repasse líquido. Repasse real do iFood informado vira conta a receber PJ no Financeiro, uma só por venda, sem duplicar; editar o líquido atualiza a mesma conta ainda não recebida. Sem repasse informado, o líquido aparece como estimativa pela hipótese de desconto de 23%, marcada, sem virar conta a receber.',
      'Fechamento do dia simples: conferir as vendas do dia e tocar em Fechar o dia; dá para reabrir e corrigir. Vendas são só da loja (PJ) e nunca aparecem na aba Pessoa Física.',
    ],
  },
  {
    version: '2.38.0',
    date: '2026-12-20',
    time: '15:20',
    changes: [
      'Financeiro do jeito que o Elvis reexplicou: ao abrir, duas abas de escolha no topo, Pessoa Jurídica e Pessoa Física (e Duvidoso ao lado), sempre a Pessoa Jurídica em primeiro plano. Clicando na abinha Pessoa Física, tudo abaixo troca para só dados de pessoa física, sem misturar em nenhum momento com pessoa jurídica — e o inverso na aba jurídica.',
      'Compras por data entrou para dentro da aba aberta: na aba PJ só aparecem as compras da loja e o total delas; na aba PF só as compras pessoais e o total delas. Antes a tela de compras mostrava PJ, PF e Duvidoso juntos, com total somado.',
      'O selo de contas vencidas só aparece na aba aberta, para nada da outra titularidade aparecer na tela. Vale nas duas empresas, Brilhante e Carandá, e o Financeiro continua só para administradores.',
    ],
  },
  {
    version: '2.37.0',
    date: '2026-12-20',
    time: '15:10',
    changes: [
      'Todos os produtos do cardápio iFood da Caldos Caldin - R. Brilhante (leitura de 18–19/12/2026) entraram nas fichas técnicas das duas empresas, Brilhante e Carandá, separadas por empresa: caldos, sobás, yakisobas, moquecas e bobó, yakimeshi, casadinho, pururucas, combos, congelados, sobremesas e bebidas, para abastecer quantidades e rendimento. As 7 fichas que já existiam foram completadas, sem apagar nada.',
      'Preço lançado na ficha é o preço de prateleira do iFood quando registrado; produto sem preço registrado entra marcado "a confirmar" e o preço do WhatsApp fica para confirmar, sem presumir igual ao iFood.',
      'Embalagem calculando no CMV: cada ficha ganhou a embalagem por porção (pote/marmita do tamanho, tampa, sacola e talher/hashi quando aplicável). O custo da embalagem soma no custo de cada pote, no CMV e no preço ideal, e recalcula a cada compra registrada da embalagem. Sem compra registrada, a ficha mostra "embalagem sem custo", sem inventar valor; sacola, colher, garfo, hashi e guardanapo ganharam item "(unidade — ficha)" para registrar a compra em unidades.',
      'Na edição da ficha, cada linha pode ser marcada como receita ou embalagem/porção; a aba Resultado e preços mostra o custo da embalagem por pote separado do custo da receita.',
    ],
  },
  {
    version: '2.36.0',
    date: '2026-12-20',
    time: '14:55',
    changes: [
      'Ajuda do sistema, escondida: no topo da tela ficou um botão discreto "❓ Ajuda". Ele não ocupa a tela e as explicações só aparecem quando a pessoa toca para abrir; no uso normal, nada muda.',
      'Dentro da Ajuda, cada assunto é uma aba que abre e fecha, uma por vez e fechada por padrão: entrar e selecionar a empresa (Brilhante/Carandá), Meu dia e tarefas, checklist do dia, lista de compras e baixa, estoque e preços, câmara fria, presença, fichas técnicas, Resultado e preços (CMV e preço ideal), Financeiro PF/PJ e boletos, Compras por data, usuários e mensagem de acesso, o que cada perfil vê e Minha conta.',
      'A Ajuda é visível para todos os usuários logados, em linguagem simples. Assunto de administrador vem marcado como "só administradores" e a explicação não mostra valor nem dado de nenhuma empresa.',
    ],
  },
  {
    version: '2.35.1',
    date: '2026-12-20',
    time: '14:52',
    changes: [
      'A lista de compras da Caldos Caldin Carandá passou a ser a mesma base atual da Brilhante: mesmos produtos e insumos, setores Cozinha e Recepção, grupos, mínimos, dias, unidades, categorias e frequências, para o Gustavo não começar do zero. Foi copiado só o cadastro do item: estoque atual zerado, sem custo, sem preço de mercado, sem histórico de preço, sem compra e sem pendente da Brilhante.',
      'As fichas técnicas da Brilhante também foram copiadas para a Carandá só com o produto e os ingredientes. Quantidade de ingrediente, rendimento, porção, preço WhatsApp e preço iFood nascem em branco para Gustavo/Elvis abastecerem; a aba Resultado e preços mostra o que falta e só calcula custo, CMV e preço ideal quando a ficha estiver abastecida, sem inventar número.',
      'Tudo continua separado por empresa: compra, estoque, preço, pendente, ficha, financeiro, boleto e relatório lançados na Carandá não aparecem na Brilhante, e vice-versa.',
    ],
  },
  {
    version: '2.35.0',
    date: '2026-12-20',
    time: '14:50',
    changes: [
      'Empresa 002 criada: Caldos Caldin Carandá, separada da Brilhante como um banco de dados novo — usuários, itens, estoque, compras, financeiro, tarefas, presença, fichas e relatórios próprios, sem misturar com a empresa 1. Na entrada, selecione Caldos Caldin Carandá para trabalhar nela.',
      'Administradores da Carandá: Gustavo, Elvis e Anney. Elvis e Anney entram com o mesmo usuário e senha da Brilhante, escolhendo a empresa na tela de entrada. Gustavo entra com senha provisória e o sistema obriga a criar a senha dele no primeiro acesso, antes de liberar as telas.',
      'Cada empresa tem campo de CNPJ próprio, separado: o administrador preenche em Minha conta → Dados da empresa. A Carandá nasce com o CNPJ em branco para Elvis/Gustavo cadastrarem o número dela; financeiro, boletos e relatórios de cada empresa ficam identificados pelo CNPJ daquela empresa.',
      'Senha provisória definida pela administração também passou a exigir troca no primeiro acesso. A mensagem de acesso dos usuários continua montando com a empresa certa de cada pessoa.',
    ],
  },
  {
    version: '2.34.0',
    date: '2026-12-20',
    time: '14:44',
    changes: [
      'Usuários ganhou o botão Mensagem de acesso em cada pessoa (só administradores veem a aba Usuários): monta a mensagem pronta de como entrar no Checklist — link do sistema, empresa que a pessoa deve selecionar, nome de usuário dela, passo a passo para entrar, como deixar o ícone na tela de início (iPhone pelo Safari e Android pelo Chrome) e o que fazer se esquecer a senha. A senha da pessoa nunca vai na mensagem.',
      'Na mensagem pronta dá para copiar, compartilhar ou abrir direto no WhatsApp da pessoa com o texto já preenchido (quando o celular está cadastrado; sem celular, copiar/compartilhar). O sistema não dispara mensagem sozinho: o envio é o administrador quem faz, tocando no botão.',
    ],
  },
  {
    version: '2.33.0',
    date: '2026-12-20',
    time: '14:16',
    changes: [
      'Fichas técnicas ganharam a aba Resultado e preços ao lado: resultado de cada produto reunido, com custo da receita e por pote, preço de venda no WhatsApp e no iFood lado a lado, receita líquida, CMV atual contra a meta, preço ideal para bater a meta de CMV (no iFood já com o desconto total, marcado como hipótese enquanto o repasse não confirmar), diferença para o ideal e margem por pote. O mesmo comparativo aparece dentro de cada ficha.',
      'Tudo que é comprado altera o CMV: compra nova de insumo atualiza o custo e o histórico e recalcula custo, CMV e preço ideal de todas as fichas que usam aquele insumo, na hora e sem clique de confirmação. Preço médio de mercado continua com fundo laranja (estimativa) e a compra real substitui automaticamente.',
      'Ficha sem quantidade, sem custo, sem rendimento ou sem porção mostra o que falta e fica sem CMV e sem preço ideal — nenhum número inventado; o custo total aparece como parcial conhecido. Com custo completo e só faltando preço de venda, o preço ideal já aparece para cadastrar.',
    ],
  },
  {
    version: '2.32.0',
    date: '2026-12-20',
    time: '14:14',
    changes: [
      'Nova tela Compras por data dentro do Financeiro (botão ao lado de Contas), somente para administradores (Elvis e Anney): funcionário comum não vê nem a tela nem os valores, igual ao resto do Financeiro.',
      'Escolha a data — hoje já vem selecionado — e veja tudo que foi comprado naquele dia, item por item, com fornecedor, quantidade, valor e o total do dia, separado em PJ Caldos Caldin, PF Elvis e Duvidoso. Botões Anterior e Seguinte navegam dia a dia, e Voltar para hoje retorna ao dia atual.',
      'A lista junta as compras já registradas (compra de item com preço e compra lançada no Financeiro, como as compras PF) sem duplicar: compra a prazo aparece no dia da compra e a conta a pagar dela não entra de novo. Nenhum valor foi alterado.',
      'Conta nova no Financeiro ganhou a marca "É compra" com a data da compra, para a compra lançada direto no Financeiro cair no dia certo em Compras por data.',
    ],
  },
  {
    version: '2.31.0',
    date: '2026-12-20',
    time: '00:46',
    changes: [
      'Financeiro em abas de formulário: na aba Pessoa Jurídica a visualização é somente das coisas da PJ; mudando para a aba Pessoa Física muda tudo, com o mesmo estilo, só com as coisas pessoais (Duvidoso na aba dele, sem misturar).',
      'Data inicial e data final já vêm preenchidas com hoje, com botão Filtrar (e botão Hoje para voltar): ao filtrar, lista todos os pagamentos efetuados e recebimentos do período, com o total gasto e o total recebido bem visíveis — dá para ver o que já foi pago hoje e quanto foi. Trocar as datas sem tocar em Filtrar não muda a lista, e a tela avisa para filtrar.',
      'Contas a pagar, Contas a receber e Vencidos e atrasados (em vermelho) continuam mostrando as contas em aberto da aba, com filtro por mês e busca; o período de datas não esconde conta em aberto. Nenhum valor nem classificação foi alterado; continua só para administradores (Elvis e Anney).',
    ],
  },
  {
    version: '2.30.1',
    date: '2026-12-19',
    time: '23:59',
    changes: [
      'Financeiro com separação total entre as abas: a primeira aba é Pessoa Jurídica (PJ Caldos Caldin, a que abre) e mostra somente as coisas da loja; a aba Pessoa Física (PF Elvis) abre outro financeiro, totalmente diferente, só com as coisas pessoais; Duvidoso fica na aba dele, sem misturar nas duas. Cada aba é um financeiro próprio e completo: totais, filtro por mês e por data, busca, Contas a pagar, Contas a receber, Vencidos e atrasados em vermelho e Pagos e recebidos são só daquela titularidade — inclusive os meses do filtro e a busca, que não vazam de uma aba para a outra.',
      'Correção visual das abas no celular: Pessoa Jurídica, Pessoa Física e Duvidoso cabem na tela sem cortar nem sobrepor, com fonte menor e o selo vermelho de vencidas dentro da própria aba, no canto. Cartões de totais em grade 2×2 igual e filtros no padrão: mês em cima, Data de e Data até lado a lado.',
    ],
  },
  {
    version: '2.30.0',
    date: '2026-12-19',
    time: '23:52',
    changes: [
      'Financeiro reorganizado em duas abas em cima: Pessoa Física (PF Elvis) e Pessoa Jurídica (PJ Caldos Caldin), com a aba Duvidoso ao lado para o que ainda não foi classificado. Dentro de cada aba a tela se repete igual: totais da aba, filtro por mês, filtro por data (de/até) e busca, Contas a pagar, Contas a receber e, abaixo, Vencidos e atrasados e Pagos e recebidos — cada bloco com quantidade e total sempre no mesmo lugar.',
      'Conta vencida/atrasada identificada em vermelho de forma clara nas duas abas: fundo vermelho claro, barra vermelha na lateral, selo ⚠ VENCIDO com os dias de atraso, valor e vencimento em vermelho. A aba PF/PJ também mostra um selo vermelho com quantas contas vencidas há nela, mesmo sem abrir.',
      'Conta nova já nasce na titularidade da aba aberta. Nenhum valor nem classificação foi alterado; continua só para administradores (Elvis e Anney).',
    ],
  },
  {
    version: '2.29.2',
    date: '2026-12-19',
    time: '22:14',
    changes: [
      'Marcar presença também pela integração (Muse): Elvis dita quem veio trabalhar e a presença do dia é registrada pelo nome, sem inventar horário de entrada/saída e sem alterar quem já estava marcado. Nome fora do cadastro não marca ninguém pela metade, e toda marcação fica nos Registros.',
    ],
  },
  {
    version: '2.29.1',
    date: '2026-12-19',
    time: '18:25',
    changes: [
      'Editar conta do Financeiro também pela integração (Muse): corrigir descrição, fornecedor/cliente, valor, vencimento e titularidade de conta já lançada, mudando só o campo enviado e sem apagar a baixa já dada. Na tela, o ✎ de cada conta continua só para administradores (Elvis e Anney), e toda edição fica registrada nos Registros com o antes e o depois.',
      'Corrigida a grafia do fornecedor de macarrão nas duas contas em aberto: Comercial Daiji (saldo de R$ 1.322,50 e R$ 420,00 de 19/12). Nenhum valor foi alterado.',
    ],
  },
  {
    version: '2.29.0',
    date: '2026-12-19',
    time: '17:48',
    changes: [
      'Financeiro com separação pessoa física x pessoa jurídica: cada conta tem titularidade — PJ Caldos Caldin (loja, padrão), PF Elvis (pessoal/família) ou Duvidoso (classificar depois) — para Elvis e Anney lançarem separados. A aba ganhou filtro PJ/PF/Duvidoso, cartões de totais por titularidade e etiqueta em cada conta; editar a conta permite reclassificar.',
      'Compras registradas também guardam a titularidade (padrão PJ, fornecedor da loja), e compra a prazo gera a conta a pagar já na titularidade certa.',
      'Contas atuais migradas como PJ Caldos Caldin, exceto a do Fabrício (R$ 50), que ficou como Duvidoso até Elvis classificar. Nenhum valor foi alterado.',
    ],
  },
  {
    version: '2.28.0',
    date: '2026-12-19',
    time: '14:11',
    changes: [
      'Nova opção "Esqueci minha senha" na tela de entrada: a pessoa informa a empresa e o usuário ou e-mail cadastrado e recebe por e-mail um link para criar uma senha nova (vale 30 minutos, uso único; ao redefinir, as sessões abertas são encerradas). A resposta é sempre a mesma, exista a conta ou não.',
      'Cadastro do e-mail de recuperação em Minha conta (com a senha atual para confirmar) e no cadastro de usuários pelo administrador. Sem e-mail cadastrado, a recuperação é pelo administrador.',
      'O envio do e-mail precisa ser configurado no servidor (Resend ou SMTP, por variáveis de ambiente). Enquanto não estiver configurado, a tela de recuperação avisa que ainda não está ativada, em vez de fingir que enviou.',
    ],
  },
  {
    version: '2.27.3',
    date: '2026-12-19',
    time: '13:46',
    changes: [
      'Logotipo novo e melhorado da Caldin Caldos, desenhado em vetor (SVG) para ficar nítido em qualquer tamanho: selo laranja com a tigela de caldo vermelha e vapor, aplicado na tela de entrada, no topo do app, no favicon e no ícone do app instalado (PWA). A imagem antiga, que aparecia quebrada no login, saiu.',
    ],
  },
  {
    version: '2.27.2',
    date: '2026-12-19',
    time: '13:32',
    changes: [
      'Financeiro: fonte dos valores nos cartões de totais menor e automática conforme o tamanho do valor, para caber dentro do cartão no celular sem vazar nem sobrepor o vizinho (vale também para A receber, Recebido no mês e valores grandes nas linhas de conta).',
    ],
  },
  {
    version: '2.27.1',
    date: '2026-12-19',
    time: '13:28',
    changes: [
      'Correção na tela de entrada: a empresa da loja vem selecionada por padrão (a última usada no aparelho) e a lista de empresas tenta carregar de novo se falhar, em vez de ficar só "Administrador da plataforma".',
      'Se o seletor estiver em "Administrador da plataforma", o usuário da loja entra direto na empresa dele com usuário e senha, sem precisar trocar nada na tela.',
    ],
  },
  {
    version: '2.27.0',
    date: '2026-12-19',
    time: '12:11',
    changes: [
      'Nova aba Financeiro, somente para administradores (Elvis e Anney): contas a pagar e a receber com vencimento, valor, fornecedor/cliente, situação (a vencer, vencido, pago/recebido), filtros, busca e totais (a pagar, vencido, pago no mês, a receber, recebido no mês). Funcionário e supervisor não veem a aba nem os valores.',
      'Baixa de conta com data do pagamento, valor pago e forma de pagamento (✓ verde), com desfazer baixa; vencidas em vermelho.',
      'Compra registrada como a pagar (a prazo) vira conta a pagar no Financeiro, sem duplicar ao relançar a mesma compra.',
      'Integração (Muse): lançar conta/boleto, listar pendentes com totais e dar baixa pelo nome do fornecedor ou pelo id, para registrar quando Elvis disser que pagou; novo escopo financeiro para chaves de integração.',
    ],
  },
  {
    version: '2.26.1',
    date: '2026-12-19',
    time: '11:07',
    changes: [
      'Integração (Muse): corrigir a unidade de medida de um item (ex.: de "unidade" para kg) sem apagar dados — com estoque/custo, só converte dentro da mesma família.',
      'Integração (Muse): lançar custo real de nota antiga (preço pago, com data e fornecedor da nota) como custo do item e no histórico, sem fingir compra nova e sem somar estoque já consumido; preço de mercado pode corrigir a unidade junto do lançamento.',
    ],
  },
  {
    version: '2.26.0',
    date: '2026-12-19',
    time: '14:21',
    changes: [
      'Ficha técnica abastecida pela compra: ao registrar a compra com preço, o custo do ingrediente atualiza e todas as fichas que usam o item recalculam custo, CMV e margem, mostrando a última compra (data, fornecedor e preço) e a origem do custo.',
      'Lista de fichas mostra completa/incompleta e o que falta abastecer em cada uma (ingrediente sem quantidade ou sem custo, sem rendimento, sem porção, sem preço de venda), com o resumo de itens com custo.',
      'Apelidos de item: o nome como vem na nota do fornecedor pode apontar para o ingrediente do catálogo, para a compra alimentar a ficha certa.',
      'Integração (Muse): abastecer/atualizar ficha ditando ingredientes e quantidades, mapear nome da nota e consultar margem e faltas de todas as fichas.',
      'Ingrediente sem compra pode receber preço médio de mercado como custo provisório, sempre com fundo laranja e marcado "preço de mercado (estimativa)" no item, na ficha e no painel; a compra real substitui automaticamente. Preço real não tem fundo laranja.',
      'Painel de CMV por canal: cada prato com preço WhatsApp e preço iFood, desconto total do iFood configurável (23% inicial é hipótese até confirmar) e CMV/margem por canal em verde/amarelo/vermelho contra a meta; ficha incompleta aparece sem margem inventada.',
    ],
  },
  {
    version: '2.25.0',
    date: '2026-12-19',
    time: '09:54',
    changes: [
      'Produção de amanhã: monte os pratos das fichas técnicas com as quantidades e veja a lista total de ingredientes cruzada com o estoque (✓ tem, ✕ falta, abaixo do mínimo).',
      'As faltas da produção viram tarefas para os responsáveis escolhidos e/ou pedidos de compra, uma única vez por produção.',
      'Ficha técnica mostra a margem por pote; integração (Muse) consulta e cria fichas e monta/consulta a produção.',
    ],
  },
  {
    version: '2.24.1',
    date: '2026-12-19',
    time: '09:46',
    changes: [
      'Integração (Muse): consultar e registrar a temperatura da câmara fria (almoço/noite), com a mesma faixa aceita da tela e registro de auditoria.',
    ],
  },
  {
    version: '2.24.0',
    date: '2026-12-19',
    time: '04:10',
    changes: [
      'Controle de estoque: cada item tem quantidade em estoque e estoque mínimo, com alerta "estoque baixo · comprar" e botões −/+ na lista de itens.',
      'Compra registrada soma ao estoque, atualiza o custo do item com o preço pago e guarda o histórico de preços (data, quantidade, preço e fornecedor) para comparar.',
      'Integração (Muse): registrar compra com preço, cadastrar item novo, consultar estoque, lançar entrada/saída e ver histórico de preços.',
    ],
  },
  {
    version: '2.23.0',
    date: '2026-12-16',
    time: '12:00',
    changes: [
      'Integrações: nova área "Presença" (só consulta) para ver quem está na empresa e quem faltou, em um dia ou em até 31 dias.',
      'Integrações: nova área "Tarefas" para criar tarefa, com responsável pelo nome ou por setor.',
    ],
  },
  {
    version: '2.22.1',
    date: '2026-12-16',
    time: '11:00',
    changes: [
      'Checklist: pedido já enviado para compra aparece no próprio checklist, com "✓ Comprei" e "Recusar" para quem pode dar baixa.',
      'Compras: o botão "Descartar" passou a se chamar "Recusar".',
    ],
  },
  {
    version: '2.22.0',
    date: '2026-12-16',
    time: '10:00',
    changes: [
      'Integrações: o administrador cria uma chave para o Muse (em Conta), escolhendo as áreas: compras e/ou checklist.',
      'Com a chave, dá para lançar pedidos de compra, dar baixa, e marcar tem ou comprar no checklist. Tudo fica nos Registros como “muse:nome”.',
      'A chave aparece uma única vez; dá para revogar a qualquer momento.',
    ],
  },
  {
    version: '2.21.1',
    date: '2026-12-13',
    time: '12:00',
    changes: [
      'Questionários: modelos prontos (cadastro de funcionário, cadastro de freelancer e em branco).',
      'Página de resposta no formato de formulário: cada pergunta em uma linha, com espaço para escrever logo abaixo.',
    ],
  },
  {
    version: '2.21.0',
    date: '2026-12-13',
    time: '11:00',
    changes: [
      'Novo: Questionários (aba para administradores). Crie um formulário de cadastro (nome, endereço, trabalho anterior, referência, dias disponíveis), copie o link e envie.',
      'A pessoa responde pelo celular, sem login. A página mostra quem pede as informações e para quê.',
      'As respostas ficam em "Ver respostas", só para a administração. Dá para excluir uma resposta.',
    ],
  },
  {
    version: '2.20.1',
    date: '2026-12-13',
    time: '10:00',
    changes: [
      'Compras: o botão "✓ Comprei" aparece para o administrador (antes ficava escondido).',
      'Compras: novo botão "Descartar" tira um pedido da lista sem marcar como comprado.',
      'Baixa de compras para supervisor depende de a permissão "Pode dar baixa" estar marcada.',
    ],
  },
  {
    version: '2.20.0',
    date: '2026-12-13',
    time: '09:00',
    changes: [
      'Frequência de conferência por item: todo dia, semanal (dias da semana escolhidos) ou mensal (dia do mês). Itens só aparecem no checklist nos dias certos.',
      'Itens antigos continuam aparecendo todo dia: revise a frequência em Itens.',
      'Checklist em lista: uma linha por item, com botões pequenos.',
      'Compras: "Já comprado" fica recolhido, para não atrapalhar a lista de pedidos.',
    ],
  },
  {
    version: '2.19.0',
    date: '2026-12-10',
    time: '09:00',
    changes: [
      'Compras: cada item tem uma categoria (embalagens, mercado, limpeza, bebidas, carnes e frios, hortifruti, outros). Itens antigos ficam em "mercado": revise em Itens.',
      'Lista de compras separada em "Comprar no mercado" e "Pedir para entregar", por categoria.',
      'WhatsApp: a lista sai organizada por categoria, com o que vai ao mercado primeiro e o que é para entregar depois.',
      'Já comprado: os itens comprados saem da lista e ficam por 7 dias em "Já comprado", com opção de desfazer.',
    ],
  },
  {
    version: '2.18.0',
    date: '2026-12-09',
    time: '11:00',
    changes: [
      'Meu dia: "Para fazer hoje" mostra só o que foi designado para a própria pessoa (ou ao seu setor, quando a tarefa não tem pessoa), inclusive para administrador e supervisor.',
      'Tarefas de outros funcionários ficam na Gestão, com o nome de quem recebeu.',
    ],
  },
  {
    version: '2.17.0',
    date: '2026-12-09',
    time: '10:00',
    changes: [
      'Bom dia: todos os dias a tela inicial mostra uma mensagem de incentivo com passagem bíblica (livro, capítulo e versículo).',
      'Banco de versículos gravado no sistema; cada dia traz um versículo diferente do anterior.',
    ],
  },
  {
    version: '2.16.0',
    date: '2026-12-04',
    time: '09:00',
    changes: [
      'Cada tela tem "Como usar esta tela" no topo, com explicação curta e prática (fica recolhido até ser aberto).',
      'Transição suave ao trocar de aba, toque mais firme nos botões e opção para reduzir movimento.',
    ],
  },
  {
    version: '2.15.0',
    date: '2026-12-03',
    time: '20:00',
    changes: [
      'Compras: cada pedido em uma linha só, com fonte menor e botão OK pequeno à direita.',
      'Quem pediu e quando só aparecem ao tocar no item.',
    ],
  },
  {
    version: '2.14.0',
    date: '2026-12-03',
    time: '19:00',
    changes: [
      'Presença: novo botão "⚠ Faltou" para quem combinou de vir e não veio (diferente de ausente).',
      'Falta pode ter motivo (ex.: não avisou); o relatório do período lista as faltas.',
    ],
  },
  {
    version: '2.13.0',
    date: '2026-12-03',
    time: '18:00',
    changes: [
      'Checklist: campo de busca para achar um produto sem rolar a lista; a busca mostra o item de todos os setores.',
      'Cada item ocupa uma linha só, com fonte menor e botões compactos (✓ Tem e 🛒 Comprar).',
    ],
  },
  {
    version: '2.12.0',
    date: '2026-12-03',
    time: '17:00',
    changes: [
      'Relatórios: as tarefas têm período próprio (de / até), separado do relatório de compras.',
      'Filtro das tarefas: Todas, Feitas ou Pendentes (não feitas até o dia de hoje).',
    ],
  },
  {
    version: '2.11.0',
    date: '2026-12-03',
    time: '16:00',
    changes: [
      'Permissões do supervisor: o administrador marca o que cada supervisor pode fazer (itens, preços, relatórios, tarefas e Gestão, avisos, câmara fria, não realizadas, presença).',
      'Administrador tem tudo; funcionário continua restrito ao próprio checklist, compras e Meu dia.',
      'Supervisor sem a permissão de preços não vê nem altera custos; sem a permissão de itens não vê a aba Itens.',
    ],
  },
  {
    version: '2.10.0',
    date: '2026-12-03',
    time: '15:00',
    changes: [
      'Câmara fria: o administrador pode escolher um dia anterior e registrar ou corrigir a temperatura esquecida (dia anterior fica marcado no registro).',
      'Não é possível registrar temperatura de um dia que ainda não chegou; funcionários só registram o dia de hoje.',
    ],
  },
  {
    version: '2.9.0',
    date: '2026-12-03',
    time: '14:00',
    changes: [
      'Gestão: os botões "Nova tarefa" e "Novo recado" ficam no topo, e os recados do dia logo abaixo.',
      'Tarefas cadastradas agrupadas por funcionário (ou por setor), com botão "+ Tarefa" em cada grupo para incluir uma tarefa já com a pessoa escolhida.',
      'Opção "Lista geral" para ver todas as tarefas em uma lista só.',
    ],
  },
  {
    version: '2.8.2',
    date: '2026-12-03',
    time: '13:00',
    changes: [
      'Preços (custo, CMV, preço de venda) só aparecem para administrador e supervisor; funcionário vê só a receita e as quantidades.',
      'Cadastro de itens, relatórios e preços ficam restritos a administrador e supervisor.',
    ],
  },
  {
    version: '2.8.1',
    date: '2026-12-03',
    time: '12:00',
    changes: [
      'Meu dia: as tarefas de hoje aparecem primeiro.',
      'Atrasadas e pendentes ficam em um bloco à parte, recolhido quando há muitas; cada tarefa aparece uma vez, com as datas em que ficou pendente.',
      'Letras e espaçamentos da lista menores, para caber mais tarefas na tela.',
    ],
  },
  {
    version: '2.8.0',
    date: '2026-12-03',
    time: '10:00',
    changes: [
      'Nova tela inicial "Meu dia" para todos (inclusive administradores): saudação de bom dia, boa tarde ou boa noite e as tarefas do dia, com um círculo para marcar como feita.',
      'Tarefas feitas saem da lista e ficam em "Concluídas hoje"; pendências de dias anteriores aparecem no topo.',
      'Lembrete pessoal: qualquer pessoa cria um lembrete para o próprio dia (ex.: comprar embalagem na semana que vem). Só a própria pessoa vê.',
      'Recados do dia: o administrador escreve um recado e escolhe as datas em que ele aparece (um dia, uma semana etc.), em Gestão.',
      'Relatório de tarefas não realizadas agora é só para o administrador.',
      'A aba Painel virou Gestão, para o administrador e o supervisor.',
    ],
  },
  {
    version: '2.7.0',
    date: '2026-12-01',
    time: '14:30',
    changes: [
      'Gerar PDF de qualquer relatório ou impresso (A4), pronto para imprimir.',
      'Compartilhar PDF: no celular abre o menu do aparelho (WhatsApp, e-mail etc.) com o PDF; no computador baixa o arquivo.',
      'O gerador de PDF é carregado só quando você toca no botão; precisa de internet nesse momento.',
    ],
  },
  {
    version: '2.6.0',
    date: '2026-12-01',
    time: '14:00',
    changes: [
      'Botão "Compartilhar" nos relatórios e impressos: no celular abre o menu do aparelho com o arquivo CSV (ex.: WhatsApp, e-mail).',
      'Se o aparelho não enviar arquivo, compartilha o texto do relatório; no computador, abre o WhatsApp com o texto.',
    ],
  },
  {
    version: '2.5.0',
    date: '2026-12-01',
    time: '13:30',
    changes: [
      'Manutenção de todos os equipamentos, não só da câmara fria: freezer, ventiladores, climatizador, ar condicionado, coifa, motor da coifa, fogão etc.',
      'Cada manutenção tem um equipamento; a lista de Manutenção é agrupada por equipamento.',
      'Relatório de manutenção separado da produção: em Impressos, com situação atual e manutenções feitas no período (A4 e CSV).',
      'Relatório para a vigilância sanitária ficou só com temperatura e produção.',
    ],
  },
  {
    version: '2.4.0',
    date: '2026-12-01',
    time: '13:00',
    changes: [
      'Horário de trabalho (entrada e saída) para funcionários e freelancers, no cadastro.',
      'Presença do dia separada por turno: manhã (entrada antes das 12:00), tarde e sem horário cadastrado.',
      'Horário do dia pode ser ajustado na presença; se não for alterado, usa o horário do cadastro.',
      'Impressão e CSV da presença do dia mostram turno e horário, ordenados por turno.',
    ],
  },
  {
    version: '2.3.1',
    date: '2026-12-01',
    time: '12:30',
    changes: [
      'Painel: as tarefas de hoje agora têm os botões "Em andamento", "Feito" e "Não realizado", como na tela Hoje.',
      'Tarefa feita aparece com um check verde, para ver de relance o que ainda falta.',
    ],
  },
  {
    version: '2.3.0',
    date: '2026-12-01',
    time: '12:00',
    changes: [
      'Novo visual: fonte Inter, títulos mais firmes, cantos mais arredondados e sombras suaves em cartões, botões e listas.',
      'Botões e campos com destaque ao toque e ao foco; janela de ação com fundo desfocado.',
      'Barra superior e menu inferior com cantos maiores e sombra em degradê laranja.',
    ],
  },
  {
    version: '2.2.1',
    date: '2026-12-01',
    time: '11:38',
    changes: [
      'Itens feitos na casa (ex.: fundo de sacola com papelão) devem ser do tipo "Tarefa": aparecem só como Feito e nunca vão para a compra.',
      'Botão "Excluir item" na edição do item. Itens que estão em uma ficha técnica não são excluídos até serem tirados da ficha.',
    ],
  },
  {
    version: '2.2.0',
    date: '2026-12-01',
    time: '11:30',
    changes: [
      'Itens com unidade de medida (kg, g, mg, litro, ml, pote, pacote etc.) e custo por unidade.',
      'Fichas técnicas com quantidade e unidade por ingrediente; o sistema calcula o custo de cada ingrediente e da receita.',
      'Preço sugerido por pote (pelo CMV alvo, padrão 30%), preço de venda atual e CMV atual, com indicação de bom, atenção ou alto.',
      'Visual mais profissional: cantos mais arredondados, sombras nos botões e cabeçalho em degradê.',
      'Lista de itens com fonte menor, mostrando o custo de cada um.',
    ],
  },
  {
    version: '2.1.0',
    date: '2026-12-01',
    time: '01:02',
    changes: [
      'Menu mais limpo: as telas foram agrupadas dentro das abas principais, com um seletor no topo de cada uma.',
      'Checklist inclui a Câmara fria (e, para funcionários, as Fichas técnicas).',
      'Itens inclui as Fichas técnicas.',
      'Relatórios inclui os Impressos.',
      'Registros inclui a Presença (somente administrador).',
      'Conta inclui o Sobre (versão e histórico), para o administrador.',
    ],
  },
  {
    version: '2.0.1',
    date: '2026-12-01',
    time: '00:40',
    changes: [
      'A aba Câmara passa a aparecer logo depois do Checklist no menu do administrador e do supervisor, sem precisar deslizar o menu.',
    ],
  },
  {
    version: '2.0.0',
    date: '2026-12-01',
    time: '00:33',
    changes: [
      'Câmara fria: temperatura registrada no almoço (limite 14:00) e à noite (limite 21:00), com faixa de -15 °C a -5 °C; fora da faixa ou atrasada vira alerta urgente para o administrador e o supervisor.',
      'Produção por lote: produto, categoria, recipiente, lote, data de fabricação, validade (7 meses por padrão), quantidade de potes.',
      'Contagem diária do estoque da câmara fria: a quantidade contada vira o estoque atual de cada lote; lotes vencidos ou perto de vencer são destacados.',
      'Manutenção periódica da câmara (padrão a cada 3 meses), com alerta quando vence ou está próxima e registro de quem fez.',
      'Relatório da câmara fria para a vigilância sanitária, em A4 e CSV (aba Impressos).',
    ],
  },
  {
    version: '1.9.0',
    date: '2026-12-01',
    time: '00:25',
    changes: [
      'Cópia de segurança: comando "npm run backup" exporta todas as tabelas do banco para uma pasta com data e hora.',
    ],
  },
  {
    version: '1.8.2',
    date: '2026-12-01',
    time: '00:16',
    changes: [
      'Correção: fotos do cadastro estavam sendo recusadas pelo servidor (limite de envio muito baixo). Agora o limite cobre a foto comprimida.',
      'Correção: a data "hoje" do checklist usa o horário de Brasília, mesmo com o servidor na nuvem em outro fuso.',
      'Segurança: bloqueio temporário do login depois de 8 senhas erradas em 15 minutos.',
      'Mensagem de erro em português para dados grandes demais.',
    ],
  },
  {
    version: '1.8.1',
    date: '2026-12-01',
    time: '00:10',
    changes: [
      'Presença do dia (impressão e CSV): só são listadas as pessoas presentes naquele dia; ausentes e sem marcação não saem na folha.',
    ],
  },
  {
    version: '1.8.0',
    date: '2026-12-01',
    time: '00:06',
    changes: [
      'Relatório de presença com visão "Por dia": quem veio em cada data, com valor e observação.',
      'Nova aba Impressos: modelos em A4 com o cabeçalho da empresa, para presença do dia e do período, pedido de compras, retorno das compras, tarefas do dia e fichas técnicas.',
      'Exportação CSV (abre no Excel) em todos os modelos.',
      'Botões de impressão também na tela de presença e no relatório.',
    ],
  },
  {
    version: '1.7.0',
    date: '2026-11-30',
    time: '23:58',
    changes: [
      'Foto do cadastro de funcionários e freelancers: tirar foto com a câmera ou escolher da galeria.',
      'A foto só pode ser guardada com a confirmação de que a pessoa autorizou; fica visível somente para o administrador.',
    ],
  },
  {
    version: '1.6.0',
    date: '2026-11-30',
    time: '23:55',
    changes: [
      'Tela Presença (somente administrador, uso interno): marca presente ou ausente por dia para funcionários e freelancers.',
      'Cadastro de freelancers com nome, celular, endereço e valor padrão por dia; o valor e uma observação (feriado, domingo, bônus) podem ser ajustados em cada dia.',
      'Relatório de presença por período: dias de cada pessoa e total pago a cada freelancer.',
    ],
  },
  {
    version: '1.5.1',
    date: '2026-11-30',
    time: '23:42',
    changes: [
      'Cor principal do sistema passa a ser laranja; o vermelho fica reservado para destaques (urgente, não verificado).',
      '"Comprar" usa tom âmbar, combinando com o amarelo da marca.',
    ],
  },
  {
    version: '1.5.0',
    date: '2026-11-30',
    time: '23:39',
    changes: [
      'Cadastro de funcionário com endereço e celular (com DDD).',
      'Botão WhatsApp na lista de usuários para abrir a conversa com o número cadastrado.',
    ],
  },
  {
    version: '1.4.1',
    date: '2026-11-30',
    time: '23:35',
    changes: [
      'Aviso com confirmação de leitura pode ser para todos, para um setor ou para uma pessoa específica.',
    ],
  },
  {
    version: '1.4.0',
    date: '2026-11-30',
    time: '23:28',
    changes: [
      'Avisos com confirmação de leitura: ao entrar no sistema, a pessoa lê o aviso em tela cheia e toca em "Li e estou ciente".',
      'Administrador e supervisor publicam o aviso para todos ou para um setor e veem quem leu e quem ainda não leu.',
    ],
  },
  {
    version: '1.3.2',
    date: '2026-11-30',
    time: '23:22',
    changes: [
      'Tarefas que já existiam antes do catálogo passam a aparecer no menu de Nova tarefa, sem repetir nomes.',
    ],
  },
  {
    version: '1.3.1',
    date: '2026-11-30',
    time: '23:18',
    changes: [
      'Nova tarefa: o menu com as tarefas já cadastradas é o primeiro campo; o nome da tarefa nova aparece só quando se escolhe "Nova tarefa".',
    ],
  },
  {
    version: '1.3.0',
    date: '2026-11-30',
    time: '23:13',
    changes: [
      'Catálogo de tarefas: ao criar uma tarefa, escolha uma já cadastrada ou crie uma nova. Mesmo nome (sem diferenciar maiúsculas) não é cadastrado de novo.',
      'Tarefa por período: informe a data inicial e a data final; ela aparece todos os dias do período e fica em andamento até ser feita.',
      'Tarefa por período que termina sem ser feita gera um único alerta de não verificado, no último dia.',
    ],
  },
  {
    version: '1.2.1',
    date: '2026-11-30',
    time: '22:59',
    changes: [
      'Fichas técnicas: os ingredientes aparecem agrupados por setor, incluindo os itens de Produção Cozinha.',
    ],
  },
  {
    version: '1.2.0',
    date: '2026-11-30',
    time: '22:45',
    changes: [
      'Fichas técnicas: cadastro de produtos (ex.: Caldo) com os itens do checklist e a quantidade de cada um.',
      'Ficha mostra a situação de cada ingrediente hoje (tem, comprar, pedido enviado ou comprado).',
      'Botão "Mandar a produção fazer": cria uma tarefa de hoje para o setor Produção Cozinha.',
    ],
  },
  {
    version: '1.1.1',
    date: '2026-11-30',
    time: '22:30',
    changes: [
      'Controle de versão: versão 1.1.1 e aba Sobre (para o administrador) com o histórico de alterações.',
    ],
  },
  {
    version: '1.1.1',
    date: '2026-11-30',
    time: '22:27',
    changes: [
      'Itens: não é mais preciso escolher os dias da semana; o item aparece todos os dias.',
      'Quantidade mínima desejada em destaque no checklist e na aba Itens.',
    ],
  },
  {
    version: '1.1.1',
    date: '2026-11-30',
    time: '22:18',
    changes: [
      'Retorno das compras para o setor que pediu: itens comprados e pendentes (últimos 7 dias), com envio pelo WhatsApp.',
    ],
  },
  {
    version: '1.1.1',
    date: '2026-11-30',
    time: '22:15',
    changes: [
      'Depois de enviada a solicitação, o checklist do funcionário fica sem marcações.',
      'Nova solicitação do mesmo item no mesmo dia só depois que a compra for dada.',
    ],
  },
  {
    version: '1.1.1',
    date: '2026-11-30',
    time: '22:12',
    changes: [
      'Checklist mostra sempre os três setores: Cozinha, Produção Cozinha e Recepção / Frente de caixa.',
    ],
  },
  {
    version: '1.1.1',
    date: '2026-11-30',
    time: '22:05',
    changes: [
      'Tela de entrada com a lista das empresas cadastradas (a única empresa já vem selecionada).',
    ],
  },
  {
    version: '1.1.1',
    date: '2026-11-30',
    time: '22:03',
    changes: [
      'Exclusão de tarefa, com confirmação e registro no log.',
    ],
  },
  {
    version: '1.1.1',
    date: '2026-11-30',
    time: '21:57',
    changes: [
      'Cores do sistema na paleta da marca (laranja, amarelo, branco e vermelho) e logotipo na entrada.',
    ],
  },
  {
    version: '1.1.1',
    date: '2026-11-30',
    time: '21:49',
    changes: [
      'Tarefa diária ("Todos os dias").',
      'Setor Produção Cozinha.',
      'Solicitação só vai ao supervisor depois que o funcionário revisa e confirma.',
    ],
  },
  {
    version: '1.1.1',
    date: '2026-11-30',
    time: '21:35',
    changes: [
      'Tarefas agendadas com status (pendente, em andamento, feito, não realizado com nova data).',
      'Painel do supervisor com alertas de não verificado (vermelho) e não realizado; avisos urgentes.',
      'Envio do pedido de compras pelo WhatsApp.',
      'Relatórios: produtos pedidos, itens comprados, mais pedidos e tarefas.',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-11-30',
    time: '20:47',
    changes: [
      'Versão inicial: checklist diário de cozinha e recepção, pedido de compras, login por empresa, plataforma e administração.',
    ],
  },
];

module.exports = { CHANGELOG };
