// _shared/receitas-de-video.ts — a fonte única do hub de vídeo: o que cada
// ferramenta faz e não faz, o que a pessoa escreve nela e como esse texto tem
// de ser escrito para o modelo que vai gerar. Três leitores, um arquivo: a tela
// (frases, rótulo e limite do campo), o conector (a receita que o Claude da
// pessoa recebe no pedido de escrita) e o servidor (conferência da entrega).
//
// Sem imports: o mesmo arquivo é copiado em src/lib/receitas-de-video.ts e um
// teste confere que as duas cópias são iguais. Números que já vivem no catálogo
// (duração, preço) não entram aqui: o limite de letras é derivado em runtime
// (segundos × LETRAS_POR_SEGUNDO) e vem no contexto do pedido.

/** Letras de fala por segundo, em português falado com calma. */
export const LETRAS_POR_SEGUNDO = 15;

/**
 * O que o Claude da pessoa (ou a IA de Texto, pelo "Escrever") escreve. Cada tipo tem receita, limite
 * e forma de entrega. `narracao_da_cena` (Lote 2, 18/11/2026) é a narração em off de UMA cena da linha
 * do tempo, só pelo "Escrever" da tela (TIPOS_SO_DA_TELA): o conector não atende.
 */
export type TipoDeEscrita = 'roteiro' | 'ideia' | 'briefing_cenas' | 'fala' | 'cena' | 'pessoa' | 'narracao_da_cena';
export const TIPOS_DE_ESCRITA: readonly TipoDeEscrita[] = [
  'roteiro', 'ideia', 'briefing_cenas', 'fala', 'cena', 'pessoa', 'narracao_da_cena',
];

/** Tipos que só o "Escrever" da tela escreve: não viram pedido na fila do conector (roteiro-pedido recusa). */
export const TIPOS_SO_DA_TELA: readonly TipoDeEscrita[] = ['narracao_da_cena'];

/**
 * Palavras de fala por segundo na conta da tela: a mesma de `segundosDaFala` (linha-do-tempo.ts,
 * palavras ÷ 2,2, para cima). Um teste confere que as duas contas batem.
 */
export const PALAVRAS_POR_SEGUNDO = 2.2;

/** A narração da cena termina pelo menos isto antes do fim da cena, em segundos. */
export const FOLGA_DA_NARRACAO_S = 1;

/** Teto do texto da cena que vai no contexto da narração (o resto cai fora). */
export const CENA_NO_CONTEXTO_MAX = 2000;

/**
 * Quanto a narração de uma cena de `segundos` pode ter, na conta da tela: até `segundos` menos a
 * folga (cena de até 2 s: sem folga, porque a fala mais curta já conta 2 s), em palavras (o que a
 * trava da cena conta) e em caracteres (LETRAS_POR_SEGUNDO). Puro.
 */
export function tetoDaNarracao(segundos: number): { segundos: number; palavras: number; letras: number } {
  const cena = Math.max(1, Math.round(segundos));
  const fala = cena > FOLGA_DA_NARRACAO_S + 1 ? cena - FOLGA_DA_NARRACAO_S : cena;
  return { segundos: fala, palavras: Math.floor(fala * PALAVRAS_POR_SEGUNDO), letras: fala * LETRAS_POR_SEGUNDO };
}

/** O que a tela manda junto com o pedido: só o que muda a escrita. */
export interface ContextoDeEscrita {
  /** Campo da tela que recebe o texto (um pedido aberto por pessoa × tipo × alvo). */
  alvo?: string;
  /** Experiência do hub (video_models.experience). */
  ferramenta?: string;
  /** provider/model_id do modelo marcado. */
  modelo?: string;
  /** Teto de letras do campo, já derivado do modelo. */
  max?: number;
  /** Duração do vídeo (fala nova) ou alvo de fala (avatar), em segundos. */
  segundos?: number;
  /** 9:16, 16:9 ou 1:1. */
  formato?: string;
  /** Quem apresenta e com que voz, para o roteiro combinar. */
  apresentador?: string;
  voz?: string;
  /** Só na narração da cena: o texto da cena (o que a imagem mostra), até CENA_NO_CONTEXTO_MAX. */
  cena?: string;
}

