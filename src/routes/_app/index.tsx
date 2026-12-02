import { createFileRoute, redirect } from "@tanstack/react-router";

import { validateCreateSearch } from "@/components/criar/create-search";
import { CreditsSection } from "@/components/dashboard/credits-section";
import { CustosDaProducaoModule } from "@/components/dashboard/custos-da-producao-module";
import { IdeasPanel } from "@/components/dashboard/digest-modules";
import { FirstSteps } from "@/components/dashboard/first-steps";
import { Reveal } from "@/components/dashboard/motion";
import { MontarQuandoVisivel } from "@/components/montar-quando-visivel";
import { ProductionModule } from "@/components/dashboard/production-module";
import { QuickActions } from "@/components/dashboard/quick-actions";
import { SpaceSection } from "@/components/dashboard/space-section";
import { Skeleton } from "@/components/ui/skeleton";
import { VideoParadoAviso } from "@/components/video/video-parado-aviso";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { saudacao } from "@/lib/saudacao";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_app/")({
  // Links antigos de criação (?radar= / ?brief=&kind= / ?channel=, das ideias
  // do Radar e dos concorrentes) seguem para /criar com os mesmos parâmetros.
  validateSearch: validateCreateSearch,
  beforeLoad: ({ search }) => {
    if (Object.keys(search).length) throw redirect({ to: "/criar", search, replace: true });
  },
  component: HomePage,
});

// ---------------------------------------------------------------------------
// Início = painel numa tela, em cards. Cabeçalho (saudação + Criar conteúdo, que
// abre a escolha do que criar) → primeiros passos (checklist do DS, até
// terminar) → Produção (gasto de hoje, do mês e por conteúdo, 19/11/2026) ao
// lado de Custos, em 2:1 → Fila e ideias (a fila da produção em cima das ideias
// de hoje) ao lado de Espaço. Os números das redes saíram do Início (23/11/2026):
// vivem no Desempenho.
// Nada abre ou fecha no lugar: cada card leva à sua página.
// ---------------------------------------------------------------------------

function HomePage() {
  const { isAdmin, isLoading: adminLoading } = useIsAdmin();
  // enquanto o papel carrega a grade já nasce em duas colunas (sem salto)
  const twoCols = isAdmin || adminLoading;
  const today = new Date().toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const row = cn(
    "grid grid-cols-[minmax(0,1fr)] gap-4",
    twoCols && "lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]",
  );
  return (
    <div className="mx-auto max-w-6xl space-y-6" data-testid="inicio">
      <Reveal index={0}>
        <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
          <div>
            <p className="via-eyebrow first-letter:uppercase">{today}</p>
            <h1 className="mt-1 text-3xl font-medium tracking-[-0.025em] text-[var(--via-text-primary)]">
              {saudacao()}
            </h1>
          </div>
          <QuickActions />
        </header>
      </Reveal>
      <VideoParadoAviso />
      <FirstSteps revealIndex={1} />
      {/* blocos de baixo montam ao chegar perto da tela (L5): custos, créditos,
          ideias, fila e espaço faziam ~15 pedidos antes de a pessoa rolar */}
      <MontarQuandoVisivel alturaMin="15rem">
        <Reveal index={0}>
          <div className={row}>
            <CustosDaProducaoModule />
            {isAdmin ? (
              <CreditsSection />
            ) : adminLoading ? (
              <Skeleton className="hidden h-60 rounded-[var(--via-radius-lg)] lg:block" />
            ) : null}
          </div>
        </Reveal>
      </MontarQuandoVisivel>
      <MontarQuandoVisivel alturaMin="20rem">
        <Reveal index={0}>
          <div className={row}>
            <IdeasPanel topo={<ProductionModule embutido />} />
            {isAdmin ? (
              <SpaceSection />
            ) : adminLoading ? (
              <Skeleton className="hidden h-60 rounded-[var(--via-radius-lg)] lg:block" />
            ) : null}
          </div>
        </Reveal>
      </MontarQuandoVisivel>
    </div>
  );
}
