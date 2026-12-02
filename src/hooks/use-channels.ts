import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";

// ---------------------------------------------------------------------------
// Tipos (espelham docs/04-modelo-de-dados.md §6.6 e o enum channel_type)
// ---------------------------------------------------------------------------

export const CHANNEL_TYPES = [
  "instagram_stories",
  "instagram_carousel",
  "instagram_post",
  "x_post",
  "threads_post",
  "linkedin_post",
  "facebook_post",
  // Tipo do enum do banco: peça de Reel antiga e a publicação do vídeo pronto no
  // Instagram (Contas). Não gera peça desde 13/11/2026, e o useChannels não
  // traz a linha dele.
  "instagram_reel",
] as const;

export type ChannelType = (typeof CHANNEL_TYPES)[number];

// ---------------------------------------------------------------------------
// REDES DO APP (23/11/2026, decisão do Samuel): o app começa com três redes,
// Instagram, LinkedIn e TikTok. X, Threads e Facebook saíram da tela: nada as
// oferece (conectar, Contas, Criar, onboarding, Canais, automação), mas o tipo
// segue no enum do banco e nos adaptadores, para a peça antiga abrir e publicar.
// Esta é a fonte única no front; o servidor tem o espelho em
// supabase/functions/_shared/canais.ts.
// ---------------------------------------------------------------------------

/** Redes que o app oferece, na ordem de leitura (plataformas do Zernio). */
export const REDES_ATIVAS = ["instagram", "linkedin", "tiktok"] as const;
export type RedeAtiva = (typeof REDES_ATIVAS)[number];

export const redeAtiva = (platform: string | null | undefined): platform is RedeAtiva =>
  (REDES_ATIVAS as readonly string[]).includes(platform ?? "");

/** Canais das redes que saíram da tela: só a peça antiga usa. */
export const CANAIS_OCULTOS: readonly ChannelType[] = ["x_post", "threads_post", "facebook_post"];

export const canalOculto = (type: string): boolean =>
  (CANAIS_OCULTOS as readonly string[]).includes(type);

/** Canais em que a tela oferece criar peça: sem o Reel (vídeo é em Vídeos) e sem os ocultos. */
export const CANAIS_DE_PECA: readonly ChannelType[] = CHANNEL_TYPES.filter(
  (type) => type !== "instagram_reel" && !canalOculto(type),
);

/**
 * Em que redes cada formato sai pelo Zernio (plataformas). A primeira é a rede de
 * origem do formato. O carrossel também sai no LinkedIn, como documento PDF (uma
 * página por slide, 23/11/2026, sem formato novo no banco): a rede do envio é a da
 * conta escolhida. Os canais ocultos seguem aqui para a peça antiga publicar.
 * Espelho de REDES_DO_FORMATO em supabase/functions/_shared/zernio.ts.
 */
export const REDES_DO_FORMATO: Record<ChannelType, readonly string[]> = {
  instagram_post: ["instagram"],
  instagram_carousel: ["instagram", "linkedin"],
  instagram_stories: ["instagram"],
  instagram_reel: ["instagram"],
  linkedin_post: ["linkedin"],
  x_post: ["twitter"],
  threads_post: ["threads"],
  facebook_post: ["facebook"],
};

/** As redes em que o formato sai (formato desconhecido: nenhuma). */
export const redesDoFormato = (type: string): readonly string[] =>
  REDES_DO_FORMATO[type as ChannelType] ?? [];

/** O formato sai nesta rede? (o carrossel sai no Instagram e no LinkedIn) */
export const formatoSaiNaRede = (type: string, platform: string | null | undefined): boolean =>
  Boolean(platform) && redesDoFormato(type).includes(platform as string);

/**
 * O envio é o carrossel como documento PDF no LinkedIn (uma página por slide)?
 * Espelho de saiComoDocumento em supabase/functions/_shared/zernio.ts.
 */
export const saiComoDocumento = (type: string, platform: string | null | undefined): boolean =>
  type === "instagram_carousel" && platform === "linkedin";

/**
 * Redes em que toda conta recebe o vídeo pronto de Vídeos, sem formato para marcar
 * (o servidor aceita qualquer conta delas). No Instagram, o vídeo é o "Reel" marcado na conta.
 */
export const REDES_COM_VIDEO_SEMPRE: readonly string[] = ["linkedin", "tiktok"];

// ---------------------------------------------------------------------------
// FAMÍLIAS DE FORMATO (ponto 10 do plano).
//
// Reel é do Instagram, mas é a mesma coisa que Shorts do YouTube e que o vídeo
// do TikTok; story é story em qualquer plataforma. A família é a CAMADA por
// cima dos tipos que já existem — renomear `instagram_reel` no banco mexeria
// em peças, canais e histórico gravados, com risco que o ganho não paga.
//
// A peça é pensada pela família; o tipo concreto é detalhe da conta de destino.
// ---------------------------------------------------------------------------

export const FORMAT_FAMILIES = [
  "video_curto_vertical",
  "story",
  "carrossel",
  "post_imagem",
  "post_texto",
] as const;

export type FormatFamily = (typeof FORMAT_FAMILIES)[number];

/**
 * Famílias que a pessoa escolhe para peça (Canais, Automação). Vídeo curto
 * vertical saiu (13/11/2026, decisão do Samuel): vídeo se cria só em Vídeos, e o
 * motor antigo de Reel não gera mais. A família fica no tipo para ler gatilho e
 * peça antigos.
 */
