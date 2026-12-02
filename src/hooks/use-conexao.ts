import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type RefObject } from "react";

import { DEFAULT_PROVIDER } from "@/components/ai-role-grid";
import {
  useAppSetting,
  useSecretStatus,
  type AiProviderConfig,
  type AiProviders,
} from "@/hooks/use-app-settings";
import { useHiggsfieldStatus } from "@/hooks/use-higgsfield";
import { supabase } from "@/integrations/supabase/client";
import {
  estadoDaConexao,
  estadoDaConsulta,
  estadoDaIa,
  integracaoDoDriver,
  type EstadoDaConexao,
} from "@/lib/conexao";
import { INTEGRATION_BY_ID, type IntegrationId } from "@/lib/integrations";
import { subscribeConexaoConcluida } from "@/lib/integration-modal";

export type { EstadoDaConexao };

// ---------------------------------------------------------------------------
// Camada fina sobre as leituras que já existem (chaves salvas e status do
// Higgsfield), com a regra única de src/lib/conexao.ts. Toda trava de conexão
// lê daqui: leitura falhando é "sem verificação", nunca "faltando" nem "liberado".
// O conector do Claude, para as travas, vem de useEstadoDoClaude.
// ---------------------------------------------------------------------------

/**
 * Várias conexões de uma vez (vídeo: cenas, narração, montagem), com as duas
 * leituras pedidas uma vez só. `estadoDe` é puro por cima delas. `higgsfieldVia`
 * diz como o Higgsfield está conectado: pela chave da API (tem precedência no
 * servidor) ou pelo login antigo; null sem conexão, lendo ou sem o campo.
 *
 * O status do Higgsfield (uma chamada à edge) só é lido com `precisaHiggsfield`:
 * sem ele, `estadoDe("higgsfield")` fica "conferindo" e `higgsfieldVia` null.
 * Quem confere o Higgsfield passa true.
 */
export function useConexoes({ precisaHiggsfield = false }: { precisaHiggsfield?: boolean } = {}): {
  estadoDe: (id: IntegrationId) => EstadoDaConexao;
  higgsfieldVia: "key" | "login" | null;
} {
  const secrets = useSecretStatus();
  // sempre chamado (mesma ordem de hooks), mas só busca quando a tela confere o Higgsfield
  const higgsfield = useHiggsfieldStatus(precisaHiggsfield);

  const estadoDe = (id: IntegrationId): EstadoDaConexao => {
    if (id === "higgsfield") {
      return estadoDaConsulta({
        isLoading: higgsfield.isLoading,
        isError: higgsfield.isError,
        isFetching: higgsfield.isFetching,
        data: higgsfield.data?.connected,
      });
    }
    return estadoDaConexao({
      item: INTEGRATION_BY_ID[id],
      secrets: secrets.data,
      isLoading: secrets.isLoading,
      isError: secrets.isError,
      isFetching: secrets.isFetching,
    });
  };
  const via = higgsfield.isError ? undefined : higgsfield.data?.via;
  return {
    estadoDe,
    higgsfieldVia: higgsfield.data?.connected && (via === "key" || via === "login") ? via : null,
  };
}

export function useConexao(id: IntegrationId): EstadoDaConexao {
  return useConexoes({ precisaHiggsfield: id === "higgsfield" }).estadoDe(id);
}

/**
 * O conector do Claude (conector personalizado) está autorizado? Lê a mesma
 * consulta de useClaudeConnected (`["claude-conectado"]`, a RPC claude_conectado,
 * com a mesma função: as duas dividem o cache), mas na regra única: lendo é
 * conferindo; a RPC falhando é sem verificação (sem cair na leitura dos acessos,
 * que é só de admin e diria "desligado" por engano).
 */
