// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// Pedaços do navegador (lentidão L3, 21/11/2026, docs/diagnostico-lentidao.md): a
// hospedagem do Lovable leva 0,4–1,0 s para começar a responder CADA arquivo JS,
// até um de 165 bytes, e o build saía em 262 arquivos (127 com menos de 2 KB): o
// login sozinho pedia 51 e cada tela dezenas. Aqui os módulos são agrupados em
// poucos pedaços maiores. Vale só para o navegador (client); o SSR e o servidor
// (nitro) seguem como o preset monta.
const GRUPOS_DO_NAVEGADOR = {
  groups: [
    // gráficos num pedaço próprio: sem isto o automático os junta à área que os usa
    // (analytics), e um ícone dela importado na Biblioteca puxava 350 KB de gráfico
    {
      name: "graficos",
      test: /node_modules[\\/](recharts|victory-vendor|d3-[^\\/]+|decimal\.js-light)[\\/]/,
      priority: 4,
    },
    // As bibliotecas (react, router, query, radix, lucide, supabase) num pedaço só.
    // Como cada grupo leva junto o que seus módulos importam, este pedaço sai junto
    // com a entrada (index-*.js, ~1 MB, ~330 KB gzip): é o que o login já baixava,
    // antes em 51 arquivos.
    // As pesadas de uma tela só (gráficos, zip) ficam de fora: o automático as
    // deixa no pedaço da tela que usa, e o login não as baixa.
    {
      name: "vendor",
      test: (id: string) =>
        /node_modules[\\/]/.test(id) &&
        !/node_modules[\\/](recharts|d3-[^\\/]+|victory-vendor|decimal\.js-light|jszip)[\\/]/.test(
          id,
        ),
      // acima dos gráficos: cada grupo leva junto as dependências dos seus módulos,
      // e o React precisa ficar aqui, não no pedaço dos gráficos
      priority: 5,
    },
    // o código comum do app: componentes de interface, hooks e utilitários
    {
      name: "base",
      test: /[\\/]src[\\/](components[\\/](ui|patterns)|hooks|lib|design-system|integrations)[\\/]/,
      priority: 2,
    },
    // um pedaço por área (criar, video, biblioteca, marca, settings…)
    {
      name: (id: string) => {
        const area = /[\\/]src[\\/]components[\\/]([^\\/]+)[\\/]/.exec(id)?.[1];
        // analytics fica no automático: um componente pequeno dela (network-cluster)
        // é usado no Criar e na fila, e o pedaço da área levava os gráficos junto
        // assistant fica no automático: o painel é carregado sob demanda (lazy) e,
        // agrupado com o botão, desceria junto com a moldura em toda tela
        return area && area !== "analytics" && area !== "assistant" ? `area-${area}` : null;
      },
      test: /[\\/]src[\\/]components[\\/](?!analytics[\\/]|assistant[\\/])[^\\/]+[\\/]/,
      priority: 1,
      minSize: 20 * 1024,
    },
  ],
};

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
    // Telas de acesso prontas no publish (lentidão L3): o HTML frio do Worker leva
    // ~2 s. Elas são `ssr: false` (sessão e "tem admin?" são decididos no
    // navegador), então o HTML pré-gerado é só a casca, sem dado de instância:
    // vale igual em todo remix.
    pages: [
      { path: "/login", prerender: { enabled: true } },
      { path: "/nova-senha", prerender: { enabled: true } },
      { path: "/conectado", prerender: { enabled: true } },
    ],
  },
  vite: {
    environments: {
      client: {
        build: { rolldownOptions: { output: { codeSplitting: GRUPOS_DO_NAVEGADOR } } },
      },
    },
  },
});
