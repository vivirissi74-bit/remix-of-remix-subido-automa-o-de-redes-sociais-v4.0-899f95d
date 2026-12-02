import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";

import { Panel, PANEL_ITEM, PanelLink } from "@/components/dashboard/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { useDashboardSuggestions } from "@/hooks/use-dashboard-suggestions";
import { useRssFeeds } from "@/hooks/use-rss";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Ideias no Início: as 3 melhores do Radar, lado a lado, cada uma com "Criar".
// Os números das redes saíram do Início (23/11/2026, pedido do Samuel): vivem
// no Desempenho. O resto vive em páginas próprias (/desempenho, /radar).
// ---------------------------------------------------------------------------

const IDEAS = 3;

/** `topo`: a fila da produção, em cima das ideias, no mesmo card (19/11/2026). */
export function IdeasPanel({ topo }: { topo?: React.ReactNode } = {}) {
  const { suggestions, isLoading } = useDashboardSuggestions();
  const ideas = suggestions.filter((s) => s.kind === "radar");
  // sem fonte cadastrada, "sem ideias hoje" esconde o motivo: falta adicionar fontes
  const feeds = useRssFeeds();
  const noFeeds = feeds.isSuccess && feeds.data.length === 0;
  return (
    <Panel
      label={topo ? "Fila e ideias" : "Ideias de hoje"}
      testId="mercado-resumo"
      aside={
        ideas.length > IDEAS ? (
          <span className="text-xs text-[var(--via-text-muted)] tabular-nums">
            +{ideas.length - IDEAS}
          </span>
        ) : null
      }
      footer={<PanelLink to="/radar">Radar</PanelLink>}
    >
      {topo ? (
        <div className="mb-4 space-y-4">
          {topo}
          <p className="via-eyebrow">Ideias de hoje</p>
        </div>
      ) : null}
      {isLoading ? (
        <Skeleton className="h-20 w-full rounded-[var(--via-radius-md)]" />
      ) : !ideas.length ? (
        noFeeds ? (
          <p className="text-sm text-[var(--via-text-muted)]">
            As ideias vêm das fontes do Radar, e ainda não há nenhuma.{" "}
            <Link
              to="/radar"
              className="font-medium text-[var(--via-text-primary)] underline underline-offset-4"
            >
              Adicionar fontes no Radar
            </Link>
          </p>
        ) : (
          <p className="text-sm text-[var(--via-text-muted)]">
            Sem ideias novas hoje. O Radar lê as fontes de novo ao longo do dia.
          </p>
        )
      ) : (
        <ul className="grid gap-2 sm:grid-cols-3" data-testid="ideias">
          {ideas.slice(0, IDEAS).map((idea) => (
            <li key={idea.id} className={cn(PANEL_ITEM, "flex min-h-28 flex-col gap-3")}>
              <span
                className="line-clamp-3 text-sm font-medium leading-snug text-[var(--via-text-primary)]"
                title={idea.text}
              >
                {idea.text}
              </span>
              {idea.action.to === "/" ? (
                <Link
                  to="/criar"
                  search={idea.action.search}
                  className="mt-auto inline-flex w-fit items-center gap-1 text-sm font-medium text-[var(--via-text-primary)] transition-[gap] hover:gap-1.5"
                  aria-label={`Criar: ${idea.text}`}
                >
                  Criar <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
