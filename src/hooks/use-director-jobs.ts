import { useEffect } from "react";
import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import type { VideoEngine } from "@/hooks/use-video-models";
import { supabase } from "@/integrations/supabase/client";
import { videosKeys } from "@/queries/videos";
import { useTrabalhoAtivo } from "@/hooks/use-trabalho-ativo";
import { ouvirTabela } from "@/lib/realtime-central";
import {
  agruparReleitura,
  ehListaDeVideos,
  idDoEvento,
  invalidarListas,
} from "@/lib/realtime-invalidate";
import type { Json } from "@/integrations/supabase/types";
import type { DestinoInstagram, EstadoDoDestino } from "@/lib/destino-instagram";
import type { EnvioGravado } from "@/lib/envios-do-modelo";
import { signedUrl } from "@/lib/signed-url";
import { viaValor } from "@/lib/via";

// ---------------------------------------------------------------------------
// Jobs do agente-diretor (worker externo — worker/README.md).
// A tabela director_jobs é a fila e a máquina de estados; o worker produz e a
// UI cria jobs, acompanha via Realtime e aprova os gates (awaiting_*).
// ---------------------------------------------------------------------------

export interface DirectorBrief {
  objetivo: string;
  publico: string;
  smp: string;
  numero_heroi: string;
  tom: string;
  cta: string;
  duracao_alvo_s: number;
  formato: string;
  identity_ref?: string | null;
  /** Apresentador: id em brand_avatars (legado: director_identities); precede identity_ref */
  identity_id?: string | null;
  mandatorios?: string[];
  /** título dos jobs sem briefing (avatar_video, video_agent: só o título) */
  title?: string;
  /** "Voz da marca" escolhida na tela (12/11/2026); ausente = segue a marca. */
  seguir_marca?: boolean;
}

export interface TikTokPublishConfig {
  mode: "DIRECT_POST" | "UPLOAD_TO_DRAFT";
  title?: string;
  privacy_level?: string;
  music_sound_id?: string;
  music_volume?: number;
  original_volume?: number;
  confirmed: boolean;
  /** carimbo do clique — o edge usa pra distinguir pedido novo de retomada pós-crash */
  requested_at?: number;
}

export interface DirectorConfig {
  max_shots: number;
  budget_credits: number;
  auto_approve_keyframes: boolean;
  auto_approve_audio: boolean;
  skip_video: boolean;
  captions?: boolean;
  captions_style?: CaptionStyle;
  captions_position?: CaptionPosition;
  captions_accent?: string;
  /** experimento multi-cena: gera o 1º grupo também no kling3_0 720p pra comparação */
  ab_kling?: boolean;
  /** motor das cenas (ausente = Higgsfield, compatível com jobs antigos) */
  engine?: VideoEngine;
  /** modelo das cenas no motor escolhido (ausente = padrão do motor) */
  model_id?: string | null;
  /** imagem dos quadros no Replicate (capability `keyframe`; ausente = o padrão do catálogo) */
  keyframe_model?: string | null;
  /** resolução das cenas do Replicate; o servidor ajusta ao modelo (padrão 720p) */
  resolution?: "720p" | "1080p" | "4k";
  /** modelo da cena extra (A/B); pode ser do outro motor */
  ab_model_id?: string | null;
  /** motor do modelo da cena extra (ausente em jobs antigos: o servidor infere pelo id) */
  ab_engine?: VideoEngine | null;
  tiktok?: TikTokPublishConfig;
  /**
   * "remake" = Melhorar um vídeo meu (ver supabase/functions/_shared/remake.ts);
   * "avatar_video" / "video_agent" = estúdios HeyGen (docs/hub-motor-contratos.md)
   */
  mode?: "remake" | "avatar_video" | "video_agent";
  remake?: RemakeConfig;
}

