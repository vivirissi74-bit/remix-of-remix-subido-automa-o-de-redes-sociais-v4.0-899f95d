import { createFileRoute, redirect } from "@tanstack/react-router";

// F5 de docs/plano-multicontas.md (22/11/2026): Canais virou Contas. Os formatos que
// cada conta publica ficam em Contas e são o padrão do Criar. A rota fica só para
// quem tem o link salvo não cair numa página que não existe.
export const Route = createFileRoute("/_app/marca/canais")({
  beforeLoad: () => {
    throw redirect({ to: "/contas", replace: true });
  },
});
