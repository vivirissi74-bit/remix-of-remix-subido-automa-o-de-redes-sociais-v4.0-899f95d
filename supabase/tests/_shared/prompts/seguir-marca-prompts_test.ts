// "Seguir a voz da marca" (12/11/2026): ligada, os prompts não mudam; desligada,
// saem persona, léxico, CTAs da lista, tese da marca, ICP e referências de estilo,
// e ficam as regras do produto e o que a marca proíbe.
import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';

import type {
  AngleOption,
  Classification,
  GuardrailsContent,
  PersonaContent,
  StrategyContent,
} from '../../../functions/_shared/types.ts';
import { compileGuardrails } from '../../../functions/_shared/prompts/compile.ts';
import { routerPrompt } from '../../../functions/_shared/prompts/router.ts';
import { generatorPrompt } from '../../../functions/_shared/prompts/generator.ts';
import { judgePrompt } from '../../../functions/_shared/prompts/judge.ts';
import { vereditoFinal } from '../../../functions/_shared/judge.ts';
import { lintText } from '../../../functions/_shared/linter.ts';
import { guardrailsSemEstilo } from '../../../functions/_shared/seguir-marca.ts';
import { carouselSystem } from '../../../functions/_shared/editorial-carousel.ts';

const persona: PersonaContent = {
  identity: { name: 'Marina Lobo', role: 'fundadora', positioning: 'POSICIONAMENTO-X', audience: 'PUBLICO-DA-MARCA' },
  credenciais: [{ claim: 'CRED-X', source: 'site' }],
  worldview: { summary: 'VISAO-X', theses: ['TESE-DA-PERSONA'] },
  tone_principles: ['TOM-DA-MARCA'],
  signature_lexicon: [{ term: 'alavanca', usage: 'sempre', max_per_piece: 1 }],
  calibration_heuristics: ['HEUR-X'],
  banlist: { ref: 'guardrails' },
  opinioes: [{ topic: 'IA', stance: 'OPINIAO-X' }],
  voice_checklist: ['CHECK-VOZ-X'],
  reference_examples: { good: [{ text: 'BOM-X', why: 'y' }], bad: [] },
};

const strategy: StrategyContent = {
  brand_promise: 'PROMESSA-X',
  theses: ['TESE-DA-ESTRATEGIA'],
  enemy: 'INIMIGO-X',
  safe_list: ['SEGURO-X'],
  icp: { perfil: 'ICP-PERFIL-X', desejos: ['DESEJO-X'] },
  editorial_stance: 'POSTURA-X',
  content_mix: { educativo: 0.6 },
  cta_repertoire: ['REPERTORIO-CTA-X'],
};

const guardrails: GuardrailsContent = {
  banned_punctuation: ['PONTO-BANIDO-X'],
  banned_words: ['garantido'],
  banned_metaphors: ['METAFORA-X'],
  banned_ctas: ['compre já'],
  allowed_ctas: ['CTA-PERMITIDO-X'],
  channel_scope_overrides: { instagram_carousel: { banned_words: ['milagre'], allowed_ctas: ['CTA-CANAL-X'] } },
  qa_rubric: { voz: 'RUBRICA-X' },
  approval_threshold: { default: 7 },
  dosage_rules: { signature_lexicon_max_per_piece: 2, emoji_max: 0, hashtag_policy: 'none' },
};

const classification: Classification = {
  format: 'carrossel',
  channel_types: ['instagram_carousel'],
  thesis: 'TESE-DO-BRIEFING',
  angles: [{ id: 'a1', title: 'Ângulo', hook: 'Hook' }],
  context_query: 'q',
  needs_angle_choice: false,
};
const angle: AngleOption = classification.angles[0];
const PEDIDO = 'Post divertido sobre café para universitários';

const MARCA = [
  'Marina Lobo', 'PUBLICO-DA-MARCA', 'TOM-DA-MARCA', 'alavanca', 'TESE-DA-PERSONA', 'CHECK-VOZ-X',
  'CTA-PERMITIDO-X', 'CTA-CANAL-X', 'PONTO-BANIDO-X', 'METAFORA-X', 'RUBRICA-X', 'BOM-X',
  'PROMESSA-X', 'TESE-DA-ESTRATEGIA', 'ICP-PERFIL-X', 'REPERTORIO-CTA-X', 'CONTRATO DE VOZ',
  'ESTRATÉGIA DA MARCA', 'léxico assinatura', 'CTAs permitidos',
];