export interface Ferramenta {
  /** slug de video_models.experience[] */
  experience: string;
  faz: string;
  nao_faz: string;
  /** O campo de texto da ferramenta; null quando ela não pede texto. */
  campo: { rotulo: string; placeholder: string; tipo: TipoDeEscrita } | null;
}

// O guia dentro do campo diz o que o modelo da ferramenta espera do texto. Entrada que o
// modelo exige fora do texto (vídeo, foto, voz, apresentador, duração) tem input próprio na tela.
const PLACEHOLDER_FALA = 'Escreva a fala como ela deve ser dita, palavra por palavra: abertura, ponto principal e frase final. O tamanho do texto define o tempo do vídeo. Ou escreva só a ideia e clique em Escrever.';
const PLACEHOLDER_IDEIA = 'Descreva o vídeo: o assunto, o que aparece, para quem é, o tom e quantos segundos. Ex.: um vídeo de 30 s mostrando como o banho é feito sem pressa, tom acolhedor.';
const PLACEHOLDER_FALA_NOVA = 'Escreva a fala nova, palavra por palavra. Ela precisa caber no tempo do vídeo. Ou escreva só a ideia e clique em Escrever.';
// Os modelos de cena só pedem o prompt: o que antes eram campos de briefing vira guia dentro do campo.
const PLACEHOLDER_CENAS = 'Descreva o vídeo: o que aparece nas cenas, a mensagem, para quem é, o tom e a frase final. Ex.: cerveja gelada num fim de tarde entre amigos, tom descontraído, termina com “Abra a sua”.';

