import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Overlay de feedback sobre a ÁREA afetada (regra "Carregamento e confirmação"
// do AGENTS.md): algo bloqueia a área ou passa de ~2 s (upload, preparar para
// publicar). Diz o que está acontecendo, o tempo esperado ou o progresso e se a
// pessoa pode sair. O pai precisa ser `relative`; o overlay cobre só ele, nunca
// o app inteiro. Trabalho longo em segundo plano não usa isto: mostra o estado
// no próprio item.
// ---------------------------------------------------------------------------

export interface LoadingOverlayProps {
  active: boolean;
  /** O que está acontecendo, no gerúndio: "Enviando os prints…" */
  label: string;
  /** Tempo esperado ou se pode sair da tela. */
  hint?: string;
  /** 0–100, quando houver porcentagem. */
  progress?: number;
  className?: string;
}

export function LoadingOverlay({ active, label, hint, progress, className }: LoadingOverlayProps) {
  if (!active) return null;
  return (
    <div
      className={cn(
        "absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 rounded-[inherit] bg-background/90 px-6 text-center",
        className,
      )}
      data-slot="loading-overlay"
    >
      <Spinner className="size-6 text-[var(--via-navy)]" />
      <p role="status" className="text-sm font-medium text-[var(--via-text-primary)]">
        {label}
      </p>
      {typeof progress === "number" ? (
        <Progress value={Math.min(100, Math.max(0, progress))} className="h-1 w-40" />
      ) : null}
      {hint ? <p className="text-[0.8125rem] text-[var(--via-text-muted)]">{hint}</p> : null}
    </div>
  );
}
