import { SuccessCheck } from "@/components/ui/feedback";
import { Skeleton } from "@/components/ui/skeleton";
import { chaveRecusadaNoStatus } from "@/lib/chave-recusada";
import { cn } from "@/lib/utils";

// Indicador de conexão de uma integração/provedor, lido do mesmo lugar em todo
// o app (Ajustes → Integrações, onboarding, portão de geração). Conectado é um
// selo verde com check (decisão do Samuel, 11/11/2026: a pessoa precisa VER que
// conectou; é a única exceção ao "sem semáforo" do DS). `fresh` anima o selo
// logo depois de conectar: o check se desenha e o selo pulsa uma vez.
// Chave salva que o provedor recusou (venceu ou não vale) não é "Conectado": o
// selo diz "Chave expirada" ou "Chave recusada", em texto, sem cor de alerta.

export type ConnectionStatus =
  | "builtin"
  | "loading"
  | "on"
  | "off"
  | "unknown"
  | "expirada"
  | "recusada";

const STATUS_LABEL: Record<ConnectionStatus, string> = {
  builtin: "Ativo",
  loading: "",
  on: "Conectado",
  off: "Não conectado",
  unknown: "Sem verificação",
  expirada: "Chave expirada",
  recusada: "Chave recusada",
};

export function StatusDot({
  status,
  fresh = false,
  className,
}: {
  status: ConnectionStatus;
  fresh?: boolean;
  className?: string;
}) {
  if (status === "loading") return <Skeleton className={cn("h-4 w-16", className)} />;
  const on = status === "on" || status === "builtin";
  if (on) {
    return (
      <span
        role="status"
        data-fresh={fresh ? "" : undefined}
        className={cn("ce-ok-chip", className)}
      >
        <SuccessCheck key={fresh ? "fresh" : "still"} className="size-3" />
        {STATUS_LABEL[status]}
      </span>
    );
  }
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 text-xs font-medium",
        // chave recusada pede ação: o texto forte, não o apagado de "Não conectado"
        chaveRecusadaNoStatus(status)
          ? "text-[var(--via-text-primary)]"
          : "text-[var(--via-text-faint)]",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="size-1.5 rounded-full border border-[var(--via-border)]"
      />
      {STATUS_LABEL[status]}
    </span>
  );
}
