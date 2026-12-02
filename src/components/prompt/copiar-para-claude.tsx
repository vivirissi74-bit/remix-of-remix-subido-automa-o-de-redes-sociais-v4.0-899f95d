import { Copy } from "lucide-react";

import { BrandIcon } from "@/components/brand-icon";
import { Button } from "@/components/ui/button";
import { FeedbackLabel } from "@/components/ui/feedback";
import { useFlash } from "@/hooks/use-feedback";
import { toast } from "@/lib/toast";

// ---------------------------------------------------------------------------
// O pedido que a pessoa leva para o Claude dela. A tela mostra o texto e copia;
// ela cola onde usa o Claude (site, aplicativo ou Claude Code). Não abre o
// claude.ai com o texto no endereço: lá ele chega com um aviso de cuidado e
// parece erro. O texto fica visível para quem não conseguir copiar.
// ---------------------------------------------------------------------------

export function CopiarParaClaude({
  prompt,
  variant = "default",
}: {
  prompt: string;
  variant?: "default" | "outline";
}) {
  const [copiado, marcarCopiado] = useFlash(2400);

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      marcarCopiado();
    } catch {
      toast.error("Não deu para copiar. Selecione o texto e copie.");
    }
  };

  return (
    <div className="space-y-2">
      <p className="flex items-center gap-2 text-sm font-medium text-[var(--via-text-primary)]">
        <BrandIcon name="claude" className="size-4" />
        Copie e cole o prompt no seu Claude
      </p>
      <pre
        aria-label="Prompt para o seu Claude"
        tabIndex={0}
        className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-[var(--via-radius-md)] border border-[var(--via-border-soft)] bg-[var(--via-navy-04)] p-3 font-sans text-sm text-[var(--via-text-primary)]"
      >
        {prompt}
      </pre>
      <Button size="sm" variant={variant} onClick={() => void copiar()}>
        <FeedbackLabel done={copiado} doneLabel="Copiado">
          <Copy className="size-4" />
          Copiar prompt
        </FeedbackLabel>
      </Button>
    </div>
  );
}
