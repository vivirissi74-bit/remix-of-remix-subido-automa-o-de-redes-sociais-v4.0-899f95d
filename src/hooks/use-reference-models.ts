import {
  keepPreviousData,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { supabase } from "@/integrations/supabase/client";
import { ouvirTabela } from "@/lib/realtime-central";
import { avisarTrabalho } from "@/lib/trabalho-ativo";
import { getFunctionError } from "@/lib/edge-functions";
import type {
  PlanSlide,
  TextModel,
  VisualModel,
} from "../../supabase/functions/_shared/reference-plan";
import {
  isStale,
  leituraOf,
  progressLabel,
} from "../../supabase/functions/_shared/reference-resume";

export { needsPrintsAgain, PRINTS_AGAIN } from "../../supabase/functions/_shared/reference-resume";

// ---------------------------------------------------------------------------
// Modelos de referência (docs/modelos-de-referencia.md). A pessoa cola o link
// de um post no Criar; a edge `reference-model` lê, mede e analisa, e o modelo
// fica em `reference_models`. A tela acompanha as etapas pelo Realtime. Quem
// grava é sempre a edge; aqui só se lê a tabela e se pede a ação.
// ---------------------------------------------------------------------------

export type ReferenceModelStatus = "reading" | "measuring" | "interpreting" | "ready" | "failed";

export interface ReferenceModel {
  id: string;
  created_by: string | null;
  name: string;
  source_url: string | null;
  platform: "instagram" | "linkedin" | "site" | "upload";
  owner: string | null;
  status: ReferenceModelStatus;
  error: string | null;
  format: { tipo?: string; proporcao?: string; slides?: number };
  text_model: Partial<TextModel>;
  visual_model: Partial<VisualModel>;
  slide_paths: string[];
  stats: {
    likes?: number | null;
    comments?: number | null;
    reposts?: number | null;
    views?: number | null;
    posted_at?: string | null;
  };
  analysis: {
    provedor?: string;
    modelo?: string;
    leitura_usd?: number;
    leitura_por?: string | null;
    problemas?: string[];
    analisado_em?: string;
    /** slides do post em vídeo que não entraram no modelo */
    videos_fora?: number;
    /** slides de imagem além do limite do modelo */
    imagens_fora?: number;
    /**
     * andamento da leitura em curso (some quando o modelo fica pronto): quantos
     * slides já foram lidos e quantas vezes a leitura foi retomada sozinha
     */
    leitura?: { execucao?: string; retomadas?: number; total?: number; feitos?: number };
    /** planta anterior do último slide melhorado, para o "Desfazer" */
    desfazer?: { slide: number; plan?: PlanSlide; em?: string } | null;
  };
  created_at: string;
  updated_at: string;
}

const COLUMNS =
  "id, created_by, name, source_url, platform, owner, status, error, format, text_model, visual_model, slide_paths, stats, analysis, created_at, updated_at";

const RUNNING: ReferenceModelStatus[] = ["reading", "measuring", "interpreting"];
/**
 * Sem novidade há mais que isso, a leitura parou e ninguém a retomou: a tela
 * oferece o botão. A leitura parada é retomada sozinha (pelo servidor e, de
 * reserva, por esta tela) bem antes disso; o botão é para quando nada disso
 * funcionou.
 */
const STALE_MS = 5 * 60_000;

type Watched = Pick<ReferenceModel, "status" | "updated_at"> & {
  analysis?: ReferenceModel["analysis"];
};

export const isAnalyzing = (model: Pick<ReferenceModel, "status">) =>
  RUNNING.includes(model.status);

/** Análise que parou e não foi retomada: tratada como falha na tela, com o botão. */
export function isStalled(model: Watched, now = Date.now()) {
  return isAnalyzing(model) && now - Date.parse(model.updated_at) > STALE_MS;
}

/**
 * A leitura parou de dar sinal e está sendo retomada de onde parou (ainda não
 * virou "parou": a retomada é automática). Só vale para leitura com andamento
 * gravado; a de antes disso espera o botão, como sempre.
 */
export function isResuming(model: Watched, now = Date.now()) {
  return Boolean(leituraOf(model.analysis)) && isStale(model, now) && !isStalled(model, now);
}

/** Quem está na tela; `undefined` enquanto a sessão ainda não respondeu. */
export function useSessionUserId() {
  const [id, setId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => setId(data.user?.id ?? null));
  }, []);
  return id;
}

