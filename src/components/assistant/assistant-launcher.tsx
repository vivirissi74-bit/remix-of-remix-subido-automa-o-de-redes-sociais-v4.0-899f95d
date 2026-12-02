import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { MessageCircle, X } from "lucide-react";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { temPendentesNoCache } from "@/lib/assistant-pendentes";
import { useIsMobile } from "@/hooks/use-mobile";
import { useSession } from "@/hooks/use-session";
import { subscribeAssistantOpen } from "@/lib/assistant-open";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Botão flutuante do assistente (canto inferior direito de toda tela logada).
// Desktop: painel ancorado acima do botão. Mobile: Sheet de baixo.
//
// Peso zero com o assistente fechado (21/11/2026): o painel, a conversa e os
// vídeos ficam num pedaço próprio, baixado no primeiro clique (e pré-carregado
// quando o mouse passa ou o foco chega ao botão). Fechado, ele não chama o
// servidor nem o banco: o ponto de "peças em revisão" lê só as contagens que o
// Início e a Biblioteca já trouxeram para o cache (lib/assistant-pendentes.ts);
// sem elas, sem ponto.
// ---------------------------------------------------------------------------

const carregarPainel = () => import("@/components/assistant/assistant-panel");
// Falhou ao baixar (rede caiu, ou o site foi publicado de novo e o pedaço antigo
// sumiu): o painel diz o que houve e oferece tentar de novo, sem derrubar a tela.
// Cada tentativa cria um lazy novo (o React guarda o resultado do anterior).
function criarPainel(tentarDeNovo: () => void) {
  return lazy(() =>
    carregarPainel().then(
      (m) => ({ default: m.AssistantPanel }),
      () => ({ default: () => <PainelFalhou onRetry={tentarDeNovo} /> }),
    ),
  );
}

function PainelFalhou({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex h-full flex-col items-start justify-center gap-3 p-4">
      <p role="alert" className="text-sm text-[var(--via-text-body)]">
        Não deu para abrir o assistente. Tente de novo; se continuar, recarregue a página.
      </p>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        Tentar de novo
      </Button>
    </div>
  );
}

function usePendentesNoCache(): boolean {
  const queryClient = useQueryClient();
  const ler = useCallback(() => temPendentesNoCache(queryClient), [queryClient]);
  const assinar = useCallback(
    (avisar: () => void) => queryClient.getQueryCache().subscribe(avisar),
    [queryClient],
  );
  return useSyncExternalStore(assinar, ler, () => false);
}

function PainelCarregando() {
  return (
    <div className="flex h-full flex-col gap-3 p-4" aria-busy="true">
      <span role="status" className="sr-only">
        Abrindo o assistente…
      </span>
      <Skeleton className="h-5 w-32" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-4/5" />
      <div className="mt-auto">
        <Skeleton className="h-10 w-full" />
      </div>
    </div>
  );
}

export function AssistantLauncher() {
  const [open, setOpen] = useState(false);
  const isMobile = useIsMobile();
  const { pathname } = useLocation();
  const { session, isLoading } = useSession();
  const pendente = usePendentesNoCache();
  const [tentativa, setTentativa] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- tentativa recria o lazy de propósito
  const AssistantPanel = useMemo(() => criarPainel(() => setTentativa((t) => t + 1)), [tentativa]);

  // Outras telas abrem o painel pelo canal (ex.: "Não achou?" da Ajuda).
  useEffect(() => subscribeAssistantOpen(() => setOpen(true)), []);

  // Esc fecha o painel ancorado (o Sheet já trata o próprio).
  useEffect(() => {
    if (!open || isMobile) return;
    const onKey = (e: globalThis.KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, isMobile]);

  if (isLoading || !session) return null;

  const panel = (
    <Suspense fallback={<PainelCarregando />}>
      <AssistantPanel
        route={pathname}
        onClose={() => setOpen(false)}
        onNavigate={() => {
          if (isMobile) setOpen(false);
        }}
      />
    </Suspense>
  );

  return (
    <>
      {open && isMobile ? (
        <Sheet open onOpenChange={setOpen}>
          <SheetContent side="bottom" className="h-[85vh] p-0">
            <SheetTitle className="sr-only">Assistente</SheetTitle>
            {panel}
          </SheetContent>
        </Sheet>
      ) : null}

      {open && !isMobile ? (
        <section
          aria-label="Assistente"
          className="ce-assist-panel fixed bottom-[92px] right-6 z-30 flex h-[min(620px,calc(100vh-120px))] w-[380px] flex-col overflow-hidden rounded-[var(--via-radius-lg)]"
        >
          {panel}
        </section>
      ) : null}

      <Button
        type="button"
        size="icon"
        aria-label={open ? "Fechar assistente" : "Assistente"}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        // pré-carga do pedaço do painel: o clique já o encontra baixado
        onPointerEnter={() => void carregarPainel().catch(() => {})}
        onFocus={() => void carregarPainel().catch(() => {})}
        className={cn("ce-fab fixed bottom-6 right-6 z-30 h-14 w-14 rounded-full [&_svg]:size-6")}
      >
        {open ? <X aria-hidden="true" /> : <MessageCircle aria-hidden="true" />}
        {pendente && !open ? (
          <span
            aria-hidden="true"
            className="ce-check-in absolute right-1.5 top-1.5 size-2 rounded-full border border-[var(--via-navy)] bg-white"
          />
        ) : null}
      </Button>
    </>
  );
}
