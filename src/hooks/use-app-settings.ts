import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { getFunctionErrorMessage } from "@/lib/edge-functions";
import { useSession } from "@/hooks/use-session";
import {
  INCLUSO_IMAGEM,
  INCLUSO_IMAGEM_DETALHE,
  INCLUSO_TEXTO,
  modeloVigente,
} from "../../supabase/functions/_shared/modelos-inclusos";
import { LINKEDIN_POSTS_PREFIXO } from "../../supabase/functions/_shared/treg-linkedin";

// ---------------------------------------------------------------------------
// Tipos (espelham docs/04-modelo-de-dados.md §8.9 — app_settings.ai_providers)
// ---------------------------------------------------------------------------

// Claude não entra por API: o produto usa o Claude pelo conector, com a assinatura.
export const AI_DRIVERS = ["lovable-gateway", "openai", "xai", "anthropic"] as const;
export type AiDriver = (typeof AI_DRIVERS)[number];

export const AI_ROLES = [
  "router",
  "generator",
  "judge",
  "voice_extractor",
  "embeddings",
  "image",
] as const;
export type AiRole = (typeof AI_ROLES)[number];

export const AI_ROLE_LABELS: Record<AiRole, string> = {
  router: "Planejador",
  generator: "Gerador",
  judge: "Avaliador",
  voice_extractor: "Extrator de voz",
  embeddings: "Busca no Contexto",
  image: "Imagem",
};

export interface AiProviderConfig {
  driver: AiDriver;
  model: string;
}

export type AiProviders = Partial<Record<AiRole, AiProviderConfig>>;

// ---------------------------------------------------------------------------
// app_settings.web_search — config da pesquisa web (migration 15; 04 §8.9)
// ---------------------------------------------------------------------------

// Tavily e Firecrawl saíram da tela (24/11/2026): o seletor só oferece estes.
// Instância antiga pode ter "tavily" ou "firecrawl" salvo; a tela lê como
// "auto" (webSearchProviderNaTela), e o servidor segue aceitando o valor salvo.
export const WEB_SEARCH_PROVIDERS = ["auto", "openai", "off"] as const;
export type WebSearchProviderSetting = (typeof WEB_SEARCH_PROVIDERS)[number];

export const WEB_SEARCH_PROVIDER_LABELS: Record<WebSearchProviderSetting, string> = {
  auto: "Automático (primeira chave cadastrada)",
  openai: "OpenAI — usa sua chave da OpenAI",
  off: "Desligada",
};

/** O provedor salvo como a tela mostra: fora da lista (Tavily, Firecrawl), o padrão. */
export function webSearchProviderNaTela(salvo: unknown): WebSearchProviderSetting {
  return (WEB_SEARCH_PROVIDERS as readonly unknown[]).includes(salvo)
    ? (salvo as WebSearchProviderSetting)
    : "auto";
}

export interface WebSearchSetting {
  enabled: boolean;
  provider: WebSearchProviderSetting;
  max_results: number;
}

// ---------------------------------------------------------------------------
// app_settings (get/update por key)
// ---------------------------------------------------------------------------

/**
 * Leitura de várias keys num pedido só (lentidão L4): as telas montam 3 a 5
 * `useAppSetting` juntas, e cada uma era um pedido. As keys pedidas no mesmo
 * instante viram um `.in("key", …)`; cada consulta segue com a sua chave
 * (`["app-settings", key]`), então invalidar uma key continua relendo só ela.
 */
let keysPendentes = new Map<
  string,
  { resolver: (v: unknown) => void; rejeitar: (e: Error) => void }[]
>();
let loteAgendado = false;

/**
 * Retrato da sessão (L5): o primeiro lote lê TODAS as keys de uma vez (a tabela
 * tem dezenas de linhas). Uma key pedida pela primeira vez no próximo minuto sai
 * do retrato, sem pedido; depois disso (releitura, invalidação depois de salvar)
 * ela vai sempre ao banco. Os 20 s cobrem a abertura (guarda, menu e Início
 * pedem 4 a 6 keys em momentos diferentes). Qualquer ação concluída (mutação),
 * o preparo da instância e voltar à aba esquecem o retrato.
 */
const RETRATO_VALE_MS = 20_000;
let retrato: { em: number; mapa: Map<string, unknown> } | null = null;
let retratoPedido = false;
const servidasDoRetrato = new Set<string>();

/** Algo gravou em app_settings por outro caminho: o retrato da abertura deixa de valer. */
export function esquecerRetrato(): void {
  retrato = null;
}

