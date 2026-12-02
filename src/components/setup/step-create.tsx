import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type ChangeEvent, type ReactNode } from "react";
import { AiChoiceLine } from "@/components/ai-choice-line";
import { LIVE_LINE_MS, creationLineAt } from "@/lib/autopilot-live";
import { AlertTriangle, Check } from "lucide-react";

import { AngleSelector } from "@/components/angle-selector";
import { CommandBox } from "@/components/criar/creator";
import { TodayIdeas } from "@/components/criar/today-ideas";
import { useTodayIdeas } from "@/components/criar/use-today-ideas";
import { PromptField } from "@/components/prompt/prompt-tools";
import { FormatChips } from "@/components/criar/format-chips";
import { JobCard } from "@/components/video/job-card";
import { RemakeFlow, type RemakeOptionId } from "@/components/video/remake-flow";
import { VideoHub } from "@/components/video/video-hub";
import { abreALinhaDoTempo, ideiaParaALinha } from "@/lib/video-hub";
import { ProgressRing, StageSegments } from "@/components/criar/job-progress";
import {
  pipelineFraction,
  stageDetail,
  stageTitle,
  stageViews,
} from "@/components/criar/job-stage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CHANNEL_TYPE_LABELS, type ChannelType } from "@/hooks/use-channels";
import type { DirectorJob } from "@/hooks/use-director-jobs";
import {
  type GenerationJob,
  type JobPieceSummary,
  useCancelJob,
  useCreateGenerationJob,
  useResumeJob,
} from "@/hooks/use-generation-jobs";
import { readStoredCreateRequest, retryPlan, storeCreateRequest } from "@/lib/create-retry";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { VideoBrief } from "@/hooks/use-video-brief";
import { humanizeError } from "@/lib/humanize-error";
import { toast } from "@/lib/toast";
import { Spinner } from "@/components/ui/spinner";

// ---------------------------------------------------------------------------
// Passo 4 · Criar — tudo dentro do modal, sem sair. A peça é criada no MESMO
// bloco do Criar da plataforma (`CommandBox`: formatos, tema com microfone e
// "Melhorar prompt", modelo, "IA desta peça", voz da
// marca, Gerar e as sugestões de hoje), pedido do Samuel em 12/11/2026: um
// padrão só em todo lugar. O que é só do fluxo: o chip "Vídeo" (o vídeo
// acontece aqui mesmo, menos o "Vídeo de cenas", que abre a linha do tempo, e
// os estúdios, que abrem Vídeos › Novo) e, depois do Gerar, ESTE passo vira o progresso: anel,
// etapa atual, escolha de ângulo quando o motor pede, erro com saída.
// Terminou → o fluxo avança sozinho para Publicar.
// Fechar o modal no meio não cancela nada: a geração segue no servidor.
// ---------------------------------------------------------------------------

export interface StepCreateProps {
  brief: string;
  onBriefChange: (value: string) => void;
  /** O Gerar do bloco do Criar disparou a geração: o fluxo passa a acompanhá-la. */
  onContentStarted: (jobId: string) => void;
  /** Prévia do fluxo: o Gerar não cria nada, só avança. */
  onPreviewSubmit?: () => void;
  /** geração em andamento (ou terminada) disparada por este passo */
  job: GenerationJob | null;
  jobLoading: boolean;
  pieces: JobPieceSummary[];
  onRestart: () => void;
  /** "Tentar de novo" recriou o pedido: a tela passa a acompanhar a geração nova. */
  onRetried?: (jobId: string) => void;
  /** A geração terminou (pronta, parou ou cancelada): o passo volta a ser escolha. */
  finished?: boolean;
  /** Abre a peça pronta da última geração (passo Publicar). */
  onOpenLast?: () => void;
  /** Vídeo dentro do fluxo: apresentador (briefing pré-gerado) ou melhorar um vídeo meu. */
  video: VideoMode;
  onVideoChange: (mode: VideoMode) => void;
  /** Briefing pré-gerado a partir do tema; editável antes de gerar. */
  videoBrief: VideoBrief | null;
  onVideoBriefChange: (brief: VideoBrief) => void;
  videoBriefPending: boolean;
  /** Produção do vídeo disparada por este passo (acompanhada aqui mesmo). */
  videoJob: DirectorJob | null;
  /** "Melhorar um vídeo meu" enfileirou: o fluxo decide o próximo passo. */
  onVideoCreated: () => void;
  /**
   * O vídeo com apresentador depende de conexão que falta (Higgsfield, ElevenLabs,
   * montagem): as travas, no lugar do aviso antigo; o Gerar vídeo some do rodapé.
   */
  videoTrava?: ReactNode;
  /** Opções do remake escolhidas no hub (estilo, cena, pessoa, fala, idioma, legendas). */
  remakeOptions: RemakeOptionId[];
  onRemakeOptionsChange: (options: RemakeOptionId[]) => void;
}

