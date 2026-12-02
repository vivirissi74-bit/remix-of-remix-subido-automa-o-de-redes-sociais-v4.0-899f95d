import { Link, useNavigate } from "@tanstack/react-router";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Ban,
  Check,
  ChevronDown,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { useState } from "react";
import { toast } from "@/lib/toast";

import { AngleSelector } from "@/components/angle-selector";
import { ChannelIcon } from "@/components/criar/channel-tiles";
import { ProgressRing, StageSegments } from "@/components/criar/job-progress";
import {
  pipelineFraction,
  stageDetail,
  stageTitle,
  stageViews,
  withClaude,
} from "@/components/criar/job-stage";
import { JobTimeline } from "@/components/job-timeline";
import { AbrirNoClaude } from "@/components/prompt/abrir-no-claude";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { CHANNEL_TYPE_LABELS } from "@/hooks/use-channels";
import { PIECE_STATUS_LABELS, type PieceStatus } from "@/hooks/use-content-pieces";
import {
  CANCELLABLE_JOB_STATUSES,
  JOB_STATUS_LABELS,
  PROCESSING_JOB_STATUSES,
  isTerminalStatus,
  useCancelJob,
  useCreateGenerationJob,
  useJobPieces,
  useResumeJob,
  type GenerationJob,
  type JobStatus,
} from "@/hooks/use-generation-jobs";
import { isAlreadyResumed } from "@/lib/angle-choice";
import { promptDeConteudo } from "@/lib/claude-prompt";
import {
  eraSoReel,
  isClaudeOrder,
  readStoredCreateRequest,
  retryPlan,
  storeCreateRequest,
} from "@/lib/create-retry";
import { humanizeError } from "@/lib/humanize-error";
import { jobEsperaRevisao } from "@/lib/job-review";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/spinner";

// ---------------------------------------------------------------------------
// Uma geração em dois formatos do kit: a LINHA (`/criar`, lista) com anel +
// segmentos e uma ação no lugar, e o DETALHE (`/criar/$jobId`) com o painel
// de progresso, a trilha fina, o briefing, o ângulo e as peças em ladrilhos.
// ---------------------------------------------------------------------------

const PROCESSING_SET: ReadonlySet<JobStatus> = new Set(PROCESSING_JOB_STATUSES);
const CANCELLABLE_SET: ReadonlySet<JobStatus> = new Set(CANCELLABLE_JOB_STATUSES);

export function JobStatusChip({ status, label: custom }: { status: JobStatus; label?: string }) {
  const label = custom ?? JOB_STATUS_LABELS[status] ?? status;
  return (
    <span className="via-meta-chip">
      {PROCESSING_SET.has(status) ? <Spinner className="size-3" /> : null}
      {label}
    </span>
  );
}

/**
 * "Tentar de novo" da lista, igual ao do detalhe (lib/create-retry.ts): retoma
 * a mesma geração ou, quando retomar falharia de novo (geração perdida, modelo
 * ou formatos só no pedido), refaz o pedido e abre a geração nova.
 */
function useRetry(job: GenerationJob) {
  const resumeJob = useResumeJob();
  const createJob = useCreateGenerationJob();
  const navigate = useNavigate();
  const pending = resumeJob.isPending || createJob.isPending;
  const retry = () => {
    if (pending || job.status !== "failed") return;
    const plan = retryPlan(job, readStoredCreateRequest());
    // geração antiga só de Reel: vídeo se cria em Vídeos
    if (plan.kind === "video") {
      void navigate({ to: "/videos/novo" });
      return;
    }
    const onError = (error: Error) => {
      // outro clique (ou outra aba) já retomou: a geração está andando
      if (isAlreadyResumed(error)) return;
      toast.error("Não foi possível tentar de novo", { description: humanizeError(error.message) });
    };
    if (plan.kind === "resume") {
      resumeJob.mutate(
        { job_id: plan.jobId },
        {
          onSuccess: () =>
            toast.success("Geração retomada", {
              description: isClaudeOrder(job)
                ? "O pedido voltou para o seu Claude."
                : "Ela continua da última etapa concluída.",
            }),
          onError,
        },
      );
      return;
    }
    createJob.mutate(plan.input, {
      onSuccess: ({ job_id }) => {
        storeCreateRequest({ jobId: job_id, input: plan.input });
        toast.success("Geração refeita", { description: "O pedido recomeçou do início." });
        void navigate({ to: "/criar/$jobId", params: { jobId: job_id } });
      },
      onError,
    });
  };
  return { retry, pending, video: eraSoReel(job) };
}

// ---------------------------------------------------------------------------
// Linha da lista
// ---------------------------------------------------------------------------

