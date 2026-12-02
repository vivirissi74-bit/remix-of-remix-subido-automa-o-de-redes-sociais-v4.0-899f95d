import { assert, assertEquals } from 'jsr:@std/assert@1';

import { guardrailsSemEstilo, seguirMarcaDoCorpo, seguirMarcaDoJob } from '../../functions/_shared/seguir-marca.ts';
import type { GuardrailsContent } from '../../functions/_shared/types.ts';

Deno.test('seguir a marca: ausente segue, só false desliga', () => {
  assertEquals(seguirMarcaDoJob(null), true);
  assertEquals(seguirMarcaDoJob({ timings: null }), true);
  assertEquals(seguirMarcaDoJob({ timings: { requested_channel_types: ['carousel'] } }), true);
  assertEquals(seguirMarcaDoJob({ timings: { seguir_marca: true } }), true);
  assertEquals(seguirMarcaDoJob({ timings: { seguir_marca: false } }), false);
  assertEquals(seguirMarcaDoCorpo(undefined), true);
  assertEquals(seguirMarcaDoCorpo(undefined, false), false);
  assertEquals(seguirMarcaDoCorpo(false), false);
  assertEquals(seguirMarcaDoCorpo('false'), true);
});

Deno.test('seguir a marca: desligada mantém só o que a marca proíbe', () => {
  const g: GuardrailsContent = {
    banned_punctuation: ['—'],
    banned_words: ['garantido'],
    banned_metaphors: ['virar a chave'],
    banned_ctas: ['compre já'],
    allowed_ctas: ['Agende pelo link'],
    channel_scope_overrides: { instagram_carousel: { banned_words: ['milagre'], allowed_ctas: ['Salve'] } },
    qa_rubric: { voz: 'soa como a dona' },
    approval_threshold: { default: 7 },
    dosage_rules: { signature_lexicon_max_per_piece: 2, emoji_max: 1, hashtag_policy: 'none' },
  };
  const s = guardrailsSemEstilo(g);
  assertEquals(s.banned_words, ['garantido']);
  assertEquals(s.banned_ctas, ['compre já']);
  assertEquals(s.channel_scope_overrides, { instagram_carousel: { banned_words: ['milagre'] } });
  assertEquals(s.allowed_ctas, []);
  assertEquals(s.banned_punctuation, []);
  assertEquals(s.banned_metaphors, []);
  assertEquals(s.qa_rubric, {});
  assertEquals(s.dosage_rules.emoji_max, 1);
  assert(g.allowed_ctas.length === 1, 'não muda o original');
});