/** Pedido de "Melhorar um vídeo meu" — espelho de RemakeConfig do servidor. */
export interface RemakeConfig {
  source_path: string;
  duration_s: number;
  style?: string | null;
  scene?: string | null;
  character_identity_id?: string | null;
  /** instrução opcional da troca de pessoa (até 500 caracteres) */
  character_prompt?: string | null;
  /** modelo de troca de pessoa (person_swap) escolhido; null = primário do catálogo */
  person_model_id?: string | null;
  speech?: string | null;
  translate?: string | null;
  /** idioma falado no vídeo enviado (ISO-639-1: pt, en, es); orienta as legendas */
  source_language?: string | null;
  /** modelo vídeo→vídeo escolhido na lista (null = primário do catálogo) */
  scene_model_id?: string | null;
  /** modelo de voz do catálogo (null = ElevenLabs, a voz da marca) */
  tts_model_id?: string | null;
  /** quadro do vídeo: fala que não cabe vira "foto que fala" do HeyGen */
  speech_frame_path?: string | null;
  /** voz da fala nova: o gênero de quem aparece no vídeo */
  voice_gender?: "female" | "male" | "own" | "custom" | null;
  /** Voice ID do ElevenLabs escolhido pela pessoa (voice_gender "custom") */
  voice_id?: string | null;
  /** voz de Marca → Vozes (voice_gender "custom"); vale antes de voice_id (§9.5) */
  brand_voice_id?: string | null;
  /** quem aparece no vídeo (perguntado na tela): voz de reserva se o clone não for possível */
  person_gender?: "female" | "male" | null;
  /** amostra da voz de quem fala (WAV tirado do próprio vídeo) para clonar */
  voice_sample_path?: string | null;
}

export function isRemakeJob(job: Pick<DirectorJob, "config">): boolean {
  return job.config?.mode === "remake";
}

/** O job está parado esperando o Claude da pessoa montar ou legendar. */
export function esperaOClaude(job: { status: string; artifacts?: unknown }): boolean {
  return (
    job.status === "muxing" && Boolean((job.artifacts as { claude?: unknown } | undefined)?.claude)
  );
}

/**
 * "Só os quadros (teste barato)": o pedido termina em `done` sem vídeo final.
 * Não é um vídeo concluído: a tela diz "Quadros prontos" e o próximo passo.
 */
export function soQuadrosProntos(job: {
  status: string;
  config?: Partial<DirectorConfig> | null;
  artifacts?: unknown;
}): boolean {
  return (
    job.status === "done" &&
    job.config?.skip_video === true &&
    !job.config?.mode &&
    !(job.artifacts as DirectorArtifacts | undefined)?.final
  );
}

/** Rótulo do status; o modo remake não tem roteiro nem cenas. */
export function directorStatusLabel(
  job: Pick<DirectorJob, "status" | "config"> & { artifacts?: unknown },
): string {
  // sem o Higgsfield, a montagem e a legenda esperam o Claude da pessoa (só enquanto
  // o job está na montagem: falhado ou cancelado com o pedido velho não espera ninguém)
  if (esperaOClaude(job)) return "Esperando o seu Claude";
  if (soQuadrosProntos(job)) return "Quadros prontos";
  // estúdios HeyGen (§1.6 e §4.3 do contrato do motor)
  if (job.config?.mode === "avatar_video") {
    if (job.status === "queued") return "Preparando o apresentador";
    if (job.status === "tts") return "Gravando a voz";
    if (job.status === "videos") return "O apresentador está gravando";
    if (job.status === "muxing") return "Finalizando";
  }
  if (job.config?.mode === "video_agent") {
    if (job.status === "queued") return "Preparando a marca";
    if (job.status === "videos") return "O agente está criando o vídeo";
    if (job.status === "muxing") return "Finalizando";
  }
  if (isRemakeJob(job)) {
    if (job.status === "queued") return "Na fila";
    if (job.status === "videos") return "Melhorando o vídeo";
    if (job.status === "muxing") return "Finalizando";
  }
  return DIRECTOR_STATUS_LABEL[job.status] ?? job.status;
}

export const CAPTION_STYLE_OPTIONS = [
  { value: "caps", label: "Clássico — caixa alta com contorno" },
  { value: "karaoke", label: "Destaque por palavra" },
  { value: "build", label: "Palavra por palavra (vai montando)" },
  { value: "pop", label: "Pop — frase entra com zoom" },
  { value: "box", label: "Caixa colorida" },
  { value: "neon", label: "Neon com brilho" },
  { value: "minimal", label: "Discreto — frases inteiras, fonte fina" },
] as const;
export type CaptionStyle = (typeof CAPTION_STYLE_OPTIONS)[number]["value"];

export const CAPTION_POSITION_OPTIONS = [
  { value: "bottom", label: "Embaixo" },
  { value: "center", label: "Centro" },
  { value: "top", label: "Em cima" },
] as const;
export type CaptionPosition = (typeof CAPTION_POSITION_OPTIONS)[number]["value"];

