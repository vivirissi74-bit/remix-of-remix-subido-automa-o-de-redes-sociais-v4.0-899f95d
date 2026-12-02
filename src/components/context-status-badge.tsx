import { AlertCircle, CheckCircle2 } from "lucide-react";
import type { ComponentType } from "react";

import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import type { ContextItemStatus } from "@/hooks/use-context-items";
import { cn } from "@/lib/utils";

const STATUS_CONFIG: Record<
  ContextItemStatus,
  { label: string; icon: ComponentType<{ className?: string }>; className: string }
> = {
  processing: {
    label: "Processando",
    icon: Spinner,
    className: "border-transparent bg-muted text-muted-foreground",
  },
  ready: {
    label: "Pronto",
    icon: CheckCircle2,
    className:
      "border-[0.5px] border-[var(--via-border-soft)] bg-[var(--via-navy-04)] text-[var(--via-text-body)]",
  },
  error: {
    label: "Falhou",
    icon: AlertCircle,
    className: "border-transparent bg-destructive/15 text-destructive",
  },
};

/** Indicador do status de ingestão de um `context_item` (processing/ready/error). */
export function ContextStatusBadge({ status }: { status: ContextItemStatus }) {
  const config = STATUS_CONFIG[status] ?? STATUS_CONFIG.processing;
  const Icon = config.icon;
  return (
    <Badge variant="outline" className={cn("gap-1 font-medium", config.className)}>
      <Icon className="size-3" />
      {config.label}
    </Badge>
  );
}