export const FERRAMENTAS: Record<string, Ferramenta> = {
  scenes: {
    experience: 'scenes',
    faz: 'Um roteirista monta cenas geradas por IA a partir da sua ideia, com narração na voz da marca, trilha e legendas.',
    nao_faz: 'Não mostra o seu rosto (para isso, “Vídeo comigo nas cenas”) e não usa vídeo gravado.',
    campo: { rotulo: 'A ideia', placeholder: PLACEHOLDER_CENAS, tipo: 'briefing_cenas' },
  },
  presenter_in_scenes: {
    experience: 'presenter_in_scenes',
    faz: 'O mesmo vídeo de cenas, com o seu apresentador aparecendo nelas.',
    nao_faz: 'A semelhança do rosto depende do modelo: no Replicate ele vem só do quadro inicial.',
    campo: { rotulo: 'A ideia', placeholder: PLACEHOLDER_CENAS, tipo: 'briefing_cenas' },
  },
  avatar_script: {
    experience: 'avatar_script',
    faz: 'Um apresentador da biblioteca, ou um seu, fala o texto olhando para a câmera, com a voz escolhida.',
    nao_faz: 'Não muda de cenário nem mostra outras imagens: fala o que está escrito, parado.',
    campo: { rotulo: 'O que ele fala', placeholder: PLACEHOLDER_FALA, tipo: 'roteiro' },
  },
  photo_presenter: {
    experience: 'photo_presenter',
    faz: 'A foto do seu apresentador ganha boca, olhos e cabeça em movimento e fala o roteiro.',
    nao_faz: 'Não anda nem troca de cenário: o fundo é o da foto.',
    campo: { rotulo: 'O que ele fala', placeholder: PLACEHOLDER_FALA, tipo: 'roteiro' },
  },
  digital_twin: {
    experience: 'digital_twin',
    faz: 'O seu clone, feito do seu vídeo, fala qualquer roteiro novo com a sua voz.',
    nao_faz: 'Não grava cena nova nem muda roupa; precisa do consentimento gravado antes do primeiro vídeo.',
    campo: { rotulo: 'O que o clone fala', placeholder: PLACEHOLDER_FALA, tipo: 'roteiro' },
  },
  idea_to_video: {
    experience: 'idea_to_video',
    faz: 'Você descreve a ideia; o Video Agent da HeyGen escreve, escolhe cenas e voz e aplica as cores e o logo da marca.',
    nao_faz: 'Não fala um roteiro pronto palavra por palavra e não deixa revisar antes de renderizar.',
    campo: { rotulo: 'A ideia', placeholder: PLACEHOLDER_IDEIA, tipo: 'ideia' },
  },
  change_speech: {
    experience: 'change_speech',
    faz: 'Troca o que a pessoa diz no vídeo: voz nova e boca sincronizada.',
    nao_faz: 'Não muda imagem, gesto nem duração: a fala nova precisa caber no tempo do vídeo.',
    campo: { rotulo: 'Fala nova', placeholder: PLACEHOLDER_FALA_NOVA, tipo: 'fala' },
  },
  translate: {
    experience: 'translate',
    faz: 'O mesmo vídeo em outro idioma, com a sua voz e a boca sincronizada.',
    nao_faz: 'Não muda o conteúdo nem corta.',
    campo: null,
  },
  restyle: {
    experience: 'restyle',
    faz: 'Refaz o visual do seu vídeo (estilo, lugar, luz, roupa) mantendo fala, gesto e câmera.',
    nao_faz: 'Não troca a pessoa (para isso, “Trocar a pessoa”).',
    campo: { rotulo: 'O que muda', placeholder: 'Ex.: num escritório moderno, com luz de fim de tarde', tipo: 'cena' },
  },
  person_swap: {
    experience: 'person_swap',
    faz: 'Coloca o seu apresentador no lugar da pessoa do vídeo, mantendo fala e movimento.',
    nao_faz: 'Não muda cenário nem fala; usa as fotos do apresentador como referência.',
    campo: { rotulo: 'Como ele deve ficar', placeholder: 'Ex.: mantenha os óculos e a camisa azul', tipo: 'pessoa' },
  },
  captions: {
    experience: 'captions',
    faz: 'Legendas no estilo e na cor da marca, a partir da transcrição.',
    nao_faz: 'Não refaz o vídeo nem a fala.',
    campo: null,
  },
  reframe_upscale: {
    experience: 'reframe_upscale',
    faz: 'Vídeo 16:9 vira 9:16 e ganha nitidez.',
    nao_faz: 'Ainda não está no produto.',
    campo: null,
  },
};

export function ferramentaDe(experience: string | null | undefined): Ferramenta | null {
  return (experience && FERRAMENTAS[experience]) || null;
}

// ── regras de escrita, por tipo ─────────────────────────────────────────────

const REGRA_COMUM = `O QUE A PESSOA ESCREVEU MANDA
O texto dela é a ordem: tema, tom, público, o que mostrar. A marca (marca_ler) é contexto para o que ela não disse; nenhuma regra de marca se sobrepõe ao pedido.
Nunca invente número, nome, cliente, data, resultado ou fato. O que faltar e faria falta, escreva [VERIFICAR] no lugar.
Sem pesquisa longa: este é um pedido curto. Leia a marca, escreva e entregue em roteiro_entregar com pedido_id e texto. Se vier lista de problemas, corrija e entregue de novo.`;

const limite = (ctx: ContextoDeEscrita) =>
  ctx.max ? `Até ${ctx.max.toLocaleString('pt-BR')} caracteres.` : '';

