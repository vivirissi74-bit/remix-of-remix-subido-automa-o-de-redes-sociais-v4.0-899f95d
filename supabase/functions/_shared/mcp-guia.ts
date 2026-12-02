// _shared/mcp-guia.ts — o que o Claude da pessoa precisa saber para conduzir o produto:
// como guiar a conversa (`GUIA_DO_CONECTOR`) e o que dá para fazer nesta instância
// (`capacidades`). O catálogo é puro: quem lê o estado real é o mcp-server.

export const GUIA_DO_CONECTOR = `Você opera a Automação de Redes Sociais para a pessoa até ela chegar ao resultado.

1. Entenda o objetivo. Se ela não disser, pergunte o que quer alcançar e para quem.
2. Chame o_que_posso_fazer antes de propor. Só ofereça o que está disponível; diga o que falta conectar.
3. Pergunte uma coisa de cada vez, e só o que faltar: formato, tema, avatar, voz, duração, modelo. O contexto vem do pedido da pessoa. O app não usa marca.
4. Recomende uma opção com o motivo, em vez de listar tudo.
5. Antes de gastar, chame a ferramenta sem aceite. Mostre provedor, modelo e custo. Custo nulo = preço desconhecido, cobrado na conta do provedor.
6. Só envie o aceite depois de um sim claro a esse custo. Mudou o pedido, faça a prévia de novo.
7. Acompanhe com video_andamento ou avatar_estado, entregue o resultado e sugira o próximo passo.

Regras:
- Aprovar, agendar e publicar acontecem só na tela do produto. Tudo daqui nasce como rascunho.
- Corte, zoom, motion, legenda, música e manchete nunca refazem o vídeo: você edita no computador da pessoa (video_abrir, video_render, video_entregar).
- Editar peça (P-3F9A): peca_abrir e peca_editar, sem custo; slide_pedidos é só pedido antigo.
- Filas da tela, cada uma com receita: conteudo_pedidos (Criar), roteiro_pedidos (roteiro, plano, briefing, fala ou cena; entregue em roteiro_entregar), montagem_pedidos (montar e legendar vídeo de cenas; entregue em montagem_entregar). O que a pessoa escreveu manda. Pronto o vídeo do avatar, o plano volta em video_pedidos.
- Precisou da pessoa (login, chave, cena ao vivo, decisão)? Pergunte em roteiro_mensagem ou video_mensagem com aguardar_pessoa true e pare; a resposta volta no pedido.
- Para carrossel, escreva você mesmo: carrossel_criar sem conteúdo devolve a receita. O conector nunca usa API paga. Use só fotos reais que a pessoa pode publicar e diga de onde vieram.
- Foto ou voz de outra pessoa só com autorização dela.
- Nunca peça nem mostre chaves: conexões são feitas pela pessoa em Integrações.`;

export interface EstadoDaInstancia {
  conexoes: Record<'heygen' | 'higgsfield' | 'replicate' | 'elevenlabs', boolean>;
  /** Tipos de canal ligados. */
  canais: string[];
  avatares: number;
  vozes: number;
}

export interface Capacidade {
  id: string;
  o_que_faz: string;
  ferramentas: string[];
  perguntar: string[];
  disponivel: boolean;
  falta: string[];
}

type Conexao = keyof EstadoDaInstancia['conexoes'];
const NOME: Record<Conexao, string> = {
  heygen: 'HeyGen', higgsfield: 'Higgsfield', replicate: 'Replicate', elevenlabs: 'ElevenLabs',
};

interface Definicao {
  id: string;
  o_que_faz: string;
  ferramentas: string[];
  perguntar: string[];
  /** Precisa de todas. */
  exige?: Conexao[];
  /** Precisa de pelo menos uma. */
  exige_uma?: Conexao[];
  /** Gera material novo (marca o que custa; o Google Drive saiu em 09/11/2026). */
  gera?: boolean;
  falta_extra?: (estado: EstadoDaInstancia) => string[];
}

const semApresentador = (e: EstadoDaInstancia) => (e.avatares ? [] : ['Um apresentador: crie com avatar_criar.']);