export interface DirectorShotPlan {
  idx: number;
  role: string;
  speech: string;
  scale: string;
  with_character: boolean;
  /** 0 = shot avulso; >0 = grupo multi-cena (uma geração só com corte interno) */
  sequence_group?: number;
}

export interface DirectorTikTokState {
  status?: string; // processing | published | error
  publish_id?: string;
  mode?: string;
  url?: string | null;
  error?: string | null;
}

/** Reel no Instagram via Zernio (zernio-proxy publish-director). */
export interface DirectorInstagramState {
  /** 'partial': Reel e Story no mesmo envio, um saiu e o outro não */
  status: "pending" | "publishing" | "scheduled" | "published" | "partial" | "failed";
  url?: string | null;
  error?: string | null;
  zernio_post_id?: string | null;
  started_at?: number | null;
  /** agendado: quando o Zernio publica (ISO) */
  scheduled_for?: string | null;
  /** a versão que foi (ou vai) ao ar */
  version?: "edited" | "original" | null;
  /** onde o vídeo sai no Instagram (Reel, Story ou os dois); sem o campo, Reel */
  destino?: DestinoInstagram | null;
  /** Reel e Story: o estado de cada destino */
  destinos?: EstadoDoDestino[] | null;
}

/** Mesmo prazo do servidor (IG_PENDING_STALE_MS): reserva sem post depois disso parou no meio. */
const IG_PENDING_STALE_MS = 15 * 60_000;

/** O envio ao Instagram parou no meio (reserva sem post vencida): dá para tentar de novo. */
export function igEnvioParou(
  ig: DirectorInstagramState | undefined,
  jobUpdatedAt: string,
  now = Date.now(),
): boolean {
  if (ig?.status !== "pending" || ig.zernio_post_id) return false;
  const since = ig.started_at ?? Date.parse(jobUpdatedAt);
  return Number.isFinite(since) && now - since > IG_PENDING_STALE_MS;
}

export interface DirectorArtifacts {
  tts?: { shot: number; path: string; mp3: string; dur_s: number }[];
  keyframes?: { shot: number; path: string; hf_url?: string }[];
  videos?: { shot: number; path: string; dur_s: number; cta?: boolean; members?: number[] }[];
  /** cenas submetidas e ainda rodando no provedor (Higgsfield ou Replicate) */
  pending_vid?: {
    shot?: number;
    /** grupo multi-cena: todas as cenas que esta geração cobre */
    members?: number[];
    hf_job?: string;
    rp_id?: string;
    submitted_at?: number;
  }[];
  /** espera por concorrência da conta Higgsfield (ver director-advance) */
  hf_busy_since?: number;
  ab_videos?: { group: number; path: string; model: string }[];
  ab_error?: string;
  /**
   * o texto exato que cada cena manda ao modelo de vídeo (gravado ao fechar os
   * quadros; só cenas do Replicate). Vem do banco: leia por `lerEnvios`.
   */
  envios?: EnvioGravado[];
  final?: string;
  master?: string;
  /** Aprimorar com IA pronto (§11.6): a versão editada; `final` nunca muda */
  edited?: { edit_id: string; path: string };
  /** modo remake: vídeo atual e etapas feitas */
  remake?: { current: string; done: string[]; pending?: unknown };
  preview_audio?: string;
  tiktok?: DirectorTikTokState;
  instagram?: DirectorInstagramState;
  /** vídeo no LinkedIn pelo Zernio (página do vídeo de cenas) */
  linkedin?: DirectorInstagramState;
}

export interface DirectorJob {
  id: string;
  brief: DirectorBrief;
  config: Partial<DirectorConfig>;
  status: string;
  plan: { concept?: string; shots?: DirectorShotPlan[] } | null;
  artifacts: DirectorArtifacts;
  costs: { hf_credits_start?: number; hf_credits_spent?: number; eleven_chars?: number };
  error: string | null;
  created_at: string;
  updated_at: string;
  /** última vez que o motor pegou este vídeo (um tick); ausente = nunca pegou */
  claimed_at?: string | null;
  /** quem criou o vídeo (vem no select("*")) */
  created_by?: string | null;
}