export function JobRow({ job }: { job: GenerationJob }) {
  const [angleOpen, setAngleOpen] = useState(false);
  const { retry, pending: retrying, video } = useRetry(job);

  const terminal = isTerminalStatus(job.status);
  const failed = job.status === "failed";
  const needsAngle = job.status === "awaiting_angle";
  // a aprovação muda a peça, não o job: com todas as peças já decididas a
  // linha não diz mais "em revisão"
  const jobPieces = useJobPieces(job.id, { enabled: job.status === "awaiting_review" });
  const revisada =
    job.status === "awaiting_review" &&
    !jobEsperaRevisao(
      job.status,
      jobPieces.data?.map((piece) => piece.status),
    );
  const title = job.prompt.split("\n")[0].trim() || "Peça sem tema";
  const channels = (job.classification?.channel_types ?? []).map(
    (type) => CHANNEL_TYPE_LABELS[type] ?? type,
  );

  return (
    <article
      className="via-row-card via-row-signature rounded-[var(--via-radius-md)] !px-4 !py-3"
      aria-label={title}
    >
      <div className="flex items-center gap-4">
        {terminal || revisada ? (
          <TerminalMark status={revisada ? "done" : job.status} />
        ) : (
          <ProgressRing
            size="sm"
            fraction={pipelineFraction(job)}
            label={`${stageTitle(job)}, ${Math.round(pipelineFraction(job) * 100)}% da geração`}
          >
            {PROCESSING_SET.has(job.status) ? (
              <Spinner className="size-3.5 text-[var(--via-text-muted)]" />
            ) : null}
          </ProgressRing>
        )}

        <div className="min-w-0 flex-1">
          <p
            className="truncate text-sm font-medium text-[var(--via-text-primary)]"
            title={job.prompt}
          >
            {title}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--via-text-muted)]">
            <JobStatusChip status={job.status} label={revisada ? "revisada" : undefined} />
            <span>
              {formatDistanceToNow(new Date(job.created_at), { addSuffix: true, locale: ptBR })}
            </span>
            {channels.length > 0 ? <span className="truncate">{channels.join(" · ")}</span> : null}
          </div>
          {failed && job.error ? (
            <p
              className="mt-1 truncate text-xs text-[var(--via-text-muted)]"
              title={humanizeError(job.error)}
            >
              {humanizeError(job.error)}
            </p>
          ) : null}
          {!terminal && !revisada ? (
            <StageSegments views={stageViews(job)} className="mt-2.5 max-w-xs" />
          ) : null}
        </div>

        {failed ? (
          <Button size="sm" variant="outline" onClick={retry} disabled={retrying}>
            {retrying ? (
              <Spinner />
            ) : video ? (
              <ArrowRight aria-hidden="true" />
            ) : (
              <RefreshCw aria-hidden="true" />
            )}
            {retrying ? "Tentando…" : video ? "Criar em Vídeos" : "Tentar de novo"}
          </Button>
        ) : needsAngle ? (
          <Button
            size="sm"
            aria-expanded={angleOpen}
            aria-controls={`angle-${job.id}`}
            onClick={() => setAngleOpen((value) => !value)}
          >
            Escolher ângulo
            <ChevronDown
              className={cn(
                "transition-transform duration-[var(--via-dur)]",
                angleOpen && "rotate-180",
              )}
              aria-hidden="true"
            />
          </Button>
        ) : (
          <Button asChild size="sm" variant="outline">
            <Link to="/criar/$jobId" params={{ jobId: job.id }}>
              Abrir<span className="sr-only"> página da postagem</span>
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        )}
      </div>

      {needsAngle && angleOpen ? (
        <div id={`angle-${job.id}`} className="mt-4 border-t border-[var(--via-border-soft)] pt-4">
          <AngleSelector job={job} />
        </div>
      ) : null}
    </article>
  );
}

