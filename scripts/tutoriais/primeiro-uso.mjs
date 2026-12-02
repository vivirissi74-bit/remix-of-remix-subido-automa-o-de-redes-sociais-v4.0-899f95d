// Dados dos vídeos de primeiro uso (roteiro L3 da sessão de primeiro uso,
// 20/11/2026): só legenda e trilha, tudo em português, sem número de preço e
// sem nome de modelo de IA. Os passos são as legendas, com os rótulos da tela
// entre colchetes (a legenda mostra o rótulo destacado, sem os colchetes); a
// fonte da tela é src/lib/primeiro-uso-roteiros.ts (branch claude/primeiro-uso).
// Os rótulos das telas simuladas são os da tela real (claude/lote-10 + L0).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const icones = readFileSync(join(raiz, "src", "components", "brand-icon.tsx"), "utf8");
const instagram = icones.match(
  /\n  instagram: \{\s*viewBox: "([^"]+)",\s*color: "[^"]+",\s*d: "([^"]+)"/,
);
if (!instagram) throw new Error("logo do Instagram não achado em brand-icon.tsx");
const claude = icones.match(
  /\n  claude: \{\s*viewBox: "([^"]+)",\s*color: "([^"]+)",\s*d: "([^"]+)"/,
);
if (!claude) throw new Error("logo do Claude não achado em brand-icon.tsx");

const comum = {
  sobrancelha: "Automação de Redes Sociais",
  instagram: { viewBox: instagram[1], d: instagram[2] },
  menu: [
    { grupo: "Produção", itens: ["Início", "Criar", "Biblioteca", "Vídeos"] },
    { grupo: "Inteligência", itens: ["Radar", "Desempenho"] },
    { grupo: "Identidade", itens: ["Marca", "Contas"] },
    { grupo: "Conta", itens: ["Ajuda"] },
    { grupo: "Administração", itens: ["Ajustes"] },
  ],
};

export const MODELO_DE_REFERENCIA = {
  ...comum,
  id: "modelo-de-referencia",
  tituloGancho: "Modelos e links de post",
  linhaGancho: "Transforme um post que funciona num modelo seu",
  tituloFim: "Pronto: o post virou um modelo seu",
  linhaFim: "Próximo: cole o link de um post no Criar.",
  // início de cada passo no vídeo (segundos); o último termina em FIM
  inicios: [2.4, 7.2, 12.0, 16.2, 22.2, 27.0, 31.8, 36.6, 42.6],
  passos: [
    "Viu um post que funciona? Copie o link dele",
    "No [Criar], cole o link no campo do tema",
    "Só quer o assunto? [Usar só como assunto]",
    "Quer o formato? [Criar um modelo a partir deste link]",
    "Leva de 1 a 3 minutos. Pode sair da tela",
    "O modelo fica em [Biblioteca › Modelos]",
    "Em Modelos, clique em [Criar com este modelo]",
    "Escreva o seu tema e clique em [Gerar]",
    "A peça sai no formato do modelo, com o seu conteúdo",
  ],
  post: {
    perfil: "perfil.exemplo",
    slide: "Como planejar a semana de conteúdo",
    copiar: "Copiar link",
    copiado: "Link copiado",
  },
  link: "instagram.com/p/CxYpLrQaKeh",
  tema: "Como organizar a rotina de gravação",
  slidesNovos: [
    "Como organizar a rotina de gravação",
    "Separe um dia só para gravar",
    "Deixe o roteiro pronto antes",
    "Salve tudo numa pasta só",
  ],
};

export const VIDEO_COM_IA = {
  ...comum,
  id: "video-com-ia",
  tituloGancho: "Criar um vídeo com IA",
  linhaGancho: "Da ideia ao vídeo, uma cena de cada vez",
  tituloFim: "Pronto: o vídeo sai cena a cena",
  linhaFim: "Próximo: crie o seu primeiro vídeo.",
  inicios: [2.4, 7.2, 12.0, 18.0, 23.4, 27.6, 33.0, 37.8, 43.8],
  passos: [
    "Em [Vídeos], clique em [Gerar novo vídeo]",
    "Escolha [Só a ideia] e [Vídeo de cenas] e clique em [Continuar]",
    "Tem um vídeo de exemplo? [Pôr uma referência] e cole o link",
    "Conte o que acontece na cena, ou clique em [Escrever a cena]",
    "Marque [Sem narração] e escolha a duração",
    "Clique em [Gerar cena 1] e confirme o custo",
    "Cada cena leva alguns minutos. Pode sair da tela",
    "Pronta? [Adicionar cena] para a próxima. Arraste para trocar a ordem",
    "No fim, baixe ou publique o vídeo",
  ],
  link: "instagram.com/reel/CaLmTqWbZuk",
  cena: "Uma xícara de café na mesa, com a luz da manhã entrando pela janela",
};