/**
 * O que dizer da retomada a quem está na tela. Só quem pode retomar (quem criou
 * ou admin) lê que a leitura "está sendo retomada": para os outros o pedido
 * desta tela é recusado, então a frase prometeria o que a tela não faz.
 */
export function resumeNote(model: Watched, now: number, canResume: boolean): string {
  if (isResuming(model, now)) {
    return canResume
      ? "A leitura parou no meio e está sendo retomada de onde parou; os slides já lidos não são lidos de novo."
      : "A leitura está sem sinal há alguns instantes.";
  }
  return resumedTimes(model) > 0 ? "A leitura parou no meio e foi retomada de onde parou." : "";
}

/** "4 de 11 slides lidos", ou "" quando a leitura ainda não contou os slides. */
export const readingProgress = (model: Pick<ReferenceModel, "analysis">) =>
  progressLabel(model.analysis);

/** Quantas vezes esta leitura já foi retomada sozinha. */
export function resumedTimes(model: { analysis?: ReferenceModel["analysis"] }) {
  return leituraOf(model.analysis)?.retomadas ?? 0;
}

// Pedidos de retomada já feitos por esta aba: um por parada (o `updated_at` muda
// a cada retomada) e um teto por modelo, para um relógio errado no computador
// não virar uma chamada a cada batida.
const resumeAsked = new Set<string>();
const resumeCount = new Map<string, number>();
const RESUME_ASK_MAX = 4;

/** A pessoa clicou em "Tentar de novo": a contagem de pedidos desta aba recomeça para o modelo. */
export function resetResumeAsks(modelId: string) {
  resumeCount.delete(modelId);
}

/**
 * Reserva da retomada automática. Quem retoma a leitura parada é o servidor (o
 * vigia da `reference-review`); se ele não retomou, a tela aberta pede a
 * retomada uma vez por parada, sem esperar clique. O servidor decide: recusa se
 * a leitura está viva, se outra retomada já começou ou se quem pede não pode.
 */
function useResumeStalled(models: Watched[] | undefined, now: number) {
  const queryClient = useQueryClient();
  useEffect(() => {
    for (const model of (models ?? []) as (Watched & { id: string })[]) {
      if (!leituraOf(model.analysis) || !isStale(model, now)) continue;
      const key = `${model.id}:${model.updated_at}`;
      const asked = resumeCount.get(model.id) ?? 0;
      if (resumeAsked.has(key) || asked >= RESUME_ASK_MAX) continue;
      resumeAsked.add(key);
      resumeCount.set(model.id, asked + 1);
      void supabase.functions
        .invoke("reference-model", { body: { action: "retomar", id: model.id } })
        .then(() => queryClient.invalidateQueries({ queryKey: KEY }))
        .catch(() => undefined);
    }
  }, [models, now, queryClient]);
}

/**
 * Relógio da espera: anda sozinho enquanto algum modelo está em análise, para a
 * tela passar de "Lendo…" para "Retomando…" ou "A leitura parou" sem recarregar.
 * Sem ele, um modelo parado nunca mudava na tela (a lista relida vem igual e não
 * redesenha). É ele também que pede a retomada da leitura parada.
 */
export function useStallClock(models: Watched[] | undefined): number {
  const waiting = (models ?? []).some(isAnalyzing);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!waiting) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [waiting]);
  useResumeStalled(models, now);
  return now;
}

/** Quanto a leitura costuma levar, dito antes e durante (medido em 13/11/2026: 11 slides, de 1,5 a 3 min). */
export const READING_TIME = "de 1 a 3 minutos, conforme o número de slides";

