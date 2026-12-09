'use strict';

// Banco de versículos de apoio e incentivo para a mensagem de bom dia.
// Cada entrada: [livro, capítulo, versículo(s), texto (Almeida Revista e Atualizada), mensagem de incentivo].
// Todo dia aparece um versículo diferente; quando a lista acaba, recomeça do início.
const VERSICULOS = [
  ['Salmos', 23, '1', 'O Senhor é o meu pastor; nada me faltará.', 'Bom dia! Hoje você não caminha sozinho: o Senhor cuida de cada passo seu.'],
  ['Filipenses', 4, '13', 'Posso todas as coisas naquele que me fortalece.', 'Bom dia! Você é mais capaz do que imagina, porque a força vem de Deus.'],
  ['Jeremias', 29, '11', 'Porque eu bem sei os pensamentos que tenho a vosso respeito, diz o Senhor; pensamentos de paz, e não de mal, para vos dar o fim que esperais.', 'Bom dia! Deus tem bons planos para a sua vida, e isso inclui o seu trabalho de hoje.'],
  ['Provérbios', 3, '5', 'Confia no Senhor de todo o teu coração, e não te estribes na tua própria prudência.', 'Bom dia! Quando não souber o caminho, confie. Deus abre portas no tempo certo.'],
  ['Isaías', 41, '10', 'Não temas, porque eu sou contigo; não te assombres, porque eu sou teu Deus; eu te fortaleço, e te ajudo, e te sustento com a minha destra fiel.', 'Bom dia! Não tenha medo do dia de hoje: Deus está com você em cada momento.'],
  ['Romanos', 8, '28', 'Sabemos que todas as coisas contribuem juntamente para o bem daqueles que amam a Deus, que são chamados segundo o seu propósito.', 'Bom dia! Mesmo o que parece difícil pode trabalhar para o seu bem.'],
  ['Salmos', 46, '1', 'Deus é o nosso refúgio e fortaleza, socorro bem presente nas tribulações.', 'Bom dia! Quando o dia apertar, lembre-se de que Deus é o seu refúgio.'],
  ['Mateus', 11, '28', 'Vinde a mim, todos os que estais cansados e sobrecarregados, e eu vos aliviarei.', 'Bom dia! Se você está cansado, descanse em Deus e recomece com o coração leve.'],
  ['Josué', 1, '9', 'Não te mandei eu? Esforça-te e tem bom ânimo; não te espantes, nem te atemorizes, porque o Senhor teu Deus é contigo por onde quer que andares.', 'Bom dia! Tenha coragem e bom ânimo: o Senhor vai com você por onde você for.'],
  ['Salmos', 118, '24', 'Este é o dia que o Senhor fez; regozijemo-nos e alegremo-nos nele.', 'Bom dia! Hoje é um dia novo, feito por Deus. Aproveite cada momento com alegria.'],
  ['Lamentações', 3, '22-23', 'Que as misericórdias do Senhor são a causa de não sermos consumidos, pois que as suas misericórdias não têm fim; novas são cada manhã; grande é a tua fidelidade.', 'Bom dia! A misericórdia de Deus é nova toda manhã. Hoje começa com esperança.'],
  ['Colossenses', 3, '23', 'Tudo o que fizerem, façam de todo o coração, como para o Senhor e não para os homens.', 'Bom dia! Faça o seu trabalho com carinho, como quem serve ao Senhor. Isso faz diferença.'],
  ['Provérbios', 16, '3', 'Confia ao Senhor as tuas obras, e os teus pensamentos serão estabelecidos.', 'Bom dia! Entregue o seu trabalho a Deus, e ele firmará os seus passos.'],
  ['1 Coríntios', 15, '58', 'Portanto, meus amados irmãos, sede firmes, inabaláveis, sempre abundantes na obra do Senhor, sabendo que o vosso trabalho não é vão no Senhor.', 'Bom dia! Nenhum esforço feito com amor é em vão. Siga firme no que faz.'],
  ['Gálatas', 6, '9', 'E não nos cansemos de fazer o bem, porque a seu tempo segaremos, se não houvermos desfalecido.', 'Bom dia! Continue fazendo o bem, porque a colheita vem no tempo certo.'],
  ['Mateus', 5, '16', 'Assim brilhe a vossa luz diante dos homens, para que vejam as vossas boas obras, e glorifiquem a vosso Pai que está nos céus.', 'Bom dia! Sua atitude de hoje pode iluminar alguém. Seja luz por onde passar.'],
  ['Provérbios', 16, '9', 'O coração do homem planeja o seu caminho, mas o Senhor lhe dirige os passos.', 'Bom dia! Faça os seus planos, e confie que Deus conduz os seus passos.'],
  ['Salmos', 37, '5', 'Entrega o teu caminho ao Senhor, confia nele, e ele o fará.', 'Bom dia! Entregue suas preocupações ao Senhor. Ele cuida do que você não consegue controlar.'],
  ['Hebreus', 11, '1', 'Ora, a fé é o firme fundamento das coisas que se esperam, e a prova das coisas que se não veem.', 'Bom dia! Tenha fé: o que Deus prometeu se cumpre, mesmo quando ainda não se vê.'],
  ['Salmos', 121, '1-2', 'Levanto os meus olhos para os montes; de onde me virá o socorro? O meu socorro vem do Senhor, que fez os céus e a terra.', 'Bom dia! Seu socorro não depende de você sozinho. Ele vem do Senhor, que fez o céu e a terra.'],
  ['Filipenses', 4, '6-7', 'Não andeis ansiosos por coisa alguma; antes as vossas petições sejam em tudo conhecidas diante de Deus, pela oração e súplicas, com ação de graças. E a paz de Deus, que excede todo o entendimento, guardará o vosso coração e a vossa mente em Cristo Jesus.', 'Bom dia! Troque a ansiedade por oração. A paz de Deus vai guardar o seu coração.'],
  ['2 Timóteo', 1, '7', 'Porque Deus não nos deu espírito de temor, mas de fortaleza, e de amor, e de moderação.', 'Bom dia! O medo não vem de Deus. Hoje você recebe força, amor e equilíbrio.'],
  ['João', 14, '27', 'Deixo-vos a paz, a minha paz vos dou; não vo-la dou como o mundo a dá. Não se turbe o vosso coração, nem se atemorize.', 'Bom dia! Respire fundo: a paz que Jesus dá é maior do que qualquer problema.'],
  ['Salmos', 27, '1', 'O Senhor é a minha luz e a minha salvação; de quem terei medo? O Senhor é a força da minha vida; de quem me recearei?', 'Bom dia! Com Deus como sua luz, não há motivo para temer o dia de hoje.'],
  ['Provérbios', 4, '23', 'Sobre tudo o que se deve guardar, guarda o teu coração, porque dele procedem as fontes da vida.', 'Bom dia! Cuide do seu coração hoje, com bons pensamentos e boas palavras.'],
  ['Mateus', 6, '34', 'Portanto não vos inquieteis pelo dia de amanhã, porque o amanhã trará os seus cuidados; basta ao dia o seu mal.', 'Bom dia! Viva o hoje com fé. O amanhã é de Deus e você não precisa carregá-lo agora.'],
  ['Efésios', 4, '32', 'Sede benignos uns para com os outros, misericordiosos, perdoando-vos uns aos outros, como também Deus vos perdoou em Cristo.', 'Bom dia! Seja gentil com quem trabalha ao seu lado. Uma palavra amável muda o dia de alguém.'],
  ['Romanos', 12, '12', 'Regozijai-vos na esperança; sede pacientes na tribulação; perseverai na oração.', 'Bom dia! Tenha esperança e paciência. Persistir na oração traz paz ao coração.'],
  ['1 Pedro', 5, '7', 'lançando sobre ele toda a vossa ansiedade, porque ele tem cuidado de vós.', 'Bom dia! Deixe com Deus o que pesa. Ele se importa com você.'],
  ['Mateus', 7, '7', 'Pedi, e dar-se-vos-á; buscai, e encontrareis; batei, e abrir-se-vos-á.', 'Bom dia! Peça, busque e bata à porta com fé. Deus responde no tempo dele.'],
  ['Salmos', 34, '8', 'Provai, e vede que o Senhor é bom; bem-aventurado o homem que nele confia.', 'Bom dia! Experimente a bondade de Deus hoje e veja como ele age na sua vida.'],
  ['Isaías', 40, '31', 'Mas os que esperam no Senhor renovarão as forças, subirão com asas como águias; correrão, e não se cansarão; caminharão, e não se fatigarão.', 'Bom dia! Quem espera em Deus recebe novas forças. Siga em frente, passo a passo.'],
  ['Eclesiastes', 4, '9-10', 'Melhor é serem dois do que um, porque têm melhor paga do seu trabalho. Porque, se caírem, um levantará o seu companheiro; mas ai do que estiver só, quando cair, pois não haverá outro que o levante.', 'Bom dia! Você não está sozinho no trabalho. Ajude e deixe-se ajudar pela equipe.'],
  ['Romanos', 15, '13', 'Ora, o Deus da esperança vos encha de todo o gozo e paz no crer, para que abundeis em esperança, pela virtude do Espírito Santo.', 'Bom dia! Que Deus encha o seu dia de alegria e paz, e de esperança no que vem pela frente.'],
  ['Salmos', 16, '11', 'Tu me farás conhecer a vereda da vida; na tua presença há abundância de alegrias; na tua destra há delícias perpétuas.', 'Bom dia! Na presença de Deus há alegria. Procure-a nas pequenas coisas de hoje.'],
  ['Mateus', 28, '20', 'Ensinando-os a guardar todas as coisas que vos tenho ordenado; e eis que eu estou convosco todos os dias, até à consumação dos séculos.', 'Bom dia! Jesus disse que está com você todos os dias. Hoje não é diferente.'],
  ['Provérbios', 18, '10', 'Torre forte é o nome do Senhor; a ela corre o justo, e está em alto refúgio.', 'Bom dia! O nome do Senhor é uma torre forte. Corra para ele quando precisar.'],
  ['Salmos', 55, '22', 'Lança o teu cuidado sobre o Senhor, e ele te sustentará; jamais permitirá que o justo seja abalado.', 'Bom dia! Coloque o seu peso sobre o Senhor. Ele sustenta quem confia nele.'],
  ['Hebreus', 13, '5', 'Não sejam os vossos costumes sem avareza, contentando-vos com as coisas presentes; porque ele mesmo disse: Nunca te deixarei, nem te desampararei.', 'Bom dia! Deus nunca deixa você. Hoje e em todos os dias ele está ao seu lado.'],
  ['Romanos', 8, '37', 'Em todas estas coisas somos mais que vencedores, por aquele que nos amou.', 'Bom dia! Com Aquele que nos ama, somos mais do que vencedores. Siga com confiança.'],
  ['1 Coríntios', 13, '13', 'Assim, pois, permanecem a fé, a esperança e o amor; estes três; porém o maior destes é o amor.', 'Bom dia! Hoje, faça tudo com amor. Ele é o que mais fica.'],
  ['Provérbios', 17, '22', 'O coração alegre serve de bom remédio, mas o espírito abatido seca os ossos.', 'Bom dia! Um sorriso sincero faz bem a você e a quem está perto.'],
  ['Atos', 20, '35', 'Em tudo vos mostrei que, trabalhando assim, é necessário socorrer os necessitados e recordar as palavras do Senhor Jesus, que disse: Mais bem-aventurado é dar que receber.', 'Bom dia! Ajudar alguém hoje, mesmo em um detalhe, faz bem a quem dá e a quem recebe.'],
  ['Tiago', 1, '5', 'Mas, se algum de vós tem falta de sabedoria, peça-a a Deus, que a todos dá liberalmente e o não lança em rosto; e ser-lhe-á dada.', 'Bom dia! Na dúvida, peça sabedoria a Deus. Ele dá generosamente.'],
  ['Salmos', 127, '1', 'Se o Senhor não edificar a casa, em vão trabalham os que a edificam; se o Senhor não guardar a cidade, em vão vigia a sentinela.', 'Bom dia! Peça a bênção de Deus sobre o seu trabalho. Com ele, cada esforço ganha sentido.'],
  ['Mateus', 5, '14', 'Vós sois a luz do mundo. Não se pode esconder uma cidade edificada sobre um monte.', 'Bom dia! Você é luz onde está. Seja, hoje, um lugar de acolhimento.'],
  ['Salmos', 19, '14', 'Sejam agradáveis as palavras da minha boca e a meditação do meu coração diante de ti, Senhor, rocha minha e redentor meu.', 'Bom dia! Que as suas palavras de hoje sejam de bênção para quem as ouve.'],
  ['Isaías', 26, '3', 'Tu conservarás em paz aquele cujo propósito está firme em ti; porque em ti confia.', 'Bom dia! Quem confia em Deus encontra paz. Mantenha o coração firme nele.'],
  ['Josué', 24, '15', 'Mas, quanto a mim e à minha casa, serviremos ao Senhor.', 'Bom dia! Que sua decisão de hoje seja servir ao Senhor com alegria.'],
  ['2 Coríntios', 12, '9', 'E ele me disse: A minha graça te basta, porque o meu poder se aperfeiçoa na fraqueza. Por isso, de bom grado me gloriarei nas minhas fraquezas.', 'Bom dia! Nas suas fraquezas, a graça de Deus é suficiente para você.'],
  ['Salmos', 147, '3', 'Ele sara os quebrantados de coração e lhes cura as feridas.', 'Bom dia! Se o coração está cansado, Deus cura e renova. Hoje também é dia de cura.'],
  ['Mateus', 6, '33', 'Mas buscai primeiro o reino de Deus, e a sua justiça, e todas estas coisas vos serão acrescentadas.', 'Bom dia! Coloque Deus em primeiro lugar, e o resto do dia encontra o seu lugar.'],
  ['Romanos', 12, '21', 'Não te deixes vencer do mal, mas vence o mal com o bem.', 'Bom dia! Diante de uma situação difícil, responda com bondade. O bem vence.'],
  ['Gálatas', 5, '22-23', 'Mas o fruto do Espírito é: amor, gozo, paz, longanimidade, benignidade, bondade, fé, mansidão, domínio próprio.', 'Bom dia! Peça a Deus que o fruto do Espírito cresça em você hoje: amor, paz e alegria.'],
  ['Salmos', 56, '3', 'Quando eu temer, confiarei em ti.', 'Bom dia! Se o medo aparecer, lembre-se: confie em Deus e siga em frente.'],
  ['Provérbios', 3, '6', 'Reconhece-o em todos os teus caminhos, e ele endireitará as tuas veredas.', 'Bom dia! Lembre-se de Deus em cada decisão de hoje, e ele vai guiar o seu caminho.'],
  ['Isaías', 43, '2', 'Quando passares pelas águas, eu serei contigo; e quando pelos rios, eles não te submergirão; quando andares pelo fogo, não te queimarás, nem a chama arderá em ti.', 'Bom dia! Mesmo nas dificuldades, Deus caminha com você. Você não vai afundar.'],
  ['Efésios', 6, '10', 'Finalmente, meus irmãos, fortalecei-vos no Senhor e na força do seu poder.', 'Bom dia! Busque sua força em Deus, e não só nas suas próprias forças.'],
  ['Hebreus', 10, '24', 'E consideremos uns aos outros, para nos estimularmos ao amor e às boas obras.', 'Bom dia! Incentive um colega hoje. Uma palavra de ânimo faz muita diferença.'],
  ['1 Tessalonicenses', 5, '16-18', 'Regozijai-vos sempre. Orai sem cessar. Em tudo dai graças, porque esta é a vontade de Deus em Cristo Jesus para convosco.', 'Bom dia! Alegre-se, ore e agradeça: essa é uma boa maneira de começar o dia.'],
  ['Salmos', 4, '8', 'Em paz me deito e logo durmo, porque só tu, Senhor, me fazes habitar em segurança.', 'Bom dia! Descanse em Deus, que dá segurança para dormir e para acordar.'],
  ['Mateus', 11, '29-30', 'Tomai sobre vós o meu jugo, e aprendei de mim, que sou manso e humilde de coração; e achareis descanso para as vossas almas. Porque o meu jugo é suave, e o meu fardo é leve.', 'Bom dia! Jesus oferece um jeito mais leve de carregar o dia. Aprenda com ele.'],
  ['Salmos', 42, '5', 'Por que estás abatida, ó minha alma, e por que te perturbas em mim? Espera em Deus, pois ainda o louvarei, meu auxílio e Deus meu.', 'Bom dia! Quando o ânimo cair, espere em Deus. Ele é o seu auxílio.'],
  ['Romanos', 8, '31', 'Que diremos pois a estas coisas? Se Deus é por nós, quem será contra nós?', 'Bom dia! Se Deus está do seu lado, você tem motivos para seguir confiante.'],
  ['Filipenses', 1, '6', 'Estou plenamente certo de que aquele que começou boa obra em vós a aperfeiçoará até ao dia de Jesus Cristo.', 'Bom dia! Deus não desiste do que começou em você. Ele continua a obra.'],
  ['Salmos', 139, '14', 'Eu te louvarei, porque de um modo tão admirável fui feito; maravilhosas são as tuas obras, e a minha alma o sabe muito bem.', 'Bom dia! Você foi feito com cuidado e valor. Hoje, reconheça o seu valor.'],
  ['Jeremias', 33, '3', 'Clama a mim, e responder-te-ei, e anunciar-te-ei coisas grandes e firmes, que não sabes.', 'Bom dia! Deus ouve quando você clama. Ele tem coisas grandes guardadas para você.'],
  ['Lucas', 1, '37', 'Porque para Deus nada é impossível.', 'Bom dia! Para Deus nada é impossível. Traga para ele o que parece difícil.'],
  ['Marcos', 9, '23', 'Se podes crer, tudo é possível ao que crê.', 'Bom dia! Com fé, o impossível começa a parecer possível. Acredite no dia de hoje.'],
  ['1 João', 4, '18', 'No amor não há temor; antes o perfeito amor lança fora o temor.', 'Bom dia! Quando o amor de Deus está no coração, o medo perde força.'],
  ['Salmos', 34, '18', 'Perto está o Senhor dos que têm o coração quebrantado, e salva os de espírito oprimido.', 'Bom dia! Deus está perto de quem está com o coração pesado. Você não está sozinho.'],
  ['Salmos', 37, '4', 'Deleita-te também no Senhor, e te concederá os desejos do teu coração.', 'Bom dia! Alegre-se no Senhor e deixe que ele molde os seus desejos.'],
  ['Gálatas', 6, '2', 'Levai as cargas uns dos outros, e assim cumprireis a lei de Cristo.', 'Bom dia! Ajude quem está carregando um peso hoje. Juntos o caminho fica mais leve.'],
  ['Efésios', 2, '10', 'Porque somos feitura sua, criados em Cristo Jesus para as boas obras, que Deus preparou para que andássemos nelas.', 'Bom dia! Você foi criado para fazer o bem. Seu trabalho de hoje tem propósito.'],
  ['Mateus', 25, '21', 'Disse-lhe o seu senhor: Muito bem, bom e fiel servo; sobre o pouco foste fiel, sobre muito te colocarei; entra no gozo do teu senhor.', 'Bom dia! Ser fiel nas pequenas coisas de hoje é o que Deus valoriza.'],
  ['Provérbios', 14, '23', 'Em todo o trabalho há proveito, mas o falar dos lábios leva só à penúria.', 'Bom dia! Trabalhar com dedicação sempre traz proveito. Mãos ao trabalho com alegria.'],
  ['2 Tessalonicenses', 3, '13', 'Vós, porém, irmãos, não vos canseis de fazer o bem.', 'Bom dia! Mesmo quando cansar, continue fazendo o bem. Vale a pena.'],
  ['Salmos', 119, '105', 'Lâmpada para os meus pés é a tua palavra e luz para os meus caminhos.', 'Bom dia! A Palavra de Deus ilumina o seu caminho, passo a passo.'],
  ['Provérbios', 16, '20', 'Quem atende à palavra achará o bem, e o que confia no Senhor será bem-aventurado.', 'Bom dia! Quem confia no Senhor encontra o bem. Hoje é um bom dia para confiar.'],
];

