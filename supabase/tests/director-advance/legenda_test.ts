// O bloco de legendas do index.ts (buildAss e companhia), extraído tal-qual como o comentário dele
// prevê: a saída do fluxo de hoje (tela padrão, vertical) não muda, e a tela horizontal mantém as
// proporções. Sem rede.
//   bunx deno test --allow-all supabase/tests/director-advance/legenda_test.ts
import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';

type Palavra = { text: string; start: number; end: number };
type Bloco = {
  buildAss(words: Palavra[], cfg: unknown, tela?: { w: number; h: number }): string;
  captionCfg(config: Record<string, unknown>): unknown;
  escalaDaLegenda(tela: { w: number; h: number }): { escala: number; maisPalavras: number };
};

async function bloco(): Promise<Bloco> {
  const fonte = await Deno.readTextFile(new URL('../../functions/director-advance/index.ts', import.meta.url));
  const ini = fonte.indexOf('// ── legendas');
  const fim = fonte.indexOf('// ── /legendas');
  assert(ini > 0 && fim > ini, 'o bloco de legendas mudou de marca no index.ts');
  const tmp = await Deno.makeTempFile({ suffix: '.ts' });
  await Deno.writeTextFile(tmp, fonte.slice(ini, fim) + '\nexport { buildAss, captionCfg, escalaDaLegenda };\n');
  return await import('file://' + tmp) as Bloco;
}

const PALAVRAS: Palavra[] = [
  { text: 'Adeus,', start: 0, end: 0.4 }, { text: 'almofadas', start: 0.45, end: 1.1 },
  { text: 'destruídas.', start: 1.15, end: 1.9 }, { text: 'Oi', start: 3, end: 3.2 }, { text: 'tudo', start: 3.25, end: 3.5 },
  { text: 'bem?', start: 3.55, end: 3.9 }, { text: 'Teste', start: 4.0, end: 4.3 }, { text: 'com', start: 4.31, end: 4.33 },
  { text: 'chaves{}', start: 4.4, end: 4.8 },
];

/** Impressões (sha-256, 8 bytes) do ASS antes do parâmetro de tela (commit 1eccfbc), por estilo e posição. */
const ANTES: Record<string, string> = {
  'caps/bottom': 'b8191ffe19fa328b',
  'caps/center': '551de56c7fb4bbe8',
  'caps/top': 'd44c3dc93dce2e2f',
  'karaoke/bottom': 'd373f7ba82200b15',
  'karaoke/center': '8ae5c88e2e8ebc9f',
  'karaoke/top': '154abd1009ddf990',
  'build/bottom': '62370e89fb3bd48b',
  'build/center': '406c9c4494f5e98c',
  'build/top': '9c38db6cf43c8949',
  'pop/bottom': '55415f3b88c2ddda',
  'pop/center': '0fac60b1521a7a76',
  'pop/top': 'ce209e40af3b99f9',
  'box/bottom': '9980813daa9c56df',
  'box/center': '2da6a75284a9f9d8',
  'box/top': '4d3e1ae34603d4ad',
  'neon/bottom': '9f07535c49acdaeb',
  'neon/center': '17a14876687b02a7',
  'neon/top': '73bfff2410fa2ce5',
  'minimal/bottom': '00ee5723cb0eb7f5',
  'minimal/center': '61bf0b1a87705307',
  'minimal/top': '2c86f7601421c5b4',
};

async function impressao(texto: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto)));
  return Array.from(h.slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.test('buildAss sem tela: o ASS do fluxo de hoje é o mesmo de antes, byte a byte, em todo estilo e posição', async () => {
  const m = await bloco();
  for (const [chave, esperada] of Object.entries(ANTES)) {
    const [style, position] = chave.split('/');
    const cfg = m.captionCfg({ captions_style: style, captions_position: position, captions_accent: '#12AB9F' });
    assertEquals(await impressao(m.buildAss(PALAVRAS, cfg)), esperada, chave);
    // a tela padrão escrita é a mesma coisa
    assertEquals(m.buildAss(PALAVRAS, cfg, { w: 1080, h: 1920 }), m.buildAss(PALAVRAS, cfg), chave);
  }
});

Deno.test('escalaDaLegenda: a mesma fração da altura e duas palavras a mais na tela larga', async () => {
  const m = await bloco();
  assertEquals(m.escalaDaLegenda({ w: 1080, h: 1920 }), { escala: 1, maisPalavras: 0 });
  assertEquals(m.escalaDaLegenda({ w: 1920, h: 1080 }), { escala: 0.5625, maisPalavras: 2 });
});

Deno.test('buildAss horizontal: tela 1920×1080, fonte e margem proporcionais, cartela com mais palavras', async () => {
  const m = await bloco();
  const cfg = m.captionCfg({ captions_style: 'caps', captions_position: 'bottom' });
  const ass = m.buildAss(PALAVRAS, cfg, { w: 1920, h: 1080 });
  assertStringIncludes(ass, 'PlayResX: 1920');
  assertStringIncludes(ass, 'PlayResY: 1080');
  // caps: fonte 84 → 47, contorno 7 → 4, margem de baixo 700 → 394
  assertStringIncludes(ass, 'Style: Cap,DejaVu Sans,47,');
  assert(ass.includes(',2,80,80,394,1'), ass.split('\n').find((l) => l.startsWith('Style')));
  // frase corrida de 8 palavras: 3 por cartela no vertical (3 cartelas); 5 no horizontal (2 cartelas)
  const corrida = 'uma frase corrida sem pontuação para contar cartelas'.split(' ')
    .map((text, i) => ({ text, start: i * 0.3, end: i * 0.3 + 0.25 }));
  const cartelas = (t: string) => t.split('\n').filter((l) => l.startsWith('Dialogue')).length;
  assertEquals(cartelas(m.buildAss(corrida, cfg)), 3);
  assertEquals(cartelas(m.buildAss(corrida, cfg, { w: 1920, h: 1080 })), 2);
});
