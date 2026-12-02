import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { supabase } from "@/integrations/supabase/client";
import { safeRedirectPath } from "@/lib/auth";
import { limparDadosDaConta } from "@/lib/limpar-conta";

/**
 * "Entrar com outra conta" (tela de autorizar o Claude, Lote 67): sai desta conta,
 * limpa o que as telas leram e volta ao login com a mesma tela como destino. O
 * destino passa por safeRedirectPath: só caminho interno.
 */
export function useEntrarComOutraConta() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [saindo, setSaindo] = useState(false);
  const entrar = async () => {
    setSaindo(true);
    const destino = safeRedirectPath(window.location.pathname + window.location.search);
    try {
      await supabase.auth.signOut();
    } finally {
      limparDadosDaConta(queryClient);
      await navigate({ to: "/login", search: destino === "/" ? {} : { redirect: destino } });
    }
  };
  return { entrar, saindo };
}