export const STAGE_LABEL: Record<ReferenceModelStatus, string> = {
  reading: "Lendo o link",
  measuring: "Medindo os slides",
  interpreting: "Entendendo o modelo",
  ready: "Pronto",
  failed: "Não deu certo",
};

export const ANALYSIS_STAGES: ReferenceModelStatus[] = [
  "reading",
  "measuring",
  "interpreting",
  "ready",
];

const KEY = ["reference-models"] as const;

export function useReferenceModels(enabled = true) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    // canal único da aba (lib/realtime-central.ts): só escuta com trabalho andando
    return ouvirTabela("reference_models", "*", () => {
      void queryClient.invalidateQueries({ queryKey: KEY });
    });
  }, [queryClient, enabled]);

  return useQuery({
    queryKey: KEY,
    enabled,
    // sem Realtime (publicação vazia num Remix) a etapa congelaria na tela
    refetchInterval: (q) => ((q.state.data ?? []).some(isAnalyzing) ? 6_000 : false),
    queryFn: async (): Promise<ReferenceModel[]> => {
      const { data, error } = await supabase
        // tabela nova: ainda fora dos types gerados (o Lovable regenera depois da migration)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .from("reference_models" as any)
        .select(COLUMNS)
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw new Error(error.message);
      return (data ?? []) as unknown as ReferenceModel[];
    },
  });
}

/**
 * Links assinados já pedidos nesta visita, por caminho: um modelo novo na lista
 * não troca o link das capas que já estão na tela (o token novo baixaria a
 * imagem de novo). Vale por 30 min; o link dura 1 h.
 */
const signedCovers = new Map<string, { url: string; at: number }>();
const COVER_REUSE_MS = 30 * 60_000;

/**
 * Capa (1º slide guardado) de cada modelo da lista, numa chamada só: a Biblioteca
 * mostra o post original para a pessoa reconhecer o estilo. Mapa id → link
 * assinado; o modelo sem imagem guardada fica fora e o card mostra a reserva.
 */
export function useReferenceCovers(models: Pick<ReferenceModel, "id" | "slide_paths">[]) {
  const covers = models
    .filter((model) => model.slide_paths.length > 0)
    .map((model) => [model.id, model.slide_paths[0]] as const);
  return useQuery({
    queryKey: ["reference-covers", covers.map(([id, path]) => `${id}:${path}`).join("|")],
    enabled: covers.length > 0,
    staleTime: COVER_REUSE_MS,
    // a lista mudou (modelo novo, excluído): as capas na tela ficam até os links chegarem
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<Record<string, string>> => {
      const now = Date.now();
      const fresh = (path: string) => {
        const hit = signedCovers.get(path);
        return hit && now - hit.at < COVER_REUSE_MS ? hit.url : null;
      };
      const missing = [...new Set(covers.map(([, path]) => path).filter((p) => !fresh(p)))];
      if (missing.length) {
        const { data, error } = await supabase.storage
          .from("renders")
          .createSignedUrls(missing, 3600);
        if (error) throw new Error(error.message);
        for (const item of data ?? []) {
          if (item.path && item.signedUrl)
            signedCovers.set(item.path, { url: item.signedUrl, at: now });
        }
      }
      const out: Record<string, string> = {};
      for (const [id, path] of covers) {
        const url = fresh(path);
        if (url) out[id] = url;
      }
      return out;
    },
  });
}

/** Links assinados das imagens do original (miniaturas do modelo). */
export function useReferenceSlides(
  model: Pick<ReferenceModel, "id" | "slide_paths"> | null,
  enabled = true,
) {
  const paths = model?.slide_paths ?? [];
  return useQuery({
    queryKey: ["reference-slides", model?.id ?? "", paths.join("|")],
    enabled: enabled && paths.length > 0,
    staleTime: 30 * 60_000,
    queryFn: async (): Promise<(string | null)[]> => {
      const { data, error } = await supabase.storage.from("renders").createSignedUrls(paths, 3600);
      if (error) throw new Error(error.message);
      return paths.map((path) => data?.find((item) => item.path === path)?.signedUrl ?? null);
    },
  });
}

