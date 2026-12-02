import js from "@eslint/js";
import eslintPluginPrettier from "eslint-plugin-prettier/recommended";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

import { FITNESS_EXCECOES } from "./fitness-excecoes.js";

export default tseslint.config(
  {
    // O lint cuida do app (src, e2e, scripts). Ficam de fora:
    // - saídas de build e pastas de ferramenta;
    // - .claude: cópias de trabalho de outras sessões (o repositório inteiro, repetido);
    // - supabase/functions: código Deno, com estilo próprio, conferido por `deno check`/`deno test`;
    // - worker e render-worker: serviços à parte, com dependências próprias;
    // - arquivos que o Lovable gera e regrava no formato dele.
    ignores: [
      "dist",
      ".output",
      ".vinxi",
      ".wrangler",
      ".tanstack",
      ".lovable",
      ".claude",
      "supabase/functions",
      "worker",
      "render-worker",
      "src/integrations/supabase/types.ts",
      "src/integrations/supabase/client.ts",
      "src/integrations/supabase/client.server.ts",
      "src/integrations/supabase/auth-attacher.ts",
      "src/integrations/supabase/auth-middleware.ts",
      "src/integrations/supabase/cron-auth.ts",
      "src/integrations/supabase/previewAuthStorage.ts",
      "src/routeTree.gen.ts",
    ],
  },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "server-only",
              message:
                "TanStack Start does not use the Next.js `server-only` package. Rename the module to `*.server.ts` or mark it with `@tanstack/react-start/server-only`.",
            },
          ],
        },
      ],
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-unused-vars": "off",
    },
  },
  ...fitnessFunctions(),
  eslintPluginPrettier,
);

// ---------------------------------------------------------------------------
// Fitness functions da camada de dados (L6, 21/11/2026, docs/camada-de-dados.md).
// Regras automáticas que impedem a lentidão de voltar. Cada uma protege uma coisa:
// - clienteNaTela: componente e rota não falam com o banco (toda leitura passa
//   por hook/consulta, onde dá para juntar pedidos e guardar em cache);
// - chaveLiteral: chave de cache só nas fábricas de src/queries (a mesma tabela
//   não vira chaves diferentes, que são pedidos diferentes);
// - intervaloFixo: nada de releitura automática com número fixo (só função que
//   devolve false sem trabalho em andamento);
// - canalProprio: escuta ao vivo só pelo canal único (lib/realtime-central.ts).
// As exceções de hoje ficam listadas em ./fitness-excecoes.js, com o motivo; a
// lista só pode diminuir. Arquivo novo já nasce dentro das regras.
// ---------------------------------------------------------------------------
function fitnessFunctions() {
  const seletores = {
    chaveLiteral: {
      selector:
        "Property[key.name='queryKey'] > :matches(ArrayExpression, TSAsExpression > ArrayExpression, ConditionalExpression > ArrayExpression), CallExpression[callee.property.name=/^(setQueryData|getQueryData|setQueriesData)$/] > ArrayExpression:first-child",
      message:
        "Fitness function: chave de cache literal. Use uma fábrica de src/queries (a mesma tabela não pode virar chaves diferentes).",
    },
    intervaloFixo: {
      selector:
        "Property[key.name='refetchInterval'] > :matches(Literal[raw=/^[0-9]/], BinaryExpression)",
      message:
        "Fitness function: refetchInterval com número fixo. Use uma função que devolve false sem trabalho em andamento (lib/trabalho-ativo.ts).",
    },
    canalProprio: {
      selector: "CallExpression[callee.property.name='channel']",
      message:
        "Fitness function: canal próprio do Realtime. Use ouvirTabela (lib/realtime-central.ts), que só escuta com trabalho em andamento.",
    },
  };
  const clienteNaTela = {
    name: "@/integrations/supabase/client",
    message:
      "Fitness function: componente e rota não falam com o banco. Leia por um hook ou por src/queries.",
  };
  const serverOnly = {
    name: "server-only",
    message:
      "TanStack Start does not use the Next.js `server-only` package. Rename the module to `*.server.ts` or mark it with `@tanstack/react-start/server-only`.",
  };
  const ehTela = (f) => /^src\/(components|routes)\//.test(f);
  const regrasPara = (arquivo, livres) => {
    const sintaxe = Object.entries(seletores)
      .filter(([nome]) => !livres.has(nome))
      .map(([, regra]) => regra);
    const paths =
      ehTela(arquivo) && !livres.has("clienteNaTela") ? [serverOnly, clienteNaTela] : [serverOnly];
    return {
      "no-restricted-syntax": sintaxe.length ? ["error", ...sintaxe] : "off",
      "no-restricted-imports": ["error", { paths }],
    };
  };
  const base = [
    {
      files: ["src/**/*.{ts,tsx}"],
      ignores: ["src/queries/**", "src/lib/realtime-central.ts", "**/*.test.{ts,tsx}"],
      rules: regrasPara("src/x.ts", new Set()),
    },
    {
      files: ["src/components/**/*.{ts,tsx}", "src/routes/**/*.{ts,tsx}"],
      ignores: ["**/*.test.{ts,tsx}"],
      rules: regrasPara("src/components/x.tsx", new Set()),
    },
  ];
  const porArquivo = new Map();
  for (const [regra, lista] of Object.entries(FITNESS_EXCECOES)) {
    for (const { arquivo } of lista) {
      if (!porArquivo.has(arquivo)) porArquivo.set(arquivo, new Set());
      porArquivo.get(arquivo).add(regra);
    }
  }
  const excecoes = [...porArquivo].map(([arquivo, livres]) => ({
    files: [arquivo],
    rules: regrasPara(arquivo, livres),
  }));
  return [...base, ...excecoes];
}
