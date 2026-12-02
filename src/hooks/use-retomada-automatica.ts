import { useEffect, useRef, useState } from "react";

import {
  PROCESSING_JOB_STATUSES,
  useResumeJob,
  type GenerationJob,
} from "@/hooks/use-generation-jobs";
import { useSession } from "@/hooks/use-session";
import { humanizeError } from "@/lib/humanize-error";
import { isAlreadyResumed } from "@/lib/angle-choice";
import { precisaRetomar } from "@/lib/retomada-automatica";

export type EstadoDaRetomada =
  | { fase: "nada" }
  /** parada há mais de 9 min: a tela avisa e pede para continuar */
  | { fase: "retomando" }
  | { fase: "falhou"; mensagem: string; tentar: () => void };

/**
 * Enquanto a tela mostra uma geração em andamento, confere se ela parou (o
 * processo do servidor foi reciclado no meio de uma etapa) e pede para
 * continuar de onde parou. Só para quem criou a geração: a de outra pessoa
 * fica com o vigia do servidor. Devolve o que a tela deve dizer.
 */
export function useRetomadaAutomatica(job: GenerationJob | null | undefined): EstadoDaRetomada {
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const { mutate, isPending } = useResumeJob();
  const tentada = useRef<string | null>(null);
  const [agora, setAgora] = useState(() => Date.now());
  const [erro, setErro] = useState<string | null>(null);

  const minha = Boolean(job && userId && job.created_by === userId);
  const andando = Boolean(job && PROCESSING_JOB_STATUSES.includes(job.status));
  const parada = minha && job ? precisaRetomar(job, agora) : false;

  // relógio só enquanto a geração anda: peça pronta não re-renderiza a tela
  useEffect(() => {
    if (!minha || !andando) return;
    const relogio = window.setInterval(() => setAgora(Date.now()), 60_000);
    return () => window.clearInterval(relogio);
  }, [minha, andando]);

  const retomar = (jobId: string) => {
    setErro(null);
    mutate(
      { job_id: jobId },
      {
        onError: (error) => {
          // outra aba ou o vigia já retomou: está andando
          if (isAlreadyResumed(error)) return;
          if ((error as { status?: number }).status === 409) {
            // "ainda em processamento" (relógio do navegador adiantado): libera
            // para tentar de novo no próximo minuto, em vez de desistir desta parada
            if (/ainda em processamento/i.test(error.message)) tentada.current = null;
            return;
          }
          setErro(humanizeError(error.message));
        },
      },
    );
  };

  const jobId = job?.id;
  const updatedAt = job?.updated_at;
  useEffect(() => {
    if (!parada || !jobId) return;
    const marca = `${jobId}:${updatedAt}`;
    if (tentada.current === marca) return;
    tentada.current = marca;
    retomar(jobId);
    // retomar é estável o bastante: o que importa é a parada (id + updated_at)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parada, jobId, updatedAt]);

  if (erro && jobId) return { fase: "falhou", mensagem: erro, tentar: () => retomar(jobId) };
  if (parada || isPending) return { fase: "retomando" };
  return { fase: "nada" };
}
