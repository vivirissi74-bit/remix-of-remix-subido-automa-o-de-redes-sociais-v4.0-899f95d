import { useEffect } from "react";

import { isNewVersion, mainScriptOf } from "@/lib/new-version";
import { toast } from "@/lib/toast";

const CHECK_EVERY_MS = 3 * 60_000;

/**
 * Avisa uma vez, com o botão "Recarregar", quando o site publicado já tem uma
 * versão mais nova do que a carregada nesta aba. Confere a cada 3 minutos e
 * quando a aba volta a ficar visível. Em desenvolvimento não faz nada.
 */
export function useNewVersionNotice(): void {
  useEffect(() => {
    const loaded = mainScriptOf(
      Array.from(document.scripts)
        .map((script) => script.src)
        .join(" "),
    );
    if (!loaded) return;
    let warned = false;

    const check = async () => {
      if (warned || document.visibilityState !== "visible") return;
      try {
        const response = await fetch(`/login?versao=${Date.now()}`, { cache: "no-store" });
        if (!response.ok) return;
        if (!isNewVersion(loaded, mainScriptOf(await response.text()))) return;
        warned = true;
        toast("Saiu uma versão nova", {
          description: "Recarregue para ver as mudanças. O que você salvou continua salvo.",
          duration: Infinity,
          action: { label: "Recarregar", onClick: () => window.location.reload() },
        });
      } catch {
        // sem rede agora: tenta na próxima
      }
    };

    const timer = window.setInterval(check, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
}
