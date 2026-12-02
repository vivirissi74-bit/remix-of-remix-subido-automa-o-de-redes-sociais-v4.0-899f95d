import type { ChannelType } from "@/hooks/use-channels";
import type { CreateGenerationJobInput, GenerationJob } from "@/hooks/use-generation-jobs";

// ---------------------------------------------------------------------------
// "Tentar de novo" no Criar: refaz o MESMO pedido, sem devolver o formulário
// vazio. Dois caminhos, escolhidos aqui (lógica pura, com teste):
//   retomar → resume-job continua a mesma geração do ponto em que parou. O
//             tema, o modelo de referência, "usar cores da marca", a pesquisa
//             na internet e "Seguir a voz da marca" estão gravados na própria geração.
//   recriar → generate-content de novo com o pedido original. Só quando retomar
//             perderia algo: os formatos marcados não ficam na geração enquanto
//             ela não passa do planejamento, e geração cancelada não retoma.
// O pedido original fica guardado neste navegador junto do id da geração.
// ---------------------------------------------------------------------------

export const CREATE_REQUEST_STORAGE_KEY = "ce-create-request";

export interface StoredCreateRequest {
  jobId: string;
  input: CreateGenerationJobInput;
}

export type RetryPlan =
  | { kind: "resume"; jobId: string }
  | { kind: "recreate"; input: CreateGenerationJobInput }
  // geração antiga só de Reel: o Reel saiu do Criar (13/11/2026); refazer aqui
  // falharia sem fim (resume) ou geraria formatos que ninguém pediu (recreate)
  | { kind: "video" };

/** Colunas da geração que o tipo compartilhado ainda não declara (select "*"). */
type JobRow = GenerationJob & {
  reference_model_id?: string | null;
  reference_brand_colors?: boolean | null;
};

/** Pedido ao Claude da assinatura feito pelo Criar (fila do conector). */
export function isClaudeOrder(job: GenerationJob): boolean {
  const t = job.timings as { pedido_claude?: { origem?: string } } | null;
  return t?.pedido_claude?.origem === "criar";
}

/**
 * Os formatos que a pessoa marcou, quando o servidor os guardou na geração
 * (`timings.requested_channel_types`). Geração antiga não tem: lista vazia.
 */
export function savedChannels(job: GenerationJob): ChannelType[] {
  const saved = (job.timings as { requested_channel_types?: unknown } | null)
    ?.requested_channel_types;
  return Array.isArray(saved)
    ? saved.filter((item): item is ChannelType => typeof item === "string" && item.length > 0)
    : [];
}

/** O pedido como dá para ler da própria geração (sem o que ficou no navegador). */
export function requestFromJob(job: GenerationJob): CreateGenerationJobInput {
  const row = job as JobRow;
  if (isClaudeOrder(job)) return { prompt: job.prompt, pedir_ao_claude: true };
  // o que a pessoa marcou vale mais que o que o planejamento escolheu; sem um
  // nem outro (geração antiga que parou cedo), o sistema escolhe os formatos
  // o Reel do pedido misto sai em retryPlan; só Reel vira o plano "video"
  const requested = savedChannels(job);
  const channels: ChannelType[] = requested.length
    ? requested
    : (job.classification?.channel_types ?? []);
  return {
    prompt: job.prompt,
    ...(row.reference_model_id
      ? {
          reference_model_id: row.reference_model_id,
          reference_brand_colors: row.reference_brand_colors === true,
        }
      : channels.length > 0
        ? { channel_types: channels }
        : {}),
    // "Seguir a voz da marca": refaz com a mesma escolha (ausente = segue a marca)
    ...(typeof job.timings?.seguir_marca === "boolean"
      ? { seguir_marca: job.timings.seguir_marca }
      : {}),
  };
}

/** Geração antiga pedida só como Reel (formatos gravados ou, sem eles, os do planejamento). */
export function eraSoReel(job: GenerationJob): boolean {
  const requested = savedChannels(job);
  const channels = requested.length ? requested : (job.classification?.channel_types ?? []);
  return channels.length > 0 && channels.every((channel) => channel === "instagram_reel");
}

