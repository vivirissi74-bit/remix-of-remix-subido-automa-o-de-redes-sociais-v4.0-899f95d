// _shared/help-content.ts — a fonte única da ajuda do app. Dois leitores, um
// arquivo: a página Ajuda (src/routes/_app/ajuda.tsx, via src/lib/help.ts) e o
// assistente flutuante (edge function assistant-chat).
//
// Uma entrada por tela. `menu` é o item do menu lateral (src/components/app-nav.ts)
// e agrupa as seções da página; `caminho` existe quando a tela fica dentro de
// outra. Os rótulos entre aspas são os da tela: mudou lá, muda aqui. O teste
// src/lib/help-content.test.ts confere rotas, menus e o formato dos textos.
//
// Sem imports (a edge function não enxerga `src/`). Busca por palavras-chave
// simples: sem IA, sem banco.

export interface HelpEntry {
  rota: string;
  /** Item do menu lateral (não renomear: é o que o usuário vê). */
  menu: string;
  /** Caminho para chegar, quando a tela está dentro de outra. */
  caminho?: string;
  /** O que a tela faz, em uma frase. */
  resumo: string;
  passos: string[];
  /** "Sintoma: o que fazer." — a página põe o sintoma em negrito. */
  erros: string[];
  palavras: string[];
  /** Só administradores enxergam. */
  admin?: boolean;
}

export interface Duvida {
  pergunta: string;
  resposta: string;
  palavras: string[];
}

