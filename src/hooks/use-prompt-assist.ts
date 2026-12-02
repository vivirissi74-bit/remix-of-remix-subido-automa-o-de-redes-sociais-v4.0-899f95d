import { useMutation } from "@tanstack/react-query";

import { EngineNotDeployedError } from "@/hooks/use-heygen-studio";
import { supabase } from "@/integrations/supabase/client";
import type { IntegrationId } from "@/lib/integrations";
import { audioFileName } from "@/lib/mic-capture";
import {
  corpoDoMelhorar,
  integrationToConnect,
  lerAcrescentado,
  lerConferencia,
  lerLimiteDaCena,
  type ConferenciaDaMelhoria,
  type ContextoDoMelhorar,
  type LimiteDaCena,
  type PromptKind,
} from "@/lib/prompt-assist";
import { humanizeError } from "@/lib/humanize-error";
import type { ContextoDeEscrita, TipoDeEscrita } from "@/lib/receitas-de-video";

// ---------------------------------------------------------------------------
// Edge `prompt-assist`: transcrever a fala e melhorar o prompt. Sem chave, o
// erro traz a integração a conectar. Antes do deploy, a edge responde 404 e a
// tela mostra "Chega no próximo deploy do motor.".
// ---------------------------------------------------------------------------

export class PromptAssistError extends Error {
  constructor(
    message: string,
    /** Falta conectar esta integração: a tela abre o modal em vez de mostrar erro. */
    readonly connect: IntegrationId | null,
  ) {
    super(message);
    this.name = "PromptAssistError";
  }
}

async function invoke<T>(body: FormData | Record<string, unknown>, fallback: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke("prompt-assist", { body });
  if (!error) return data as T;
  const context = (error as { context?: Response }).context;
  if (context?.status === 404) throw new EngineNotDeployedError();
  const payload = (await context?.json?.().catch(() => null)) as {
    error?: { code?: string; message?: string; details?: unknown };
  } | null;
  throw new PromptAssistError(
    humanizeError(payload?.error?.message ?? fallback, payload?.error?.code),
    payload?.error?.code === "not_connected" ? integrationToConnect(payload.error.details) : null,
  );
}

export function useTranscribePrompt() {
  return useMutation({
    mutationFn: async (audio: Blob): Promise<string> => {
      const form = new FormData();
      form.append("file", audio, audioFileName(audio.type));
      const { text } = await invoke<{ text: string }>(form, "Não deu para transcrever.");
      return text;
    },
  });
}

/**
 * A resposta do "Melhorar prompt". Na cena (contexto cena_sem_imagem ou cena_com_imagem),
 * também o limite: `coube`, `cortado`, `finalChars`, `cabeNoModelo`, a faixa e, com `alvo`
 * no contexto (o "Encurtar"), `noAlvo`, `encurtadoPeloAlvo`, `semTempo` (o servidor ficou sem
 * tempo); sem alvo e com o texto acima do limite, `encurtadoParaCaber`; nos dois, `saiu` (o que o
 * servidor afirma que saiu, pela cadeia das três versões; [] quando não dá) e `naoEncurtouSeguro` (voltou o texto da pessoa
 * inteiro porque nenhuma versão servia sem perder algo dela), com `minimoSemTirarAcao` quando a
 * versão mais enxuta veio válida e só não coube (LimiteDaCena). `tempos_ms`, `versao` e
 * `raciocinio` da resposta (diagnóstico) ficam de fora.
 */
export interface PromptMelhorado extends LimiteDaCena {
  text: string;
  /** a versão da IA encolheu o pedido ou perdeu uma fala; fica o original */
  mantido: boolean;
  /** com o contexto do modelo: o que saiu do pedido e o que apareceu sem pedir */
  conferencia: ConferenciaDaMelhoria | null;
  /**
   * cena com o contexto do modelo: o texto no formato do modelo. Desde o Lote 2 (18/11/2026) o
   * servidor não o escreve mais (vem null); fica para servidor antigo e para quando "O que vai
   * para o modelo" o mostrar
   */
  promptEn: string | null;
  /**
   * "Escrever a cena" (Lote 2, 18/11/2026): o que a IA sugeriu além da ideia da pessoa, em frases
   * curtas; [] quando nada; null fora da cena (ou servidor antigo)
   */
  acrescentado: string[] | null;
  /**
   * o alvo que foi no pedido (só o clique do "Encurtar" manda; null sem alvo): as linhas do
   * alvo só valem enquanto o campo tem o mesmo alvo
   */
  alvo: number | null;
}

