// _shared/slide-inteiro-job.ts — o andamento da "peça inteira em cadeia" (lote 3
// de docs/slide-inteiro-plano.md, 16/11/2026): todos os slides de uma peça de
// modelo de referência criados como imagem, um slide por invocação do edit-slide,
// cada invocação chamando a próxima.
//
// Onde fica: adapted_content.inteiro_job (um patch de topo, sem migration). Cada
// slide leva de 1 a 2 minutos (até 3 imagens e as conferências): uma peça de 6
// slides leva de 6 a 10 minutos, nunca numa resposta HTTP só. A tela acompanha
// pelo Realtime da peça.
//
// - `execucao`: o código da execução dona da cadeia. Cada passo confere que ainda
//   é a dele antes de gastar e antes de gravar; uma retomada abre código novo e a
//   execução velha para sozinha.
// - `batida_em`: batimento, gravado no começo de cada imagem. 'running' sem batida
//   há mais de INTEIRO_PARADO_MS = parado (a função caiu): a tela retoma.
// - `alvos` − `feitos` − `reserva` = o que falta. A retomada mantém as listas, e a
//   tela continua contando "3 de 8".
//
// Também aqui o marcador de UM slide recebendo uma mudança pelo campo "O que mudar
// neste slide" (a imagem nova sai em segundo plano), adapted_content.inteiro_avulsos[índice]:
// a cadeia não começa com um slide sendo mudado, e o mesmo slide não recebe duas
// mudanças ao mesmo tempo.
//
// Puro e sem imports: o generate-image (recusa do lote de fotos), o edit-slide
// (a cadeia) e a tela (status e retomada) importam daqui. Testado em
// slide-inteiro-job_test.ts.

/** 'running' sem batida há mais que isto: a função caiu no meio (um slide leva até ~100 s). */
export const INTEIRO_PARADO_MS = 4 * 60_000;
/** A mudança de um slide que passa disto sem terminar caiu: o marcador deixa de valer. */
export const AVULSO_VALIDO_MS = 4 * 60_000;
/** Falhas de geração seguidas que param a cadeia: a IA de Imagem parece fora do ar. */
export const FALHAS_SEGUIDAS_MAX = 2;
/**
 * Quantos slides a cadeia cria ao mesmo tempo, cada um no seu processo (24/11/2026,
 * teste do Lote 64: 7 slides levaram 21 min, um de cada vez). Cada processo pega uma vaga
 * (`em_curso`), cria o slide (imagem, arte e fundo limpo) e, ao soltar a vaga, chama o
 * próximo passo. 3 de cada vez: a peça de 7 slides sai em ~3 rodadas em vez de 7.
 */
export const SLIDES_AO_MESMO_TEMPO = 3;
/**
 * Vaga sem batida há mais que isto: o processo dela caiu (ele vive até 400 s), e outro
 * passo pode pegar o slide. Maior que o processo: nunca dois processos vivos no mesmo slide.
 */
export const VAGA_VENCIDA_MS = 7 * 60_000;
/** Quantas vezes a cadeia volta à arte (ou ao fundo limpo) de um slide numa execução. */
export const ARTE_NA_CADEIA_MAX = 3;

/**
 * Por que a cadeia parou (status 'error'). A tela escolhe o próximo passo por ele
 * (a criação parada retoma sozinha com a peça aberta, uma vez por ponto):
 * - 'cota': o limite de imagens da hora acabou (retoma quando ele voltar);
 * - 'peca': a peça saiu da revisão, foi rejeitada ou arquivada (nada a continuar);
 * - 'modelo': o modelo de imagem deixou de servir (Ajustes › IA);
 * - 'provedor': a IA de Imagem recusou seguir (sem crédito, fora do ar);
 * - 'interna': a cadeia não conseguiu chamar o passo seguinte.
 */
export type ParadaDoInteiro = 'cota' | 'peca' | 'modelo' | 'provedor' | 'interna';

