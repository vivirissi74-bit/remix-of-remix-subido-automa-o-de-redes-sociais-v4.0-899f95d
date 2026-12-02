import { Link, useNavigate } from "@tanstack/react-router";
import { AlertTriangle, ArrowRight, Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AngleSelector } from "@/components/angle-selector";
import { BrandIcon } from "@/components/brand-icon";
import { ProgressRing, StageSegments } from "@/components/criar/job-progress";
import {
  paraDeAcompanhar,
  pipelineFraction,
  stageDetail,
  stageTitle,
  stageViews,
  withClaude,
} from "@/components/criar/job-stage";
import { StepPublish } from "@/components/setup/step-publish";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { CHANNEL_TYPE_LABELS } from "@/hooks/use-channels";
import { useCreationLine } from "@/hooks/use-creation-line";
import {
  useCancelJob,
  useCreateGenerationJob,
  useGenerationJob,
  useJobPieces,
  useResumeJob,
} from "@/hooks/use-generation-jobs";
import { AbrirNoClaude } from "@/components/prompt/abrir-no-claude";
import { promptDeConteudo } from "@/lib/claude-prompt";
import { useSession } from "@/hooks/use-session";
import {
  isSomeoneElses,
  readStoredCreateRequest,
  retryLine,
  retryPlan,
  storeCreateRequest,
} from "@/lib/create-retry";
import { humanizeError } from "@/lib/humanize-error";
import { storeCreateJob } from "@/components/criar/create-job-storage";
import { useRetomadaAutomatica } from "@/hooks/use-retomada-automatica";
import { isAlreadyResumed } from "@/lib/angle-choice";
import { toast } from "@/lib/toast";
import { Spinner } from "@/components/ui/spinner";
import { referenceFailedFrom, referenceFailedNotice } from "@/lib/reference-failed";

// ---------------------------------------------------------------------------
// A criação acontece AQUI, na própria tela Criar — sem ir para /criar/{id} nem
// para a Biblioteca. Três estados no mesmo lugar:
//   criando  → anel, etapa, formatos; escolha de ângulo quando o motor pede
//   parou    → motivo em português e "Tentar de novo", que refaz o MESMO
//              pedido (lib/create-retry.ts) e volta direto para o progresso;
//              "Criar outra coisa" é o caminho para o formulário vazio
//   pronto   → as peças com aprovar/publicar inline (StepPublish) e
//              "Criar outra"
// O id da geração fica em localStorage: recarregar a página volta aqui.
// ---------------------------------------------------------------------------

const POLL_MS = 4000;
const TERMINAL = new Set(["done", "failed", "cancelled"]);
/** Teto da espera pelo primeiro sinal da geração retomada antes de liberar o botão. */
const RESUME_WAIT_MS = 30_000;

