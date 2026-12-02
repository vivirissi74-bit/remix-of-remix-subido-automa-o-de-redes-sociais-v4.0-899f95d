import { formatUsd } from "../../../supabase/functions/_shared/reference-costs";
import { formatCusto, useCotacao } from "@/lib/custo-em-real";
import { SuccessCheck } from "@/components/ui/feedback";
import { Link } from "@tanstack/react-router";
import { ImageUp, LayoutTemplate, RotateCcw } from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { BrandIcon } from "@/components/brand-icon";
import { CustoLinha } from "@/components/video/custo-linha";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { LoadingOverlay } from "@/components/ui/loading-overlay";
import { Spinner } from "@/components/ui/spinner";
import { useSecretStatus } from "@/hooks/use-app-settings";
import { useIsAdmin } from "@/hooks/use-is-admin";
import {
  ANALYSIS_STAGES,
  isAnalyzing,
  isStalled,
  needsPrintsAgain,
  PRINTS_AGAIN,
  STAGE_LABEL,
  useAnalyzeReference,
  READING_TIME,
  readingProgress,
  resumeNote,
  useReferenceModels,
  useRetryReference,
  useSessionUserId,
  useStallClock,
  type ReferenceModel,
} from "@/hooks/use-reference-models";
import type { BrandName } from "@/lib/brands";
import { fileToBase64 } from "@/lib/file-base64";
import { humanizeError } from "@/lib/humanize-error";
import { openIntegration } from "@/lib/integration-modal";
import { findReferenceLink, readCostLine, referencePlatformLabel } from "@/lib/reference-link";
import { skippedNotice } from "@/lib/reference-skipped";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Faixa "Link de referência" do Criar (docs/modelos-de-referencia.md). Aparece
// quando há um endereço no campo do tema e oferece duas saídas: criar um modelo
// a partir do post (lê, mede e analisa em segundo plano) ou usar o link só como
// assunto, que é o comportamento de sempre. O custo aparece antes de gastar e a
// leitura paga pede confirmação.
// ---------------------------------------------------------------------------

const MAX_PRINTS = 12;
const MAX_PRINT_BYTES = 8 * 1024 * 1024;

const PLATFORM_BRAND: Partial<Record<string, BrandName>> = {
  instagram: "instagram",
  linkedin: "linkedin",
  x: "x",
  tiktok: "tiktok",
};