async function descarregarLote() {
  loteAgendado = false;
  const lote = keysPendentes;
  keysPendentes = new Map();
  const keys = [...lote.keys()];
  const todas = !retratoPedido;
  retratoPedido = true;
  try {
    const consulta = supabase.from("app_settings").select("key, value");
    const { data, error } = todas
      ? await consulta.not("key", "like", `${LINKEDIN_POSTS_PREFIXO}%`)
      : await consulta.in("key", keys);
    if (error) throw new Error(error.message);
    const porKey = new Map((data ?? []).map((row) => [row.key, row.value as unknown]));
    if (todas) {
      retrato = { em: Date.now(), mapa: porKey };
      for (const key of keys) servidasDoRetrato.add(key);
    }
    for (const [key, esperas] of lote) {
      for (const e of esperas) e.resolver(porKey.get(key) ?? null);
    }
  } catch (err) {
    if (todas) retratoPedido = false;
    const erro = err instanceof Error ? err : new Error(String(err));
    for (const esperas of lote.values()) for (const e of esperas) e.rejeitar(erro);
  }
}

/**
 * Keys grandes que só uma tela usa (os posts do LinkedIn lidos pelo Treg, até ~200 KB
 * por conta): fora do retrato da abertura, lidas só quando a tela pede.
 */
const foraDoRetrato = (key: string) => key.startsWith(LINKEDIN_POSTS_PREFIXO);

async function lerKeyFora(key: string): Promise<unknown> {
  const { data, error } = await supabase
    .from("app_settings")
    .select("value")
    .eq("key", key)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.value ?? null;
}

/** Lê uma key de `app_settings`, juntando com as outras pedidas no mesmo instante. */
export function lerAppSetting(key: string): Promise<unknown> {
  if (foraDoRetrato(key)) return lerKeyFora(key);
  if (retrato && Date.now() - retrato.em < RETRATO_VALE_MS && !servidasDoRetrato.has(key)) {
    servidasDoRetrato.add(key);
    return Promise.resolve(retrato.mapa.get(key) ?? null);
  }
  // foi ao banco: dali em diante a key não sai mais do retrato (o valor do banco
  // pode ser mais novo que o retrato)
  servidasDoRetrato.add(key);
  return new Promise((resolver, rejeitar) => {
    const esperas = keysPendentes.get(key) ?? [];
    esperas.push({ resolver, rejeitar });
    keysPendentes.set(key, esperas);
    if (!loteAgendado) {
      loteAgendado = true;
      setTimeout(() => void descarregarLote(), 0);
    }
  });
}

/** Lê `app_settings.value` de uma key (leitura autenticada pela RLS). */
export function useAppSetting<T>(key: string, enabled = true) {
  return useQuery({
    queryKey: ["app-settings", key],
    enabled,
    // configuração muda por ação da pessoa (que invalida a key) ou por conexão
    // (relida ao voltar à aba): 5 min sem reler numa troca de tela
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<T | null> => {
      // `value` é jsonb (Json): o shape é definido por quem chama, via `T`.
      const value = await lerAppSetting(key);
      // a IA inclusa salva com nome aposentado aparece (e é salva de novo) com o vigente
      return (key === "ai_providers" ? comModelosVigentes(value) : value) as unknown as T | null;
    },
  });
}

/**
 * `ai_providers` como a tela deve ver: papel da IA inclusa salvo com um nome
 * que o gateway aposentou ("google/gemini-2.5-pro", gravado pelo seed) vira o
 * nome vigente, o mesmo que o servidor usa na chamada (`comModeloVigente` em
 * _shared/llm.ts). Sem isso a tela mostraria um modelo que não atende mais.
 */
export function comModelosVigentes(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const next: Record<string, unknown> = {};
  for (const [role, config] of Object.entries(value as Record<string, unknown>)) {
    const c = config as { driver?: unknown; model?: unknown } | null;
    next[role] =
      c && typeof c === "object" && c.driver === "lovable-gateway" && typeof c.model === "string"
        ? { ...c, model: modeloVigente(c.model) }
        : config;
  }
  return next;
}

/**
 * Atualiza `app_settings.value` de uma key. A RLS só permite escrita de admin;
 * update silencioso (0 linhas) é convertido em erro para a UI exibir toast.
 */