export const DIRECTOR_STATUS_LABEL: Record<string, string> = {
  queued: "Na fila",
  planning: "Escrevendo roteiro",
  plan_ready: "Roteiro pronto",
  tts: "Gerando narração",
  keyframes: "Gerando quadros",
  awaiting_keyframe_approval: "Quadros para aprovar",
  videos: "Gerando cenas",
  muxing: "Montando o vídeo",
  concatenating: "Montando o vídeo",
  bed: "Montando o vídeo",
  assembling: "Montando o vídeo",
  awaiting_audio_approval: "Som para aprovar",
  mastering: "Finalizando o áudio",
  publishing: "Publicando no TikTok",
  done: "Concluído",
  failed: "Falhou",
  canceled: "Cancelado",
};

const ACTIVE_STATUSES = [
  "queued",
  "planning",
  "plan_ready",
  "tts",
  "keyframes",
  "videos",
  "muxing",
  "concatenating",
  "bed",
  "assembling",
  "mastering",
  "publishing",
];

export function isJobActive(job: DirectorJob): boolean {
  return ACTIVE_STATUSES.includes(job.status);
}

/**
 * Teto de vídeos em produção ao mesmo tempo, na instância inteira. Espelha o
 * gatilho `director_jobs_guard` do banco (conta todo status fora de done, failed,
 * canceled e publishing): o banco recusa o quarto vídeo, a tela avisa antes do clique.
 */
export const LIMITE_PRODUCOES_ATIVAS = 3;

/** Frase do Gerar travado pelo teto; null = pode gerar. */
export function bloqueioPorAtivos(ativos: number | null | undefined): string | null {
  if (ativos == null || ativos < LIMITE_PRODUCOES_ATIVAS) return null;
  return `Já há ${ativos} vídeos em produção, e o máximo é ${LIMITE_PRODUCOES_ATIVAS} ao mesmo tempo. Espere um terminar ou cancele um para gerar outro.`;
}

/** Quantos vídeos estão em produção agora (a mesma conta do gatilho do banco). */
export function useProducoesAtivas() {
  // releitura só com trabalho andando (L4): parado, o número não muda sozinho, e
  // criar ou cancelar já invalida a chave
  const trabalho = useTrabalhoAtivo();
  return useQuery({
    // sob ["director-jobs"]: criar, cancelar e o Realtime da lista já invalidam
    queryKey: videosKeys.ativas(),
    refetchInterval: trabalho ? 10_000 : false,
    queryFn: async (): Promise<number> => {
      const { count, error } = await supabase
        .from("director_jobs")
        .select("id", { count: "exact", head: true })
        .not("status", "in", "(done,failed,canceled,publishing)");
      if (error) throw new Error(error.message);
      return count ?? 0;
    },
  });
}

/** Quantos vídeos a lista traz por vez; "Carregar mais" soma outra página. */
export const DIRECTOR_JOBS_PAGE = 30;

/**
 * As produções, da mais nova à mais antiga. `limit` cresce com "Carregar mais";
 * a lista veio cheia (tantos quanto o limite) = pode haver mais para trás.
 */
export function useDirectorJobs(enabled = true, limit = DIRECTOR_JOBS_PAGE) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled) return;
    // o vídeo do evento é relido na hora, pela chave exata; as listas juntam a
    // rajada do motor (~84 updates por vídeo) numa releitura só
    const listas = agruparReleitura(() => invalidarListas(queryClient, ehListaDeVideos));
    // canal único da aba (lib/realtime-central.ts): só escuta com trabalho andando
    const parar = ouvirTabela("director_jobs", "*", (payload) => {
      const id = idDoEvento(payload) ?? idDoEvento({ new: payload.old });
      if (id) {
        void queryClient.invalidateQueries({ queryKey: videosKeys.item(id), exact: true });
      }
      listas.pedir();
    });
    return () => {
      listas.descarregar();
      parar();
    };
  }, [queryClient, enabled]);

  return useQuery({
    ...listaDeVideosOpcoes(limit),
    enabled,
    // "Carregar mais": a lista atual fica na tela enquanto a maior chega
    placeholderData: keepPreviousData,
  });
}

/**
 * A lista de vídeos (as mesmas opções do hook e do `loader` de /videos, que a
 * pré-carrega ao passar o mouse no menu; L6).
 */
export function listaDeVideosOpcoes(limit = DIRECTOR_JOBS_PAGE) {
  return queryOptions({
    // a página padrão mantém a chave de sempre; páginas maiores têm a sua
    queryKey: videosKeys.lista(limit, DIRECTOR_JOBS_PAGE),
    // sem Realtime (publicação vazia num Remix) a lista congelava; com job
    // ativo relê a cada 6 s
    refetchInterval: (query) =>
      ((query.state.data ?? []) as DirectorJob[]).some((job) => isJobActive(job)) ? 6000 : false,
    queryFn: async (): Promise<DirectorJob[]> => {
      const { data, error } = await supabase
        .from("director_jobs")
        .select("*")
        // vídeo excluído fica só para o centro de custos
        .is("config->>excluido_em", null)
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) throw new Error(error.message);
      return (data ?? []) as unknown as DirectorJob[];
    },
  });
}

