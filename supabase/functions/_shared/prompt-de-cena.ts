// _shared/prompt-de-cena.ts — o adaptador entre o roteirista e o modelo de vídeo.
// O plano do roteirista é neutro; a ficha do modelo (fichas-de-video.ts) diz como
// ele quer ler. Aqui, por código e sem chamada de IA, cada unidade de geração vira
// o prompt certo para o modelo escolhido (docs/video-prompt-por-modelo-plano.md).
//
// Ordem de montagem: âncora da imagem → papel de cada referência → linha de plano
// único, ou cabeçalho e planos na sintaxe da ficha → corpo → elenco e look (só com
// plano que nasce do texto) → silêncio → ajuste do refazer → linhas fixas (as de imagem
// só com imagem inicial; as de pessoa só com pessoa em algum plano). Limpeza:
// tira as palavras que a ficha manda evitar, a fala entre aspas e, no personagem
// calado, o trecho que manda falar; corta no fim de frase sem cortar o fim fixo.
//
// Duas travas que nada aqui pode quebrar: a narração (fala) nunca entra no prompt
// do clipe, e a marca nunca entra no visual (este arquivo não lê marca nenhuma).
//
// Puro: importa só a ficha e as listas do estilo da referência. A limpeza (arrumar,
// semPalavras, semFala, semTrechos, NEGA, MANDA_FALAR) e o corte (cortar) também servem ao
// "Melhorar prompt" (prompts/prompt-assist.ts). O texto da pessoa (`textoDaPessoa`, da
// linha do tempo, em português) nunca perde trecho por negação nem por verbo de fala: a
// tela avisa.

import {
  type Camera, CAMPOS_DO_PLANO, type CampoDoPlano, type Enquadramento, type EstiloDaReferencia, type Luz, NOME_DO_CAMPO,
  type PlanoDaReferencia, type Ritmo,
} from './estilo-da-referencia.ts';
import {
  type FaixaIdeal, faixaIdealDe, fichaDe, type FichaDeVideo, linhasFixasDe, type SintaxeDeCorte,
} from './fichas-de-video.ts';

/**
 * O shot do roteirista como ele chega do banco: plano antigo (só keyframe_prompt e
 * motion_prompt) ou com os campos novos do roteirista por modelo. Tudo opcional.
 */
export interface ShotDoRoteiro {
  idx: number;
  role?: string;
  speech?: string;
  scale?: string;
  angle?: string;
  with_character?: boolean;
  keyframe_prompt?: string;
  motion_prompt?: string;
  subject?: string;
  action?: string;
  setting?: string;
  camera_move?: string;
  light?: string;
}

export interface PlanoDeCena {
  idx: number;
  dur_s: number;
  sujeito?: string;
  acao: string;
  cenario?: string;
  enquadramento?: string;
  angulo?: string;
  camera?: string;
  luz?: string;
  /** keyframe_prompt: usado só em plano que nasce do texto */
  descricao_completa: string;
  com_personagem: boolean;
  /**
   * personagem com narração por cima neste plano (apresentador ou CTA): o verbo de
   * fala sai só dele. Ausente (plano montado à mão) = vale o `calado` da unidade.
   */
  calado?: boolean;
  /** a fala serve só para a trava "narração nunca no prompt" */
  fala: string;
}

export interface EnvioDeCena {
  shot: number;
  membros: number[];
  modelo: string;
  dur_s: number;
  prompt: string;
  negativo?: string;
  parametros: Record<string, unknown>;
  avisos: string[];
}

export interface ContextoDaCena {
  /** segundos que o modelo vai gerar (já no valor que ele aceita) */
  dur_s: number;
  comImagemInicial: boolean;
  /** referências a citar no texto (0 = não citar, mesmo que vão no input) */
  referencias: number;
  /** o papel de cada referência, na ordem do input (a linha do tempo); ausente = a linha `papel` da ficha */
  papeis_das_referencias?: readonly string[];
  elenco: string;
  look: string;
  /** personagem com narração por cima: boca fechada (a linha de silêncio é da unidade) */
  calado: boolean;
  /** pedido do refazer, já em inglês */
  ajuste?: string;
  /** model_id para o envio; sem ele, o primeiro id da ficha */
  modelo?: string;
  /** caracteres que quem chama acrescenta depois (ex.: safePrompt): saem do espaço do corte */
  reserva_chars?: number;
  /**
   * a ação dos planos é o texto da pessoa (a linha do tempo, em português), não o do
   * roteirista: não perde trecho por negação nem por verbo de fala; a tela avisa. Ausente =
   * plano do roteirista, em inglês, com a limpeza de sempre.
   */
  textoDaPessoa?: boolean;
  /** formato do vídeo: no '16:9', o "vertical" das linhas da ficha e do adaptador vira "horizontal"; ausente = como hoje */
  formato?: '9:16' | '16:9';
}

/**
 * O "vertical" que a ficha e o adaptador escrevem, no formato do vídeo (sem formato ou vertical:
 * igual). Vale só para o texto do produto (âncora, cabeçalho de cortes), nunca para o da pessoa.
 * Hoje só a âncora do Kling 4.0 e o cabeçalho do formato de antes dizem a proporção.
 */
export const noFormato = (texto: string, formato?: '9:16' | '16:9') =>
  formato === '16:9' ? texto.replace(/\b([Vv])ertical\b/g, (_, v: string) => (v === 'V' ? 'Horizontal' : 'horizontal')) : texto;

/**
 * Citar as fotos do apresentador com @image_N no Kling 4.0: medido em 16/11/2026 (uma
 * amostra, quadro + 2 fotos citadas), o vídeo começou no quadro (@image_1 é o quadro
 * também com reference_images), mas a câmera fechou na direção da foto de referência e
 * ignorou o movimento pedido. As fotos seguem no input, sem citação no texto.
 */
export const CITAR_REFERENCIAS_KLING = false;

/** Quantas referências o texto cita, dado quantas vão no input. */
export function referenciasCitadas(ficha: FichaDeVideo, enviadas: number): number {
  if (!ficha.referencias || !(enviadas > 0)) return 0;
  if (ficha.ids.includes('kwaivgi/kling-v4.0') && !CITAR_REFERENCIAS_KLING) return 0;
  return Math.min(Math.floor(enviadas), ficha.referencias.max);
}

const ENQUADRAMENTO: Record<string, string> = {
  DETALHE: 'Extreme close-up',
  CLOSE: 'Close-up',
  MEDIO: 'Medium shot',
  AMPLO_MEDIO: 'Medium wide shot',
  AMPLO: 'Wide shot',
};

const limpo = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

/**
 * O campo `angle` é descrito em português no schema do roteirista e às vezes volta
 * em português: direção do prompt vai em inglês, então só passa o que parece inglês.
 */
export function pareceIngles(texto: string): boolean {
  if (!texto) return false;
  if (/[ãõçáéíóúâêôà]/i.test(texto)) return false;
  return !/\b(de|do|da|dos|das|ao|aos|com|em|no|na|nos|nas|pelo|pela|baixo|cima|nível|olhos|câmera|camera baixa|frente|lado|plongée|contra-plongée)\b/i
    .test(texto);
}

/**
 * Shot do roteirista → plano neutro. Tolera plano antigo: sem `action`, a ação é o
 * motion_prompt; sem os campos novos, ficam vazios. O enquadramento só vai com
 * `escalaFiel: true` (plano com `escala_fiel`): o plano de antes de 16/11 podia ter
 * o `scale` trocado pelo laço que saiu do roteirista, e o enquadramento contradiria
 * o quadro já gerado. Sem a opção, conta como plano antigo.
 */
export function planoDeCena(
  shot: ShotDoRoteiro,
  dur_s: number,
  opts: { escalaFiel?: boolean } = {},
): PlanoDeCena {
  const angulo = limpo(shot.angle);
  return {
    idx: Number(shot.idx),
    dur_s: Number.isFinite(dur_s) && dur_s > 0 ? dur_s : 4,
    sujeito: limpo(shot.subject) || undefined,
    acao: limpo(shot.action) || limpo(shot.motion_prompt),
    cenario: limpo(shot.setting) || undefined,
    enquadramento: opts.escalaFiel === true ? ENQUADRAMENTO[limpo(shot.scale).toUpperCase()] : undefined,
    angulo: pareceIngles(angulo) ? angulo : undefined,
    camera: limpo(shot.camera_move) || undefined,
    luz: limpo(shot.light) || undefined,
    descricao_completa: limpo(shot.keyframe_prompt),
    com_personagem: shot.with_character === true,
    // a fala é narração por cima: no plano com a pessoa e na cena final, a instrução de fala
    // sai do texto. A LINHA de boca fechada é da unidade (ctx.calado) e só vai com pessoa
    // em cena: cena final sem pessoa não ganha a linha (pedido sem pessoa não ganha pessoa)
    calado: shot.with_character === true || shot.role === 'cta',
    fala: limpo(shot.speech),
  };
}

