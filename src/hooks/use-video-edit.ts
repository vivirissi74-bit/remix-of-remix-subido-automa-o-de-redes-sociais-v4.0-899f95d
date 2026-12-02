import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { EngineNotDeployedError } from "@/hooks/use-heygen-studio";
import { supabase } from "@/integrations/supabase/client";
import { ouvirTabela } from "@/lib/realtime-central";
import { avisarTrabalho } from "@/lib/trabalho-ativo";
import { getFunctionError } from "@/lib/edge-functions";
import { enviarComProgresso, pedidoDeEnvio } from "@/lib/upload-assinado";
import { andamentoDoClaude, SEM_NOTICIA_MS, type RecusaDaEntrega } from "@/lib/video-edit-claude";

// ---------------------------------------------------------------------------
// Aprimorar com IA (docs/hub-motor-contratos.md §11, docs/motor-de-edicao.md).
// A tabela `video_edits` é a máquina de estados; a edge `video-edit` sugere,
// aplica e reverte. Antes do deploy, a tabela não existe: a leitura volta
// vazia e as ações mostram "Chega no próximo deploy do motor.".
// ---------------------------------------------------------------------------

export type VideoEditStatus =
  | "analyzing"
  | "suggested"
  | "queued"
  | "rendering"
  | "checking"
  | "ready"
  | "failed"
  | "reverted";

export type SuggestionId = "clean" | "tight" | "hook" | "brand" | "sound" | "surprise";

/** Operação do menu fechado (§11.4); a tela só lê `type` e os campos que ajusta. */
export type EditOp = { type: string } & Record<string, unknown>;

/** §11.3 */
export interface EditSuggestion {
  id: SuggestionId;
  title: string;
  gain: string;
  why: string;
  recommended: boolean;
  ops: EditOp[];
  preview: {
    before: { thumb_url: string; duration_s: number };
    after: { thumb_url?: string; duration_s: number };
  };
  usd: number;
}

/** Um item do plano do "Editar com Claude": a pessoa pode tirar antes de aplicar. */
export interface PlanStep {
  title: string;
  detail: string;
}

export interface PlanDraft {
  summary: string;
  steps: PlanStep[];
  not_possible: string[];
  usd: number;
  duration_after: number;
  needs_render?: boolean;
}

export type AttachmentKind = "video" | "image" | "audio";

export interface EditWord {
  text: string;
  start: number;
  end: number;
}

export interface EditAttachment {
  path: string;
  kind: AttachmentKind;
  name: string;
}

export interface VideoEdit {
  id: string;
  status: VideoEditStatus;
  analysis: {
    suggestions?: EditSuggestion[];
    duration_s?: number;
    words?: EditWord[];
    captions_burned?: boolean;
    cost_usd?: number;
    request?: string;
    /** só o que a pessoa escreveu nesta edição (o `request` soma o que já estava aplicado) */
    pedido?: string;
    external?: boolean;
    draft?: PlanDraft;
    attachments?: { path: string; kind: AttachmentKind }[];
    /** conversa com o seu Claude dentro do pedido (video_mensagem ↔ resposta na tela) */
    conversa?: { de: "claude" | "pessoa"; texto: string; em: string }[];
    aguardando_pessoa?: boolean;
    /** quem abriu: "Abrir editor" da tela ou o Claude pelo conector (video_abrir); linha antiga não tem */
    origem?: "tela" | "conector";
    /** reserva do pedido pelo Claude da pessoa (at e render_until em ms) */
    claim?: { at: number; attempts: number; render_until?: number };
    /** última resposta da pessoa ou pergunta do Claude: o prazo de 24 h conta daqui */
    retomado_em?: string;
    /** a última entrega do Claude que o servidor recusou; a edição segue aberta para ele reenviar */
    ultima_recusa?: RecusaDaEntrega;
  };
  plan: {
    ops?: EditOp[];
    suggestion_ids?: string[];
    steps?: number[];
    dropped?: string[];
    motion?: unknown;
  } | null;
  /** causa técnica e etapa onde parou (artifacts.step, gravada pelo motor): ficam fora da tela */
  artifacts?: { last_error?: string; step?: { name?: string; at?: number } | null };
  /** conferência da versão nova: medidas e o que reprovou (checks/notes) */
  qa?: unknown;
  output_path: string | null;
  cost_usd: number;
  error: string | null;
  auto: boolean;
  created_at: string;
}

