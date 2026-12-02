// _shared/estilo-da-referencia.ts — o estilo lido de um vídeo de referência
// (docs/video-referencia-por-link.md). A pessoa cola o link de um vídeo, a IA
// inclusa assiste e devolve SÓ o estilo: por plano, enquadramento, movimento de
// câmera e luz; no geral, o ritmo de corte.
//
// Regras deste arquivo:
// - listas fechadas: todo valor é um id desta lista. O que a IA devolver fora
//   dela não entra (vai para `fora`). É o que deixa o adaptador resumir o estilo
//   por código e trocar de modelo sem nova chamada de IA;
// - nada de conteúdo do original: não há campo para nome, fala, texto de tela,
//   logo, rosto ou cenário. A referência dá estilo, não conteúdo;
// - o rótulo em português é o que a tela mostra. O termo em inglês de cada
//   valor mora no adaptador do envio (FRASE_DA_CAMERA e afins em prompt-de-cena.ts), não daqui;
// - a marca nunca entra no visual: aqui não existe paleta.
//
// Sem imports: o mesmo arquivo é copiado em src/lib/estilo-da-referencia.ts e um
// teste confere que as duas cópias são iguais.

export const ENQUADRAMENTOS = {
  detalhe: 'Detalhe',
  plano_fechado: 'Plano fechado',
  plano_medio: 'Plano médio',
  plano_aberto: 'Plano aberto',
} as const;

export const CAMERAS = {
  parada: 'parada',
  na_mao: 'na mão',
  avanca: 'avança',
  recua: 'recua',
  acompanha_de_lado: 'acompanha de lado',
  panoramica: 'gira no eixo',
  sobe: 'sobe',
  desce: 'desce',
  gira_em_volta: 'gira em volta',
} as const;

export const LUZES = {
  natural_suave: 'natural suave',
  natural_de_lado: 'natural de lado',
  contraluz: 'contraluz',
  dura: 'dura',
  estudio: 'de estúdio',
  hora_dourada: 'fim de tarde',
  noturna: 'noturna',
} as const;

export const RITMOS = {
  tomada_unica: 'Tomada única, sem corte',
  cortes_calmos: 'Cortes calmos',
  cortes_secos_rapidos: 'Cortes secos, ritmo rápido',
  transicoes_suaves: 'Transições suaves',
} as const;

export type Enquadramento = keyof typeof ENQUADRAMENTOS;
export type Camera = keyof typeof CAMERAS;
export type Luz = keyof typeof LUZES;
export type Ritmo = keyof typeof RITMOS;

/** Os campos de um plano, na ordem de prioridade do resumo (câmera, luz, enquadramento). */
export const CAMPOS_DO_PLANO = ['camera', 'luz', 'enquadramento'] as const;
export type CampoDoPlano = (typeof CAMPOS_DO_PLANO)[number];

export const LISTA_DO_CAMPO: Record<CampoDoPlano, Record<string, string>> = {
  camera: CAMERAS,
  luz: LUZES,
  enquadramento: ENQUADRAMENTOS,
};

export const NOME_DO_CAMPO: Record<CampoDoPlano | 'ritmo', string> = {
  camera: 'Câmera',
  luz: 'Luz',
  enquadramento: 'Enquadramento',
  ritmo: 'Ritmo',
};

export interface PlanoDaReferencia {
  /** segundos desde o começo do vídeo de referência */
  inicio_s: number;
  fim_s: number;
  /** null = a leitura não soube dizer, ou a pessoa tirou */
  enquadramento: Enquadramento | null;
  camera: Camera | null;
  luz: Luz | null;
}

export interface EstiloDaReferencia {
  versao: 1;
  /** duração lida do vídeo de referência, em segundos (até REFERENCIA_MAX_S) */
  duracao_s: number;
  ritmo: Ritmo | null;
  /** na ordem do vídeo; de 1 a PLANOS_MAX */
  planos: PlanoDaReferencia[];
}