/**
 * As frases que a cadeia grava em `erro` ao parar: lista FECHADA de frases de
 * tela que dizem só O QUE ACONTECEU (16/11/2026, "um botão só"): a tela compõe o
 * próximo passo. Nunca o texto do provedor. A tela mostra só estas (o que vier
 * fora da lista passa pelo humanizeError) e põe antes delas "A criação parou · 3
 * de 8 prontos.", por isso nenhuma repete "a criação parou". As duas da peça
 * seguem com o próximo passo: ali não há o que retomar.
 */
export const FRASE_DA_PARADA = {
  cota: 'O limite de imagens desta hora acabou.',
  contador: 'Não deu para conferir o limite de imagens agora.',
  ocupada: 'A IA está ocupada agora.',
  credito: 'Faltam créditos na IA de Imagem.',
  modelo: 'A IA de imagem escolhida em Ajustes › IA não cria slides como imagem.',
  ia_fora: 'A IA de Imagem falhou em dois slides seguidos.',
  interna: 'A criação foi interrompida.',
  peca_encerrada:
    'A peça foi rejeitada ou arquivada no meio da criação, e os slides que faltavam seguem com o desenho de antes. Próximo: para mudar, crie uma peça nova no Criar.',
  peca_mudou:
    'A peça saiu da revisão no meio da criação, e os slides que faltavam seguem com o desenho de antes. Próximo: confira cada slide antes de publicar.',
} as const;

/** A chave de uma frase de parada. */
export type ChaveDaParada = keyof typeof FRASE_DA_PARADA;

/**
 * As frases de antes de 16/11/2026, com "clique em “Continuar”": jobs já gravados
 * (no remix) têm estas. Só as chaves cuja frase mudou.
 */
export const FRASES_ANTIGAS_DA_PARADA: Readonly<Partial<Record<ChaveDaParada, string>>> = {
  contador: 'Não deu para conferir o limite de imagens agora. Próximo: clique em “Continuar” em instantes.',
  ocupada: 'A IA está ocupada agora. Próximo: clique em “Continuar” em alguns minutos.',
  credito: 'Falhou por falta de créditos na IA de Imagem. Próximo: coloque créditos na conta e clique em “Continuar”.',
  modelo: 'O modelo de imagem mudou. Próximo: escolha Gemini 3 Pro Image em Ajustes › IA e clique em “Continuar”.',
  ia_fora: 'A IA de Imagem falhou em dois slides seguidos. Próximo: clique em “Continuar” daqui a alguns minutos.',
  interna: 'Próximo: clique em “Continuar”.',
};

/** As frases de parada conhecidas, as de agora (a tela confere `erro` contra esta lista). */
export const FRASES_DA_PARADA: ReadonlySet<string> = new Set(Object.values(FRASE_DA_PARADA));

/**
 * A chave da frase gravada em `erro` (pura): reconhece a frase de agora e a de
 * antes de cada chave. null = sem frase ou frase fora da lista.
 */
export function chaveDaParada(erro: string | undefined): ChaveDaParada | null {
  if (typeof erro !== 'string' || !erro) return null;
  for (const chave of Object.keys(FRASE_DA_PARADA) as ChaveDaParada[]) {
    if (FRASE_DA_PARADA[chave] === erro || FRASES_ANTIGAS_DA_PARADA[chave] === erro) return chave;
  }
  return null;
}