const ACTIVE: VideoEditStatus[] = ["analyzing", "queued", "rendering", "checking"];

export function isEditActive(edit: VideoEdit | null | false | undefined): boolean {
  return Boolean(edit && ACTIVE.includes(edit.status));
}

/**
 * O Claude da pessoa está trabalhando nesta linha agora: baixou o vídeo para
 * editar (render reservado) ou fez uma pergunta e espera a pessoa.
 */
function claudeTrabalhando(a: VideoEdit["analysis"], now: number): boolean {
  return Boolean(a.aguardando_pessoa || (a.claim?.render_until && now < a.claim.render_until));
}

/**
 * Linha que o Claude da pessoa abriu pelo conector, ainda sem pedido nem plano
 * e sem estar editando: é trabalho dele e não cobre o que está na tela. Só a
 * origem "conector" some; a do "Abrir editor" e as antigas (sem origem)
 * aparecem, para a tela nunca travar. Editando (pedido colado no Claude), ela
 * aparece, para a tela dizer que o Claude está com o vídeo.
 */
export function isConnectorOnlyOpen(
  row: Pick<VideoEdit, "status" | "analysis">,
  now = Date.now(),
): boolean {
  return (
    row.status === "suggested" &&
    row.analysis.origem === "conector" &&
    !row.analysis.draft &&
    !row.analysis.request &&
    !claudeTrabalhando(row.analysis, now)
  );
}

/** Mesmos prazos do conector (_shared/video-edit-engine.ts). */
const CLAIM_MINUTES = 10;
export const REQUEST_MAX_HOURS = 24;

export type ClaudeRequestState =
  /** o pedido está na fila, o Claude ainda não pegou */
  | "esperando"
  /** o Claude pegou e está montando (reserva viva) */
  | "montando"
  /** o Claude perguntou e espera a resposta da pessoa */
  | "pergunta";

/** Em que pé está um pedido ao Claude da pessoa, ou null se a linha não é um pedido aberto. */
export function claudeRequestState(
  edit: Pick<VideoEdit, "status" | "analysis"> | null | false | undefined,
  now = Date.now(),
): ClaudeRequestState | null {
  if (!edit || edit.status !== "suggested") return null;
  const a = edit.analysis;
  if (!a.external || a.draft) return null;
  // sem pedido da tela: é o pedido copiado e colado no Claude; conta só enquanto ele trabalha
  if (!a.request && !claudeTrabalhando(a, now)) return null;
  if (a.aguardando_pessoa) return "pergunta";
  const claim = a.claim;
  if (
    claim &&
    ((claim.render_until && now < claim.render_until) || now - claim.at < CLAIM_MINUTES * 60_000)
  ) {
    return "montando";
  }
  return "esperando";
}

/**
 * A próxima hora em que o estado do pedido muda sozinho, sem nada chegar do
 * banco: a reserva do arquivo vence, a do pedido vence, ou passam 20 min sem
 * notícia do Claude. A tela marca um relógio para essa hora. null = nada a esperar.
 */
export function proximaVirada(
  edit: Pick<VideoEdit, "status" | "analysis" | "created_at"> | null | false | undefined,
  now = Date.now(),
): number | null {
  if (!edit || edit.status !== "suggested" || !edit.analysis.external) return null;
  const claim = edit.analysis.claim;
  const marcos = [
    claim?.render_until,
    claim ? claim.at + CLAIM_MINUTES * 60_000 : undefined,
    andamentoDoClaude(edit, now).ultimaChamada + SEM_NOTICIA_MS,
  ].filter((t): t is number => typeof t === "number" && Number.isFinite(t) && t > now);
  return marcos.length ? Math.min(...marcos) : null;
}

