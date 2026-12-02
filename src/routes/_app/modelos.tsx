import { formatUsd } from "../../../supabase/functions/_shared/reference-costs";
import { formatCusto, useCotacao } from "@/lib/custo-em-real";
import { createFileRoute, Link } from "@tanstack/react-router";
import { LayoutTemplate, Link2, RotateCcw, Trash2, Wand2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { BrandIcon } from "@/components/brand-icon";
import { EmptyState } from "@/components/empty-state";
import { ImproveSlide } from "@/components/modelos/improve-slide";
import { ModelCover } from "@/components/modelos/model-cover";
import { PlanPreview } from "@/components/modelos/plan-preview";
import { SlotImages } from "@/components/modelos/slot-images";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useIsAdmin } from "@/hooks/use-is-admin";
import {
  isAnalyzing,
  isResuming,
  isStalled,
  needsPrintsAgain,
  PRINTS_AGAIN,
  READING_TIME,
  readingProgress,
  resumeNote,
  STAGE_LABEL,
  useDeleteReference,
  useModelEditBusy,
  useReferenceCovers,
  useReferenceModels,
  useReferenceSlides,
  useRetryReference,
  useStallClock,
  useSaveReference,
  type ReferenceModel,
} from "@/hooks/use-reference-models";
import { supabase } from "@/integrations/supabase/client";
import { aspectOf } from "@/lib/aspect";
import { humanizeError } from "@/lib/humanize-error";
import { failureSummary } from "@/lib/reference-card";
import { isSkippedNote, skippedNotice } from "@/lib/reference-skipped";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { tidyPlan, type PlanSlide } from "../../../supabase/functions/_shared/reference-plan";

export const Route = createFileRoute("/_app/modelos")({
  component: ModelosPage,
});

// ---------------------------------------------------------------------------
// Biblioteca → Modelos (docs/modelos-de-referencia.md): os formatos que a
// pessoa salvou a partir de um post de referência. Cada modelo guarda a forma
// do texto e a planta de cada slide; palavras e fotos do original não entram
// nas peças. A análise roda em segundo plano e aparece aqui por etapa.
// ---------------------------------------------------------------------------

const ORIGIN_LABEL: Record<ReferenceModel["platform"], string> = {
  instagram: "Instagram",
  linkedin: "LinkedIn",
  site: "Site",
  upload: "Prints enviados",
};

/** `undefined` enquanto a sessão ainda não respondeu. */
function useCurrentUserId() {
  const [id, setId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => setId(data.user?.id ?? null));
  }, []);
  return id;
}

