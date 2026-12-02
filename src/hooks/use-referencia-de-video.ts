import { FunctionsFetchError, FunctionsRelayError } from "@supabase/supabase-js";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useSecretStatus } from "@/hooks/use-app-settings";
import { supabase } from "@/integrations/supabase/client";
import { avisarTrabalho } from "@/lib/trabalho-ativo";
import { normalizarEstilo, type ReferenciaDoVideo } from "@/lib/estilo-da-referencia";
import { humanizeError } from "@/lib/humanize-error";

// ---------------------------------------------------------------------------
// Referência de estilo do vídeo: a edge `reference-model` (ação `video_ler`)
// lê o link, a IA inclusa assiste e devolve só o estilo, em listas fechadas.
// Uma chamada só, de até 2 minutos. Nada fica guardado no servidor: a
// referência volta para a tela e fica no vídeo que a pessoa está montando.
// ---------------------------------------------------------------------------

export interface LeituraDaReferencia {
  referencia: ReferenciaDoVideo;
  /** o que a leitura trouxe fora das listas fechadas e não entrou */
  fora: string[];
}

const FALHA = "Não deu para ler a referência. Tente de novo em instantes.";
const SEM_PLANO =
  "A leitura não achou planos neste vídeo. Tente outro vídeo, com cortes e câmera mais claros.";
const SEM_CONEXAO = "Sem conexão com o servidor. Confira sua internet e tente de novo.";

/** Erro da leitura, já em português, com o que a tela precisa para reagir. */
export class ReferenciaDeVideoError extends Error {
  constructor(
    message: string,
    /** código do envelope (`not_connected`, `invalid_input`, …); null quando não veio */
    readonly code: string | null,
    readonly status: number | null,
    /** falta conectar o Treg: a tela oferece "Conectar o Treg" em vez de só o erro */
    readonly conectar: "treg" | null,
  ) {
    super(message);
    this.name = "ReferenciaDeVideoError";
  }
}

type Envelope = { error?: { code?: string; message?: string; details?: unknown } } | null;

async function erroDaLeitura(error: unknown): Promise<ReferenciaDeVideoError> {
  // a chamada nem chegou à função (rede caiu, relay fora): o texto do cliente vem em inglês
  if (error instanceof FunctionsFetchError || error instanceof FunctionsRelayError) {
    return new ReferenciaDeVideoError(SEM_CONEXAO, null, null, null);
  }
  const context = (error as { context?: Response } | null)?.context;
  const status = typeof context?.status === "number" ? context.status : null;
  // o corpo só pode ser lido uma vez: código, mensagem e detalhes saem daqui
  const payload = (await context?.json?.().catch(() => null)) as Envelope;
  const code = payload?.error?.code ?? null;
  const integracao = (payload?.error?.details as { integration?: unknown } | null | undefined)
    ?.integration;
  const cru = (error as { message?: string } | null)?.message;
  const message = payload?.error?.message
    ? humanizeError(payload.error.message, code)
    : code
      ? humanizeError(null, code)
      : cru && cru !== "Edge Function returned a non-2xx status code"
        ? humanizeError(cru)
        : FALHA;
  const conectar = code === "not_connected" && integracao === "treg" ? "treg" : null;
  return new ReferenciaDeVideoError(message, code, status, conectar);
}

/**
 * Lê o vídeo de referência. A resposta passa de novo pela lista fechada (a tela
 * não confia no formato); sem nenhum plano aproveitável, vira erro com o
 * próximo passo. Se o servidor disser que o Treg não está conectado, a consulta
 * de chaves é relida ANTES de o erro aparecer (a mutação espera o `onError`):
 * a tela mostra o estado de agora, e uma releitura depois disso (o admin trocou
 * o token) é o sinal para tirar o aviso.
 */
export function useLerReferencia() {
  const queryClient = useQueryClient();
  return useMutation<LeituraDaReferencia, ReferenciaDeVideoError | Error, { url: string }>({
    mutationKey: ["referencia-de-video", "ler"],
    mutationFn: async ({ url }) => {
      avisarTrabalho(); // liga o Realtime já (lib/trabalho-ativo.ts)
      const { data, error } = await supabase.functions.invoke("reference-model", {
        body: { action: "video_ler", url },
      });
      if (error) throw await erroDaLeitura(error);
      const resposta = data as Partial<LeituraDaReferencia> | null;
      const referencia = resposta?.referencia;
      const { estilo, fora: foraDaTela } = normalizarEstilo(referencia?.estilo);
      if (!referencia || !estilo) throw new Error(SEM_PLANO);
      const fora = Array.isArray(resposta?.fora)
        ? resposta.fora.filter((item): item is string => typeof item === "string")
        : [];
      return { referencia: { ...referencia, estilo }, fora: [...fora, ...foraDaTela] };
    },
    onError: async (error) => {
      if (error instanceof ReferenciaDeVideoError && error.conectar) {
        await queryClient.invalidateQueries({ queryKey: ["secrets", "status"] });
      }
    },
  });
}

/**
 * O Treg está conectado? A mesma consulta da faixa de link do Criar
 * (`useSecretStatus`, chave `["secrets", "status"]`, já relida ao voltar para a
 * aba). `conhecido` false = ainda carregando ou a consulta falhou: a tela não
 * bloqueia a leitura por isso, e o servidor responde `not_connected` se faltar.
 * `relidaEm` muda a cada releitura, mesmo com a lista igual (token trocado).
 */
export function useTregConectado(): {
  conectado: boolean;
  conhecido: boolean;
  carregando: boolean;
  relidaEm: number;
} {
  const secrets = useSecretStatus();
  return {
    conectado: secrets.data?.includes("TREG_API_TOKEN") ?? false,
    conhecido: secrets.data !== undefined,
    carregando: secrets.isLoading,
    relidaEm: secrets.dataUpdatedAt ?? 0,
  };
}
