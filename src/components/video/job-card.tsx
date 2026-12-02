import { formatCusto, useCotacao } from "@/lib/custo-em-real";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ChevronDown,
  Download,
  ExternalLink,
  Play,
  RefreshCw,
  Send,
  ThumbsUp,
  Trash2,
  XCircle,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/lib/toast";
import {
  EM_PRODUCAO_SEM_TEMPO,
  faltaParaMotorParado,
  inicioDaContagem,
  tempoRodando,
} from "@/lib/video-elapsed";
import { buscaParaGerarDeNovo, erroPedeVideoNovo } from "@/lib/video-retomar";

import { BrandIcon } from "@/components/brand-icon";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  directorStatusLabel,
  esperaOClaude,
  igEnvioParou,
  directorSignedUrl,
  isJobActive,
  kickDirector,
  soQuadrosProntos,
  usePublishDirectorVideo,
  useRetryDirectorInstagram,
  useRetryDirectorJob,
  useSyncDirectorPublish,
  useUpdateDirectorJobStatus,
  type DirectorInstagramState,
  type DirectorJob,
  type DirectorPublishPlatform,
} from "@/hooks/use-director-jobs";
import { RemakeVoiceChoice } from "@/components/video/remake-voice-choice";
import { useDeleteVideo } from "@/hooks/use-delete-content";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { openIntegration } from "@/lib/integration-modal";
import { cn } from "@/lib/utils";
import { useZernioAccounts, type ZernioAccount } from "@/hooks/use-zernio";
import { contaDoEnvio, contasDaRede, destinoDoVideo, publicaReel } from "@/lib/publicar-video";
import { useVideoEditVersions } from "@/hooks/use-video-edit";
import { useAppSetting } from "@/hooks/use-app-settings";
import { AccountTile } from "@/components/publish-block";
import { DestinosDoEnvio, EscolhaDoDestino } from "@/components/destino-instagram";
import { fraseDoDestino, resumoDoQueSaiu, type DestinoInstagram } from "@/lib/destino-instagram";
import { type BotaoDaLinha, ProductionStudio } from "@/components/video/production-studio";
import { useSceneEdit } from "@/components/video/scene-edit";
import { JobCover, jobTitle } from "@/components/video/job-cover";
import { jobNotes } from "@/components/video/job-notes";
import { VideoEditor } from "@/components/video/video-editor";
import {
  editedIsCurrent,
  publishVersion,
  versionSentence,
  type PolishView,
} from "@/components/video/publish-version";
import { humanizeError } from "@/lib/humanize-error";
import { custoDasCenas, lerEnvios, modeloDoEnvio } from "@/lib/envios-do-modelo";
import { escolhaDoMotor } from "@/lib/video-editor";
import {
  atResolution,
  fitDirectorResolution,
  HIGGSFIELD_VIDEO_MODELS,
  humanizeModelId,
  useReplicateVideoModels,
} from "@/hooks/use-video-models";
import { PecaAoClaude, VideoCodeChip } from "@/components/video/video-code";
import { useClaudeConnected } from "@/components/ai-role-grid";
import { Spinner } from "@/components/ui/spinner";
import { remakeProgress } from "@/lib/remake-progress";
import { useBaixarVideo } from "@/hooks/use-linha-do-tempo";
import { arquivoParaBaixar } from "@/lib/video-na-pagina";
import { videoCode } from "@/lib/video-code";

// ---------------------------------------------------------------------------
// Produção da biblioteca de vídeos. Fechada: miniatura, título, status e a
// régua de etapas. Aberta: o estúdio (palco 9:16 + storyboard das cenas), os
// gates, A/B e publicação. Ações mudam a máquina de estados e o Realtime
// atualiza sozinho.
// ---------------------------------------------------------------------------

function statusVariant(status: string): "default" | "secondary" | "destructive" | "outline" {
  if (status === "done") return "default";
  if (status === "failed" || status === "canceled") return "destructive";
  if (status.startsWith("awaiting")) return "outline";
  return "secondary";
}

/** Nota do Video Agent sem site da marca (texto novo e o antigo, do onboarding). */
const SEM_SITE = /n[ãa]o tem site cadastrado/i;

