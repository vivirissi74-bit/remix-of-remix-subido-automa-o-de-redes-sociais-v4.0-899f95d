import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useClaudeConnected } from "@/components/ai-role-grid";
import { esquecerRetrato, useAppSetting } from "@/hooks/use-app-settings";
import { useEnderecoDoConector } from "@/hooks/use-mcp-tokens";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import {
  etapaDoClaude,
  REDE_LIBERADA_KEY,
  redeLiberadaPara,
  type RedeLiberada,
} from "@/lib/conexao-do-claude";
import { dominioDe } from "@/lib/help";

// O passo 2 da conexão do Claude: o endereço da instância liberado nos Sites
// permitidos da conta do Claude (regras em lib/conexao-do-claude.ts).

/** A mesma chave que useAppSetting usa: invalidar relê a confirmação em toda tela. */
const CHAVE_DA_REDE = ["app-settings", REDE_LIBERADA_KEY] as const;

/** O endereço a liberar e se ele já foi confirmado (null = ainda lendo). */
export function useRedeDoClaude() {
  const { endereco, conferindo } = useEnderecoDoConector();
  const dominio = dominioDe(endereco);
  const salvo = useAppSetting<RedeLiberada>(REDE_LIBERADA_KEY);
  // sem endereço (instância sem a referência do projeto) não há o que liberar: o
  // cartão já avisa que o conector não tem endereço, e o passo 2 não trava a tela
  const liberada =
    conferindo || salvo.isLoading ? null : dominio ? redeLiberadaPara(salvo.data, dominio) : true;
  return { dominio, liberada, conferindo };
}

/** Os 2 passos juntos: conectar e liberar o endereço. */
export function useConexaoDoClaude() {
  const conectado = useClaudeConnected();
  const { dominio, liberada } = useRedeDoClaude();
  return { conectado, liberada, dominio, etapa: etapaDoClaude(conectado, liberada) };
}

/** "Já adicionei o endereço": só admin grava (RLS de app_settings). */
export function useConfirmarRedeDoClaude() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (dominio: string): Promise<void> => {
      const value: RedeLiberada = { dominio, em: new Date().toISOString() };
      // upsert: a key não vem semeada (instância nova nasce sem a confirmação)
      const { data, error } = await supabase
        .from("app_settings")
        .upsert({ key: REDE_LIBERADA_KEY, value: value as unknown as Json }, { onConflict: "key" })
        .select("key");
      if (error) throw new Error(error.message);
      if (!data?.length) throw new Error("Só um administrador pode confirmar.");
    },
    onSuccess: () => {
      esquecerRetrato();
      return queryClient.invalidateQueries({ queryKey: CHAVE_DA_REDE });
    },
  });
}