export const HELP: HelpEntry[] = [
  // ── Produção ───────────────────────────────────────────────────────────────
  {
    rota: '/',
    menu: 'Início',
    resumo: 'O seu dia numa tela: o que está em produção e as ideias de hoje. Os números das redes ficam no Desempenho.',
    passos: [
      'Clique em “Criar conteúdo” e escolha o que criar: Conteúdo estático, Vídeo, Avatar ou Voz.',
      'Enquanto a configuração não termina, “Primeiros passos” mostra os 3 passos: Conexões, Criar e Publicar. “Continuar” abre o próximo.',
      'No passo Criar, o vídeo com apresentador mostra o botão para conectar o que falta no lugar de “Gerar vídeo”. Para gerar o vídeo, conecte também o seu Claude no passo Conexões, pelo botão “Conectar o seu Claude”.',
      'Em Produção ficam as peças e os vídeos em andamento. “Revisar” leva ao que espera você e “Retomar” segue um vídeo que parou.',
      'Em “Ideias de hoje”, pautas do Radar prontas para virar conteúdo. Clique em Criar na ideia.',
      'Custos mostra o gasto do mês em vídeo e o teto (só administradores). Sem gasto no mês, aparece só a frase.',
      'Espaço mostra quanto está guardado, o que mais ocupa e como liberar espaço (só administradores).',
    ],
    erros: [
      'Alcance, interações e seguidores não aparecem no Início: eles ficam no Desempenho, no menu.',
      '“Ideias de hoje” sem ideias: não há fonte no Radar. Um administrador adiciona em Radar, na aba Fontes.',
      '“Não deu para ler a fila agora”: clique em “Tentar de novo” no próprio card.',
    ],
    palavras: ['inicio', 'home', 'painel', 'resumo', 'primeiros passos', 'onboarding', 'configuracao', 'comecar', '3 passos', 'conexoes', 'instagram', 'producao', 'custos', 'gasto', 'teto', 'ideias de hoje', 'criar conteudo', 'retomar'],
  },
  {
    rota: '/criar',
    menu: 'Criar',
    resumo: 'Escolha uma sugestão ou escreva o tema e clique em Gerar. Para post, carrossel, stories e texto.',
    passos: [
      'Em “Sugestões para hoje”, clique numa ideia para usá-la. Nenhuma vem marcada. Para outro assunto, escreva o tema no campo.',
      'Em Formato, escolha o que sai: post, carrossel, stories ou post do LinkedIn. O app publica no Instagram, no LinkedIn e no TikTok (o TikTok recebe os vídeos de Vídeos). Com uma conta do LinkedIn em “Para qual conta?”, o post e o carrossel dela vêm primeiro; o carrossel sai no LinkedIn como documento PDF. Os formatos que as suas contas publicam vêm primeiro, com “Você publica aqui”. Sem escolha, o sistema escolhe entre eles; sem conta, sai um carrossel.',
      'A peça segue o tom e o público do seu pedido; com um modelo, o layout é o dele. Valem só as regras do app: nada de número, fonte ou citação inventados, e emoji só se você pedir.',
      'Em “Para qual conta?”, escolha a conta cujo nome e @ aparecem nos slides. É opcional: a última usada já vem marcada, e “Nenhuma” faz a peça sair sem nome e sem @. Ao publicar, essa conta já vem marcada.',
      'Antes de gerar, a tela mostra quem escreve e quem ilustra. Clique em Gerar. A criação acontece ali mesmo; pode sair da tela que ela continua.',
      'Para parar uma criação em andamento, clique em “Cancelar esta criação” e confirme. O que já foi escrito é descartado.',
      'No “Pronto”, abra a peça para revisar e publicar. Ela também fica na Biblioteca, em “Em revisão”.',
      'Se a IA de Imagem escolhida em Ajustes › IA usa a sua chave e ela ainda não foi salva, no lugar de “Gerar fotos” (ou de “Tentar de novo”) aparece o botão para conectar o provedor, como “Conectar a OpenAI”. Depois de conectar, o botão volta ali mesmo, com o custo ao lado. Quem não é administrador vê “Copiar pedido ao administrador”.',
      'Para guardar o formato de um post que você gostou, cole o link dele no campo e clique em “Criar um modelo a partir deste link”. O custo da leitura aparece antes. Slide em vídeo fica de fora, e a tela avisa quantos.',
      'Para criar no formato de um modelo salvo, escolha-o em Modelo, abaixo do campo. Você escreve o assunto; o modelo define o layout do carrossel.',
      'Modelos e links de post, passo a passo: Viu um post que funciona? Copie o link dele. No “Criar”, cole o link no campo do tema. Só quer o assunto? “Usar só como assunto”. Quer o formato? “Criar um modelo a partir deste link”. Leva de 1 a 3 minutos. Pode sair da tela. O modelo fica em “Biblioteca › Modelos”. Em Modelos, clique em “Criar com este modelo”. Escreva o seu tema e clique em “Gerar”. A peça sai no formato do modelo, com o seu conteúdo.',
      'Com um modelo e uma IA de imagem que cria a partir de outra imagem (Gemini, incluso, ou GPT Image, pela chave da OpenAI), cada slide sai criado como imagem: copia o desenho do slide original, com o seu texto. Cada slide pode usar até 6 imagens da cota. Logo depois do Gerar, a tela mostra “Pronto para revisar · criando os slides” e “Começando os slides como imagem…”; até 3 slides são criados ao mesmo tempo, de 2 a 4 minutos cada, e cada um aparece quando fica pronto, com “Criando os slides como imagem · 2 de 5”. Pode sair da tela: a criação continua. Se ela parar no meio, continua sozinha com a peça aberta. Aprovar e publicar esperam o fim.',
      'Com uma IA de imagem que não cria a partir de outra imagem, a tela avisa antes do Gerar que a peça sai pelo desenho simples, não como imagem. Para mudar, um administrador clica em “Trocar a IA de imagem”, no próprio aviso, e escolhe um Gemini ou o GPT Image; o aviso some. Slide que não passa na conferência segue no desenho em camadas, com qualquer IA.',
    ],
    erros: [
      '“A criação parou”: leia o motivo na tela e clique em “Tentar de novo”. A linha ao lado diz se ela continua de onde parou ou refaz o pedido.',
      '“A leitura parou”, no modelo: a leitura do link não vai terminar sozinha. Clique em “Ler de novo”.',
      '“O modelo não foi aplicado”: a peça saiu no Editorial da casa e a tela diz o motivo. Clique em “Criar outra”, escolha o modelo de novo e gere. Se o texto não couber de novo, um administrador pode trocar a IA de Texto em Ajustes › IA.',
      '“Nenhuma conta de rede social conectada”, ao publicar: um administrador adiciona a conta em Contas.',
      'Criação esperando você: escolha um dos ângulos que aparecem na tela.',
      '“Conecte o Treg para ler este post”: um administrador conecta em Ajustes › Integrações, ou envie os prints dos slides.',
      '“A IA de imagem escolhida não cria o slide inteiro no estilo do post salvo”: a peça sai pelo desenho simples. Antes do Gerar, um administrador clica em “Trocar a IA de imagem”, no próprio aviso, e escolhe um Gemini ou o GPT Image.',
      '“Os slides não começaram como imagem”: abra a peça; com ela aberta e um Gemini ou o GPT Image em Ajustes › IA, a criação começa sozinha. Se a frase falar das imagens dos slides originais, salve o modelo de novo em Biblioteca › Modelos.',
      '“A criação parou · 2 de 5 prontos”, nos slides da peça: os slides que saíram ficam, e a criação continua sozinha com a peça aberta. Se depender de você (créditos na IA de Imagem ou a IA de imagem em Ajustes › IA), a linha diz o que fazer.',
    ],
    palavras: ['criar', 'gerar', 'geracao', 'criacao', 'post', 'peca', 'tema', 'sugestoes', 'carrossel', 'stories', 'legenda', 'linkedin', 'angulo', 'parou', 'falhou', 'tentar de novo', 'formato', 'link', 'referencia', 'modelo', 'voz da marca', 'tom do pedido', 'regras', 'emoji', 'slides como imagem', 'gemini 3 pro image', 'trocar a ia de imagem', 'continua sozinha'],
  },
  {
    rota: '/biblioteca',
    menu: 'Biblioteca',
    resumo: 'Revise, agende e acompanhe as peças geradas.',
    passos: [
      'Filtre pelo estado: Em revisão, Aprovadas, Agendadas, Publicadas, Rejeitadas ou Arquivadas.',
      'Abra a peça e confira a prévia, o texto e a Revisão, com a nota e se ela está pronta para aprovar.',
      'Clique em Aprovar ou Rejeitar. O motivo da rejeição orienta as próximas gerações. Aprovar é só de administrador.',
      'Para tirar um slide do carrossel (ou uma tela dos stories), abra a peça, escolha o slide na prévia e clique em “Excluir este slide”, logo abaixo dela. Na Biblioteca também dá: passe o mouse no card, a capa mostra os slides um a um, e clique no X no canto quando aparecer o slide que quer tirar. Só aquele slide sai, os seguintes sobem um número e o aviso oferece “Desfazer”. O carrossel fica com no mínimo 2 slides: com 2, o X exclui a peça inteira e pergunta antes. Em peça aprovada, só um administrador tira slide; peça agendada ou publicada não perde slide. Quando não dá para tirar, o botão fica apagado e diz o motivo ao lado. No celular, o X do card exclui a peça inteira e pergunta antes.',
      'Para excluir a peça inteira, abra a peça e clique em “Excluir carrossel inteiro” (ou “Excluir peça”). Os slides e os arquivos saem e não dá para desfazer. No post de uma tela só, o X do card também exclui a peça e pergunta antes. Excluir a peça é só de administrador.',
      'Para mudar um slide, escreva em “O que mudar neste slide” e clique em “Aplicar neste slide”. Vale para texto, foto, posição e tamanho dos blocos, cores e elementos como ícone, seta, sublinhado, aspas, moldura e botão. Ex.: “aumente a manchete, troque a foto por um cão dormindo e ponha um ícone de pata ao lado do título”.',
      'Para mexer no slide à mão, sem IA e sem custo, é só clicar no elemento da prévia e arrastar (no celular, toque para escolher e depois arraste; toque de novo para soltar): a foto de fundo escolhe o corte, e os textos, as imagens e os elementos (aspas, linhas, selos, ícones, número, logo e @) mudam de lugar, com linhas finas no centro e na margem onde eles grudam. Com algo escolhido, aparecem embaixo as setas (as do teclado também valem; com Shift, um passo maior) e, na foto, o zoom (Ctrl + rodinha do mouse; no celular, pinça com dois dedos). Pelo teclado, clique no slide e use Tab para escolher o elemento. Dois cliques (ou dois toques) num texto abrem a escrita ali mesmo: Enter termina (no corpo, que tem um parágrafo por linha, Ctrl+Enter), Esc cancela e, no celular, tocar fora termina; o texto que não cabe diminui a letra. Para pôr um elemento na frente ou atrás de outro, escolha e use “Trazer para frente”, “Mandar para trás”, “Para a frente de tudo” ou “Para trás de tudo” (Ctrl+] e Ctrl+[; com Shift, para a frente ou para trás de tudo); a foto de fundo fica sempre atrás. Na foto dentro de um cartão, dois cliques (ou “Ajustar enquadramento”) ajustam o zoom e a posição da foto dentro da moldura, sem a moldura sair do lugar; Esc ou “Concluir” terminam. Na foto sem moldura própria, o enquadramento e o tamanho não andam juntos: a tela diz o que voltar ao normal. Foto com borda ou sombra no contorno não tem enquadramento (o zoom cortaria o contorno). Para aumentar ou diminuir um elemento, arraste um canto (com Shift, a proporção fica livre na imagem e no grafismo) ou use + e −; no celular, pinça no elemento escolhido; no texto, a letra cresce junto. Para tirar um elemento do slide (texto, imagem, foto ou grafismo), escolha e clique em “Excluir” (ou a tecla Delete); ele some do slide e da arte, e volta em “Mostrar de novo”. Quando algo muda, aparece a barra com Desfazer, “Voltar ao original deste slide”, Descartar e “Salvar como versão nova”, que cria uma versão em “Versões da peça” (a de antes continua na lista). No slide que é uma imagem só, dá para ajustar o corte e o zoom; para mover ou mudar um texto dele, use “O que mudar neste slide”. Vale para peça em rascunho. Quando a IA ou o seu Claude mudam o slide depois, o que você moveu fica onde está; só o corte de uma foto trocada recomeça.',
      'A IA vê o slide como ele está na tela. Para mostrar mais alguma coisa a ela, arraste, cole ou escolha (ícone de imagem dentro do campo) até 3 imagens: uma foto para usar no slide, um exemplo de layout para seguir ou a base de uma foto nova (“use a imagem 1 e faça uma foto nova, com fundo de praia”).',
      'A IA de Texto escolhida em Ajustes › IA muda na hora e desenha os ícones no estilo do slide. Depois ela confere o resultado: se faltou algo, faz um ajuste sozinha ou diz o que ficou faltando, com “Tentar de novo”. A foto nova sai pela IA de Imagem e aparece na prévia quando fica pronta. Quando a foto nova é criada a partir de outra (“centralize o rosto”, “a mesma foto, com fundo de praia”), a IA confere se ela ficou como pedido: se não ficou, cria outra uma vez e, se ainda não der, a tela diz o que faltou e o que fazer. Essa conferência vale para o pedido em um slide, com ele aberto na tela até a foto ficar pronta; em “Todos os slides” a foto não é conferida.',
      'Para aplicar o mesmo pedido na peça inteira, troque “Este slide” por “Todos os slides” ao lado do botão. A tela mostra o andamento slide a slide, deixa cancelar o restante e, no fim, diz quantos mudaram e quais ficaram de fora.',
      '“Desfazer” volta o slide inteiro como estava antes do pedido; depois de “Todos os slides”, “Desfazer em todos” volta todos de uma vez. Peça aprovada ou publicada, só um administrador altera.',
      'A legenda fica abaixo da prévia e muda ali mesmo. Para escrever você, edite o texto e clique em “Salvar legenda”. Para a IA reescrever, diga em “O que mudar nesta legenda” o que quer, por exemplo “mais curta, termina chamando para o WhatsApp”, e clique em “Melhorar legenda”. Sem pedido, ela deixa a legenda mais clara sem mudar o sentido. “Desfazer” volta a legenda anterior.',
      'Toda mudança feita pela IA mostra antes do clique qual IA escreve e qual cria a foto, e se é inclusa (usa os créditos de IA do Lovable) ou cobrada na sua chave.',
      'Peça feita de um modelo com um Gemini ou o GPT Image escolhido em Ajustes › IA chega do Criar com cada slide criado como imagem: o desenho do slide original do modelo, com os textos da peça. Enquanto os slides saem, a tela mostra “Criando os slides como imagem · 3 de 8”, cada slide aparece na prévia quando fica pronto e o slide em criação mostra “Criando este slide como imagem…”. Pode sair da tela: a criação continua. Até o fim, aprovar, rejeitar, arquivar, mudar um slide, exportar, publicar e as fotos esperam. Se parar no meio, os slides que saíram ficam e a criação continua sozinha com a peça aberta, de onde parou (o slide interrompido é refeito e pode usar mais imagens da cota); a linha diz o que aconteceu e, se depender de você, o que fazer. No fim, enquanto algum slide seguir com o desenho de antes, a tela diz quantos.',
      'A imagem vale enquanto o texto do slide não muda. A IA lê o texto da imagem e confere com o do slide: se saiu diferente, corrige sozinha uma vez. Imagem que não passa na conferência não é usada, e o slide segue com o desenho de antes, com o motivo num aviso abaixo da prévia. Se a conferência não rodar, a imagem entra com o aviso “Texto não conferido”: leia o slide antes de aprovar.',
      'No slide que é imagem, “O que mudar neste slide” muda o slide como em qualquer outro: a mudança sai numa imagem nova, em 2 a 4 minutos. Antes do clique, a linha mostra o modelo de imagem, o custo e até quantas imagens da cota (até 6). Enquanto ela sai, a prévia mostra “Aplicando a mudança neste slide…”, o campo desse slide espera e aprovar, exportar e publicar também. Quando entra, a tela mostra “Slide atualizado”; “Desfazer” volta à imagem de antes. Para outra versão do mesmo slide, peça “refazer este slide”.',
      'Se a imagem nova não passar na conferência, o slide continua como estava e o aviso abaixo da prévia diz “A mudança não entrou”, com o motivo. No slide que seguiu com o desenho de antes, ou cujo texto mudou depois da imagem, o pedido no campo também cria o slide de novo como imagem. No slide que é imagem a IA não confere o resultado pela prévia nem cria foto nova; na seção Fotos, a tela diz que as fotos estão dentro da imagem de cada slide.',
      'Peça de modelo cujos slides não começaram como imagem no Criar: a criação começa sozinha com a peça aberta. Precisa de um Gemini ou do GPT Image escolhido em Ajustes › IA (só um administrador troca).',
      'Aprovada a peça, um administrador clica em “Publicar agora” ou em “Agendar envio”. No Agendar envio, ele escolhe o dia e a hora na confirmação (de 10 minutos a 180 dias de agora); o Zernio publica sozinho nesse horário e a peça aparece no Calendário nesse dia. O campo “Dia e hora no Calendário”, acima, só põe a peça no Calendário, sem enviar nada.',
      'Com uma data no Calendário à frente, o botão principal vira “Agendar envio para 23/11 às 17:28” (com a data da peça) e já abre a confirmação nesse horário; sem data, o principal é “Publicar agora”. A peça só aparece como agendada quando o envio foi agendado; com a data só no Calendário, a tela diz “Ainda não está agendada para sair”.',
      'Com mais de uma conta da rede da peça, clique na conta onde ela vai sair antes de publicar ou agendar. As que publicam o formato (marcadas em Contas) vêm primeiro, e a conta escolhida no Criar já vem marcada. Uma peça sai em uma conta só; o estado diz onde ela saiu ou vai sair.',
      'Numa conta do Instagram, escolha onde o post ou o carrossel sai, logo acima de “Publicar agora”: Feed (o padrão), Story ou Feed e Story. No Story, cada slide do carrossel vira um story, na ordem; o Story sai sem legenda e some em 24 horas. A peça no formato Stories sai sempre em stories, uma tela por story. Depois do envio, a tela mostra onde saiu (por exemplo, “Publicado no Feed e em 5 stories”) e o estado de cada destino: se um não sair, o outro continua no ar e “Tentar de novo” manda só o que faltou.',
      'O carrossel também sai no LinkedIn: em Publicação, clique numa conta do LinkedIn e ele vai como documento PDF, uma página por slide, com a legenda (no LinkedIn, até 3.000 caracteres). A confirmação diz a rede e a conta. O slide animado só vale no Instagram; no LinkedIn vão as fotos.',
      'Sem o Zernio conectado, a seção Publicação mostra “Conectar o Zernio” no lugar de “Publicar agora” e “Agendar envio”. Depois de conectar, adicione a conta da rede em Contas e os botões voltam ali mesmo.',
      'Sem a chave da IA de Imagem, o bloco Fotos mostra o botão para conectar o provedor no lugar de “Gerar fotos” e “Tentar de novo”. Depois de conectar, os botões voltam ali mesmo.',
      'Para publicar por fora, use Exportar ou “Copiar texto”. O Calendário mostra o que está agendado.',
      'Para editar a peça com o seu Claude (administrador): Na peça, copie o código: “P-3F9A” (cada peça tem o seu, no topo, ao lado de “Ajustar a peça” e “Aprovar”). No Claude, peça: “edite a peça P-3F9A” e diga o que mudar. Sem o Claude conectado, o topo mostra “Conectar o Claude”, que abre a conexão ali mesmo, com o vídeo de como fazer.',
      'Troque fotos, mude textos ou peça “movimento” nos slides: o seu Claude muda o texto de qualquer slide; move, aumenta, esconde ou enquadra elementos e o fundo; troca a cor e a fonte do slide de modelo (quando a peça não usa as cores da marca); troca as fotos, a legenda e o texto do LinkedIn; tira slides; volta a uma versão anterior; e anima os slides no seu computador, cada slide animado vira um vídeo curto. Sem custo, e cada edição vira uma versão nova.',
      'No slide que é uma imagem só, mudar o texto pede uma imagem nova: isso é feito aqui, em “O que mudar neste slide”, e não pelo Claude.',
      'A versão nova aparece em “Versões da peça”; a original não muda. Toque numa versão para ver e clique em “Usar a versão 2” (o número muda) para pô-la em uso, sem custo; “Desfazer esta edição” volta à versão anterior. A versão em uso é a que você exporta, aprova e publica. Peça aprovada que o Claude edita volta para Em revisão; peça agendada ou publicada o Claude não muda.',
      'No Instagram, o carrossel leva 1 vídeo por post: com slides com movimento, escolha em Publicação qual slide vai animado (ou “Só fotos”); os outros vão como foto.',
    ],
    erros: [
      '“Agendar envio” desligado: espere as contas do Zernio carregarem; se continuar, confira em Contas se alguma conta publica esse formato.',
      '“A data passou e a peça não saiu”: a data estava só no Calendário, e nada foi enviado. Escolha outra data e clique em “Agendar envio”, ou clique em “Publicar agora”.',
      'Não publicou: confira em Contas se alguma conta publica esse formato. Sem contas, um administrador adiciona em Contas.',
      '“Não foi possível montar o documento do LinkedIn”: as artes dos slides não chegaram ao documento do carrossel. Clique em “Tentar de novo” no aviso; se repetir, recarregue a peça e publique de novo.',
      'Sem o botão Aprovar ou Publicar: essas ações são só de administrador. Peça a um administrador.',
      '“Ficou de fora”: parte do pedido não cabe no slide, e o resto foi aplicado. No layout padrão, mover blocos e trocar cor ou fonte de um bloco seguem o desenho do carrossel; ícone, seta e linha vão nas margens.',
      'Pedido recusado por cobrir o texto ou a foto: peça de novo dizendo onde o elemento fica, por exemplo “ao lado do título” ou “no canto de cima”.',
      'Legenda recusada: ela passou do limite da rede. A mensagem mostra o trecho; troque e salve de novo. Ou você pediu mais curta (ou um tamanho) e a IA não conseguiu: peça de novo com o tamanho, por exemplo “até 400 caracteres”.',
      '“A IA de Imagem não aceitou este pedido”: a foto não foi criada. Tente de novo; se repetir, descreva a foto de outro jeito.',
      '“A imagem nova não foi usada e o slide segue com o desenho de antes”: a imagem nova não passou na conferência (repetiu pessoa, objeto ou marca do post original, ou saiu com o texto diferente do slide). Escreva em “O que mudar neste slide” o que ajustar; o slide é criado de novo como imagem. Se o limite de imagens da hora acabou, tente mais tarde.',
      '“Este slide é uma imagem, e a IA de imagem escolhida não muda imagem”, ou um aviso que pede outra IA de imagem: um administrador escolhe um Gemini ou o GPT Image em Ajustes › IA.',
      '“O texto deste slide mudou depois da imagem”: o slide voltou ao desenho de antes. Peça em “O que mudar neste slide”, por exemplo “refazer este slide”, para criar a imagem de novo.',
      '“A mudança não entrou”: a imagem nova não passou ou não saiu, e o slide continua como estava. Peça de novo em “O que mudar neste slide”.',
      '“O limite de imagens desta hora acabou”: os slides que saíram ficam, e a criação continua sozinha a partir da hora que a frase diz, com a peça aberta.',
      '“A IA está ocupada agora” ou “A IA de Imagem falhou em dois slides seguidos”: a criação continua sozinha em alguns minutos, com a peça aberta. “Faltam créditos na IA de Imagem”: coloque créditos na conta do provedor e abra a peça de novo.',
      '“A IA de imagem escolhida em Ajustes › IA não cria slides como imagem”: um administrador escolhe um Gemini ou o GPT Image em Ajustes › IA; com a peça aberta, a criação continua sozinha.',
      '“Não continuou agora”: a criação parada não voltou nesta tentativa. Abra a peça de novo mais tarde; ela continua de onde parou.',
      '“Espere os slides terminarem de ser criados como imagem”: a peça inteira está sendo criada. Espere a criação terminar para aprovar, rejeitar, arquivar, mudar um slide, gerar fotos ou publicar. “Espere a mudança do slide terminar”: a imagem nova de um slide está saindo; leva de 1 a 2 minutos.',
      '“A imagem deste slide não carregou”: atualize a página. Se repetir ao exportar, peça “refazer este slide” em “O que mudar neste slide”.',
      '“Os slides não começaram como imagem”, na peça: com a peça aberta e um Gemini ou o GPT Image em Ajustes › IA, a criação começa sozinha. Se a frase falar das imagens dos slides originais, salve o modelo de novo em Biblioteca › Modelos.',
      'Peça de Reel antiga: o fluxo de Reel saiu. Crie o vídeo em Vídeos e publique no botão “Publicar no Instagram”.',
      '“Agendada: o Claude não muda esta peça”: cancele o agendamento em Publicação e peça ao Claude de novo.',
      'O Claude disse que não achou a peça: confira o código no topo da peça. Se mais de uma peça tiver o mesmo código, ele mostra a lista e pergunta qual é.',
    ],
    palavras: ['biblioteca', 'ajustar a mao', 'mover texto', 'editar texto', 'escrever no slide', 'aspas', 'grafismo', 'zoom', 'corte', 'posicao', 'revisao', 'em revisao', 'aprovar', 'rejeitar', 'agendar', 'agendadas', 'publicar', 'publicada', 'calendario', 'story', 'publicar no story', 'feed e story', 'onde sai', 'linkedin', 'carrossel no linkedin', 'documento pdf', 'legenda', 'mudar legenda', 'melhorar legenda', 'exportar', 'png', 'zip', 'copiar texto', 'arquivar', 'excluir', 'excluir slide', 'tirar slide', 'excluir carrossel', 'nota', 'zernio', 'mudar slide', 'editar slide', 'icone', 'seta', 'moldura', 'trocar foto', 'anexar foto', 'desfazer', 'slide como imagem', 'refazer este slide', 'gemini 3 pro image', 'imagem nao usada', 'desenho de antes', 'texto diferente', 'texto mudou', 'slide e uma imagem', 'mudar slide imagem', 'imagem nova', 'aplicando a mudanca', 'slide atualizado', 'mudanca nao entrou', 'editar com o claude', 'codigo da peca', 'versoes da peca', 'usar a versao', 'movimento', 'motion design', 'animar slide', 'nao comecaram', 'continua sozinha', 'nao continuou', 'criacao parou', 'limite de imagens', 'ia ocupada', 'faltam creditos', 'ia de imagem nao cria'],
  },
  {
    rota: '/modelos',
    menu: 'Biblioteca',
    caminho: 'Biblioteca › Modelos',
    resumo: 'Formatos que você salvou a partir de um post de referência.',
    passos: [
      'No Criar, cole o link de um post do Instagram, do LinkedIn ou de um site e clique em “Criar um modelo a partir deste link”.',
      'A análise leva cerca de um minuto e aparece aqui por etapa. Você pode sair da tela.',
      'Cada modelo aparece com a capa do post original, para você reconhecer o estilo. Passe o mouse no card, ou abra o modelo, para ver os outros slides. Modelo sem imagem guardada mostra o desenho da planta no lugar.',
      'Abra o modelo para ver o post original ao lado da planta de cada slide, as cores, as fontes e os números do post.',
      'Ajuste as instruções de texto se quiser e clique em “Salvar instruções”.',
      'Ícone simples do post original (selo, seta, check, lâmpada) é redesenhado no slide. Logo ou mascote vira “Sua imagem”, um lugar de imagem. Preencha de duas formas: “Enviar imagem” ou “Criar com IA”. A imagem do original não entra.',
      'Cartão de perfil (estilo tweet): sai com o nome e o @ da conta escolhida em “Para qual conta?”, no Criar. Sem conta, sai sem @.',
      'O modelo também guarda as palavras em cor de destaque ou em negrito no meio da frase e as listas com símbolo (seta, ponto, check): a peça nova repete o mesmo estilo com o seu texto.',
      'Modelo salvo antes de 13/11: clique em “Analisar de novo” para ganhar os ícones, o cartão de perfil, a foto que some no fundo, o destaque no meio da frase e as listas. O post não é lido de novo; a nova análise usa os créditos de IA do Lovable e não muda as peças já criadas.',
      'O tamanho da letra, o espaço entre linhas e a posição de cada texto são medidos na imagem do post. A peça nova sai com a letra do mesmo tamanho, e textos do mesmo tipo ficam iguais em todos os slides. Modelos já salvos ganham a medida sozinhos na próxima peça.',
      'Legenda de foto (nome e cargo de quem aparece, nome do produto) e crédito do post original não são copiados: na peça nova eles descrevem a foto nova ou ficam vazios. Em modelo salvo antes de 13/11, clique em “Analisar de novo” para o modelo reconhecer esses textos.',
      'Assinatura: sem conta escolhida em “Para qual conta?”, o slide sai sem nome e sem @; com conta, quando o nome não cabe, assina com as iniciais.',
      'Lugar de imagem vazio: o espaço fica reservado e sai em branco nas peças. O resto do slide não muda de lugar.',
      'Para corrigir a planta de um slide, escreva em “O que você quer melhorar neste slide?” e clique em “Melhorar este slide”. A tela lista o que mudou. Se não gostar, clique em “Desfazer”.',
      'Uma alteração por vez em cada modelo: enquanto uma roda, as outras esperam e a tela diz qual.',
      'Para usar um modelo, abra-o e clique em “Criar com este modelo”, ou vá ao Criar e escolha-o em Modelo, abaixo do campo do tema.',
      'O modelo guarda a forma do post. O texto e as fotos do original não entram nas suas peças.',
      'Com um Gemini ou o GPT Image escolhido em Ajustes › IA, cada slide da peça nova é criado como imagem, copiando o desenho do slide original com o seu texto (veja o Criar). Com uma IA de imagem que não cria a partir de outra imagem, e no slide que segue com o desenho de antes, vale o desenho abaixo.',
      'Depois que a peça nasce, a IA de Texto escolhida em Ajustes › IA redesenha cada slide no estilo do modelo: fontes, cores, cartões, aspas e enfeites como no post original, com o seu texto e as suas imagens. A tela mostra “Desenhando os slides no estilo do modelo” com o andamento; cada slide muda quando fica pronto. Até lá, e quando o desenho não sai, o slide fica no desenho simples. Com uma IA paga, cada slide é uma chamada cobrada na sua chave.',
    ],
    erros: [
      '“Os slides ficaram no desenho simples”: a IA de Texto escolhida não lê imagem. Em Ajustes › IA, escolha uma que lê (o Gemini incluso lê) e clique em “Desenhar de novo” na peça.',
      '“Slides ficaram no desenho simples” ou “O desenho parou no meio”: clique em “Desenhar de novo”. Os slides prontos não mudam.',
      '“Não deu certo”: o card mostra o motivo e o próximo passo. Abra o modelo e clique em “Tentar de novo”. As imagens já lidas são reaproveitadas.',
      '“A leitura parou”: passou de 5 minutos sem terminar. Clique em “Ler de novo”.',
      '“O modelo não foi aplicado”, numa peça: ela saiu no Editorial da casa e a tela diz o motivo. Vá ao Criar, escolha o modelo de novo e gere. Se o texto não couber de novo, um administrador pode trocar a IA de Texto em Ajustes › IA.',
      'Modelo com menos slides que o post: slide em vídeo fica de fora. Para incluir, envie um print dele junto com os outros slides.',
      'Ilustração da IA com um quadrado em volta: é de antes da correção. Clique em Trocar e em “Criar com IA” de novo.',
      'Post privado ou apagado: envie os prints dos slides pelo Criar, na ordem.',
      '“Sua conta Treg está sem saldo”: recarregue no Treg ou envie os prints dos slides.',
    ],
    palavras: ['modelo', 'modelos', 'referencia', 'link', 'copiar', 'formato', 'planta', 'template', 'treg', 'prints', 'engenharia reversa', 'lugar de imagem', 'sua imagem', 'mascote', 'para qual conta', 'icone', 'melhorar este slide', 'desfazer', 'ler de novo', 'criar com ia'],
  },
  {
    rota: '/videos',
    menu: 'Vídeos',
    resumo: 'Acompanhe, aprove e publique seus vídeos curtos.',
    passos: [
      'Clique em “Gerar novo vídeo” para começar um.',
      'Cada vídeo aparece aqui enquanto é produzido. Quando ele espera você, abra e aprove para seguir. No vídeo de cenas do Replicate, “O que vai para o modelo”, embaixo das cenas, mostra o texto que cada cena mandou ao modelo de vídeo.',
      'Para mudar um vídeo pronto, escreva embaixo dele em “O que mudar neste vídeo”; os atalhos (Cortes de respiro, Cortes rápidos, Zoom, Motion design, Legenda, Trilha sonora, Chamada no fim, Agende no WhatsApp…) escrevem por você. Em “Chamada no fim” e “Agende no WhatsApp”, troque o texto entre aspas pela frase e pelo botão que você quer no fim do vídeo. Quem edita é o seu Claude: clique em “Copiar pedido” e cole no Claude. Ele baixa o vídeo, edita no seu computador e devolve, e a versão nova aparece embaixo do vídeo. Para mudar a imagem de uma cena, toque na cena na linha do tempo: o campo vira “O que mudar na cena” e mostra o custo antes. “Desfazer” volta a última mudança; o original fica guardado e vai ao ar a versão que está na tela. No “Vídeo comigo nas cenas” pronto (feito no Replicate ou no Higgsfield), “Editar na linha do tempo”, embaixo das cenas, cria um vídeo novo editável cena a cena: dá para mover, apagar, acrescentar, gerar de novo e mudar um detalhe de cada cena. O original fica como está. Antes, a tela mostra o custo no Replicate (a legenda de cada cena) e o tempo, cerca de 4 minutos por cena com o app aberto. A trilha sonora não vai junto: dá para pôr de novo em “O que mudar neste vídeo”. Cena feita no Higgsfield, gerada de novo ou mudada, usa os modelos do Replicate. Clicou de novo depois? O botão vira “Abrir a linha do tempo deste vídeo” e abre a mesma cópia.',
      'No vídeo de cenas, cada vídeo inteiro que existiu fica em “Versões do vídeo”, embaixo do vídeo: cada montagem das cenas e cada edição do seu Claude, com a hora e o que mudou. Toque numa versão para assistir; “Usar a versão” a põe em uso, sem custo: é a que você baixa e publica. Quando o seu Claude devolve uma edição, ela entra em uso sozinha se a versão que ele editou ainda estiver em uso; senão, fica na lista para você usar. Com uma edição do Claude na tela, embaixo do vídeo aparece o que ele fez (“Ver tudo” mostra o relato inteiro) e o que ficou de fora. Se a edição do Claude está em uso e você move, apaga ou volta uma cena, o app pergunta antes: o vídeo é montado de novo numa versão nova e a edição fica na lista; o “Desfazer” volta à ordem de antes sem montar de novo. Para mudar o que aparece numa cena, toque nela na linha do tempo: “Mudar um detalhe” mantém o resto do clipe; “Gerar de novo” cria outro. “Mudar um detalhe” muda só o que você pedir no clipe pronto, com um dos modelos de edição de vídeo, e mostra o custo antes; “Gerar de novo” gera a cena de novo a partir do mesmo começo. Nos dois, a cena de agora fica até a nova chegar, e dá para voltar a ela.',
      'No vídeo de cenas, “Pôr uma referência”, no passo Referência da cena, lê o link de um vídeo de que você gosta e guarda o estilo dele (câmera, luz, ritmo) para o vídeo inteiro; cada cena usa um plano desse estilo, e a leitura mostra o custo antes.',
      'Cada vídeo tem um código curto, como “V-3F9A”. O “Copiar pedido” já leva o código; para montar ou legendar pelo Claude, um administrador pede no próprio Claude, como “monte o vídeo V-3F9A”. O Claude que atende é o do administrador.',
      'Pronto o vídeo, um administrador clica em “Publicar no Instagram” ou “Publicar no TikTok”. Excluir também é só de administrador.',
      'No vídeo de cenas, “Publicar” e “Agendar” ficam ao lado do “Baixar”: um administrador escolhe Instagram (sai como Reel), TikTok ou LinkedIn, a conta (uma por vez: todas as contas conectadas da rede aparecem; no Instagram, as marcadas para Reel em Contas vêm primeiro), a legenda e, no Agendar, o dia e a hora; vai a versão que está na tela. Depois, a linha diz em qual conta saiu. Sem conta conectada, o botão leva a Ajustes › Integrações.',
      'No Instagram, o vídeo sai no Reel (o padrão), no Story ou nos dois: escolha em “Onde sai no Instagram”, na confirmação. O Story sai sem legenda e some em 24 horas. Se o Reel sair e o Story não (ou o contrário), a linha mostra cada um e “Tentar de novo” manda só o que faltou.',
    ],
    erros: [
      'Produção parada: abra o vídeo e leia o aviso. Quase sempre é uma aprovação sua ou crédito no provedor; depois, clique em “Retomar produção”.',
      'Vídeo esperando o Claude: abra o seu Claude e cole o pedido copiado (ou diga a frase da tela com o código do vídeo). Quem não é administrador passa o pedido a um administrador.',
      '“A edição do seu Claude não chegou”: ele não terminou a edição. Copie o pedido e cole de novo no Claude.',
      '“Sem notícia do seu Claude”: ele abriu o vídeo e não dá sinal há mais de 20 min. Clique em “Copiar o pedido de novo” e cole numa conversa nova do Claude, ou em “Cancelar esta edição”. “A última entrega foi recusada” diz o que faltou no vídeo que ele enviou: peça a ele para enviar de novo.',
      '“Conectar o Claude”: o Claude ainda não está conectado. Um administrador conecta em Ajustes › Integrações, em “Conectar ao Claude”.',
    ],
    palavras: ['video', 'videos', 'reel', 'reels', 'cena', 'roteiro', 'narracao', 'quadros', 'aprovar', 'publicar no instagram', 'story', 'reel e story', 'tiktok', 'linkedin', 'agendar video', 'publicar video', 'retomar', 'producao', 'codigo do video', 'imagens das cenas', 'modelo dos quadros', 'voz da marca', 'editar com claude', 'montar', 'legendar', 'editar video', 'melhorar esta cena', 'melhorar cena', 'gerar de novo', 'mudar um detalhe', 'mudar detalhe', 'corrigir cena', 'versao editada', 'editado', 'original', 'baixar', 'o que mudar', 'mudar cena', 'refazer cena', 'corrigir cena', 'desfazer', 'cortar pausas', 'musica', 'copiar pedido', 'cortes de respiro', 'cortes rapidos', 'zoom', 'motion design', 'chamada no fim', 'botao no fim', 'whatsapp', 'agende no whatsapp', 'referencia de estilo', 'video de referencia', 'estilo do video', 'sem noticia do claude', 'cancelar edicao', 'entrega recusada'],
  },
  {
    rota: '/videos/novo',
    menu: 'Vídeos',
    caminho: 'Vídeos › Gerar novo vídeo',
    resumo: 'Diga o que você tem e o que quer. O produto escolhe o caminho e mostra custo e tempo antes de gerar.',
    passos: [
      'Em “O que você tem?”, escolha Só a ideia, Minha foto ou Um vídeo meu.',
      'Em “O que você quer?”, escolha o resultado, como “Vídeo de cenas” ou “Traduzir meu vídeo”.',
      'O “Vídeo de cenas” é feito cena a cena, em passos: Referência (opcional), O que a cena conta, Narração, Duração e Modelo. Em “O que a cena conta”, escreva só a ideia, do seu jeito, e clique em “Escrever a cena”: a IA de Texto monta a cena ali mesmo, pelo guia do modelo da cena, completando o que falta para filmar (detalhes, câmera e luz) sem mudar o que você escreveu nem inventar nome, número, fala ou texto na cena. Embaixo, “Sugestão da IA” diz o que ela acrescentou: confira e mude no próprio campo, ou clique em “Voltar à minha ideia”. Se trocar o modelo depois, a tela avisa para escrever de novo. Texto acima do ideal do modelo ganha “Encurtar a cena”. Com um modelo de fotos de referência (como o Grok Imagine R2V), aparece “Fotos que guiam a cena”: até o número que o modelo aceita, cada uma com o papel (pessoa, objeto, roupa ou lugar); a foto de pessoa só vem de um apresentador com a autorização registrada: escolha o apresentador e, se faltar a autorização, clique em “Registrar autorização”, logo abaixo das fotos (só administrador). O formulário segue o modelo: “Só do texto” fica travado no que sempre começa de uma imagem, e “De imagem” e “Do fim da cena anterior”, no que não começa de uma. Em Narração, “Com narração” pede o que a voz diz (“Escrever a fala” escreve a narração a partir do que a cena mostra, cabendo na duração dela, mesmo com o campo vazio); “Sem narração” faz a cena sem voz, sem o som do modelo e sem legenda (para pôr trilha, com o vídeo pronto, use “Trilha sonora” em “O que mudar neste vídeo” e peça ao seu Claude). Em Duração, escolha os segundos com − e +, digitando ou na régua, dentro do que o modelo faz. Gere a cena (a tela confirma o custo antes de gastar) e use o + para a próxima: o vídeo é a soma das cenas.',
      'Confira o modelo, o custo e o tempo, e clique em Continuar. No “Vídeo de cenas”, o modelo, a duração e a narração ficam para cada cena, no próximo passo.',
      'Criar um vídeo com IA, passo a passo: Em “Vídeos”, clique em “Gerar novo vídeo”. Escolha “Só a ideia” e “Vídeo de cenas” e clique em “Continuar”. Tem um vídeo de exemplo? “Pôr uma referência” e cole o link. Conte o que acontece na cena, ou clique em “Escrever a cena”. Marque “Sem narração” e escolha a duração. Clique em “Gerar cena 1” e confirme o custo. Cada cena leva alguns minutos. Pode sair da tela. Pronta? “Adicionar cena” para a próxima. Arraste para trocar a ordem. No fim, baixe ou publique o vídeo. Publicar é só de administrador.',
      'Falta uma conexão para o caminho escolhido? No lugar de “Continuar” ou “Gerar vídeo” aparece o botão para conectar o serviço, por exemplo “Conectar a ElevenLabs”, e a janela abre ali mesmo, com o vídeo de como pegar a chave. Depois de conectar, o botão volta sem recarregar. Quando faltam duas ou mais conexões, no lugar do botão aparece “Abrir Ajustes › Integrações”, numa aba nova; ao voltar, a tela confere sozinha. Quem não é administrador copia um pedido pronto para mandar a ele. Nos vídeos com avatar (“Um avatar apresenta”, “Minha foto vira apresentador”, “Meu clone” e “Só a ideia, vídeo pronto”), é preciso a HeyGen e, se a voz escolhida for da ElevenLabs, também ela. Na foto pelo Replicate, é preciso o Replicate e o serviço da voz. O custo e o tempo continuam acima do botão. No “Vídeo comigo nas cenas”, o seu Claude também precisa estar conectado (Ajustes › Integrações, “Conectar ao Claude”): ele termina o vídeo se a montagem falhar.',
      'Preencha o que a tela pedir. Nos campos de fala (o que o apresentador fala, a fala nova), em “Só a ideia, vídeo pronto” e em “Como a pessoa deve ficar”, o botão “Escrever” preenche para você na hora. Nos campos que descrevem o vídeo (a ideia do vídeo comigo nas cenas, o que mudar no cenário), “Melhorar prompt” organiza o que você escreveu para o modelo escolhido, sem acrescentar. Se uma fala entre aspas ou um número sair, ou aparecer um que você não escreveu, a linha “Confira” avisa, e “Voltar ao meu texto” desfaz. Embaixo do campo, “IA desta peça” mostra quem escreve (um administrador troca) e, no vídeo comigo nas cenas, quem cria as imagens das cenas (qualquer pessoa troca em Trocar, só para aquele vídeo). “Seguir a voz da marca” vem desligado: vale o tom do seu pedido; ligue para a fala seguir a marca.',
      'Gere. O vídeo aparece em Vídeos enquanto é produzido.',
      'O vídeo comigo nas cenas segue direto dos quadros para as cenas. Para conferir antes, ligue “Revisar os quadros antes das cenas” em Avançado: ele para nos quadros e, com as cenas no Replicate, “O que vai para o modelo” mostra o texto de cada cena antes de você clicar em Aprovar.',
    ],
    erros: [
      '“Para gerar este vídeo, conecte …”: um administrador clica no botão da própria linha e conecta o serviço ali mesmo. Quem é Usuário clica em “Copiar pedido ao administrador” e manda o pedido a ele.',
      '“Nenhum modelo disponível para este caminho agora”: um administrador clica em “Abrir Ajustes › Integrações › Replicate” e confere os modelos. Quem é Usuário pede a um administrador.',
      '“Não deu para conferir a conexão”: clique em “Conferir de novo”. O botão de gerar só volta depois da conferência.',
      'Caminho com apresentador bloqueado: cadastre um em Marca › Apresentadores.',
      '“Em preparação”: esse caminho ainda não está disponível. Escolha outro.',
      '“O … faz cenas de 3 a 15 s: 40 s virou 15 s”: o valor passou do que o modelo faz e foi para o mais perto. Para outra duração, troque o modelo da cena.',
      '“Escreva o que a narração diz, ou marque Sem narração”: com “Com narração” marcado, o Gerar espera a fala. Escreva a fala ou marque “Sem narração”.',
      '“A narração usa a ElevenLabs, que ainda não está conectada”: um administrador clica em “Conectar a ElevenLabs” ali mesmo, e quem é Usuário pede a um administrador; ou clique em “Usar Sem narração”. Com a voz da marca na HeyGen, a conta é a da HeyGen.',
      '“O vídeo vai sair com … s e você pediu … s”: o vídeo parou antes das cenas, sem gerar nenhuma. “Retomar produção” segue com esse tempo; para ficar no tempo pedido, faça o que a mensagem indica (outra duração, outro número de cenas ou outro modelo).',
      'Pediu logo no texto: o vídeo sai sem logo, porque a IA não desenha logo com fidelidade, e a tela avisa acima do campo. Para pôr a da sua marca, com o vídeo pronto, use “Logo no fim” em “O que mudar neste vídeo”.',
      'Cinema Studio não aparece entre os modelos: ele só entra com o Higgsfield conectado. Um administrador cola a chave da API em Ajustes › Integrações, no Higgsfield. Sem ele, as cenas saem pelo Replicate. Nos dois casos, o app monta o vídeo e põe a legenda sozinho, pelo Replicate.',
    ],
    palavras: ['cinema studio', 'higgsfield', 'novo video', 'gerar novo video', 'ideia', 'foto', 'meu video', 'avatar', 'apresentador', 'traduzir', 'legendas', 'cenario', 'clone', 'custo', 'modelo', 'melhorar', 'video de cenas', 'cena a cena', 'sem narracao', 'com narracao', 'video sem voz', 'duracao da cena', 'segundos da cena', 'escrever a cena', 'escrever a fala', 'encurtar a cena', 'voltar a minha ideia', 'sugestao da ia'],
  },

  // ── Inteligência ───────────────────────────────────────────────────────────
  {
    rota: '/radar',
    menu: 'Radar',
    resumo: 'Notícias das suas fontes, com a nota do que está em alta.',
    passos: [
      'As notícias chegam sozinhas a cada 30 minutos. Filtre por status, ordem e fonte, ou busque por palavra.',
      'Clique em “Gerar peça”: a notícia vai para Criar com o tema pronto. Em “Excluir”, a notícia sai da lista e o aviso oferece “Desfazer”.',
      'Na aba Fontes, um administrador adiciona, testa ou remove fontes.',
    ],
    erros: [
      'Lista vazia: não há fonte cadastrada. Um administrador clica em “Adicionar fonte” na aba Fontes.',
      'Fonte com erro: abra a aba Fontes e teste a fonte.',
      '“Não deu para ler o Radar agora”: confira a conexão e clique em “Tentar de novo”.',
    ],
    palavras: ['radar', 'noticias', 'rss', 'fontes', 'pauta', 'tendencia', 'nicho', 'atualizar agora', 'gerar peca', 'adicionar fonte'],
  },
  {
    rota: '/desempenho',
    menu: 'Desempenho',
    resumo: 'O que os números dizem sobre cada uma das suas contas e o que fazer com isso.',
    passos: [
      'Escolha o período no topo: 7, 30 ou 90 dias. “1 ano” aparece quando já há histórico.',
      'Com 2 ou mais contas, a tela mostra uma conta por vez: abre na primeira da lista, e no seletor Conta você escolhe outra (com muitas contas, a lista tem busca). A escolha fica guardada neste navegador.',
      'Leia as conclusões de cada bloco: funil, publicação, formato, melhor post, constância e crescimento.',
      'No LinkedIn pessoal, as impressões e as interações são do perfil inteiro, com as publicações feitas por aqui ou não. Os cards por publicação (formato, melhor post, horário e constância) também usam todas as publicações da conta que a rede informa, e aparecem a partir de uma publicação medida. O card Impressões mostra as impressões de cada dia do perfil, com o maior dia marcado; passe o mouse num dia para ver as interações dele. Em “1 ano”, os números do perfil do LinkedIn cobrem os 90 dias mais recentes.',
      'No LinkedIn pessoal, o LinkedIn só informa ao app os posts feitos por aqui. Para os cards usarem todos os posts do perfil, um administrador clica em “Ler meus posts” e confirma: a confirmação mostra o perfil que vai ser lido (o da conta conectada) e, antes de ler, o custo no saldo do Treg AI (cerca de US$ 0,01, no máximo US$ 0,08). Os posts lidos entram nos cards e na lista com curtidas, comentários e compartilhamentos; como o LinkedIn não informa o alcance de cada post, o melhor post e o formato passam a comparar por interações. A tela mostra “Lido em” com a data e a hora; para trazer os posts novos, “Ler de novo”. Quem não é administrador vê os posts lidos.',
      'Para ver post a post, clique em “Ver todas as publicações” e abra um post.',
      'Para comparar com o mercado, um administrador clica em “Adicionar concorrentes”. Adicionar, remover e “Atualizar” são só de administrador; os outros veem a lista. “Atualizar”, no card do Mercado, lê os perfis de novo depois de mostrar quantos são, o custo e a data da última leitura.',
    ],
    erros: [
      'Tela sem números: as redes não estão conectadas. Um administrador clica em “Conectar redes sociais”.',
      '“Adicione a conta”: as redes estão ligadas, mas nenhuma conta foi autorizada. Um administrador clica em “Adicionar conta” e autoriza em Contas.',
      'Card só com a pergunta, sem número: falta o dado que aquele card usa, e o pé dele diz qual. Formato, melhor post e horário vêm das publicações com alcance medido (post recém-publicado leva até 2 dias para ter alcance); quando publicar é o próximo passo, o card mostra “Criar uma publicação”. Crescimento, funil, publicação e constância usam a contagem de seguidores, que segue com o app aberto: se ela começou há pouco, o card diz “A contagem de seguidores começou em” e a data.',
      'Crescimento com “Nenhuma contagem de seguidores”: o app ficou fechado o período todo. O card diz a data da última contagem, e o número de Seguidores no topo mostra o último total com essa data. Com o app aberto, a contagem volta sozinha.',
      'Funil ou Publicação com “ainda cedo para afirmar”: a contagem de seguidores no período cobre menos de 14 dias (no período de 7 dias, menos de 7). O funil mostra os seguidores novos e desde quando; a Publicação mostra a média de seguidores novos por dia com post e sem post. “De cada 100 que interagem” e “Dia com post traz” aparecem quando a contagem cobre esses dias.',
      'Funil com uma linha no lugar da barra “Seguiram”: a contagem de seguidores não cobre o período inteiro, então a linha diz os seguidores novos e desde quando (ou entre quais datas) eles foram contados, sem comparar com o alcance do período todo.',
      '“Publique e volte aqui em até 2 dias”: nenhuma publicação teve alcance (no LinkedIn pessoal, impressões) no período. Publique, e os números aparecem quando a rede contar; um card só leva esse passo.',
      '“O LinkedIn não informa o histórico de seguidores”: no LinkedIn pessoal, a contagem de seguidores começa na primeira leitura do app e segue sozinha com o app aberto. A variação aparece 3 dias depois; no funil, impressões e interações aparecem já, e os seguidores novos aparecem a partir da segunda leitura (“Seguidores novos: aparece na próxima contagem” até lá).',
      '“Para ver os números do perfil inteiro, o LinkedIn precisa ser reconectado”: a conexão ainda não tem a permissão das métricas do perfil. Um administrador clica em “Reconectar o LinkedIn” e autoriza de novo. Na volta, aparece “Conferindo os números do perfil…” (leva até um minuto, e dá para continuar usando a tela); quando os números chegam, “LinkedIn reconectado”. Até lá, alcance e interações são só das publicações feitas por aqui.',
      '“O LinkedIn foi autorizado, mas a permissão dos números do perfil ainda não chegou”: clique em “Conferir de novo” em alguns minutos; se continuar, desconecte a conta em Contas e adicione de novo.',
      '“O LinkedIn foi autorizado, mas os números do perfil não responderam agora”: o Zernio não respondeu a tempo. Clique em “Conferir de novo” em alguns minutos: ele só relê os números, sem autorizar de novo.',
      '“Esta conta não informa os números do perfil inteiro”, ao reconectar o LinkedIn: a conta não é um perfil pessoal. A reconexão deu certo, e a tela segue com as publicações feitas por aqui.',
      '“A conta do Zernio não libera os números do perfil inteiro do LinkedIn”: um administrador confere o plano e a forma de pagamento no Zernio (as métricas, Analytics, precisam estar incluídas) e volta ao Desempenho. Até lá, alcance e interações são só das publicações feitas por aqui.',
      'Sem comparação com concorrentes: falta o Treg AI. Um administrador clica em “Conectar Treg AI”.',
      '“Conecte o Treg AI para ler”, no bloco dos posts do LinkedIn: a leitura de todos os posts do perfil usa o Treg AI. Um administrador clica em “Conectar Treg AI” ali mesmo e depois em “Ler meus posts”.',
      '“Endereço do seu perfil no LinkedIn”, na confirmação: o app não achou o perfil na conta conectada. Cole o endereço do seu perfil, que começa com linkedin.com/in/, e confirme; nas próximas leituras ele não pergunta de novo.',
      '“Esse endereço não é de um perfil pessoal do LinkedIn”: cole o endereço do seu perfil, que começa com linkedin.com/in/ (página de empresa não serve aqui; ela já informa todos os posts).',
      '“Não encontramos posts públicos neste perfil”: a confirmação mostra o campo do endereço; confira o perfil e tente de novo. A leitura anterior continua na tela.',
      '“Os números são de 15:04; atualiza de novo em 8 min”: a tela leu as redes muitas vezes em pouco tempo. Os números que estavam na tela ficam, e ela lê de novo sozinha na hora indicada.',
      '“Sua conta do Treg AI está sem saldo”: recarregue no Treg e clique em “Ler meus posts” de novo.',
      '“A leitura parou antes do fim”: o LinkedIn não respondeu a tempo numa das páginas. Os posts que vieram já estão nos cards; clique em “Ler de novo” para completar.',
    ],
    palavras: ['desempenho', 'metricas', 'numeros', 'alcance', 'views', 'seguidores', 'engajamento', 'interacoes', 'periodo', 'concorrentes', 'mercado', 'treg', 'resultado', 'adicione a conta', 'bi', 'impressoes', 'perfil inteiro', 'linkedin pessoal', 'reconectar o linkedin', 'plano do zernio', 'pagamento', 'conferir de novo', 'conferindo', 'nao responderam', 'linkedin reconectado', 'historico de seguidores', 'impressoes por dia', 'ler meus posts', 'ler de novo', 'posts do linkedin', 'todos os posts', 'por interacoes', 'contagem de seguidores', 'ainda cedo', 'funil', 'conversao', 'nenhuma contagem', 'seguiram', 'publique e volte'],
  },

  // ── Recursos ───────────────────────────────────────────────────────────────
  {
    rota: '/marca',
    menu: 'Marca',
    resumo: 'Quem aparece e quem narra nos seus vídeos.',
    passos: [
      'Abra uma área: Apresentadores ou Vozes. Onde você publica fica em Contas.',
      'O app não usa uma marca fixa nem um acervo: cada peça sai do seu pedido e, se você escolher, de um modelo salvo. Os fatos e números que entram na peça vêm do pedido.',
    ],
    erros: [],
    palavras: ['marca', 'recursos', 'contexto', 'acervo', 'apresentadores', 'vozes', 'persona', 'bandeira', 'regras', 'identidade visual'],
  },
  {
    rota: '/marca/avatares',
    menu: 'Marca',
    caminho: 'Marca › Apresentadores',
    resumo: 'Quem aparece e fala nos seus vídeos. Cadastre uma vez e escolha na hora de gerar.',
    passos: [
      'Clique em “Criar avatar” e escolha a origem: Da minha foto, Do meu vídeo (clone) ou De uma descrição.',
      'Clone: envie um vídeo MP4 de 15 s a 10 min (o ideal é 2 min), só você falando para a câmera. Depois abra o link de autorização, grave a autorização e espere a HeyGen treinar o clone. O clone só aparece em Apresentadores e na escolha do apresentador depois da autorização; até lá, um administrador pega o link na lista “esperam a autorização”, abaixo dos apresentadores.',
      'Na hora de gerar o vídeo, escolha o apresentador.',
      'Falta uma conexão? No lugar do botão aparece “Conectar …”: o Replicate gera o retrato e a amostra da voz; a HeyGen cria o avatar. Sem o Replicate, “Cadastrar” salva o apresentador e o retrato fica para depois. Chave da HeyGen recusada: um administrador clica em “Trocar a chave da HeyGen”. Quem não é administrador copia um pedido pronto para mandar a ele.',
    ],
    erros: [
      'Vídeo sem ninguém falando: não há apresentador autorizado. Um administrador clica em “Criar avatar” ou, se o clone espera a autorização, clica em “Pegar o link”, abaixo dos apresentadores.',
      'Clone recusado por limite do plano: a conta da HeyGen já tem todos os clones de vídeo que o plano permite. Apague na HeyGen um avatar de vídeo que você não usa mais, ou suba de plano, e envie o vídeo de novo.',
    ],
    palavras: ['apresentador', 'apresentadores', 'avatar', 'avatares', 'rosto', 'foto', 'clone', 'pessoa'],
  },
  {
    rota: '/marca/vozes',
    menu: 'Marca',
    caminho: 'Marca › Vozes',
    resumo: 'Quem narra os vídeos.',
    passos: [
      'Clique em “Criar voz” e escolha de onde ela vem: Da minha voz, De uma descrição ou Da biblioteca.',
      'Para usar a sua voz, grave lendo o roteiro da tela. O áudio é conferido antes de criar.',
    ],
    erros: [
      'Falta uma conexão? A voz sai pela ElevenLabs ou pela HeyGen: basta uma. No lugar dos caminhos aparece “Conectar a ElevenLabs” e “Conectar a HeyGen”, e a janela abre ali mesmo. Quem não é administrador copia um pedido pronto para mandar a ele.',
      '“Não deu para conferir as vozes”: clique em “Conferir de novo”.',
    ],
    palavras: ['voz', 'vozes', 'narracao', 'narrador', 'gravar', 'elevenlabs', 'heygen'],
  },

  {
    rota: '/contas',
    menu: 'Contas',
    resumo: 'Onde as peças saem e de onde vêm os números do Desempenho.',
    passos: [
      'Clique em “Adicionar conta”, escolha a rede (Instagram, LinkedIn ou TikTok) e autorize. Para outro Instagram, troque de perfil no Instagram antes de autorizar.',
      'Na linha da conta, marque o que ela publica: no Instagram, post, carrossel, reel ou stories; no LinkedIn, post e carrossel (o carrossel sai lá como documento PDF, uma página por slide). LinkedIn e TikTok recebem os vídeos prontos de Vídeos sem marcar nada (“Vídeo”). Salva no clique. Esses formatos aparecem primeiro no Criar (“Você publica aqui”) e são o que sai quando você não marca formato; sem conta, sai um carrossel.',
      'No menu ⋯ da conta: “Ver no Desempenho” ou “Desconectar”. Desconectar cancela os agendamentos dela; o que já saiu continua na rede.',
      'A partir da 3ª conta, o Zernio cobra por conta.',
    ],
    erros: [
      '“Reconectar” na conta: a permissão venceu. Um administrador clica em Reconectar e autoriza de novo; quando a conta volta, aparece “@conta reconectada”.',
      '“@conta voltou, mas ainda pede reconexão”: o Zernio ainda marca a conta sem acesso. Clique em “Tentar de novo”; se continuar, desconecte a conta e adicione de novo.',
      '“Fora do plano do Zernio”: a conta passou do limite do plano. Aumente o plano no Zernio ou desconecte outra.',
      '“Rede fora do app: só as peças antigas saem nela”: o app publica no Instagram, no LinkedIn e no TikTok. A conta antiga de outra rede fica na lista para publicar as peças que já eram dela e para você desconectar.',
      '“Você autorizou @conta de novo”: a conta que voltou já estava conectada, e nenhuma linha nova aparece. Para conectar outra, troque de perfil no Instagram (ou de conta na rede) e clique em “Tentar de novo”.',
      '“A conta nova não chegou”: nada novo chegou ao Zernio. Se autorizou a mesma conta, troque de perfil no Instagram e clique em “Tentar de novo”. Se a autorização foi para outra conta do Zernio, confira a chave em Ajustes › Integrações.',
    ],
    palavras: ['contas', 'conta', 'redes', 'instagram', 'tiktok', 'linkedin', 'conectar', 'adicionar conta', 'outro instagram', 'varias contas', 'desconectar', 'reconectar', 'reconectada', 'pede reconexao', 'formatos', 'o que publica', 'zernio', 'limite', 'plano', 'canais', 'canal', 'voce publica aqui', 'padrao'],
  },

  // ── Administração ──────────────────────────────────────────────────────────
  {
    rota: '/config',
    menu: 'Ajustes',
    admin: true,
    resumo: 'Convide pessoas, escolha os modelos de IA e conecte as integrações.',
    passos: [
      'Usuários: clique em Convidar, informe o e-mail e o papel, Administrador ou Usuário. A pessoa recebe um e-mail com o link (ele chega como redefinição de senha), clica, cria a senha e já entra.',
      'IA: em “Quem faz cada etapa”, clique numa etapa para trocar o provedor ou o modelo. Em “Suas chaves de IA”, cole a chave de cada serviço.',
      'Integrações: cole a chave do Zernio (as contas ficam em Contas), conecte vídeo e voz e o seu Claude em “Conectar ao Claude”. O Higgsfield conecta pela chave da API, como os outros.',
      'Quando uma tela pede várias conexões, o botão “Abrir Ajustes › Integrações” abre esta página numa aba nova com o quadro “Conecte o essencial”: os passos e um botão para cada serviço que aquela tela pediu. Quando tudo está ligado, o quadro some.',
      'Não sabe onde pegar a chave? Na OpenAI, no Claude, no Zernio, no Treg, no Higgsfield, na ElevenLabs, na HeyGen e no Replicate, ao abrir o cartão dele em Integrações ainda sem chave, um vídeo curto abre sozinho com o caminho no site dele até colar a chave no app. Para ver de novo, clique em “Ver como pegar a chave”. É a mesma janela no passo Conexões dos Primeiros passos. Para o conector do Claude, “Ver como conectar”, ao lado de “Conectar ao Claude”, mostra os 2 passos: conectar o conector e liberar o endereço nos Sites permitidos do Claude.',
      'Para parar de usar um serviço, abra a integração conectada, clique em “Desconectar” e confirme. A chave é apagada e o que dependia dela para de funcionar até conectar de novo.',
      'O app monta os vídeos de cenas e põe a legenda sozinho, pelo Replicate: basta ele estar conectado em Integrações. O seu Claude só monta quando o Replicate falha; para isso, siga “Montar vídeos no seu computador”, no fim de Integrações.',
      'Automação: gatilhos que geram peças todo dia para você revisar.',
      'Instância: dados desta instalação e a demonstração.',
    ],
    erros: [
      'Convidado não recebeu o e-mail: ele chega como redefinição de senha. Confira o endereço e a caixa de spam, e convide de novo.',
      'Convidado não consegue entrar: ele cria a senha pelo link do e-mail. Se o link venceu ou ele fechou a tela antes de salvar, convide de novo; se esqueceu a senha, ele usa “Esqueci minha senha”.',
      'Chave recusada: confira o formato indicado no campo e se a chave foi copiada inteira.',
      '“Chave expirada” ou “Chave recusada” na OpenAI ou no Claude · chave de API, no lugar de “Conectado”: a chave salva venceu ou o provedor deixou de aceitar. A geração com essa IA diz o mesmo (“A sua chave da OpenAI expirou…”), e o cartão “IA desta peça” mostra “Trocar a chave”. Um administrador cria uma chave nova no painel do provedor, clica em “Trocar a chave” e cola; o estado volta para “Conectado”. Ou escolhe outra IA em “Quem faz cada etapa”.',
      '“A sua chave não tem acesso ao modelo …”: a chave vale, mas a conta do provedor não libera aquele modelo. Escolha outro modelo em Ajustes › IA ou libere o modelo no painel do provedor.',
      'Vídeo parado há mais de 15 minutos: clique em “Tentar agora” no aviso do Início ou no card do vídeo. Se continuar parado, abra Vídeos para ver em que etapa ele está.',
      '“Authorization with the MCP server failed” no Claude ao conectar: quase sempre é outra conta do Claude aberta no navegador. Clique em “Conectar ao Claude”, depois em “Copiar link para janela anônima”, abra uma janela anônima, cole o link, entre no app com a conta de administrador e siga os passos com a conta certa do Claude.',
      '“Este conector é de outra instância” ao conectar: remova o conector no seu Claude (Plugins › ⋯ › Remover) e conecte de novo daqui, pelo “Conectar ao Claude”.',
      'Vídeo de cenas esperando o seu Claude montar: o cartão do vídeo diz por que o app não montou sozinho. Se faltar o Replicate, conecte em Ajustes › Integrações e o vídeo continua sozinho. Se a montagem falhou, abra o Claude no seu computador.',
    ],
    palavras: ['ajustes', 'configuracao', 'usuarios', 'convidar', 'papel', 'administrador', 'ia', 'modelo', 'provedor', 'chave', 'integracoes', 'zernio', 'higgsfield', 'elevenlabs', 'replicate', 'heygen', 'apify', 'claude', 'conector', 'instancia', 'demonstracao', 'montar', 'montagem', 'ffmpeg', 'claude code', 'testar meu computador', 'desconectar', 'convite', 'convidado', 'senha', 'conectar ao claude', 'video parado', 'tentar agora', 'chave expirada', 'chave recusada', 'trocar a chave', 'expirou', 'openai', 'gpt', 'acesso ao modelo'],
  },
  {
    rota: '/automacao',
    menu: 'Ajustes',
    caminho: 'Ajustes › Automação',
    admin: true,
    resumo: 'Gatilhos que geram peças todo dia e as deixam em “Em revisão”. Nada vai ao ar sem você.',
    passos: [
      'Clique em “Novo gatilho”: nome, formato, peças por dia (1 a 20) e a fonte do tema: Notícia do Radar ou Tema fixo. Gatilho antigo de “Case do Contexto” segue com um tema geral.',
      'O gatilho roda a cada hora até bater a cota do dia. Para gerar já, clique em “Rodar agora”.',
      'Em “Últimos disparos”, veja o que rodou.',
    ],
    erros: ['Gatilho não gerou nada: confira se ele está Ligado e leia o motivo em “Últimos disparos”.'],
    palavras: ['automacao', 'gatilho', 'todo dia', 'automatico', 'rotina', 'rodar agora', 'cota', 'piloto automatico'],
  },
];