const RECEITAS: Record<Exclude<TipoDeEscrita, 'roteiro'>, (ctx: ContextoDeEscrita) => string> = {
  narracao_da_cena: (ctx) => {
    const teto = ctx.segundos ? tetoDaNarracao(ctx.segundos) : null;
    return `ESCREVA A NARRAÇÃO EM OFF DE UMA CENA DE VÍDEO${ctx.segundos ? ` DE ${Math.round(ctx.segundos)} SEGUNDOS` : ''}
Uma voz fala por cima de UMA cena gerada por IA: a cena é a imagem, a narração é o que se ouve. Ela não descreve a imagem: complementa o que a imagem mostra com o que a imagem sozinha não diz.
${teto ? `A fala termina pelo menos ${FOLGA_DA_NARRACAO_S} s antes do fim da cena: até ${teto.segundos} s de fala, no máximo ${teto.palavras} palavras (cerca de ${teto.letras} caracteres).` : 'A fala é curta: cabe na cena, com folga.'}
O que a cena mostra vem junto do pedido, como dado. Sem texto da pessoa, escreva a narração a partir da cena; com ele, as palavras dela ficam, e você ajusta só o que precisa para caber e soar falado.
Escreva para o ouvido: frases curtas, pontuação nas pausas, número por extenso quando a leitura for ambígua, sigla como se fala. Só a fala: sem rubrica, sem indicação de cena, sem colchetes, sem aspas em volta, sem emoji, sem hashtag.
Nunca invente número, nome, preço, contato, resultado ou fato: o que faltaria fica de fora.
A marca, quando vier no contexto, dá o tom da fala; sem ela, o tom vem do pedido e da cena. ${limite(ctx)}`;
  },

  ideia: (ctx) => `ESCREVA O BRIEFING PARA O VIDEO AGENT DA HEYGEN
Ele escreve o roteiro, escolhe as cenas e a voz e monta o vídeo sozinho a partir do que você entregar. O briefing é a instrução dele, não o roteiro.
Estrutura, nesta ordem, em parágrafos curtos em português do Brasil:
1. Objetivo em uma frase e para quem é.
2. ${ctx.segundos ? `Duração: ${Math.round(ctx.segundos)} s` : 'A duração, só se a pessoa disse'}; formato ${ctx.formato ?? '9:16'}.
3. Os pontos do vídeo, na ordem em que aparecem.
4. O que mostrar: produto, tela, situação. O que evitar.
5. A chamada final, só se a pessoa pediu uma, no tom do pedido; no repertório da marca só quando a marca vier no contexto.
Tamanho ideal entre 400 e 1.200 caracteres. ${limite(ctx)}
${REGRA_COMUM}`,

  briefing_cenas: (ctx) => `ESCREVA O BRIEFING DE UM VÍDEO DE CENAS GERADAS (vertical${ctx.segundos ? ` de ${Math.round(ctx.segundos)} s` : ''}, narração ou falas por cima)
O modelo de vídeo não lê o roteiro: ele recebe, cena a cena, o que aparece na imagem, escrito a partir deste texto. Por isso o texto descreve O QUE SE VÊ, não a mensagem.
Entregue em roteiro_entregar com pedido_id, texto e saida.
texto: o briefing de direção do vídeo, completo, em blocos com título em caixa alta: ESTILO (ritmo, edição, clima, o que fica igual entre as cenas); ROTEIRO (blocos na ordem do que a pessoa disse${ctx.segundos ? `, somando ${Math.round(ctx.segundos)} s` : ''}; em cada bloco o que se vê, a câmera, a ação, e as falas e o texto na tela entre aspas, com quem fala); IMPORTANTE (o que não pode aparecer nem ser inventado). Mantenha TUDO o que a pessoa disse, com as palavras dela: quem ou o quê, raça, produto, lugar, hora, luz, ação, falas, tempos e proibições; acrescente o que falta para filmar (enquadramento, movimento, clima). Pedido já detalhado: organize e complete, nunca resuma. Nunca troque o que se vê por uma mensagem abstrata; nome, contato ou preço que não estão no pedido viram espaço reservado entre colchetes.
Exemplo. Pedido: "cachorro golden correndo na praia ao pôr do sol, feliz". Certo, dentro de um bloco do ROTEIRO: "Um golden retriever corre feliz pela areia molhada da praia ao pôr do sol, luz dourada, câmera baixa acompanhando." Errado: "A verdadeira alegria de um pet vem de uma rotina com carinho."
saida com estes campos:
- objetivo: uma de "Educar", "Vender", "Gerar conversa", "Viralizar".
- publico: para quem o vídeo fala, em uma frase concreta (quem, onde, qual dor).
- smp: a mensagem única do vídeo, 1 a 2 frases; é o que a narração defende.
- numero_heroi: UM número que prova a mensagem, com unidade e contexto, SOMENTE se estiver no material da marca ou no que a pessoa escreveu; senão "".
- cta: a frase falada no final, só se a pessoa pediu uma (senão ""); no repertório da marca só quando a marca vier no contexto.
- tom: 2 a 3 adjetivos, do tom que a pessoa pediu; sem tom no pedido, o da voz da marca quando ela vier no contexto.
Frases curtas, sem emoji. ${limite(ctx)}
${REGRA_COMUM}`,

  fala: (ctx) => `ESCREVA A FALA NOVA DE UM VÍDEO JÁ GRAVADO
A imagem, o gesto e a duração não mudam: a fala nova precisa caber ${ctx.segundos ? `em ${Math.round(ctx.segundos)} segundos (cerca de ${Math.round(ctx.segundos * LETRAS_POR_SEGUNDO)} caracteres)` : 'no tempo do vídeo'}. Passou do tempo, a boca não sincroniza.
Escreva para o ouvido: frases curtas, pontuação nas pausas, número por extenso quando a leitura for ambígua, sigla como se fala. Só a fala, sem rubrica, sem emoji, sem hashtag. ${limite(ctx)}
${REGRA_COMUM}`,

  cena: (ctx) => `ESCREVA A INSTRUÇÃO VISUAL PARA REFAZER O CENÁRIO OU O ESTILO DE UM VÍDEO
O modelo (Kling ou Aleph) mantém tudo o que a instrução não pede para mudar, inclusive fala, gesto e câmera. Ele lê inglês.
Entregue em roteiro_entregar com pedido_id, texto (a instrução em inglês, direta e no imperativo: descreva cada mudança pedida com lugar, luz, hora, roupa e objetos concretos; sem história, sem negativa; não escreva "keep everything else identical" nem "change only", que fazem o modelo não mudar nada; nunca acrescente paleta ou estilo da marca, que não mudam a imagem do vídeo) e saida { resumo_pt: a mesma instrução em português, em uma frase, para a pessoa conferir }. ${limite(ctx)}
${REGRA_COMUM}`,

  pessoa: (ctx) => `ESCREVA A INSTRUÇÃO PARA TROCAR A PESSOA DE UM VÍDEO PELO APRESENTADOR DA MARCA
O modelo recebe as fotos do apresentador e mantém fala e movimento. A instrução diz o que preservar e o que mudar (óculos, roupa, cabelo, acessório). Ele lê inglês.
Entregue em roteiro_entregar com pedido_id, texto (a instrução em inglês, curta e objetiva) e saida { resumo_pt: a mesma instrução em português, em uma frase }. ${limite(ctx)}
${REGRA_COMUM}`,
};