/** Estado final no poço de ícone do kit: concluída, falhou, cancelada. */
function TerminalMark({ status }: { status: JobStatus }) {
  return (
    <span className="ce-tile-well" aria-hidden="true">
      {status === "done" ? (
        <Check className="size-4 text-[var(--via-text-primary)]" />
      ) : status === "failed" ? (
        <AlertCircle className="size-4 text-[var(--via-coral-dark)]" />
      ) : (
        <Ban className="size-4 text-[var(--via-text-muted)]" />
      )}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Detalhe (página da postagem)
// ---------------------------------------------------------------------------

export function JobDetail({ job }: { job: GenerationJob }) {
  const cancelJob = useCancelJob();
  const views = stageViews(job);
  const fraction = pipelineFraction(job);
  const failed = job.status === "failed";
  const cancellable = CANCELLABLE_SET.has(job.status);
  const showPieces = job.status === "awaiting_review" || job.status === "done";
  // a aprovação muda a peça, não o job: com todas as peças já decididas, a
  // página não pode seguir pedindo "revise a peça na Biblioteca"
  const jobPieces = useJobPieces(job.id, { enabled: job.status === "awaiting_review" });
  const revisada =
    job.status === "awaiting_review" &&
    !jobEsperaRevisao(
      job.status,
      jobPieces.data?.map((piece) => piece.status),
    );
  const title = revisada ? "Revisada" : stageTitle(job);
  const detail = revisada ? null : stageDetail(job);

  // cancelar descarta o trabalho feito e não volta: pede confirmação
  const [cancelling, setCancelling] = useState(false);
  const cancel = () =>
    cancelJob.mutateAsync(job.id).then(
      () => {
        toast.success("Geração cancelada.");
      },
      (error: Error) =>
        toast.error("Não foi possível cancelar", { description: humanizeError(error.message) }),
    );

  return (
    <div className="space-y-8">
      <section
        aria-labelledby="job-stage-title"
        className="via-tile via-tile--atmos ce-chart-empty !p-5 sm:!p-6"
      >
        <div className="flex flex-wrap items-center gap-5">
          <ProgressRing
            fraction={fraction}
            failed={failed}
            label={`${title}, ${Math.round(fraction * 100)}% da geração`}
          >
            {job.status === "done" || revisada ? (
              <Check className="size-5 text-[var(--via-text-primary)]" aria-hidden="true" />
            ) : failed ? (
              <AlertTriangle className="size-5 text-[var(--via-coral-dark)]" aria-hidden="true" />
            ) : job.status === "cancelled" ? (
              <Ban className="size-5 text-[var(--via-text-muted)]" aria-hidden="true" />
            ) : (
              <span className="font-mono text-sm font-medium tabular-nums text-[var(--via-text-primary)]">
                {Math.round(fraction * 100)}%
              </span>
            )}
          </ProgressRing>

          <div className="min-w-0 flex-1 space-y-2.5">
            <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-[var(--via-text-muted)]">
              Geração
            </p>
            <h2
              id="job-stage-title"
              className="text-lg font-medium leading-tight tracking-[-0.02em] text-[var(--via-text-primary)] sm:text-xl"
            >
              {title}
            </h2>
            {detail ? <p className="text-sm text-[var(--via-text-muted)]">{detail}</p> : null}
            {withClaude(job) ? (
              // pedido ao seu Claude: o próximo passo é abrir o Claude com o pedido pronto
              <div className="mt-1" data-testid="abrir-no-claude">
                <AbrirNoClaude prompt={promptDeConteudo(job.id, job.prompt)} />
              </div>
            ) : (
              <StageSegments views={views} withLabels className="max-w-md" />
            )}
          </div>

          {cancellable ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setCancelling(true)}
                disabled={cancelJob.isPending}
                className="text-[var(--via-text-muted)] hover:text-[var(--via-coral-dark)]"
              >
                <XCircle aria-hidden="true" />
                Cancelar geração
              </Button>
              <ConfirmDialog
                open={cancelling}
                onOpenChange={setCancelling}
                title="Cancelar esta geração?"
                description="A geração para agora e o que já foi escrito é descartado. O que a IA já usou até aqui não volta. Para ter a peça, você vai precisar gerar de novo."
                confirmLabel="Cancelar geração"
                busyLabel="Cancelando…"
                onConfirm={cancel}
              />
            </>
          ) : null}
        </div>

        <div className="mt-5">
          <JobTimeline job={job} />
        </div>
      </section>

      <section aria-labelledby="job-brief-title" className="space-y-1.5">
        <p id="job-brief-title" className="via-eyebrow">
          Briefing
        </p>
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--via-text-body)]">
          {job.prompt}
        </p>
      </section>

      {job.status === "awaiting_angle" ? <AngleSelector job={job} /> : null}
      {showPieces ? <JobPieces jobId={job.id} /> : null}
    </div>
  );
}

function JobPieces({ jobId }: { jobId: string }) {
  const piecesQuery = useJobPieces(jobId);
  const pieces = piecesQuery.data ?? [];

  return (
    <section aria-labelledby="job-pieces-title" className="space-y-3">
      <p id="job-pieces-title" className="via-eyebrow">
        Peças
      </p>
      {piecesQuery.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
          {Array.from({ length: 2 }).map((_, index) => (
            <Skeleton key={index} className="h-[4.75rem] w-full rounded-[var(--via-radius-lg)]" />
          ))}
        </div>
      ) : pieces.length === 0 ? (
        <p className="text-sm text-[var(--via-text-muted)]">
          Salvando as peças. Elas aparecem aqui em instantes.
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {pieces.map((piece, index) => {
            const status = PIECE_STATUS_LABELS[piece.status as PieceStatus] ?? piece.status;
            return (
              <li
                key={piece.id}
                className="ce-reveal"
                style={{ "--ce-reveal-delay": `${index * 60}ms` } as React.CSSProperties}
              >
                <Link
                  to="/biblioteca/$pieceId"
                  params={{ pieceId: piece.id }}
                  className="via-tile via-tile--atmos via-tile--lift ce-tile group flex h-full w-full items-start gap-3 rounded-[var(--via-radius-lg)] !p-4 text-left focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]"
                >
                  <span className="ce-tile-well">
                    <ChannelIcon type={piece.channel_type} className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2 text-sm font-medium text-[var(--via-text-primary)]">
                      <span className="truncate">
                        {CHANNEL_TYPE_LABELS[piece.channel_type] ?? piece.channel_type}
                      </span>
                      <ArrowRight
                        className="size-4 shrink-0 text-[var(--via-text-faint)] transition-transform duration-[var(--via-dur)] group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </span>
                    <span className="mt-0.5 block text-xs leading-snug text-[var(--via-text-muted)]">
                      {status}
                      {piece.status === "draft" ? " · aprove ou edite na Biblioteca" : ""}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