export interface InteiroJob {
  status: 'running' | 'done' | 'error';
  /** o código da execução dona da cadeia (uuid) */
  execucao: string;
  /** quem começou ou retomou: a cota de imagem é dele */
  por: string;
  /** os slides da cadeia, na ordem */
  alvos: number[];
  /** os que viraram imagem */
  feitos: number[];
  /** os que seguiram com o desenho de antes (a imagem não passou, falhou ou foi recusada) */
  reserva: number[];
  /** o slide em criação agora */
  atual?: number;
  /** a imagem do slide atual (1 a 3: a primeira, a nova tentativa, a limpeza ou a correção) */
  tentativa?: 1 | 2 | 3;
  started_at: string;
  batida_em: string;
  ended_at?: string;
  /** o modelo de imagem resolvido no começo: a cadeia inteira usa o mesmo */
  provider: string;
  model: string;
  /** a frase da parada (status 'error'), pronta para a tela */
  erro?: string;
  parada?: ParadaDoInteiro;
  /** o estado da peça quando a execução começou: mudou no meio, a cadeia para */
  status_da_peca?: string;
  /** falhas de geração seguidas (FALHAS_SEGUIDAS_MAX para a cadeia) */
  falhas_seguidas?: number;
  /** parada por cota: quando o limite de imagens volta (ISO); a tela mostra a hora no fuso dela */
  volta_em?: string;
  /**
   * Os slides sendo criados agora, cada um com a vaga do processo que o pegou e a última
   * batida dele (índice → vaga). Sem batida há VAGA_VENCIDA_MS, a vaga vale como livre.
   */
  em_curso?: Record<string, VagaDoInteiro>;
  /** quantas vezes esta execução já pegou a arte (ou o fundo limpo) de cada slide no fim */
  artes?: Record<string, number>;
}

/** A vaga de um processo da cadeia num slide. */
export interface VagaDoInteiro {
  vaga: string;
  batida_em: string;
}

const STATUS = new Set(['running', 'done', 'error']);
const PARADAS = new Set<ParadaDoInteiro>(['cota', 'peca', 'modelo', 'provedor', 'interna']);

/** Índices válidos (inteiros ≥ 0), sem repetição, na ordem em que vieram. */
function indices(valor: unknown): number[] {
  if (!Array.isArray(valor)) return [];
  const vistos: number[] = [];
  for (const v of valor) if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && !vistos.includes(v)) vistos.push(v);
  return vistos;
}

const texto = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/**
 * O job guardado, conferido (pura). null quando falta o essencial: o campo pode
 * ter sido escrito por quem não devia (patch de topo aberto à sessão) ou ser lixo.
 */
export function lerInteiroJob(valor: unknown): InteiroJob | null {
  const v = valor as Partial<InteiroJob> | null | undefined;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  if (!STATUS.has(v.status as string) || !texto(v.execucao) || !texto(v.por)) return null;
  if (!texto(v.started_at) || !texto(v.batida_em) || typeof v.provider !== 'string' || typeof v.model !== 'string') return null;
  const job: InteiroJob = {
    status: v.status as InteiroJob['status'],
    execucao: v.execucao,
    por: v.por,
    alvos: indices(v.alvos),
    feitos: indices(v.feitos),
    reserva: indices(v.reserva),
    started_at: v.started_at,
    batida_em: v.batida_em,
    provider: v.provider,
    model: v.model,
  };
  if (typeof v.atual === 'number' && Number.isInteger(v.atual) && v.atual >= 0) job.atual = v.atual;
  if (v.tentativa === 1 || v.tentativa === 2 || v.tentativa === 3) job.tentativa = v.tentativa;
  if (texto(v.ended_at)) job.ended_at = v.ended_at;
  if (texto(v.erro)) job.erro = v.erro;
  if (PARADAS.has(v.parada as ParadaDoInteiro)) job.parada = v.parada;
  if (texto(v.status_da_peca)) job.status_da_peca = v.status_da_peca;
  if (typeof v.falhas_seguidas === 'number' && Number.isInteger(v.falhas_seguidas) && v.falhas_seguidas > 0) {
    job.falhas_seguidas = v.falhas_seguidas;
  }
  if (texto(v.volta_em) && Number.isFinite(Date.parse(v.volta_em))) job.volta_em = v.volta_em;
  const emCurso = vagasValidas(v.em_curso);
  if (Object.keys(emCurso).length) job.em_curso = emCurso;
  if (v.artes && typeof v.artes === 'object' && !Array.isArray(v.artes)) {
    const artes: Record<string, number> = {};
    for (const [k, n] of Object.entries(v.artes)) if (/^\d+$/.test(k) && typeof n === 'number' && Number.isInteger(n) && n > 0) artes[k] = n;
    if (Object.keys(artes).length) job.artes = artes;
  }
  return job;
}

