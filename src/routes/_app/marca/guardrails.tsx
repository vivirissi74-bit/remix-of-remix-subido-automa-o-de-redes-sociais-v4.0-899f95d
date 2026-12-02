import { createFileRoute, redirect } from "@tanstack/react-router";

// App neutro (F4 de docs/plano-multicontas.md, 22/11/2026): a área saiu da tela. A rota
// fica só para quem tem o link salvo não cair numa página que não existe. Os dados
// continuam no banco.
export const Route = createFileRoute("/_app/marca/guardrails")({
  beforeLoad: () => {
    throw redirect({ to: "/marca", replace: true });
  },
});
