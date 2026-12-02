import {
  createFileRoute,
  Outlet,
  redirect,
  useLocation,
  useNavigate,
} from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { sectionTitle } from "@/components/app-nav";
import { AppSidebar } from "@/components/app-sidebar";
import { AssistantLauncher } from "@/components/assistant/assistant-launcher";
import { IntegrationModalHost } from "@/components/integration-grid";
import { InboxBell } from "@/components/notifications/inbox-bell";
import { PrimeiroUsoNasTelas } from "@/components/primeiro-uso-dialog";
import { TaskWatcher } from "@/components/task-watcher";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { appLiberado, lerOnboardingPeloCache } from "@/hooks/use-onboarding";
import { useConnectionRefresh } from "@/hooks/use-connection-refresh";
import { useCarregarCotacao } from "@/hooks/use-cotacao";
import { useDepoisDeAbrir } from "@/hooks/use-depois-de-abrir";
import { usePrecarregarTelas } from "@/hooks/use-precarregar-telas";
import { useBatimentoDoMotor } from "@/hooks/use-rotinas";
import { useSession } from "@/hooks/use-session";
import { conferirContaDoNavegador, limparDadosDaConta } from "@/lib/limpar-conta";
import {
  fetchIsAdmin,
  INSTANCIA_PREPARADA,
  requireSession,
  skipsOnboardingGuard,
} from "@/lib/auth";
import { esquecerRetrato } from "@/hooks/use-app-settings";
import {
  adminConfirmado,
  contaLiberada,
  liberacaoVencida,
  liberarConta,
  revalidarLiberacao,
} from "@/lib/guarda-do-app";

export const Route = createFileRoute("/_app")({
  // A sessão mora no navegador (localStorage): no servidor ela nunca existe, e o
  // guard mandava todo mundo para o login no primeiro quadro, até a página
  // carregar e voltar para a tela certa. O servidor manda o esqueleto da área
  // logada e o navegador confere a sessão antes de desenhar qualquer tela.
  ssr: false,
  pendingComponent: AppPending,
  beforeLoad: async ({ location, context }) => {
    const session = await requireSession(location.href);
    // antes de qualquer tela ler o localStorage: outra conta que entrou depois de a
    // aba fechar sem "Sair" não herda a criação em andamento da anterior
    conferirContaDoNavegador(session.user.id);

    // Conta liberada há pouco: a troca de tela não espera o banco (lentidão L3).
    if (contaLiberada(session.user.id)) return { session };
    // Liberada nesta aba e o prazo venceu: a troca segue na hora e o onboarding é
    // relido em segundo plano. Se o mínimo deixou de existir (recomeçar em outra
    // aba), a próxima troca confere de novo e leva ao onboarding.
    if (liberacaoVencida(session.user.id)) {
      void revalidarLiberacao(session.user.id, async () => {
        // releitura de verdade (prazo vencido): não serve o que está em cache
        const onboarding = await lerOnboardingPeloCache(context.queryClient, 0);
        return {
          unknown: Boolean(onboarding.unknown),
          liberada: appLiberado(onboarding),
        };
      });
      return { session };
    }

    // Guard do onboarding: só o admin da instância é levado ao wizard, e só
    // enquanto a configuração mínima (voz + bandeira + guardrails + contexto)
    // não existe. Com mínimo viável, o app libera e o dashboard mostra o
    // banner de retomada. Usuário comum nunca é redirecionado.
    // As duas leituras vão em paralelo para não somar latência na navegação.
    // Pelas mesmas chaves que o menu e o Início leem (L5): papel e onboarding saem
    // uma vez na abertura, e as telas reaproveitam (user_roles 2 → 1).
    const [isAdmin, onboarding] = await Promise.all([
      // só o "é admin" vai para o cache: falha de rede na leitura dos papéis não
      // pode guardar um "não é admin" (guarda-do-app.ts)
      adminConfirmado(context.queryClient, session.user.id, fetchIsAdmin),
      lerOnboardingPeloCache(context.queryClient),
    ]);
    // `onboarding.unknown` = a leitura falhou: fail-open explícito, o app abre.
    // Redirecionar aqui jogaria um admin com instância JÁ configurada de volta
    // ao wizard por causa de uma falha transitória de rede.
    // `/autorizar-claude` fica de fora: o passo Conexões do onboarding oferece
    // "Conectar ao Claude", e o Claude abre essa tela ANTES de a marca existir.
    // Mandar o admin de volta ao onboarding fazia a autorização nunca aparecer.
    // A tela segue exigindo sessão (acima) e administrador (nela e no servidor).
    const skipsOnboarding = skipsOnboardingGuard(location.pathname);
    const precisaDoOnboarding = (o: typeof onboarding) =>
      isAdmin && !skipsOnboarding && !o.unknown && !appLiberado(o);
    // antes de mandar ao onboarding, confere no banco: o cache pode ser de antes
    // de o onboarding ser concluído fora desta aba, e o /onboarding lê direto
    // (sem isso as duas rotas se mandavam uma para a outra)
    if (
      precisaDoOnboarding(onboarding) &&
      precisaDoOnboarding(await lerOnboardingPeloCache(context.queryClient, 0))
    ) {
      throw redirect({ to: "/onboarding" });
    }
    // Libera só com o onboarding lido e com o mínimo: aí o guarda nunca redireciona,
    // seja quem for, e não depende do papel lido. Leitura falha não libera.
    if (!onboarding.unknown && appLiberado(onboarding)) {
      liberarConta(session.user.id);
    }

    return { session };
  },
  component: AppLayout,
});