export function useUpdateAppSetting() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ key, value }: { key: string; value: unknown }): Promise<void> => {
      const { data, error } = await supabase
        .from("app_settings")
        .update({ value: value as Json })
        .eq("key", key)
        .select("key");
      if (error) throw new Error(error.message);
      if (!data || data.length === 0) {
        // 0 linhas tem DUAS causas: a RLS barrou, ou a key nunca foi semeada.
        // Dizer só "sem permissão" mandava o admin caçar o problema errado.
        throw new Error(
          "Não foi possível salvar. Confira se seu usuário é administrador; se for, esta " +
            "configuração não existe nesta instância e precisa ser criada por quem a mantém.",
        );
      }
    },
    onSuccess: (_data, variables) => {
      // a key salva não sai mais do retrato da abertura (que é de antes de salvar)
      servidasDoRetrato.add(variables.key);
      void queryClient.invalidateQueries({ queryKey: ["app-settings", variables.key] });
    },
  });
}

// ---------------------------------------------------------------------------
// API keys BYO via edge function `store-secret` (Vault; valor nunca volta)
// ---------------------------------------------------------------------------

export const BYO_SECRET_NAMES = [
  "OPENAI_API_KEY",
  "XAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "TAVILY_API_KEY",
  "FIRECRAWL_API_KEY",
] as const;
export type ByoSecretName = (typeof BYO_SECRET_NAMES)[number];

/** Nomes fora do card de IA (Integrações): aceitos pela mesma store-secret. */
export type StorableSecretName =
  | ByoSecretName
  | "ZERNIO_API_KEY"
  | "REPLICATE_API_TOKEN"
  | "ELEVEN_API_KEY"
  | "ELEVEN_VOICE_ID"
  | "HEYGEN_API_KEY"
  | "HIGGSFIELD_API_KEY"
  | "APIFY_TOKEN"
  | "TREG_API_TOKEN"
  | "RENDER_WORKER_URL"
  | "RENDER_WORKER_TOKEN"
  | "GOOGLE_CLIENT_ID"
  | "GOOGLE_CLIENT_SECRET";

/** Status das keys: `store-secret {action: 'status'}` → `{configured: string[]}`. */
export function useSecretStatus() {
  // `enabled` na sessão, e não só `retry: false`: a edge exige JWT, e no boot
  // esta query saía ANTES de o cliente restaurar a sessão do localStorage. O
  // 401 voltava como "Sessão inválida ou ausente." e, sem retry, o erro ficava
  // grudado na tela — o passo 2 do onboarding abria com uma falha que não era
  // falha, só pressa. A suíte não pegava porque `AuthSessionMissingError` está
  // na lista de ruído ignorado do e2e.
  const { session } = useSession();
  return useQuery({
    queryKey: ["secrets", "status"],
    // cada leitura abre o cofre no banco (~10 get_vault_secret): 5 min numa troca
    // de tela (L4). Salvar chave invalida; voltar à aba relê (conexões).
    staleTime: 5 * 60_000,
    retry: false,
    enabled: Boolean(session),
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await supabase.functions.invoke("store-secret", {
        body: { action: "status" },
      });
      if (error) {
        throw new Error(
          await getFunctionErrorMessage(
            error,
            "Não foi possível verificar as chaves. Recarregue a página.",
          ),
        );
      }
      return ((data as { configured?: string[] })?.configured ?? []) as string[];
    },
  });
}

/** Grava uma key BYO no Vault: `store-secret {name, value}`. Write-only. */
export function useStoreSecret() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      name,
      value,
    }: {
      name: StorableSecretName;
      value: string;
    }): Promise<{ aviso: string | null; avisoLink: "vozes" | "avatares" }> => {
      const { data, error } = await supabase.functions.invoke("store-secret", {
        body: { name, value },
      });
      if (error) {
        throw new Error(
          await getFunctionErrorMessage(error, "Não foi possível salvar a chave. Tente de novo."),
        );
      }
      // salvo, mas com algo a fazer (ex.: a voz padrão não existe na conta da chave nova)
      const body = data as { aviso?: unknown; aviso_link?: unknown } | null;
      return {
        aviso: typeof body?.aviso === "string" && body.aviso ? body.aviso : null,
        avisoLink: body?.aviso_link === "avatares" ? "avatares" : "vozes",
      };
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["secrets", "status"] });
      // a conferência da conta pode ter marcado vozes e apresentadores de outra conta
      void queryClient.invalidateQueries({ queryKey: ["brand-voices"] });
      void queryClient.invalidateQueries({ queryKey: ["avatars"] });
      // chave nova = conta nova: o saldo no Início relê na hora, não em 5 min
      void queryClient.invalidateQueries({ queryKey: ["provider-credits"] });
      // a chave do Higgsfield liga o motor de cenas: o estado de conexão relê na hora
      void queryClient.invalidateQueries({ queryKey: ["higgsfield"] });
    },
  });
}