/**
 * O endereço que a conta do Claude da pessoa precisa liberar no acesso à rede para
 * baixar e devolver vídeos: o domínio do Supabase da instância (cada cliente tem o
 * seu). O texto da Ajuda leva a marca abaixo; quem mostra troca pelo domínio com
 * `comDominio` (a página pelo VITE_SUPABASE_URL, o assistente pelo SUPABASE_URL).
 */
export const MARCA_DO_DOMINIO = '{dominio_da_instancia}';

/** A frase, a mesma na tela de Integrações, na Ajuda e no aviso do conector. */
export const FRASE_DO_ACESSO_A_REDE =
  'Para o seu Claude editar peças e vídeos, libere este endereço nos Sites permitidos do seu Claude:';

/**
 * Onde a pessoa libera o endereço na conta do Claude, com os rótulos da tela em
 * português (catálogo pt-BR do claude.ai e captura da tela, 22/11/2026). Os mesmos
 * passos aparecem um por linha no passo 2 do "Conectar ao Claude"
 * (src/lib/conexao-do-claude.ts, CAMINHO_DOS_SITES_PERMITIDOS).
 */
export const ONDE_FICA_O_ACESSO_A_REDE =
  'no Claude, em Configurações › Recursos: em “Criar e editar arquivos”, ligue “Usar a internet ao criar arquivos”; em “Sites permitidos”, clique em Gerenciar; em “Adicionar um site”, cole o endereço e clique em Adicionar (na conta de equipe, quem é dono da conta faz isso em Configurações da organização)';

