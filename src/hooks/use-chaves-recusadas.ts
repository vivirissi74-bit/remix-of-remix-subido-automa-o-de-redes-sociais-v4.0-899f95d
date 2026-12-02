import { useQuery } from "@tanstack/react-query";

import { chavesRecusadasOpcoes } from "@/queries/chaves-recusadas";
import { provedorDoSegredo, type Carimbo } from "../../supabase/functions/_shared/chave-recusada";

/**
 * A chave salva de um provedor de IA foi recusada por ele (venceu ou não vale)?
 * `carimboDe("OPENAI_API_KEY")` devolve o carimbo, ou null quando a chave não foi
 * recusada, o segredo não é de IA ou a leitura ainda não chegou (nada de "Chave
 * expirada" por engano enquanto lê). Onde a tela diria "Conectado", diz o estado real.
 */
export function useChavesRecusadas(): {
  carimboDe: (segredo: string | null | undefined) => Carimbo | null;
  isLoading: boolean;
} {
  const consulta = useQuery(chavesRecusadasOpcoes());
  return {
    carimboDe: (segredo) => {
      const provedor = provedorDoSegredo(segredo);
      return provedor ? (consulta.data?.[provedor] ?? null) : null;
    },
    isLoading: consulta.isLoading,
  };
}
