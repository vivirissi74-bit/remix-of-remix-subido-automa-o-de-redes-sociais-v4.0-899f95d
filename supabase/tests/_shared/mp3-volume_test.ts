import { assertAlmostEquals, assertEquals } from 'jsr:@std/assert@1';

import { fimDaVozS, medirAmostras, passosPara } from '../../functions/_shared/mp3-volume.ts';

const SR = 44100;
const seno = (amp: number, s: number) =>
  Float32Array.from({ length: Math.round(SR * s) }, (_, i) => amp * Math.sin((2 * Math.PI * 440 * i) / SR));

Deno.test('medirAmostras: RMS e pico de um seno (−3 dB do pico)', () => {
  const m = medirAmostras([seno(0.5, 2)], SR)!;
  assertAlmostEquals(m.picoDb, 20 * Math.log10(0.5), 0.05);
  assertAlmostEquals(m.rmsDb, 20 * Math.log10(0.5) - 3.01, 0.05);
});

Deno.test('medirAmostras: silêncio fica fora da média (porta de −60 dBFS)', () => {
  const som = seno(0.5, 1);
  const comSilencio = new Float32Array(som.length * 3);
  comSilencio.set(som, 0);
  const m = medirAmostras([comSilencio], SR)!;
  // a janela da borda (meio som, meio silêncio) entra: fica até ~1 dB abaixo
  assertAlmostEquals(m.rmsDb, 20 * Math.log10(0.5) - 3.01, 1);
  assertEquals(medirAmostras([new Float32Array(SR)], SR), null);
});

Deno.test('passosPara: alvo, limite de pico e sem medida', () => {
  const opts = { picoMaxDb: -1, min: -12, max: 12, semMedida: 0 };
  // trilha a −42 com pico −7,6: o alvo pediria +8 passos; o pico deixa só 4
  assertEquals(passosPara({ rmsDb: -42.4, picoDb: -7.6 }, -30, opts), 4);
  // trilha a −28 com pico −11,2: −1 passo
  assertEquals(passosPara({ rmsDb: -28, picoDb: -11.2 }, -30, opts), -1);
  assertEquals(passosPara(null, -30, opts), 0);
  // fala a −17 com pico −1,3 rumo a −12,4: o alvo pediria 3 passos, o pico (até +3) deixa 2
  assertEquals(passosPara({ rmsDb: -17, picoDb: -1.3 }, -12.4, { picoMaxDb: 3, min: -8, max: 10, semMedida: 3 }), 2);
});

Deno.test('fimDaVozS: fim da voz mais a folga, ignorando o silêncio do fim', () => {
  const voz = seno(0.3, 1.5);
  const comSilencio = new Float32Array(Math.round(SR * 4));
  comSilencio.set(voz, 0);
  const fim = fimDaVozS(comSilencio, SR)!;
  assertAlmostEquals(fim, 1.5 + 0.15, 0.06);
  assertEquals(fimDaVozS(new Float32Array(SR), SR), null);
  // voz até o fim: nunca passa da duração
  assertAlmostEquals(fimDaVozS(seno(0.3, 2), SR)!, 2, 1e-9);
});
