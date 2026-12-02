import { assert } from 'jsr:@std/assert@1';

import { buildSceneDirectorMessages } from '../../../functions/_shared/prompts/scene-director.ts';

Deno.test('cenas: a paleta da marca não entra no prompt (a marca nunca muda a imagem)', () => {
  const input = {
    beats: [],
    sentences: [{ beat_index: 0, sentence_index: 0, text: 'Olá.' }],
    idea: 'banho de cachorro',
    persona: {},
    has_avatar: false,
    shots_per_beat_max: 3,
    // kit antigo com paleta: mesmo que chegue, não pode aparecer
    palette: { primary: '#2B6E6B' },
  } as unknown as Parameters<typeof buildSceneDirectorMessages>[0];
  const texto = buildSceneDirectorMessages(input).map((m) => m.content).join('\n');
  assert(!/Paleta da marca|#2B6E6B/i.test(texto));
});

Deno.test('scene director: voz da marca desligada tira quem fala e o público da marca', () => {
  const base = {
    beats: [], sentences: [], idea: 'x', has_avatar: false, shots_per_beat_max: 3,
    persona: { identity: { name: 'Ana', role: 'nutri', audience: 'mães' } },
  };
  // deno-lint-ignore no-explicit-any
  const ligada = buildSceneDirectorMessages(base as any).map((m) => m.content).join('\n');
  if (!ligada.includes('Persona: Ana') || !ligada.includes('Público: mães')) throw new Error('ligada perdeu a persona');
  // deno-lint-ignore no-explicit-any
  const desligada = buildSceneDirectorMessages({ ...base, persona: null } as any).map((m) => m.content).join('\n');
  if (desligada.includes('Persona:') || desligada.includes('Público: mães')) throw new Error('desligada levou a persona');
});