export const FAMILIAS_DE_PECA = FORMAT_FAMILIES.filter(
  (family) => family !== "video_curto_vertical",
);

export const FORMAT_FAMILY_LABELS: Record<FormatFamily, string> = {
  video_curto_vertical: "Vídeo curto vertical",
  story: "Story",
  carrossel: "Carrossel",
  post_imagem: "Post de imagem",
  post_texto: "Post de texto",
};

/** Como cada família se materializa nas plataformas que a instância conhece. */
export const FAMILY_OF_CHANNEL: Record<ChannelType, FormatFamily> = {
  instagram_reel: "video_curto_vertical",
  instagram_stories: "story",
  instagram_carousel: "carrossel",
  instagram_post: "post_imagem",
  x_post: "post_texto",
  threads_post: "post_texto",
  linkedin_post: "post_texto",
  facebook_post: "post_texto",
};

export function channelsOfFamily(family: FormatFamily): ChannelType[] {
  return CHANNEL_TYPES.filter((type) => FAMILY_OF_CHANNEL[type] === family);
}

/** Agrupa canais por família preservando a ordem canônica das famílias. */
export function groupByFamily(
  types: readonly ChannelType[],
): Array<{ family: FormatFamily; label: string; types: ChannelType[] }> {
  return FORMAT_FAMILIES.map((family) => ({
    family,
    label: FORMAT_FAMILY_LABELS[family],
    types: types.filter((type) => FAMILY_OF_CHANNEL[type] === family),
  })).filter((grupo) => grupo.types.length > 0);
}

export const CHANNEL_TYPE_LABELS: Record<ChannelType, string> = {
  instagram_stories: "Instagram Stories",
  instagram_carousel: "Instagram Carrossel",
  instagram_post: "Instagram Post",
  x_post: "X (Twitter)",
  threads_post: "Threads",
  linkedin_post: "LinkedIn",
  facebook_post: "Facebook",
  instagram_reel: "Instagram Reel",
};

export interface ChannelRow {
  id: string;
  type: ChannelType;
  enabled: boolean;
  /** Overrides por instância (limites, template, cutoff_score) — §6.6. */
  config: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

const ADMIN_ONLY_MESSAGE = "Só administradores alteram canais. Peça a um administrador da conta.";

// ---------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------

/**
 * Os canais de peça, na ordem canônica do enum. O Reel saiu do produto
 * (13/11/2026) e X, Threads e Facebook saíram da tela (23/11/2026): as linhas
 * ficam no banco (instância antiga pode tê-las ligadas; migration só de dado não
 * passa no Lovable), mas nenhuma tela as mostra nem conta: Canais, onboarding,
 * Marca, Criar e Início leem daqui (CANAIS_DE_PECA).
 */
export function useChannels() {
  return useQuery({
    queryKey: ["channels"],
    queryFn: async (): Promise<ChannelRow[]> => {
      const { data, error } = await supabase.from("channels").select("*");
      if (error) throw new Error(error.message);
      // `config` é jsonb (Json); os overrides são lidos de forma tolerante.
      const rows = ((data ?? []) as unknown as ChannelRow[]).filter((row) =>
        CANAIS_DE_PECA.includes(row.type),
      );
      return [...rows].sort(
        (a, b) => CHANNEL_TYPES.indexOf(a.type) - CHANNEL_TYPES.indexOf(b.type),
      );
    },
  });
}

/** Liga/desliga um canal (update direto; RLS restringe a admin). */
export function useToggleChannel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, enabled }: { id: string; enabled: boolean }): Promise<void> => {
      const { data, error } = await supabase
        .from("channels")
        .update({ enabled })
        .eq("id", id)
        .select("id");
      if (error) throw new Error(error.message);
      if (!data || data.length === 0) throw new Error(ADMIN_ONLY_MESSAGE);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["channels"] });
    },
  });
}

/** Substitui o `config` jsonb do canal (overrides de limites/nota de corte). */
/**
 * Grava UMA chave de channels.config sem clobber: lê o config fresco da linha
 * e mescla só a chave — um snapshot velho do cache sobrescreveria edições
 * concorrentes de outros campos (ex.: dialog de Marca → Canais).
 */
export function useSetChannelConfigKey() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      key,
      value,
    }: {
      id: string;
      key: string;
      /** `undefined` remove a chave. */
      value: unknown;
    }): Promise<void> => {
      const { data: fresh, error: readError } = await supabase
        .from("channels")
        .select("config")
        .eq("id", id)
        .single();
      if (readError) throw new Error(readError.message);
      const config = { ...((fresh?.config ?? {}) as Record<string, unknown>) };
      if (value === undefined) {
        delete config[key];
      } else {
        config[key] = value;
      }
      const { data, error } = await supabase
        .from("channels")
        .update({ config: config as Json })
        .eq("id", id)
        .select("id");
      if (error) throw new Error(error.message);
      if (!data || data.length === 0) throw new Error(ADMIN_ONLY_MESSAGE);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["channels"] });
    },
  });
}

export function useUpdateChannelConfig() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      config,
    }: {
      id: string;
      config: Record<string, unknown>;
    }): Promise<void> => {
      const { data, error } = await supabase
        .from("channels")
        .update({ config: config as Json })
        .eq("id", id)
        .select("id");
      if (error) throw new Error(error.message);
      if (!data || data.length === 0) throw new Error(ADMIN_ONLY_MESSAGE);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["channels"] });
    },
  });
}
