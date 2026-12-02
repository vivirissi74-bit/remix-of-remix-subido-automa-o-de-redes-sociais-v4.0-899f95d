// _shared/reference-resume.ts — retomada da leitura de um modelo de referência
// que parou no meio (a função caiu durante o trabalho em segundo plano).
//
// Como funciona (docs/modelos-de-referencia.md, "Leitura que se retoma"):
// - cada execução da leitura tem um código (`analysis.leitura.execucao`) e bate
//   o ponto na linha do modelo a cada HEARTBEAT_MS. Só grava quem tem o código
//   da vez: uma execução antiga que acorda depois não escreve por cima da nova;
// - o que cada slide rendeu fica guardado (arquivo por slide), então a retomada
//   só lê o que falta;
// - sem batida há mais de RESUME_AFTER_MS, a leitura morreu. Quem percebe é o
//   vigia (reference-review, outro processo) e, de reserva, a tela;
// - no máximo MAX_AUTO_RESUMES retomadas sozinhas. Esgotou: falha gravada com o
//   motivo e o próximo passo.
//
// Só decisões puras aqui (usadas pela edge, pelo vigia e pela tela).

/** De quanto em quanto tempo a leitura viva bate o ponto na linha do modelo. */
export const HEARTBEAT_MS = 15_000;
/** Sem batida há mais que isso, a leitura morreu (três batidas perdidas, com folga). */
export const RESUME_AFTER_MS = 50_000;
/** Leitura começada antes das batidas existirem: vale a espera antiga. */
export const LEGACY_STALE_MS = 5 * 60_000;
/** Quantas vezes a leitura é retomada sozinha antes de virar falha. */
export const MAX_AUTO_RESUMES = 2;
/** Uma execução não bate o ponto além disso: chamada presa também é leitura parada. */
export const RUN_MAX_MS = 8 * 60_000;

/**
 * Quanto o vigia de uma execução vive: a execução inteira, mais o tempo de a
 * parada do fim da janela ficar visível, mais uma folga. ATENÇÃO: o teto real
 * de relógio de um trabalho em segundo plano na plataforma NÃO foi medido
 * (13/11/2026: uma revisão rodou ~140 s depois de 36 s de leitura, então passa
 * de 150 s; o resto é suposição). Se o processo do vigia for encerrado antes
 * disso, a parada tardia só é vista pela tela (reserva). Medir numa instância.
 */
export const WATCH_MAX_MS = RUN_MAX_MS + RESUME_AFTER_MS + 30_000;
/** Quantas vezes o vigia pede a retomada sem ser atendido antes de desistir. */
export const WATCH_ASK_MAX = 4;
/** Leituras guardadas de um modelo que falhou saem depois disso (trazem o texto do original). */
export const READS_KEEP_MS = 24 * 60 * 60_000;

export const RUNNING_STATUSES = ['reading', 'measuring', 'interpreting'] as const;

export interface Leitura {
  /** código da execução da vez: só ela grava */
  execucao: string;
  /** código do conjunto de leituras guardadas por slide (muda em "Analisar de novo") */
  ciclo: string;
  /** quantas vezes esta leitura já foi retomada sozinha */
  retomadas: number;
  /** quantas vezes "Tentar de novo" já reaproveitou as leituras guardadas deste ciclo */
  reusos?: number;
  /** slides do post e quantos já foram lidos (para a tela dizer "4 de 11") */
  total?: number;
  feitos?: number;
}

const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{6,40}$/i.test(v);
const count = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 99 ? v : undefined;

/** O andamento guardado em `analysis.leitura`, ou null (modelo pronto, ou leitura de antes das batidas). */
export function leituraOf(analysis: unknown): Leitura | null {
  const raw = (analysis as { leitura?: unknown } | null | undefined)?.leitura as Record<string, unknown> | undefined;
  if (!raw || typeof raw !== 'object' || !isId(raw.execucao) || !isId(raw.ciclo)) return null;
  const leitura: Leitura = { execucao: raw.execucao, ciclo: raw.ciclo, retomadas: count(raw.retomadas) ?? 0 };
  const reusos = count(raw.reusos);
  if (reusos) leitura.reusos = reusos;
  const total = count(raw.total);
  const feitos = count(raw.feitos);
  if (total) leitura.total = total;
  if (total && feitos !== undefined) leitura.feitos = Math.min(feitos, total);
  return leitura;
}

interface Watched {
  status: string;
  updated_at: string;
  analysis?: unknown;
}

const isRunning = (status: string) => (RUNNING_STATUSES as readonly string[]).includes(status);

/** Quanto tempo sem novidade faz desta leitura uma leitura parada. */
export function staleAfter(analysis: unknown): number {
  return leituraOf(analysis) ? RESUME_AFTER_MS : LEGACY_STALE_MS;
}

