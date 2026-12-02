import { useEffect, useSyncExternalStore } from "react";

import { ouvirEstadoDoRealtime, realtimeConectado } from "@/lib/realtime-central";
import { definirFonte, haTrabalho, ouvirTrabalho } from "@/lib/trabalho-ativo";

/** Há trabalho em andamento (o app escuta ao vivo)? */
export function useTrabalhoAtivo(): boolean {
  return useSyncExternalStore(ouvirTrabalho, haTrabalho, () => false);
}

/** O canal único do Realtime está conectado? */
export function useRealtimeConectado(): boolean {
  return useSyncExternalStore(ouvirEstadoDoRealtime, realtimeConectado, () => false);
}

/**
 * Uma tela declara que o que ela mostra está andando (ex.: lista de vídeos com
 * vídeo em produção, modelo sendo lido). Desmontou: a fonte desliga.
 */
export function useDeclararTrabalho(chave: string, ativo: boolean): void {
  useEffect(() => {
    definirFonte(chave, ativo);
  }, [chave, ativo]);
  useEffect(() => () => definirFonte(chave, false), [chave]);
}
