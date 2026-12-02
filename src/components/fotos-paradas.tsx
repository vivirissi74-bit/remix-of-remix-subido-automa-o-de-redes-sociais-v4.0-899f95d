// Lote de fotos que parou no meio (a função caiu sem gravar falha): a linha que diz o
// que aconteceu e o que a tela está fazendo. Usada na página da peça e no Criar.

import { Spinner } from "@/components/ui/spinner";
import type { useRetomarFotosParadas } from "@/hooks/use-retomar-fotos";

/**
 * Lote de fotos que parou no meio: o que aconteceu e o que a tela está fazendo
 * (retomando as que faltam, sozinha) ou o botão para tentar de novo.
 */
export function FotosParadasLinha({
  job,
  estado,
  comoStatus = true,
}: {
  job: { done: number; total: number };
  estado: ReturnType<typeof useRetomarFotosParadas>;
  /** false dentro de um elemento que já é role="status" (o selo da prévia) */
  comoStatus?: boolean;
}) {
  const faltam = Math.max(job.total - job.done, 0);
  return (
    <span
      role={comoStatus ? "status" : undefined}
      aria-busy={comoStatus ? estado.retomando : undefined}
      className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums text-[var(--via-text-muted)]"
    >
      {estado.retomando ? <Spinner className="size-3" /> : null}
      {estado.retomando
        ? `As fotos pararam em ${job.done} de ${job.total}. Conferindo o que faltou…`
        : estado.erro
          ? `As fotos pararam em ${job.done} de ${job.total}. ${estado.erro}`
          : `As fotos pararam em ${job.done} de ${job.total}.`}
      {!estado.retomando ? (
        <button type="button" className="font-medium underline" onClick={estado.tentarDeNovo}>
          {faltam === 1 ? "Criar a foto que falta" : "Criar as fotos que faltam"}
        </button>
      ) : null}
    </span>
  );
}
