// _shared/precos-ia.ts — preço dos modelos de texto e de imagem pela chave
// (19/11/2026). Mesma regra do catálogo de vídeo: um modelo só entra com o
// preço conferido na página oficial do provedor, com a data da conferência.
// Modelo fora daqui (ou digitado em 'Outro'): 'Sem estimativa'.
//
// Puro e sem dependência: a tela (custo antes do Gerar, Produção) e o servidor
// (saga, custo acertado pelos tokens de cada etapa) leem daqui. Fica fora de
// llm.ts de propósito: mexer lá pede deploy de quase todas as funções.
//
// Preços em dólar, faixa padrão, contexto curto (o app manda prompts bem abaixo
// dos limites de faixa: 100k no Haiku 5.5, 200k no Grok, 272k na OpenAI).
// A IA inclusa (driver lovable-gateway) não tem preço em dólar: usa os créditos
// de IA do Lovable do workspace, e a tela diz isso.

export const PRECOS_CONFERIDOS_EM = '2026-11-19';

export interface PrecoTexto {
  /** US$ por 1M tokens de entrada */
  entrada: number;
  /** US$ por 1M tokens de saída */
  saida: number;
  fonte: string;
}

export interface PrecoImagem {
  /** US$ por imagem gerada; null = cobrado só por token, sem preço por imagem conferido */
  porImagem: number | null;
  fonte: string;
}

const OPENAI = 'https://developers.openai.com/api/docs/pricing';
const XAI = 'https://docs.x.ai/docs/models';
const ANTHROPIC = 'https://platform.claude.com/docs/en/about-claude/pricing';

/** Texto, por driver e modelo (IDs exatos de MODELS_BY_DRIVER em use-app-settings.ts). */
export const PRECOS_TEXTO: Record<string, Record<string, PrecoTexto>> = {
  openai: {
    'gpt-6.1-sol': { entrada: 2, saida: 10, fonte: OPENAI },
    'gpt-6.1-terra': { entrada: 1, saida: 5, fonte: OPENAI },
    'gpt-6-luna': { entrada: 0.1, saida: 0.5, fonte: OPENAI },
    'gpt-6-astra': { entrada: 10, saida: 50, fonte: OPENAI },
  },
  xai: {
    'grok-4.7': { entrada: 2, saida: 6, fonte: XAI },
    'grok-4.3': { entrada: 1.25, saida: 2.5, fonte: XAI },
  },
  anthropic: {
    'claude-opus-5-5': { entrada: 4, saida: 20, fonte: ANTHROPIC },
    'claude-sonnet-5-5': { entrada: 2, saida: 10, fonte: ANTHROPIC },
    'claude-haiku-5-5': { entrada: 0.1, saida: 0.5, fonte: ANTHROPIC },
    'claude-fable-5-2': { entrada: 8, saida: 40, fonte: ANTHROPIC },
  },
};

/**
 * Imagem, por driver e modelo. O GPT Image 2.6 Flare cobra só por token
 * (saída de imagem US$ 30 por 1M) e a OpenAI não publica quantos tokens sai
 * cada imagem dele: fica sem preço por imagem até ser medido numa geração real.
 */
export const PRECOS_IMAGEM: Record<string, Record<string, PrecoImagem>> = {
  openai: {
    'gpt-image-2.6-flare': { porImagem: null, fonte: OPENAI },
  },
  xai: {
    'grok-imagine-image-2.0': { porImagem: 0.04, fonte: XAI },
  },
};

export interface ModeloIa {
  driver: string;
  model: string;
}

export function incluso(cfg: ModeloIa | null | undefined): boolean {
  return (cfg?.driver ?? 'lovable-gateway') === 'lovable-gateway';
}

/** O nome que a API devolve pode vir com data no fim ("claude-sonnet-5-5-20261101"). */
function semData(model: string): string {
  return model.trim().replace(/-\d{8}$/, '');
}

export function precoTexto(cfg: ModeloIa | null | undefined): PrecoTexto | null {
  if (!cfg || incluso(cfg)) return null;
  const tabela = PRECOS_TEXTO[cfg.driver];
  return tabela?.[cfg.model.trim()] ?? tabela?.[semData(cfg.model)] ?? null;
}

export function precoImagem(cfg: ModeloIa | null | undefined): number | null {
  if (!cfg || incluso(cfg)) return null;
  return PRECOS_IMAGEM[cfg.driver]?.[cfg.model.trim()]?.porImagem ?? null;
}

/** Custo em dólar de uma chamada de texto pelos tokens; null sem preço conferido. */
export function custoDosTokens(
  cfg: ModeloIa | null | undefined,
  entrada: number,
  saida: number,
): number | null {
  const p = precoTexto(cfg);
  if (!p) return null;
  return (Math.max(0, entrada) * p.entrada + Math.max(0, saida) * p.saida) / 1_000_000;
}
