import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";

import { useSession } from "@/hooks/use-session";
import { useTrabalhoAtivo } from "@/hooks/use-trabalho-ativo";
import { useDepoisDeAbrir } from "@/hooks/use-depois-de-abrir";
import { supabase } from "@/integrations/supabase/client";
import { caixaTemTrabalho, definirFonte } from "@/lib/trabalho-ativo";
import {
  avatarStatus,
  buildInbox,
  type InboxAvatar,
  type InboxItem,
  type InboxPiece,
  type InboxRoteiro,
  type InboxVideo,
  type InboxVoice,
} from "@/lib/inbox";

// ---------------------------------------------------------------------------
// Lista do sino. Peça e vídeo atualizam na hora (TaskWatcher invalida ao
// receber o Realtime); avatar e voz não estão na publicação do Realtime, então
// a releitura a cada 30 s é quem os traz. Tabela ilegível para esta pessoa
// (RLS) só fica de fora da lista.
// ---------------------------------------------------------------------------

export const INBOX_KEY = ["inbox"];
const POLL_MS = 30_000;
const POLL_OCIOSO_MS = 5 * 60_000;
const PER_TABLE = 15;

export function useInbox() {
  const { session } = useSession();
  const trabalho = useTrabalhoAtivo();
  // o sino não é conteúdo da tela: a primeira leitura espera ela abrir (L5)
  const aberto = useDepoisDeAbrir();
  return useQuery({
    queryKey: INBOX_KEY,
    enabled: Boolean(session) && aberto,
    staleTime: 10_000,
    // sem trabalho andando, de 5 em 5 min (L4): é por aqui que o trabalho começado
    // fora da aba (Claude, automação) é notado e liga o Realtime
    refetchInterval: trabalho ? POLL_MS : POLL_OCIOSO_MS,
    queryFn: async (): Promise<InboxItem[]> => {
      const read = <T>(table: string, columns: string) => {
        // `brand_voices` e as colunas jsonb: a lista só lê, com formato próprio
        const client = supabase as unknown as {
          from: (name: string) => {
            select: (cols: string) => {
              order: (
                col: string,
                options: { ascending: boolean },
              ) => {
                limit: (n: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>;
              };
            };
          };
        };
        return client
          .from(table)
          .select(columns)
          .order("updated_at", { ascending: false })
          .limit(PER_TABLE)
          .then(({ data, error }) => (error ? [] : ((data ?? []) as T[])));
      };
      const [pieces, videos, avatars, voices, roteiros] = await Promise.all([
        read<InboxPiece>("generation_jobs", "id, status, prompt, updated_at"),
        read<InboxVideo>("director_jobs", "id, status, brief, plan, updated_at"),
        read<InboxAvatar>("brand_avatars", "id, name, provider_refs, updated_at"),
        read<InboxVoice>("brand_voices", "id, name, status, updated_at"),
        read<InboxRoteiro>("roteiro_pedidos", "id, status, briefing, updated_at"),
      ]);
      // o sino já lê as tabelas de trabalho: daqui sai se há algo andando (Realtime)
      // avatar e voz em preparo também contam: sem isso o "pronto" deles esperaria o
      // ritmo ocioso do sino (5 min); eles não estão no Realtime, o sino os traz
      const preparando =
        voices.some((v) => v.status === "processing") ||
        avatars.some((a) =>
          ["requested", "preparing", "processing", "pending"].includes(avatarStatus(a) ?? ""),
        );
      definirFonte("caixa", preparando || caixaTemTrabalho({ pieces, videos, roteiros }));
      // vídeo andando começado fora da aba: o batimento passa ao ritmo de trabalho
      if (caixaTemTrabalho({ pieces: [], videos, roteiros: [] }) && typeof window !== "undefined") {
        window.dispatchEvent(new Event("ce:acordar-motor"));
      }
      return buildInbox({ pieces, videos, avatars, voices, roteiros });
    },
  });
}

/** Carimbo de leitura da pessoa. Primeira visita começa em "agora": sem histórico não lido. */
export function useInboxRead() {
  const { user } = useSession();
  const key = user ? `ce:avisos-lidos:${user.id}` : null;
  const [readAt, setReadAt] = useState<string | null>(null);

  useEffect(() => {
    if (!key) return;
    const now = new Date().toISOString();
    try {
      const stored = localStorage.getItem(key);
      if (!stored) localStorage.setItem(key, now);
      setReadAt(stored ?? now);
    } catch {
      setReadAt(now);
    }
  }, [key]);

  const markRead = useCallback(() => {
    const now = new Date().toISOString();
    setReadAt(now);
    if (!key) return;
    try {
      localStorage.setItem(key, now);
    } catch {
      // sem armazenamento, o carimbo vale até recarregar
    }
  }, [key]);

  return { readAt, markRead };
}
