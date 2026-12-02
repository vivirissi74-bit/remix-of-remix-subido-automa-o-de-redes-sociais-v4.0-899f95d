// IA6 (revisão de 23/11/2026): o downloadImage do modelo de referência lia o
// corpo inteiro (arrayBuffer) e só depois media; uma resposta sem
// content-length ocupava a memória toda antes de ser recusada. Agora usa a
// leitura com teto que o download do vídeo de referência já usava.

import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { readFileSync } from 'node:fs';

import { ImageError } from '../../functions/_shared/reference-images.ts';
import { corpoAteOTeto, ReferenciaError } from '../../functions/_shared/referencia-de-video.ts';

/** Resposta em pedaços de `tamanho` bytes; conta quantos pedaços foram lidos e se cancelou. */
function respostaEmPedacos(pedacos: number, tamanho: number) {
  const estado = { lidos: 0, cancelada: false };
  // highWaterMark 0: só puxa o pedaço quando a leitura pede (a contagem fica exata)
  const corpo = new ReadableStream<Uint8Array>({
    pull(controle) {
      if (estado.lidos >= pedacos) return controle.close();
      estado.lidos++;
      controle.enqueue(new Uint8Array(tamanho).fill(estado.lidos));
    },
    cancel() {
      estado.cancelada = true;
    },
  }, { highWaterMark: 0 });
  return { resposta: new Response(corpo), estado };
}

Deno.test('passou do teto: para de baixar na hora, cancela e lança o erro de quem chamou', async () => {
  const { resposta, estado } = respostaEmPedacos(100, 1024);
  await assertRejects(() => corpoAteOTeto(resposta, 3 * 1024, () => new ImageError('Imagem grande demais.')), ImageError, 'Imagem grande demais.');
  assertEquals(estado.lidos, 4, 'leu além do pedaço que passou do teto');
  assert(estado.cancelada, 'a leitura não foi cancelada');
});

Deno.test('sem erro próprio, continua o grande_demais do vídeo', async () => {
  const { resposta } = respostaEmPedacos(10, 1024);
  const erro = await assertRejects(() => corpoAteOTeto(resposta, 1024), ReferenciaError);
  assertEquals(erro.codigo, 'grande_demais');
});

Deno.test('dentro do teto: os bytes inteiros, na ordem', async () => {
  const { resposta } = respostaEmPedacos(3, 2);
  assertEquals(Array.from(await corpoAteOTeto(resposta, 6)), [1, 1, 2, 2, 3, 3]);
  assertEquals((await corpoAteOTeto(new Response(null), 10)).byteLength, 0);
});

Deno.test('o downloadImage do modelo de referência lê com teto, não o corpo inteiro', () => {
  const fonte = readFileSync(new URL('../../functions/reference-model/index.ts', import.meta.url), 'utf8');
  const inicio = fonte.indexOf('async function downloadImage(');
  const corpo = fonte.slice(inicio, fonte.indexOf('\n}\n', inicio));
  assert(inicio > 0, 'downloadImage sumiu');
  assert(corpo.includes('corpoAteOTeto(response, MAX_IMAGE_BYTES'), 'downloadImage não usa a leitura com teto');
  assert(!corpo.includes('arrayBuffer()'), 'downloadImage ainda lê o corpo inteiro antes de medir');
});
