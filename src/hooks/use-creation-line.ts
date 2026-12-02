import { useEffect, useState } from "react";

import { CREATION_LINES, LIVE_LINE_MS, creationLineAt } from "@/lib/autopilot-live";

/**
 * Frase do que está sendo feito na criação de uma peça, para a espera não ficar
 * muda. Troca a cada LIVE_LINE_MS, recomeça quando o status muda e para na
 * última frase da etapa. `null` (status sem frase, ou status nulo) não mostra nada.
 */
export function useCreationLine(status: string | null): string | null {
  const [tick, setTick] = useState<{ status: string | null; index: number }>({
    status,
    index: 0,
  });
  const total = status ? (CREATION_LINES[status]?.length ?? 0) : 0;

  useEffect(() => {
    if (!status || total < 2) return;
    const timer = window.setInterval(() => {
      setTick((current) => {
        const index = current.status === status ? current.index : 0;
        // na última frase fica nela: repetir pareceria voltar atrás
        if (index >= total - 1) return current.status === status ? current : { status, index };
        return { status, index: index + 1 };
      });
    }, LIVE_LINE_MS);
    return () => window.clearInterval(timer);
  }, [status, total]);

  if (!status) return null;
  return creationLineAt(status, tick.status === status ? tick.index : 0);
}