/**
 * Um job só, para acompanhar a produção dentro do fluxo de configuração.
 * Realtime na linha + releitura a cada 5 s enquanto o canal não conecta.
 */
export function useDirectorJob(id: string | undefined) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!id) return;
    // canal único da aba; a releitura abaixo cobre o vídeo enquanto ele anda
    return ouvirTabela("director_jobs", "UPDATE", (payload) => {
      if (idDoEvento(payload) === id) {
        void queryClient.invalidateQueries({ queryKey: videosKeys.item(id), exact: true });
      }
    });
  }, [id, queryClient]);
  return useQuery({
    queryKey: videosKeys.item(id),
    enabled: Boolean(id),
    // só enquanto o vídeo anda ou espera aprovação: pronto, falho ou cancelado não muda sozinho
    refetchInterval: (query) => {
      const job = query.state.data;
      if (job === null) return false;
      return !job || isJobActive(job) || job.status.startsWith("awaiting") ? 5000 : false;
    },
    queryFn: async (): Promise<DirectorJob | null> => {
      const { data, error } = await supabase
        .from("director_jobs")
        .select("*")
        .eq("id", id!)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as unknown as DirectorJob) ?? null;
    },
  });
}

/**
 * Cutuca o motor (edge director-advance) com o JWT de quem está logado: todo
 * usuário gera vídeo (decisão D3). Nunca lança — devolve se o motor respondeu
 * 2xx; se a edge recusar, o cron de 1 min segue sendo o caminho oficial.
 */
export async function kickDirector(): Promise<boolean> {
  // acorda o batimento do app (use-rotinas): há trabalho novo, bata no ritmo de 1 min
  if (typeof window !== "undefined") window.dispatchEvent(new Event("ce:acordar-motor"));
  try {
    const { error } = await supabase.functions.invoke("director-advance", { body: {} });
    return !error;
  } catch {
    return false;
  }
}

export function useCreateDirectorJob() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      brief: DirectorBrief;
      config: DirectorConfig;
    }): Promise<{ id: string }> => {
      const { data, error } = await supabase
        .from("director_jobs")
        .insert({
          brief: input.brief as unknown as Json,
          config: input.config as unknown as Json,
        })
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      return { id: (data as { id: string }).id };
    },
    onSuccess: () => {
      void kickDirector();
      return queryClient.invalidateQueries({ queryKey: videosKeys.todas() });
    },
  });
}

/** Aprova o gate atual (keyframes → videos · som → done) ou cancela o job. */
export function useUpdateDirectorJobStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; status: string; fromStatus: string }) => {
      // guard otimista: aba stale não pode ressuscitar job cancelado (nem o inverso)
      const { data, error } = await supabase
        .from("director_jobs")
        .update({ status: input.status, error: null })
        .eq("id", input.id)
        .eq("status", input.fromStatus)
        .select("id");
      if (error) throw new Error(error.message);
      if (!data?.length)
        throw new Error("Este vídeo mudou de etapa enquanto você olhava. Recarregue a página.");
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: videosKeys.todas() }),
  });
}