/** A camada do modelo que entra no fim da receita do roteiro (tipo 'roteiro'). */
export function camadaDoModelo(ctx: ContextoDeEscrita): string {
  const linhas: string[] = [];
  if (ctx.modelo) linhas.push(`Modelo escolhido: ${ctx.modelo}.`);
  if (ctx.max) linhas.push(`O roteiro inteiro cabe em ${ctx.max.toLocaleString('pt-BR')} caracteres (cerca de ${Math.round(ctx.max / LETRAS_POR_SEGUNDO)} segundos de fala): este limite vale no lugar dos 5.000.`);
  if (ctx.apresentador) linhas.push(`Quem apresenta: ${ctx.apresentador}.`);
  if (ctx.voz) linhas.push(`Voz: ${ctx.voz}.`);
  if (ctx.formato) linhas.push(`Formato: ${ctx.formato}.`);
  return linhas.length ? `\n\nFERRAMENTA E MODELO\n${linhas.join('\n')}` : '';
}

/** A receita que o Claude recebe para um tipo curto (o roteiro tem a dele em roteiro.ts). */
export function receitaDeEscrita(tipo: Exclude<TipoDeEscrita, 'roteiro'>, ctx: ContextoDeEscrita): string {
  return RECEITAS[tipo](ctx);
}

