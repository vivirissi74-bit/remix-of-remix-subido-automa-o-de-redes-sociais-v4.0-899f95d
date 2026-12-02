import { formatCusto, formatCustoRate } from "@/lib/custo-em-real";
import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";

import { useSecretStatus } from "@/hooks/use-app-settings";
import { useHiggsfieldStatus } from "@/hooks/use-higgsfield";
import { useSession } from "@/hooks/use-session";
import {
  catalogoOpcoes,
  linhasDaExperiencia,
  linhasDoReplicate,
  type Catalogo,
} from "@/queries/sessao";

// Reexportado: telas antigas importam daqui; a implementação única mora em lib/format-usd.
export { formatCusto, formatCustoRate };

// ---------------------------------------------------------------------------
// Motor de vídeo do Diretor (Vídeos → Novo): Higgsfield (estúdio da casa) ou
// Replicate (catálogo `video_models`). A escolha vai no `config` do job e o
// director-advance congela em `artifacts.engine` no primeiro tick.
// ---------------------------------------------------------------------------

export type VideoEngine = "higgsfield" | "replicate";

export type EngineStatus = "loading" | "on" | "off" | "unknown";

export interface EngineChoice {
  engine: VideoEngine;
  /** modelo das cenas (null = padrão do motor) */
  modelId: string | null;
  /** modelo da cena extra para comparar (null = padrão do motor) */
  abModelId: string | null;
}

export const DEFAULT_ENGINE_CHOICE: EngineChoice = {
  engine: "higgsfield",
  modelId: null,
  abModelId: null,
};

/** Opção de modelo já pronta para a tela (os dois motores usam o mesmo shape). */
export interface VideoModelOption {
  id: string;
  label: string;
  /** "US$ 0,036/s · 4–12 s" — vazio quando não há custo no catálogo */
  detail: string;
  usdPerSecond: number | null;
  /** preço por 1.000 letras (voz); null quando o modelo não cobra assim */
  usdPer1kChars?: number | null;
  /** preço por imagem (quadros); null quando o modelo não cobra assim */
  usdPerImage?: number | null;
  maxSeconds: number | null;
  /** menor clipe que o modelo gera (`limits.duration_min` ou o menor bloco); null = não diz */
  minSeconds?: number | null;
  /** blocos de duração aceitos (`limits.durations`), quando o modelo cobra em blocos */
  durations?: number[];
  /**
   * Como o modelo trata a duração: "continuous" (faixa min–max, casa com o áudio)
   * ou "discrete" (blocos fixos, ex.: 5 ou 10 s). Ausente quando o catálogo não diz.
   */
  durationMode?: "continuous" | "discrete";
  /** preço por segundo por resolução (`cost.by_resolution`, ex.: { "1080p": 0.06 }) */
  usdByResolution?: Record<string, number>;
  /** maior arquivo de entrada que o modelo aceita (`limits.max_bytes`); null = não diz */
  maxBytes?: number | null;
  /** o catálogo marca o preço como não conferido (`cost.verified = false`) */
  costUnverified?: boolean;
  /** resoluções que o modelo aceita (`limits.resolutions`), na ordem do catálogo */
  resolutions?: string[];
  /**
   * modelo de referência → vídeo (`limits.ref_roles`, ex.: Grok R2V): as fotos com papel só a
   * linha do tempo manda, e o Diretor sempre manda o quadro. Fica fora dos portões do Diretor.
   */
  soDaLinhaDoTempo?: boolean;
  /** máximo de fotos de referência (`limits.max_refs`); null = não diz */
  maxRefs?: number | null;
  /** entradas que o modelo exige (`required_inputs`) */
  requiredInputs?: string[];
  /** capacidade do catálogo (scene_i2v, scene_v2v, person_swap, tts, keyframe…) */
  capability?: string;
  isDefault: boolean;
}

// Higgsfield pela chave da API: o servidor roda o Cinema Studio 4.0
// (POST /higgsfield/cinema-studio/4.0). Duração conferida no schema oficial em
// 11/11/2026: inteiro de 4 a 30 s; o teto por cena aqui é o do servidor (15 s).
/**
 * A resolução em que as cenas do Higgsfield saem: a mesma que o servidor envia
 * (`resolution: '720p'` em _shared/hf-api.ts). Uma fonte só para a tela: a lista
 * do modelo e a linha da duração leem daqui.
 */
