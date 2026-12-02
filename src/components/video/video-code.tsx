import { Link } from "@tanstack/react-router";
import { Copy } from "lucide-react";

import { useClaudeConnected } from "@/components/ai-role-grid";
import { BrandIcon } from "@/components/brand-icon";
import { Button } from "@/components/ui/button";
import { FeedbackLabel } from "@/components/ui/feedback";
import { Skeleton } from "@/components/ui/skeleton";
import { useFlash } from "@/hooks/use-feedback";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { videoCode } from "@/lib/video-code";

// ---------------------------------------------------------------------------
// Claude em Vídeos (decisão de 12/11/2026): a edição e a montagem pelo Claude
// seguem pelo conector, mas a tela não gera link nem prompt. Ela mostra o
// código curto do vídeo ("V-3F9A") e a frase que a pessoa diz ao Claude dela.
// Sem conector, o admin vai direto ao bloco do conector em Ajustes ›
// Integrações; quem não é admin vê a quem pedir.
// ---------------------------------------------------------------------------

/** O código do vídeo, visível, com um toque para copiar. */
export function VideoCodeChip({ jobId, className }: { jobId: string; className?: string }) {
  const code = videoCode(jobId);
  const [copiado, marcarCopiado] = useFlash(2000);

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(code);
      marcarCopiado();
    } catch {
      toast.error(`Não deu para copiar. O código é ${code}.`);
    }
  };

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={cn("h-7 gap-1.5 px-2 font-mono text-xs", className)}
      aria-label={`Copiar o código do vídeo, ${code}`}
      title="Copiar o código do vídeo"
      data-testid="video-code"
      onClick={(event) => {
        // o chip mora dentro de cards clicáveis: copiar não abre nem fecha o card
        event.stopPropagation();
        void copiar();
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <FeedbackLabel done={copiado} doneLabel="Copiado">
        {code}
        <Copy aria-hidden="true" className="!size-3.5" />
      </FeedbackLabel>
    </Button>
  );
}

/** O link que leva direto ao bloco do conector, dentro do produto. */
export function ConectarClaude({
  size = "sm",
  variant = "outline",
}: {
  size?: "sm" | "default";
  /** "default" (navy) quando conectar é o próximo passo da tela */
  variant?: "outline" | "default";
}) {
  return (
    <Button asChild size={size} variant={variant} data-testid="conectar-claude">
      <Link to="/config" search={{ aba: "integracoes" }} hash="conector-claude">
        <BrandIcon name="claude" />
        Conectar o Claude
      </Link>
    </Button>
  );
}

const FRASE = {
  edite: { para: "Para editar com o seu Claude", peca: "edite o vídeo" },
  monte: { para: "Para montar com o seu Claude", peca: "monte o vídeo" },
  legende: { para: "Para legendar com o seu Claude", peca: "legende o vídeo" },
} as const;

/**
 * "Para editar com o seu Claude, peça a ele: edite o vídeo V-3F9A." com o
 * código copiável. O Claude que atende é o do administrador: quem não é admin
 * vê o código e a quem pedir.
 */
export function PecaAoClaude({
  jobId,
  verbo = "edite",
  className,
}: {
  jobId: string;
  verbo?: keyof typeof FRASE;
  className?: string;
}) {
  const conectado = useClaudeConnected();
  const { isAdmin, isLoading: adminLoading } = useIsAdmin();
  const code = videoCode(jobId);
  const frase = FRASE[verbo];

  if (conectado === null || adminLoading) {
    return <Skeleton className={cn("h-7 w-72 max-w-full", className)} aria-busy="true" />;
  }

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-[var(--via-text-muted)]",
        className,
      )}
      data-testid="peca-ao-claude"
    >
      <BrandIcon name="claude" className="size-4 shrink-0" />
      {!conectado ? (
        isAdmin ? (
          <>
            <span className="min-w-0">
              {frase.para}, conecte o Claude. Depois é só pedir a ele: {frase.peca} {code}.
            </span>
            <ConectarClaude />
          </>
        ) : (
          <span className="min-w-0">Peça a um administrador para conectar o Claude.</span>
        )
      ) : isAdmin ? (
        <>
          <span className="min-w-0">
            {frase.para}, peça a ele:{" "}
            <span className="font-medium text-[var(--via-text-primary)]">
              {frase.peca} {code}.
            </span>
          </span>
          <VideoCodeChip jobId={jobId} />
        </>
      ) : (
        <>
          <span className="min-w-0">
            Quem pede ao Claude é um administrador. Passe a ele o código deste vídeo.
          </span>
          <VideoCodeChip jobId={jobId} />
        </>
      )}
    </div>
  );
}
