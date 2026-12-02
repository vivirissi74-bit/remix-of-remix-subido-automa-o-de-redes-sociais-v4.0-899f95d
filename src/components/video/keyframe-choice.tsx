import { formatCusto, useCotacao } from "@/lib/custo-em-real";
import { useState } from "react";

import { BrandIcon } from "@/components/brand-icon";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useSecretStatus } from "@/hooks/use-app-settings";
import { useIsAdmin } from "@/hooks/use-is-admin";
import type { VideoModelOption } from "@/hooks/use-video-models";
import { openIntegration } from "@/lib/integration-modal";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// "Cria as imagens" dos Vídeos, no MESMO desenho do cartão de IA do Criar
// (pedido do Samuel, 12/11/2026). Os quadros de cada cena saem do catálogo de
// vídeo (capability `keyframe` no Replicate), não da IA de Imagem do Criar: a
// escolha vale só para este vídeo e vai no job (`config.keyframe_model`).
// Com as cenas no Higgsfield conectado, o quadro sai lá mesmo: o cartão só informa.
// ---------------------------------------------------------------------------

const TILE =
  "via-tile ce-tile flex w-full items-center gap-3 rounded-[var(--via-radius-md)] px-3 py-2.5 text-left";
const DOES = "Cria as imagens das cenas";

function custo(option: VideoModelOption): string {
  return option.usdPerImage != null
    ? `Pela sua chave, cobrado no provedor · ${formatCusto(option.usdPerImage)} por imagem`
    : "Pela sua chave, cobrado no provedor · Sem estimativa";
}

function Corpo({
  brand,
  title,
  line,
  warn = false,
  action,
}: {
  brand: "replicate" | "higgsfield";
  title: string;
  line: string;
  warn?: boolean;
  action?: string;
}) {
  useCotacao();
  return (
    <>
      <span className="ce-tile-well !size-9 !rounded-[10px]">
        <BrandIcon name={brand} className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-[var(--via-text-muted)]">{DOES}</span>
        <span className="block truncate text-sm font-medium text-[var(--via-text-primary)]">
          {title}
        </span>
        <span
          className={cn(
            "block text-xs",
            warn ? "text-[var(--via-coral-dark)]" : "text-[var(--via-text-muted)]",
          )}
        >
          {line}
        </span>
      </span>
      {action ? (
        <span className="shrink-0 text-xs font-medium text-[var(--via-text-primary)] underline-offset-4 group-hover:underline">
          {action}
        </span>
      ) : null}
    </>
  );
}

export function KeyframeChoiceCard({
  engine,
  options,
  loading,
  value,
  onChange,
}: {
  /** Onde o quadro sai: no Higgsfield (conectado, com as cenas lá) não há escolha aqui. */
  engine: "replicate" | "higgsfield";
  options: VideoModelOption[] | undefined;
  loading: boolean;
  /** id escolhido; null = o padrão do catálogo */
  value: string | null;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const secrets = useSecretStatus();
  const { isAdmin } = useIsAdmin();

  if (engine === "higgsfield") {
    return (
      <div className={TILE} data-testid="ai-choice-quadros">
        <Corpo
          brand="higgsfield"
          title="Higgsfield"
          line="Vem junto com as cenas, no saldo do Higgsfield"
        />
      </div>
    );
  }

  if (loading) return <Skeleton className="h-[3.75rem] rounded-[var(--via-radius-md)]" />;
  const list = options ?? [];
  const current =
    list.find((option) => option.id === value) ??
    list.find((option) => option.isDefault) ??
    list[0];

  // nunca some: sem modelo de quadro no catálogo, diz o que falta
  if (!current) {
    return (
      <div className={TILE} data-testid="ai-choice-quadros">
        <Corpo
          brand="replicate"
          title="Nenhum modelo ativo"
          line="Um administrador ativa um modelo de imagem em Ajustes › Integrações › Replicate."
          warn
        />
      </div>
    );
  }

  const missingKey =
    !secrets.isLoading && Boolean(secrets.data) && !secrets.data!.includes("REPLICATE_API_TOKEN");
  if (missingKey) {
    const body = (
      <Corpo
        brand="replicate"
        title={current.label}
        line="Falta conectar a chave"
        warn
        action={isAdmin ? "Conectar" : undefined}
      />
    );
    return isAdmin ? (
      <button
        type="button"
        onClick={() => openIntegration("replicate")}
        aria-haspopup="dialog"
        data-testid="ai-choice-quadros"
        className={cn(
          TILE,
          "group hover:border-[var(--via-navy-20)] hover:bg-[var(--via-navy-03)] focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]",
        )}
      >
        {body}
      </button>
    ) : (
      <div className={TILE} data-testid="ai-choice-quadros">
        {body}
      </div>
    );
  }

  const canChange = list.length > 1;
  const body = (
    <Corpo
      brand="replicate"
      title={current.label}
      line={custo(current)}
      action={canChange ? "Trocar" : undefined}
    />
  );

  return (
    <>
      {canChange ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          data-testid="ai-choice-quadros"
          className={cn(
            TILE,
            "group hover:border-[var(--via-navy-20)] hover:bg-[var(--via-navy-03)] focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]",
          )}
        >
          {body}
        </button>
      ) : (
        <div className={TILE} data-testid="ai-choice-quadros">
          {body}
        </div>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Quem cria as imagens das cenas</DialogTitle>
            <DialogDescription>
              Cada cena começa por uma imagem, que depois vira vídeo. Vale só para este vídeo.
            </DialogDescription>
          </DialogHeader>
          <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-[var(--via-text-muted)]">
            <BrandIcon name="replicate" className="size-3.5" />
            Replicate
          </p>
          <div
            role="radiogroup"
            aria-label="Modelos de imagem das cenas"
            className="divide-y divide-[var(--via-border-soft)] rounded-[var(--via-radius-md)] border border-[var(--via-border-soft)]"
          >
            {list.map((option) => {
              const on = option.id === current.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    onChange(option.id);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center gap-3 px-3 py-2.5 text-left transition-[background-color] focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]",
                    on ? "bg-[var(--via-navy-06)]" : "hover:bg-[var(--via-navy-03)]",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "inline-flex size-4 shrink-0 items-center justify-center rounded-full border",
                      on ? "border-[var(--via-navy)]" : "border-[var(--via-border)]",
                    )}
                  >
                    {on ? <span className="size-2 rounded-full bg-[var(--via-navy)]" /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-[var(--via-text-primary)]">
                      {option.label}
                      {option.isDefault ? (
                        <span className="ml-2 text-xs font-normal text-[var(--via-text-muted)]">
                          padrão
                        </span>
                      ) : null}
                    </span>
                    <span className="block text-xs text-[var(--via-text-muted)]">
                      {custo(option)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