// Dia do calendário (Brasília) como número inteiro: cada dia seguido cai em um versículo diferente
function dayNumber(dateISO) {
  const [y, m, d] = String(dateISO).split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 864e5);
}

function versiculoDoDia(dateISO) {
  const n = VERSICULOS.length;
  const i = ((dayNumber(dateISO) % n) + n) % n;
  const [livro, capitulo, versiculos, texto, mensagem] = VERSICULOS[i];
  return {
    ref: `${livro} ${capitulo}:${versiculos}`,
    livro,
    capitulo,
    versiculos,
    texto,
    mensagem,
  };
}

// Grava o banco de versículos (idempotente: pode rodar em toda inicialização)
async function seedVersiculos(pool) {
  for (let i = 0; i < VERSICULOS.length; i++) {
    const [livro, capitulo, versiculos, texto, mensagem] = VERSICULOS[i];
    const ref = `${livro} ${capitulo}:${versiculos}`;
    await pool.query(
      `INSERT INTO versiculos_do_dia (ref, posicao, livro, capitulo, versiculos, texto, mensagem)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (ref) DO UPDATE SET posicao = EXCLUDED.posicao, texto = EXCLUDED.texto, mensagem = EXCLUDED.mensagem`,
      [ref, i, livro, capitulo, versiculos, texto, mensagem]
    );
  }
}

module.exports = { VERSICULOS, dayNumber, versiculoDoDia, seedVersiculos };