// ---------------------------------------------------------------------------
// Catálogo de modelos por driver (alimenta o seletor em /config).
// Fontes: defaults verificados do gateway em docs/06-arquitetura-ia.md e as
// referências de modelos dos provedores. Só entram IDs com fonte — o resto vai
// pela opção "Outro", que libera digitar o ID à mão (modelo novo não trava
// ninguém esperando deploy).
// ---------------------------------------------------------------------------

/** Valor sentinela do seletor: revela o campo de texto livre. */
export const MODEL_CUSTOM = "__custom__";
/** Sentinela de "usar o default do driver" — Radix recusa SelectItem com "". */
export const MODEL_DEFAULT = "__default__";

/**
 * Modelos que o provedor desligou e que uma instância ainda pode ter salvo em
 * `ai_providers`. Saem da lista de escolha; quem os tem vê o aviso em Ajustes ›
 * IA e na linha "IA desta peça", e o servidor responde com a mesma frase. Nada
 * é trocado sozinho (decisão de 14/11/2026).
 */
export const MODELOS_DESLIGADOS: Record<string, { nome: string; aviso: string }> = {
  // desligado pela OpenAI em 23/10/2026 (guia de imagens da OpenAI, lido em 13/11/2026)
  "gpt-image-1": { nome: "GPT Image 1", aviso: "A OpenAI desligou este modelo; escolha outro." },
};

/** O aviso do modelo salvo que o provedor desligou; null quando o modelo segue no ar. */
export function avisoDeModeloDesligado(
  config: Pick<AiProviderConfig, "driver" | "model"> | null | undefined,
): string | null {
  if (!config || config.driver !== "openai") return null;
  return MODELOS_DESLIGADOS[config.model]?.aviso ?? null;
}

export interface ModelOption {
  value: string;
  label: string;
  /** Papéis em que este modelo faz sentido; ausente = serve a qualquer papel. */
  roles?: AiRole[];
}

