import { useNavigate } from "@tanstack/react-router";
import { AlertCircle } from "lucide-react";
import { useMemo, useState } from "react";

import { ExcluirNaCapa } from "@/components/excluir-na-capa";
import { JobCard } from "@/components/video/job-card";
import { JobCover, jobTitle } from "@/components/video/job-cover";
import { VideoCodeChip } from "@/components/video/video-code";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useDeleteVideo } from "@/hooks/use-delete-content";
import {
  directorStatusLabel,
  esperaOClaude,
  isJobActive,
  type DirectorJob,
} from "@/hooks/use-director-jobs";
import { HIGGSFIELD_VIDEO_MODELS, humanizeModelId } from "@/hooks/use-video-models";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useVideoEditBadges, type EditBadge } from "@/hooks/use-video-edit-badges";
import { ehVideoDeLinha } from "@/lib/linha-da-tela";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/spinner";

// ---------------------------------------------------------------------------
// Galeria de Vídeos: cada produção é a própria capa, que toca ao passar o
// mouse; quem precisa da pessoa (inclusive a edição esperando o Claude dela)
// vem primeiro. O toque abre a página do vídeo (/videos/<id>), com o mesmo
// JobCard de sempre. Em /videos?painel=1 o toque abre o painel ao lado, como
// antes (caminho de teste; nenhum link da tela leva até ele).
// ---------------------------------------------------------------------------

const KIND: Record<string, string> = {
  remake: "Vídeo melhorado",
  avatar_video: "Avatar",
  video_agent: "Agente",
};

// esperando o Claude da pessoa também pede alguém: sem spinner, selo de atenção
const needsPerson = (job: DirectorJob) =>
  job.status === "failed" || job.status.startsWith("awaiting") || esperaOClaude(job);

/** Modelo das cenas (vídeo de cenas): para saber, na lista, qual modelo fez cada vídeo. */
function modeloDoVideo(job: DirectorJob): string | null {
  if (job.config?.mode) return null;
  const id = job.config?.model_id;
  if (typeof id !== "string" || !id) return null;
  return HIGGSFIELD_VIDEO_MODELS.find((m) => m.id === id)?.label ?? humanizeModelId(id);
}

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", { day: "numeric", month: "short" }).replace(".", "");

