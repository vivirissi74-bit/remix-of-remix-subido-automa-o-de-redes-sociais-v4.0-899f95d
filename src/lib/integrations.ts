// Catálogo das integrações: o que cada serviço faz pelo usuário, quando ele vai
// precisar dele e o que é pedido para conectar. É a fonte única da grade de
// integrações (onboarding, Ajustes › IA e Ajustes › Integrações): texto e campos
// moram aqui, a tela só desenha.

import type { BrandName } from "@/lib/brands";
import type { StorableSecretName } from "@/hooks/use-app-settings";

export type IntegrationId =
  | "lovable"
  | "openai"
  | "xai"
  | "anthropic"
  | "zernio"
  | "higgsfield"
  | "elevenlabs"
  | "replicate"
  | "heygen"
  | "render_worker"
  | "apify"
  | "treg";

export interface IntegrationField {
  name: StorableSecretName;
  label: string;
  placeholder: string;
  /** Mascarado na tela e nunca lido de volta. */
  secret: boolean;
  /** Pode ficar em branco (ex.: ID da voz). */
  optional?: boolean;
  help?: string;
}

export interface Integration {
  id: IntegrationId;
  brand: BrandName;
  name: string;
  /** Uma linha: o que o usuário ganha com ele. */
  purpose: string;
  /** Quando ele vai precisar — aparece no modal. */
  when: string;
  /** builtin = já vem ligado · key = cola a chave · oauth = autoriza no site. */
  kind: "builtin" | "key" | "oauth";
  fields?: IntegrationField[];
  /** Onde pegar a chave. */
  keyUrl?: string;
  /** Aviso ou próximo passo depois de conectar. */
  note?: string;
  /** O que para de funcionar ao desconectar: vai na confirmação do "Desconectar". */
  whenOff?: string;
  /** Só fica pronto quando estes também estão ligados. */
  requires?: IntegrationId[];
}

