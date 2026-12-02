import { createFileRoute, redirect } from "@tanstack/react-router";

// O Contexto (acervo) saiu do app (decisão do Samuel, 23/11/2026: "o contexto tem que
// vir do prompt"). A rota fica só para quem tem o link salvo não cair numa página que
// não existe. Os dados continuam no banco.
export const Route = createFileRoute("/_app/contexto/$itemId")({
  beforeLoad: () => {
    throw redirect({ to: "/marca", replace: true });
  },
});
