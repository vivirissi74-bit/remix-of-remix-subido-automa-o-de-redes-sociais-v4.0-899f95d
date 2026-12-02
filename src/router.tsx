import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { TelaCarregando } from "@/components/tela-carregando";

export const getRouter = () => {
  // Padrões contra a lentidão (21/11/2026, docs/diagnostico-lentidao.md):
  // - staleTime 30 s: voltar a uma tela não relê o que acabou de ser lido. Toda
  //   mutação continua invalidando o que a tela lê (estado atual depois da ação).
  //   Voltar à janela não relê nada por padrão (abaixo); as conexões relêem sempre
  //   ao voltar, pelo useConnectionRefresh, e o trabalho que começa fora da aba
  //   (Claude, automação) chega pelo sino, que liga o Realtime (lib/trabalho-ativo).
  // - retry 1: com o servidor lento, 3 tentativas seguravam o esqueleto ~7 s.
  // Consulta que precisa de outro ritmo declara o seu (staleTime, refetchInterval).
  const queryClient = new QueryClient({
    defaultOptions: {
      // refetchOnWindowFocus false (L4): voltar à aba disparava ~23 consultas de uma
      // vez na máquina pequena do backend. O que muda fora da aba e precisa aparecer
      // ao voltar são as conexões (useConnectionRefresh relê CONNECTION_QUERY_KEYS);
      // trabalho em andamento segue pelo Realtime e pelas releituras de cada tela.
      queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // Troca de tela (lentidão L3): passar o mouse (ou o foco) num link já baixa o
    // pedaço de JS da tela e roda a guarda; ao clicar, a tela abre na hora. As
    // rotas não têm loader (os dados vêm do React Query). As guardas (beforeLoad)
    // rodam também no pré-carregamento, por isso usam o que já está em cache
    // (lib/guarda-do-app.ts) e não vão ao banco a cada passada de mouse.
    defaultPreload: "intent",
    defaultPreloadStaleTime: 30_000,
    // Ao clicar, a área do conteúdo troca já: passados 100 ms sem a tela pronta,
    // aparece o cabeçalho real dela com o conteúdo em skeleton (TelaCarregando), e
    // ele fica ao menos 300 ms para não piscar. A moldura não some.
    defaultPendingComponent: TelaCarregando,
    defaultPendingMs: 100,
    defaultPendingMinMs: 300,
  });

  return router;
};