export function VideoGallery({
  jobs,
  more,
  painel = false,
}: {
  jobs: DirectorJob[];
  /** Há vídeos mais antigos fora da lista: o botão "Carregar mais" busca a próxima leva. */
  more?: { loading: boolean; onLoad: () => void } | null;
  /** O toque abre o painel ao lado (o de antes) em vez da página do vídeo. */
  painel?: boolean;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const navigate = useNavigate();
  // só vídeo pronto tem edição; o selo da edição aparece no lugar do status
  const doneIds = useMemo(
    () => jobs.filter((job) => job.status === "done").map((job) => job.id),
    [jobs],
  );
  const edits = useVideoEditBadges(doneIds);
  const editOf = (job: DirectorJob) => (job.status === "done" ? edits.get(job.id) : undefined);
  const attention = (job: DirectorJob) => needsPerson(job) || Boolean(editOf(job)?.needsPerson);
  // Array.sort é estável: dentro de cada grupo, continua do mais novo ao mais antigo
  const sorted = [...jobs].sort((a, b) => Number(attention(b)) - Number(attention(a)));
  // lê da lista: o Realtime atualiza o painel aberto
  const open = jobs.find((job) => job.id === openId) ?? null;

  return (
    <>
      <ul
        className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(176px,1fr))]"
        aria-label="Vídeos"
      >
        {sorted.map((job) => (
          <li key={job.id}>
            <VideoTile
              job={job}
              edit={editOf(job)}
              // todo vídeo abre na página própria; o painel só com ?painel=1 (o de linha do
              // tempo nunca coube no painel)
              onOpen={() =>
                painel && !ehVideoDeLinha(job)
                  ? setOpenId(job.id)
                  : void navigate({ to: "/videos/$jobId", params: { jobId: job.id } })
              }
            />
          </li>
        ))}
      </ul>
      {more ? (
        <div className="flex justify-center pt-2">
          <Button
            variant="outline"
            size="sm"
            disabled={more.loading}
            aria-busy={more.loading}
            onClick={more.onLoad}
            data-testid="videos-carregar-mais"
          >
            {more.loading ? <Spinner /> : null}
            {more.loading ? "Carregando…" : "Carregar mais"}
          </Button>
        </div>
      ) : null}
      <Sheet open={Boolean(open)} onOpenChange={(next) => !next && setOpenId(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-3xl">
          <SheetTitle className="sr-only">{open ? jobTitle(open) : "Vídeo"}</SheetTitle>
          <SheetDescription className="sr-only">
            Prévia, cenas, aprovação e publicação deste vídeo.
          </SheetDescription>
          {open ? <JobCard key={open.id} job={open} embedded /> : null}
        </SheetContent>
      </Sheet>
    </>
  );
}

function VideoTile({
  job,
  edit,
  onOpen,
}: {
  job: DirectorJob;
  edit?: EditBadge;
  onOpen: () => void;
}) {
  const [hover, setHover] = useState(false);
  const attention = needsPerson(job);
  const active = isJobActive(job) && !attention;
  const modelo = modeloDoVideo(job);
  const kind = KIND[job.config?.mode ?? ""] ?? "Cenas";
  const { isAdmin } = useIsAdmin();
  const excluir = useDeleteVideo();

  return (
    <div className="group/capa relative">
      <button
        type="button"
        onClick={onOpen}
        onPointerEnter={(e) => e.pointerType === "mouse" && setHover(true)}
        onPointerLeave={() => setHover(false)}
        className="group block w-full text-left focus-visible:outline-none"
        data-testid="video-tile"
      >
        <span className="@container relative block overflow-hidden rounded-[18px] transition-transform duration-[var(--via-dur)] group-focus-visible:shadow-[var(--via-shadow-focus)] motion-safe:group-hover:-translate-y-0.5">
          <JobCover job={job} play={hover} className="rounded-[18px]" />
          {job.status !== "done" ? (
            <span
              className={cn(
                "absolute left-2 top-2 inline-flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium backdrop-blur-sm",
                attention ? "bg-white text-[var(--via-text-primary)]" : "bg-black/60 text-white",
              )}
            >
              {active ? <Spinner className="size-3 shrink-0" /> : null}
              {job.status === "failed" ? (
                <AlertCircle className="size-3 shrink-0 text-destructive" aria-hidden="true" />
              ) : null}
              <span className="truncate">{directorStatusLabel(job)}</span>
            </span>
          ) : edit ? (
            <span
              className={cn(
                "absolute left-2 top-2 inline-flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium backdrop-blur-sm",
                edit.needsPerson
                  ? "bg-white text-[var(--via-text-primary)]"
                  : "bg-black/60 text-white",
              )}
              data-testid="video-tile-edit"
            >
              {edit.needsPerson ? null : <Spinner className="size-3 shrink-0" />}
              <span className="truncate">{edit.label}</span>
            </span>
          ) : null}
        </span>
        <span className="mt-2.5 line-clamp-2 text-sm font-medium leading-snug text-[var(--via-text-primary)]">
          {jobTitle(job)}
        </span>
        <span className="mt-0.5 block text-xs text-[var(--via-text-muted)]">
          {kind}
          {modelo ? ` · ${modelo}` : ""} · {shortDate(job.created_at)}
        </span>
      </button>
      {/* o código que a pessoa diz ao Claude dela; fora do botão da capa para copiar sem abrir */}
      <VideoCodeChip jobId={job.id} className="-ml-2 mt-0.5 text-[var(--via-text-muted)]" />
      {isAdmin ? (
        <ExcluirNaCapa
          rotulo={`Excluir ${jobTitle(job)}`}
          confirmar={{
            titulo: "Excluir este vídeo?",
            descricao:
              "Ele sai de Vídeos com os arquivos. O post já publicado segue na rede. Não dá para desfazer.",
            confirmLabel: "Excluir vídeo",
          }}
          pendente={excluir.isPending}
          onExcluir={async () => {
            try {
              await excluir.mutateAsync(job.id);
              toast.success("Vídeo excluído");
            } catch (error) {
              toast.error("Não foi possível excluir", {
                description: error instanceof Error ? error.message : undefined,
              });
            }
          }}
        />
      ) : null}
    </div>
  );
}
