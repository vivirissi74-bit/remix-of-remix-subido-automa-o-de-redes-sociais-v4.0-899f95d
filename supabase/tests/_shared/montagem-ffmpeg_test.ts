import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';

import { comandoFfmpegFinal, paraCogFfmpeg } from '../../functions/_shared/montagem-ffmpeg.ts';

Deno.test('comandoFfmpegFinal: com legenda queima o ASS com as fontes e nivela em duas passadas', () => {
  const c = comandoFfmpegFinal(true, '/tmp/final.mp4');
  // vai inteiro entre aspas simples no sh -c: nenhuma outra aspa simples
  assertEquals([...c].filter((ch) => ch === "'").length, 2);
  assert(c.startsWith("sh -c 'set -e; "));
  assertStringIncludes(c, 'cp /tmp/file3 /tmp/fontes/Montserrat-ExtraBold.ttf');
  assertStringIncludes(c, 'cp /tmp/file4 /tmp/fontes/BebasNeue-Regular.ttf');
  assertStringIncludes(c, '-vf "ass=/tmp/legenda.ass:fontsdir=/tmp/fontes"');
  assertEquals(c.match(/alimiter=limit=0\.84/g)?.length, 2);
  assertEquals(c.match(/-af ebur128/g)?.length, 2);
  assertStringIncludes(c, ' /tmp/final.mp4; ls -la /tmp/final.mp4');
});

Deno.test('comandoFfmpegFinal: sem legenda não recomprime o vídeo nem copia fontes', () => {
  const c = comandoFfmpegFinal(false, '/tmp/final.mp4');
  assertEquals([...c].filter((ch) => ch === "'").length, 2);
  assert(!c.includes('fontes'));
  assert(!c.includes('libx264'));
  assertEquals(c.match(/-c:v copy/g)?.length, 2);
});

Deno.test('paraCogFfmpeg: o str.format do Python devolve o comando original', () => {
  const original = comandoFfmpegFinal(true, '/src/final.mp4');
  assert(original.includes('{') && original.includes('}'));
  const escapado = paraCogFfmpeg(original);
  // o que o str.format faz com um texto sem campos: {{ → { e }} → }
  const formatado = escapado.replace(/\{\{/g, '{').replace(/\}\}/g, '}');
  assertEquals(formatado, original);
  // nenhuma chave sozinha sobra (seria campo de formatação → KeyError)
  // nenhuma chave sozinha sobra, de nenhum dos dois lados (seria campo → KeyError/ValueError)
  assert(!/[{}]/.test(escapado.replace(/\{\{|\}\}/g, '')));
});