export type VideoMode = "none" | "hub" | "presenter" | "remake";

// o bloco do Criar sem URL: no fluxo não há ?brief nem ?radar
const NO_SEARCH = {};
const NO_FORMATS: ReadonlySet<ChannelType> = new Set();
const noop = () => {};

// O passo é SEMPRE uma escolha: formato + tema. O progresso só toma o lugar do
// formulário enquanto a geração roda; terminou, o formulário volta com uma
// linha "última criação" em cima. Antes, uma geração pronta deixava o passo
// preso em "Pronto: 1 peça" e a pessoa não via onde escolher outro formato.
export function StepCreate(props: StepCreateProps) {
  if ((props.job && !props.finished) || props.jobLoading) return <CreateProgress {...props} />;
  return <CreateForm {...props} />;
}

// ── Formulário: formato + tema ───────────────────────────────────────────────

function CreateForm({
  brief,
  onBriefChange,
  onContentStarted,
  onPreviewSubmit,
  job,
  pieces,
  finished,
  onOpenLast,
  video,
  onVideoChange,
  videoBrief,
  onVideoBriefChange,
  videoBriefPending,
  videoJob,
  onVideoCreated,
  videoTrava = null,
  remakeOptions,
  onRemakeOptionsChange,
}: StepCreateProps) {
  const navigate = useNavigate();
  // sugestões de hoje (Radar + mercado), as mesmas do Criar, para o tema do vídeo
  const today = useTodayIdeas();
  const [pickedIdea, setPickedIdea] = useState<string | null>(null);
  // formato clicado na linha enquanto o vídeo estava aberto: o bloco volta com ele marcado
  const [voltarCom, setVoltarCom] = useState<ChannelType | null>(null);

  return (
    <div className="space-y-6">
      {finished && job ? (
        <div
          className="flex flex-wrap items-center gap-3 border-b border-[var(--via-border-soft)] pb-4 text-sm"
          data-testid="setup-ultima-criacao"
        >
          {pieces.length > 0 ? (
            <>
              <Check className="size-4 text-[var(--via-success)]" aria-hidden="true" />
              <span className="text-[var(--via-text-primary)]">
                Última criação pronta: {pieces.length === 1 ? "1 peça" : `${pieces.length} peças`}
              </span>
              {onOpenLast ? (
                <button
                  type="button"
                  onClick={onOpenLast}
                  className="font-medium text-[var(--via-accent)] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]"
                >
                  Ver e publicar
                </button>
              ) : null}
            </>
          ) : job.status === "failed" || job.status === "cancelled" ? (
            <>
              <AlertTriangle className="size-4 text-[var(--via-coral-dark)]" aria-hidden="true" />
              <span className="text-[var(--via-text-muted)]">
                A última criação {job.status === "cancelled" ? "foi cancelada" : "parou"}
                {job.error ? `: ${humanizeError(job.error)}` : "."}
              </span>
            </>
          ) : (
            // terminou bem e a peça ainda está chegando: nunca "parou" (piscava
            // por um segundo antes de ir para o Publicar)
            <span
              className="inline-flex items-center gap-2 text-[var(--via-text-muted)]"
              role="status"
            >
              <Spinner className="size-4" />
              Peça pronta. Abrindo…
            </span>
          )}
        </div>
      ) : null}

      {video === "none" ? (
        // o MESMO bloco do Criar; o chip "Vídeo" leva ao vídeo aqui dentro
        <CommandBox
          ready
          onStarted={onContentStarted}
          search={NO_SEARCH}
          onClearSearch={noop}
          revealIndex={0}
          compact
          showIdeas
          defaultFormat={voltarCom ?? "instagram_carousel"}
          onVideo={() => onVideoChange("hub")}
          onPreviewSubmit={onPreviewSubmit}
          fallbackFormat="instagram_carousel"
          initialPrompt={brief}
          onPromptChange={onBriefChange}
        />
      ) : (
        // vídeo aberto: a mesma linha de formatos, com "Vídeo" marcado; clicar
        // num formato volta para a peça com ele marcado
        <FormatChips
          selected={NO_FORMATS}
          onToggle={(type) => {
            setVoltarCom(type);
            onVideoChange("none");
          }}
          video={{ selected: true, onClick: () => onVideoChange("none") }}
        />
      )}

      {/* falta conexão para o vídeo: as travas, antes e depois do briefing (o rodapé diz
          "conecte o que falta acima" no lugar do Gerar vídeo) */}
      {video === "presenter" && !videoJob ? videoTrava : null}

      {/* chip "Vídeo": o hub decide entre a linha do tempo, apresentador (briefing) e remake */}
      {video === "hub" ? (
        <VideoHub
          compact
          onRoute={(route, _have, model) => {
            if (abreALinhaDoTempo(route.want)) {
              // "Vídeo de cenas" é cena a cena (18/11): abre a linha do tempo, como os
              // estúdios abrem Vídeos › Novo, com o tema já escrito na cena 1. Neste passo
              // a guarda da área logada já libera o app (`appLiberado`: setup_step no Criar).
              void navigate({ to: "/videos/linha", search: ideiaParaALinha(brief) });
            } else if (route.action.kind === "studio") {
              // estúdios HeyGen/Higgsfield vivem em Vídeos → Novo
              void navigate({
                to: "/videos/novo",
                search: { rota: route.want, ...(model ? { modelo: model.id } : {}) },
              });
            } else if (route.action.kind === "remake") {
              onRemakeOptionsChange(route.action.options);
              onVideoChange("remake");
            } else if (route.action.kind === "director") {
              onVideoChange("presenter");
            }
          }}
        />
      ) : null}
      {video === "remake" ? (
        <RemakeFlow onCreated={onVideoCreated} initialOptions={remakeOptions} />
      ) : null}
      {video === "presenter" && videoJob ? <JobCard job={videoJob} /> : null}
      {video === "presenter" && !videoJob && videoBrief ? (
        <VideoBriefReview brief={videoBrief} onChange={onVideoBriefChange} />
      ) : null}
      {video === "presenter" && !videoJob && !videoBrief && videoBriefPending ? (
        <p
          className="inline-flex items-center gap-2 text-sm text-[var(--via-text-muted)]"
          role="status"
        >
          <Spinner className="size-4" />
          Montando o briefing com a voz da marca e os números do seu material…
        </p>
      ) : null}

      {video !== "presenter" || videoJob ? null : (
        // o tema do vídeo com os mesmos controles do Criar: microfone, Melhorar
        // prompt, o cartão de quem escreve e as sugestões de hoje
        <div className="space-y-4">
          <Label htmlFor="setup-brief" className="sr-only">
            Sobre o que é o vídeo?
          </Label>
          <PromptField
            id="setup-brief"
            rows={3}
            kind="video"
            max={600}
            value={brief}
            onChange={onBriefChange}
            placeholder="Sobre o que é o vídeo? Ex.: 3 erros que todo iniciante comete ao começar"
            autoFocus
          />
          <AiChoiceLine papeis={["generator"]} />
          <TodayIdeas
            ideas={today.ideas}
            isLoading={today.isLoading}
            pickedId={pickedIdea}
            onPick={(idea) => {
              setPickedIdea(idea.id);
              onBriefChange(today.pick(idea).brief);
            }}
          />
        </div>
      )}
    </div>
  );
}