export function useImprovePrompt() {
  return useMutation({
    mutationFn: async (vars: {
      text: string;
      kind: PromptKind;
      max?: number;
      /** Voz da marca (12/11/2026): ausente = o servidor segue a marca. */
      seguirMarca?: boolean;
      /** Modelo de vídeo e contexto do campo (lote 4): o servidor escreve pela ficha dele. */
      contexto?: ContextoDoMelhorar | null;
    }): Promise<PromptMelhorado> => {
      const r = await invoke<{
        text: string;
        mantido?: boolean;
        conferencia?: unknown;
        prompt_en?: unknown;
        acrescentado?: unknown;
      }>(corpoDoMelhorar(vars), "Não deu para melhorar o prompt.");
      return {
        text: r.text,
        mantido: r.mantido === true,
        conferencia: lerConferencia(r.conferencia),
        promptEn: typeof r.prompt_en === "string" && r.prompt_en.trim() ? r.prompt_en : null,
        acrescentado: lerAcrescentado(r.acrescentado),
        alvo: vars.contexto?.alvo ?? null,
        ...lerLimiteDaCena(r),
      };
    },
  });
}

export interface EscritaIncluida {
  texto: string;
  saida: Record<string, string> | null;
  provider: string;
  model: string;
}

/**
 * "Escrever" do hub de vídeo pela IA incluída: a mesma receita do pedido ao
 * Claude, com a resposta na hora (sem fila, sem abrir o Claude).
 */
export function useEscreverIncluido() {
  return useMutation({
    mutationFn: (vars: {
      text: string;
      tipo: TipoDeEscrita;
      contexto?: ContextoDeEscrita;
      /** Voz da marca (12/11/2026): false = tom e público só do pedido. */
      seguir_marca?: boolean;
    }): Promise<EscritaIncluida> => invoke<EscritaIncluida>(vars, "Não deu para escrever agora."),
  });
}

/**
 * A legenda sugerida no "Publicar este vídeo" do vídeo de cenas (Instagram, 20/11/2026):
 * a IA de Texto escreve na estrutura que o servidor decide pelo objetivo do briefing.
 * `legenda` já vem com as hashtags no fim; `pendencias` = números que não estão no vídeo.
 */
export interface LegendaSugerida {
  legenda: string;
  hashtags: string[];
  gancho: { texto: string; tamanho: number; limite: number; cabe: boolean };
  motivo_hashtags: string;
  pendencias: string[];
  estrutura: { objetivo: string; min: number; max: number };
  provider: string;
  model: string;
}

const textos = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((t): t is string => typeof t === "string") : [];

export function useSugerirLegenda() {
  return useMutation({
    mutationFn: async (vars: {
      job_id: string;
      rede: "instagram";
      /** "O que mudar nesta legenda"; vazio = reescrever do zero */
      instrucao?: string;
      /** a legenda que está no campo, na reescrita */
      legenda_atual?: string;
    }): Promise<LegendaSugerida> => {
      const r = await invoke<Partial<Record<keyof LegendaSugerida, unknown>>>(
        { kind: "legenda", ...vars },
        "Não deu para sugerir a legenda.",
      );
      // servidor sem a ação (antes do deploy) ou resposta fora do formato: erro, nunca campo vazio
      if (typeof r?.legenda !== "string" || !r.legenda.trim()) {
        throw new Error("A IA não devolveu a legenda. Tente de novo.");
      }
      const gancho = (r.gancho ?? {}) as Partial<LegendaSugerida["gancho"]>;
      const estrutura = (r.estrutura ?? {}) as Partial<LegendaSugerida["estrutura"]>;
      return {
        legenda: r.legenda,
        hashtags: textos(r.hashtags),
        gancho: {
          texto: typeof gancho.texto === "string" ? gancho.texto : "",
          tamanho: typeof gancho.tamanho === "number" ? gancho.tamanho : 0,
          limite: typeof gancho.limite === "number" ? gancho.limite : 125,
          cabe: gancho.cabe === true,
        },
        motivo_hashtags: typeof r.motivo_hashtags === "string" ? r.motivo_hashtags : "",
        pendencias: textos(r.pendencias),
        estrutura: {
          objetivo: typeof estrutura.objetivo === "string" ? estrutura.objetivo : "",
          min: typeof estrutura.min === "number" ? estrutura.min : 0,
          max: typeof estrutura.max === "number" ? estrutura.max : 0,
        },
        provider: typeof r.provider === "string" ? r.provider : "",
        model: typeof r.model === "string" ? r.model : "",
      };
    },
  });
}