/** Como refazer uma geração que parou (falhou ou foi cancelada). */
export function retryPlan(job: GenerationJob, stored: StoredCreateRequest | null): RetryPlan {
  const row = job as JobRow;
  const original = stored && stored.jobId === job.id ? stored.input : null;
  if (eraSoReel(job)) return { kind: "video" };
  if (job.status === "failed") {
    // Até o planejamento terminar, os formatos marcados só existem no pedido
    // original: retomar deixaria o sistema escolher outros.
    const formatsOnlyInRequest =
      !job.classification &&
      !row.reference_model_id &&
      !isClaudeOrder(job) &&
      Boolean(original?.channel_types?.length);
    // Com modelo de referência, o carrossel é forçado só no pedido original:
    // retomar antes do planejamento deixaria o sistema escolher outro formato
    // e a peça sairia sem o modelo (revisão de 12/11/2026).
    const modelBeforePlanning =
      !job.classification && Boolean(row.reference_model_id) && !isClaudeOrder(job);
    // Geração que se perdeu no meio ("Job sem classificação/briefing/ângulo"):
    // retomar falha igual, sem fim. Refaz do começo.
    const lost = /^Job sem |Estado interno inconsistente/.test(job.error ?? "");
    if (!formatsOnlyInRequest && !modelBeforePlanning && !lost) {
      return { kind: "resume", jobId: job.id };
    }
  }
  // Refazer vai sem pesquisa web, mesmo de pedido antigo que a pediu: ela saiu
  // das telas de criação até ser refeita (20/11/2026). Retomar segue no servidor.
  const { web_search: _semPesquisa, ...input } = original ?? requestFromJob(job);
  const tipos = input.channel_types ?? [];
  // pedido guardado no navegador só de Reel: mesmo destino da geração só de Reel
  if (tipos.length > 0 && tipos.every((tipo) => tipo === "instagram_reel"))
    return { kind: "video" };
  // pedido misto: refaz sem o Reel aqui mesmo, sem depender da versão do servidor
  // (com o servidor antigo e o Reel desligado, o pedido voltava 409 sem saída)
  return tipos.includes("instagram_reel")
    ? {
        kind: "recreate",
        input: { ...input, channel_types: tipos.filter((tipo) => tipo !== "instagram_reel") },
      }
    : { kind: "recreate", input };
}

/**
 * A frase ao lado do "Tentar de novo": como ele refaz e quanto custa (regra do
 * produto: provedor e custo antes de gastar de novo).
 */
export function retryLine(plan: RetryPlan, job: GenerationJob): string {
  if (plan.kind === "video") {
    return "Esta criação era um Reel. O vídeo se cria em Vídeos, que publica no Instagram.";
  }
  if (plan.kind === "resume") {
    return isClaudeOrder(job)
      ? "Tentar de novo devolve o pedido para o seu Claude. Ele escreve pela sua assinatura, sem chave de API."
      : "Tentar de novo continua esta criação de onde parou, com os mesmos modelos.";
  }
  return plan.input.pedir_ao_claude
    ? "Tentar de novo refaz o pedido do começo. O seu Claude escreve pela sua assinatura, sem chave de API."
    : "Tentar de novo refaz o pedido do começo, com novo uso da IA de Ajustes › IA. Estimativa: sem preço cadastrado para estes modelos.";
}

function isStoredRequest(value: unknown): value is StoredCreateRequest {
  if (!value || typeof value !== "object") return false;
  const v = value as { jobId?: unknown; input?: { prompt?: unknown } };
  return typeof v.jobId === "string" && typeof v.input?.prompt === "string";
}

/**
 * A geração guardada neste navegador é de outra pessoa? Acontece quando alguém
 * sai e outra pessoa entra na mesma máquina: a tela não mostra a criação parada
 * da anterior nem refaz o pedido dela em nome de quem entrou.
 */
export function isSomeoneElses(
  job: Pick<GenerationJob, "created_by">,
  userId: string | null | undefined,
): boolean {
  return Boolean(userId) && Boolean(job.created_by) && job.created_by !== userId;
}

export function readStoredCreateRequest(): StoredCreateRequest | null {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.localStorage.getItem(CREATE_REQUEST_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isStoredRequest(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function storeCreateRequest(request: StoredCreateRequest | null) {
  try {
    if (request) {
      window.localStorage.setItem(CREATE_REQUEST_STORAGE_KEY, JSON.stringify(request));
    } else {
      window.localStorage.removeItem(CREATE_REQUEST_STORAGE_KEY);
    }
  } catch {
    // sem armazenamento: o "Tentar de novo" refaz pelo que a geração guarda
  }
}