// ── Briefing do vídeo: nasce pronto, a pessoa só ajusta ──────────────────────

function VideoBriefReview({
  brief,
  onChange,
}: {
  brief: VideoBrief;
  onChange: (brief: VideoBrief) => void;
}) {
  const set = (key: keyof VideoBrief) => (event: ChangeEvent<HTMLInputElement>) =>
    onChange({ ...brief, [key]: event.target.value });
  return (
    <div className="space-y-4" data-testid="setup-video-brief">
      <p className="text-xs font-medium uppercase tracking-wide text-[var(--via-text-muted)]">
        Briefing pronto · {brief.objetivo} · {brief.tom}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="vb-smp">O que o vídeo defende</Label>
          <Input id="vb-smp" value={brief.smp} onChange={set("smp")} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="vb-numero">Número que prova</Label>
          <Input
            id="vb-numero"
            value={brief.numero_heroi}
            onChange={set("numero_heroi")}
            placeholder="Sem número no material: escreva um real"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="vb-cta">Fala final</Label>
          <Input id="vb-cta" value={brief.cta} onChange={set("cta")} />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="vb-publico">Para quem</Label>
          <Input id="vb-publico" value={brief.publico} onChange={set("publico")} />
        </div>
      </div>
    </div>
  );
}

// ── Progresso: a geração acontece aqui dentro ────────────────────────────────