/** A leitura está em andamento e sem novidade há tempo demais. */
export function isStale(row: Watched, now: number): boolean {
  return isRunning(row.status) && now - Date.parse(row.updated_at) > staleAfter(row.analysis);
}

export type ResumeDecision = 'not_running' | 'alive' | 'resume' | 'exhausted';

/** O que fazer com um pedido de retomada. */
export function resumeDecision(row: Watched, now: number): ResumeDecision {
  if (!isRunning(row.status)) return 'not_running';
  if (!isStale(row, now)) return 'alive';
  return (leituraOf(row.analysis)?.retomadas ?? 0) >= MAX_AUTO_RESUMES ? 'exhausted' : 'resume';
}

/**
 * O vigia de UMA execução: para quando o modelo terminou, sumiu ou já é de
 * outra execução (que tem o próprio vigia); pede a retomada quando a batida parou.
 */
export function watchDecision(row: Watched | null, execucao: string, now: number): 'stop' | 'wait' | 'resume' {
  if (!row || !isRunning(row.status)) return 'stop';
  if (leituraOf(row.analysis)?.execucao !== execucao) return 'stop';
  return isStale(row, now) ? 'resume' : 'wait';
}

/**
 * O vigia pediu a retomada: terminou (a retomada foi aceita, ou a falha foi
 * gravada) ou segue vigiando (recusa porque a leitura voltou a dar sinal, erro
 * ou resposta que não veio), até WATCH_ASK_MAX pedidos sem resposta boa.
 */
export function afterAsk(status: number | null, asked: number): 'done' | 'keep' | 'give_up' {
  if (status !== null && status >= 200 && status < 300) return 'done';
  return asked >= WATCH_ASK_MAX ? 'give_up' : 'keep';
}

/**
 * "Tentar de novo" depois de uma falha: a primeira vez reaproveita o que já foi
 * lido; se falhar de novo, a segunda lê tudo outra vez (as leituras guardadas
 * podem ser a causa). null = ciclo novo.
 */
export function retryCycle(anterior: Leitura | null): { ciclo: string | null; reusos: number } {
  if (!anterior || (anterior.reusos ?? 0) >= 1) return { ciclo: null, reusos: 0 };
  return { ciclo: anterior.ciclo, reusos: (anterior.reusos ?? 0) + 1 };
}

/**
 * O andamento da execução que retoma uma leitura parada: mesmo ciclo, uma
 * retomada a mais, e o contador de "Tentar de novo" PRESERVADO (zerado aqui, a
 * segunda falha seguida por parada nunca abriria ciclo novo).
 */
export function resumeCycle(anterior: Leitura | null): { ciclo: string | null; retomadas: number; reusos: number } {
  return { ciclo: anterior?.ciclo ?? null, retomadas: (anterior?.retomadas ?? 0) + 1, reusos: anterior?.reusos ?? 0 };
}

/**
 * Modelo de prints cujas imagens não chegaram a ser guardadas: não há o que
 * tentar de novo (falharia igual); o próximo passo é enviar os prints outra vez.
 */
export function needsPrintsAgain(model: { platform: string; slide_paths?: string[] | null }): boolean {
  return model.platform === 'upload' && !(model.slide_paths?.length);
}
export const PRINTS_AGAIN = 'As imagens enviadas não chegaram a ser guardadas. Próximo: envie os prints de novo.';

/** Modelo com falha há mais de um dia: as leituras guardadas dele já podem sair. */
export function readsExpired(row: Watched, now: number): boolean {
  return row.status === 'failed' && Boolean(leituraOf(row.analysis)) && now - Date.parse(row.updated_at) > READS_KEEP_MS;
}

/** A falha gravada quando as retomadas se esgotam: motivo e próximo passo. */
export const EXHAUSTED_ERROR =
  `A leitura parou no meio ${MAX_AUTO_RESUMES + 1} vezes e foi interrompida. Próximo: clique em “Tentar de novo”. Se repetir, envie os prints dos slides.`;

/**
 * A falha gravada quando a IA de leitura não descreveu nenhum slide (ou a planta
 * veio sem bloco válido). O próximo passo é o que existe na tela: o botão
 * "Tentar de novo" do modelo (no Criar e em Biblioteca › Modelos), e vale para
 * modelo criado de link e de prints. A frase
 * antiga mandava "usar o Claude", um caminho que não existe na tela.
 */
export const UNREADABLE_ERROR =
  'A análise não conseguiu descrever os slides. Próximo: clique em “Tentar de novo”. Se repetir, crie o modelo com outro post no Criar.';

/** "4 de 11 slides lidos", ou '' quando ainda não há contagem. */
export function progressLabel(analysis: unknown): string {
  const leitura = leituraOf(analysis);
  if (!leitura?.total || leitura.feitos === undefined) return '';
  return `${leitura.feitos} de ${leitura.total} ${leitura.total === 1 ? 'slide lido' : 'slides lidos'}`;
}
