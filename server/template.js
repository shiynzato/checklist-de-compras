'use strict';

// Modelo padrão (vindo dos checklists "Cozinha" e "Frente de Delivery" v3).
// Cada item: [nome, mínimo]. Ao criar uma empresa, este modelo é copiado
// para ela, e depois cada empresa pode editar os próprios itens.
// kind: 'estoque' = marca TEM ou COMPRAR | 'tarefa' = marca FEITO

const TEMPLATE = [];

function add(sector, group, kind, list) {
  for (const entry of list) {
    const [name, minimum = ''] = Array.isArray(entry) ? entry : [entry];
    TEMPLATE.push({ sector, group, kind, name, minimum });
  }
}

// ---------- COZINHA ----------
add('cozinha', 'Embalagens', 'estoque', [
  'Avental descartável',
  'Embalagem para mousse',
  'Embalagem para pavê',
  'Luva descartável',
  'Marmitex 8 HF 75',
  'Marmitex 9 HF 110',
  ['Perfex rolo', '1 rolo'],
  ['Pote 1 L Meiwa (pedir com tampa – metatrom)', '1 caixa'],
  ['Pote 1,8 L Meiwa (pedir com tampa – metatrom)', '1 caixa'],
  ['Pote 100 ml com tampa (mínimo 1 pacote com 100)', '3 pacotes'],
  ['Pote 200 ml cristal (mínimo 1 pacote com 50)', '3 pacotes'],
  ['Pote cristal 500 ml (Central de embalagens)', '1 caixa (12 fardos)'],
  'Pote HF500 (pote para arroz)',
  ['Potes 710 ml (fardos com tampa)', '10 fardos (200 unidades)'],
  ['Saco de lixo 100 L (reforçado)', '1 pacote'],
  ['Saco de lixo 60 L', '1 pacote'],
  'Sacola plástica 1 kg (rolo)',
  'Sacola plástica 3 kg (rolo)',
  'Sacola plástica 7 kg (rolo)',
  'Tampa 1 L Meiwa',
  'Tampa 1,8 L Meiwa',
  'Tampa 100 ml',
  'Tampa 200 ml',
  'Tampa 500 ml',
  'Tampa 710 ml',
  'Tampa HF130 (tampa para arroz)',
  'Touca descartável',
]);

add('cozinha', 'Itens para abrir o delivery', 'estoque', [
  'Acelga',
  'Alho-poró',
  'Brócolis',
  'Camarão',
  'Carne pacuzinho (confirmar nome do produto)',
  'Carne suína',
  'Frango',
  'Lombo de porco',
  'Ovo',
  'Ovo de codorna',
  'Repolho roxo',
  'Repolho verde',
  'Shitake',
]);

add('cozinha', 'Verduras para produção', 'estoque', [
  'Abóbora cabotiá',
  'Abóbora italiana',
  'Abóbora paulista',
  'Abobrinha brasileira',
  'Batata-doce',
  'Batatinha',
  'Cebola',
  'Cebolinha',
  'Cenoura',
  'Coentro',
  'Gengibre',
  'Pimentão amarelo',
  'Pimentão verde',
  'Pimentão vermelho',
  'Salsa',
  'Tomate vermelho',
]);

add('cozinha', 'Gerais para produção', 'estoque', [
  'Açafrão',
  'Açúcar',
  'Ajinomoto',
  'Arroz 5 kg',
  'Bacon (Seara)',
  'Base para sobá (pucheiro, para fazer a base do sobá)',
  'Batata palha',
  'Bicarbonato de sódio',
  'Café',
  'Calabresa (Seara)',
  'Caldo de camarão',
  'Caldo de carne',
  'Caldo de galinha',
  'Carne de sol',
  'Colorau',
  'Fécula de mandioca',
  'Feijão preto',
  'Hondashi',
  'Katsuobushi',
  'Ketchup',
  'Macarrão sobá cozido',
  'Macarrão sobá seco',
  'Macarrão yakisoba cozido',
  'Macarrão yakisoba seco',
  'Molho inglês',
  'Óleo de gergelim (Hong Kong)',
  'Óleo de soja',
  'Orégano',
  'Pimenta do reino',
  'Pimenta togarashi',
  'Pinga 51',
  'Queijo mussarela',
  'Sabor Ami (roxo)',
  'Sal',
  'Shoyu 5 L (Hinomoto)',
  'Torradinha',
  'Vinagre',
]);

add('cozinha', 'Limpeza e itens gerais', 'estoque', [
  'Água sanitária',
  'Álcool 70% (também na frente de caixa)',
  'Balde',
  'Bombril',
  'Bucha de mola',
  'Bucha limpeza',
  ['Caneta permanente', 'mínimo 2'],
  'Detergente',
  'Escova de limpeza',
  'Esponja de aço',
  'Isqueiro',
  'Limpa vidro',
  'Multiuso (também na frente de caixa)',
  'Pano de chão',
  'Pano Perfex descartável',
  'Rodo',
  'Sabão em barra',
  'Sabão em pó',
  'Vassoura',
]);