function ModelosPage() {
  const models = useReferenceModels();
  const list = models.data ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const detalheRef = useRef<HTMLDivElement>(null);
  // a espera não pode ficar sem fim: o relógio faz "Lendo…" virar "A leitura parou"
  const now = useStallClock(list);
  const { isAdmin } = useIsAdmin();
  const userId = useCurrentUserId();
  // a capa real de cada modelo (o post original), numa chamada só
  const covers = useReferenceCovers(list);
  const selected =
    list.find((m) => m.id === selectedId) ??
    list.find((m) => m.status === "ready") ??
    list[0] ??
    null;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Modelos"
        description="Formatos que você salvou para repetir nas próximas peças."
      >
        <Button asChild variant="outline">
          <Link to="/criar">
            <Link2 aria-hidden="true" />
            Novo modelo a partir de um link
          </Link>
        </Button>
      </PageHeader>

      {models.isLoading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-busy="true">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="aspect-[4/5] w-full" />
          ))}
        </div>
      ) : models.isError ? (
        <p role="status" className="text-sm text-[var(--via-coral-dark)]">
          Não deu para carregar os modelos.{" "}
          <button
            type="button"
            className="font-medium underline underline-offset-4"
            onClick={() => void models.refetch()}
          >
            Tentar de novo
          </button>
        </p>
      ) : list.length === 0 ? (
        <EmptyState
          icon={LayoutTemplate}
          title="Nenhum modelo salvo"
          description="Cole o link de um post no Criar para salvar o formato dele como modelo."
        >
          <Button asChild>
            <Link to="/criar">Ir para o Criar</Link>
          </Button>
        </EmptyState>
      ) : (
        <>
          {/* o detalhe do modelo escolhido fica no topo; a lista vem depois */}
          <div ref={detalheRef} className="scroll-mt-6">
            {selected ? <ModelDetail key={selected.id} model={selected} now={now} /> : null}
          </div>
          <ul
            className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
            aria-label="Modelos salvos"
          >
            {list.map((model) => (
              <li key={model.id}>
                <ModelCard
                  model={model}
                  selected={selected?.id === model.id}
                  onSelect={() => {
                    setSelectedId(model.id);
                    // escolheu lá embaixo: sobe até o detalhe, que fica no topo
                    const calmo = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
                    detalheRef.current?.scrollIntoView({
                      behavior: calmo ? "auto" : "smooth",
                      block: "start",
                    });
                  }}
                  now={now}
                  cover={covers.data?.[model.id]}
                  coverLoading={covers.isLoading || covers.isPlaceholderData}
                  canDelete={isAdmin || (userId != null && model.created_by === userId)}
                />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function OriginLine({ model }: { model: ReferenceModel }) {
  const brand =
    model.platform === "instagram"
      ? "instagram"
      : model.platform === "linkedin"
        ? "linkedin"
        : null;
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-[0.8125rem] text-[var(--via-text-muted)]">
      {brand ? <BrandIcon name={brand} className="size-3.5 shrink-0" /> : null}
      <span className="truncate">
        {model.owner && model.platform !== "upload"
          ? `${model.platform === "site" ? "" : "@"}${model.owner}`
          : ORIGIN_LABEL[model.platform]}
        {slideCount(model)
          ? ` · ${slideCount(model)} ${slideCount(model) === 1 ? "slide" : "slides"}`
          : ""}
      </span>
    </span>
  );
}

/** Slides do modelo: os da análise, ou os guardados enquanto ela não termina. */
function slideCount(model: ReferenceModel): number {
  return model.format.slides || model.slide_paths.length;
}

function ModelCard({
  model,
  selected,
  onSelect,
  now,
  cover,
  coverLoading,
  canDelete,
}: {
  model: ReferenceModel;
  selected: boolean;
  onSelect: () => void;
  now: number;
  /** link assinado do 1º slide do post original */
  cover: string | undefined;
  coverLoading: boolean;
  /** quem criou o modelo ou um admin exclui direto da lista */
  canDelete: boolean;
}) {
  const [active, setActive] = useState(false);
  const stalled = isStalled(model, now);
  const running = isAnalyzing(model) && !stalled;
  const failed = model.status === "failed" || stalled;
  const remove = useDeleteReference(model.id);
  const [confirming, setConfirming] = useState(false);

  return (
    <div className="relative">
      {canDelete && !running ? (
        <Button
          type="button"
          size="icon"
          variant="overlay"
          className="absolute right-5 top-5 z-10 size-8 rounded-full"
          aria-label={`Excluir o modelo ${model.name || "sem nome"}`}
          data-testid={`excluir-modelo-${model.id}`}
          onClick={() => setConfirming(true)}
        >
          <Trash2 className="size-4" aria-hidden="true" />
        </Button>
      ) : null}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Excluir este modelo?"
        description="O modelo e as imagens de referência dele saem da Biblioteca e do seletor do Criar. As peças que já foram criadas não mudam."
        confirmLabel="Excluir modelo"
        busyLabel="Excluindo…"
        onConfirm={() =>
          remove
            .mutateAsync(model.id)
            .then(() => toast.success("Modelo excluído."))
            .catch((error: Error) => toast.error(error.message))
        }
      />
      <button
        type="button"
        onClick={onSelect}
        onPointerEnter={() => setActive(true)}
        onPointerLeave={() => setActive(false)}
        onFocus={() => setActive(true)}
        onBlur={() => setActive(false)}
        aria-pressed={selected}
        aria-busy={running || (coverLoading && !cover && model.slide_paths.length > 0)}
        data-testid={`modelo-${model.id}`}
        className={cn(
          "flex w-full flex-col gap-2 rounded-[var(--via-radius-lg)] border p-3 text-left focus-visible:shadow-[var(--via-shadow-focus)] focus-visible:outline-none",
          selected
            ? "border-[var(--via-navy)] bg-[var(--via-navy-03)]"
            : "border-[var(--via-border-soft)] hover:bg-[var(--via-navy-06)]",
        )}
      >
        <ModelCover
          model={model}
          cover={cover}
          coverLoading={coverLoading}
          active={active}
          running={running}
        />
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-[var(--via-text-primary)]">
            {model.name || (model.source_url ? shortUrl(model.source_url) : "Modelo novo")}
          </span>
          {running ? (
            <span role="status" className="block text-[0.8125rem] text-[var(--via-text-muted)]">
              {isResuming(model, now) && canDelete
                ? "Retomando a leitura…"
                : `${STAGE_LABEL[model.status]}${
                    model.status === "interpreting" && readingProgress(model)
                      ? `: ${readingProgress(model)}`
                      : "…"
                  }`}
            </span>
          ) : failed ? (
            <FailedLine model={model} stalled={stalled} canRetry={canDelete} />
          ) : (
            <OriginLine model={model} />
          )}
        </span>
      </button>
    </div>
  );
}

/** Card de leitura que falhou: o motivo curto e o próximo passo. */
function FailedLine({
  model,
  stalled,
  canRetry,
}: {
  model: ReferenceModel;
  stalled: boolean;
  canRetry: boolean;
}) {
  const { motivo, proximo } = failureSummary(model, stalled, canRetry);
  return (
    <span className="block space-y-0.5 text-[0.8125rem]" data-testid="modelo-falhou">
      <span className="block font-medium text-[var(--via-coral-dark)]">
        {stalled ? "A leitura parou" : "Não deu certo"}
      </span>
      <span className="line-clamp-2 block text-[var(--via-text-muted)]">
        {/[.!?…]$/.test(motivo) ? motivo : `${motivo}.`}
      </span>
      <span className="line-clamp-2 block text-[var(--via-text-primary)]">Próximo: {proximo}</span>
    </span>
  );
}

function shortUrl(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 32);
}

function ModelDetail({ model, now }: { model: ReferenceModel; now: number }) {
  const { isAdmin, isLoading: adminLoading } = useIsAdmin();
  const userId = useCurrentUserId();
  const canEdit = isAdmin || (userId != null && model.created_by === userId);
  // só diz "você não altera" depois de saber quem está na tela
  const readOnly = !canEdit && !adminLoading && userId !== undefined;
  const stalled = isStalled(model, now);
  const failed = model.status === "failed" || stalled;
  const retry = useRetryReference(model.id);
  const remove = useDeleteReference(model.id);
  // uma alteração por vez no modelo: a segunda falharia depois da espera
  const busy = useModelEditBusy(model.id);
  const [confirming, setConfirming] = useState(false);
  const [redoing, setRedoing] = useState(false);

  const header = (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-lg font-medium text-[var(--via-text-primary)]">
          {model.name || "Modelo novo"}
        </h2>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <OriginLine model={model} />
          {model.source_url ? (
            <a
              href={model.source_url}
              target="_blank"
              rel="noreferrer noopener"
              className="text-[0.8125rem] text-[var(--via-text-primary)] underline underline-offset-4"
            >
              Abrir o post original
            </a>
          ) : null}
        </div>
      </div>
      {canEdit || model.status === "ready" ? (
        <div className="flex flex-col items-end gap-1">
          <div className="flex flex-wrap items-center justify-end gap-1">
            {model.status === "ready" ? (
              <Button asChild>
                <Link to="/criar" search={{ modelo: model.id }} data-testid="criar-com-modelo">
                  <Wand2 aria-hidden="true" />
                  Criar com este modelo
                </Link>
              </Button>
            ) : null}
            {canEdit && model.status === "ready" && model.slide_paths.length > 0 ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy !== null}
                onClick={() => setRedoing(true)}
              >
                <RotateCcw aria-hidden="true" />
                Analisar de novo
              </Button>
            ) : null}
            {canEdit ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy !== null}
                onClick={() => setConfirming(true)}
              >
                <Trash2 aria-hidden="true" />
                Excluir
              </Button>
            ) : null}
          </div>
          {canEdit && busy && !confirming && !redoing ? (
            <p role="status" className="text-[0.8125rem] text-[var(--via-text-muted)]">
              Aguarde terminar: {busy}.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  const confirm = (
    <ConfirmDialog
      open={confirming}
      onOpenChange={setConfirming}
      title="Excluir este modelo?"
      description="O modelo e as imagens de referência dele saem da Biblioteca. As peças que já foram criadas não mudam."
      confirmLabel="Excluir modelo"
      busyLabel="Excluindo…"
      onConfirm={() =>
        remove
          .mutateAsync(model.id)
          .then(() => toast.success("Modelo excluído."))
          .catch((error: Error) => toast.error(error.message))
      }
    />
  );

  const redo = (
    <ConfirmDialog
      open={redoing}
      onOpenChange={setRedoing}
      title="Analisar este modelo de novo?"
      description="A planta atual é substituída pela nova análise, com os grafismos do post (linhas, pontilhados, molduras), os ícones, o cartão de perfil (foto, nome e @ da sua marca), a foto que some no fundo, as palavras em cor de destaque ou negrito no meio da frase e as listas com símbolo. As imagens guardadas são reaproveitadas: o post não é lido de novo no Treg. A nova análise usa os créditos de IA do Lovable. As peças já criadas não mudam."
      confirmLabel="Analisar de novo"
      busyLabel="Começando…"
      onConfirm={() =>
        retry
          .mutateAsync({ id: model.id, refazer: true })
          .catch((error: Error) => toast.error(error.message))
      }
    />
  );

  if (model.status !== "ready") {
    return (
      <section
        className="space-y-4 rounded-[var(--via-radius-lg)] border border-[var(--via-border-soft)] p-5"
        aria-busy={!failed}
      >
        {header}
        {failed ? (
          <div className="space-y-3">
            <p role="status" className="text-sm text-[var(--via-coral-dark)]">
              {needsPrintsAgain(model)
                ? `${PRINTS_AGAIN.replace(/\.$/, "")} pelo Criar.`
                : stalled
                  ? model.slide_paths.length
                    ? "A leitura parou no meio e não foi retomada sozinha. Próximo: clique em “Ler de novo”. As imagens do post já estão guardadas: ele não é lido de novo na rede."
                    : "A leitura parou no meio e não foi retomada sozinha. Próximo: clique em “Ler de novo”."
                  : // a falha gravada pelo servidor já pode trazer o próximo passo: não repete
                    /Próximo:/.test(model.error ?? "")
                    ? humanizeError(model.error ?? "")
                    : `${humanizeError(model.error ?? "A análise não terminou.")} Próximo: tente de novo ou envie os prints dos slides pelo Criar.`}
            </p>
            {!canEdit && !needsPrintsAgain(model) ? (
              <p className="text-[0.8125rem] text-[var(--via-text-muted)]">
                Só quem criou este modelo ou um administrador pode ler de novo.
              </p>
            ) : null}
            {needsPrintsAgain(model) ? (
              <Button asChild variant="outline">
                <Link to="/criar">Enviar os prints de novo</Link>
              </Button>
            ) : canEdit ? (
              <Button
                variant="outline"
                disabled={retry.isPending || busy !== null}
                onClick={() =>
                  retry.mutate(model.id, { onError: (error) => toast.error(error.message) })
                }
              >
                {retry.isPending ? <Spinner /> : <RotateCcw aria-hidden="true" />}
                {retry.isPending ? "Começando…" : stalled ? "Ler de novo" : "Tentar de novo"}
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="space-y-1.5">
            <p
              role="status"
              className="flex items-center gap-2 text-sm font-medium text-[var(--via-text-primary)]"
              data-testid="modelo-andamento"
            >
              <Spinner className="shrink-0 text-[var(--via-navy)]" />
              {STAGE_LABEL[model.status]}
              {model.status === "interpreting" && readingProgress(model)
                ? `: ${readingProgress(model)}`
                : "…"}
            </p>
            {resumeNote(model, now, canEdit) ? (
              <p role="status" className="text-sm text-[var(--via-text-muted)]">
                {resumeNote(model, now, canEdit)}
              </p>
            ) : null}
            <p className="text-sm text-[var(--via-text-muted)]">
              Leva {READING_TIME}; você pode sair desta tela. Se a leitura parar, ela é retomada
              sozinha; o botão para ler de novo só aparece se isso não resolver.
            </p>
          </div>
        )}
        {confirm}
        {redo}
      </section>
    );
  }

  return (
    <section className="space-y-5 rounded-[var(--via-radius-lg)] border border-[var(--via-border-soft)] p-5">
      {header}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <SlideCompare model={model} canEdit={canEdit} readOnly={readOnly} />
        <ModelFacts model={model} canEdit={canEdit} busy={busy} />
      </div>
      {confirm}
      {redo}
    </section>
  );
}

function SlideCompare({
  model,
  canEdit,
  readOnly,
}: {
  model: ReferenceModel;
  canEdit: boolean;
  /** já se sabe que esta pessoa não altera o modelo: a tela diz por quê */
  readOnly: boolean;
}) {
  const slides: PlanSlide[] = model.visual_model.slides ?? [];
  const images = useReferenceSlides(model);
  const [selected, setIndex] = useState(0);
  // miniatura que não abriu volta ao desenho da planta
  const [brokenThumbs, setBrokenThumbs] = useState<ReadonlySet<number>>(new Set());
  const index = Math.max(0, Math.min(selected, slides.length - 1));
  const slide = slides[index];
  const image = images.data?.[index] ?? null;
  // os lugares de imagem como a planta e a peça os enxergam (ícone lido como foto vira lugar)
  const slots = useMemo(
    () => (slide ? tidyPlan(slide).blocos.filter((block) => block.papel === "imagem") : []),
    [slide],
  );
  if (!slide) return null;

  return (
    <div className="min-w-0 space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <figure className="min-w-0 space-y-1.5">
          <figcaption className="via-eyebrow">Original · slide {index + 1}</figcaption>
          {image ? (
            <img
              src={image}
              alt={`Slide ${index + 1} do post original`}
              className="w-full rounded-[var(--via-radius-md,8px)] border border-[var(--via-border-soft)] object-cover"
              style={{ aspectRatio: aspectOf(model.format.proporcao) }}
            />
          ) : (
            <Skeleton
              className="w-full"
              style={{ aspectRatio: aspectOf(model.format.proporcao) }}
            />
          )}
        </figure>
        <figure className="min-w-0 space-y-1.5">
          <figcaption className="via-eyebrow">Planta medida</figcaption>
          <PlanPreview slide={slide} ratio={model.format.proporcao} />
        </figure>
      </div>
      {slides.length > 1 ? (
        <div
          className="flex gap-2 overflow-x-auto pb-1"
          role="tablist"
          aria-label="Slides do modelo"
        >
          {slides.map((item, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === index}
              aria-label={`Slide ${i + 1}`}
              onClick={() => setIndex(i)}
              className={cn(
                "w-12 shrink-0 rounded-md border p-0.5 focus-visible:shadow-[var(--via-shadow-focus)] focus-visible:outline-none",
                i === index ? "border-[var(--via-navy)]" : "border-transparent",
              )}
            >
              {images.isLoading ? (
                <Skeleton
                  className="w-full rounded-[3px]"
                  style={{ aspectRatio: aspectOf(model.format.proporcao) }}
                />
              ) : images.data?.[i] && !brokenThumbs.has(i) ? (
                <img
                  onError={() => setBrokenThumbs((prev) => new Set(prev).add(i))}
                  src={images.data[i] ?? undefined}
                  alt=""
                  draggable={false}
                  className="w-full rounded-[3px] object-cover"
                  style={{ aspectRatio: aspectOf(model.format.proporcao) }}
                />
              ) : (
                <PlanPreview slide={item} ratio={model.format.proporcao} labels={false} />
              )}
            </button>
          ))}
        </div>
      ) : null}
      {slide.nao_reproduzido ? (
        <p className="text-[0.8125rem] text-[var(--via-text-muted)]">
          Neste slide a planta não repete: {slide.nao_reproduzido}.
        </p>
      ) : null}
      <p className="text-[0.8125rem] text-[var(--via-text-muted)]">
        O número em cada bloco é quantas letras cabem nele. O texto e as fotos do original não
        entram nas suas peças.
      </p>
      {canEdit ? (
        <>
          {/* a chave zera o estado (formulário aberto, aviso de pronto) ao trocar de slide */}
          <SlotImages
            key={`imagens-${index}`}
            modelId={model.id}
            slideIndex={index}
            slots={slots}
          />
          <ImproveSlide key={`melhorar-${index}`} model={model} slideIndex={index} />
        </>
      ) : readOnly ? (
        <p className="border-t border-[var(--via-border-soft)] pt-4 text-[0.8125rem] text-[var(--via-text-muted)]">
          Só quem criou este modelo ou um administrador altera as imagens e a planta.
        </p>
      ) : null}
    </div>
  );
}

const number = new Intl.NumberFormat("pt-BR");

function ModelFacts({
  model,
  canEdit,
  busy,
}: {
  model: ReferenceModel;
  canEdit: boolean;
  /** o que está sendo gravado neste modelo agora, ou null */
  busy: string | null;
}) {
  useCotacao();
  const save = useSaveReference(model.id);
  const saved = model.text_model.instrucoes ?? "";
  const [draft, setDraft] = useState(saved);
  const dirty = draft.trim() !== saved.trim();
  const palette = model.visual_model.paleta ?? [];
  const fonts = model.visual_model.fontes;
  const stats = [
    ["curtidas", model.stats.likes],
    ["comentários", model.stats.comments],
    ["republicações", model.stats.reposts],
    ["visualizações", model.stats.views],
  ].filter((item): item is [string, number] => typeof item[1] === "number");
  // quantos slides do post ficaram de fora (vídeo, limite) tem aviso próprio
  const skipped = skippedNotice(model.analysis, model.format.slides);
  const problems = (model.analysis.problemas ?? []).filter((problem) => !isSkippedNote(problem));

  return (
    <div className="min-w-0 space-y-5">
      <div className="space-y-1.5">
        <label htmlFor="modelo-instrucoes" className="via-eyebrow block">
          Instruções de texto
        </label>
        <Textarea
          id="modelo-instrucoes"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          readOnly={!canEdit}
          rows={7}
          maxLength={3000}
          className="text-sm"
        />
        {canEdit && dirty ? (
          <Button
            size="sm"
            variant="outline"
            disabled={busy !== null}
            onClick={() =>
              save.mutate(
                { id: model.id, instrucoes: draft },
                {
                  onSuccess: () => toast.success("Instruções salvas."),
                  onError: (error) => toast.error(error.message),
                },
              )
            }
          >
            {save.isPending ? <Spinner /> : null}
            {save.isPending ? "Salvando…" : "Salvar instruções"}
          </Button>
        ) : null}
        {canEdit && dirty && busy && !save.isPending ? (
          <p role="status" className="text-[0.8125rem] text-[var(--via-text-muted)]">
            Aguarde terminar: {busy}.
          </p>
        ) : null}
      </div>

      {palette.length ? (
        <div className="space-y-1.5">
          <p className="via-eyebrow">Cores</p>
          <ul className="flex flex-wrap gap-1.5" aria-label="Cores do modelo">
            {palette.map((color) => (
              <li
                key={color.hex}
                title={color.hex}
                aria-label={color.hex}
                className="size-7 rounded-md border border-[var(--via-border-soft)]"
                style={{ backgroundColor: color.hex }}
              />
            ))}
          </ul>
        </div>
      ) : null}

      {fonts ? (
        <div className="space-y-1">
          <p className="via-eyebrow">Fontes</p>
          <p className="text-[0.8125rem] text-[var(--via-text-muted)]">
            Título: <span className="text-[var(--via-text-primary)]">{fonts.titulo}</span> (a mais
            parecida)
            <br />
            Texto: <span className="text-[var(--via-text-primary)]">{fonts.texto}</span>
          </p>
        </div>
      ) : null}

      {stats.length ? (
        <div className="space-y-1">
          <p className="via-eyebrow">Números do post original</p>
          <p className="text-[0.8125rem] text-[var(--via-text-muted)]">
            {stats.map(([label, value]) => `${number.format(value)} ${label}`).join(" · ")}
          </p>
        </div>
      ) : null}

      <div className="space-y-1">
        <p className="via-eyebrow">Análise</p>
        <p className="text-[0.8125rem] text-[var(--via-text-muted)]">
          {model.analysis.modelo
            ? "Gemini incluso · usa os créditos de IA do Lovable"
            : "Análise concluída"}
          {model.analysis.leitura_por
            ? ` · Leitura: ${formatCusto(model.analysis.leitura_usd ?? 0, undefined, formatUsd)} (${model.analysis.leitura_por})`
            : " · Leitura sem Treg"}
        </p>
        {skipped ? (
          <p
            className="text-[0.8125rem] text-[var(--via-text-primary)]"
            data-testid="modelo-slides-de-fora"
          >
            {skipped}
          </p>
        ) : null}
        {problems.map((problem) => (
          <p key={problem} className="text-[0.8125rem] text-[var(--via-text-muted)]">
            {problem}
          </p>
        ))}
      </div>
    </div>
  );
}