/** Reenfileira um job que falhou, retomando do checkpoint mais avançado (lane edge-aware). */
export function useRetryDirectorJob() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (job: DirectorJob) => {
      const arts = (job.artifacts ?? {}) as DirectorArtifacts;
      // Com grupos multi-cena, contagem de vídeos por shot não vale mais; os passos
      // são idempotentes e re-checam completude sozinhos — basta voltar pro degrau
      // mais avançado com artefato presente (um tick extra no pior caso).
      const resume =
        arts.final || arts.master
          ? "muxing"
          : isRemakeJob(job)
            ? // remake: as etapas feitas ficam em arts.remake.done — retoma de onde parou
              arts.remake
              ? "videos"
              : "queued"
            : arts.videos?.length || arts.pending_vid?.length
              ? "videos"
              : arts.keyframes?.length
                ? "keyframes"
                : arts.tts?.length
                  ? "tts"
                  : "queued";
      // pendings de montagem são limpos: itens falhos já foram removidos pelo
      // executor e o passo resubmete só o que falta. pending_kf/pending_vid FICAM:
      // são gerações pagas no Higgsfield que seguem rodando com o job failed —
      // limpá-las re-pagava cada clipe já cobrado. pending_ab/pending_pub idem.
      const cleaned = { ...(job.artifacts as Record<string, unknown>) };
      for (const k of [
        "pending_mux",
        "pending_concat",
        "pending_bed",
        "pending_asm",
        "pending_burn",
        // pedido de montagem vencido: o retry pede de novo ao Claude
        "claude",
      ]) {
        delete cleaned[k];
      }
      // guard: só retoma job que AINDA está failed (aba stale não pode sobrescrever
      // artifacts de um job já reclamado — perderia checkpoints de submissões pagas)
      const { data, error } = await supabase
        .from("director_jobs")
        .update({
          // sem claimed_*: a sessão comum não grava essas colunas (o lease vence sozinho
          // e o motor aceita claimed_at antigo)
          status: resume,
          error: null,
          artifacts: cleaned as unknown as Json,
        })
        .eq("id", job.id)
        .eq("status", "failed")
        .select("id");
      if (error) throw new Error(error.message);
      if (!data?.length)
        throw new Error("Este vídeo já foi retomado. Recarregue a página para ver a etapa atual.");
    },
    onSuccess: () => {
      void kickDirector();
      return queryClient.invalidateQueries({ queryKey: videosKeys.todas() });
    },
  });
}

export async function directorSignedUrl(path: string, expiresIn = 3600): Promise<string> {
  return await signedUrl("renders", path, expiresIn);
}

// ---------------------------------------------------------------------------
// Publicação do vídeo pronto pelo Zernio (zernio-proxy publish-director):
// Reel no Instagram ou vídeo no TikTok (D8), na versão do seletor (D7). O
// estado volta em artifacts.instagram / artifacts.tiktok (Realtime atualiza).
// Só admin publica: a edge recusa os demais.
// ---------------------------------------------------------------------------

export type DirectorPublishPlatform = "instagram" | "tiktok" | "linkedin";

/** Chama a zernio-proxy e devolve a mensagem real da edge no erro. */
async function invokeDirectorZernio<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("zernio-proxy", { body });
  if (error) {
    // FunctionsHttpError esconde o body — recupera a mensagem real da edge
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      const parsed = (await ctx.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      if (parsed?.error?.message) throw new Error(parsed.error.message);
    }
    throw new Error(error.message);
  }
  if (data?.error) throw new Error(data.error.message ?? String(data.error));
  return data as T;
}

export function usePublishDirectorVideo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      jobId: string;
      platform: DirectorPublishPlatform;
      caption: string;
      /** com 2+ contas possíveis, a edge recusa sem saber qual */
      accountId?: string | null;
      /** a versão do seletor "Editada · Original" */
      version: "edited" | "original";
      /** ISO: agenda no Zernio para esse horário em vez de publicar agora */
      scheduledFor?: string | null;
      /** Instagram: Reel ('principal'), Story ou os dois ('ambos') */
      instagramDestino?: DestinoInstagram;
    }) =>
      invokeDirectorZernio({
        action: "publish-director",
        job_id: input.jobId,
        platform: input.platform,
        caption: input.caption,
        version: input.version,
        ...(input.accountId ? { account_id: input.accountId } : {}),
        ...(input.scheduledFor ? { scheduled_for: input.scheduledFor } : {}),
        ...(input.platform === "instagram" && input.instagramDestino
          ? { instagram_destino: input.instagramDestino }
          : {}),
      }),
    onSuccess: (_data, input) =>
      viaValor("conteudo_publicado", { tipo: "video", agendado: Boolean(input.scheduledFor) }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: videosKeys.todas() }),
  });
}

/**
 * Reel e Story com um destino recusado: manda de novo só o que falhou (zernio-proxy
 * director-retry). Só admin; o estado volta pelo Realtime.
 */
export function useRetryDirectorInstagram() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (jobId: string) =>
      invokeDirectorZernio({ action: "director-retry", job_id: jobId }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: videosKeys.todas() }),
  });
}

export function useSyncDirectorPublish() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { jobId: string; platform: DirectorPublishPlatform }) =>
      invokeDirectorZernio({
        action: "director-status",
        job_id: input.jobId,
        platform: input.platform,
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: videosKeys.todas() }),
  });
}
