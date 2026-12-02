import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { ouvirChaveRecusada } from "@/lib/chave-recusada";
import { ouvirEstadoDoRealtime, realtimeConectado } from "@/lib/realtime-central";
import { esquecerRetrato } from "@/hooks/use-app-settings";
import { chavesRecusadasKeys } from "@/queries/chaves-recusadas";
import { conectorClaudeKeys } from "@/queries/conector-claude";
import { desempenhoKeys, perfilLinkedinPrecisaConferir } from "@/queries/desempenho";

/**
 * Chaves de tudo que diz "está conectado ou não". Conectar acontece muitas
 * vezes FORA desta aba (o Claude, o Zernio, o console de um provedor): ao
 * voltar, a tela tem de mostrar o estado de agora, não o de antes.
 */
export const CONNECTION_QUERY_KEYS: readonly (readonly string[])[] = [
  ["secrets", "status"],
  // chave de IA salva que o provedor recusou (venceu ou não vale): "Chave expirada" no lugar de "Conectado"
  chavesRecusadasKeys.todas(),
  ["higgsfield"],
  ["mcp-tokens"],
  ["claude-conectado"],
  // a última autorização do Claude terminou? (POST /status: "não terminou" = outra conta aberta)
  conectorClaudeKeys.volta(),
  // passo 2 do Claude: o endereço liberado nos Sites permitidos (outro admin pode ter confirmado)
  ["app-settings", "claude_rede_liberada"],
  ["zernio-accounts"],
  ["provider-credits"],
  // a chave da HeyGen vale? (Vídeos, Apresentadores e Vozes leem daqui)
  ["heygen", "probe"],
  // o plano da ElevenLabs deixa clonar voz? muda quando a chave troca de conta
  ["eleven-clone-check"],
  // que caminhos de voz cada provedor libera (ElevenLabs, HeyGen): o construtor de voz lê daqui
  ["voices", "options"],
  // aviso de publicação do Zernio ligado ou não (modal do Zernio e Ajustes)
  ["app-settings", "zernio"],
  // formatos por conta: somem junto com a conta desconectada
  ["app-settings", "zernio_account_formats"],
  // perfil do LinkedIn inteiro no Desempenho: reconectar (permissão nova) ou mudar o plano muda
  // o que ele lê. Só o que ainda não serve é relido (perfilLinkedinPrecisaConferir)
  desempenhoKeys.perfilLinkedinTodos(),
  // modelos da cena na linha do tempo: cada um diz se a conta do provedor está conectada
  ["linha-modelos"],
  // o que cada cena de um vídeo pronto aceita (Corrigir/Refazer dependem do Replicate)
  ["scene-edit-options"],
  // os modelos do "Mudar um detalhe" na linha do tempo: cada um diz se o Replicate está conectado
  ["linha-correcao-opcoes"],
  // apresentadores e vozes ficam a sessão inteira em cache (L6): o que o Claude da
  // pessoa criou pelo conector (avatar_criar, voz_criar) ou outra aba aparece ao voltar
  ["avatars"],
  ["brand-voices"],
];

/** Listas relidas ao voltar à aba, além das conexões (só as montadas vão ao servidor). */
export const RETORNO_QUERY_KEYS: readonly (readonly string[])[] = [
  ["inbox"],
  ["pieces"],
  ["piece-stage-counts"],
  ["director-jobs"],
  ["jobs"],
];

/**
 * Relê tudo o que diz "está conectado ou não". Toda ação de conexão (salvar ou
 * desconectar chave, conectar ou tirar conta, autorizar ou revogar o Claude)
 * chama isto ao terminar: contador "X de N prontas", selos e botões leem dessas
 * consultas, então nenhum fica com o estado de antes.
 */
export function invalidateConnectionQueries(queryClient: QueryClient): void {
  const perfil = desempenhoKeys.perfilLinkedinTodos().join("/");
  for (const queryKey of CONNECTION_QUERY_KEYS) {
    void queryClient.invalidateQueries(
      queryKey.join("/") === perfil
        ? { queryKey: [...queryKey], predicate: perfilLinkedinPrecisaConferir }
        : { queryKey: [...queryKey] },
    );
  }
}

/** Intervalo mínimo entre duas releituras, para foco e visibilidade não dobrarem a chamada. */
export const CONNECTION_REFRESH_MIN_MS = 3000;

/** Decide se já passou tempo bastante desde a última releitura (puro, testável). */
export function shouldRefreshConnections(lastAt: number, now: number): boolean {
  return now - lastAt >= CONNECTION_REFRESH_MIN_MS;
}

/**
 * Regra do produto (Samuel, 12/11/2026): depois de uma ação, a tela devolve o
 * estado atual; nunca fica parada no antigo. As consultas de conexão têm
 * `staleTime` de até um minuto, então o foco da janela sozinho não as relia:
 * a pessoa conectava em outra aba, voltava e continuava vendo "Conecte…".
 * Montado uma vez na área logada: relê as conexões sempre que a aba volta a
 * ficar visível ou a janela recebe foco.
 */
export function useConnectionRefresh() {
  const queryClient = useQueryClient();
  useEffect(() => {
    let lastAt = 0;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (!shouldRefreshConnections(lastAt, now)) return;
      lastAt = now;
      esquecerRetrato();
      invalidateConnectionQueries(queryClient);
      // o que pode ter nascido fora da aba (carrossel do Claude, vídeo pelo
      // conector, automação): o sino e as listas montadas, não as ~23 consultas da
      // tela (L4). O sino com algo andando liga o Realtime.
      for (const queryKey of RETORNO_QUERY_KEYS) {
        void queryClient.invalidateQueries({ queryKey: [...queryKey] });
      }
    };
    // canal do Realtime (re)conectado: o que mudou na troca de canal não chegou
    // como evento; o sino e as listas montadas relêem uma vez (L4)
    let estavaConectado = realtimeConectado();
    const pararCanal = ouvirEstadoDoRealtime(() => {
      const agora = realtimeConectado();
      if (agora && !estavaConectado) {
        for (const queryKey of RETORNO_QUERY_KEYS) {
          void queryClient.invalidateQueries({ queryKey: [...queryKey] });
        }
      }
      estavaConectado = agora;
    });
    // uma chave de IA recusada apareceu na tela (erro de geração, toast): Ajustes,
    // o seletor de IA e a contagem de integrações relêem o carimbo sem recarregar
    const pararRecusa = ouvirChaveRecusada(() => {
      void queryClient.invalidateQueries({ queryKey: [...chavesRecusadasKeys.todas()] });
    });
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      pararCanal();
      pararRecusa();
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [queryClient]);
}