export class ReferenceModelError extends Error {
  code: string | null;
  constructor(message: string, code: string | null) {
    super(message);
    this.name = "ReferenceModelError";
    this.code = code;
  }
}

async function call<T>(body: Record<string, unknown>, fallback: string): Promise<T> {
  avisarTrabalho(); // liga o Realtime já (lib/trabalho-ativo.ts)
  const { data, error } = await supabase.functions.invoke("reference-model", { body });
  if (error) {
    const { message, code } = await getFunctionError(error, fallback);
    throw new ReferenceModelError(message, code);
  }
  return data as T;
}

// ── Uma alteração por vez em cada modelo ──
// A edge recusa gravar quando a linha do modelo mudou desde que foi lida. Duas
// ações juntas no mesmo modelo fariam a segunda falhar depois da espera; por
// isso todas as que gravam num modelo levam a mesma chave, e a tela trava as
// outras enquanto uma roda, dizendo qual (useModelEditBusy).

export const referenceEditKey = (modelId: string) => ["reference-model-edit", modelId] as const;

/** Como a ação em curso aparece em "Aguarde terminar: …". */
type BusyMeta = { busy: (variables: unknown) => string };

const editOptions = (modelId: string | undefined, busy: BusyMeta["busy"]) =>
  modelId ? { mutationKey: referenceEditKey(modelId), meta: { busy } satisfies BusyMeta } : {};

/**
 * O que está sendo gravado agora neste modelo ("o envio da imagem"), ou null
 * quando nada roda. Enquanto houver algo, as outras ações do modelo ficam
 * desabilitadas com o motivo à vista.
 */
export function useModelEditBusy(modelId: string): string | null {
  const running = useMutationState({
    filters: { mutationKey: referenceEditKey(modelId), status: "pending" },
    select: (mutation) => {
      const busy = (mutation.options.meta as Partial<BusyMeta> | undefined)?.busy;
      return busy ? busy(mutation.state.variables) : "a alteração em andamento";
    },
  });
  return running[0] ?? null;
}

export type AnalyzeInput = { url: string } | { prints: { data: string }[] };

export function useAnalyzeReference() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: AnalyzeInput) =>
      call<{ id: string; status: ReferenceModelStatus }>(
        { action: "analisar", ...input },
        "Não deu para começar a análise. Tente de novo.",
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}

/** Com `modelId`, entra na trava de "uma alteração por vez" do modelo. */
export function useRetryReference(modelId?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    ...editOptions(modelId, () => "a nova análise"),
    mutationFn: (input: string | { id: string; refazer: true }) =>
      call<{ id: string }>(
        typeof input === "string"
          ? { action: "tentar_de_novo", id: input }
          : { action: "tentar_de_novo", id: input.id, refazer: true },
        "Não deu para tentar de novo.",
      ),
    onSuccess: (_data, input) => {
      resetResumeAsks(typeof input === "string" ? input : input.id);
      return queryClient.invalidateQueries({ queryKey: KEY });
    },
  });
}

/** Com `modelId`, entra na trava de "uma alteração por vez" do modelo. */
export function useSaveReference(modelId?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    ...editOptions(modelId, () => "o salvamento das instruções"),
    mutationFn: (input: { id: string; name?: string; instrucoes?: string }) =>
      call<{ ok: true }>({ action: "salvar", ...input }, "Não deu para salvar. Tente de novo."),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}

/** Com `modelId`, entra na trava de "uma alteração por vez" do modelo. */
export function useDeleteReference(modelId?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    ...editOptions(modelId, () => "a exclusão do modelo"),
    mutationFn: (id: string) =>
      call<{ ok: true }>({ action: "excluir", id }, "Não deu para excluir. Tente de novo."),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}