function semMarca(text: string, onde: string) {
  for (const termo of MARCA) assert(!text.includes(termo), `${onde} não deveria ter "${termo}"`);
}

function comProibicoes(text: string, onde: string) {
  for (const termo of ['garantido', 'milagre', 'compre já', '[VERIFICAR', 'antítese']) {
    assertStringIncludes(text, termo, `${onde} deveria manter "${termo}"`);
  }
}

Deno.test('ligada: mandar true é o mesmo que não mandar, e a marca entra inteira', () => {
  const rIn = { prompt: PEDIDO, enabled_channel_types: ['instagram_carousel' as const], strategy, persona };
  assertEquals(routerPrompt({ ...rIn, seguir_marca: true }), routerPrompt(rIn));
  assertStringIncludes(routerPrompt(rIn).system, 'TESE-DA-ESTRATEGIA');
  const gIn = {
    persona, guardrails, classification, selected_angle: angle, context_blocks: [],
    style_refs: ['REF-ESTILO-X'], pedido: PEDIDO,
  };
  const g = generatorPrompt(gIn);
  assertEquals(generatorPrompt({ ...gIn, seguir_marca: true }), g);
  for (const termo of ['CONTRATO DE VOZ', 'alavanca', 'CTA-PERMITIDO-X', 'PONTO-BANIDO-X']) {
    assertStringIncludes(g.system, termo);
  }
  assertStringIncludes(g.user, 'REF-ESTILO-X');
  assert(!g.user.includes(PEDIDO), 'com a marca ligada o pedido não entra (como antes)');
  const jIn = {
    persona, guardrails, piece_text: 'peça', thesis: 't', selected_angle: angle, cutoff_score: 7,
    feedback_examples: [{ excerpt: 'FEED-X', verdict: 'approved' as const }], pedido: PEDIDO,
  };
  const j = judgePrompt(jIn);
  assertEquals(judgePrompt({ ...jIn, seguir_marca: true }), j);
  assertStringIncludes(j.system, 'RUBRICA-X');
  assertStringIncludes(j.system, 'ICP');
  assertStringIncludes(j.user, 'FEED-X');
  assertEquals(compileGuardrails(guardrails, { seguirMarca: true }), compileGuardrails(guardrails));
});

Deno.test('desligada: router sem estratégia, persona nem tese da marca', () => {
  const { system, user } = routerPrompt({
    prompt: PEDIDO,
    enabled_channel_types: ['instagram_carousel'],
    seguir_marca: false,
  });
  semMarca(system, 'router');
  assertStringIncludes(system, 'ideia que o próprio pedido sustenta');
  assertStringIncludes(system, 'Tom e público vêm do pedido');
  assertStringIncludes(user, PEDIDO);
});

Deno.test('desligada: gerador sem persona, léxico, CTA da lista nem referência de estilo', () => {
  const { system, user } = generatorPrompt({
    seguir_marca: false,
    pedido: PEDIDO,
    guardrails: guardrailsSemEstilo(guardrails),
    classification,
    selected_angle: angle,
    context_blocks: [],
    style_refs: ['REF-ESTILO-X'],
  });
  semMarca(system + user, 'gerador');
  assert(!user.includes('REF-ESTILO-X'));
  comProibicoes(system, 'gerador');
  assertStringIncludes(user, PEDIDO);
  assertStringIncludes(system, 'NUNCA invente número');
});

Deno.test('desligada: juiz julga para o público do pedido, sem voz nem feedback', () => {
  const { system, user } = judgePrompt({
    seguir_marca: false,
    pedido: PEDIDO,
    guardrails: guardrailsSemEstilo(guardrails),
    piece_text: 'peça',
    thesis: null,
    selected_angle: angle,
    cutoff_score: 7,
    feedback_examples: [{ excerpt: 'FEED-X', verdict: 'approved' }],
  });
  semMarca(system + user, 'juiz');
  assert(!user.includes('FEED-X'));
  assert(!system.includes('ICP'));
  assertStringIncludes(system, 'público que o PEDIDO DA PESSOA indica');
  assertStringIncludes(user, PEDIDO);
  comProibicoes(system, 'juiz');
});