export function CreationStage({
  jobId,
  onRestart,
  onRetried,
}: {
  jobId: string;
  /** Volta ao formulário vazio. */
  onRestart: () => void;
  /** "Tentar de novo" abriu uma geração nova com o mesmo pedido: ela entra em cena. */
  onRetried: (jobId: string) => void;
}) {
  // Retomada aceita pelo servidor: o status só sai de "failed" quando a esteira
  // grava a primeira etapa. Até lá o botão segue ocupado (sem clique duplo); a
  // marca é o updated_at da geração no momento do clique.
  const [resumedAt, setResumedAt] = useState<string | null>(null);
  // os slides da peça começando ou sendo criados como imagem (lote 4): a peça já pode ser
  // revisada, mas o título não diz só "Pronto" enquanto eles chegam
  const [faseDosSlides, setFaseDosSlides] = useState<"criando" | "comecando" | null>(null);
  // a leitura a cada 4 s para no estado final (o Realtime segue avisando); volta
  // enquanto uma retomada espera a primeira etapa
  const jobQuery = useGenerationJob(jobId, {
    refetchInterval: (current) =>
      resumedAt !== null || !paraDeAcompanhar(current?.status) ? POLL_MS : false,
  });
  const job = jobQuery.data ?? null;
  const ready = job?.status === "awaiting_review" || job?.status === "done";
  const piecesQuery = useJobPieces(jobId, { enabled: ready });
  const pieces = piecesQuery.data ?? [];
  // modelo pedido e não aplicado: o resultado diz que a peça saiu no Editorial da casa
  const modeloNaoAplicado =
    pieces
      .map((p) => referenceFailedNotice(referenceFailedFrom(p.modelo_falhou), "criar"))
      .find((aviso) => aviso !== null) ?? null;
  const terminal = job ? TERMINAL.has(job.status) : false;
  const cancelJob = useCancelJob();
  // processo do servidor reciclado no meio de uma etapa: retoma sozinha
  const retomada = useRetomadaAutomatica(jobQuery.data);
  const resumeJob = useResumeJob();
  const createJob = useCreateGenerationJob();
  const navigate = useNavigate();
  // cancelar descarta o trabalho feito e não volta: pede confirmação
  const [cancelling, setCancelling] = useState(false);
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  useEffect(() => {
    if (!resumedAt) return;
    const timer = window.setTimeout(() => setResumedAt(null), RESUME_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [resumedAt]);
  // A frase do que está sendo feito: só enquanto a esteira roda aqui (não na
  // espera pelo Claude, na escolha de ângulo nem em estado final).
  const liveLine = useCreationLine(
    job && !TERMINAL.has(job.status) && job.status !== "awaiting_angle" && !withClaude(job)
      ? job.status
      : null,
  );

  // geração apagada → volta ao formulário
  const cleared = useRef(false);
  useEffect(() => {
    if (!cleared.current && jobQuery.isSuccess && jobQuery.data === null) {
      cleared.current = true;
      onRestart();
    }
  }, [jobQuery.isSuccess, jobQuery.data, onRestart]);

  // geração de OUTRA pessoa guardada neste navegador (alguém saiu e outra pessoa
  // entrou): não entra em cena, e o pedido guardado dela é esquecido
  const foreign = job ? isSomeoneElses(job, userId) : false;
  useEffect(() => {
    if (!foreign || cleared.current) return;
    cleared.current = true;
    storeCreateRequest(null);
    onRestart();
  }, [foreign, onRestart]);

  // a leitura da criação guardada falhou (rede): diz o que houve e dá saída
  if (!job && jobQuery.isError) {
    return (
      <div className="space-y-3" role="status" data-testid="criacao-erro-leitura">
        <p className="text-sm text-[var(--via-text-muted)]">
          Não deu para abrir a sua última criação agora. Ela continua guardada: confira a conexão e
          tente de novo, ou comece outra.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button variant="outline" size="sm" onClick={() => void jobQuery.refetch()}>
            Tentar de novo
          </Button>
          <Button variant="ghost" size="sm" onClick={onRestart}>
            Criar outra coisa
          </Button>
        </div>
      </div>
    );
  }

  if (!job || foreign) {
    return (
      <div
        className="flex items-center gap-3 text-sm text-[var(--via-text-muted)]"
        aria-busy="true"
      >
        <Spinner className="size-4" />
        {jobQuery.isLoading ? "Começando a criar…" : "Procurando a sua criação…"}
      </div>
    );
  }

  const failed = job.status === "failed";
  const cancelled = job.status === "cancelled";
  const criandoSlides = ready && pieces.length > 0 && faseDosSlides !== null;
  const fraction = pipelineFraction(job);
  const detail = stageDetail(job);
  const retrying =
    resumeJob.isPending ||
    createJob.isPending ||
    (failed && resumedAt !== null && resumedAt === job.updated_at);

  // como o "Tentar de novo" vai refazer: continuar a mesma geração ou começar
  // outra com o mesmo pedido (a linha ao lado do botão diz qual, com o custo)
  const plan = retryPlan(job, readStoredCreateRequest());
  // retomada aceita: a criação já voltou a andar, mesmo antes da primeira etapa
  const resuming = failed && retrying;

  const retry = () => {
    if (retrying) return;
    // geração antiga só de Reel: vídeo se cria em Vídeos. Sai de cena antes, para a
    // criação parada não voltar ao Criar (o efeito do storage pode não rodar na troca de rota)
    if (plan.kind === "video") {
      storeCreateJob(null);
      onRestart();
      void navigate({ to: "/videos/novo" });
      return;
    }
    const onError = (error: Error) => {
      // outro clique (ou outra aba) já retomou: a geração está andando
      if (isAlreadyResumed(error)) return;
      toast.error("Não foi possível tentar de novo", {
        description: humanizeError(error.message),
      });
    };
    if (plan.kind === "resume") {
      const mark = job.updated_at;
      resumeJob.mutate({ job_id: plan.jobId }, { onSuccess: () => setResumedAt(mark), onError });
      return;
    }
    createJob.mutate(plan.input, {
      onSuccess: ({ job_id }) => {
        storeCreateRequest({ jobId: job_id, input: plan.input });
        onRetried(job_id);
      },
      onError,
    });
  };

  return (
    <section className="space-y-6" aria-live="polite" data-testid="criacao">
      <div className="flex flex-wrap items-center gap-5">
        <ProgressRing
          fraction={fraction}
          failed={failed}
          label={`${stageTitle(job)}, ${Math.round(fraction * 100)}% da criação`}
        >
          {criandoSlides ? (
            <Spinner className="size-5" />
          ) : ready ? (
            <Check className="size-5 text-[var(--via-text-primary)]" aria-hidden="true" />
          ) : failed ? (
            <AlertTriangle className="size-5 text-[var(--via-coral-dark)]" aria-hidden="true" />
          ) : (
            <span className="font-mono text-sm font-medium tabular-nums text-[var(--via-text-primary)]">
              {Math.round(fraction * 100)}%
            </span>
          )}
        </ProgressRing>
        <div className="min-w-0 flex-1 space-y-2">
          <h2 className="text-lg font-medium leading-tight tracking-[-0.02em] text-[var(--via-text-primary)]">
            {resuming
              ? "Retomando a criação"
              : failed
                ? "A criação parou"
                : cancelled
                  ? "Criação cancelada"
                  : criandoSlides
                    ? "Pronto para revisar · criando os slides"
                    : ready && pieces.length
                      ? `${
                          // reescritas esgotadas: a peça veio para revisar, não aprovada
                          pieces.some((p) => p.verdict === "rewrite")
                            ? "Pronto para revisar"
                            : "Pronto"
                        }: ${pieces.length === 1 ? "1 peça" : `${pieces.length} peças`}`
                      : stageTitle(job)}
          </h2>
          {ready && pieces.length ? (
            <p className="text-xs text-[var(--via-text-muted)]">
              {pieces.map((p) => CHANNEL_TYPE_LABELS[p.channel_type] ?? p.channel_type).join(" · ")}
            </p>
          ) : null}
          {failed || (detail && !ready) ? (
            <p className="text-sm text-[var(--via-text-muted)]">
              {resuming
                ? "Continuando de onde parou. O andamento aparece aqui em instantes."
                : failed
                  ? humanizeError(job.error ?? "")
                  : detail}
            </p>
          ) : null}
          {retomada.fase === "retomando" && !resuming ? (
            <p role="status" className="text-sm text-[var(--via-text-muted)]">
              Esta etapa demorou mais que o normal. Continuando de onde parou, sem refazer o que já
              foi feito.
            </p>
          ) : retomada.fase === "falhou" ? (
            <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
              <span className="text-[var(--via-text-body)]">{retomada.mensagem}</span>
              <Button variant="outline" size="sm" onClick={retomada.tentar}>
                Tentar de novo
              </Button>
            </div>
          ) : null}
          {withClaude(job) ? (
            <div className="mt-1" data-testid="abrir-no-claude">
              <AbrirNoClaude prompt={promptDeConteudo(job.id, job.prompt)} />
            </div>
          ) : !terminal && !ready ? (
            <StageSegments views={stageViews(job)} withLabels className="max-w-md" />
          ) : null}
          {liveLine ? (
            <p
              key={liveLine}
              className="animate-in fade-in slide-in-from-bottom-1 fill-mode-both text-sm font-medium text-[var(--via-text-primary)] duration-300"
              aria-hidden="true"
              data-testid="criacao-frase"
            >
              {liveLine}…
            </p>
          ) : null}
        </div>
        {!terminal && !ready ? (
          <p className="text-xs text-[var(--via-text-muted)]">
            Pode sair: a criação continua e volta aqui.
          </p>
        ) : null}
      </div>

      {job.status === "awaiting_angle" ? <AngleSelector job={job} /> : null}

      {ready && piecesQuery.isError && !pieces.length ? (
        <div
          className="flex flex-wrap items-center gap-3 border-t border-[var(--via-border-soft)] pt-5"
          role="status"
          data-testid="criacao-pecas-erro"
        >
          <p className="text-sm text-[var(--via-text-muted)]">
            A criação terminou, mas não deu para abrir as peças agora. Confira a conexão e tente de
            novo.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void piecesQuery.refetch()}
            disabled={piecesQuery.isFetching}
          >
            {piecesQuery.isFetching ? <Spinner /> : null}
            {piecesQuery.isFetching ? "Abrindo…" : "Tentar de novo"}
          </Button>
        </div>
      ) : ready && !pieces.length ? (
        // peças chegando (leitura em curso ou ainda sendo salvas): o formato do conteúdo
        <div
          className="space-y-3 border-t border-[var(--via-border-soft)] pt-5"
          aria-busy="true"
          data-testid="criacao-pecas-carregando"
        >
          <span className="sr-only" role="status">
            Abrindo as peças…
          </span>
          <Skeleton className="h-4 w-40" />
          <div className="flex gap-2.5" aria-hidden="true">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-[165px] w-[132px] rounded-[10px]" />
            ))}
          </div>
        </div>
      ) : null}

      {ready && pieces.length ? (
        <div className="space-y-5 border-t border-[var(--via-border-soft)] pt-5">
          {modeloNaoAplicado ? (
            <p
              role="status"
              className="text-sm text-[var(--via-text-body)]"
              data-testid="criacao-modelo-nao-aplicado"
            >
              {modeloNaoAplicado.texto}
            </p>
          ) : null}
          <StepPublish preferPieceIds={pieces.map((p) => p.id)} aoMudarSlides={setFaseDosSlides} />
          {pieces.length > 1 ? (
            <ul className="flex flex-wrap gap-2" aria-label="Todas as peças desta criação">
              {pieces.map((p) => (
                <li key={p.id}>
                  <Button asChild variant="outline" size="sm">
                    <Link to="/biblioteca/$pieceId" params={{ pieceId: p.id }}>
                      {CHANNEL_TYPE_LABELS[p.channel_type] ?? p.channel_type}
                      <ArrowRight aria-hidden="true" />
                    </Link>
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        {failed || cancelled ? (
          <>
            <Button onClick={retry} disabled={retrying} aria-busy={retrying}>
              {retrying ? (
                <>
                  <Spinner className="size-4" />
                  Tentando de novo…
                </>
              ) : plan.kind === "video" ? (
                "Criar em Vídeos"
              ) : (
                "Tentar de novo"
              )}
            </Button>
            <Button variant="outline" onClick={onRestart} disabled={retrying}>
              Criar outra coisa
            </Button>
            {/* Regra do produto: provedor e custo antes de gastar de novo. */}
            {!retrying ? (
              <span
                className="basis-full text-xs text-[var(--via-text-muted)]"
                data-testid="criar-retomada-custo"
              >
                {retryLine(plan, job)}
              </span>
            ) : null}
          </>
        ) : ready ? (
          <Button variant="outline" onClick={onRestart}>
            Criar outra
          </Button>
        ) : (
          /* A pessoa nunca fica presa esperando: "Criar outra coisa" devolve o
             formulário (esta criação segue em segundo plano e o app avisa);
             "Cancelar" para esta de vez. */
          <>
            <Button variant="outline" size="sm" onClick={onRestart}>
              Criar outra coisa
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-[var(--via-coral-dark)] hover:text-[var(--via-coral-dark)]"
              disabled={cancelJob.isPending}
              onClick={() => setCancelling(true)}
            >
              Cancelar esta criação
            </Button>
            <ConfirmDialog
              open={cancelling}
              onOpenChange={setCancelling}
              title="Cancelar esta criação?"
              description="A criação para agora e o que já foi escrito é descartado. O que a IA já usou até aqui não volta. Para ter a peça, você vai precisar gerar de novo."
              confirmLabel="Cancelar criação"
              busyLabel="Cancelando…"
              onConfirm={() =>
                cancelJob.mutateAsync(jobId).then(
                  () => {
                    toast.info("Criação cancelada.");
                    onRestart();
                  },
                  (error: Error) =>
                    toast.error("Não foi possível cancelar", {
                      description: humanizeError(error.message),
                    }),
                )
              }
            />
          </>
        )}
        <blockquote className="line-clamp-1 flex-1 border-l-2 border-[var(--via-border)] pl-3 text-xs text-[var(--via-text-muted)]">
          {job.prompt}
        </blockquote>
      </div>
    </section>
  );
}