function AppLayout() {
  // voltou de outra aba (Claude, Zernio, console de provedor): relê as conexões
  useConnectionRefresh();
  const { session, isLoading } = useSession();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();

  // Reforço client-side do guard: sessão expirada/logout em outra aba → /login.
  // A sessão acabou sem passar pelo "Sair" (expirou, saiu em outra aba): a mesma
  // limpeza, para a próxima pessoa nesta aba não herdar conversa nem dados lidos.
  useEffect(() => {
    if (!isLoading && !session) {
      limparDadosDaConta(queryClient);
      navigate({ to: "/login" });
    }
  }, [session, isLoading, navigate, queryClient]);

  // A conta mudou sem passar por "sem sessão" (link de convite ou de recuperação
  // de outra pessoa aberto neste navegador): a mesma limpeza do "Sair", para a
  // conta nova não herdar a conversa nem o que as telas da anterior tinham lido.
  const userId = session?.user.id ?? null;
  // o dólar do dia (PTAX) para toda linha de custo mostrar em real
  // e só depois de a primeira tela abrir (L5): é para as linhas de custo
  const telaAberta = useDepoisDeAbrir();
  useCarregarCotacao(Boolean(userId) && telaAberta);
  const contaAnterior = useRef<string | null>(null);
  useEffect(() => {
    if (!userId) return;
    if (contaAnterior.current && contaAnterior.current !== userId) {
      limparDadosDaConta(queryClient);
    }
    contaAnterior.current = userId;
  }, [userId, queryClient]);

  // Com o app aberto e trabalho em andamento, o app aciona o motor de vídeo: vale
  // para todo usuário e não depende de nenhuma rotina agendada na instância.
  useBatimentoDoMotor(Boolean(session));
  // o retrato de app_settings da abertura (use-app-settings) deixa de valer
  // depois de qualquer ação concluída; e o preparo que mudou a instância em
  // segundo plano faz as telas relerem (L5)
  useEffect(() => {
    const pararMutacoes = queryClient.getMutationCache().subscribe((evento) => {
      if (evento.type === "updated" && evento.mutation.state.status === "success") {
        esquecerRetrato();
      }
    });
    const preparada = () => {
      esquecerRetrato();
      void queryClient.invalidateQueries();
    };
    window.addEventListener(INSTANCIA_PREPARADA, preparada);
    return () => {
      pararMutacoes();
      window.removeEventListener(INSTANCIA_PREPARADA, preparada);
    };
  }, [queryClient]);
  // com o navegador ocioso, baixa as telas do menu: a troca não espera a rede (L3)
  usePrecarregarTelas(userId);

  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset className="via-app-bg min-w-0">
        {/* Sem barra de topo no desktop: o cabeçalho da tela é o topo. A altura
            vem de `--via-app-header` (tokens.css), a MESMA que os painéis grudados
            usam; no desktop ela vale 0. */}
        <header className="sticky top-0 z-20 flex h-[var(--via-app-header)] shrink-0 items-center gap-2 border-b border-sidebar-border bg-sidebar px-4 md:hidden">
          <SidebarTrigger />
          <Separator orientation="vertical" className="h-4" />
          {/* o logo já está na lateral: aqui vai onde o usuário está */}
          <span className="text-sm font-medium tracking-[-0.01em] text-[var(--via-text-primary)]">
            {sectionTitle(pathname, search as Record<string, unknown>)}
          </span>
          <div className="ml-auto">
            <InboxBell />
          </div>
        </header>
        <main className="min-w-0 flex-1 overflow-x-clip">
          {/* pb-28: o fim da página passa por cima do botão do assistente (56px + 24px) */}
          <div className="mx-auto w-full min-w-0 max-w-6xl px-4 pt-6 pb-28 sm:px-6 sm:pt-8 md:px-10 md:pt-10">
            <Outlet />
          </div>
        </main>
        <AssistantLauncher />
        <IntegrationModalHost />
        <TaskWatcher />
        {/* vídeo de primeiro uso: só admin, uma vez, no Criar e em Vídeos */}
        <PrimeiroUsoNasTelas />
      </SidebarInset>
    </SidebarProvider>
  );
}

/** Esqueleto da área logada enquanto o navegador confere a sessão. */
function AppPending() {
  return (
    <div className="flex min-h-svh w-full" aria-busy="true">
      <div className="hidden w-[16.5rem] shrink-0 flex-col gap-3 border-r border-sidebar-border bg-sidebar px-6 py-5 md:flex">
        <Skeleton className="h-6 w-28" />
        <Skeleton className="mb-4 h-3 w-36" />
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} className="h-8 w-full" />
        ))}
      </div>
      <div className="via-app-bg min-w-0 flex-1">
        <div className="mx-auto w-full max-w-6xl space-y-4 px-4 pt-6 sm:px-6 sm:pt-8 md:px-10 md:pt-10">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-9 w-72 max-w-full" />
          <p className="flex items-center gap-2 text-sm text-[var(--via-text-muted)]" role="status">
            <Spinner />
            Abrindo…
          </p>
          <div className="grid gap-4 pt-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-40 w-full" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