export const HIGGSFIELD_SCENE_RESOLUTION = "720p";

export const HIGGSFIELD_VIDEO_MODELS: VideoModelOption[] = [
  {
    id: "cinema_studio_4_0",
    label: "Cinema Studio 4.0",
    detail: `até 15 s por cena, em ${HIGGSFIELD_SCENE_RESOLUTION}`,
    usdPerSecond: null,
    // piso e teto do servidor (hf_models.video_min_s / video_max_s)
    minSeconds: 4,
    maxSeconds: 15,
    isDefault: true,
  },
];

type ModelCost = {
  unit?: string;
  usd?: number;
  by_resolution?: Record<string, number>;
  /** false = preço não conferido no provedor (HeyGen): a tela não mostra número */
  verified?: boolean;
};
type ModelLimits = {
  max_bytes?: number;
  durations?: number[];
  duration_min?: number;
  duration_max?: number;
  max_duration_s?: number;
  resolutions?: string[];
  max_refs?: number;
  /** papéis das fotos que guiam a cena: modelo de referência → vídeo, só da linha do tempo */
  ref_roles?: string[];
};

type CatalogRow = {
  id: string;
  model_id: string;
  cost: unknown;
  limits: unknown;
  is_primary: boolean;
  required_inputs?: string[] | null;
  /** colunas do catálogo do hub (sessão de catálogo); ausentes em bancos antigos */
  label?: string | null;
  provider?: string | null;
  tier?: string | null;
  capability?: string | null;
};

/** "bytedance/seedance-1-lite" → "Seedance 1 Lite" */
export function humanizeModelId(modelId: string): string {
  const name = modelId.split("/").pop() ?? modelId;
  return name
    .split(/[-_]/)
    .filter(Boolean)
    .map((part) =>
      part.length <= 3 && /^v?\d/.test(part) ? part : part[0].toUpperCase() + part.slice(1),
    )
    .join(" ");
}

function durationLabel(limits: ModelLimits): string {
  if (Array.isArray(limits.durations) && limits.durations.length) {
    const sorted = [...limits.durations].sort((a, b) => a - b);
    return sorted.length <= 2
      ? `${sorted.join(" ou ")} s`
      : `${sorted[0]}–${sorted[sorted.length - 1]} s`;
  }
  const max = limits.duration_max ?? limits.max_duration_s;
  if (limits.duration_min != null && max != null) return `${limits.duration_min}–${max} s`;
  if (max != null) return `até ${max} s`;
  return "";
}

function maxSeconds(limits: ModelLimits): number | null {
  if (Array.isArray(limits.durations) && limits.durations.length)
    return Math.max(...limits.durations);
  return limits.duration_max ?? limits.max_duration_s ?? null;
}

function minSeconds(limits: ModelLimits): number | null {
  if (Array.isArray(limits.durations) && limits.durations.length)
    return Math.min(...limits.durations);
  return limits.duration_min ?? null;
}

function durationMode(limits: ModelLimits): VideoModelOption["durationMode"] {
  if (Array.isArray(limits.durations) && limits.durations.length) return "discrete";
  if (limits.duration_min != null || limits.duration_max != null || limits.max_duration_s != null)
    return "continuous";
  return undefined;
}

/** Linha do catálogo → opção de tela (também usada pelo modelo vídeo→vídeo do Remake). */
export function toOption(row: CatalogRow, capability?: VideoCapability): VideoModelOption {
  const cost = (row.cost ?? {}) as ModelCost;
  const limits = (row.limits ?? {}) as ModelLimits;
  const usdPerSecond = cost.unit === "per_second" && typeof cost.usd === "number" ? cost.usd : null;
  const usdPer1kChars =
    cost.unit === "per_1k_chars" && typeof cost.usd === "number" ? cost.usd : null;
  const usdPerImage = cost.unit === "per_image" && typeof cost.usd === "number" ? cost.usd : null;
  const parts = [
    usdPerSecond != null ? formatCustoRate(usdPerSecond) : null,
    usdPer1kChars != null ? `${formatCusto(usdPer1kChars)}/1k letras` : null,
    usdPerImage != null ? `${formatCusto(usdPerImage)}/imagem` : null,
    durationLabel(limits) || null,
  ].filter(Boolean);
  return {
    id: row.model_id,
    label: row.label?.trim() || humanizeModelId(row.model_id),
    detail: parts.join(" · "),
    usdPerSecond,
    usdPer1kChars,
    usdPerImage,
    maxSeconds: maxSeconds(limits),
    minSeconds: minSeconds(limits),
    durations:
      Array.isArray(limits.durations) && limits.durations.length
        ? [...limits.durations]
        : undefined,
    durationMode: durationMode(limits),
    usdByResolution: cost.by_resolution,
    maxBytes: typeof limits.max_bytes === "number" ? limits.max_bytes : null,
    costUnverified: cost.verified === false,
    resolutions:
      Array.isArray(limits.resolutions) && limits.resolutions.length
        ? [...limits.resolutions]
        : undefined,
    maxRefs: typeof limits.max_refs === "number" ? limits.max_refs : null,
    requiredInputs: Array.isArray(row.required_inputs) ? [...row.required_inputs] : undefined,
    soDaLinhaDoTempo: Array.isArray(limits.ref_roles) && limits.ref_roles.length > 0,
    capability,
    isDefault: row.is_primary,
  };
}