Deno.test('desligada: voz não reprova; ligada continua reprovando', () => {
  const cru = {
    verdict: 'approve',
    score: 8,
    rules: ['novidade', 'aplicabilidade', 'proprietario', 'narrativa'].map((rule) => ({ rule, passed: true })),
    voice_pass: false,
    bridge_logical: true,
    diagnosis: [],
  };
  assertEquals(vereditoFinal(cru, 7).verdict, 'rewrite');
  const sem = vereditoFinal(cru, 7, false);
  assertEquals(sem.verdict, 'approve');
  assertEquals(sem.voice_pass, true);
  // as outras travas seguem valendo
  assertEquals(vereditoFinal({ ...cru, score: 5 }, 7, false).verdict, 'rewrite');
});

Deno.test('desligada: linter ainda barra palavra e CTA proibidos, e não exige CTA da lista', () => {
  const g = guardrailsSemEstilo(guardrails);
  const proibido = lintText({ text: 'Resultado garantido.', guardrails: g, cta: 'compre já' });
  assert(!proibido.passed);
  assert(proibido.violations.some((v) => v.rule === 'banned_words'));
  assert(proibido.violations.some((v) => v.rule === 'banned_ctas'));
  const canal = lintText({ text: 'Um milagre.', guardrails: g, channel_type: 'instagram_carousel' });
  assert(canal.violations.some((v) => v.rule === 'banned_words'));
  const livre = lintText({ text: 'Texto limpo METAFORA-X.', guardrails: g, cta: 'Me conta nos comentários' });
  assert(livre.passed, JSON.stringify(livre.violations));
});

Deno.test('carrossel editorial: fecho na voz da marca só quando ela está ligada', () => {
  assertStringIncludes(carouselSystem(), 'na voz da marca');
  assert(!carouselSystem(false).includes('voz da marca'));
  assertStringIncludes(carouselSystem(false), 'no tom do conteúdo');
});

// Teste real de 12/11/2026: com a marca desligada, o funil ainda obrigava o case do
// acervo (pet shop) num pedido de outro assunto e a oferta da marca no fecho.
const OBRIGACOES_DA_MARCA = [
  'vinda do contexto selecionado',
  'fonte do contexto selecionado',
  'CONTEXTO SELECIONADO',
  'aterrissa na oferta',
  'chegando à oferta',
  'allowed_ctas',
  'tese da marca',
  'Sem número verificável na camada 6',
];

Deno.test('desligada: acervo é fonte, não obrigação; prova pode ser exemplo; fecho sem oferta', () => {
  const blocos = [{ item_id: 'case-1', title: 'Case pet shop', kind: 'case' as const, content: '@meuqueridopetshop cresceu 40%' }];
  const g = generatorPrompt({
    seguir_marca: false,
    pedido: PEDIDO,
    guardrails: guardrailsSemEstilo(guardrails),
    classification,
    selected_angle: angle,
    context_blocks: blocos,
  });
  const j = judgePrompt({
    seguir_marca: false,
    pedido: PEDIDO,
    guardrails: guardrailsSemEstilo(guardrails),
    piece_text: 'peça',
    thesis: null,
    selected_angle: angle,
    case_block: blocos[0],
    cutoff_score: 7,
  });
  for (const [onde, texto] of [['gerador', g.system + g.user], ['juiz', j.system + j.user]] as const) {
    for (const termo of OBRIGACOES_DA_MARCA) assert(!texto.includes(termo), `${onde} não deveria ter "${termo}"`);
    assertStringIncludes(texto, 'exemplo');
    assertStringIncludes(texto, 'próximo passo concreto');
    assertStringIncludes(texto, '[VERIFICAR');
  }
  assertStringIncludes(g.user, 'FONTE, não obrigação');
  assertStringIncludes(g.user, '@meuqueridopetshop'); // o material segue disponível
  assertStringIncludes(g.system, 'IGNORE');
  assertStringIncludes(j.system, 'NÃO reprove por a peça não usar o material');
  assertStringIncludes(j.system, 'REPROVE número, nome, cliente, data ou resultado inventado');
});

Deno.test('ligada: funil e prompts seguem exigindo o contexto selecionado e a oferta', () => {
  const g = generatorPrompt({ persona, guardrails, classification, selected_angle: angle, context_blocks: [] });
  const j = judgePrompt({ persona, guardrails, piece_text: 'p', thesis: null, selected_angle: angle, cutoff_score: 7 });
  for (const texto of [g.system + g.user, j.system]) {
    assertStringIncludes(texto, 'vinda do contexto selecionado');
    assertStringIncludes(texto, 'allowed_ctas');
  }
  assertStringIncludes(j.system, 'aterrissa na oferta');
});