/** "agora", "há 5 min", "há 3 h", "há 2 dias": desde quando o pedido espera. */
export function tempoDesde(iso: string, now = Date.now()): string {
  const min = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (!Number.isFinite(min) || min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const horas = Math.floor(min / 60);
  if (horas < 24) return `há ${horas} h`;
  const dias = Math.floor(horas / 24);
  return dias === 1 ? "há 1 dia" : `há ${dias} dias`;
}

const COLUMNS =
  "id, status, analysis, plan, artifacts, qa, output_path, cost_usd, error, auto, created_at";

/**
 * A edição mais recente de um vídeo do Diretor. Realtime na tabela e releitura
 * a cada 5 s enquanto o motor trabalha. `null` = nenhuma edição ainda;
 * `false` = a tabela não existe (motor não publicado): a tela some.
 */
export function useLatestVideoEdit(jobId: string) {
  const queryClient = useQueryClient();
  const key = ["video-edit", jobId];

  useEffect(() => {
    // canal único da aba (lib/realtime-central.ts). `sempre`: com o vídeo aberto a
    // tela escuta a edição mesmo sem trabalho no motor ("O seu Claude está
    // editando" e a versão devolvida pelo Claude, que o motor não conta)
    return ouvirTabela(
      "video_edits",
      "*",
      (payload) => {
        const linha = (
          payload.new && Object.keys(payload.new).length ? payload.new : payload.old
        ) as {
          source_id?: string;
        };
        if (linha?.source_id === jobId) {
          void queryClient.invalidateQueries({ queryKey: ["video-edit", jobId] });
        }
      },
      { sempre: true },
    );
  }, [jobId, queryClient]);

  return useQuery({
    queryKey: key,
    retry: false,
    refetchInterval: (query) =>
      isEditActive(query.state.data) || (query.state.error && query.state.data) ? 5000 : false,
    queryFn: async (): Promise<VideoEdit | null | false> => {
      // `video_edits` ainda não está nos tipos gerados (a migração é do motor)
      const client = supabase as unknown as {
        from: (table: string) => {
          select: (columns: string) => {
            eq: (
              column: string,
              value: string,
            ) => {
              order: (
                column: string,
                options: { ascending: boolean },
              ) => {
                limit: (n: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>;
              };
            };
          };
        };
      };
      const { data, error } = await client
        .from("video_edits")
        .select(COLUMNS)
        .eq("source_id", jobId)
        .order("created_at", { ascending: false })
        .limit(5);
      if (error) {
        // só tabela ausente esconde a faixa; erro passageiro repete e mantém a tela
        const code = (error as { code?: string }).code;
        if (code === "PGRST205" || code === "42P01") return false;
        throw error;
      }
      // vídeo aberto pelo conector, ainda sem pedido, não cobre o que está na tela
      const rows = (data ?? []) as VideoEdit[];
      return rows.find((row) => !isConnectorOnlyOpen(row)) ?? null;
    },
  });
}

/** Erro de uma ação do editor com o código do servidor (ex.: higgsfield_not_connected). */
export class VideoEditError extends Error {
  constructor(
    message: string,
    readonly code: string | null,
  ) {
    super(message);
    this.name = "VideoEditError";
  }
}

/** Código do erro de uma ação do editor, ou null. */
export function editErrorCode(error: unknown): string | null {
  return error instanceof VideoEditError ? error.code : null;
}

async function invokeEdit<T>(body: Record<string, unknown>, fallback: string): Promise<T> {
  avisarTrabalho(); // liga o Realtime já (lib/trabalho-ativo.ts)
  const { data, error } = await supabase.functions.invoke("video-edit", { body });
  if (error) {
    const status = (error as { context?: { status?: number } } | null)?.context?.status ?? null;
    const { message, code } = await getFunctionError(error, fallback);
    if (status === 404 && code === null) throw new EngineNotDeployedError();
    throw new VideoEditError(message, code);
  }
  return data as T;
}

function useEditMutation<V>(jobId: string, run: (vars: V) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: run,
    // devolve a promessa: o botão só libera quando a tela já mostra o novo estado
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["video-edit", jobId] }),
        // Desfazer e cancelar tiram uma versão da lista de versões editadas
        queryClient.invalidateQueries({ queryKey: ["video-edit-versions", jobId] }),
        queryClient.invalidateQueries({ queryKey: ["director-jobs"] }),
      ]),
  });
}