/** As vagas no formato (índice → vaga e batida); lixo sai. */
function vagasValidas(valor: unknown): Record<string, VagaDoInteiro> {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return {};
  const out: Record<string, VagaDoInteiro> = {};
  for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
    const x = v as Partial<VagaDoInteiro> | null;
    if (/^\d+$/.test(k) && x && texto(x.vaga) && texto(x.batida_em) && Number.isFinite(Date.parse(x.batida_em))) {
      out[k] = { vaga: x.vaga, batida_em: x.batida_em };
    }
  }
  return out;
}

/** Os slides sendo criados agora de verdade (vaga com batida recente), pela ordem. */
export function slidesEmCurso(job: Pick<InteiroJob, 'em_curso'>, agora: number = Date.now()): number[] {
  return Object.entries(job.em_curso ?? {})
    .filter(([, v]) => {
      const t = Date.parse(v.batida_em);
      return Number.isFinite(t) && agora - t <= VAGA_VENCIDA_MS && t - agora <= VAGA_VENCIDA_MS;
    })
    .map(([k]) => Number(k))
    .sort((a, b) => a - b);
}

/** O processo com esta vaga ainda é o dono do slide? */
export function donoDaVaga(job: Pick<InteiroJob, 'em_curso'>, index: number, vaga: string): boolean {
  return job.em_curso?.[String(index)]?.vaga === vaga;
}

/** O que um processo da cadeia pega: um slide para criar, a arte que ficou faltando num feito, ou nada. */
export type VagaPega =
  | { acao: 'gerar' | 'arte'; index: number; job: InteiroJob }
  /** nada a pegar e ninguém criando: a cadeia fecha */
  | { acao: 'fim' }
  /** nada a pegar agora (ou as vagas cheias): outro processo continua */
  | { acao: 'sair' };

/**
 * Um processo da cadeia pega uma vaga (pura): o próximo slide que falta e ninguém está
 * criando; sem nenhum, um slide feito com a arte (ou o fundo limpo) a fazer
 * (`arteAFazer`), até ARTE_NA_CADEIA_MAX vezes na execução. As vagas são
 * SLIDES_AO_MESMO_TEMPO; vaga sem batida há VAGA_VENCIDA_MS fica livre (o processo caiu).
 */
export function pegarVaga(
  job: InteiroJob, vaga: string, agora: Date, arteAFazer: (index: number) => boolean,
): VagaPega {
  const quando = agora.toISOString();
  const vivos = new Set(slidesEmCurso(job, agora.getTime()));
  const emCurso: Record<string, VagaDoInteiro> = {};
  for (const k of vivos) emCurso[String(k)] = job.em_curso![String(k)];
  if (vivos.size >= SLIDES_AO_MESMO_TEMPO) return { acao: 'sair' };
  const pega = (acao: 'gerar' | 'arte', index: number, extra: Partial<InteiroJob> = {}): VagaPega => ({
    acao, index,
    job: { ...job, ...extra, em_curso: { ...emCurso, [String(index)]: { vaga, batida_em: quando } }, atual: index, batida_em: quando },
  });
  const livre = restantesDoInteiro(job).find((k) => !vivos.has(k));
  if (livre !== undefined) return pega('gerar', livre);
  const artes = job.artes ?? {};
  const arte = job.feitos.find((k) => !vivos.has(k) && (artes[String(k)] ?? 0) < ARTE_NA_CADEIA_MAX && arteAFazer(k));
  if (arte !== undefined) return pega('arte', arte, { artes: { ...artes, [String(arte)]: (artes[String(arte)] ?? 0) + 1 } });
  return vivos.size ? { acao: 'sair' } : { acao: 'fim' };
}

