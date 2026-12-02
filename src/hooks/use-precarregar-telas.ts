import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

import { NAV_ITEMS } from "@/components/app-nav";
import { contaLiberada } from "@/lib/guarda-do-app";

/**
 * Pré-carga das telas do menu (lentidão L3, 21/11/2026): depois que a área logada
 * abre, com o navegador ocioso, baixa o pedaço de JS de cada tela do menu
 * principal. Assim a troca não espera a hospedagem (0,4–1,0 s por arquivo) na hora
 * do clique. Só baixa código e roda as guardas; não lê dado de tela nem grava
 * nada. Roda só com a conta liberada (guarda em cache): sem isso, cada pré-carga
 * leria papel e onboarding no banco. Ajustes (só admin) fica de fora: o passar do
 * mouse cuida. `preloadRoute` não lança: erro vai para o console.
 */
export const TELAS_DO_MENU: readonly string[] = NAV_ITEMS.map((item) => item.to);

export function usePrecarregarTelas(userId: string | null) {
  const router = useRouter();
  useEffect(() => {
    if (!userId || typeof window === "undefined" || !contaLiberada(userId)) return;
    let cancelado = false;
    const precarregar = async () => {
      // uma por vez: não disputa a rede com a tela que a pessoa está vendo
      for (const to of TELAS_DO_MENU) {
        if (cancelado) return;
        await router.preloadRoute({ to });
      }
    };
    const ocioso = window.requestIdleCallback ?? ((fn: () => void) => window.setTimeout(fn, 1500));
    const cancelarOcioso = window.cancelIdleCallback ?? ((id: number) => window.clearTimeout(id));
    const id = ocioso(() => void precarregar(), { timeout: 4000 });
    return () => {
      cancelado = true;
      cancelarOcioso(id);
    };
  }, [userId, router]);
}