// ── Ajustes num modelo pronto: imagem da marca num lugar e melhorar um slide ──

type ModelPatch = {
  id?: string;
  visual_model?: ReferenceModel["visual_model"];
  /** vem no melhorar/desfazer: os limites de texto do slide mudam com a planta */
  text_model?: ReferenceModel["text_model"];
  analysis?: ReferenceModel["analysis"];
};

/**
 * A resposta já traz a planta nova: entra na lista na hora (a tela não espera
 * o Realtime) e a lista é relida em seguida, para valer o que está no banco.
 */
function usePatchModel() {
  const queryClient = useQueryClient();
  return (fallbackId: string, patch: ModelPatch | null | undefined) => {
    const id = patch?.id ?? fallbackId;
    if (patch?.visual_model || patch?.text_model || patch?.analysis) {
      queryClient.setQueryData<ReferenceModel[]>(KEY, (list) =>
        list?.map((model) =>
          model.id === id
            ? {
                ...model,
                ...(patch.visual_model ? { visual_model: patch.visual_model } : null),
                ...(patch.text_model ? { text_model: patch.text_model } : null),
                ...(patch.analysis ? { analysis: patch.analysis } : null),
              }
            : model,
        ),
      );
    }
    return queryClient.invalidateQueries({ queryKey: KEY });
  };
}

export const SLOT_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type SlotImageType = (typeof SLOT_IMAGE_TYPES)[number];
export const SLOT_IMAGE_MAX_BYTES = 4 * 1024 * 1024;

export type SlotImageInput = { id: string; slide: number; bloco: string } & (
  | { origem: "envio"; arquivo: { base64: string; tipo: SlotImageType } }
  | { origem: "marca"; caminho: string }
  | { origem: "ia"; pedido: string }
  | { origem: "remover" }
);

const SLOT_FALLBACK: Record<SlotImageInput["origem"], string> = {
  envio: "Não deu para enviar a imagem. Tente de novo.",
  marca: "Não deu para usar esta imagem. Tente de novo.",
  ia: "Não deu para criar a imagem. Tente de novo.",
  remover: "Não deu para remover a imagem. Tente de novo.",
};

const SLOT_BUSY: Record<SlotImageInput["origem"], string> = {
  envio: "o envio da imagem",
  marca: "a aplicação da imagem da marca",
  ia: "a criação da imagem",
  remover: "a remoção da imagem",
};

/** Põe, troca ou tira a imagem da marca de um "lugar de imagem" do modelo. */
export function useSetSlotImage(modelId: string) {
  const patch = usePatchModel();
  return useMutation({
    ...editOptions(modelId, (input) => SLOT_BUSY[(input as SlotImageInput).origem]),
    mutationFn: (input: SlotImageInput) =>
      call<ModelPatch & { provedor?: string; modelo?: string }>(
        { action: "lugar_imagem", ...input },
        SLOT_FALLBACK[input.origem],
      ),
    onSuccess: (data, input) => patch(input.id, data),
  });
}

/** A IA relê um slide com o pedido da pessoa e guarda a planta corrigida. */
export function useImproveSlide(modelId: string) {
  const patch = usePatchModel();
  return useMutation({
    ...editOptions(modelId, () => "a melhoria do slide"),
    mutationFn: (input: { id: string; slide: number; pedido: string }) =>
      call<ModelPatch & { mudancas?: string[] }>(
        { action: "melhorar_slide", ...input },
        "Não deu para melhorar este slide. Tente de novo.",
      ),
    onSuccess: (data, input) => patch(input.id, data),
  });
}

/** Volta a planta que o slide tinha antes do último "Melhorar". */
export function useUndoSlide(modelId: string) {
  const patch = usePatchModel();
  return useMutation({
    ...editOptions(modelId, () => "a volta da planta anterior"),
    mutationFn: (id: string) =>
      call<ModelPatch>({ action: "desfazer_slide", id }, "Não deu para desfazer. Tente de novo."),
    onSuccess: (data, id) => patch(id, data),
  });
}