/** O processo solta a vaga do slide (pura): sai de `em_curso`; a de outro processo fica. */
export function comVagaSolta(job: InteiroJob, index: number, vaga: string): InteiroJob {
  if (!donoDaVaga(job, index, vaga)) return job;
  const { [String(index)]: _minha, ...resto } = job.em_curso ?? {};
  const { em_curso: _e, ...semVagas } = job;
  return Object.keys(resto).length ? { ...semVagas, em_curso: resto } : semVagas;
}

/**
 * 'running' sem batida há mais de INTEIRO_PARADO_MS, com a batida ilegível ou
 * com ela no futuro além dessa folga (relógio adiantado ou campo regravado; a
 * mesma regra dos marcadores avulsos): a função caiu ou o job não é confiável.
 */
export function inteiroParado(valor: unknown, agora: number = Date.now()): boolean {
  const job = lerInteiroJob(valor);
  if (job?.status !== 'running') return false;
  const batida = Date.parse(job.batida_em);
  return !Number.isFinite(batida) || agora - batida > INTEIRO_PARADO_MS || batida - agora > INTEIRO_PARADO_MS;
}

/** A cadeia está andando de verdade ('running' e com batida recente). */
export function inteiroRodando(valor: unknown, agora: number = Date.now()): boolean {
  const job = lerInteiroJob(valor);
  return job?.status === 'running' && !inteiroParado(job, agora);
}

/** O que falta: os alvos que não viraram imagem nem seguiram com o desenho de antes, na ordem. */
export function restantesDoInteiro(job: Pick<InteiroJob, 'alvos' | 'feitos' | 'reserva'>): number[] {
  return job.alvos.filter((k) => !job.feitos.includes(k) && !job.reserva.includes(k));
}

export type PassoDoInteiro =
  | { acao: 'parar'; motivo: 'sem_job' | 'alheia' | 'terminada' }
  | { acao: 'fim' }
  | { acao: 'gerar'; index: number };

/**
 * O que um passo da cadeia faz (pura): para se o job não é desta execução (uma
 * retomada abriu outra, ou alguém mexeu no `por`) ou já terminou; fecha quando
 * não falta nada; senão, cria o próximo slide que falta.
 */
export function decidirPasso(valor: unknown, execucao: string, por: string): PassoDoInteiro {
  const job = lerInteiroJob(valor);
  if (!job) return { acao: 'parar', motivo: 'sem_job' };
  if (job.execucao !== execucao || job.por !== por) return { acao: 'parar', motivo: 'alheia' };
  if (job.status !== 'running') return { acao: 'parar', motivo: 'terminada' };
  const [proximo] = restantesDoInteiro(job);
  return proximo === undefined ? { acao: 'fim' } : { acao: 'gerar', index: proximo };
}

export type RetomadaDoInteiro =
  | { acao: 'retomar'; restantes: number[] }
  | { acao: 'nada'; motivo: 'sem_job' | 'andando' | 'completa' | 'peca' };

/**
 * A tela pede para continuar (pura): só uma cadeia parada (a função caiu) ou que
 * parou com motivo que volta ('cota', 'provedor', 'interna', 'modelo'), e só se
 * falta algum slide. A que parou porque a peça saiu da revisão não continua.
 */
export function retomadaDoInteiro(valor: unknown, agora: number = Date.now()): RetomadaDoInteiro {
  const job = lerInteiroJob(valor);
  if (!job) return { acao: 'nada', motivo: 'sem_job' };
  if (inteiroRodando(job, agora)) return { acao: 'nada', motivo: 'andando' };
  const restantes = restantesDoInteiro(job);
  if (!restantes.length) return { acao: 'nada', motivo: 'completa' };
  if (job.status === 'error' && job.parada === 'peca') return { acao: 'nada', motivo: 'peca' };
  if (job.status === 'done') return { acao: 'nada', motivo: 'completa' };
  return { acao: 'retomar', restantes };
}

interface Comeco {
  execucao: string;
  por: string;
  agora: Date;
  provider: string;
  model: string;
  statusDaPeca: string;
}