add('cozinha', 'Ingredientes para sobremesas', 'estoque', [
  'Bolacha maizena',
  'Chocolate meio amargo',
  'Creme de leite',
  'Gelatina sem sabor',
  'Leite',
  'Maracujá',
  'Polpa de maracujá',
]);

// ---------- RECEPÇÃO / FRENTE DE CAIXA / DELIVERY ----------
add('recepcao', 'Abertura da loja', 'tarefa', [
  'Verificar limpeza e organização',
  'Verificar itens faltantes',
  'Verificar limpeza do piso e do banheiro',
  'Verificar sabonete, papel higiênico e papel toalha',
  'Verificar se há itens suficientes para a abertura',
  'Verificar se há café, água e copinhos descartáveis',
  'Se necessário, jogar água no piso antes de abrir',
  'Verificar se os horários de abertura estão preenchidos nas plataformas (se estiverem fechados, a loja não aparece para o cliente)',
  'Verificar se o caixa foi aberto',
  'Verificar se os produtos do cardápio estão corretos e se o status está aberto ou fechado',
  'Ligar o totem e verificar se está apto a funcionar',
]);

add('recepcao', 'Frente de caixa', 'estoque', [
  ['Álcool 70% (1 pulverizador cheio)', '1 litro'],
  ['Bobina preta térmica', '2 rolos fechados'],
  ['Bobina produtos térmica', '2 rolos fechados'],
  ['Bobina térmica 80x40', '½ caixa (15 bobinas)'],
  ['Caneta Bic', '2 unidades'],
  ['Canudo', '1 pacote'],
  ['Colher descartável', '1 pacote'],
  ['Copinho de água', '2 pacotes'],
  ['Copinho de café', '2 pacotes'],
  ['Durex largo', '5 unidades'],
  ['Embalagem gengibre', '1 caixa (700 unid)'],
  ['Fundo casadinho', '10 unidades'],
  ['Fundo papelão (2 tamanhos, deixar pronto)', '150 unidades'],
  ['Garfinho descartável (embalar)', '1 pacote'],
  ['Gengibre vermelho (Beni)', '5 potinhos'],
  ['Grampeador (verificar se tem 3)', '2 grampeadores'],
  ['Grampo de grampeador', '1 caixa fechada'],
  ['Guardanapo', '1 pacote fechado'],
  ['Hashi', '1 pacote fechado'],
  ['Multiuso', '1 unidade'],
  ['Papel higiênico (verificar banheiro)', '1 fardo'],
  ['Papel toalha (colocar papel nos puxadores)', '1 pacote'],
  'Potinho de gengibre',
  ['Potinhos de queijo', '10 unidades'],
  ['Pururuca limão', '10 unidades'],
  ['Pururuca tradicional', '10 unidades'],
  ['Sabonete líquido (sabonete para banheiro)', ''],
  ['Sacola papel Kraft G', '4 pacotes'],
  ['Sacola papel Kraft GG', '1 pacote'],
  ['Sacola papel Kraft M', '4 pacotes'],
  ['Sacola papel Kraft P (sobremesa)', '1 pacote'],
  ['Sacolinha cebolinha', '1 pacote'],
  ['Sacolinha torrada', '1 pacote'],
  ['Sacolinhas plásticas (para enviar bebidas)', '1 pacote'],
  ['Shoyu sachê', '1 caixa fechada'],
  'Tinta para caneta',
  ['Torradinhas embaladas', '100 unidades'],
]);

add('recepcao', 'Bebidas', 'estoque', [
  ['Água com gás 500 ml', '6 un.'],
  ['Água sem gás 500 ml', '6 un.'],
  ['Água tônica lata 350 ml', '6 un.'],
  ['Coca-Cola 2 L', '6 un.'],
  ['Coca-Cola 2 L zero', '6 un.'],
  'Coca-Cola lata 310 ml',
  'Coca-Cola lata 310 ml zero',
  ['Fanta 2 L', '6 un.'],
  ['Fanta laranja 350 ml', '6 un.'],
  ['Fanta uva lata 350 ml', '6 un.'],
  ['Guaraná Kuat 2 L', '6 un.'],
  ['Monster 475 ml', '6 un.'],
  ['Schweppes citrus 350 ml', '6 un.'],
  ['Sprite 2 L', '6 un.'],
  ['Sprite 2 L zero', '6 un.'],
  ['Sprite lata 350 ml', '6 un.'],
  ['Sprite lata 350 ml zero', '6 un.'],
  ['Suco de laranja Prats', '6 un.'],
]);

add('recepcao', 'Sobremesas', 'estoque', [
  ['Mousse de maracujá', '6 un.'],
  ['Pavê com ganache', '6 un.'],
]);

add('recepcao', 'Ao fechar o delivery (para a abertura do dia seguinte)', 'estoque', [
  'Cebolinha',
  'Fundo de Kraft',
  'Gengibre',
  'Torradinha',
]);

module.exports = { TEMPLATE };