const DEFINICOES: Definicao[] = [
  {
    id: 'conteudo', o_que_faz: 'Post, carrossel e stories, e post de texto do LinkedIn (o carrossel também sai no LinkedIn), no tom do pedido. Vídeo é com video_criar.',
    ferramentas: ['gerar_conteudo', 'carrossel_criar', 'pecas_listar', 'carrossel_ver', 'carrossel_fotos'], perguntar: ['tema', 'canais'], gera: true,
  },
  {
    id: 'peca_editar', o_que_faz: 'Editar uma peça da Biblioteca pelo código (P-3F9A), sem custo: mudar o texto de qualquer slide, mover, aumentar, ordenar, esconder ou enquadrar elementos e o fundo (o ajuste à mão da tela), cor e fonte do slide de modelo desenhado pela planta, trocar foto, legenda e texto do LinkedIn, excluir slide, voltar a uma versão e adicionar movimento (motion design). Cada edição vira uma versão nova; a Original nunca muda. Mudar o texto de um slide que é imagem só, ou cor e fonte de um desenho em camadas, pede imagem ou desenho novo: só na tela.',
    ferramentas: ['peca_abrir', 'peca_editar'], perguntar: ['o que mudar'],
  },
  {
    id: 'slide_editar', o_que_faz: 'Atender um pedido antigo de mudar um slide que ficou na fila (a tela não manda mais pedidos novos por aqui; para editar, use peca_editar).',
    ferramentas: ['slide_pedidos', 'slide_entregar'], perguntar: [],
  },
  {
    id: 'roteiro', o_que_faz: 'Escrever o que cada ferramenta de vídeo precisa, no formato do modelo escolhido: roteiro e plano do avatar, briefing das cenas, ideia do Video Agent, fala nova, instrução de cenário ou de pessoa.',
    ferramentas: ['roteiro_pedidos', 'roteiro_andamento', 'roteiro_mensagem', 'roteiro_entregar'], perguntar: [],
  },
  {
    id: 'imagem', o_que_faz: 'Imagem de IA avulsa ou para uma peça.', ferramentas: ['imagem_gerar'],
    perguntar: ['o que a imagem mostra'], gera: true,
  },
  {
    id: 'video_avatar', o_que_faz: 'Um avatar da biblioteca HeyGen ou seu fala o roteiro.', ferramentas: ['avatar_biblioteca', 'video_criar'],
    perguntar: ['roteiro', 'quem apresenta', 'voz'], exige: ['heygen'], gera: true,
  },
  {
    id: 'video_foto', o_que_faz: 'A foto de um apresentador fala o roteiro.', ferramentas: ['video_criar'],
    perguntar: ['roteiro', 'apresentador', 'voz'], exige_uma: ['heygen', 'replicate'], gera: true, falta_extra: semApresentador,
  },
  {
    id: 'video_agente', o_que_faz: 'Só a ideia: o HeyGen escreve, monta e aplica a marca.', ferramentas: ['video_criar'],
    perguntar: ['ideia do vídeo'], exige: ['heygen'], gera: true,
  },
  {
    id: 'video_cenas', o_que_faz: 'Vídeo de cenas geradas, com narração, trilha e legenda.', ferramentas: ['video_criar'],
    perguntar: ['objetivo', 'público', 'mensagem', 'número-herói', 'tom', 'fala final', 'duração', 'modelo'],
    exige: ['elevenlabs'], exige_uma: ['higgsfield', 'replicate'], gera: true,
  },
  {
    id: 'video_apresentador', o_que_faz: 'Vídeo de cenas com o apresentador aparecendo nelas.', ferramentas: ['video_criar'],
    perguntar: ['objetivo', 'público', 'mensagem', 'número-herói', 'tom', 'fala final', 'apresentador', 'duração', 'modelo'],
    exige: ['elevenlabs'], exige_uma: ['higgsfield', 'replicate'], gera: true, falta_extra: semApresentador,
  },
  {
    id: 'montagem', o_que_faz: 'Montar e legendar o vídeo de cenas no seu ambiente, quando a instância não tem o Higgsfield.',
    ferramentas: ['montagem_pedidos', 'montagem_entregar'], perguntar: [],
  },
  {
    id: 'video_melhorar', o_que_faz: 'Em um vídeo pronto de até 30 s: mudar a fala, traduzir, mudar estilo ou cenário, trocar a pessoa, pôr legenda.',
    ferramentas: ['video_listar', 'video_melhorar'], perguntar: ['qual vídeo', 'o que mudar'], exige_uma: ['heygen', 'replicate', 'elevenlabs'], gera: true,
  },
  {
    id: 'video_editar', o_que_faz: 'Você edita no computador da pessoa e devolve: cortes de respiro, cortes rápidos, zoom, motion design, legenda, manchete, dado, imagem, tela dividida e música, sem refazer o vídeo.',
    ferramentas: ['video_listar', 'video_abrir', 'video_render', 'video_ver', 'video_anexar', 'video_mensagem', 'video_entregar'],
    perguntar: ['qual vídeo', 'o que mudar'],
  },
  {
    id: 'video_corrigir_fala', o_que_faz: 'Refaz um vídeo de avatar quando o que ele fala precisa mudar.', ferramentas: ['video_refazer'],
    perguntar: ['qual vídeo', 'o que trocar'], exige: ['heygen'], gera: true,
  },
  {
    id: 'avatar', o_que_faz: 'Criar um apresentador por descrição ou por foto.', ferramentas: ['avatar_criar', 'avatar_estado'],
    perguntar: ['nome', 'descrição ou foto'], exige: ['heygen'], gera: true,
  },
  {
    id: 'voz', o_que_faz: 'Criar voz por descrição, escolher na biblioteca ou importar um Voice ID.', ferramentas: ['voz_biblioteca', 'voz_criar'],
    perguntar: ['como a voz deve soar'], exige_uma: ['elevenlabs', 'heygen'], gera: true,
  },
];

/** Só pela tela do produto: dependem de envio de arquivo ou de decisão humana. */
export const SO_NA_TELA = [
  'Aprovar, agendar e publicar.',
  'Clonar voz e criar Digital Twin: exigem gravação enviada e consentimento da pessoa.',
  'Enviar vídeo próprio para melhorar. Pelo conector, só vídeos que já estão no produto.',
  'Conectar integrações.',
];

/** Cada capacidade com o que falta nesta instância. */
export function capacidades(estado: EstadoDaInstancia): Capacidade[] {
  return DEFINICOES.map((d) => {
    const falta = [
      ...(d.exige ?? []).filter((c) => !estado.conexoes[c]).map((c) => `Conectar ${NOME[c]} em Integrações.`),
      ...(d.exige_uma?.length && !d.exige_uma.some((c) => estado.conexoes[c])
        ? [`Conectar ${d.exige_uma.map((c) => NOME[c]).join(' ou ')} em Integrações.`]
        : []),
      ...(d.falta_extra?.(estado) ?? []),
    ];
    return {
      id: d.id, o_que_faz: d.o_que_faz, ferramentas: d.ferramentas, perguntar: d.perguntar,
      disponivel: falta.length === 0, falta,
    };
  });
}