export const INTEGRATIONS: Integration[] = [
  {
    id: "lovable",
    brand: "lovable",
    // na tela é o MODELO que importa (pergunta do Diego, 11/11: "qual IA?")
    name: "Gemini · já incluso",
    purpose: "Gemini 3.8 Flash para texto, Gemini 2.5 Flash Image para imagem. Sem chave.",
    when: "Já está ligado e usa os créditos de IA do Lovable. Custa até 8× mais do que usar a sua própria chave de IA; para pagar menos, conecte a sua chave da OpenAI. O Claude trabalha pelo conector, com a sua assinatura.",
    kind: "builtin",
  },
  {
    id: "openai",
    brand: "openai",
    name: "OpenAI",
    purpose: "Alternativa para texto, imagem e pesquisa web.",
    when: "Quando preferir o GPT ou quiser gerar imagens com a sua conta.",
    kind: "key",
    fields: [
      {
        name: "OPENAI_API_KEY",
        label: "Chave de API",
        placeholder: "Cole aqui a chave (sk-…)",
        secret: true,
      },
    ],
    keyUrl: "https://platform.openai.com/api-keys",
    note: "Depois, escolha “OpenAI” em Ajustes › IA para as etapas que quiser.",
    whenOff:
      "As etapas que usam a OpenAI param de funcionar até você escolher outro provedor em Ajustes › IA.",
  },
  {
    id: "anthropic",
    brand: "claude",
    name: "Claude · chave de API",
    purpose: "Sua chave da Anthropic para escrever e avaliar textos com o Claude.",
    when: "Quando preferir o Claude pagando por uso. Só texto: imagem e busca ficam com outro provedor. Quem tem assinatura do Claude pode usar o conector: ele usa a assinatura, sem chave de API.",
    kind: "key",
    fields: [
      {
        name: "ANTHROPIC_API_KEY",
        label: "Chave de API",
        placeholder: "Cole aqui a chave (sk-ant-…)",
        secret: true,
      },
    ],
    keyUrl: "https://platform.claude.com/settings/keys",
    note: "Depois, escolha um modelo do Claude em Ajustes › IA para as etapas que quiser.",
    whenOff:
      "As etapas que usam o Claude pela chave param até você escolher outro provedor em Ajustes › IA. O conector do Claude não muda.",
  },
  {
    id: "xai",
    brand: "xai",
    name: "Grok (xAI)",
    purpose: "Sua chave da xAI para gerar e avaliar textos com o Grok.",
    when: "Quando preferir o Grok. Só texto: imagens ficam com outro provedor.",
    kind: "key",
    fields: [{ name: "XAI_API_KEY", label: "Chave de API", placeholder: "xai-…", secret: true }],
    keyUrl: "https://console.x.ai",
    note: "Depois, escolha “Grok (xAI)” em Ajustes › IA para as etapas que quiser.",
  },
  // Tavily e Firecrawl saíram do app em 24/11/2026 (decisão do Samuel de 19/11:
  // integração fora do onboarding sai). O servidor segue aceitando a chave que
  // uma instância antiga já tinha salva (store-secret, _shared/web-search.ts).
  {
    id: "apify",
    brand: "apify",
    name: "Apify",
    purpose: "Opcional. Lê os perfis dos concorrentes no Instagram, com métricas.",
    when: "Quando quiser comparar seus resultados com o mercado. Gasta créditos da sua conta Apify.",
    kind: "key",
    fields: [
      { name: "APIFY_TOKEN", label: "Chave de API", placeholder: "apify_api_…", secret: true },
    ],
    keyUrl: "https://console.apify.com/account/integrations",
    note: "Depois, em Desempenho, adicione os concorrentes.",
  },
  {
    id: "treg",
    brand: "treg",
    name: "Treg AI",
    purpose: "Lê o Instagram da sua marca, os concorrentes e os posts que viram modelo.",
    when: "É a leitura de redes do app: o perfil da marca, os perfis do Mercado e o post que você cola no Criar. Cada perfil lido custa cerca de US$ 0,003 do saldo da sua conta Treg; cada post, cerca de US$ 0,001.",
    kind: "key",
    fields: [
      {
        name: "TREG_API_TOKEN",
        label: "Chave de API",
        placeholder: "Cole aqui a chave da sua conta Treg",
        secret: true,
      },
    ],
    keyUrl: "https://treg.to/app",
    note: "Depois, cole o link de um post no Criar.",
    whenOff:
      "O app para de ler perfis e posts do Instagram: a marca, os concorrentes e os posts que viram modelo.",
  },
  {
    id: "zernio",
    brand: "zernio",
    name: "Zernio",
    purpose: "Publica e agenda as peças nas redes.",
    when: "Quando quiser publicar direto da Biblioteca. Sem ele, as peças ficam prontas aqui para você copiar.",
    kind: "key",
    fields: [
      {
        name: "ZERNIO_API_KEY",
        label: "Chave de API",
        placeholder: "Cole aqui a chave (sk_…)",
        secret: true,
      },
    ],
    keyUrl: "https://zernio.com/dashboard/api-keys",
    note: "Depois, adicione suas contas (Instagram, TikTok…) em Contas.",
    whenOff:
      "O app para de publicar, agendar e ler os resultados das redes até você conectar de novo.",
  },
  {
    id: "higgsfield",
    brand: "higgsfield",
    name: "Higgsfield",
    purpose: "Cenas do vídeo no Cinema Studio.",
    // o servidor gera pela chave (_shared/hf-api.ts); a montagem fica com o Claude da pessoa
    when: "Quando quiser as cenas do vídeo pelo Higgsfield. Cada geração gasta o saldo da sua conta da API.",
    kind: "key",
    fields: [
      {
        name: "HIGGSFIELD_API_KEY",
        label: "Chave da API",
        placeholder: "Cole aqui no formato id:segredo",
        secret: true,
        help: "No console da API do Higgsfield (open.higgsfield.ai). Cole o Key ID e o Secret juntos, separados por dois-pontos.",
      },
    ],
    keyUrl: "https://open.higgsfield.ai",
    whenOff: "As cenas de vídeo pelo Higgsfield param de ser geradas.",
  },
  {
    id: "elevenlabs",
    brand: "elevenlabs",
    name: "ElevenLabs",
    purpose: "Narração em voz para os vídeos.",
    when: "Quando o vídeo tiver narração, trilha ou legenda, ou usar uma voz de Marca › Vozes.",
    kind: "key",
    fields: [
      {
        name: "ELEVEN_API_KEY",
        label: "Chave de API",
        placeholder: "Cole aqui a chave (sk_…)",
        secret: true,
        help: "No painel da ElevenLabs, em Developers › API Keys.",
      },
      // O ID da voz saiu daqui (pedido do Samuel, 11/11/2026): conectar é só a
      // chave. A voz se escolhe em Marca › Vozes; sem escolha, vale a padrão.
    ],
    keyUrl: "https://elevenlabs.io/app/developers/api-keys",
    whenOff: "Os vídeos saem sem narração e as vozes criadas na ElevenLabs param de funcionar.",
  },
  {
    id: "heygen",
    brand: "heygen",
    name: "HeyGen",
    purpose: "Avatares que falam, troca de fala e tradução com a boca sincronizada.",
    when: "Quando for melhorar um vídeo com fala nova ou tradução. Gasta créditos da sua conta HeyGen.",
    kind: "key",
    fields: [
      {
        name: "HEYGEN_API_KEY",
        label: "Chave de API",
        placeholder: "Cole aqui a chave da HeyGen",
        secret: true,
        help: "No painel da HeyGen, em Developers › API keys.",
      },
    ],
    keyUrl: "https://platform.heygen.com/api-keys",
    whenOff: "Os vídeos com apresentador, a troca de fala e a tradução param de ser gerados.",
  },
  {
    id: "replicate",
    brand: "replicate",
    name: "Replicate",
    purpose: "Modelos de vídeo e imagem, o retrato do apresentador e a amostra de voz.",
    when: "Quando quiser gerar com modelos alternativos. Gasta créditos da sua conta Replicate.",
    kind: "key",
    fields: [
      {
        name: "REPLICATE_API_TOKEN",
        label: "Chave de API",
        placeholder: "Cole aqui o token (r8_…)",
        secret: true,
      },
    ],
    keyUrl: "https://replicate.com/account/api-tokens",
    note: "O aviso de conclusão dos vídeos liga sozinho com a chave.",
    whenOff: "Os modelos de vídeo e imagem do Replicate param de ser gerados.",
  },
  // O cartão "Claude · editor de vídeo" saiu em 24/11/2026: era inclusa só de
  // fachada (selo "Ativo" fixo, sem ação, sem ler o conector) e repetia o bloco
  // "Claude · conector personalizado", no fim de Integrações, que é por onde o
  // Claude edita e monta os vídeos.
  {
    id: "render_worker",
    brand: "modal",
    name: "Render de vídeo",
    purpose: "Coloca títulos, cards, tela dividida e música no vídeo.",
    when: "Quando pedir efeitos de movimento no “O que mudar neste vídeo”. O serviço roda na sua conta da Modal.",
    kind: "key",
    fields: [
      {
        name: "RENDER_WORKER_URL",
        label: "Endereço do worker",
        placeholder: "https://….modal.run",
        secret: false,
      },
      {
        name: "RENDER_WORKER_TOKEN",
        label: "Token",
        placeholder: "Token ID.Token Secret",
        secret: true,
      },
    ],
    keyUrl: "https://modal.com/settings",
  },
];