export function lerTipo(bruto: unknown): TipoDeEscrita {
  return TIPOS_DE_ESCRITA.includes(bruto as TipoDeEscrita) ? (bruto as TipoDeEscrita) : 'roteiro';
}

const NUM = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined);
const STR = (v: unknown, max = 120) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

/** Só o que a receita usa, saneado; o resto do que a tela mandar cai fora. */
export function lerContexto(bruto: unknown): ContextoDeEscrita {
  const c = (bruto && typeof bruto === 'object' ? bruto : {}) as Record<string, unknown>;
  const ctx: ContextoDeEscrita = {};
  const alvo = STR(c.alvo, 60); if (alvo) ctx.alvo = alvo;
  const ferramenta = STR(c.ferramenta, 60); if (ferramenta) ctx.ferramenta = ferramenta;
  const modelo = STR(c.modelo, 120); if (modelo) ctx.modelo = modelo;
  const max = NUM(c.max); if (max) ctx.max = Math.min(Math.round(max), 20000);
  const segundos = NUM(c.segundos); if (segundos) ctx.segundos = Math.round(segundos);
  const formato = STR(c.formato, 5); if (formato && ['9:16', '16:9', '1:1'].includes(formato)) ctx.formato = formato;
  const apresentador = STR(c.apresentador); if (apresentador) ctx.apresentador = apresentador;
  const voz = STR(c.voz); if (voz) ctx.voz = voz;
  const cena = STR(c.cena, CENA_NO_CONTEXTO_MAX); if (cena) ctx.cena = cena;
  return ctx;
}

const OBJETIVOS = ['Educar', 'Vender', 'Gerar conversa', 'Viralizar'];

/** Confere a entrega de um tipo curto: texto dentro do limite e saída na forma pedida. */
const PALAVRAS_DE_LIGACAO = new Set([
  'para', 'com', 'como', 'que', 'uma', 'umas', 'uns', 'este', 'esta', 'esse', 'essa', 'isso', 'isto',
  'sobre', 'mais', 'menos', 'muito', 'muita', 'pelo', 'pela', 'pelos', 'pelas', 'num', 'numa', 'nos', 'nas',
  'dos', 'das', 'seu', 'sua', 'seus', 'suas', 'meu', 'minha', 'nosso', 'nossa', 'quero', 'queria', 'fazer',
  'video', 'videos', 'reel', 'reels', 'cena', 'cenas', 'mostrando', 'mostrar', 'mostra', 'aparece', 'tom',
  'termina', 'segundos', 'entre', 'onde', 'quando', 'depois', 'antes', 'tudo', 'todo', 'toda', 'todos', 'todas',
]);

