import { useEffect, useRef, useState } from "react";

import { AutopilotProgress } from "@/components/onboarding/autopilot-progress";
import { AutopilotReview } from "@/components/onboarding/autopilot-review";
import { SuccessBurst } from "@/components/ui/feedback";
import type { AutopilotState } from "@/hooks/use-brand-autopilot";

// ---------------------------------------------------------------------------
// Passo 5 · Marca pronta — progresso enquanto a leitura roda; revisão compacta
// quando termina. Falhou: o próprio progresso oferece "Tentar de novo" e
// "Configurar manualmente".
// ---------------------------------------------------------------------------

export interface StepBrandReadyProps {
  state: AutopilotState | null;
  callError: string | null;
  retrying: boolean;
  onRetry: () => void;
}

export function StepBrandReady({ state, callError, retrying, onRetry }: StepBrandReadyProps) {
  const status = state?.status ?? null;
  const previous = useRef(status);
  const [celebrating, setCelebrating] = useState(false);
  useEffect(() => {
    const was = previous.current;
    previous.current = status;
    if (was !== "running" || status !== "done") return;
    setCelebrating(true);
    const timer = window.setTimeout(() => setCelebrating(false), 1600);
    return () => window.clearTimeout(timer);
  }, [status]);

  if (!state || state.status === "idle") {
    return (
      <p className="text-sm text-[var(--via-text-muted)]">
        A leitura ainda não começou. Volte a Sua marca e clique em “Ler minha marca”.
      </p>
    );
  }

  if (state.status === "done") {
    // a leitura terminou com esta tela aberta: o efeito de conclusão aparece
    // por um instante antes do resumo
    if (celebrating) {
      return <SuccessBurst title="Marca pronta" detail="Agora confira o resumo e confirme." />;
    }
    return <AutopilotReview state={state} onStart={() => undefined} compact />;
  }

  return (
    <AutopilotProgress state={state} callError={callError} retrying={retrying} onRetry={onRetry} />
  );
}
