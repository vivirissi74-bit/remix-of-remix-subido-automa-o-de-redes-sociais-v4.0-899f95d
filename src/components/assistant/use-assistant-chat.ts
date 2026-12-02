import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { supabase } from "@/integrations/supabase/client";
import { getFunctionErrorMessage } from "@/lib/edge-functions";
import {
  mascararChaves,
  readAssistantHistory,
  requestAssistant,
  writeAssistantHistory,
} from "@/lib/assistant-request";
import { useSession } from "@/hooks/use-session";
import { PENDENTES_KEY } from "@/lib/assistant-pendentes";

// ---------------------------------------------------------------------------
// Assistente do app — conversa com a edge `assistant-chat`.
// Sem tabela: o histórico vive em sessionStorage, uma conversa por pessoa (a
// chave leva o id do usuário e o "Sair" apaga tudo), e vai a cada chamada
// (as últimas 12 mensagens). A edge devolve texto + ações; quem executa as
// ações é a tela, depois do clique do usuário.
// Vive no pedaço do painel, que só baixa quando a pessoa abre o assistente:
// com ele fechado, nada daqui carrega nem chama o servidor.
// ---------------------------------------------------------------------------

export type AssistantAction =
  | {
      type: "navigate";
      to: string;
      label: string;
      search?: Record<string, string>;
      /** Só o card do vídeo usa (âncora do bloco do conector); o servidor não manda. */
      hash?: string;
    }
  | { type: "create"; kind: "post" | "image" | "video"; brief: string; label: string }
  | { type: "open_integration"; id: string; label: string }
  | { type: "show_video"; video: string; label: string; admin?: boolean };

export interface AssistantMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  actions?: AssistantAction[];
}

const HISTORY_SENT = 12;
const HISTORY_KEPT = 40;

function readHistory(userId: string | null): AssistantMessage[] {
  if (typeof window === "undefined") return [];
  return readAssistantHistory<AssistantMessage>(window.sessionStorage, userId);
}

function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

const EMPTY: AssistantMessage[] = [];

const assistantTransport = {
  getAccessToken: async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  },
  invoke: (options: { body: Record<string, unknown>; headers: { Authorization: string } }) =>
    supabase.functions.invoke("assistant-chat", options),
};

interface ChatResponse {
  reply: string;
  actions?: AssistantAction[];
  estado?: { pecas_em_revisao?: number };
}

export function useAssistant(route: string) {
  const queryClient = useQueryClient();
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const donoAtual = useRef(userId);
  donoAtual.current = userId;
  // a conversa anda junto com o dono: trocar de pessoa na mesma aba nunca
  // mostra, grava nem reenvia a conversa de outra
  const [chat, setChat] = useState<{ owner: string | null; messages: AssistantMessage[] }>({
    owner: null,
    messages: [],
  });
  const messages = chat.owner === userId ? chat.messages : EMPTY;
  const setMessages = useCallback(
    (update: (prev: AssistantMessage[]) => AssistantMessage[], owner: string | null) => {
      setChat((prev) => (prev.owner === owner ? { owner, messages: update(prev.messages) } : prev));
    },
    [],
  );

  useEffect(() => {
    setChat({ owner: userId, messages: readHistory(userId) });
  }, [userId]);

  useEffect(() => {
    if (typeof window === "undefined" || !chat.owner) return;
    writeAssistantHistory(window.sessionStorage, chat.owner, chat.messages, HISTORY_KEPT);
  }, [chat]);

  const mutation = useMutation({
    mutationFn: async ({
      history,
    }: {
      history: AssistantMessage[];
      owner: string | null;
    }): Promise<ChatResponse> => {
      const result = await requestAssistant(
        {
          route,
          messages: history.slice(-HISTORY_SENT).map((m) => ({ role: m.role, content: m.content })),
        },
        assistantTransport,
      );
      if (result.status === "signed_out") {
        throw new Error("Entre novamente para usar o assistente.");
      }
      const { data, error } = result;
      if (error) {
        throw new Error(
          await getFunctionErrorMessage(
            error,
            "O assistente não respondeu. Tente de novo em instantes.",
          ),
        );
      }
      return data as ChatResponse;
    },
    onSuccess: (res, { owner }) => {
      // resposta que chega depois de trocar de pessoa não entra na conversa nova
      setMessages(
        (prev) => [
          ...prev,
          { id: newId(), role: "assistant", content: res.reply, actions: res.actions ?? [] },
        ],
        owner,
      );
      // o modelo leu o estado: a contagem que o ponto do botão mostra fica em dia
      // (só se a pessoa ainda é a mesma: o "Sair" limpa o cache e outra pode ter entrado)
      const pendentes = res.estado?.pecas_em_revisao;
      if (typeof pendentes === "number" && owner && owner === donoAtual.current) {
        queryClient.setQueryData(PENDENTES_KEY, pendentes);
      }
    },
  });

  const send = useCallback(
    (text: string) => {
      // chave colada no chat nunca sai do navegador nem fica no histórico
      const content = mascararChaves(text.trim());
      if (!content || mutation.isPending) return;
      if (!userId) return;
      const next = [...messages, { id: newId(), role: "user" as const, content }];
      setMessages(() => next, userId);
      mutation.mutate({ history: next, owner: userId });
    },
    [messages, mutation, setMessages, userId],
  );

  const reset = useCallback(() => {
    setMessages(() => [], userId);
    mutation.reset();
  }, [mutation, setMessages, userId]);

  return {
    messages,
    send,
    reset,
    isPending: mutation.isPending,
    error: mutation.error?.message ?? null,
  };
}