export type VideoCapability =
  | "scene_i2v"
  | "scene_v2v"
  | "person_swap"
  | "keyframe"
  | "tts"
  | "talking_avatar"
  | "lipsync_post"
  // retrato do apresentador gerado a partir da descrição ou das fotos
  | "avatar_identity";

/**
 * Resolução padrão das cenas do Diretor (`config.resolution`): 720p quando o
 * modelo tem; senão a primeira listada. O servidor ajusta ao que o modelo
 * suporta. undefined = o modelo não declara resolução.
 */
export function directorResolution(option: Pick<VideoModelOption, "resolutions">) {
  const list = option.resolutions ?? [];
  if (!list.length) return undefined;
  return list.includes("720p") ? "720p" : list[0];
}

/** Resoluções que o Diretor aceita em `config.resolution`. */
export const DIRECTOR_RESOLUTIONS = ["720p", "1080p", "4k"] as const;
export type DirectorResolution = (typeof DIRECTOR_RESOLUTIONS)[number];

/** Resoluções do modelo que o Diretor aceita em `config.resolution`, na ordem. */
export function directorResolutions(
  model: Pick<VideoModelOption, "resolutions">,
): DirectorResolution[] {
  const list = (model.resolutions ?? []).map((r) => r.toLowerCase());
  return DIRECTOR_RESOLUTIONS.filter((r) => list.includes(r));
}

/**
 * Resolução das cenas do Diretor: a pedida, se o modelo tem; senão a padrão dele
 * (720p ou a primeira). A mesma conta no recibo de Vídeos › Novo e no custo da
 * aprovação dos quadros.
 */
export function fitDirectorResolution(
  model: Pick<VideoModelOption, "resolutions">,
  wanted: string | null | undefined,
): string | undefined {
  return wanted && (directorResolutions(model) as string[]).includes(wanted)
    ? wanted
    : directorResolution(model);
}

/** A opção com o preço por segundo da resolução que vai de fato (quando o catálogo tem). */
export function atResolution<T extends VideoModelOption>(option: T, resolution?: string): T {
  const rate = resolution ? option.usdByResolution?.[resolution] : undefined;
  if (rate == null || rate === option.usdPerSecond) return option;
  const duration = option.detail.split(" · ").filter((part) => !/(US|R)\$/.test(part));
  return {
    ...option,
    usdPerSecond: rate,
    detail: [`${formatCustoRate(rate)} em ${resolution}`, ...duration].join(" · "),
  };
}

// Colunas do hub (provider, tier, label, experience) chegam por SQL de outra
// frente. Até lá, a consulta com elas falha (coluna inexistente): a leitura cai
// para as colunas antigas e lembra disso nesta sessão, sem quebrar a tela.

/**
 * Modelos ativos de uma capacidade no catálogo do Replicate (padrão: cena
 * imagem → vídeo). Só `provider = 'replicate'`: são as listas que rodam no
 * pipeline do Replicate (portões do Remake e cenas do Diretor).
 */
export function useReplicateVideoModels(capability: VideoCapability = "scene_i2v") {
  // fatia do catálogo da sessão (src/queries/sessao.ts): nenhum pedido novo (L6)
  return useQuery({
    ...catalogoOpcoes(),
    select: useCallback(
      (catalogo: Catalogo): VideoModelOption[] =>
        linhasDoReplicate(catalogo, capability).map((row) => toOption(row, capability)),
      [capability],
    ),
  });
}

