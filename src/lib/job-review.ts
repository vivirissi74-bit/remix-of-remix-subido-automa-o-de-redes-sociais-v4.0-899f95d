// A aprovação muda content_pieces.status; o generation_jobs.status segue em
// `awaiting_review` para sempre. Quem pergunta "esta geração espera a revisão
// de alguém?" precisa olhar as peças do job, não só o status dele.

/** Peça que ainda espera a decisão de alguém (aprovar, rejeitar ou arquivar). */
export function pecaEsperaRevisao(status: string): boolean {
  return status === "draft";
}

/**
 * A geração está pendente de revisão?
 * - job fora de `awaiting_review`: não.
 * - peças ainda não lidas (`undefined`): sim. Sem saber, não se esconde pendência.
 * - peças lidas: só se alguma ainda está em rascunho. Todas aprovadas,
 *   publicadas, rejeitadas ou arquivadas (ou nenhuma peça sobrando): não.
 */
export function jobEsperaRevisao(
  jobStatus: string,
  pieceStatuses: readonly string[] | undefined,
): boolean {
  if (jobStatus !== "awaiting_review") return false;
  if (pieceStatuses === undefined) return true;
  return pieceStatuses.some(pecaEsperaRevisao);
}

/**
 * O Início mostra a linha "em revisão"?
 * `relendo`: o status das peças está velho e sendo lido de novo (logo depois de
 * aprovar, ou com a lista de jobs mudando). Nesse instante a linha não aparece:
 * mostrar "em revisão" para depois tirar seria afirmar o que ainda não se sabe.
 */
export function mostraRevisaoPendente(
  jobStatus: string,
  pieceStatuses: readonly string[] | undefined,
  relendo: boolean,
): boolean {
  if (jobStatus !== "awaiting_review" || relendo) return false;
  return jobEsperaRevisao(jobStatus, pieceStatuses);
}

export interface DestinoDaRevisao {
  to: string;
  params?: Record<string, string>;
  search?: Record<string, string>;
  titulo: string;
}

/**
 * Para onde leva a etapa "Revisão" da trilha da geração. Esperando: a fila de
 * rascunhos. Já revisada: a peça (ou a Biblioteca inteira), nunca o filtro de
 * rascunho, que estaria vazio dessas peças.
 */
export function destinoDaRevisao(
  revisada: boolean,
  pieces: readonly { id: string }[],
): DestinoDaRevisao {
  if (!revisada)
    return { to: "/biblioteca", search: { status: "draft" }, titulo: "Revisar na Biblioteca" };
  if (pieces.length === 1)
    return {
      to: "/biblioteca/$pieceId",
      params: { pieceId: pieces[0].id },
      titulo: "Abrir a peça",
    };
  return { to: "/biblioteca", titulo: "Ver as peças na Biblioteca" };
}

/** Agrupa `{job_id, status}` por job; todo job pedido entra, mesmo sem peça. */
export function statusDasPecasPorJob(
  jobIds: readonly string[],
  rows: readonly { job_id: string | null; status: string }[],
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const id of jobIds) out[id] = [];
  for (const row of rows) {
    if (row.job_id && out[row.job_id]) out[row.job_id].push(row.status);
  }
  return out;
}