export const MODELS_BY_DRIVER: Record<AiDriver, ModelOption[]> = {
  "lovable-gateway": [
    // Nomes conferidos na lista do gateway em 14/11/2026 (ver
    // supabase/functions/_shared/modelos-inclusos.ts). O "Gemini 2.5 Pro" e o
    // "2.5 Flash" foram aposentados em 20/10/2026 e o gateway já atendia os dois
    // com o 3.8 Flash; quem tem o nome antigo salvo vê e usa o 3.8 Flash.
    {
      value: INCLUSO_TEXTO,
      label: "Gemini 3.8 Flash — o padrão para texto",
      roles: ["router", "generator", "judge", "voice_extractor"],
    },
    // O Gemini 4 Argon (INCLUSO_TEXTO_CAPAZ) responde no gateway, mas custa 2,7
    // vezes o padrão e a tela diz "Gemini incluso · sem custo" em toda linha de
    // custo: só entra na lista com o texto de custo decidido com o Samuel.
    {
      value: "google/gemini-embedding-001",
      label: "Gemini Embedding 001 — 768d",
      roles: ["embeddings"],
    },
    {
      // VERIFICADO no gateway em 2026-08-31 (uma imagem real, 28s): é o mais
      // forte disponível e o único que tipografa texto legível — a capa é
      // gerada COM a manchete dentro, então o modelo importa.
      value: INCLUSO_IMAGEM_DETALHE,
      label: "Gemini 3 Pro Image — mais detalhe, mais caro",
      roles: ["image"],
    },
    {
      value: INCLUSO_IMAGEM,
      label: "Gemini 2.5 Flash Image — o padrão, mais barato",
      roles: ["image"],
    },
  ],
  openai: [
    // Texto do GPT pela chave. IDs conferidos na página de modelos da OpenAI em
    // 14/11/2026 (developers.openai.com/api/docs/models e a página de cada um):
    // os quatro aceitam v1/chat/completions (o endereço que _shared/llm.ts usa),
    // saída estruturada e imagem na entrada. Sem eles a pessoa conectava a chave
    // e só via "digite o nome do modelo".
    {
      value: "gpt-6.1-sol",
      label: "GPT-6.1 Sol — o padrão",
      roles: ["router", "generator", "judge", "voice_extractor"],
    },
    {
      value: "gpt-6.1-terra",
      label: "GPT-6.1 Terra — rápido, metade do preço",
      roles: ["router", "generator", "judge", "voice_extractor"],
    },
    {
      value: "gpt-6-luna",
      label: "GPT-6 Luna — o mais barato",
      roles: ["router", "generator", "judge", "voice_extractor"],
    },
    {
      value: "gpt-6-astra",
      label: "GPT-6 Astra — o mais capaz, o mais caro",
      roles: ["generator", "judge", "voice_extractor"],
    },
    {
      // ID conferido na página do modelo da OpenAI em 13/11/2026: gera e edita a
      // partir de foto (images/generations e images/edits). Preço só por token:
      // o custo antes de gerar segue "Sem estimativa".
      value: "gpt-image-2.6-flare",
      label: "GPT Image 2.6 Flare — rápido, edita a partir de foto",
      roles: ["image"],
    },
  ],
  // Grok (xAI) — IDs VERIFICADOS em docs.x.ai/docs/models em 2026-10-28:
  // grok-4.7 é o flagship (500k de contexto); grok-4.3 é o mais barato com
  // 1M de contexto. "grok-4" e "grok-4-fast" não constam mais na documentação
  // pública, por isso ficaram de fora — "Outro (digitar ID)" cobre.
  // Só chat: embeddings e imagem recusam o driver com mensagem clara.
  xai: [
    {
      value: "grok-4.7",
      label: "Grok 4.7 — o mais capaz",
      roles: ["router", "generator", "judge", "voice_extractor"],
    },
    {
      value: "grok-4.3",
      label: "Grok 4.3 — mais barato, contexto longo",
      roles: ["router", "generator", "judge", "voice_extractor"],
    },
    // Grok Imagine — ID verificado em docs.x.ai/docs/guides/image-generations
    { value: "grok-imagine-image-2.0", label: "Grok Imagine 2.0 — imagens", roles: ["image"] },
  ],
  // Claude pela chave de API (decisão do Samuel, 11/11/2026). IDs da família 5,
  // conferidos na referência da API em 11/11. Só texto: imagem e busca por
  // similaridade ficam com outro provedor.
  anthropic: [
    {
      value: "claude-opus-5-5",
      label: "Claude Opus 5.5 — o padrão",
      roles: ["router", "generator", "judge", "voice_extractor"],
    },
    {
      value: "claude-sonnet-5-5",
      label: "Claude Sonnet 5.5 — rápido, metade do preço",
      roles: ["router", "generator", "judge", "voice_extractor"],
    },
    {
      value: "claude-haiku-5-5",
      label: "Claude Haiku 5.5 — o mais barato",
      roles: ["router", "generator", "judge", "voice_extractor"],
    },
    {
      value: "claude-fable-5-2",
      label: "Claude Fable 5.2 — o mais capaz, o mais caro",
      roles: ["generator", "judge", "voice_extractor"],
    },
  ],
};

/**
 * Troca de IA num papel. Por padrão a IA de Texto também planeja (Planejador) e
 * revisa (Avaliador): quem escolhe Claude ou GPT espera a peça inteira nele
 * (decisão do Samuel, 12/11/2026). Os dois continuam editáveis um a um em
 * Ajustes › IA; só a troca do Texto os leva junto.
 */
export function trocarIa(
  providers: AiProviders,
  role: AiRole,
  config: AiProviderConfig,
): AiProviders {
  const next: AiProviders = { ...providers, [role]: config };
  if (role !== "generator") return next;
  for (const junto of ["router", "judge"] as const) {
    const serve = modelsFor(config.driver, junto).some((m) => m.value === config.model);
    // ID digitado em "Outro modelo" (fora da lista do provedor): vale nos três
    // papéis, como a tela diz ("Texto, planejamento e revisão: …")
    const naLista = MODELS_BY_DRIVER[config.driver].some((m) => m.value === config.model);
    // modelo da lista que não serve ao papel (ex.: Fable no planejamento): o primeiro do mesmo provedor que serve
    const model =
      serve || !config.model || !naLista
        ? config.model
        : (modelsFor(config.driver, junto)[0]?.value ?? config.model);
    next[junto] = { driver: config.driver, model };
  }
  return next;
}

/** Opções válidas para o par (driver, papel). */
export function modelsFor(driver: AiDriver, role: AiRole): ModelOption[] {
  return MODELS_BY_DRIVER[driver].filter((m) => !m.roles || m.roles.includes(role));
}