/** Experiências do hub no catálogo (`video_models.experience[]`). */
export type CatalogExperience =
  | "scenes"
  | "presenter_in_scenes"
  | "avatar_script"
  | "photo_presenter"
  | "digital_twin"
  | "idea_to_video"
  | "change_speech"
  | "translate"
  | "restyle"
  | "person_swap"
  | "captions"
  | "reframe_upscale"
  | "music";

export interface ExperienceModel {
  option: VideoModelOption;
  provider: string;
  tier: "default" | "top" | "alt" | null;
  capability: string;
}

/**
 * Padrão · Top de uma experiência, direto do catálogo: ativo, com o slug em
 * `experience`; padrão primeiro, depois top, depois pelo custo. `null` = o
 * banco ainda não tem as colunas do hub (quem chama usa o plano).
 */
export function useExperienceModels(experience: CatalogExperience | null) {
  // fatia do catálogo da sessão (src/queries/sessao.ts): nenhum pedido novo (L6)
  return useQuery({
    ...catalogoOpcoes(),
    enabled: experience !== null,
    select: useCallback(
      (catalogo: Catalogo): ExperienceModel[] | null => {
        const linhas = experience ? linhasDaExperiencia(catalogo, experience) : null;
        if (!linhas) return null;
        const rank = (tier: string | null | undefined) =>
          tier === "default" ? 0 : tier === "top" ? 1 : 2;
        return linhas
          .map((row) => {
            const capability = row.capability ?? "";
            return {
              option: toOption(row, capability as VideoCapability),
              provider: row.provider ?? "replicate",
              tier: (row.tier === "default" || row.tier === "top" || row.tier === "alt"
                ? row.tier
                : null) as ExperienceModel["tier"],
              capability,
            };
          })
          .sort(
            (a, b) =>
              rank(a.tier) - rank(b.tier) ||
              (a.option.usdPerSecond ?? a.option.usdPer1kChars ?? Infinity) -
                (b.option.usdPerSecond ?? b.option.usdPer1kChars ?? Infinity),
          );
      },
      [experience],
    ),
  });
}

/** Estado de conexão dos dois motores (mesma leitura de Ajustes → Integrações). */
/**
 * Como o Higgsfield gera nesta instância, lido do status da conexão
 * (`higgsfield-oauth`): pela chave da API o gasto sai do saldo em dólar e o
 * teto em créditos não é conferido (`teto_em_creditos: false`); pelo login
 * antigo, sim. A resolução da cena vem de `resolucao_da_cena`; servidor antigo
 * sem os campos cai em `via === 'key'` e na constante daqui.
 */
export function useHiggsfieldGeneration(): { semTetoEmCreditos: boolean; resolucao: string } {
  const higgsfield = useHiggsfieldStatus();
  const status = (higgsfield.data ?? {}) as {
    via?: string;
    teto_em_creditos?: boolean;
    resolucao_da_cena?: string;
  };
  return {
    semTetoEmCreditos:
      typeof status.teto_em_creditos === "boolean"
        ? status.teto_em_creditos === false
        : status.via === "key",
    resolucao: status.resolucao_da_cena || HIGGSFIELD_SCENE_RESOLUTION,
  };
}

export function useEngineStatus(): Record<VideoEngine, EngineStatus> {
  const secrets = useSecretStatus();
  const higgsfield = useHiggsfieldStatus();
  const { isLoading: sessionLoading } = useSession();
  // "carregando" só enquanto há resposta a caminho: a sessão ainda restaurando
  // (a query nasce desligada e isLoading é false — o motor aparecia "off" no
  // boot) ou a busca em voo. Sem sessão de fato, a query nunca roda: "off",
  // nunca um spinner eterno.
  const waiting = (q: { isPending: boolean; fetchStatus: string }) =>
    q.isPending && (sessionLoading || q.fetchStatus === "fetching");
  const hf: EngineStatus = waiting(higgsfield)
    ? "loading"
    : higgsfield.isError
      ? "unknown"
      : higgsfield.data?.connected
        ? "on"
        : "off";
  const rp: EngineStatus = waiting(secrets)
    ? "loading"
    : secrets.isError
      ? "unknown"
      : secrets.data?.includes("REPLICATE_API_TOKEN")
        ? "on"
        : "off";
  return { higgsfield: hf, replicate: rp };
}