/** O que fica guardado no vídeo (director_jobs.config.referencia). */
export interface ReferenciaDoVideo {
  /** o link colado; null quando veio de arquivo enviado */
  url: string | null;
  plataforma: 'instagram' | 'tiktok' | 'youtube' | 'arquivo' | 'link';
  /** @perfil ou nome do canal, quando a leitura traz */
  autor: string | null;
  estilo: EstiloDaReferencia;
  leitura: {
    /** "Treg · TikHub"; null = leitura sem custo (arquivo, link direto) */
    por: string | null;
    usd: number;
    /** modelo de IA que assistiu o vídeo */
    modelo: string;
    lido_em: string;
  };
}

export const REFERENCIA_MAX_S = 60;
export const PLANOS_MAX = 8;
/** plano mais curto que isso é ruído da leitura e fica de fora */
const PLANO_MIN_S = 0.5;

const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim().toLowerCase() : null);
const numero = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const objeto = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

function daLista<T extends string>(lista: Record<T, string>, valor: unknown, fora: string[], onde: string): T | null {
  const id = texto(valor);
  if (id === null || id === 'nenhum' || id === 'null') return null;
  if (Object.prototype.hasOwnProperty.call(lista, id)) return id as T;
  // o valor recusado é texto de fora (resposta da IA sobre vídeo de terceiros): só o tamanho seguro dele é guardado
  fora.push(`${onde}: ${id.replace(/[^a-z0-9_ -]/g, '').slice(0, 40)}`);
  return null;
}

const arredonda = (s: number) => Math.round(s * 10) / 10;
/** com folga: 0,7 − 0,2 dá 0,49999… em ponto flutuante */
const curto = (de: number, ate: number) => ate - de < PLANO_MIN_S - 1e-9;

export interface EstiloNormalizado {
  /** null = a resposta não trouxe nenhum plano aproveitável */
  estilo: EstiloDaReferencia | null;
  /** o que a leitura trouxe e não entrou (valor fora da lista, plano além do limite) */
  fora: string[];
}

/**
 * Passa a resposta da IA (ou um estilo vindo da tela) pela lista fechada. Nunca
 * confia no formato: campo desconhecido some, valor fora da lista vira null e é
 * anotado em `fora`, tempos ficam dentro de 0..REFERENCIA_MAX_S e em ordem.
 */
export function normalizarEstilo(bruto: unknown): EstiloNormalizado {
  const fora: string[] = [];
  const raiz = objeto(bruto);
  if (!raiz) return { estilo: null, fora };

  const lidos: PlanoDaReferencia[] = [];
  const lista = Array.isArray(raiz.planos) ? raiz.planos : [];
  lista.forEach((item, i) => {
    const p = objeto(item);
    if (!p) return;
    const inicio = numero(p.inicio_s);
    const fim = numero(p.fim_s);
    if (inicio === null || fim === null) return;
    const onde = `plano ${i + 1}`;
    if (fim < inicio) {
      fora.push(`${onde}: fim antes do começo`);
      return;
    }
    // arredonda ANTES de medir: normalizar de novo o que já foi normalizado dá o mesmo resultado
    const de = arredonda(Math.max(0, Math.min(inicio, REFERENCIA_MAX_S)));
    const ate = arredonda(Math.max(0, Math.min(fim, REFERENCIA_MAX_S)));
    if (curto(de, ate)) {
      if (inicio >= REFERENCIA_MAX_S) fora.push(`${onde}: depois de ${REFERENCIA_MAX_S} s`);
      return;
    }
    lidos.push({
      inicio_s: de,
      fim_s: ate,
      enquadramento: daLista(ENQUADRAMENTOS, p.enquadramento, fora, `${onde}, enquadramento`),
      camera: daLista(CAMERAS, p.camera, fora, `${onde}, câmera`),
      luz: daLista(LUZES, p.luz, fora, `${onde}, luz`),
    });
  });

  // plano que não diz nada (os três campos vazios) não ajuda ninguém; sai ANTES de aparar,
  // para um plano vazio não apagar um útil que está por cima dele
  const comValor = lidos.filter((p) => p.enquadramento || p.camera || p.luz);
  comValor.sort((a, b) => a.inicio_s - b.inicio_s || a.fim_s - b.fim_s);
  // um plano começa onde o anterior termina: o que se sobrepõe é aparado, e o que sobra curto demais sai
  const uteis: PlanoDaReferencia[] = [];
  let sobrepostos = 0;
  for (const plano of comValor) {
    const anterior = uteis[uteis.length - 1];
    const de = anterior ? Math.max(plano.inicio_s, anterior.fim_s) : plano.inicio_s;
    if (curto(de, plano.fim_s)) {
      sobrepostos += 1;
      continue;
    }
    uteis.push({ ...plano, inicio_s: de });
  }
  if (sobrepostos) fora.push(`${sobrepostos} plano(s) por cima de outro`);
  if (uteis.length > PLANOS_MAX) fora.push(`${uteis.length - PLANOS_MAX} plano(s) além dos ${PLANOS_MAX} primeiros`);
  const planos = uteis.slice(0, PLANOS_MAX);
  const ritmo = daLista(RITMOS, raiz.ritmo, fora, 'ritmo');
  if (!planos.length) return { estilo: null, fora };

  const ultimo = planos[planos.length - 1].fim_s;
  const lida = numero(raiz.duracao_s);
  const duracao_s = arredonda(Math.min(REFERENCIA_MAX_S, Math.max(ultimo, lida ?? 0)));
  return { estilo: { versao: 1, duracao_s, ritmo, planos }, fora };
}