/** O job de uma cadeia nova (pura). */
export function jobNovo(alvos: number[], c: Comeco): InteiroJob {
  const quando = c.agora.toISOString();
  return {
    status: 'running',
    execucao: c.execucao,
    por: c.por,
    alvos: indices(alvos),
    feitos: [],
    reserva: [],
    started_at: quando,
    batida_em: quando,
    provider: c.provider,
    model: c.model,
    status_da_peca: c.statusDaPeca,
  };
}

/**
 * A mesma cadeia numa execução nova (retomada, pura): as listas ficam (a tela
 * segue contando "3 de 8"), o resto recomeça. `por` passa a ser quem retomou.
 */
export function comExecucaoNova(job: InteiroJob, c: Comeco): InteiroJob {
  // os slides que processos da execução de antes ainda criam ficam com eles: a imagem
  // já paga entra quando sair (`entradaDoResultado`), e a execução nova não os refaz
  const vivos = vagasVivas(job, c.agora.getTime());
  return {
    ...jobNovo(job.alvos, c), feitos: [...job.feitos], reserva: [...job.reserva],
    ...(Object.keys(vivos).length ? { em_curso: vivos } : {}),
  };
}

/** As vagas com batida recente (as dos processos vivos). */
function vagasVivas(job: Pick<InteiroJob, 'em_curso'>, agora: number): Record<string, VagaDoInteiro> {
  const out: Record<string, VagaDoInteiro> = {};
  for (const k of slidesEmCurso(job, agora)) out[String(k)] = job.em_curso![String(k)];
  return out;
}

/**
 * O resultado de um slide entra no registro (pura)? Revisão do Lote 65: um processo que
 * parava a cadeia apagava as vagas, e os outros, com a imagem já gerada e paga, saíam sem
 * gravar; o slide era refeito na retomada (gasto em dobro, acima do teto mostrado).
 * - 'segue': a vaga é deste processo e a execução dele anda: grava e a cadeia continua;
 * - 'so_grava': a vaga é deste processo, mas a cadeia parou ou outra execução a retomou:
 *   o que já foi pago entra no slide, e o processo não segue (nem gera imagem nova: o
 *   `bater` recusa);
 * - null: a vaga não é deste processo (venceu e outro a pegou): não grava.
 */
export function entradaDoResultado(
  job: Pick<InteiroJob, 'em_curso' | 'status' | 'execucao'>, execucao: string, index: number, vaga: string,
): 'segue' | 'so_grava' | null {
  if (!donoDaVaga(job, index, vaga)) return null;
  return job.status === 'running' && job.execucao === execucao ? 'segue' : 'so_grava';
}

const semSlideAtual = (job: InteiroJob): InteiroJob => {
  const { atual: _atual, tentativa: _tentativa, ...resto } = job;
  return resto;
};

/** O batimento no começo de cada imagem (pura): o slide em criação e a imagem dele (e a batida da vaga). */
export function comBatida(job: InteiroJob, index: number, tentativa: 1 | 2 | 3, agora: Date): InteiroJob {
  const quando = agora.toISOString();
  const minha = job.em_curso?.[String(index)];
  return {
    ...job, atual: index, tentativa, batida_em: quando,
    ...(minha ? { em_curso: { ...job.em_curso, [String(index)]: { ...minha, batida_em: quando } } } : {}),
  };
}

/**
 * O slide terminou (pura): virou imagem ('feito') ou seguiu com o desenho de
 * antes ('reserva'). `falhaDeGeracao`: a IA de Imagem falhou neste slide (soma nas
 * falhas seguidas); qualquer outro desfecho zera a conta.
 */
export function comSlideFeito(
  job: InteiroJob,
  index: number,
  desfecho: 'feito' | 'reserva',
  agora: Date,
  falhaDeGeracao = false,
): InteiroJob {
  const base = semSlideAtual(job);
  const falhas = falhaDeGeracao ? (job.falhas_seguidas ?? 0) + 1 : 0;
  const { falhas_seguidas: _f, ...resto } = base;
  return {
    ...resto,
    feitos: desfecho === 'feito' && !job.feitos.includes(index) ? [...job.feitos, index] : [...job.feitos],
    reserva: desfecho === 'reserva' && !job.reserva.includes(index) ? [...job.reserva, index] : [...job.reserva],
    batida_em: agora.toISOString(),
    ...(falhas ? { falhas_seguidas: falhas } : {}),
  };
}