/** O Claude assiste ao vídeo e propõe até 4 melhorias. */
export function useSuggestEdits(jobId: string) {
  return useEditMutation(jobId, () =>
    invokeEdit<{ edit_id: string }>(
      { action: "suggest", source: { job_id: jobId } },
      "Não deu para analisar o vídeo.",
    ),
  );
}

/** Transcreve o vídeo para o painel, sem a API do Claude. */
export function useOpenEdit(jobId: string) {
  return useEditMutation(jobId, () =>
    invokeEdit<{ edit_id: string }>(
      { action: "external_open", source: { job_id: jobId } },
      "Não deu para abrir o vídeo.",
    ),
  );
}

/** Pedido por voz ou texto: o Claude pesquisa o que faltar e devolve um plano. */
export function usePlanEdit(jobId: string) {
  return useEditMutation(
    jobId,
    (vars: { request: string; attachments: string[]; connector?: boolean }) =>
      invokeEdit<{ edit_id: string }>(
        {
          action: "plan",
          source: { job_id: jobId },
          request: vars.request,
          attachments: vars.attachments,
          ...(vars.connector ? { via: "connector" } : {}),
        },
        "Não deu para montar o plano.",
      ),
  );
}

/** Aplica os itens do plano que ficaram. */
export function useApplyPlan(jobId: string) {
  return useEditMutation(jobId, (vars: { editId: string; steps: number[] }) =>
    invokeEdit<{ edit_id: string }>(
      { action: "apply", edit_id: vars.editId, steps: vars.steps },
      "Não deu para aplicar a edição.",
    ),
  );
}

const UPLOAD_MAX_BYTES = 200 * 1024 * 1024;

/**
 * Envia pelo mesmo pedido do `uploadToSignedUrl`, com progresso (XMLHttpRequest).
 * Sem XMLHttpRequest ou sem o endereço do backend, cai no storage-js, sem porcentagem.
 */
async function sendToSignedUrl(
  path: string,
  token: string,
  file: File,
  onProgress?: (percent: number | null) => void,
): Promise<string | null> {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const apiKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
  if (typeof XMLHttpRequest === "undefined" || !supabaseUrl || !apiKey) {
    onProgress?.(null);
    const { error } = await supabase.storage
      .from("renders")
      .uploadToSignedUrl(path, token, file, { contentType: file.type });
    return error ? error.message : null;
  }
  const { data } = await supabase.auth.getSession();
  const pedido = pedidoDeEnvio({
    supabaseUrl,
    apiKey,
    accessToken: data.session?.access_token ?? null,
    bucket: "renders",
    path,
    token,
  });
  return await enviarComProgresso(pedido, file, onProgress).then(
    () => null,
    (error: Error) => error.message,
  );
}

/** Sobe um vídeo, imagem ou áudio para usar na edição; `onProgress` recebe 0–100 (null = sem total). */
export function useUploadEditFile() {
  return useMutation({
    mutationFn: async ({
      file,
      onProgress,
    }: {
      file: File;
      onProgress?: (percent: number | null) => void;
    }): Promise<EditAttachment> => {
      if (file.size > UPLOAD_MAX_BYTES) throw new Error("Envie arquivos de até 200 MB.");
      const prepared = await invokeEdit<{ path: string; token: string; kind: AttachmentKind }>(
        { action: "upload_url", content_type: file.type },
        "Não deu para preparar o envio.",
      );
      const error = await sendToSignedUrl(prepared.path, prepared.token, file, onProgress);
      if (error) {
        throw new Error(
          /size|exceed|large|413/i.test(error)
            ? "Esse arquivo é grande demais. Envie uma versão menor."
            : "Não deu para enviar o arquivo. Tente de novo.",
        );
      }
      return { path: prepared.path, kind: prepared.kind, name: file.name };
    },
  });
}