/** "https://abc.supabase.co/..." → "abc.supabase.co"; null sem endereço válido. */
export function dominioDe(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).host || null;
  } catch {
    return null;
  }
}

/** O texto com o domínio da instância no lugar da marca (sem domínio: "o endereço da sua instância"). */
export function comDominio(texto: string, url: string | null | undefined): string {
  return texto.split(MARCA_DO_DOMINIO).join(dominioDe(url) ?? 'o endereço da sua instância');
}

/** Perguntas que atravessam as telas. A página mostra em "Dúvidas comuns". */
export const DUVIDAS: Duvida[] = [
  {
    pergunta: 'Alguma coisa é publicada sem mim?',
    resposta: 'Não. Tudo o que é gerado, inclusive pela Automação e pelo seu Claude, chega em “Em revisão” na Biblioteca. Aprovar e publicar só acontecem aqui.',
    palavras: ['publicar sozinho', 'automatico', 'sem mim', 'aprovar', 'seguranca'],
  },
  {
    pergunta: 'O que só um administrador faz?',
    resposta: 'Ajustes, chaves e integrações, convidar pessoas, editar a Marca, marcar o que cada conta publica, adicionar fontes no Radar e concorrentes, pedir ao Claude, aprovar, agendar, publicar e excluir peças e vídeos. Gerar conteúdo e gerar e editar vídeos é para todos. Quem é Usuário vê “Peça a um administrador” no lugar do botão.',
    palavras: ['administrador', 'admin', 'permissao', 'acesso', 'usuario', 'papel'],
  },
  {
    pergunta: 'Quanto estou gastando?',
    resposta: 'No Início, Custos mostra o gasto do mês em vídeo e o teto (só administradores). A IA inclusa usa os créditos de IA do Lovable da instância. A cobrança final é a de cada provedor, na sua conta.',
    palavras: ['custo', 'custos', 'gasto', 'preco', 'credito', 'creditos', 'teto', 'cobranca'],
  },
  {
    pergunta: 'Posso usar a minha assinatura do Claude?',
    resposta: 'Sim. Um administrador abre Ajustes › Integrações e clica em “Conectar ao Claude” e, no aviso, em “Abrir no Claude”: o endereço já vai copiado. No Claude, em Plugins, clique em Adicionar › Adicionar conector personalizado, cole o endereço e clique em Adicionar. Clique em Conectar e, aqui no app, em Autorizar. Já tinha o conector? Em Plugins, ache-o em Seus plugins e clique em Reconectar. Para o Claude abrir os arquivos do app, em Configurações › Recursos › Sites permitidos, clique em Gerenciar, adicione o endereço do passo 2 e clique em “Já adicionei o endereço”. Ele cria peças; aprovar e publicar continuam só aqui. No Criar, o pedido fica na fila até você abrir o seu Claude, pelo botão “Abrir no Claude”. Em Vídeos, “Copiar pedido” copia o que mudar com o código do vídeo; cole no seu Claude e a versão editada volta para cá.',
    palavras: ['claude', 'assinatura', 'conector', 'mcp', 'conectar ao claude', 'conectar o claude', 'codigo do video'],
  },
  {
    pergunta: 'Como desconecto ou conecto de novo o meu Claude?',
    resposta: 'Remover o conector só no Claude não desliga o app. Para desligar, um administrador abre Ajustes › Integrações, clica em “Desconectar o Claude” no “Conectar ao Claude” e confirma: o Claude conectado a este app para de criar e editar peças e vídeos, para todo o time. Para voltar, clique em “Conectar ao Claude” (ou em “Ver o endereço do conector”, se ainda estiver conectado): o endereço aparece com o botão Copiar. Se o conector ainda está no seu Claude, em Plugins, ache-o em Seus plugins e clique em Reconectar; se você o removeu, em Plugins clique em Adicionar › Adicionar conector personalizado e cole o endereço. O passo 2 continua feito.',
    palavras: ['claude', 'conector', 'desconectar', 'desconectado', 'desligar', 'reconectar', 'conectar de novo', 'removi', 'remover', 'apaguei', 'excluir conector', 'endereco do conector'],
  },
  {
    pergunta: 'O Claude mostrou erro ao conectar.',
    resposta: 'O Claude conecta na conta que está aberta no navegador; com outra conta aberta, ele mostra “Authorization with the MCP server failed”. Clique em “Conectar ao Claude” e em “Copiar link para janela anônima”, abra uma janela anônima (⌘⇧N no Mac, Ctrl+Shift+N no Windows), cole o link, entre no app com a conta de administrador e siga os passos com a conta certa do Claude. Antes de clicar em Conectar no Claude, confira o nome da conta no canto de baixo. No app, entre com a conta de administrador: a tela de autorizar mostra com qual conta você está e tem “Entrar com outra conta”. Se o app mostrar “Este conector é de outra instância”, remova o conector no seu Claude (Plugins › ⋯ › Remover) e conecte de novo daqui; se mostrar que o pedido venceu ou chegou incompleto, comece de novo no Claude, em Plugins.',
    palavras: ['claude', 'erro', 'erro ao conectar', 'authorization', 'failed', 'falhou', 'nao conecta', 'conta errada', 'outra conta', 'janela anonima', 'login expirado', 'reconectar', 'outra instancia', 'pedido venceu', 'autorizar'],
  },
  {
    pergunta: 'O meu Claude não consegue baixar ou devolver o vídeo.',
    resposta: `${FRASE_DO_ACESSO_A_REDE} ${MARCA_DO_DOMINIO}, ${ONDE_FICA_O_ACESSO_A_REDE}. Sem isso, o Claude abre o pedido, mas não baixa o vídeo nem devolve a versão nova; o endereço também está no passo 2 do “Conectar ao Claude”, com o botão Copiar.`,
    palavras: ['claude', 'baixar', 'download', 'devolver', 'enviar', 'rede', 'acesso a rede', 'endereco', 'dominio', 'liberar', 'bloqueado', 'bloqueio', 'editar video', 'versao nova'],
  },
  {
    pergunta: 'Por onde eu começo?',
    resposta: 'Pelos “Primeiros passos” do Início, em 3 passos: Conexões, Criar e Publicar. Nada é obrigatório nas Conexões; para publicar, conecte o Zernio e uma conta.',
    palavras: ['comecar', 'comeco', 'primeiros passos', 'onboarding', 'configurar', 'passos', 'instagram', 'ler a marca'],
  },
  {
    pergunta: 'Fui convidado. Como entro?',
    resposta: 'Abra o e-mail que chegou para você (ele vem como redefinição de senha), clique no link e crie a sua senha na tela que abre. Você já entra em seguida. Das próximas vezes, use o seu e-mail e essa senha.',
    palavras: ['convite', 'convidado', 'convidada', 'criar senha', 'redefinir senha', 'primeiro acesso', 'entrar'],
  },
  {
    pergunta: 'Como desconecto uma integração?',
    resposta: 'Um administrador abre Ajustes › Integrações, clica na integração conectada, depois em “Desconectar”, e confirma. A chave é apagada; para voltar a usar, conecte de novo.',
    palavras: ['desconectar', 'remover chave', 'apagar chave', 'integracao', 'parar de usar'],
  },
  {
    pergunta: 'Onde ficam os avisos?',
    resposta: 'No sino, ao lado do seu e-mail no fim do menu lateral. No celular, no topo da tela.',
    palavras: ['avisos', 'notificacoes', 'sino', 'alerta'],
  },
  {
    pergunta: 'Esqueci a senha.',
    resposta: 'Na tela de entrada, clique em “Esqueci minha senha” e siga o link que chega no seu e-mail.',
    palavras: ['senha', 'esqueci', 'login', 'entrar', 'acesso'],
  },
];

