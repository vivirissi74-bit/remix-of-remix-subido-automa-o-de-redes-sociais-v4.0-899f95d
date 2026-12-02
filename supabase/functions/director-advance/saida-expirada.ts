// director-advance/saida-expirada.ts — arquivo pronto que expirou no Replicate (lane clássica).
//
// O app é o relógio: com o app fechado por mais de ~1 h, a predição termina, mas o
// arquivo de saída some do Replicate (o download dá 404/410). Antes, a montagem e a
// legenda guardavam o mesmo id e o
// "Retomar" consultava o mesmo arquivo morto sem fim; nas cenas, cada clique tirava
// uma cena expirada só. O desenho é o da linha do tempo (director-advance/linha.ts):
// a peça expirada sai da fila e é reenviada UMA vez; expirou de novo, para com a
// frase, sem repetir.
//
// Puro: a rede e o banco entram pelas ferramentas.

import { ReplicateError } from '../_shared/replicate.ts';

const errText = (err: unknown) => String(err instanceof Error ? err.message : err);

function causaReplicate(err: unknown): ReplicateError | null {
  if (err instanceof ReplicateError) return err;
  const cause = err instanceof Error ? (err as { cause?: unknown }).cause : undefined;
  return cause instanceof ReplicateError ? cause : null;
}

/**
 * O arquivo pronto expirou no provedor: o download deu 404/410 (streamToBucket). Queda
 * de rede e 5xx no download não são expiração. "Terminou sem arquivo" (replicateCheck)
 * fica de fora: o cog-ffmpeg devolve saída vazia logo ao terminar quando o comando não
 * gerou o arquivo, e isso é falha do passo (vai para a reserva ou sai sem legenda),
 * não arquivo que expirou.
 */
export function saidaExpirou(err: unknown): boolean {
  const rp = causaReplicate(err);
  return !!rp && (rp.status === 404 || rp.status === 410) && !rp.retryable;
}

/** Falha da montagem no Replicate que pode ir para a reserva (o Claude da pessoa). */
export class MontagemFalhou extends Error {}

export const FRASE_MONTAGEM_EXPIROU =
  'A montagem ficou pronta enquanto o app estava fechado e o arquivo expirou no provedor, mesmo depois de ' +
  'mandar de novo. Deixe o app aberto até o vídeo ficar pronto e clique em "Retomar produção". ' +
  'As cenas já feitas ficam guardadas.';

/** Uma predição da montagem em andamento (artifacts.srv.pend). */
export interface PendenteDaMontagem {
  shot: number;
  rp_id: string;
  submitted_at: number;
  transient_n?: number;
  /** cena posta na resolução das outras antes de juntar */
  norm?: boolean;
}

/** O pedaço de `srv` que a conferência lê e muda. */
export interface EstadoDaMontagem {
  fase: string;
  pend?: PendenteDaMontagem[];
  /** cenas já normalizadas (a montagem para se uma sair fora do padrão de novo) */
  normalizadas?: number[];
  /** peças já reenviadas porque a saída expirou (uma vez cada) */
  reenviadas?: string[];
}

export interface FerramentasDaMontagem {
  /** url quando terminou; null rodando; erro na falha (replicateCheck) */
  consultar(rpId: string): Promise<string | null>;
  cancelar(rpId: string): Promise<void>;
  /** guarda a saída da peça no armazenamento e registra no `srv` (por fase) */
  guardar(p: PendenteDaMontagem, url: string): Promise<void>;
  gravar(): Promise<void>;
  passageiro(err: unknown): boolean;
  maxPassageiras: number;
  prazoMs: number;
  agora?: () => number;
}

/** A peça para o teto de reenvio: a cena (montada ou normalizada), a junção ou a trilha. */
export function pecaDaMontagem(fase: string, p: PendenteDaMontagem): string {
  if (fase === 'cenas') return `cena-${p.shot}`;
  if (fase === 'juntar') return p.norm ? `norm-${p.shot}` : 'juntar';
  return 'trilha';
}

/**
 * Confere as predições da montagem em andamento, uma passada. Devolve quantas seguem
 * rodando. Peça cuja saída expirou sai da fila (o id morto nunca é consultado de novo)
 * e fica fora do `srv`: na primeira vez, a montagem a reenvia no mesmo passo; já
 * reenviada, para com FRASE_MONTAGEM_EXPIROU. O resto segue como antes: passageira
 * fica na fila até o teto, prazo estourado cancela, falha do modelo vira MontagemFalhou.
 */