export function useEstadoDoClaude(): EstadoDaConexao {
  const consulta = useQuery({
    queryKey: ["claude-conectado"],
    staleTime: 60_000,
    // igual à de useClaudeConnected (cache dividido): erro da RPC vira null
    queryFn: async (): Promise<boolean | null> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- função fora dos types gerados
      const { data, error } = await (supabase as any).rpc("claude_conectado");
      if (error) return null;
      return data === true;
    },
  });
  // a RPC respondeu com erro (null) e não está relendo: não deu para conferir
  if (consulta.data === null && !consulta.isFetching) return "sem_verificacao";
  return estadoDaConsulta({
    isLoading: consulta.isLoading,
    isError: consulta.isError,
    isFetching: consulta.isFetching,
    data: consulta.data ?? undefined,
  });
}

/**
 * A IA escolhida em Ajustes › IA para um papel depende de chave, e ela está
 * salva? `integracao` é a que guarda a chave (null = IA inclusa, sem chave);
 * `config` é a escolha (o padrão enquanto lê ou se a leitura falhar). A
 * exigência muda com a escolha, por isso não está em REQUISITOS. Leitura de
 * `ai_providers` falhando deixa `integracao` null de propósito: sem saber qual
 * provedor está escolhido, não há quem nomear na trava.
 */
export function useConexaoDaIa(role: "image" | "generator"): {
  integracao: IntegrationId | null;
  estado: EstadoDaConexao;
  config: AiProviderConfig;
} {
  const providers = useAppSetting<AiProviders>("ai_providers");
  const config = providers.data?.[role] ?? DEFAULT_PROVIDER;
  const integracao = integracaoDoDriver(config.driver);
  // sempre chamado, na mesma ordem: sem integração, lê a inclusa (sempre ligada)
  const estadoDaChave = useConexao(integracao ?? "lovable");
  return {
    integracao,
    config,
    estado: estadoDaIa({
      lendoEscolha: providers.isLoading,
      // falhou sem resposta anterior: não dá para saber qual IA está escolhida
      escolhaFalhou: providers.isError && providers.data === undefined,
      integracao,
      estadoDaChave,
    }),
  };
}

/**
 * Depois de conectar `id` no modal, põe o foco em `alvo` (o botão que voltou no
 * lugar da trava) assim que o modal fecha e o foco fica solto. Desiste em 5 s
 * ou se a pessoa já pôs o foco em outro lugar. Só foca: nunca dispara a ação.
 */
export function useFocoAoConectar(
  id: IntegrationId | null,
  alvo: RefObject<HTMLElement | null>,
): void {
  // estado, não ref: a chave costuma ficar ligada antes de o modal concluir
  const [esperando, setEsperando] = useState(false);
  useAoConectar(id ?? "lovable", () => {
    if (id) setEsperando(true);
  });
  useEffect(() => {
    if (!esperando) return;
    const inicio = Date.now();
    const timer = window.setInterval(() => {
      const botao = alvo.current;
      const ativo = document.activeElement;
      const focoSolto =
        !ativo || ativo === document.body || (botao ? ativo.contains(botao) : false);
      if (botao && focoSolto) botao.focus();
      if ((botao && focoSolto) || Date.now() - inicio > 5000) {
        window.clearInterval(timer);
        setEsperando(false);
      }
    }, 150);
    return () => window.clearInterval(timer);
  }, [esperando, alvo]);
}

/**
 * O cofre desta instância ainda está aberto (remix antes do preparo): a leitura
 * das chaves é recusada com essa frase, e "Conferir de novo" não resolve.
 */
export function useCofreAberto(): boolean {
  const secrets = useSecretStatus();
  return /cofre/i.test(secrets.error?.message ?? "");
}

/**
 * Assina a conclusão da conexão `id` (chave salva no modal) enquanto a tela
 * está montada. `fn` fica num ref: trocar de função a cada render não reassina.
 * Use para reler o que depende da conexão; nunca para disparar ação paga.
 */
export function useAoConectar(id: IntegrationId, fn: () => void): void {
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  }, [fn]);
  useEffect(
    () =>
      subscribeConexaoConcluida((concluida) => {
        if (concluida === id) fnRef.current();
      }),
    [id],
  );
}