/** A cadeia terminou: todos os alvos viraram imagem ou seguiram com o desenho de antes (pura). */
export function comFim(job: InteiroJob, agora: Date): InteiroJob {
  const { erro: _e, parada: _p, falhas_seguidas: _f, volta_em: _v, em_curso: _c, artes: _a, ...resto } = semSlideAtual(job);
  const quando = agora.toISOString();
  return { ...resto, status: 'done', batida_em: quando, ended_at: quando };
}

/**
 * A cadeia parou no meio, com o motivo e a frase da tela (pura). O que já saiu
 * fica. `voltaEm`: na parada por cota, quando o limite de imagens volta.
 */
export function comParada(job: InteiroJob, parada: ParadaDoInteiro, erro: string, agora: Date, voltaEm?: string): InteiroJob {
  const quando = agora.toISOString();
  // as vagas ficam: o processo que ainda cria um slide grava o que já pagou (`entradaDoResultado`)
  const { volta_em: _v, artes: _a, ...resto } = semSlideAtual(job);
  return {
    ...resto, status: 'error', parada, erro, batida_em: quando, ended_at: quando,
    ...(parada === 'cota' && voltaEm ? { volta_em: voltaEm } : {}),
  };
}

// ── Um slide recebendo uma mudança em curso ──────────────────────────────────

/**
 * Um slide sendo mudado pelo campo "O que mudar neste slide" (a imagem nova sai
 * em segundo plano). `edicao: true` = marcado pela edição (16/11/2026); marcador
 * sem ele é do botão de um slide, que saiu.
 */
export interface AvulsoDoInteiro {
  por: string;
  /** renovado antes de cada imagem (a marca vence em AVULSO_VALIDO_MS sem ele) */
  desde: string;
  edicao?: true;
  /**
   * Quando a mudança começou: não muda na renovação (24/11/2026, achado do Lote 64). A
   * tela lia o `desde` renovado como pedido novo, depois de a imagem nova já estar
   * gravada, e no fim dizia "a mudança não entrou" com o slide trocado.
   */
  inicio?: string;
  /** a imagem do slide antes da mudança (null: o slide não era imagem); a tela compara o fim com ela */
  antes?: string | null;
}

/** Os marcadores que ainda valem (pura): os de criações que começaram há menos de AVULSO_VALIDO_MS. */
export function avulsosValidos(valor: unknown, agora: number = Date.now()): Record<string, AvulsoDoInteiro> {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return {};
  const validos: Record<string, AvulsoDoInteiro> = {};
  for (const [chave, v] of Object.entries(valor as Record<string, unknown>)) {
    const a = v as Partial<AvulsoDoInteiro> | null;
    if (!/^\d+$/.test(chave) || !a || !texto(a.por) || !texto(a.desde)) continue;
    const desde = Date.parse(a.desde);
    if (Number.isFinite(desde) && agora - desde < AVULSO_VALIDO_MS && desde - agora < AVULSO_VALIDO_MS) {
      validos[chave] = {
        por: a.por, desde: a.desde, ...(a.edicao === true ? { edicao: true as const } : {}),
        ...(texto(a.inicio) && Number.isFinite(Date.parse(a.inicio)) ? { inicio: a.inicio } : {}),
        ...(a.antes === null || texto(a.antes) ? { antes: a.antes } : {}),
      };
    }
  }
  return validos;
}

/** Algum slide (ou este, com `index`) está recebendo uma mudança agora? */
export function avulsoEmCurso(valor: unknown, index?: number, agora: number = Date.now()): boolean {
  const validos = avulsosValidos(valor, agora);
  return index === undefined ? Object.keys(validos).length > 0 : Boolean(validos[String(index)]);
}