export const INTEGRATION_BY_ID: Record<IntegrationId, Integration> = Object.fromEntries(
  INTEGRATIONS.map((item) => [item.id, item]),
) as Record<IntegrationId, Integration>;

// O Claude da assinatura entra pelo conector "Conectar ao Claude", no fim de Integrações.
export const AI_INTEGRATION_IDS: IntegrationId[] = ["lovable", "openai", "anthropic"];

/**
 * Algo já dispara a edição automática? Falso esconde "Claude edita antes de
 * entregar": a chave grava, mas nada a lê até alguém chamar `tick` da edge
 * `video-edit` por agendamento (docs/hub-motor-contratos.md §11.7).
 */
export const VIDEO_EDIT_AUTO_LIVE = false;

/** Grupos na ordem em que aparecem (onboarding e Ajustes › Integrações). */
export const INTEGRATION_GROUPS: { title: string; ids: IntegrationId[] }[] = [
  // O Apify saiu da lista em 11/11/2026: o Treg AI lê os mesmos perfis. A
  // definição fica, para a instância que já tinha o token.
  { title: "Inteligência", ids: [...AI_INTEGRATION_IDS, "treg"] },
  { title: "Vídeo e voz", ids: ["higgsfield", "elevenlabs", "replicate", "heygen"] },
  { title: "Publicação", ids: ["zernio"] },
];

/** Os cartões da grade, na ordem da tela: é o que a contagem "N de X prontas" conta. */
export const INTEGRATION_IDS_NA_TELA: IntegrationId[] = INTEGRATION_GROUPS.flatMap(
  (group) => group.ids,
);

/**
 * "N de X prontas" de Ajustes › Integrações: X é o número de cartões da grade;
 * pronta é a conectada ou a inclusa. Enquanto alguma confere, `carregando`.
 */
export function resumoDasIntegracoes(statusOf: (item: Integration) => string): {
  prontas: number;
  total: number;
  carregando: boolean;
} {
  const statuses = INTEGRATION_IDS_NA_TELA.map((id) => statusOf(INTEGRATION_BY_ID[id]));
  return {
    prontas: statuses.filter((status) => status === "on" || status === "builtin").length,
    total: statuses.length,
    carregando: statuses.includes("loading"),
  };
}

/**
 * O estado do cartão do Higgsfield pela mesma consulta de Vídeos › Novo (`useEngineStatus`):
 * o status do servidor (`higgsfield-oauth`), que conta a chave da API e o login antigo. Pela
 * chave, a que o provedor recusou não é "Conectado" (`recusada`, de `estadoDaChaveSalva`).
 */
export function statusDoHiggsfield(
  consulta: {
    isLoading: boolean;
    isError: boolean;
    data?: { connected?: boolean; via?: "key" | "login" } | null;
  },
  recusada: "expirada" | "recusada" | null,
): "loading" | "unknown" | "off" | "on" | "expirada" | "recusada" {
  if (consulta.isLoading) return "loading";
  if (consulta.isError) return "unknown";
  if (!consulta.data?.connected) return "off";
  if (consulta.data.via !== "login" && recusada) return recusada;
  return "on";
}