function semAcento(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/**
 * O que a pessoa escreveu que aparece na tela e sumiu do texto reescrito.
 * Compara pelo radical (sem acento, até 5 letras), para aceitar plural, gênero e verbo conjugado.
 */
export function palavrasQueSumiram(pedido: string, texto: string): { sumiram: string[]; total: number } {
  const alvo = semAcento(texto);
  const vistas = new Set<string>();
  const sumiram: string[] = [];
  for (const bruta of pedido.split(/[^\p{L}\p{N}]+/u)) {
    const palavra = semAcento(bruta);
    if (palavra.length < 4 || PALAVRAS_DE_LIGACAO.has(palavra) || vistas.has(palavra)) continue;
    vistas.add(palavra);
    const radical = palavra.slice(0, Math.max(4, Math.min(5, palavra.length - 2)));
    if (!alvo.includes(radical)) sumiram.push(bruta.toLowerCase());
  }
  return { sumiram, total: vistas.size };
}

export function conferirEscrita(
  tipo: Exclude<TipoDeEscrita, 'roteiro'>,
  ctx: ContextoDeEscrita,
  textoBruto: unknown,
  saidaBruta: unknown,
  /** O que a pessoa escreveu: na ideia de cenas, o que se vê não pode sumir. */
  pedido?: string,
): { texto: string; saida: Record<string, string> | null; problemas: string[] } {
  const problemas: string[] = [];
  const texto = typeof textoBruto === 'string' ? textoBruto.trim() : '';
  if (!texto) problemas.push('texto: falta o texto.');
  if (ctx.max && texto.length > ctx.max) problemas.push(`texto: ${texto.length} caracteres, o limite é ${ctx.max}.`);
  if (/\p{Extended_Pictographic}/u.test(texto)) problemas.push('texto: sem emoji.');
  if ((tipo === 'fala' || tipo === 'narracao_da_cena') && /[#]\w/.test(texto)) problemas.push('texto: sem hashtag.');
  if (tipo === 'narracao_da_cena' && /[[\]]/.test(texto)) problemas.push('texto: só o que a voz diz, sem colchetes nem rubrica.');
  if (tipo === 'fala' && ctx.segundos) {
    const teto = Math.round(ctx.segundos * LETRAS_POR_SEGUNDO * 1.15);
    if (texto.length > teto) problemas.push(`texto: a fala tem ${texto.length} caracteres e o vídeo tem ${ctx.segundos} s; cabe até ${teto}.`);
  }
  const s = (saidaBruta && typeof saidaBruta === 'object' ? saidaBruta : {}) as Record<string, unknown>;
  const campo = (k: string, max = 300) => (typeof s[k] === 'string' ? (s[k] as string).trim().slice(0, max) : '');
  let saida: Record<string, string> | null = null;
  if (tipo === 'briefing_cenas') {
    saida = {
      objetivo: campo('objetivo', 40), publico: campo('publico'), smp: campo('smp', 400),
      numero_heroi: campo('numero_heroi', 120), cta: campo('cta', 200), tom: campo('tom', 80),
    };
    if (!OBJETIVOS.includes(saida.objetivo)) problemas.push(`saida.objetivo: um de ${OBJETIVOS.join(', ')}.`);
    if (!saida.smp) problemas.push('saida.smp: falta a mensagem única do vídeo.');
    if (!saida.publico) problemas.push('saida.publico: diga para quem o vídeo fala.');
    if (pedido && texto) {
      const { sumiram, total } = palavrasQueSumiram(pedido, texto);
      // uma palavra trocada por sinônimo passa; o que se vê sumir, não
      if (total >= 2 && sumiram.length / total > 0.2) {
        problemas.push(`texto: sumiu o que a pessoa disse que aparece no vídeo (${sumiram.join(', ')}). Descreva o que se vê com essas palavras; a mensagem vai na saida.`);
      }
    }
  } else if (tipo === 'cena' || tipo === 'pessoa') {
    saida = { resumo_pt: campo('resumo_pt') };
    if (!saida.resumo_pt) problemas.push('saida.resumo_pt: a instrução em português, em uma frase.');
    if (/[ãõçáéíóúâêô]/i.test(texto)) problemas.push('texto: a instrução vai em inglês (o modelo lê inglês); o português fica em saida.resumo_pt.');
  }
  return { texto, saida, problemas };
}