export function ReferenceLinkStrip({ prompt }: { prompt: string }) {
  useCotacao();
  const link = useMemo(() => findReferenceLink(prompt), [prompt]);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [startedId, setStartedId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [uploading, setUploading] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const { isAdmin } = useIsAdmin();
  const userId = useSessionUserId();
  const secrets = useSecretStatus();
  const tregConnected = secrets.data?.includes("TREG_API_TOKEN") ?? false;
  const active = Boolean(link) && dismissed !== link?.raw;
  const models = useReferenceModels(active);
  const analyze = useAnalyzeReference();
  const retry = useRetryReference();
  // a espera não pode ficar sem fim: o relógio faz "Lendo…" virar "A leitura parou"
  const now = useStallClock(models.data);

  if (!link || !active) return null;

  // o modelo desta faixa: o que acabou de começar ou um que já veio deste link
  const model: ReferenceModel | null =
    (models.data ?? []).find((m) => m.id === startedId) ??
    (models.data ?? []).find((m) => m.source_url === link.url) ??
    null;
  const stalled = model ? isStalled(model, now) : false;
  // só quem criou o modelo ou um admin retoma a leitura parada
  const canResume = isAdmin || (userId != null && model?.created_by === userId);
  const skipped =
    model?.status === "ready" ? skippedNotice(model.analysis, model.format.slides) : null;
  const running = model ? isAnalyzing(model) && !stalled : false;
  const failed = model ? model.status === "failed" || stalled : false;

  const paid = Boolean(link.estimate);
  const needsTreg = link.supported && paid && !tregConnected && !secrets.isLoading;
  const brand = PLATFORM_BRAND[link.platform];

  const start = () =>
    analyze
      .mutateAsync({ url: link.url })
      .then((result) => setStartedId(result.id))
      .catch((error: Error) => toast.error(humanizeError(error.message)));

  const sendPrints = async (files: FileList | null) => {
    const images = [...(files ?? [])].filter((file) => /^image\/(jpeg|png)$/.test(file.type));
    if (!images.length) {
      toast.error("Envie imagens JPEG ou PNG, na ordem dos slides.");
      return;
    }
    if (images.length > MAX_PRINTS || images.some((file) => file.size > MAX_PRINT_BYTES)) {
      toast.error(`Envie até ${MAX_PRINTS} imagens de no máximo 8 MB cada.`);
      return;
    }
    setUploading(0);
    try {
      const prints: { data: string }[] = [];
      for (const [index, file] of images.entries()) {
        prints.push({ data: await fileToBase64(file) });
        setUploading(Math.round(((index + 1) / images.length) * 60));
      }
      const result = await analyze.mutateAsync({ prints });
      setStartedId(result.id);
    } catch (error) {
      toast.error(
        error instanceof Error ? humanizeError(error.message) : "Não deu para enviar os prints.",
      );
    } finally {
      setUploading(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const printsButton = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={uploading !== null || analyze.isPending}
      onClick={() => fileRef.current?.click()}
    >
      <ImageUp aria-hidden="true" />
      Enviar os prints dos slides
    </Button>
  );

  return (
    <section
      className="relative mt-3 rounded-[var(--via-radius-lg)] border border-[var(--via-border-soft)] p-4"
      aria-label="Link de referência"
      aria-busy={running || uploading !== null}
      data-testid="criar-link-referencia"
    >
      <LoadingOverlay
        active={uploading !== null}
        label="Enviando os prints…"
        hint="Leva alguns segundos. Não feche esta tela."
        progress={uploading ?? undefined}
      />
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png"
        multiple
        hidden
        onChange={(event) => void sendPrints(event.target.files)}
      />

      <p className="via-eyebrow">Link de referência</p>
      <p className="mt-1.5 flex min-w-0 items-center gap-1.5 text-sm text-[var(--via-text-primary)]">
        {brand ? <BrandIcon name={brand} className="size-4 shrink-0" /> : null}
        <span className="font-medium">{referencePlatformLabel(link.platform)}</span>
        {link.owner ? <span className="text-[var(--via-text-muted)]">· @{link.owner}</span> : null}
      </p>

      {model?.status === "ready" ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p
            role="status"
            className="inline-flex items-center gap-2 text-sm text-[var(--via-text-primary)]"
          >
            <SuccessCheck className="size-4" />
            <span>
              <span className="font-medium">Modelo pronto: {model.name}.</span> Próximo: escolha-o
              em Modelo, logo abaixo, e escreva o tema no lugar do link.
              {skipped ? (
                <span
                  className="mt-1 block text-[0.8125rem] text-[var(--via-text-muted)]"
                  data-testid="modelo-slides-de-fora"
                >
                  {skipped}
                </span>
              ) : null}
            </span>
          </p>
          <Button asChild variant="outline" size="sm">
            <Link to="/modelos">
              <LayoutTemplate aria-hidden="true" />
              Ver em Biblioteca › Modelos
            </Link>
          </Button>
        </div>
      ) : running && model ? (
        <div className="mt-3 space-y-1.5">
          <ol
            className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem]"
            role="status"
          >
            {ANALYSIS_STAGES.map((stage, index) => {
              const at = ANALYSIS_STAGES.indexOf(model.status);
              return (
                <li
                  key={stage}
                  className={cn(
                    "flex items-center gap-1.5",
                    index === at
                      ? "font-medium text-[var(--via-text-primary)]"
                      : "text-[var(--via-text-muted)]",
                  )}
                >
                  {index === at ? <Spinner className="text-[var(--via-navy)]" /> : null}
                  {STAGE_LABEL[stage]}
                  {index < ANALYSIS_STAGES.length - 1 ? <span aria-hidden="true">·</span> : null}
                </li>
              );
            })}
          </ol>
          {model.status === "interpreting" && readingProgress(model) ? (
            <p
              role="status"
              className="text-[0.8125rem] font-medium text-[var(--via-text-primary)]"
              data-testid="modelo-andamento"
            >
              {readingProgress(model)}
            </p>
          ) : null}
          {resumeNote(model, now, canResume) ? (
            <p role="status" className="text-[0.8125rem] text-[var(--via-text-muted)]">
              {resumeNote(model, now, canResume)}
            </p>
          ) : null}
          <p className="text-[0.8125rem] text-[var(--via-text-muted)]">
            Leva {READING_TIME}. Você pode sair desta tela: o modelo aparece em Biblioteca › Modelos
            quando terminar.
          </p>
        </div>
      ) : failed && model ? (
        <div className="mt-3 space-y-2">
          <p role="status" className="text-sm text-[var(--via-coral-dark)]">
            {needsPrintsAgain(model)
              ? PRINTS_AGAIN
              : stalled
                ? model.slide_paths.length
                  ? "A leitura parou no meio e não foi retomada sozinha. Próximo: clique em “Ler de novo”. As imagens do post já estão guardadas: ele não é lido de novo na rede."
                  : "A leitura parou no meio e não foi retomada sozinha. Próximo: clique em “Ler de novo”."
                : model.error
                  ? humanizeError(model.error)
                  : "A análise não terminou."}
          </p>
          <div className="flex flex-wrap gap-2">
            {needsPrintsAgain(model) ? null : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={retry.isPending}
                onClick={() =>
                  retry.mutate(model.id, {
                    onError: (error) => toast.error(humanizeError(error.message)),
                  })
                }
              >
                {retry.isPending ? <Spinner /> : <RotateCcw aria-hidden="true" />}
                {retry.isPending ? "Começando…" : stalled ? "Ler de novo" : "Tentar de novo"}
              </Button>
            )}
            {printsButton}
          </div>
        </div>
      ) : (
        <>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            {link.supported ? (
              <CustoLinha marcas={paid ? ["treg"] : []} texto={`Leitura: ${readCostLine(link)}`} />
            ) : null}
            <CustoLinha
              marcas={["gemini"]}
              texto="Análise: Gemini incluso · usa os créditos de IA do Lovable"
            />
          </div>
          {!link.supported ? (
            <p className="mt-2 text-[0.8125rem] text-[var(--via-text-muted)]">
              Por aqui dá para ler Instagram, LinkedIn e sites. Para{" "}
              {referencePlatformLabel(link.platform)}, envie os prints dos slides.
            </p>
          ) : needsTreg ? (
            <p className="mt-2 text-[0.8125rem] text-[var(--via-text-muted)]">
              {isAdmin
                ? "Conecte o Treg para ler este post, ou envie os prints dos slides."
                : "Um administrador conecta o Treg em Ajustes › Integrações. Enquanto isso, envie os prints dos slides."}
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {link.supported && !needsTreg ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={analyze.isPending || secrets.isLoading}
                onClick={() => (paid ? setConfirming(true) : void start())}
                data-testid="criar-modelo-do-link"
              >
                {analyze.isPending && !confirming ? (
                  <Spinner />
                ) : (
                  <LayoutTemplate aria-hidden="true" />
                )}
                {analyze.isPending && !confirming
                  ? "Lendo o link…"
                  : "Criar um modelo a partir deste link"}
              </Button>
            ) : null}
            {needsTreg && isAdmin ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openIntegration("treg")}
              >
                <BrandIcon name="treg" className="size-4" />
                Conectar o Treg
              </Button>
            ) : null}
            {!link.supported || needsTreg ? printsButton : null}
            <Button type="button" variant="ghost" size="sm" onClick={() => setDismissed(link.raw)}>
              Usar só como assunto
            </Button>
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Ler este post pelo Treg?"
        description={
          <>
            A leitura custa cerca de {formatCusto(link.estimate?.usd ?? 0, undefined, formatUsd)}
            {link.estimate && link.estimate.max_usd > link.estimate.usd
              ? ` (até ${formatCusto(link.estimate.max_usd, undefined, formatUsd)} se o primeiro provedor falhar)`
              : ""}
            , descontados do saldo da sua conta Treg. A análise usa o Gemini incluso, com os
            créditos de IA do Lovable, e leva {READING_TIME}.
          </>
        }
        confirmLabel="Ler e analisar"
        busyLabel="Lendo o link…"
        onConfirm={start}
      />
    </section>
  );
}