export async function conferirPendentesDaMontagem(srv: EstadoDaMontagem, f: FerramentasDaMontagem): Promise<number> {
  const agora = f.agora ?? Date.now;
  const pend = srv.pend ?? [];
  const still: PendenteDaMontagem[] = [];
  for (let i = 0; i < pend.length; i++) {
    const p = pend[i];
    // o estado vem antes do prazo: com o app fechado por mais de 40 min, a junção
    // já terminada (e paga) é aproveitada, não cancelada
    let url: string | null = null;
    let expirou = false;
    try {
      url = await f.consultar(p.rp_id);
    } catch (err) {
      if (f.passageiro(err) && (p.transient_n ?? 0) < f.maxPassageiras) {
        p.transient_n = (p.transient_n ?? 0) + 1;
        still.push(p);
        continue;
      }
      if (!saidaExpirou(err)) {
        srv.pend = [];
        throw new MontagemFalhou(errText(err));
      }
      expirou = true;
    }
    if (!expirou && !url) {
      if (agora() - p.submitted_at > f.prazoMs) {
        await f.cancelar(p.rp_id);
        srv.pend = [];
        throw new MontagemFalhou(`a montagem no Replicate passou de ${f.prazoMs / 60000} min`);
      }
      p.transient_n = 0; // respondeu: a contagem é de falhas SEGUIDAS
      still.push(p);
      continue;
    }
    if (!expirou) {
      try {
        await f.guardar(p, url as string);
        continue;
      } catch (err) {
        if (!saidaExpirou(err)) throw err;
      }
    }
    // a saída expirou: a peça sai da fila e da lista das normalizadas (senão a junção
    // pararia em "continua em outra resolução" sem ter tentado de novo)
    const peca = pecaDaMontagem(srv.fase, p);
    if (p.norm) srv.normalizadas = (srv.normalizadas ?? []).filter((s) => s !== p.shot);
    if (srv.reenviadas?.includes(peca)) {
      srv.pend = still.concat(pend.slice(i + 1));
      await f.gravar();
      throw new Error(FRASE_MONTAGEM_EXPIROU);
    }
    srv.reenviadas = [...(srv.reenviadas ?? []), peca];
  }
  srv.pend = still;
  await f.gravar();
  return still.length;
}

/** O estado da legenda no servidor (artifacts.srv_legenda, ou edit_active.leg). */
export interface LegendaPendente {
  rp_id?: string;
  submitted_at?: number;
  transient_n?: number;
  /** primeira tentativa de criar a predição (edição: prazo das tentativas de envio) */
  envio_inicio?: number;
  /** a legenda já foi reenviada uma vez porque a saída expirou */
  reenviado?: boolean;
}

export const MOTIVO_LEGENDA_EXPIROU =
  'o vídeo legendado ficou pronto enquanto o app estava fechado e o arquivo expirou no provedor';

/**
 * Legenda cuja saída expirou. Primeira vez: limpa o id (o próximo envio é uma predição
 * nova) e devolve true, para reenviar. Já reenviada: false, e o vídeo sai sem legenda
 * com MOTIVO_LEGENDA_EXPIROU.
 */
export function reenviarLegenda(st: LegendaPendente): boolean {
  if (st.reenviado) return false;
  st.reenviado = true;
  delete st.rp_id;
  delete st.submitted_at;
  delete st.transient_n;
  // o prazo das tentativas de envio recomeça: senão um 429 no reenvio, horas depois do
  // primeiro envio, já cairia em "recusou o vídeo"
  delete st.envio_inicio;
  return true;
}

/** Frase das cenas descartadas numa passada porque o arquivo expirou (pollPending). */
export function fraseCenasExpiradas(cenas: Array<number | string>): string {
  const lista = cenas.length > 1 ? `${cenas.slice(0, -1).join(', ')} e ${cenas[cenas.length - 1]}` : String(cenas[0]);
  const quem = cenas.length > 1 ? `As cenas ${lista} ficaram prontas` : `A cena ${lista} ficou pronta`;
  return `${quem} enquanto o app estava fechado e o arquivo expirou no provedor. ` +
    'Deixe o app aberto e clique em "Retomar produção" para gerar de novo.';
}