// ── limpeza ──────────────────────────────────────────────────────────────────

/** Cada parte vira uma frase terminada em pontuação; partes vazias somem. */
function frases(partes: (string | undefined)[]): string {
  return partes
    .map((p) => limpo(p))
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + p.slice(1))
    .map((p) => (/[.!?]["'”)\]]?$/.test(p) ? p : `${p}.`))
    .join(' ');
}

/** Espaços e pontuação que sobram depois de tirar palavras ou trechos. */
export function arrumar(texto: string): string {
  return texto
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\(\s*\)/g, '')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,;:])(?:\s*[,;:])+/g, '$1')
    .replace(/([.!?])\s*[,;:]+/g, '$1')
    .replace(/^[\s,;:]+/, '')
    .replace(/[\s,;:]+$/, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function semPalavras(texto: string, palavras: string[]): string {
  let t = texto;
  for (const p of palavras) {
    if (!p) continue;
    t = t.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${escapar(p)}(?=$|[^\\p{L}\\p{N}])`, 'giu'), '$1');
  }
  return arrumar(t);
}

/**
 * O texto do roteirista (em inglês) põe alguém (ou um animal do elenco) em cena? Lista larga de
 * propósito: na dúvida, a linha de rosto e corpo vai (é o que acontecia antes). Palavra inteira,
 * sem caixa, com plural regular ("-s"/"-es") em toda entrada; os irregulares estão escritos.
 * Falsos positivos conhecidos, aceitos pelo lado seguro: "watch face", "second hand",
 * "the latest model". Fora de propósito: "silhouette" (a moto do df637df7 tinha "bike silhouette").
 */
const PESSOA_EM_INGLES = new RegExp(
  '\\b(?:' + [
    // gente e grupos
    'person', 'people', 'human', 'man', 'men', 'woman', 'women', 'boy', 'girl', 'child', 'children', 'kid', 'baby',
    'babies', 'toddler', 'teen', 'teenager', 'adult', 'crowd', 'customer', 'client', 'guest', 'patron', 'visitor',
    'tourist', 'fan', 'player', 'local', 'colleague', 'coworker', 'employee', 'worker', 'staff', 'team', 'audience',
    'couple', 'family', 'families', 'friend', 'guy', 'lady', 'ladies', 'gentleman', 'gentlemen', 'parent', 'mother',
    'father', 'mom', 'dad', 'grandmother', 'grandfather', 'bride', 'groom', 'someone', 'somebody', 'everyone',
    'anyone', 'passerby', 'passersby', 'pedestrian', 'shopper', 'student', 'protagonist', 'character', 'figure',
    'model', 'actor', 'actress', 'host', 'presenter', 'he', 'she', 'him', 'his', 'her', 'hers', 'they',
    'them', 'their',
    // ofícios
    'chef', 'cook', 'baker', 'barista', 'bartender', 'waiter', 'waitress', 'barber', 'hairdresser', 'stylist',
    'mechanic', 'trainer', 'instructor', 'coach', 'teacher', 'doctor', 'nurse', 'patient', 'dentist', 'lawyer',
    'florist', 'farmer', 'owner', 'seller', 'vendor', 'cashier', 'musician', 'singer', 'dancer', 'athlete', 'rider',
    'driver', 'biker', 'entrepreneur', 'businessman', 'businessmen', 'businesswoman', 'businesswomen',
    // partes do corpo
    'hand', 'finger', 'face', 'eye', 'lip', 'mouth', 'arm', 'leg', 'foot', 'feet', 'nail', 'beard', 'skin', 'hair',
    'body', 'bodies', 'smile', 'smiling',
    // animal do elenco (o cast_lock também é de bicho)
    'animal', 'pet', 'dog', 'puppy', 'puppies', 'cat', 'kitten', 'horse', 'bird',
  ].join('|') + ')(?:s|es)?\\b',
  'i',
);
export const citaPessoaEmIngles = (texto: string): boolean => PESSOA_EM_INGLES.test(texto);

const normal = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Pedaços da fala que podem aparecer sem aspas: a fala inteira e cada frase dela, sem
 * a pontuação do fim (o roteirista escreve "says Bem-vindos ao consultório while…",
 * sem o ponto que a fala tem), com 12 letras ou mais, do maior para o menor.
 */
function pedacosDaFala(falas: string[]): string[] {
  const pedacos = new Set<string>();
  for (const fala of falas) {
    const f = limpo(fala);
    for (const p of [f, ...f.split(/(?<=[.!?…])\s+/)]) {
      const sem = p.replace(/[\s.!?…;:,]+$/, '');
      if (sem.length >= 12) pedacos.add(sem);
    }
  }
  return [...pedacos].sort((a, b) => b.length - a.length);
}

/**
 * A narração nunca vai ao modelo: trecho entre aspas igual à fala, a uma frase dela
 * (de qualquer tamanho: "Bom dia!") ou a um pedaço dela com 12 letras ou mais sai, e a
 * fala (ou uma frase dela) escrita sem aspas também.
 */
export function semFala(texto: string, falas: string[]): { texto: string; tirou: boolean } {
  const lista = falas.map(normal).filter((f) => f.length > 0);
  if (!lista.length) return { texto, tirou: false };
  const frasesDaFala = new Set(
    falas.flatMap((f) => limpo(f).split(/(?<=[.!?…])\s+/)).map(normal).filter((f) => f.length > 0),
  );
  let tirou = false;
  let t = texto.replace(/["“”«»]([^"“”«»]{1,800})["“”«»]/g, (trecho, dentro: string) => {
    const d = normal(dentro);
    const bate = d.length > 0 && (
      frasesDaFala.has(d) ||
      lista.some((f) => f === d || (d.length >= 12 && f.includes(d)) || (f.length >= 12 && d.includes(f)))
    );
    if (bate) tirou = true;
    return bate ? '' : trecho;
  });
  for (const pedaco of pedacosDaFala(falas)) {
    const re = new RegExp(escapar(pedaco), 'gi');
    if (re.test(t)) {
      tirou = true;
      t = t.replace(re, '');
    }
  }
  return { texto: tirou ? arrumar(t) : texto, tirou };
}

/**
 * Tira de cada frase os trechos (entre vírgulas) que batem; frase vazia some. Sem o
 * começo, a frase que sobra começa em maiúscula. `manter`: o pedaço do trecho antes do
 * que bate (grupo 1) fica, se ele mesmo não bater.
 */
export function semTrechos(texto: string, re: RegExp, manter?: RegExp): string {
  const saida: string[] = [];
  for (const frase of texto.split(/(?<=[.!?;])\s+/)) {
    const fim = frase.match(/[.!?;]$/)?.[0] ?? '';
    const corpo = fim ? frase.slice(0, -1) : frase;
    // vírgula seguida de espaço: "1,000" não é trecho
    const trechos = corpo.split(/,\s+/);
    const ficam = trechos
      .map((trecho) => {
        if (!re.test(trecho)) return trecho;
        const antes = manter?.exec(trecho)?.[1];
        return antes && !re.test(antes) ? antes : '';
      })
      .filter((trecho) => trecho.trim());
    if (!ficam.length) continue;
    let resto = ficam.join(', ');
    if (ficam[0] !== trechos[0]) resto = resto[0].toUpperCase() + resto.slice(1);
    saida.push(`${resto}${fim || '.'}`);
  }
  return arrumar(saida.join(' '));
}

/** Verbos de fala: o personagem calado não pode receber "fala para a câmera". */
export const MANDA_FALAR =
  /\b(say|says|said|saying|speak|speaks|speaking|spoke|talk|talks|talking|chat|chats|chatting|lip[- ]?sync\w*|lipsync\w*|mouths? the words?|delivers? the (?:line|lines))\b/i;
/** "She smiles and says …": a ação antes do verbo de fala fica ("She smiles"). */
export const ANTES_DE_FALAR = new RegExp(`^(.{8,}?)\\s+(?:and|while|as|then)\\s+(?=${MANDA_FALAR.source})`, 'i');
/** Negações que o Luma lê ao contrário (texto do roteirista, em inglês: o trecho sai). */
export const NEGA =
  /\b(no|not|without|never|nothing|none|neither|nor|don't|doesn't|isn't|aren't|won't|can't|cannot|devoid|missing)\b/i;

// ── texto da pessoa (em português, da linha do tempo): nunca perde trecho ────
//
// A origem decide, não um detector de idioma: o texto do roteirista é inglês e passa
// pela limpeza de sempre; o texto da pessoa (`textoDaPessoa`) não perde nada por
// negação nem por verbo de fala, e a tela avisa. "no" sozinho não é negação aqui: em
// português é "em + o" ("pedala no parque").

/** Negação em português. */
export const NEGA_PT =
  /(?<![\p{L}\p{N}])(?:sem|não|nao|nunca|nem|nada|nenhum|nenhuma|nenhuns|nenhumas|jamais)(?![\p{L}\p{N}])/iu;
/**
 * Negação inglesa sem ambiguidade com o português: as formas que o português não tem e
 * "no" antes de um substantivo inglês comum em pedido de vídeo ("no people around").
 */
export const NEGA_EN_INEQUIVOCA =
  /(?<![\p{L}\p{N}])(?:not|without|never|(?:don|doesn|isn|aren|won|can)['’]t|cannot|no (?:people|one|text|subtitles?|captions?|music|cuts?|watermarks?|logos|words|person|humans?|crowds?))(?![\p{L}\p{N}])/iu;
/** Verbos de fala em português (palavra inteira, sem acento e sem caixa). */
const FALA_PT = /(?<![\p{L}\p{N}])(?:fala|falam|falando|diz|dizem|dizendo|conversa|conversam|conversando)(?![\p{L}\p{N}])/u;
const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** O texto da pessoa nega algo (português, ou inglês sem ambiguidade). */
export const pessoaNega = (texto: string): boolean => NEGA_PT.test(texto) || NEGA_EN_INEQUIVOCA.test(texto);
/** O texto da pessoa pede que alguém fale (inglês ou português). */
export const pessoaPedeFala = (texto: string): boolean => MANDA_FALAR.test(texto) || FALA_PT.test(semAcento(texto));

// ── tempos dos cortes ────────────────────────────────────────────────────────

/**
 * Limites dos planos (0 … total) pela duração de cada um: soma diferente do total é
 * ajustada (sobra vai para o último, excesso é dividido na proporção), e cada plano
 * fica com pelo menos `minS` quando cabe. `casas` = 0 escreve segundos inteiros; com
 * mais planos que segundos, uma casa decimal. Sempre estritamente crescente, de 0 ao
 * total: o mínimo por plano é arredondado para baixo, para caber `n` vezes no total.
 */
export function limitesDosPlanos(duracoes: number[], total: number, minS: number, casas = 0): number[] {
  const n = duracoes.length;
  const passo = 10 ** (casas === 0 && total < n ? 1 : casas);
  const arred = (v: number) => Math.round(v * passo) / passo;
  const durs = duracoes.map((d) => (Number.isFinite(d) && d > 0 ? d : 1));
  const soma = durs.reduce((a, b) => a + b, 0);
  if (soma < total) durs[n - 1] += total - soma;
  else if (soma > total) for (let i = 0; i < n; i++) durs[i] = (durs[i] * total) / soma;
  const lim = [0];
  let acc = 0;
  for (let i = 0; i < n - 1; i++) {
    acc += durs[i];
    lim.push(arred(acc));
  }
  lim.push(arred(total));
  const m = Math.max(1 / passo, Math.min(minS, Math.floor((total / n) * passo) / passo));
  for (let i = 1; i < n; i++) lim[i] = Math.max(lim[i], arred(lim[i - 1] + m));
  for (let i = n - 1; i >= 1; i--) lim[i] = Math.min(lim[i], arred(lim[i + 1] - m));
  return lim;
}

const mmss = (s: number) => `00:${String(Math.round(s)).padStart(2, '0')}`;
const minusculaInicial = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

function listaEn(itens: string[]): string {
  if (itens.length <= 1) return itens.join('');
  return `${itens.slice(0, -1).join(', ')} and ${itens[itens.length - 1]}`;
}

/**
 * Linhas dos planos (geração com mais de um plano) na `sintaxe` dada: a da ficha, ou
 * 'nenhuma' quando a unidade passa do máximo de planos do modelo.
 */
function linhasDosPlanos(
  ficha: FichaDeVideo, sintaxe: SintaxeDeCorte, corpos: string[], duracoes: number[], total: number,
  formato?: '9:16' | '16:9',
): string[] {
  const n = corpos.length;
  const { plano_min_s } = ficha.cortes;
  switch (sintaxe) {
    case 'tempos': {
      const l = limitesDosPlanos(duracoes, total, plano_min_s);
      const cortes = l.slice(1, -1).map((s) => `${s}s`);
      return [
        `${n} shots with ${n === 2 ? 'a hard cut' : 'hard cuts'} at ${listaEn(cortes)}.`,
        ...corpos.map((c, i) => (i < n - 1 ? `${l[i]}–${l[i + 1]}s: ${c}` : `${l[i]}s–end: ${c}`)),
      ];
    }
    case 'blocos': {
      const l = limitesDosPlanos(duracoes, total, plano_min_s);
      return corpos.map((c, i) => `[${mmss(l[i])}-${mmss(l[i + 1])}] ${c}`);
    }
    case 'shots_sem_tempo':
      return corpos.map((c, i) => (i === 0 ? `Shot 1: ${c}` : `Shot ${i + 1}: cut to ${minusculaInicial(c)}`));
    case 'shots_com_tempo': {
      const l = limitesDosPlanos(duracoes, total, plano_min_s);
      return corpos.map((c, i) => `Shot ${i + 1} (${l[i]}–${l[i + 1]}s): ${c}${i < n - 1 ? ' Hard cut.' : ''}`);
    }
    case 'shots_hf': {
      const l = limitesDosPlanos(duracoes, total, plano_min_s, 1);
      return corpos.map((c, i) => `SHOT ${i + 1} (${l[i].toFixed(1)}s to ${l[i + 1].toFixed(1)}s): ${c}`);
    }
    case 'entao':
      return corpos.map((c, i) =>
        i === 0 ? c : `${i === n - 1 && n > 2 ? 'Finally' : 'Then'}, ${minusculaInicial(c)}`
      );
    case 'nenhuma':
    default: {
      // o modelo não documenta vários planos: o formato de antes do adaptador
      const l = limitesDosPlanos(duracoes, total, 1, 1);
      const cabecalho = noFormato(ficha.sem_negacao
        ? `One ${total}s vertical video composed of ${n} distinct scenes separated by instant hard cuts.`
        : `One continuous ${total}s vertical video composed of ${n} distinct scenes separated by HARD CUTS ` +
          '(instant scene change, no transitions, no morphing, no camera travel between scenes).', formato);
      return [
        cabecalho,
        ...corpos.map((c, i) =>
          i === 0
            ? `Scene 1 (0.0s to ${l[1].toFixed(1)}s), starting exactly from the provided start image: ${c}`
            : `Scene ${i + 1} (hard cut at ${l[i].toFixed(1)}s, until ${l[i + 1].toFixed(1)}s): ${c}`
        ),
      ];
    }
  }
}

/** Plano com a imagem inicial: a imagem já tem quem, onde e o visual; vai o que acontece. */
function corpoComImagem(p: PlanoDeCena): string {
  const quadro = [p.enquadramento, p.angulo].filter(Boolean).join(', ');
  return frases([quadro, p.acao, p.camera]);
}

/** Plano que nasce do texto: a cena inteira (o elenco e o look vão uma vez, no fim). */
function corpoDoTexto(p: PlanoDeCena): string {
  const quadro = [p.enquadramento, p.angulo].filter(Boolean).join(', ');
  const cena = p.descricao_completa || frases([p.sujeito, p.cenario, p.luz]);
  return frases([quadro, cena, p.acao, p.camera]);
}

/**
 * Corta no fim de frase até `max`; sem fim de frase na segunda metade, no último espaço
 * (ou quebra de linha) antes do teto: nunca no meio de palavra quando existe uma fronteira.
 * Sem espaço nenhum antes do teto (palavra gigante, texto sem espaços), corta seco no teto,
 * sem partir um caractere em dois. Texto que cabe volta igual; o que é cortado, em NFC.
 */
export function cortar(texto: string, max: number): string {
  if (texto.length <= max) return texto;
  if (max <= 0) return '';
  const t = texto.normalize('NFC');
  if (t.length <= max) return t;
  const cabe = t.slice(0, max + 1);
  let fim = -1;
  for (const m of cabe.matchAll(/[.!?](?=\s|$)/g)) {
    const e = (m.index ?? 0) + 1;
    if (e <= max) fim = e;
  }
  if (fim > max / 2) return t.slice(0, fim).trim();
  for (let i = max; i > 0; i--) {
    if (!/\s/.test(cabe[i])) continue;
    const ate = t.slice(0, i).trim();
    if (ate) return ate;
    break; // só espaço antes: não há palavra inteira para guardar
  }
  // sem fronteira: seco no teto, sem deixar meio par substituto (emoji, ideograma raro)
  const alto = t.charCodeAt(max - 1);
  return t.slice(0, alto >= 0xd800 && alto <= 0xdbff ? max - 1 : max);
}

/**
 * Avisos do envio: a tela mostra cada um sob o texto da cena ("O que vai para o
 * modelo"). Linguagem de tela, sem "prompt" nem contagem de caracteres. O modelo sem
 * ficha é "o modelo" (a genérica não tem nome de tela).
 */
const oModelo = (ficha: FichaDeVideo) => (ficha.ids.length ? `o ${ficha.nome}` : 'o modelo');
const maiuscula = (s: string) => s[0].toUpperCase() + s.slice(1);
export const AVISO_PLANOS = (ficha: FichaDeVideo) =>
  `${maiuscula(oModelo(ficha))} não faz vários planos numa geração: as cenas foram descritas uma a uma, com corte entre elas.`;
export const AVISO_FALA = 'Um trecho igual à narração saiu do texto: a fala entra pela narração.';
export const AVISO_CORTE = 'O texto foi encurtado para caber no limite do modelo.';
export const AVISO_AJUSTE = 'O pedido de refazer foi encurtado para caber no limite do modelo.';
export const AVISO_NEGACAO = (ficha: FichaDeVideo) =>
  `O pedido diz o que não quer, e ${oModelo(ficha)} entende negação ao contrário: diga o que quer ver na cena.`;
/** Texto da pessoa que pede fala numa cena com narração por cima (personagem calado). */
export const AVISO_PEDE_FALA =
  'O texto pede que alguém fale: nesta cena a fala entra pela narração, e o modelo pode mexer a boca.';

/**
 * A unidade de geração → o que vai ao modelo. `planos` em ordem; o primeiro parte da
 * imagem inicial quando há uma.
 */
export function promptDaCena(ficha: FichaDeVideo, planos: PlanoDeCena[], ctx: ContextoDaCena): EnvioDeCena {
  if (!planos.length) throw new Error('promptDaCena: unidade sem plano.');
  const avisos: string[] = [];
  const total = Math.max(1, Math.round(ctx.dur_s));
  const falas = [...planos.map((p) => p.fala), planos.map((p) => p.fala).join(' ')];
  let tirouFala = false;

  // o pedido do refazer, até metade do teto: o resto é da cena e das linhas fixas
  const ajusteInteiro = limpo(ctx.ajuste);
  const ajuste = cortar(ajusteInteiro, Math.floor(ficha.max_chars / 2));
  if (ajuste.length < ajusteInteiro.length) avisos.push(AVISO_AJUSTE);

  // limpeza de todo texto que veio do roteirista. A fala sai antes das palavras
  // evitadas: "plano premium" na fala deixaria de bater depois de tirar "premium".
  // `calado`: o verbo de fala sai (só do plano do apresentador; nunca do elenco e look).
  // `daPessoa` (a ação vinda da linha do tempo): fala igual à narração e palavras evitadas
  // saem como sempre, mas negação e verbo de fala ficam, com aviso de tela
  let pessoaNegou = false;
  let pessoaPediuFala = false;
  const limpar = (texto: string, calado: boolean, daPessoa = false): string => {
    const s = semFala(texto, falas);
    if (s.tirou) tirouFala = true;
    let t = semPalavras(s.texto, ficha.evitar_palavras);
    if (daPessoa) {
      if (calado && pessoaPedeFala(t)) pessoaPediuFala = true;
      if (ficha.sem_negacao && pessoaNega(t)) pessoaNegou = true;
      return t;
    }
    if (calado) t = semTrechos(t, MANDA_FALAR, ANTES_DE_FALAR);
    if (ficha.sem_negacao) t = semTrechos(t, NEGA);
    return t;
  };

  const cabeca: string[] = [];
  // a âncora vai com fotos no input ou sem elas: medido em 16/11/2026, @image_1 é o
  // quadro inicial também com reference_images no Kling 4.0
  if (ctx.comImagemInicial && ficha.ancora_imagem) cabeca.push(noFormato(ficha.ancora_imagem, ctx.formato));
  const nRefs = ficha.referencias ? Math.min(Math.max(0, Math.floor(ctx.referencias)), ficha.referencias.max) : 0;
  if (ficha.referencias && nRefs > 0) {
    const inicio = ficha.referencias.primeira_e_o_quadro && ctx.comImagemInicial ? 2 : 1;
    const porPapel = ficha.referencias.papeis ?? {};
    for (let n = inicio; n < inicio + nRefs; n++) {
      const papel = ctx.papeis_das_referencias?.[n - inicio] as keyof typeof porPapel | undefined;
      const linha = (papel && porPapel[papel]) || ficha.referencias.papel;
      cabeca.push(linha.replaceAll('{n}', String(n)));
    }
  }

  const doTexto = (i: number) => i > 0 || !ctx.comImagemInicial;
  const corpos = planos.map((p, i) => {
    // com o pedido do refazer, o plano 1 não diz enquadramento nem ângulo: o pedido pode
    // ter mudado o plano, e texto que contradiz a foto faz o modelo cortar
    const plano = i === 0 && ajuste ? { ...p, enquadramento: undefined, angulo: undefined } : p;
    return limpar(doTexto(i) ? corpoDoTexto(plano) : corpoComImagem(plano), p.calado ?? ctx.calado, ctx.textoDaPessoa === true);
  });
  if (planos.length === 1) {
    // sem duração nem proporção: as duas vão como parâmetro da chamada
    if (ficha.cortes.plano_unico) cabeca.push(noFormato(ficha.cortes.plano_unico, ctx.formato));
    if (corpos[0]) cabeca.push(corpos[0]);
  } else {
    // passou do máximo de planos do modelo: o formato de antes, nunca a sintaxe dele. Um
    // aviso só para os dois casos (sintaxe 'nenhuma' ou planos demais)
    const passou = planos.length > ficha.cortes.max_planos;
    if (ficha.cortes.sintaxe === 'nenhuma' || passou) avisos.push(AVISO_PLANOS(ficha));
    const sintaxe = passou ? 'nenhuma' : ficha.cortes.sintaxe;
    cabeca.push(...linhasDosPlanos(ficha, sintaxe, corpos, planos.map((p) => p.dur_s), total, ctx.formato));
  }
  if (planos.some((_, i) => doTexto(i))) {
    // o elenco do roteirista já termina em ponto: sem ele, "frame.." no envio (df637df7, 17/11)
    const elencoLimpo = limpo(ctx.elenco).replace(/[.!?…;:,\s]+$/, '');
    const elenco = limpar(elencoLimpo ? `Recurring cast, identical in every scene: ${elencoLimpo}.` : '', false);
    const look = limpar(limpo(ctx.look), false);
    if (elenco) cabeca.push(elenco);
    if (look) cabeca.push(look);
  }
  if (tirouFala) avisos.push(AVISO_FALA);
  if (pessoaPediuFala) avisos.push(AVISO_PEDE_FALA);

  // o fim protegido: silêncio (da unidade), ajuste e linhas fixas nunca são cortados
  const fim: string[] = [];
  if (ctx.calado && ficha.silencio) fim.push(ficha.silencio);
  if (ajuste) {
    fim.push(ajuste);
    // o pedido do refazer chega em inglês (editPromptEnglish): o teste de sempre
    if (ficha.sem_negacao && NEGA.test(ajuste)) avisos.push(AVISO_NEGACAO(ficha));
  }
  if (ficha.sem_negacao && pessoaNegou && !avisos.includes(AVISO_NEGACAO(ficha))) avisos.push(AVISO_NEGACAO(ficha));
  // as da imagem só com imagem inicial. As de pessoa só quando a cena tem gente: no texto da
  // pessoa (linha do tempo), pela marcação da cena; no plano do roteirista também pelo texto
  // em inglês, porque ali `with_character` marca só o personagem principal e um figurante
  // ficaria sem a linha. Antes ia sempre no roteirista, e a moto sem ninguém do df637df7
  // (17/11) levou "Faces and body proportions…"
  const temGente = ctx.calado === true || planos.some((p) => p.com_personagem === true || p.calado === true) ||
    (ctx.textoDaPessoa !== true &&
      citaPessoaEmIngles([ctx.elenco, ajuste, ...planos.flatMap((p) => [p.acao, p.descricao_completa])].join(' ')));
  fim.push(...linhasFixasDe(ficha, { comImagem: ctx.comImagemInicial, comPessoa: temGente }));

  const textoDoFim = fim.join('\n');
  // reserva: o que quem chama acrescenta depois (o safePrompt da moderação)
  const reserva = Math.max(0, Math.floor(ctx.reserva_chars ?? 0));
  const espaco = ficha.max_chars - reserva - (textoDoFim ? textoDoFim.length + 1 : 0);
  const textoDaCabeca = cabeca.filter(Boolean).join('\n');
  const cabecaCortada = cortar(textoDaCabeca, espaco);
  if (cabecaCortada.length < textoDaCabeca.length) avisos.push(AVISO_CORTE);
  const prompt = [cabecaCortada, textoDoFim].filter(Boolean).join('\n');

  // com cortes, o negativo não pode pedir para evitar corte (lista oficial do Wan)
  let negativo = ficha.negativo ?? undefined;
  if (negativo && planos.length > 1) {
    negativo = negativo.split(',').map((s) => s.trim()).filter((s) => s && !/\bcuts?\b/i.test(s)).join(', ');
  }

  return {
    shot: planos[0].idx,
    membros: planos.map((p) => p.idx),
    modelo: ctx.modelo ?? ficha.ids[0] ?? '',
    dur_s: total,
    prompt,
    ...(negativo ? { negativo } : {}),
    parametros: { ...ficha.parametros },
    avisos,
  };
}

// ── o texto da pessoa na faixa ideal (17/11/2026) ────────────────────────────
//
// A faixa da ficha mede o prompt final; o texto da pessoa é só uma parte dele. O
// acréscimo é medido no próprio adaptador e segue a cena (com ou sem imagem, pessoa e fala
// narrada); no pior caso é a mesma medida de `reservaDoPedido`, em limites-de-texto.ts, que
// importa este arquivo: por isso não há import de volta.

/** Sem ponto no fim: o adaptador acrescenta o ponto, e ele entra no acréscimo (o pior caso). */
const SENTINELA_DO_ENVIO = 'Q';
/** A cena de um plano não escreve a duração (ela vai na chamada): qualquer uma mede igual. */
const DURACAO_DO_ENVIO = 5;

/**
 * O começo, o formato e quem está na cena (`comImagem`: de um quadro ou do fim da cena
 * anterior). `calado` e `comPessoa`: true ou false = o caso exato; ausente = o pior caso.
 */
export interface ContextoDoEnvio {
  comImagem: boolean;
  formato?: ContextoDaCena['formato'];
  /** pessoa em cena com fala narrada por cima: a linha de boca fechada (`silencio`) */
  calado?: boolean;
  /**
   * há pessoa em cena, com ou sem fala: as `linhas_fixas_com_pessoa`. `calado: true` vale como
   * pessoa em cena; sem pessoa (`false`), ninguém fica de boca fechada (`calado` ausente = false)
   */
  comPessoa?: boolean;
}

/** As cenas que o contexto admite: cada par (calado, pessoa) possível, só os exatos quando vierem. */
function casosDoEnvio(opts: Pick<ContextoDoEnvio, 'calado' | 'comPessoa'>): { calado: boolean; comPessoa: boolean }[] {
  const pessoa = opts.calado === true ? true : opts.comPessoa;
  const casos: { calado: boolean; comPessoa: boolean }[] = [];
  for (const comPessoa of pessoa === undefined ? [false, true] : [pessoa]) {
    const calados = opts.calado === undefined ? (comPessoa ? [false, true] : [false]) : [opts.calado];
    for (const calado of calados) casos.push({ calado, comPessoa });
  }
  return casos;
}

/**
 * As fotos que guiam a cena no pior caso (a ficha cita cada uma pelo papel: só a linha do tempo
 * as manda, ex.: Grok R2V): o máximo de fotos, todas com a linha de papel mais longa. Ficha sem
 * linhas por papel (o Kling 4.0 recebe as do apresentador pelo roteiro): nenhuma.
 */
export function fotosNoPiorCaso(ficha: FichaDeVideo): { referencias: number; papeis_das_referencias?: string[] } {
  const papeis = ficha.referencias?.papeis ?? {};
  const maisLonga = (Object.keys(papeis) as (keyof typeof papeis)[])
    .sort((a, b) => (papeis[b]?.length ?? 0) - (papeis[a]?.length ?? 0))[0];
  return ficha.referencias && maisLonga
    ? { referencias: ficha.referencias.max, papeis_das_referencias: Array(ficha.referencias.max).fill(maisLonga) }
    : { referencias: 0 };
}

/**
 * Quanto o adaptador acrescenta ao texto da pessoa numa cena de UM plano: âncora da imagem,
 * linha de plano único, ponto final, silêncio e linhas fixas (as de imagem e as de pessoa no
 * contexto). Com `calado` e `comPessoa`, o caso exato; sem eles, o maior entre os casos
 * possíveis. Medido com a ficha sem teto, para o corte não esconder nada.
 */
export function acrescimoDoEnvio(ficha: FichaDeVideo, opts: ContextoDoEnvio): number {
  const semTeto: FichaDeVideo = { ...ficha, max_chars: Number.MAX_SAFE_INTEGER };
  let acrescimo = 0;
  for (const caso of casosDoEnvio(opts)) {
    const prompt = promptDeUmPlano(semTeto, SENTINELA_DO_ENVIO, opts, caso);
    acrescimo = Math.max(acrescimo, prompt.length - SENTINELA_DO_ENVIO.length);
  }
  return acrescimo;
}

/** O prompt de uma cena de um plano com `acao` como o texto da pessoa, como o motor da linha do tempo envia. */
function promptDeUmPlano(
  ficha: FichaDeVideo,
  acao: string,
  opts: ContextoDoEnvio,
  { calado, comPessoa }: { calado: boolean; comPessoa: boolean },
): string {
  return promptDaCena(
    ficha,
    [{ idx: 1, dur_s: DURACAO_DO_ENVIO, acao, descricao_completa: '', com_personagem: comPessoa, calado, fala: '' }],
    {
      // as fotos no pior caso, como a reserva do pedido conta
      dur_s: DURACAO_DO_ENVIO, comImagemInicial: opts.comImagem, ...fotosNoPiorCaso(ficha), elenco: '', look: '', calado,
      // como o motor da linha do tempo envia
      textoDaPessoa: true,
      ...(opts.formato ? { formato: opts.formato } : {}),
    },
  ).prompt;
}

/**
 * O teto do texto da pessoa para o prompt final caber no máximo da faixa: `faixa.max −
 * acréscimo`, nunca abaixo de 0. Não sobe para o mínimo: se o acréscimo come a faixa,
 * devolve o que sobra (pode ser 0), e quem usa trata 0 como sem faixa. Com `calado` e
 * `comPessoa`, a conta da cena; sem eles, o pior caso (o Melhorar e o roteirista).
 */
export function tetoDoTextoNoEnvio(
  ficha: FichaDeVideo,
  faixa: Pick<FaixaIdeal, 'min' | 'max'>,
  opts: ContextoDoEnvio,
): number {
  return Math.max(0, faixa.max - acrescimoDoEnvio(ficha, opts));
}

/** O piso do texto da pessoa para o prompt final chegar ao mínimo da faixa, nunca abaixo de 0. */
export function pisoDoTextoNoEnvio(
  ficha: FichaDeVideo,
  faixa: Pick<FaixaIdeal, 'min' | 'max'>,
  opts: ContextoDoEnvio,
): number {
  return Math.max(0, faixa.min - acrescimoDoEnvio(ficha, opts));
}

// ── o estilo da referência na cena (17/11/2026) ──────────────────────────────
//
// Fase 1 do vídeo de referência: o estilo lido do vídeo (estilo-da-referencia.ts, listas
// fechadas) entra só pelo texto da cena, em todo modelo. `estiloNaCena` decide, por código e
// sem IA, o trecho em inglês que vai ao modelo e o que fica de fora, com o motivo de tela.
// O texto da pessoa manda: entra inteiro, primeiro, e o que ela já escreveu sobre câmera, luz,
// enquadramento ou cortes vence o estilo. Quem chama junta os dois com `textoComEstilo`.

/** Campo do estilo: os três do plano e o ritmo (do vídeo inteiro). */
export type CampoDoEstilo = CampoDoPlano | 'ritmo';

/**
 * Vocabulário do estilo em inglês, uma frase curta por valor das listas fechadas, nos termos de
 * cinema das fichas (push in, pull out, orbit, handheld, locked-off, close-up, wide shot).
 * `Record` da lista: valor novo na lista sem frase aqui quebra a checagem de tipos. Nenhuma
 * frase nega, pede fala ou usa palavra que alguma ficha manda evitar (teste em
 * estilo-na-cena_test.ts). A frase de câmera já é a forma mais curta: é ela que entra como o
 * mínimo combinado.
 */
export const FRASE_DA_CAMERA: Record<Camera, string> = {
  parada: 'Locked-off static camera.',
  na_mao: 'Handheld camera.',
  avanca: 'Slow push in.',
  recua: 'Slow pull out.',
  acompanha_de_lado: 'Camera tracks alongside the subject.',
  panoramica: 'Slow pan across the scene.',
  sobe: 'Camera rises slowly.',
  desce: 'Camera descends slowly.',
  gira_em_volta: 'Slow orbit around the subject.',
};

export const FRASE_DA_LUZ: Record<Luz, string> = {
  natural_suave: 'Soft natural light.',
  natural_de_lado: 'Natural side light.',
  contraluz: 'Backlit.',
  dura: 'Hard direct light.',
  estudio: 'Studio lighting.',
  hora_dourada: 'Warm golden-hour light.',
  noturna: 'Night lighting.',
};

export const FRASE_DO_ENQUADRAMENTO: Record<Enquadramento, string> = {
  detalhe: 'Extreme close-up.',
  plano_fechado: 'Close-up framing.',
  plano_medio: 'Medium shot.',
  plano_aberto: 'Wide shot.',
};

/**
 * `tomada_unica` nunca vai: na cena de um plano a ficha já manda a linha de plano único, e na
 * de vários planos ela contradiria os cortes. Fica no mapa para a lista estar completa.
 */
export const FRASE_DO_RITMO: Record<Ritmo, string> = {
  tomada_unica: 'One continuous shot.',
  cortes_calmos: 'Unhurried cuts between shots.',
  cortes_secos_rapidos: 'Quick hard cuts between shots.',
  transicoes_suaves: 'Smooth transitions between shots.',
};

const FRASES_DO_PLANO: Record<CampoDoPlano, Record<string, string>> = {
  camera: FRASE_DA_CAMERA,
  luz: FRASE_DA_LUZ,
  enquadramento: FRASE_DO_ENQUADRAMENTO,
};

/**
 * Palavras que mostram que o texto da pessoa já fala do campo: palavra inteira ou expressão,
 * comparadas sem acento, sem caixa e sem pontuação ("close-up" = "close up"). Listas largas de
 * propósito: na dúvida, o texto dela ganha e o campo do estilo fica de fora. Português, mais os
 * termos de cinema em inglês que a pessoa costuma escrever. Limites conhecidos (sempre para o
 * lado de não acrescentar): "olha para a câmera" conta como câmera; "aproxima", "afasta" e
 * "acompanha" contam mesmo quando quem se move é o sujeito; "detalhes", "quadro" e "plano"
 * contam como enquadramento; "sol", "manhã", "tarde" e "noite" contam como luz; "corte" e
 * "tomada" contam como ritmo. Fica fora o que descreve o objeto, não a luz da cena ("brilho",
 * "reflexo", "claro", "escuro") e "na mão" (segurar algo na mão é comum em cena de produto).
 */
export const PALAVRAS_DO_CAMPO: Record<CampoDoEstilo, readonly string[]> = {
  camera: [
    'câmera', 'câmeras', 'camera', 'cameras', 'travelling', 'traveling', 'zoom', 'aproxima', 'aproximam', 'aproximando',
    'aproximar', 'aproximação', 'afasta', 'afastam', 'afastando', 'afastar', 'afastamento', 'panorâmica', 'panorâmicas', 'panorâmico', 'pan', 'drone', 'órbita', 'orbita',
    'orbitando', 'orbitar', 'plongée', 'contra-plongée', 'contraplongée', 'ângulo', 'ângulos', 'ponto de vista', 'pov',
    'vista aérea', 'aérea', 'aéreo', 'tripé', 'steadicam', 'gimbal', 'dolly', 'grua', 'filma', 'filmado', 'filmada',
    'filmando', 'filmagem', 'handheld', 'tracking', 'tilt', 'orbit', 'push in', 'pull out', 'pull back', 'crane',
    'plano fixo', 'vista de cima', 'de cima para baixo', 'flat lay', 'sem movimento',
  ],
  luz: [
    'luz', 'luzes', 'iluminação', 'iluminado', 'iluminada', 'iluminados', 'iluminadas', 'ilumina', 'iluminam',
    'iluminando', 'contraluz', 'contra-luz', 'sombra', 'sombras', 'silhueta', 'penumbra', 'escuridão', 'pôr do sol',
    'nascer do sol', 'amanhecer', 'anoitecer', 'entardecer', 'manhã', 'tarde', 'hora dourada', 'noite', 'noturna',
    'noturno', 'madrugada', 'crepúsculo', 'luar', 'sol', 'ensolarado', 'ensolarada', 'nublado', 'nublada', 'neon',
    'flash', 'holofote', 'holofotes', 'refletor', 'light', 'lights', 'lighting', 'lit', 'backlit', 'backlight',
    'shadow', 'shadows', 'sunset', 'sunrise', 'golden hour', 'night', 'sunlight', 'moonlight', 'luminoso',
    'luminosa',
  ],
  enquadramento: [
    'enquadramento', 'enquadrado', 'enquadrada', 'enquadra', 'plano', 'planos', 'primeiro plano', 'plano fechado',
    'plano aberto', 'plano médio', 'plano geral', 'plano americano', 'plano detalhe', 'close', 'closes', 'close-up',
    'closeup', 'detalhe', 'detalhes', 'macro', 'de perto', 'de longe', 'quadro', 'grande angular', 'lente',
    'teleobjetiva', 'framing', 'framed', 'wide shot', 'medium shot', 'long shot', 'corpo inteiro',
  ],
  ritmo: [
    'corte', 'cortes', 'transição', 'transições', 'tomada', 'tomadas', 'plano-sequência', 'cut', 'cuts', 'transition',
    'transitions',
  ],
};

/**
 * Expressões comuns de cena de produto que contêm uma palavra das listas sem falar do campo
 * ("café cai em câmera lenta", "café da manhã", "plano de fundo branco", "tábua de corte"):
 * saem do texto antes da conferência, para a tela não dar um motivo falso.
 */
export const NAO_FALAM_DO_CAMPO: readonly string[] = [
  'câmera lenta', 'camera lenta', 'câmera fotográfica', 'camera fotografica', 'café da manhã', 'óculos de sol',
  'protetor solar', 'refrigerante light', 'plano de fundo', 'prato plano', 'quadro na parede', 'tábua de corte',
  'na tomada', 'creme noturno', 'paleta de sombras', 'sombra de olho', 'sombra para olhos', 'detalhes em',
  'detalhe em',
];
const NAO_FALAM_NORMAIS = NAO_FALAM_DO_CAMPO.map(normal);

const PALAVRAS_NORMAIS: Record<CampoDoEstilo, string[]> = {
  camera: PALAVRAS_DO_CAMPO.camera.map(normal),
  luz: PALAVRAS_DO_CAMPO.luz.map(normal),
  enquadramento: PALAVRAS_DO_CAMPO.enquadramento.map(normal),
  ritmo: PALAVRAS_DO_CAMPO.ritmo.map(normal),
};

/** O texto da pessoa já fala do campo (`PALAVRAS_DO_CAMPO`, palavra inteira, sem acento e sem caixa). */
export function pessoaJaEscreveu(texto: string, campo: CampoDoEstilo): boolean {
  let t = ` ${normal(texto)} `;
  for (const e of NAO_FALAM_NORMAIS) t = t.split(` ${e} `).join('  ');
  return PALAVRAS_NORMAIS[campo].some((p) => p && t.includes(` ${p} `));
}

/**
 * O texto da cena com o trecho do estilo: o da pessoa inteiro, e o trecho depois. Separador:
 * um espaço quando o texto da pessoa já termina em pontuação; senão, ponto e espaço ("… na
 * mesa. Slow push in."). O ponto não pesa na conta de `estiloNaCena` (que reserva 1 caractere):
 * sem o estilo, o adaptador poria o mesmo ponto no fim (ele está no acréscimo), e o trecho do
 * estilo já termina em ponto. Trecho vazio = o texto da pessoa, igual.
 */
export function textoComEstilo(textoDaPessoa: string, trecho: string): string {
  if (!trecho) return textoDaPessoa;
  // vírgula, ponto e vírgula ou dois-pontos no fim viram ponto: "diz: Slow push in." pareceria fala
  const pessoa = textoDaPessoa.trimEnd().replace(/\s*[,;:]+$/, '');
  if (!pessoa) return trecho;
  return /[.!?…]["'”’)\]]*$/.test(pessoa) ? `${pessoa} ${trecho}` : `${pessoa}. ${trecho}`;
}

const ARTIGO_DO_CAMPO: Record<CampoDoEstilo, string> = { camera: 'a', luz: 'a', enquadramento: 'o', ritmo: 'o' };

/** Os motivos de `fora`, em linguagem de tela: um por campo que não entrou. */
export const MOTIVO_DO_ESTILO = {
  quadro: (c: CampoDoEstilo) => `${NOME_DO_CAMPO[c]}: o quadro inicial já define.`,
  jaEscreveu: (c: CampoDoEstilo) =>
    `${NOME_DO_CAMPO[c]}: você já escreveu ${ARTIGO_DO_CAMPO[c]} ${NOME_DO_CAMPO[c].toLowerCase()} no texto.`,
  naoAceita: (c: CampoDoEstilo) => `${NOME_DO_CAMPO[c]}: este modelo não aceita essa instrução.`,
  /** o modelo tem faixa neste começo de cena e o campo passaria dela; a palavra é a da régua da tela */
  naoCabeNaFaixa: (c: CampoDoEstilo, sugerido: boolean) =>
    `${NOME_DO_CAMPO[c]}: passaria do tamanho ${sugerido ? 'sugerido' : 'ideal'} para este modelo.`,
  /** passaria do máximo do modelo (ou, sem faixa, do que cabe nele) */
  naoCabeNoLimite: (c: CampoDoEstilo) => `${NOME_DO_CAMPO[c]}: não cabe no limite deste modelo.`,
  umPlano: () => `${NOME_DO_CAMPO.ritmo}: esta cena tem um plano só.`,
  semCorte: () => `${NOME_DO_CAMPO.ritmo}: a referência não tem corte, e esta cena tem mais de um plano.`,
  /** com vários planos o adaptador sempre corta seco: transição suave contradiria o prompt */
  cortaSeco: () => `${NOME_DO_CAMPO.ritmo}: este modelo corta seco entre os planos.`,
  /** girar em volta a partir da foto obriga o modelo a inventar o lado que ela não mostra */
  giroComImagem: () => `${NOME_DO_CAMPO.camera}: girar em volta pede o lado que a foto não mostra.`,
} as const;

/** A frase cabe na ficha: nenhuma palavra que ela manda evitar e, no modelo que lê negação ao contrário, nenhuma negação. */
function fichaAceita(ficha: FichaDeVideo, frase: string): boolean {
  if (ficha.sem_negacao && NEGA.test(frase)) return false;
  return !ficha.evitar_palavras.some((p) =>
    p && new RegExp(`(^|[^\\p{L}\\p{N}])${escapar(p)}(?=$|[^\\p{L}\\p{N}])`, 'iu').test(frase)
  );
}

/** O plano do estilo pelo índice (base 0); fora do intervalo, o último plano. null = estilo sem plano. */
function planoDoEstilo(estilo: EstiloDaReferencia, indice: number): PlanoDaReferencia | null {
  const planos = Array.isArray(estilo.planos) ? estilo.planos : [];
  if (!planos.length) return null;
  const i = Number.isFinite(indice) ? Math.floor(indice) : -1;
  return planos[i >= 0 && i < planos.length ? i : planos.length - 1];
}

/** Em todo caso de cena que o contexto admite, o prompt com este texto cabe no máximo do modelo sem corte. */
function cabeNoModelo(ficha: FichaDeVideo, texto: string, opts: ContextoDoEnvio): boolean {
  const semTeto: FichaDeVideo = { ...ficha, max_chars: Number.MAX_SAFE_INTEGER };
  return casosDoEnvio(opts).every((caso) => promptDeUmPlano(semTeto, texto, opts, caso).length <= ficha.max_chars);
}

/** O começo, o formato e quem está na cena, mais o plano do estilo que vale para ela. */
export interface CenaDoEstilo {
  /** índice (base 0) do plano do estilo que vale para esta cena: `planoDaCena(estilo, ordem)` de quem chama */
  plano: number;
  comImagem: boolean;
  formato?: '9:16' | '16:9';
  calado?: boolean;
  comPessoa?: boolean;
  /** quantos planos a cena tem numa geração; ausente = 1 */
  planosDaCena?: number;
}

/** A ordem do trecho: enquadramento, câmera, luz e cortes, como se descreve um plano. */
const ORDEM_DO_TRECHO: readonly CampoDoEstilo[] = ['enquadramento', 'camera', 'luz', 'ritmo'];
/** A ordem de `fora` e de quem sai primeiro quando não cabe no máximo: a da prioridade. */
const ORDEM_DA_PRIORIDADE: readonly CampoDoEstilo[] = [...CAMPOS_DO_PLANO, 'ritmo'];

/**
 * A parte do estilo da referência que vai ao modelo nesta cena (`texto`, em inglês, exatamente
 * como vai; '' = nada) e o motivo de cada campo que ficou de fora (`fora`, um por campo, na
 * ordem câmera, luz, enquadramento, ritmo). Campo null no estilo não entra e não gera motivo.
 *
 * - O texto da pessoa entra inteiro e primeiro; quem chama acrescenta o trecho com
 *   `textoComEstilo`. O estilo ocupa o que sobra até o teto do texto no envio
 *   (`tetoDoTextoNoEnvio` na faixa ideal do começo; sem faixa, `max_chars − acréscimo`):
 *   teto − texto da pessoa − 1 (o separador).
 * - Prioridade: câmera, luz, enquadramento e, com mais de um plano na geração, o ritmo; cada
 *   um entra se ainda couber na sobra, e o que não couber sai com o motivo.
 * - Com imagem inicial, só a câmera: o quadro já define luz e enquadramento.
 * - O texto da pessoa manda: campo de que ela já fala (`pessoaJaEscreveu`) fica de fora.
 * - A câmera é o mínimo combinado: quando ela não cabe na sobra (inclusive com o texto da
 *   pessoa acima do teto), entra mesmo assim, sozinha, se o prompt final ainda couber no
 *   máximo do modelo; os outros campos ficam de fora. Se nem ela cabe, ela sai e os outros
 *   ainda tentam a sobra. Com imagem, "gira em volta" não entra (inventaria o lado que a foto
 *   não mostra).
 * - Ritmo: numa cena de um plano não entra (`tomada_unica` não gera nada: a ficha já manda a
 *   linha de plano único); com vários planos, os cortes entram se couberem, e a tomada única e
 *   as transições suaves saem com motivo (o adaptador corta seco). Ainda não há envio de vários
 *   planos com estilo: o teto e a conferência do máximo medem uma cena de um plano, então
 *   `planosDaCena > 1` só deve ser ligado depois de medir esse envio.
 * - Frase com palavra que a ficha manda evitar, ou negação no modelo que a lê ao contrário:
 *   o campo sai ("este modelo não aceita essa instrução"). Hoje nenhuma frase esbarra nisso.
 *
 * Pura: não chama IA, não lê relógio. `plano` fora do intervalo vale como o último plano.
 */
export function estiloNaCena(
  ficha: FichaDeVideo,
  textoDaPessoa: string,
  estilo: EstiloDaReferencia,
  cena: CenaDoEstilo,
): { texto: string; fora: string[] } {
  const opts: ContextoDoEnvio = {
    comImagem: cena.comImagem,
    ...(cena.formato ? { formato: cena.formato } : {}),
    ...(cena.calado !== undefined ? { calado: cena.calado } : {}),
    ...(cena.comPessoa !== undefined ? { comPessoa: cena.comPessoa } : {}),
  };
  const faixaDaFicha = faixaIdealDe(ficha, cena.comImagem ? 'cena_com_imagem' : 'cena_sem_imagem');
  // teto 0 (o acréscimo come a faixa) vale como sem faixa, como manda `tetoDoTextoNoEnvio`
  const tetoDaFaixa = faixaDaFicha ? tetoDoTextoNoEnvio(ficha, faixaDaFicha, opts) : 0;
  const faixa = tetoDaFaixa > 0 ? faixaDaFicha : null;
  const teto = faixa ? tetoDaFaixa : Math.max(0, ficha.max_chars - acrescimoDoEnvio(ficha, opts));
  const naoCabe = faixa
    ? (c: CampoDoEstilo) => MOTIVO_DO_ESTILO.naoCabeNaFaixa(c, faixa.certeza === 'baixa')
    : MOTIVO_DO_ESTILO.naoCabeNoLimite;

  const entra = new Map<CampoDoEstilo, string>();
  const fora = new Map<CampoDoEstilo, string>();
  let sobra = Math.max(0, teto - textoDaPessoa.length - 1);
  // a câmera entrou como o mínimo, fora da sobra: nada mais entra
  let soACamera = false;
  const ocupar = (campo: CampoDoEstilo, frase: string): boolean => {
    const custo = frase.length + (entra.size ? 1 : 0);
    if (soACamera || custo > sobra) return false;
    entra.set(campo, frase);
    sobra -= custo;
    return true;
  };

  const plano = planoDoEstilo(estilo, cena.plano);
  for (const campo of CAMPOS_DO_PLANO) {
    const valor = plano?.[campo] ?? null;
    // só valor da lista: estilo que não passou por normalizarEstilo não põe "toString" no prompt
    const mapa = FRASES_DO_PLANO[campo];
    const frase = valor !== null && Object.hasOwn(mapa, valor) ? mapa[valor] : undefined;
    if (!frase) continue;
    if (cena.comImagem && campo !== 'camera') fora.set(campo, MOTIVO_DO_ESTILO.quadro(campo));
    else if (cena.comImagem && valor === 'gira_em_volta') fora.set(campo, MOTIVO_DO_ESTILO.giroComImagem());
    else if (pessoaJaEscreveu(textoDaPessoa, campo)) fora.set(campo, MOTIVO_DO_ESTILO.jaEscreveu(campo));
    else if (!fichaAceita(ficha, frase)) fora.set(campo, MOTIVO_DO_ESTILO.naoAceita(campo));
    else if (ocupar(campo, frase)) continue;
    else if (campo === 'camera') {
      // o mínimo combinado: a frase de câmera, sozinha, se o prompt final couber no máximo do
      // modelo; se não couber, sai já aqui e os outros campos ainda tentam a sobra
      if (cabeNoModelo(ficha, textoComEstilo(textoDaPessoa, frase), opts)) {
        entra.set('camera', frase);
        soACamera = true;
      } else fora.set(campo, MOTIVO_DO_ESTILO.naoCabeNoLimite(campo));
    } else fora.set(campo, naoCabe(campo));
  }

  const ritmo = estilo.ritmo ?? null;
  const planosDaCena = Number.isFinite(cena.planosDaCena) ? Math.floor(cena.planosDaCena as number) : 1;
  if (ritmo && Object.hasOwn(FRASE_DO_RITMO, ritmo)) {
    const frase = FRASE_DO_RITMO[ritmo];
    if (planosDaCena <= 1) {
      if (ritmo !== 'tomada_unica') fora.set('ritmo', MOTIVO_DO_ESTILO.umPlano());
    } else if (ritmo === 'tomada_unica') fora.set('ritmo', MOTIVO_DO_ESTILO.semCorte());
    else if (ritmo === 'transicoes_suaves') fora.set('ritmo', MOTIVO_DO_ESTILO.cortaSeco());
    else if (pessoaJaEscreveu(textoDaPessoa, 'ritmo')) fora.set('ritmo', MOTIVO_DO_ESTILO.jaEscreveu('ritmo'));
    else if (!fichaAceita(ficha, frase)) fora.set('ritmo', MOTIVO_DO_ESTILO.naoAceita('ritmo'));
    else if (!ocupar('ritmo', frase)) fora.set('ritmo', naoCabe('ritmo'));
  }

  const trecho = () => ORDEM_DO_TRECHO.filter((c) => entra.has(c)).map((c) => entra.get(c)).join(' ');
  // a conferência no máximo do modelo, montando o prompt como o motor monta: sai o de menor
  // prioridade até caber (só a câmera mínima chega aqui; a sobra já respeita a faixa)
  for (const campo of [...ORDEM_DA_PRIORIDADE].reverse()) {
    if (!entra.size || cabeNoModelo(ficha, textoComEstilo(textoDaPessoa, trecho()), opts)) break;
    if (!entra.has(campo)) continue;
    entra.delete(campo);
    fora.set(campo, MOTIVO_DO_ESTILO.naoCabeNoLimite(campo));
  }

  return {
    texto: trecho(),
    fora: ORDEM_DA_PRIORIDADE.filter((c) => fora.has(c)).map((c) => fora.get(c) as string),
  };
}

/**
 * Campos que o motor preenche pelo template (mídia, texto, duração, formato): a
 * ficha nunca os troca. O resto dos parâmetros da ficha entra por cima do input.
 */
export const CAMPOS_DO_MOTOR: ReadonlySet<string> = new Set([
  'prompt', 'negative_prompt', 'image', 'images', 'start_image', 'end_image', 'last_frame', 'last_frame_image',
  'first_frame_image', 'middle_images', 'reference_images', 'reference_image', 'base_video', 'video',
  'duration', 'resolution', 'quality', 'mode', 'aspect_ratio', 'task',
]);

/** Input do template + parâmetros da ficha (sem tocar no que o motor preenche). */
export function fundirParametros(
  input: Record<string, unknown>,
  parametros: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const out = { ...input };
  for (const [chave, valor] of Object.entries(parametros ?? {})) {
    if (CAMPOS_DO_MOTOR.has(chave) || valor === undefined) continue;
    out[chave] = valor;
  }
  return out;
}

/**
 * Prompt da correção de cena (vídeo → vídeo) no molde da ficha do modelo de edição;
 * sem molde, o texto de sempre. `{pedido}` no meio da frase começa em minúscula.
 */
export function promptDeEdicao(ficha: FichaDeVideo, pedido: string): string {
  const molde = ficha.molde.edicao ?? fichaDe(null).molde.edicao ?? '{pedido}';
  const p = limpo(pedido).replace(/[.!?;,\s]+$/, '');
  const noMeio = molde.indexOf('{pedido}') > 0;
  const pedidoNoMolde = noMeio ? minusculaInicial(p) : p;
  // função: "$&" ou "$'" no pedido não podem virar padrão de substituição
  const texto = molde.replaceAll('{pedido}', () => pedidoNoMolde);
  // no fim de frase ou de palavra (sem espaço antes do teto, corta seco)
  return cortar(texto, Math.min(ficha.max_chars, 1000));
}