/** O plano da referência que vale para a cena `ordem` (1 = primeira): na ordem, voltando ao começo. */
export function planoDaCena(estilo: EstiloDaReferencia, ordem: number): number {
  const n = estilo.planos.length;
  if (!n) return 0;
  if (!Number.isFinite(ordem)) return 0;
  const i = Math.max(1, Math.floor(ordem)) - 1;
  return i % n;
}

/** "Plano fechado · câmera na mão · luz natural de lado": o plano como a tela mostra. */
export function rotuloDoPlano(plano: PlanoDaReferencia): string {
  const partes: string[] = [];
  if (plano.enquadramento) partes.push(ENQUADRAMENTOS[plano.enquadramento]);
  if (plano.camera) partes.push(`câmera ${CAMERAS[plano.camera]}`);
  if (plano.luz) partes.push(`luz ${LUZES[plano.luz]}`);
  return partes.join(' · ');
}

/** "4 planos em 15 s, cortes secos, ritmo rápido": o resumo do selo. */
export function resumoDoEstilo(estilo: EstiloDaReferencia): string {
  const n = estilo.planos.length;
  const base = `${n} ${n === 1 ? 'plano' : 'planos'} em ${Math.round(estilo.duracao_s)} s`;
  return estilo.ritmo ? `${base}, ${RITMOS[estilo.ritmo].toLowerCase()}` : base;
}

/**
 * O esquema que a IA preenche (saída estruturada). As listas vão como `enum`,
 * com "nenhum" para "não sei dizer": a IA não escreve frase livre em lugar nenhum.
 */
export function esquemaDoEstilo(): Record<string, unknown> {
  const opcoes = (lista: Record<string, string>) => ({ type: 'string', enum: [...Object.keys(lista), 'nenhum'] });
  return {
    type: 'object',
    additionalProperties: false,
    required: ['duracao_s', 'ritmo', 'planos'],
    properties: {
      duracao_s: { type: 'number' },
      ritmo: opcoes(RITMOS),
      planos: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['inicio_s', 'fim_s', 'enquadramento', 'camera', 'luz'],
          properties: {
            inicio_s: { type: 'number' },
            fim_s: { type: 'number' },
            enquadramento: opcoes(ENQUADRAMENTOS),
            camera: opcoes(CAMERAS),
            luz: opcoes(LUZES),
          },
        },
      },
    },
  };
}