// ── Busca por palavras-chave ─────────────────────────────────────────────────

function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s/-]/g, ' ');
}

const STOPWORDS = new Set([
  'a', 'o', 'e', 'de', 'do', 'da', 'em', 'um', 'uma', 'para', 'por', 'que', 'como', 'onde', 'qual',
  'com', 'sem', 'meu', 'minha', 'me', 'eu', 'na', 'no', 'os', 'as', 'se', 'ou', 'ja', 'nao', 'esta',
  'este', 'isso', 'aqui', 'faco', 'fazer', 'posso', 'quero', 'preciso', 'ta', 'ate', 'mais',
]);

function tokens(texto: string): string[] {
  return normalizar(texto)
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/** Pontua `chaves` (peso 3) e `corpo` (peso 1) contra os termos; devolve os `limite` melhores. */
function ranquear<T>(itens: T[], pergunta: string, limite: number, campos: (item: T) => { chaves: string; corpo: string }): T[] {
  const termos = tokens(pergunta);
  if (termos.length === 0) return [];
  return itens
    .map((item) => {
      const { chaves, corpo } = campos(item);
      const k = normalizar(chaves);
      const c = normalizar(corpo);
      let pontos = 0;
      for (const t of termos) {
        if (k.includes(t)) pontos += 3;
        else if (c.includes(t)) pontos += 1;
      }
      return { item, pontos };
    })
    .filter((p) => p.pontos > 0)
    .sort((a, b) => b.pontos - a.pontos)
    .slice(0, limite)
    .map((p) => p.item);
}

/** Entradas de ajuda mais relevantes para a pergunta (0 a `limite`). */
export function buscarAjuda(pergunta: string, limite = 3): HelpEntry[] {
  return ranquear(HELP, pergunta, limite, (h) => ({
    chaves: [h.menu, h.caminho ?? '', ...h.palavras].join(' '),
    corpo: [h.resumo, ...h.passos, ...h.erros].join(' '),
  }));
}

/** Dúvidas comuns mais relevantes para a pergunta (0 a `limite`). */
export function buscarDuvidas(pergunta: string, limite = 2): Duvida[] {
  return ranquear(DUVIDAS, pergunta, limite, (d) => ({
    chaves: [d.pergunta, ...d.palavras].join(' '),
    corpo: d.resposta,
  }));
}

/** Mapa compacto do app para o prompt de sistema: rota — menu — resumo. */
export function mapaDoApp(): string {
  return HELP.map((h) => `${h.rota} — ${h.caminho ?? h.menu}${h.admin ? ' (só admin)' : ''}: ${h.resumo}`).join('\n');
}

/** Rotas que o assistente pode mandar o usuário visitar. */
export const ROTAS_NAVEGAVEIS = HELP.map((h) => h.rota);

/** Rotas que só administradores abrem. */
export const ROTAS_SO_ADMIN = HELP.filter((h) => h.admin).map((h) => h.rota);
