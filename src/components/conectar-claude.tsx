import { Copy } from "lucide-react";
import { BrandIcon } from "@/components/brand-icon";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SuccessCheck } from "@/components/ui/feedback";
import { useCopiar } from "@/hooks/use-copiar";
import {
  atalhoDaJanelaAnonima,
  AVISO_DA_CONTA_CERTA,
  SEM_LINK_DA_JANELA_ANONIMA,
} from "@/lib/conexao-do-claude";

// ---------------------------------------------------------------------------
// A conta certa do Claude (Lote 67, 24/11/2026). Uma página web não abre janela
// anônima: o Claude começa a conexão na conta que está aberta no navegador. Se ela
// não é a que a pessoa quer (ou a volta cai noutra conta), o claude.ai mostra
// "Authorization with the MCP server failed". Antes de abrir, o aviso; depois de uma
// volta sem sucesso, os mesmos botões.
// ---------------------------------------------------------------------------

/** O atalho da janela anônima neste navegador, em teclas. */
export function AtalhoDaJanelaAnonima() {
  const atalho = atalhoDaJanelaAnonima(typeof navigator === "undefined" ? "" : navigator.userAgent);
  return (
    <p className="text-sm text-[var(--via-text-muted)]">
      Janela anônima neste navegador:{" "}
      <kbd className="rounded-[var(--via-radius-sm)] border border-[var(--via-border-soft)] bg-[var(--via-navy-04)] px-1.5 py-0.5 font-mono text-[13px] text-[var(--via-text-primary)]">
        {atalho}
      </kbd>
    </p>
  );
}

/** "Copiar link para janela anônima": o endereço da página pública /conectar-claude. */
export function CopiarLinkDaJanelaAnonima({
  link,
  variant = "outline",
}: {
  link: string | null;
  variant?: "outline" | "ghost";
}) {
  const { copiado, copiar } = useCopiar();
  // prévia sem site publicado: o link pediria login no Lovable; diz o que fazer
  if (!link)
    return <p className="text-sm text-[var(--via-text-muted)]">{SEM_LINK_DA_JANELA_ANONIMA}</p>;
  return (
    <Button type="button" variant={variant} onClick={() => void copiar(link)}>
      {copiado === link ? <SuccessCheck /> : <Copy aria-hidden="true" />}
      {copiado === link ? "Link copiado" : "Copiar link para janela anônima"}
    </Button>
  );
}

/**
 * O aviso antes de abrir o Claude: "Abrir no Claude" (copia o endereço do conector
 * e abre Plugins) ou o link para abrir numa janela anônima.
 */
export function ContaCertaDialog({
  open,
  onOpenChange,
  onAbrir,
  link,
  podeAbrir,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** copia o endereço do conector e abre o Claude em nova aba */
  onAbrir: () => void | Promise<void>;
  link: string | null;
  podeAbrir: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="conta-certa">
        <DialogHeader>
          <DialogTitle>{AVISO_DA_CONTA_CERTA.titulo}</DialogTitle>
          <DialogDescription className="text-[var(--via-text-body)]">
            {AVISO_DA_CONTA_CERTA.texto}
          </DialogDescription>
        </DialogHeader>
        <AtalhoDaJanelaAnonima />
        <p className="text-sm text-[var(--via-text-body)]">{AVISO_DA_CONTA_CERTA.anonima}</p>
        <p className="text-[13px] text-[var(--via-text-muted)]">{AVISO_DA_CONTA_CERTA.rodape}</p>
        <DialogFooter className="flex-wrap gap-2">
          <CopiarLinkDaJanelaAnonima link={link} />
          <Button
            type="button"
            disabled={!podeAbrir}
            onClick={() => {
              onOpenChange(false);
              void onAbrir();
            }}
            data-testid="conta-certa-abrir"
          >
            <BrandIcon name="claude" className="size-4" />
            Abrir no Claude
            <span className="sr-only">(copia o endereço e abre o Claude em nova aba)</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