function CreateProgress({ job, jobLoading, pieces, onRestart, onRetried }: StepCreateProps) {
  const cancelJob = useCancelJob();
  const resumeJob = useResumeJob();
  const createJob = useCreateGenerationJob();
  const navigate = useNavigate();
  // retomada aceita: o status só sai de "falhou" quando a primeira etapa grava
  const [resumedAt, setResumedAt] = useState<string | null>(null);
  useEffect(() => {
    if (!resumedAt) return;
    const timer = window.setTimeout(() => setResumedAt(null), 20_000);
    return () => window.clearTimeout(timer);
  }, [resumedAt]);
  // cancelar descarta o que já foi feito e não volta: pede confirmação
  const [cancelling, setCancelling] = useState(false);
  // a frase da espera troca sozinha e recomeça a cada etapa da criação
  const [liveIndex, setLiveIndex] = useState(0);
  const liveStatus = job?.status ?? null;
  useEffect(() => {
    setLiveIndex(0);
    if (!liveStatus) return;
    const timer = window.setInterval(() => setLiveIndex((i) => i + 1), LIVE_LINE_MS);
    return () => window.clearInterval(timer);
  }, [liveStatus]);
  if (!job) {
    return (
      <div
        className="flex items-center gap-3 text-sm text-[var(--via-text-muted)]"
        aria-busy="true"
      >
        <Spinner className="size-4" />
        {jobLoading ? "Começando a criar…" : "Procurando a sua criação…"}
      </div>
    );
  }
  const failed = job.status === "failed";
  const cancelled = job.status === "cancelled";
  const liveLine = creationLineAt(job.status, liveIndex);
  const fraction = pipelineFraction(job);
  const detail = stageDetail(job);
  const pedido = readStoredCreateRequest();
  const chosen =
    pedido?.jobId === job.id
      ? (pedido.input.channel_types ?? []).map((type) => CHANNEL_TYPE_LABELS[type])
      : [];

  // "Tentar de novo" refaz o MESMO pedido (como no Criar): continua a geração do
  // ponto em que parou ou, quando isso perderia os formatos, cria outra igual.
  // Antes só devolvia o formulário, e a pessoa tinha de clicar em Criar de novo.
  const plan = retryPlan(job, readStoredCreateRequest());
  const retrying =
    resumeJob.isPending ||
    createJob.isPending ||
    (failed && resumedAt !== null && resumedAt === job.updated_at);
  const retry = () => {
    if (retrying) return;
    // geração antiga só de Reel: vídeo se cria em Vídeos (sai de cena antes)
    if (plan.kind === "video") {
      onRestart();
      void navigate({ to: "/videos/novo" });
      return;
    }
    const onError = (error: Error) =>
      toast.error("Não foi possível tentar de novo", {
        description: humanizeError(error.message),
      });
    if (plan.kind === "resume") {
      const mark = job.updated_at;
      resumeJob.mutate({ job_id: plan.jobId }, { onSuccess: () => setResumedAt(mark), onError });
      return;
    }
    createJob.mutate(plan.input, {
      onSuccess: ({ job_id }) => {
        storeCreateRequest({ jobId: job_id, input: plan.input });
        if (onRetried) onRetried(job_id);
        else onRestart();
      },
      onError,
    });
  };

  return (
    <div className="space-y-5" data-testid="setup-criando" aria-busy={retrying}>
      <div className="flex flex-wrap items-center gap-5">
        <ProgressRing
          fraction={fraction}
          failed={failed}
          label={`${stageTitle(job)}, ${Math.round(fraction * 100)}% da criação`}
        >
          {job.status === "done" || job.status === "awaiting_review" ? (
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
          <p className="text-lg font-medium leading-tight tracking-[-0.02em] text-[var(--via-text-primary)]">
            {failed
              ? "A criação parou"
              : cancelled
                ? "Criação cancelada"
                : pieces.length
                  ? `Pronto: ${pieces.length === 1 ? "1 peça" : `${pieces.length} peças`}`
                  : stageTitle(job)}
          </p>
          {chosen.length ? (
            <p className="text-xs text-[var(--via-text-muted)]">{chosen.join(" · ")}</p>
          ) : null}
          {failed || detail ? (
            <p className="text-sm text-[var(--via-text-muted)]">
              {failed ? humanizeError(job.error ?? "") : detail}
            </p>
          ) : null}
          {!failed && !cancelled ? (
            <StageSegments views={stageViews(job)} withLabels className="max-w-md" />
          ) : null}
          {liveLine ? (
            <p
              key={liveLine}
              className="animate-in fade-in slide-in-from-bottom-1 fill-mode-both text-sm font-medium text-[var(--via-text-primary)] duration-300"
              aria-hidden="true"
            >
              {liveLine}…
            </p>
          ) : null}
        </div>
      </div>

      {job.status === "awaiting_angle" ? <AngleSelector job={job} /> : null}

      {failed || cancelled ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={retry}
            disabled={retrying}
            data-testid="setup-tentar-de-novo"
          >
            {retrying ? <Spinner /> : null}
            {retrying
              ? "Tentando de novo…"
              : plan.kind === "video"
                ? "Criar em Vídeos"
                : "Tentar de novo"}
          </Button>
          <Button variant="ghost" size="sm" onClick={onRestart} disabled={retrying}>
            Criar outra coisa
          </Button>
          <span className="text-[13px] text-[var(--via-text-muted)]" role="status">
            {retrying
              ? "A criação voltou a andar. Leva de 1 a 3 minutos."
              : plan.kind === "video"
                ? "Esta criação era um Reel. Vídeo se cria em Vídeos."
                : plan.kind === "resume"
                  ? "Continua do ponto em que parou, com o mesmo tema."
                  : "Cria de novo com o mesmo tema e os mesmos formatos."}
          </span>
        </div>
      ) : (
        /* A pessoa nunca fica presa esperando: pode mudar de ideia. "Criar outra
           coisa" libera o formulário e esta criação segue em segundo plano (o
           app avisa quando terminar); "Cancelar" para esta de vez. */
        <div className="flex flex-wrap items-center gap-3">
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
            description={
              <p>
                A criação para agora e o que já foi escrito se perde. Não dá para retomar: para ter
                a peça, você cria de novo. Se quiser só fazer outra coisa enquanto esta termina, use
                “Criar outra coisa”.
              </p>
            }
            confirmLabel="Cancelar criação"
            busyLabel="Cancelando…"
            onConfirm={() =>
              cancelJob
                .mutateAsync(job.id)
                .then(() => {
                  toast.info("Criação cancelada.");
                  onRestart();
                })
                .catch((error: unknown) =>
                  toast.error("Não foi possível cancelar", {
                    description: humanizeError(error instanceof Error ? error.message : ""),
                  }),
                )
            }
          />
          <span className="text-xs text-[var(--via-text-muted)]">
            Se mudar de ideia, esta criação continua em segundo plano e avisamos quando terminar.
          </span>
        </div>
      )}

      <blockquote className="line-clamp-2 border-l-2 border-[var(--via-border)] pl-3 text-xs text-[var(--via-text-muted)]">
        {job.prompt}
      </blockquote>
    </div>
  );
}