// Editar uma peça com o Claude (22/11/2026): a página da peça usa os textos do
// protótipo aprovado (docs/prototipos/editar-peca-claude.html); o claude.ai é
// redesenhado de forma simplificada, em português, como no vídeo do conector.
// Mais curto que os outros: a tela final entra em `fim` e o vídeo tem `duracao`.
// A tela usa os mesmos passos e tempos em ROTEIRO_EDITAR_PECA
// (src/lib/primeiro-uso-roteiros.ts).
const COD = "P-3F9A";
export const EDITAR_PECA = {
  ...comum,
  id: "editar-peca-claude",
  tituloGancho: "Edite uma peça com o seu Claude",
  linhaGancho: "Troque fotos, mude textos ou adicione movimento",
  tituloFim: "Pronto: a versão nova está na peça",
  linhaFim: "A original nunca muda. Próximo: confira os slides e aprove.",
  logo: { viewBox: claude[1], color: claude[2], d: claude[3] },
  cod: COD,
  peca: {
    voltar: "Biblioteca",
    eyebrow: "Biblioteca",
    titulo: "Carrossel",
    status: "Rascunho",
    meta: ["4 slides", "gerada em 22/11/2026 10:12"],
    ajustar: "Ajustar",
    aprovar: "Aprovar carrossel",
    exportar: "Exportar (ZIP)",
    faixaAntes: "Peça ao seu Claude:",
    faixaForte: `edite a peça ${COD}`,
    faixaDepois: "e troque as imagens ou adicione movimento.",
    copiado: "Copiado",
    previa: "Pré-visualização",
    legenda: "Qual destes você comete? Conta nos comentários.",
    revisao: "Antes de aprovar",
    revisaoItens: [
      "Texto dentro das regras da marca",
      "Fotos que a marca pode publicar",
      "Legenda até 2.200 caracteres",
    ],
    burstTitulo: "Versão 3 com movimento pronta",
    burstTexto:
      "A capa agora é um vídeo curto e o slide 2 tem foto nova. Próximo: assista e aprove.",
    mudou: "Mudou",
    video: "Vídeo",
    versoesTitulo: "Versões da peça",
    versoesSub:
      "Toque numa versão para ver. A versão em uso é a que você exporta, aprova e publica.",
    emUso: "Em uso",
    vendoTag: "Vendo",
    desfazer: "Desfazer esta edição",
    desfazerDica: "Volta à versão 2. A edição do Claude fica na lista.",
    vendo: "Você está vendo a versão 1. A versão em uso continua a 3.",
    usar: "Usar a versão 1",
    voltarUso: "Voltar à versão em uso",
    vendoNota: "Usar não gera nada de novo e não custa nada. A outra versão fica na lista.",
  },
  slides: [
    {
      bg: "linear-gradient(160deg,#3b5875,#1d2a3a,#4f7193)",
      h: "3 erros que travam o seu Instagram",
      p: "E como sair deles esta semana",
    },
    {
      bg: "linear-gradient(160deg,#7b6a58,#3a3027,#8f7d6a)",
      bgNovo: "linear-gradient(160deg,#a55b3f,#4a2618,#c0775a)",
      h: "1. Postar sem rotina",
      p: "O algoritmo premia constância, não volume.",
    },
    {
      claro: true,
      h: "2. Falar com todo mundo",
      p: "Quem fala com todos não convence ninguém.",
      hNovo: "2. Falar com todos",
      pNovo: "Escolha uma pessoa e fale com ela.",
    },
    {
      bg: "linear-gradient(160deg,#2d4a3e,#16261f,#3f6656)",
      h: "Salve para lembrar",
      p: "@suamarca",
    },
  ],
  // da mais nova para a mais antiga, como na lista da tela
  versoes: [
    {
      n: 3,
      icone: "movie",
      titulo: "Com movimento",
      oQue: "Foto nova no slide 2 e capa animada (vídeo de 5 s)",
      em: "hoje às 15:02",
    },
    {
      n: 2,
      icone: "claude",
      titulo: "Editada pelo seu Claude",
      oQue: "Texto do slide 3 mais curto",
      em: "hoje às 14:37",
    },
    {
      n: 1,
      icone: "file",
      titulo: "Original",
      oQue: "Como a peça foi gerada no Criar",
      em: "hoje às 10:12",
    },
  ],
  claude: {
    url: "claude.ai/new",
    saudacao: "Como posso ajudar você hoje?",
    placeholder: "Responder ao Claude…",
    pedido: `edite a peça ${COD}: troque a foto do slide 2 e adicione movimento na capa`,
    conector: "Automação de Redes Sociais",
    ferramenta1: "peca_abrir",
    resposta1: `Abri a peça ${COD}, um carrossel de 4 slides. Vou trocar a foto do slide 2 e animar a capa.`,
    ferramenta2: "peca_editar",
    resposta2: "Pronto: a versão nova está na peça. A original não muda.",
  },
  passos: [
    `Na peça, copie o código: [${COD}]`,
    `No Claude, peça: [edite a peça ${COD}] e diga o que mudar`,
    "Troque fotos, mude textos ou peça [movimento] nos slides",
    "A versão nova aparece em [Versões da peça]; a original não muda",
  ],
  inicios: [2.4, 8.4, 15.0, 22.2],
  fim: 36.6,
  duracao: 39.6,
};

export const PRIMEIRO_USO = {
  [MODELO_DE_REFERENCIA.id]: MODELO_DE_REFERENCIA,
  [VIDEO_COM_IA.id]: VIDEO_COM_IA,
  [EDITAR_PECA.id]: EDITAR_PECA,
};
