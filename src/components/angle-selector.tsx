import { ArrowRight, Compass } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "@/lib/toast";

import { isAngleAlreadyChosen } from "@/lib/angle-choice";
import { humanizeError } from "@/lib/humanize-error";

import { useResumeJob, type AngleOption, type GenerationJob } from "@/hooks/use-generation-jobs";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/spinner";

interface AngleSelectorProps {
  job: GenerationJob;
}

/**
 * Seletor de ângulo (`/criar` — estado `awaiting_angle`): ladrilhos de vidro
 * do kit com as 3-4 opções de `classification.angles[]` (título + gancho +
 * racional). Clique → `resume-job {job_id, selected_angle}` e a trilha retoma
 * via Realtime. Composição aberta: etiqueta, frase e a grade — sem caixa.
 */
/** Teto da espera pela geração sair da escolha de ângulo antes de liberar os botões. */
const ANGLE_WAIT_MS = 30_000;

export function AngleSelector({ job }: AngleSelectorProps) {
  const resumeJob = useResumeJob();
  // O ângulo clicado fica marcado e os botões desligados até a geração sair de
  // "escolha o ângulo" (o componente sai da tela). Só um erro libera de novo.
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const locked = resumeJob.isPending || pendingId !== null;

  // aceito e a geração não andou: depois do teto, deixa escolher de novo
  useEffect(() => {
    if (!accepted) return;
    const timer = window.setTimeout(() => {
      setAccepted(false);
      setPendingId(null);
    }, ANGLE_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [accepted]);

  const angles = job.classification?.angles ?? [];

  const choose = (angle: AngleOption) => {
    if (locked) return;
    setPendingId(angle.id);
    resumeJob.mutate(
      { job_id: job.id, selected_angle: angle },
      {
        onSuccess: () => {
          setAccepted(true);
          toast.success("Ângulo escolhido", {
            description: "A geração continua com esse ângulo.",
          });
        },
        onError: (error) => {
          // outro clique (ou outra aba) já reservou o ângulo: a geração já anda
          if (isAngleAlreadyChosen(error)) {
            setAccepted(true);
            return;
          }
          setPendingId(null);
          toast.error("Não foi possível continuar", {
            description: humanizeError(error.message),
          });
        },
      },
    );
  };

  const thesis = job.classification?.thesis;

  return (
    <section aria-labelledby={`angle-title-${job.id}`} className="space-y-4">
      <div className="flex items-start gap-2.5">
        <span className="ce-tile-well !size-8 !rounded-[10px]">
          <Compass className="size-4 text-[var(--via-text-primary)]" aria-hidden="true" />
        </span>
        <div className="min-w-0 space-y-1">
          <p
            id={`angle-title-${job.id}`}
            className="text-base font-medium text-[var(--via-text-primary)]"
          >
            Escolha por onde a peça vai
          </p>
          {/* explica o que é e como escolher (pedido do Samuel, 11/11/2026: as
              opções vinham todas iguais e era difícil saber qual era boa) */}
          <p className="text-sm text-[var(--via-text-muted)]">
            O mesmo tema pode ser contado de jeitos diferentes. Leia a abertura de cada opção e
            escolha a que mais soa como a sua marca. Não há resposta errada: dá para gerar outra
            versão depois.
          </p>
        </div>
      </div>

      {thesis ? (
        <div className="rounded-[var(--via-radius-md)] bg-[var(--via-navy-03)] px-4 py-3">
          <p className="via-eyebrow">Ideia central</p>
          <p className="mt-0.5 text-sm text-[var(--via-text-primary)]">{thesis}</p>
        </div>
      ) : null}

      {angles.length === 0 ? (
        <p className="text-sm text-[var(--via-text-muted)]">
          Nenhum ângulo foi sugerido. Clique em Cancelar geração e gere de novo com um tema mais
          específico.
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {angles.map((angle, index) => {
            const isChosen = pendingId === angle.id;
            return (
              <li key={angle.id}>
                <button
                  type="button"
                  data-testid="angle-option"
                  onClick={() => choose(angle)}
                  disabled={locked}
                  className={cn(
                    "via-tile via-tile--lift ce-tile group flex h-full w-full flex-col items-stretch gap-3 rounded-[var(--via-radius-lg)] !p-4 text-left",
                    "hover:border-[var(--via-navy-20)] focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]",
                    "disabled:pointer-events-none disabled:opacity-60",
                    isChosen && "!border-[var(--via-navy)] !opacity-100",
                  )}
                >
                  <span className="space-y-1">
                    <span className="via-eyebrow block">Opção {index + 1}</span>
                    <span className="block text-base font-medium leading-snug text-[var(--via-text-primary)]">
                      {angle.title}
                    </span>
                  </span>

                  <span className="block rounded-[var(--via-radius-md)] bg-[var(--via-navy-03)] px-3 py-2.5">
                    <span className="via-eyebrow block">Como abriria</span>
                    <span className="mt-0.5 block text-sm italic leading-snug text-[var(--via-text-primary)]">
                      “{angle.hook}”
                    </span>
                  </span>

                  {angle.rationale ? (
                    <span className="block">
                      <span className="via-eyebrow block">Por que funciona</span>
                      <span className="mt-0.5 block text-[0.8125rem] leading-snug text-[var(--via-text-muted)]">
                        {angle.rationale}
                      </span>
                    </span>
                  ) : null}

                  <span className="mt-auto flex items-center justify-between border-t border-[var(--via-border-soft)] pt-3 text-sm font-medium text-[var(--via-text-primary)]">
                    {isChosen ? "Seguindo por este…" : "Seguir por este"}
                    {isChosen ? (
                      <Spinner className="size-4 shrink-0 text-[var(--via-text-muted)]" />
                    ) : (
                      <ArrowRight
                        className="size-4 shrink-0 transition-transform duration-[var(--via-dur)] group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
