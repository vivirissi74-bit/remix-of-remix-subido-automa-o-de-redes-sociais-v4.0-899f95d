import { isClaudeOrder } from "@/lib/create-retry";
import { PROCESSING_JOB_STATUSES, type GenerationJob } from "@/hooks/use-generation-jobs";

/**
 * Parada há mais que isto, a tela pede ao servidor para retomar a geração
 * (resume-job, caminho "travado", que exige 8 min: RETOMADA_APOS_MIN). Um minuto
 * de folga para diferença de relógio entre o navegador e o servidor. Os dois
 * ficam acima da vida máxima de um processo de edge function (400 s): quando a
 * retomada chega, o processo antigo já morreu (12/11/2026, job 45ba2e83).
 */
export const RETOMADA_APOS_MS = 9 * 60_000;

/**
 * A geração está parada e deve ser retomada agora? Pedido ao Claude pelo
 * conector fica de fora: ele espera o Claude da pessoa, não um processo.
 */
export function precisaRetomar(
  job: Pick<GenerationJob, "status" | "updated_at" | "timings">,
  agora: number,
): boolean {
  if (!PROCESSING_JOB_STATUSES.includes(job.status)) return false;
  if (isClaudeOrder(job as GenerationJob)) return false;
  // amostra do teste de tom e "nova versão" têm um fecho próprio no processo
  // que as criou (arquivar a original, contar a rodada): ficam com o vigia
  const t = (job.timings ?? {}) as { sample?: unknown; regenerated_from?: unknown };
  if (t.sample === true || t.regenerated_from) return false;
  const atualizado = Date.parse(job.updated_at);
  return Number.isFinite(atualizado) && agora - atualizado > RETOMADA_APOS_MS;
}