/** Aplica as sugestões marcadas, ou ops de ajuste fino (vira uma edição nova). */
export function useApplyEdits(jobId: string) {
  return useEditMutation(
    jobId,
    (vars: { editId: string; suggestionIds?: string[]; ops?: EditOp[]; attachments?: string[] }) =>
      invokeEdit<{ edit_id: string }>(
        {
          action: "apply",
          edit_id: vars.editId,
          ...(vars.ops ? { ops: vars.ops } : { suggestion_ids: vars.suggestionIds ?? [] }),
          ...(vars.attachments?.length ? { attachments: vars.attachments } : {}),
        },
        "Não deu para aplicar a edição.",
      ),
  );
}

/**
 * Volta para o original (a versão editada fica guardada na linha). Numa edição
 * aberta com o Claude da pessoa (suggested), é o "Cancelar esta edição": a linha
 * vira `reverted` e o servidor recusa o render e a entrega dele ("A pessoa
 * cancelou esta edição na tela").
 */
export function useRevertEdit(jobId: string) {
  return useEditMutation(jobId, (alvo: string | { editId: string; statusLido: string }) =>
    invokeEdit<{ ok: true }>(
      typeof alvo === "string"
        ? { action: "revert", edit_id: alvo }
        : // o servidor só cancela se a linha ainda está como a tela leu (entrega antes do Realtime → 409)
          { action: "revert", edit_id: alvo.editId, status_lido: alvo.statusLido },
      "Não deu para voltar.",
    ),
  );
}

export interface VideoEditVersion {
  id: string;
  output_path: string;
  created_at: string;
  /** `analysis.pedido`: no pedido colado no Claude, o relato que ele mandou na entrega */
  relato?: string | null;
  /** `analysis.request`: o pedido feito pela tela (com ele, `relato` é o texto da pessoa) */
  pedido_da_tela?: string | null;
  /** `plan.dropped`: o que ficou de fora da versão */
  ficou_de_fora?: unknown;
  /** o arquivo do vídeo que o Claude editou (a montagem de onde a versão partiu) */
  source_path?: string | null;
  /** quando a linha mudou pela última vez (na edição pronta: a entrega) */
  updated_at?: string | null;
}

const VERSION_COLUMNS =
  "id, output_path, source_path, created_at, updated_at, relato:analysis->>pedido, pedido_da_tela:analysis->>request, ficou_de_fora:plan->dropped";

/** As versões editadas prontas deste vídeo, da mais nova para a mais antiga, com o relato de cada uma. */
export function useVideoEditVersions(jobId: string) {
  return useQuery({
    queryKey: ["video-edit-versions", jobId],
    queryFn: async (): Promise<VideoEditVersion[]> => {
      const client = supabase as unknown as {
        from: (table: string) => {
          select: (columns: string) => {
            eq: (
              column: string,
              value: string,
            ) => {
              eq: (
                column: string,
                value: string,
              ) => {
                order: (
                  column: string,
                  options: { ascending: boolean },
                ) => PromiseLike<{ data: unknown[] | null; error: unknown }>;
              };
            };
          };
        };
      };
      const { data, error } = await client
        .from("video_edits")
        .select(VERSION_COLUMNS)
        .eq("source_id", jobId)
        .eq("status", "ready")
        .order("created_at", { ascending: false });
      if (error) throw new Error(String((error as { message?: string }).message ?? error));
      return ((data ?? []) as VideoEditVersion[]).filter((v) => v.output_path);
    },
  });
}
