// _shared/seguir-marca.ts — "Seguir a voz da marca" (decisão do Samuel, 12/11/2026).
//
// A marca é OPÇÃO de quem escreve o pedido: desligada, vale o tom do pedido; ligada,
// entra a voz da marca (Persona, estratégia, vocabulário, CTAs da lista, tese).
// Com ela desligada continuam valendo as regras do produto (não inventar número,
// fonte ou citação) e o que a marca PROÍBE (palavras e CTAs proibidos), que pode ser
// termo jurídico ou de risco.
//
// Onde ninguém escreve o tom (automação diária, conector, teste de tom, peças antigas)
// a flag não vem: AUSENTE = SEGUE A MARCA. Só a tela manda `false`.

import type { GuardrailsContent } from './types.ts';

/** Lê a escolha gravada no job (`timings.seguir_marca`); ausente = segue a marca. */
export function seguirMarcaDoJob(job: { timings?: unknown } | null | undefined): boolean {
  const t = job?.timings;
  if (!t || typeof t !== 'object') return true;
  return (t as Record<string, unknown>).seguir_marca !== false;
}

/** Lê a escolha de um corpo de requisição; ausente = `padrao`. */
export function seguirMarcaDoCorpo(valor: unknown, padrao = true): boolean {
  return typeof valor === 'boolean' ? valor : padrao;
}

/**
 * Guardrails sem o que é estilo da marca: ficam só palavras e CTAs proibidos (e o
 * que é regra do produto: hashtag, emoji, nota de corte). Sai pontuação e metáfora
 * proibidas, a lista de CTAs permitidos (a regra "o CTA tem de vir da lista"), a
 * rubrica de QA da marca e o teto do vocabulário da marca.
 */
export function guardrailsSemEstilo(g: GuardrailsContent): GuardrailsContent {
  const overrides: GuardrailsContent['channel_scope_overrides'] = {};
  for (const [canal, o] of Object.entries(g.channel_scope_overrides ?? {})) {
    if (o?.banned_words?.length) {
      (overrides as Record<string, { banned_words?: string[] }>)[canal] = { banned_words: o.banned_words };
    }
  }
  return {
    ...g,
    banned_punctuation: [],
    banned_metaphors: [],
    allowed_ctas: [],
    channel_scope_overrides: overrides,
    qa_rubric: {},
    dosage_rules: { ...g.dosage_rules },
  };
}

/** Frase para os prompts quando a marca está desligada. */
export const SEM_VOZ_DA_MARCA =
  'Tom e público vêm do pedido da pessoa. Não imite a voz da marca, não use o vocabulário, ' +
  'a tese nem os CTAs dela, a não ser que o pedido peça.';

// ── App neutro (F1 de docs/plano-multicontas.md, decisão do Samuel, 22/11/2026) ──
//
// O Criar não lê mais a marca: nem Persona, bandeira e léxico, nem as regras
// (guardrails) da marca. As palavras e CTAs proibidos da marca deixam de valer.
// No lugar de guardrails.content entram só as regras do produto, fixas aqui:
// - não inventar número, fonte nem citação (vem dos prompts de grounding);
// - hashtags só no campo de metadado do canal, até 3 (legenda);
// - emoji conforme o pedido: nenhum, a não ser que o pedido peça;
// - nota de corte do adapter de cada canal (sem nota da marca).

/** Quantas hashtags a legenda leva, no máximo (regra do produto). */
export const HASHTAGS_MAX = 3;

/** Emojis no corpo quando o pedido pede emoji. */
const EMOJI_MAX_PEDIDO = 3;

/** O pedido fala em emoji? ("use emojis", "com emoji", "emojis à vontade"…) */
export function pedidoPedeEmoji(pedido: string | null | undefined): boolean {
  if (!pedido) return false;
  const texto = pedido.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (/\bsem\s+emoj/.test(texto)) return false;
  return /\bemoj/.test(texto);
}

/**
 * As regras do produto no formato de guardrails: nenhuma lista da marca, hashtag só
 * em metadado, emoji conforme o pedido, nota de corte do adapter (sem `default`).
 */
export function regrasDoProduto(pedido?: string | null): GuardrailsContent {
  return {
    banned_punctuation: [],
    banned_words: [],
    banned_metaphors: [],
    banned_ctas: [],
    allowed_ctas: [],
    channel_scope_overrides: {},
    qa_rubric: {},
    approval_threshold: {},
    dosage_rules: {
      signature_lexicon_max_per_piece: 0,
      emoji_max: pedidoPedeEmoji(pedido) ? EMOJI_MAX_PEDIDO : 0,
      hashtag_policy: 'metadata_only',
      hashtag_max: HASHTAGS_MAX,
    },
  };
}