export function JobCard({
  job,
  embedded = false,
  disposicao = "lado",
  maisNoFim = null,
  linhaDoTempo = null,
  semLinha = null,
}: {
  job: DirectorJob;
  /** dentro do painel da galeria: já aberto, sem miniatura nem recolher */
  embedded?: boolean;
  /** "linha" (página do vídeo): palco no centro, cenas em fileira e o Baixar junto do código */
  disposicao?: "lado" | "linha";
  /** o "+" da fileira (página do vídeo): repassado ao estúdio */
  maisNoFim?: { onAdicionar: () => void; texto: string; ocupado?: boolean } | null;
  /** "Editar na linha do tempo" (página do vídeo): repassado ao estúdio */
  linhaDoTempo?: BotaoDaLinha | null;
  /** por que o vídeo não abre na linha do tempo (página do vídeo): repassado ao estúdio */
  semLinha?: string | null;
}) {
  const updateStatus = useUpdateDirectorJobStatus();
  const retry = useRetryDirectorJob();
  const sceneEdit = useSceneEdit(job);
  // vai ao ar e aparece no palco a versão de agora: a editada, quando vale para o final atual
  const polishView: PolishView = "edited";
  const editedPath = editedIsCurrent(job.artifacts) ? (job.artifacts.edited?.path ?? null) : null;
  // cena escolhida na lista: o campo de edição passa a mudar só ela
  const [cenaEscolhida, setCenaEscolhida] = useState<number | null>(null);
  // falhou ou espera a pessoa: nasce aberto — o motivo e a ação não podem ficar escondidos
  const [expanded, setOpen] = useState(
    () => job.status === "failed" || job.status.startsWith("awaiting"),
  );
  const open = embedded || expanded;
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { isAdmin } = useIsAdmin();
  const deleteVideo = useDeleteVideo();
  // e abre também quando o status MUDA para falha/espera (Realtime); nunca fecha sozinho
  const lastStatus = useRef(job.status);
  useEffect(() => {
    if (lastStatus.current === job.status) return;
    lastStatus.current = job.status;
    if (job.status === "failed" || job.status.startsWith("awaiting")) setOpen(true);
  }, [job.status]);

  // o motor passa por todo vídeo ativo; plano esperando a pessoa, montagem esperando
  // o Claude e publicação têm o próprio aviso
  const motorTrabalha =
    isJobActive(job) &&
    job.status !== "plan_ready" &&
    job.status !== "publishing" &&
    !esperaOClaude(job);
  const parado = useMotorParado(job, motorTrabalha);
  const pedeVideoNovo = job.status === "failed" && erroPedeVideoNovo(job);
  const quadrosProntos = soQuadrosProntos(job);
  const spent = job.costs?.hf_credits_spent;
  const shots = job.plan?.shots ?? [];
  // sem teto pedido, ou teto que o motor não aplicou (Higgsfield pela chave da API).
  // O teto é em créditos do Higgsfield: avatar, agente e cenas no Replicate não têm teto a mostrar.
  const noBudget =
    // o motor que o servidor usa (readEngineChoice): o congelado, o da config, o do
    // brief e, na falta de todos, o Higgsfield
    ((job.artifacts as { engine?: { engine?: string } } | null)?.engine?.engine ??
      job.config?.engine ??
      (job.brief as { engine?: string } | null)?.engine ??
      "higgsfield") === "higgsfield" &&
    !(job.config as { mode?: string } | null)?.mode &&
    (Number(job.config?.budget_credits ?? 0) <= 0 ||
      (job.costs as { budget_unenforced?: boolean } | null)?.budget_unenforced === true);
  const remakeLine = remakeProgress(job);

  const cancel = () =>
    updateStatus.mutate(
      { id: job.id, status: "canceled", fromStatus: job.status },
      {
        onSuccess: () => toast.success("Produção cancelada."),
        onError: (err) => toast.error(humanizeError(err.message)),
      },
    );

  const remove = () =>
    deleteVideo.mutate(job.id, {
      onSuccess: () => toast.success("Vídeo excluído."),
      onError: (err) => toast.error(humanizeError(err.message)),
    });

  return (
    <article className="py-3" data-testid="video-job">
      <div
        {...(embedded
          ? { className: "flex gap-4 px-3 py-2 sm:px-4" }
          : {
              role: "button",
              tabIndex: 0,
              "aria-expanded": open,
              className:
                "via-row-signature flex cursor-pointer gap-4 rounded-[18px] p-3 focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)] sm:p-4",
              onClick: () => setOpen((o) => !o),
              onKeyDown: (e: React.KeyboardEvent) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setOpen((o) => !o);
                }
              },
            })}
      >
        {embedded ? null : (
          <JobCover job={job} className="hidden w-14 shrink-0 rounded-[12px] sm:block" />
        )}
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h3 className="min-w-0 flex-1 text-base font-medium leading-snug tracking-[-0.01em] text-[var(--via-text-primary)]">
              {jobTitle(job)}
            </h3>
            <div className="flex items-center gap-2">
              {/* gira com o motor trabalhando ou publicando; esperando a pessoa ou o Claude, o card diz o que fazer */}
              {(motorTrabalha || job.status === "publishing") && (
                <Spinner className="size-4 text-muted-foreground" />
              )}
              <Badge variant={statusVariant(job.status)}>{directorStatusLabel(job)}</Badge>
              {embedded ? null : (
                <ChevronDown
                  className={cn(
                    "size-4 text-[var(--via-text-muted)] transition-transform duration-200",
                    open && "rotate-180",
                  )}
                  aria-hidden="true"
                />
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-1 gap-y-1 text-sm text-[var(--via-text-muted)]">
            <span>
              {new Date(job.created_at).toLocaleString("pt-BR")}
              {shots.length > 0 && ` · ${shots.length} cenas`}
              {typeof spent === "number" &&
                spent > 0 &&
                ` · ${spent.toFixed(0)} créditos Higgsfield`}
            </span>
            {/* teto <= 0 = sem limite: quem revisa precisa enxergar isso */}
            {noBudget ? <Badge variant="outline">Sem teto de créditos</Badge> : null}
            {/* o código que a pessoa diz ao Claude dela ("edite o vídeo V-3F9A") */}
            <VideoCodeChip jobId={job.id} className="-my-1" />
            {disposicao === "linha" ? <BaixarVideo job={job} /> : null}
          </div>
          <PipelineBar job={job} />
          {/* só quando o motor trabalha: esperando a pessoa (plano) ou o Claude, o card já diz o que fazer */}
          {motorTrabalha ? (
            parado ? (
              <StalledLine queued={job.status === "queued"} />
            ) : job.status !== "queued" ? (
              <ElapsedLine since={inicioDaContagem(job)} />
            ) : null
          ) : null}
          {remakeLine ? (
            <p className="text-sm text-[var(--via-text-muted)]" role="status" aria-live="polite">
              {remakeLine}
            </p>
          ) : null}
        </div>
      </div>
      {open && (
        <div className="space-y-5 px-3 pb-4 pt-3 sm:px-4">
          {jobNotes(job.artifacts).map((note) =>
            SEM_SITE.test(note) ? (
              // aviso de site da marca: sem a tela da identidade visual (F4), o próximo
              // passo do logo é a edição do vídeo pronto
              <p key={note} className="text-sm text-[var(--via-text-muted)]">
                O vídeo saiu sem cores nem logo de marca. Para pôr o seu logo, use “Logo no fim” em
                “O que mudar neste vídeo”.
              </p>
            ) : (
              <p key={note} className="text-sm text-[var(--via-text-muted)]">
                {note}
              </p>
            ),
          )}
          {job.error && (
            <Alert variant="destructive">
              <AlertDescription className="space-y-2">
                <p>{humanizeError(job.error)}</p>
                {/* a frase traduzida às vezes esconde a causa ("sem conexão"): o texto
                    do provedor fica a um clique, só para quem administra */}
                {isAdmin ? (
                  <details className="text-xs">
                    <summary className="cursor-pointer select-none opacity-80">
                      Detalhe técnico
                    </summary>
                    <pre className="mt-1 whitespace-pre-wrap break-all font-mono">{job.error}</pre>
                  </details>
                ) : null}
                <ErrorFix error={job.error} canFix={isAdmin} />
              </AlertDescription>
            </Alert>
          )}
          {/* "A minha voz" parou sem trocar de voz (D10): as saídas ficam aqui */}
          <RemakeVoiceChoice job={job} />
          {job.status === "awaiting_keyframe_approval" && (
            <GateBar
              // o texto de cada cena fica embaixo dos quadros, em "O que vai para o modelo"
              label={
                lerEnvios(job.artifacts).length > 0
                  ? "Quadros prontos. Próximo: confira os quadros e o texto de cada cena, abaixo, e aprove para gerar as cenas."
                  : "Quadros prontos. Próximo: confira os quadros, abaixo, e aprove para gerar as cenas."
              }
              // o que o Aprovar paga: modelo e estimativa das cenas, antes do clique
              detail={<CustoDasCenasAprovadas job={job} />}
              onApprove={() =>
                updateStatus.mutate(
                  { id: job.id, status: "videos", fromStatus: "awaiting_keyframe_approval" },
                  {
                    onSuccess: () => toast.success("Quadros aprovados. Gerando as cenas."),
                    onError: (err) => toast.error(humanizeError(err.message)),
                  },
                )
              }
              pending={updateStatus.isPending}
            />
          )}
          {job.status === "awaiting_audio_approval" && (
            <GateBar
              label="Vídeo montado. Ouça o som e aprove para finalizar."
              onApprove={() =>
                updateStatus.mutate(
                  { id: job.id, status: "done", fromStatus: "awaiting_audio_approval" },
                  {
                    onSuccess: () => toast.success("Vídeo aprovado. Já pode publicar."),
                    onError: (err) => toast.error(err.message),
                  },
                )
              }
              pending={updateStatus.isPending}
            />
          )}
          {esperaOClaude(job) ? <ClaudeBar job={job} /> : null}
          {job.status === "failed" && !pedeVideoNovo && (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                retry.mutate(job, {
                  onSuccess: () => toast.success("Produção retomada de onde parou."),
                  onError: (err) => toast.error(humanizeError(err.message)),
                })
              }
              disabled={retry.isPending}
              aria-busy={retry.isPending}
            >
              {retry.isPending ? <Spinner /> : <RefreshCw aria-hidden="true" />}
              {retry.isPending ? "Retomando…" : "Retomar produção"}
            </Button>
          )}
          {/* erro que retomar não resolve (a fala não cabe, a voz não existe mais): o
              pedido nasce de novo, já com a ideia escrita */}
          {pedeVideoNovo ? (
            <NextStep
              text="Retomar repetiria o mesmo erro. Próximo: ajuste o pedido e gere de novo."
              label="Criar de novo"
              job={job}
            />
          ) : null}
          {job.status === "canceled" ? (
            <NextStep
              text="Produção cancelada: ela não volta de onde parou. Próximo: gere de novo com o mesmo pedido."
              label="Gerar de novo"
              job={job}
            />
          ) : null}
          {quadrosProntos ? (
            <NextStep
              text="Este pedido gerou só os quadros, sem as cenas nem o vídeo final. Gostou dos quadros? Próximo: gere o vídeo completo com a mesma ideia (os quadros são feitos de novo)."
              label="Gerar o vídeo completo"
              job={job}
            />
          ) : null}
          <ProductionStudio
            job={job}
            edit={sceneEdit}
            finalPath={editedPath}
            onPick={(pick) => setCenaEscolhida(typeof pick === "number" ? pick : null)}
            disposicao={disposicao}
            maisNoFim={maisNoFim}
            linhaDoTempo={linhaDoTempo}
            semLinha={semLinha}
          />
          {/* um campo só para editar (o vídeo inteiro ou a cena escolhida); o código do vídeo para o Claude fica dentro */}
          {job.status === "done" && job.artifacts.final ? (
            <VideoEditor
              job={job}
              cena={cenaEscolhida}
              cenas={sceneEdit}
              // na página do vídeo as cenas ficam na linha do tempo, não numa lista ao lado
              dicaDaCena={
                disposicao === "linha"
                  ? "Para mudar a imagem de uma cena, toque nela na linha do tempo, acima."
                  : undefined
              }
            />
          ) : null}
          {(job.artifacts as { montagem?: { ignorada?: string } }).montagem?.ignorada ===
          "dono_nao_admin" ? (
            <p className="text-[13px] text-[var(--via-text-muted)]" role="status">
              A montagem pelo Claude só é pedida em vídeos criados por um administrador. Peça a um
              administrador para pedir a montagem deste vídeo.
            </p>
          ) : null}
          {(job.artifacts.ab_videos?.length ?? 0) > 0 && <AbStrip job={job} />}
          {job.artifacts.ab_error && (
            <p className="text-xs text-muted-foreground">
              {/grupo multi-cena/.test(job.artifacts.ab_error)
                ? "A cena de comparação não foi gerada: o roteiro deste vídeo não tem cenas encadeadas. O vídeo principal não é afetado."
                : `A cena de comparação falhou: ${humanizeError(job.artifacts.ab_error)} O vídeo principal não é afetado.`}
            </p>
          )}
          {/* publicar e agendar são do admin (D3); o TikTok sai pelo Zernio (D8) */}
          {job.status === "publishing" && (
            <Alert aria-busy="true">
              <AlertDescription className="flex items-center gap-2" role="status">
                <Spinner className="size-4" />
                Publicando no TikTok. O status muda aqui quando terminar.
              </AlertDescription>
            </Alert>
          )}
          {job.status === "done" && job.artifacts.final ? (
            isAdmin ? (
              <div className="space-y-3">
                <PublishSection job={job} platform="instagram" view={polishView} />
                <PublishSection job={job} platform="tiktok" view={polishView} />
              </div>
            ) : (
              <p className="text-sm text-[var(--via-text-muted)]">
                Vídeo pronto. Quem publica é um administrador.
              </p>
            )
          ) : null}
          {/* cancelar vale em qualquer etapa ativa: de planning a muxing a
              produção paga continua por 10-20 min sem isso. Gerações já
              enviadas ao provedor seguem cobradas — a confirmação avisa. */}
          {isAdmin && ["done", "failed", "canceled"].includes(job.status) && (
            <Button
              size="sm"
              variant="outline"
              className="border-destructive text-destructive"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 aria-hidden="true" /> Excluir vídeo
            </Button>
          )}
          <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Excluir este vídeo?</AlertDialogTitle>
                <AlertDialogDescription>
                  Os arquivos saem daqui e não voltam. O que já foi publicado continua na rede.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Manter</AlertDialogCancel>
                <AlertDialogAction
                  className={buttonVariants({ variant: "destructive" })}
                  disabled={deleteVideo.isPending}
                  onClick={remove}
                >
                  {deleteVideo.isPending ? "Excluindo…" : "Excluir"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          {(isJobActive(job) || job.status.startsWith("awaiting")) && (
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive"
              onClick={() => {
                const paid = job.status !== "queued" && !job.status.startsWith("awaiting");
                if (paid) setConfirmCancel(true);
                else cancel();
              }}
            >
              <XCircle aria-hidden="true" /> Cancelar
            </Button>
          )}
          <AlertDialog open={confirmCancel} onOpenChange={setConfirmCancel}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Cancelar a produção?</AlertDialogTitle>
                <AlertDialogDescription>
                  O que já foi enviado ao provedor continua cobrado.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Continuar produzindo</AlertDialogCancel>
                <AlertDialogAction onClick={cancel}>Cancelar produção</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
    </article>
  );
}

/**
 * "Baixar" junto do código (página do vídeo): a versão que o palco toca, com o
 * link assinado na hora do clique. Sem vídeo pronto, o botão não aparece.
 */
function BaixarVideo({ job }: { job: DirectorJob }) {
  const baixar = useBaixarVideo();
  const path = arquivoParaBaixar(job.artifacts);
  if (!path) return null;
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="-my-1 h-7 px-2 text-xs"
      disabled={baixar.isPending}
      aria-busy={baixar.isPending || undefined}
      onClick={() =>
        baixar.mutate(
          { path, nome: `${videoCode(job.id)}.mp4` },
          {
            onError: (err) =>
              toast.error("Não deu para preparar o arquivo", {
                description: humanizeError(err.message),
              }),
          },
        )
      }
      data-testid="video-baixar"
      data-via-event="baixar_video"
    >
      {baixar.isPending ? <Spinner /> : <Download aria-hidden="true" />}
      {baixar.isPending ? "Preparando…" : "Baixar"}
    </Button>
  );
}

// Régua do vídeo de cenas (Diretor). Os estúdios (remake, avatar, agente)
// têm etapas próprias e só mostram o status.
const PIPELINE: Array<{ label: string; statuses: string[] }> = [
  { label: "Roteiro", statuses: ["queued", "planning", "plan_ready"] },
  { label: "Voz", statuses: ["tts"] },
  { label: "Quadros", statuses: ["keyframes", "awaiting_keyframe_approval"] },
  { label: "Cenas", statuses: ["videos"] },
  {
    label: "Montagem",
    statuses: [
      "muxing",
      "concatenating",
      "bed",
      "assembling",
      "awaiting_audio_approval",
      "mastering",
    ],
  },
  { label: "Pronto", statuses: ["done", "publishing"] },
];

/** Etapa em que o job parou, deduzida do que já foi produzido. */
function stoppedAt(job: DirectorJob): number {
  const a = job.artifacts ?? {};
  if (a.final) return 5;
  if ((a.videos?.length ?? 0) > 0 || (a.pending_vid?.length ?? 0) > 0) return 3;
  // quadros todos prontos: parou ao gerar as cenas
  const shots = job.plan?.shots?.length ?? 0;
  if ((a.keyframes?.length ?? 0) > 0) return shots && (a.keyframes?.length ?? 0) >= shots ? 3 : 2;
  if ((a.tts?.length ?? 0) > 0) return 1;
  return 0;
}

function PipelineBar({ job }: { job: DirectorJob }) {
  if (job.config?.mode) return null;
  const failed = job.status === "failed" || job.status === "canceled";
  const found = PIPELINE.findIndex((p) => p.statuses.includes(job.status));
  // "Só os quadros": terminou na etapa dos quadros, não no vídeo pronto
  const soQuadros = soQuadrosProntos(job);
  const at = soQuadros ? 3 : failed ? stoppedAt(job) : Math.max(0, found);
  const done = !soQuadros && (job.status === "done" || job.status === "publishing");
  return (
    <ol className="flex max-w-xl gap-1.5 pt-1" aria-label="Etapas da produção">
      {PIPELINE.map((step, i) => {
        const state =
          done || i < at
            ? "done"
            : i === at
              ? failed
                ? "failed"
                : soQuadros
                  ? "pending"
                  : job.status.startsWith("awaiting")
                    ? "waiting"
                    : "running"
              : "pending";
        return (
          <li
            key={step.label}
            className="min-w-0 flex-1"
            aria-current={i === at && !done && !soQuadros ? "step" : undefined}
          >
            <span
              className={cn(
                "relative block h-1 overflow-hidden rounded-full",
                state === "done" && "bg-[var(--via-navy)]",
                state === "running" && "ce-segment-current bg-[var(--via-navy-14)]",
                state === "waiting" && "bg-[var(--via-brand-blue)]",
                state === "failed" && "bg-[var(--via-coral)]",
                state === "pending" && "bg-[var(--via-navy-06)]",
              )}
            />
            <span
              className={cn(
                "mt-1 block truncate text-xs leading-tight",
                state === "pending"
                  ? "text-[var(--via-text-faint)]"
                  : state === "failed"
                    ? "text-[var(--via-coral)]"
                    : state === "done"
                      ? "text-[var(--via-text-muted)]"
                      : "font-medium text-[var(--via-text-primary)]",
              )}
            >
              {step.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** Há quanto tempo o vídeo está em produção; relê a cada 30 s. `since` null = parou e voltou. */
function ElapsedLine({ since }: { since: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const texto = since ? tempoRodando(since, now) : EM_PRODUCAO_SEM_TEMPO;
  if (!texto) return null;
  return (
    <p className="text-sm text-[var(--via-text-muted)]" role="status" aria-live="polite">
      {texto}
    </p>
  );
}

/**
 * O vídeo está numa etapa ativa e o motor não dá sinal há mais que o normal (na
 * fila, 2 min; nas outras etapas, 6 min). Um timeout único acorda no instante em
 * que vira "parado"; quando o motor volta a passar, o sinal novo desfaz.
 */
function useMotorParado(job: DirectorJob, enabled: boolean): boolean {
  const [now, setNow] = useState(() => Date.now());
  // um vídeo por passada do motor: com vários ativos, a vez de cada um demora mais
  const queryClient = useQueryClient();
  const ativos = Math.max(
    1,
    ...queryClient
      .getQueriesData<unknown>({ queryKey: ["director-jobs"] })
      .map(([, lista]) =>
        Array.isArray(lista)
          ? (lista as DirectorJob[]).filter((item) => isJobActive(item)).length
          : 0,
      ),
  );
  const remaining = enabled ? faltaParaMotorParado(job, now, ativos) : Infinity;
  useEffect(() => {
    if (!Number.isFinite(remaining) || remaining <= 0) return;
    const timer = window.setTimeout(() => setNow(Date.now()), remaining + 500);
    return () => window.clearTimeout(timer);
  }, [remaining]);
  return enabled && remaining <= 0;
}

/**
 * Vídeo parado em qualquer etapa ativa: quem parou foi a produção, não o
 * provedor. Todo usuário pode dar o empurrão (a produção aceita qualquer sessão
 * válida, D3).
 */
function StalledLine({ queued }: { queued: boolean }) {
  const [busy, setBusy] = useState(false);
  const cooldown = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (cooldown.current) window.clearTimeout(cooldown.current);
    },
    [],
  );

  const tryNow = async () => {
    setBusy(true);
    const ok = await kickDirector();
    if (ok) {
      toast.info("Produção acionada. O vídeo deve andar em instantes.");
      // segura o botão um pouco: o passo seguinte leva alguns segundos para aparecer
      cooldown.current = window.setTimeout(() => setBusy(false), 30_000);
    } else {
      toast.error("Não deu para acionar a produção agora. Tente de novo em um minuto.");
      setBusy(false);
    }
  };

  return (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--via-text-muted)]"
      role="status"
      data-testid="video-parado"
    >
      <span>
        {queued
          ? "Este pedido ainda não começou a ser produzido."
          : "Este vídeo parou de andar há alguns minutos."}
      </span>
      <Button
        size="sm"
        variant="ghost"
        className="h-7 px-2 text-xs"
        disabled={busy}
        aria-busy={busy}
        onClick={(e) => {
          // o cabeçalho inteiro abre e fecha o card: o clique não deve propagar
          e.stopPropagation();
          void tryNow();
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {busy ? <Spinner /> : <RefreshCw aria-hidden="true" />}
        {busy ? "Acionando…" : "Tentar agora"}
      </Button>
    </div>
  );
}

/** Estado sem saída própria (cancelado, erro que não se retoma, só os quadros): o próximo passo. */
function NextStep({ text, label, job }: { text: string; label: string; job: DirectorJob }) {
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 border-l-2 border-[var(--via-navy)] pl-3"
      data-testid="video-proximo-passo"
    >
      <p className="min-w-0 flex-1 text-sm text-[var(--via-text-muted)]">{text}</p>
      <Button asChild size="sm" variant="outline">
        <Link to="/videos/novo" search={buscaParaGerarDeNovo(job)}>
          <Play aria-hidden="true" /> {label}
        </Link>
      </Button>
    </div>
  );
}

function GateBar({
  label,
  detail,
  onApprove,
  pending,
}: {
  label: string;
  /** linha antes do botão (ex.: o que as cenas vão custar) */
  detail?: React.ReactNode;
  onApprove: () => void;
  pending: boolean;
}) {
  return (
    <Alert>
      <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <p>{label}</p>
          {detail}
        </div>
        <Button size="sm" onClick={onApprove} disabled={pending} aria-busy={pending}>
          {pending ? <Spinner /> : <ThumbsUp aria-hidden="true" />}
          {pending ? "Aprovando…" : "Aprovar"}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

/**
 * O que o Aprovar dos quadros vai gerar e quanto custa: provedor e modelo das cenas e
 * a estimativa pelo mesmo cálculo de Vídeos › Novo (`custoDasCenas` → `optionUsd`),
 * somando os segundos de cada cena gravados em `artifacts.envios` no preço da
 * resolução do vídeo. Sem envios, sem preço ou Higgsfield: "Sem estimativa" (a linha
 * nunca some). Só informa: o portão de custo é o do Gerar.
 */
function CustoDasCenasAprovadas({ job }: { job: DirectorJob }) {
  useCotacao();
  const escolha = escolhaDoMotor(job);
  const envios = lerEnvios(job.artifacts);
  // o modelo do texto gravado (o que vai); sem texto, o escolhido no pedido
  const modelo = envios[0]?.modelo ?? escolha.modelId;
  const catalogo = useReplicateVideoModels("scene_i2v");
  const replicate = escolha.engine === "replicate";
  const opcao = replicate && modelo ? catalogo.data?.find((o) => o.id === modelo) : undefined;
  // a resolução do vídeo (config.resolution) como Vídeos › Novo escolheu para o recibo
  const pedida = (job.config as { resolution?: unknown } | null)?.resolution;
  const resolucao = opcao
    ? fitDirectorResolution(opcao, typeof pedida === "string" ? pedida : null)
    : undefined;
  const usd = opcao
    ? custoDasCenas(envios, { ...atResolution(opcao, resolucao), engine: "replicate" })
    : null;
  const nome = replicate
    ? modelo
      ? (modeloDoEnvio(modelo).nome ?? opcao?.label ?? humanizeModelId(modelo))
      : "modelo padrão"
    : (HIGGSFIELD_VIDEO_MODELS.find((m) => m.id === escolha.modelId)?.label ??
      (escolha.modelId
        ? humanizeModelId(escolha.modelId)
        : (HIGGSFIELD_VIDEO_MODELS.find((m) => m.isDefault)?.label ?? "modelo padrão")));
  const segundos = envios.reduce((soma, e) => soma + e.segundos, 0);
  const carregando = replicate && Boolean(modelo) && catalogo.isLoading;
  return (
    <div
      className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-[var(--via-text-muted)]"
      data-testid="custo-das-cenas"
      aria-busy={carregando}
    >
      <span>As cenas:</span>
      <span className="inline-flex items-center gap-1.5">
        <BrandIcon name={replicate ? "replicate" : "higgsfield"} className="size-4" />
        {replicate ? "Replicate" : "Higgsfield"} · {nome}
      </span>
      {segundos > 0 ? (
        <>
          <span aria-hidden="true">·</span>
          <span>{segundos} s</span>
        </>
      ) : null}
      <span aria-hidden="true">·</span>
      {carregando ? (
        <>
          <Skeleton className="h-4 w-20" />
          <span className="sr-only" role="status">
            Calculando a estimativa…
          </span>
        </>
      ) : (
        <span className="font-medium text-[var(--via-text-primary)]">
          {usd != null && usd > 0 ? `até ${formatCusto(usd)}` : "Sem estimativa"}
        </span>
      )}
    </div>
  );
}

/**
 * Sem o login do Higgsfield, a montagem e a legenda são do Claude da pessoa
 * (conector personalizado). A barra diz o que falta e o que pedir a ele pelo
 * código do vídeo: sem link e sem prompt pronto (decisão de 12/11/2026).
 */
function ClaudeBar({ job }: { job: DirectorJob }) {
  const pedido = (
    job.artifacts as { claude?: { tipo?: string; motivo?: unknown; causa?: unknown } }
  ).claude;
  const semReplicate = pedido?.causa === "sem_replicate";
  const tipo = pedido?.tipo === "legenda" ? "legenda" : "montagem";
  // por que o servidor não montou sozinho (gravado pelo motor; pedido antigo não tem)
  const motivo = typeof pedido?.motivo === "string" ? pedido.motivo.trim() : "";
  const conectado = useClaudeConnected();
  const { isAdmin } = useIsAdmin();
  return (
    <Alert data-testid="espera-o-claude">
      <AlertDescription className="space-y-2">
        <p>
          {tipo === "legenda"
            ? "Vídeo montado. Falta o seu Claude pôr a legenda."
            : "Cenas prontas. Falta o seu Claude montar o vídeo."}
        </p>
        {semReplicate ? (
          <p className="text-sm text-[var(--via-text-muted)]">
            O app monta sozinho pelo Replicate, que não está conectado.{" "}
            {isAdmin ? (
              <>
                <Link to="/config" search={{ integracao: "replicate" }} className="underline">
                  Conectar o Replicate
                </Link>
                : depois disso o vídeo continua sozinho, sem precisar do Claude.
              </>
            ) : (
              "Peça a um administrador para conectar o Replicate: depois disso o vídeo continua sozinho."
            )}
          </p>
        ) : motivo ? (
          <p className="text-sm text-[var(--via-text-muted)]">
            O app não conseguiu montar sozinho: {motivo}.
          </p>
        ) : null}
        <PecaAoClaude jobId={job.id} verbo={tipo === "legenda" ? "legende" : "monte"} />
        {conectado && isAdmin ? (
          <p className="text-sm text-[var(--via-text-muted)]">
            A montagem roda no Claude instalado no seu computador, não no navegador.{" "}
            <Link
              to="/config"
              search={{ aba: "integracoes" }}
              hash="conector-claude"
              className="underline"
            >
              Como preparar
            </Link>
          </p>
        ) : null}
        <p className="text-sm text-[var(--via-text-muted)]">
          Pode sair desta tela: quando ele entregar, o vídeo aparece aqui.
        </p>
      </AlertDescription>
    </Alert>
  );
}

/** Clipes do experimento A/B multi-cena lado a lado, com rótulo do modelo. */
function AbStrip({ job }: { job: DirectorJob }) {
  const [urls, setUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    let alive = true;
    void (async () => {
      const entries = await Promise.all(
        (job.artifacts.ab_videos ?? []).map(async (ab) => {
          try {
            return [ab.path, await directorSignedUrl(ab.path, 7200)] as const;
          } catch {
            return [ab.path, ""] as const;
          }
        }),
      );
      if (alive) setUrls(Object.fromEntries(entries.filter(([, u]) => u)));
    })();
    return () => {
      alive = false;
    };
  }, [job.artifacts.ab_videos]);

  return (
    <div className="space-y-1">
      <p className="text-sm font-medium text-[var(--via-text-primary)]">
        Mesma cena em outro modelo, para comparar
      </p>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {(job.artifacts.ab_videos ?? []).map((ab) => (
          <div key={ab.path} className="shrink-0">
            {urls[ab.path] ? (
              <video
                src={urls[ab.path]}
                controls
                playsInline
                className="aspect-[9/16] w-44 rounded-[10px] border border-[var(--via-border-soft)] bg-black"
              />
            ) : (
              <Skeleton className="aspect-[9/16] w-44 rounded-[10px]" />
            )}
            <p className="mt-1 text-center text-xs text-muted-foreground">
              sequência {ab.group} · {ab.model}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Legenda inicial: as falas do roteiro em sequência + o CTA do briefing. */
function defaultCaption(job: DirectorJob): string {
  const speech = (job.plan?.shots ?? [])
    .map((s) => s.speech.trim())
    .filter(Boolean)
    .join(" ");
  const cta = job.brief.cta?.trim();
  return [speech, cta && !speech.includes(cta) ? cta : ""].filter(Boolean).join("\n\n");
}

/** O card publica no Instagram e no TikTok; o LinkedIn é da página do vídeo de cenas. */
type CardPublishPlatform = Exclude<DirectorPublishPlatform, "linkedin">;

const PLATFORM_COPY: Record<
  CardPublishPlatform,
  { name: string; piece: string; captionLabel: string; confirmExtra: string }
> = {
  instagram: {
    name: "Instagram",
    piece: "o Reel",
    captionLabel: "Legenda do Reel",
    confirmExtra: "Sai como Reel, marcado como feito com IA.",
  },
  tiktok: {
    name: "TikTok",
    piece: "o vídeo",
    captionLabel: "Legenda do TikTok",
    // padrões que a edge manda (zernio-proxy: tiktokSettingsFrom)
    confirmExtra:
      "Sai público (ou na privacidade que a conta permitir), com comentários, duetos e stitch liberados onde a conta deixa, e marcado como feito com IA.",
  },
};

const handleOfAccount = (conta: ZernioAccount) =>
  conta.username ? `@${conta.username.replace(/^@/, "")}` : conta.name || "a conta escolhida";

/**
 * Vídeo pronto → Instagram (Reel) ou TikTok, os dois pelo Zernio (D8). Publica a
 * versão do seletor "Editada · Original" (D7) e a confirmação diz qual vai. O
 * estado volta pelo webhook/Realtime ou pelo "Atualizar".
 */
function PublishSection({
  job,
  platform,
  view,
}: {
  job: DirectorJob;
  platform: CardPublishPlatform;
  view: PolishView;
}) {
  const copy = PLATFORM_COPY[platform];
  const publish = usePublishDirectorVideo();
  const sync = useSyncDirectorPublish();
  const tentarDeNovo = useRetryDirectorInstagram();
  // o TikTok antigo (fora do Zernio) gravava outros status; 'published' continua valendo
  const state = job.artifacts[platform] as unknown as
    | (DirectorInstagramState & { version?: "edited" | "original" | null })
    | undefined;
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [caption, setCaption] = useState("");
  // Instagram (30/11/2026): Reel, Story ou os dois; o padrão é o Reel
  const [destino, setDestino] = useState<DestinoInstagram>("principal");
  const noInstagram = platform === "instagram";
  const doInstagram = destinoDoVideo(job.artifacts);
  const saiu = noInstagram ? resumoDoQueSaiu(doInstagram.destinos, "video") : null;
  const { version, staleEdit } = publishVersion(job.artifacts, view);
  const versions = useVideoEditVersions(job.id);
  const editedAt =
    versions.data?.find((v) => v.id === job.artifacts.edited?.edit_id)?.created_at ?? null;

  // F10 (docs/plano-multicontas.md 2.12): todas as contas conectadas da rede, uma por
  // vez; no Instagram, as marcadas para Reel em Contas vêm primeiro. Com mais de uma, a
  // pessoa escolhe; o servidor confere a conta.
  const formatosPorConta =
    useAppSetting<Record<string, { formats?: string[] }>>("zernio_account_formats");
  const contasZernio = useZernioAccounts();
  const contas = contasDaRede(contasZernio.data ?? [], platform, formatosPorConta.data);
  const [contaEscolhida, setContaEscolhida] = useState<string | null>(null);
  const precisaEscolher = contas.length > 1;
  const conta = precisaEscolher
    ? (contas.find((c) => c.accountId === contaEscolhida) ?? null)
    : (contas[0] ?? null);
  const semConta = !contasZernio.isLoading && contas.length === 0;

  const send = () =>
    publish.mutate(
      {
        jobId: job.id,
        platform,
        caption,
        version,
        accountId: precisaEscolher ? contaEscolhida : (conta?.accountId ?? null),
        ...(noInstagram ? { instagramDestino: destino } : {}),
      },
      {
        onSuccess: () => {
          setConfirm(false);
          setOpen(false);
          toast.success(`Enviado ao ${copy.name}`, {
            description: `O status muda aqui quando o ${copy.name} confirmar.`,
          });
        },
        onError: (err) => {
          setConfirm(false);
          toast.error(`Não foi possível publicar no ${copy.name}`, {
            description: humanizeError(err.message),
          });
        },
      },
    );

  // o estado diz a conta (F10): a que está em artifacts.<rede>.account_id, se ainda listada
  const idPublicado = contaDoEnvio(job.artifacts, platform);
  const contaPublicada = idPublicado
    ? ((contasZernio.data ?? []).find((c) => c.accountId === idPublicado) ?? null)
    : null;

  if (state?.status === "published" || state?.status === "partial") {
    return (
      <Alert>
        <AlertDescription className="flex flex-wrap items-center gap-2">
          <BrandIcon name={platform} />
          {`${
            state.status === "partial"
              ? `Publicado em parte no ${copy.name}`
              : saiu
                ? `${saiu} do ${copy.name}`
                : `Publicado no ${copy.name}`
          }${contaPublicada ? ` em ${handleOfAccount(contaPublicada)}` : ""}${
            state.version === "edited"
              ? " (versão editada)"
              : state.version === "original"
                ? " (original)"
                : ""
          }.`}
          {state.url && (
            <a
              href={state.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 underline"
            >
              Abrir <ExternalLink className="size-3" aria-hidden="true" />
            </a>
          )}
          {noInstagram && doInstagram.destinos.length > 1 ? (
            <div className="basis-full">
              <DestinosDoEnvio destinos={doInstagram.destinos} tipo="video" />
            </div>
          ) : null}
          {state.status === "partial" ? (
            <span className="flex basis-full flex-wrap items-center gap-2">
              <span className="text-[13px] text-[var(--via-text-muted)]">
                Próximo: mande de novo só o que não saiu.
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={tentarDeNovo.isPending}
                onClick={() =>
                  tentarDeNovo.mutate(job.id, {
                    onError: (err) =>
                      toast.error("Não deu para tentar de novo", {
                        description: humanizeError(err.message),
                      }),
                  })
                }
              >
                {tentarDeNovo.isPending ? <Spinner /> : <RefreshCw aria-hidden="true" />}
                {tentarDeNovo.isPending ? "Tentando de novo…" : "Tentar de novo"}
              </Button>
            </span>
          ) : null}
        </AlertDescription>
      </Alert>
    );
  }

  const parou = igEnvioParou(state, job.updated_at);
  if ((state?.status === "pending" && !parou) || state?.status === "publishing") {
    return (
      <Alert aria-busy="true">
        <AlertDescription className="flex flex-wrap items-center gap-2" role="status">
          <Spinner className="size-4" />
          Publicando no {copy.name}. Leva alguns minutos; clique em “Atualizar” para ver o status.
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              sync.mutate(
                { jobId: job.id, platform },
                { onError: (err) => toast.error(humanizeError(err.message)) },
              )
            }
            disabled={sync.isPending}
          >
            {sync.isPending ? <Spinner /> : <RefreshCw aria-hidden="true" />}
            {sync.isPending ? "Atualizando…" : "Atualizar"}
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  const falhou = state?.status === "failed";
  return (
    <div className="space-y-3">
      {falhou && (
        <Alert variant="destructive">
          <AlertDescription className="break-words">
            O {copy.name} recusou o envio: {humanizeError(state?.error)}
          </AlertDescription>
        </Alert>
      )}
      {parou && (
        <Alert>
          <AlertDescription>
            O envio ao {copy.name} parou no meio. Tente de novo: se o post já tiver sido criado, ele
            não é duplicado.
          </AlertDescription>
        </Alert>
      )}
      {!open ? (
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setCaption((c) => c || defaultCaption(job));
            setOpen(true);
          }}
        >
          <BrandIcon name={platform} />
          {falhou || parou ? `Tentar de novo no ${copy.name}` : `Publicar no ${copy.name}`}
        </Button>
      ) : (
        <div className="space-y-3 rounded-[14px] border border-[var(--via-border-soft)] bg-[var(--via-bg-soft)] p-3">
          {noInstagram ? (
            <EscolhaDoDestino
              valor={destino}
              onChange={setDestino}
              tipo="video"
              quadros={1}
              disabled={publish.isPending}
              id={`destino-instagram-${job.id}`}
            />
          ) : null}
          {noInstagram && destino === "story" ? null : (
            <div className="space-y-1.5">
              <Label htmlFor={`${platform}-caption-${job.id}`}>{copy.captionLabel}</Label>
              <Textarea
                id={`${platform}-caption-${job.id}`}
                value={caption}
                maxLength={2200}
                rows={5}
                onChange={(e) => setCaption(e.target.value)}
              />
            </div>
          )}
          {contas.length > 0 ? (
            <ul
              className={`grid gap-2${contas.length > 5 ? " max-h-[22rem] overflow-y-auto p-0.5" : ""}`}
              aria-label="Conta de destino"
            >
              {contas.map((c) => (
                <li key={c.accountId}>
                  <AccountTile
                    conta={c}
                    selected={precisaEscolher ? contaEscolhida === c.accountId : true}
                    onSelect={precisaEscolher ? () => setContaEscolhida(c.accountId) : null}
                    foraDoPadrao={
                      platform === "instagram" &&
                      formatosPorConta.data !== undefined &&
                      !publicaReel(c, formatosPorConta.data)
                    }
                  />
                </li>
              ))}
            </ul>
          ) : semConta ? (
            <p className="text-sm text-[var(--via-text-muted)]">
              {`Nenhuma conta do ${copy.name} conectada. `}
              <Link to="/contas" className="underline">
                Conecte em Contas
              </Link>
              .
            </p>
          ) : null}
          <p className="text-sm text-[var(--via-text-muted)]">
            {versionSentence(version, editedAt, staleEdit)}.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              onClick={() => setConfirm(true)}
              disabled={publish.isPending || !conta}
            >
              {publish.isPending ? <Spinner /> : <Send aria-hidden="true" />}
              {publish.isPending ? "Publicando…" : `Publicar no ${copy.name}`}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            {precisaEscolher && !contaEscolhida ? (
              <span className="ml-auto text-sm text-muted-foreground">Escolha a conta.</span>
            ) : null}
          </div>
        </div>
      )}
      <AlertDialog open={confirm} onOpenChange={(next) => !publish.isPending && setConfirm(next)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Publicar no {copy.name} agora?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p className="font-medium text-[var(--via-text-primary)]">
                  {versionSentence(version, editedAt, staleEdit)}.
                </p>
                <p>
                  {noInstagram && destino !== "principal"
                    ? "O vídeo"
                    : copy.piece.charAt(0).toUpperCase() + copy.piece.slice(1)}{" "}
                  sai na hora, via Zernio, em {conta ? handleOfAccount(conta) : "a conta escolhida"}
                  .{" "}
                  {noInstagram && destino !== "principal"
                    ? fraseDoDestino(destino, "video", 1)
                    : copy.confirmExtra}
                </p>
                <p>Não dá para desfazer por aqui: depois, só apagando direto no {copy.name}.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={publish.isPending}>Cancelar</AlertDialogCancel>
            <Button onClick={send} disabled={publish.isPending}>
              {publish.isPending ? <Spinner /> : <Send aria-hidden="true" />}
              {publish.isPending ? "Publicando…" : `Publicar no ${copy.name}`}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Erro de chave/permissão: leva direto aonde se conserta — a página do
// provedor (no lugar exato da edição) e a janela do app onde se cola a chave.
// ---------------------------------------------------------------------------

type IntegrationTarget = "elevenlabs" | "heygen" | "higgsfield" | "replicate";

// Plano do provedor não inclui o recurso (não é chave nem permissão): o caminho
// é a página de planos, e a alternativa sem custo vai no texto.
const PLAN_FIXES: Array<{ test: RegExp; url: string; label: string; hint: string }> = [
  {
    test: /paid_plan_required|can_not_use_instant_voice_cloning|subscription does not include/i,
    url: "https://elevenlabs.io/app/subscription",
    label: "Ver planos do ElevenLabs",
    hint: 'O plano atual do ElevenLabs não clona voz (o clone instantâneo começa no Starter). Assine e clique em "Retomar produção", ou crie de novo escolhendo voz feminina, masculina ou outra voz (Voice ID).',
  },
  {
    // créditos de API acabaram: a chave está certa, trocar de chave não resolve
    test: /heygen.*(insufficient credit|sem cr[ée]ditos)/i,
    url: "https://app.heygen.com/settings/billing",
    label: "Comprar créditos de API no HeyGen",
    hint: 'O que já ficou pronto não é refeito nem cobrado de novo. Coloque créditos de API na conta do HeyGen e clique em "Retomar produção".',
  },
];

const FIXES: Array<{
  test: RegExp;
  integration: IntegrationTarget;
  url?: string;
  urlLabel?: string;
  appLabel: string;
}> = [
  {
    // permissão faltando na chave (ex.: voices_write para clonar a voz)
    test: /elevenlabs|missing the permission|voices_write|text_to_speech|speech_to_text|sound_generation/i,
    integration: "elevenlabs",
    url: "https://elevenlabs.io/app/developers/api-keys",
    urlLabel: "Editar permissões da chave no ElevenLabs",
    appLabel: "Colar chave nova do ElevenLabs",
  },
  {
    test: /heygen/i,
    integration: "heygen",
    url: "https://app.heygen.com/settings?nav=API",
    urlLabel: "Abrir a chave de API no HeyGen",
    appLabel: "Colar chave nova do HeyGen",
  },
  {
    test: /higgsfield|MCP /i,
    integration: "higgsfield",
    appLabel: "Reconectar o Higgsfield",
  },
  {
    test: /replicate/i,
    integration: "replicate",
    url: "https://replicate.com/account/api-tokens",
    urlLabel: "Abrir as chaves no Replicate",
    appLabel: "Colar chave nova do Replicate",
  },
];

const KEY_PROBLEM =
  /chave|api key|token|permiss|permission|unauthori[sz]ed|n[aã]o conectad|not connected|reconect|credit|cr[eé]dito|missing_permissions/i;

/** Nome do provedor na frase de quem não administra. */
const INTEGRATION_NAME: Record<IntegrationTarget, string> = {
  elevenlabs: "ElevenLabs",
  heygen: "HeyGen",
  higgsfield: "Higgsfield",
  replicate: "Replicate",
};

/** Plano, crédito e chave do provedor são de admin: os demais veem a quem pedir. */
function ErrorFix({ error, canFix }: { error: string; canFix: boolean }) {
  const plan = PLAN_FIXES.find((item) => item.test.test(error));
  if (plan) {
    if (!canFix) {
      return (
        <p className="pt-1 text-sm">
          Peça a um administrador para resolver na conta do provedor. Depois, clique em “Retomar
          produção”.
        </p>
      );
    }
    return (
      <div className="space-y-2 pt-1">
        <p className="text-sm">{plan.hint}</p>
        <Button asChild size="sm" variant="outline">
          <a href={plan.url} target="_blank" rel="noreferrer">
            <ExternalLink aria-hidden="true" />
            {plan.label}
          </a>
        </Button>
      </div>
    );
  }
  if (!KEY_PROBLEM.test(error)) return null;
  const fix = FIXES.find((item) => item.test.test(error));
  if (!fix) return null;
  if (!canFix) {
    return (
      <p className="pt-1 text-sm">
        Peça a um administrador para conferir a conexão do {INTEGRATION_NAME[fix.integration]} em
        Ajustes. Depois, clique em “Retomar produção”.
      </p>
    );
  }
  return (
    <div className="flex flex-wrap gap-2 pt-1">
      {fix.url ? (
        <Button asChild size="sm" variant="outline">
          <a href={fix.url} target="_blank" rel="noreferrer">
            <ExternalLink aria-hidden="true" />
            {fix.urlLabel}
          </a>
        </Button>
      ) : null}
      <Button size="sm" variant="outline" onClick={() => openIntegration(fix.integration)}>
        {fix.appLabel}
      </Button>
    </div>
  );
}
