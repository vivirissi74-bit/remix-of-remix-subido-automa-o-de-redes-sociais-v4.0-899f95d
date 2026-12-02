import { assert, assertEquals } from 'jsr:@std/assert@1';

import {
  CHANNEL_TO_PLATFORM,
  LINKEDIN_TEXTO_MAX,
  REDES_DO_FORMATO,
  caminhoDoDocumento,
  carrosselComoDocumento,
  formatoSaiNaRede,
  pareceUmPdf,
  redeDoEnvio,
  saiComoDocumento,
  tituloDoDocumento,
} from '../../functions/_shared/zernio.ts';

// 23/11/2026 (decisão do Samuel): o carrossel também sai no LinkedIn, como documento PDF.

const PECA = '8b08ed60-1234-4abc-9def-0123456789ab';

Deno.test('rede do envio: o carrossel sai no Instagram e no LinkedIn; o resto, só na rede de origem', () => {
  assertEquals(redeDoEnvio('instagram_carousel', undefined), 'instagram');
  assertEquals(redeDoEnvio('instagram_carousel', 'linkedin'), 'linkedin');
  assertEquals(redeDoEnvio('instagram_carousel', 'tiktok'), null);
  assertEquals(redeDoEnvio('instagram_stories', 'linkedin'), null);
  assertEquals(redeDoEnvio('linkedin_post', ''), 'linkedin');
  // peça antiga de rede que saiu do app ainda publica na rede dela
  assertEquals(redeDoEnvio('x_post', undefined), 'twitter');
  assertEquals(redeDoEnvio('desconhecido', undefined), null);
  assert(formatoSaiNaRede('instagram_carousel', 'linkedin'));
  assert(!formatoSaiNaRede('instagram_post', 'linkedin'));
});

Deno.test('rede de origem de cada formato é a mesma de CHANNEL_TO_PLATFORM', () => {
  for (const [canal, redes] of Object.entries(REDES_DO_FORMATO)) {
    assertEquals(redes[0], CHANNEL_TO_PLATFORM[canal], canal);
  }
});

Deno.test('só o carrossel no LinkedIn vira documento', () => {
  assert(saiComoDocumento('instagram_carousel', 'linkedin'));
  assert(!saiComoDocumento('instagram_carousel', 'instagram'));
  assert(!saiComoDocumento('linkedin_post', 'linkedin'));
});

Deno.test('caminho do documento: só o PDF da própria peça, no nome que o navegador grava', () => {
  assertEquals(caminhoDoDocumento(PECA, `${PECA}/linkedin-documento-1763930000000.pdf`), `${PECA}/linkedin-documento-1763930000000.pdf`);
  assertEquals(caminhoDoDocumento(PECA, `outra-peca/linkedin-documento-1763930000000.pdf`), null);
  assertEquals(caminhoDoDocumento(PECA, `${PECA}/../x/linkedin-documento-1763930000000.pdf`), null);
  assertEquals(caminhoDoDocumento(PECA, `${PECA}/slide-card-0-1763930000000.png`), null);
  assertEquals(caminhoDoDocumento(PECA, `${PECA}/linkedin-documento-1763930000000.pdf?x=1`), null);
  assertEquals(caminhoDoDocumento(PECA, 42), null);
  assertEquals(caminhoDoDocumento('nao-e-uuid', 'nao-e-uuid/linkedin-documento-1763930000000.pdf'), null);
});

Deno.test('pareceUmPdf: confere a assinatura %PDF-', () => {
  assert(pareceUmPdf(new TextEncoder().encode('%PDF-1.4\n...')));
  assert(!pareceUmPdf(new TextEncoder().encode('<html>')));
  assert(!pareceUmPdf(new Uint8Array()));
});

Deno.test('título do documento: manchete do primeiro slide, sem marcação, curta', () => {
  assertEquals(
    tituloDoDocumento({ slides: [{ index: 1, text: 'segundo' }, { index: 0, title: '  **3 erros**  que custam caro ', text: 'x' }] }),
    '3 erros que custam caro',
  );
  assertEquals(tituloDoDocumento({ slides: [{ index: 0, text: 'Só o texto' }] }), 'Só o texto');
  assertEquals(tituloDoDocumento({}), 'Carrossel');
  const longo = tituloDoDocumento({ slides: [{ index: 0, text: 'a'.repeat(300) }] });
  assertEquals(longo.length, 100);
  assert(longo.endsWith('…'));
});

Deno.test('corpo do envio do carrossel no LinkedIn: um documento PDF, título e legenda de até 3.000', () => {
  const legenda = 'L'.repeat(3500);
  const corpo = carrosselComoDocumento(
    { caption: legenda, slides: [{ index: 0, title: 'Capa' }] },
    'https://media.zernio.com/temp/doc.pdf',
  );
  assertEquals(corpo.content.length, LINKEDIN_TEXTO_MAX);
  assertEquals(corpo.mediaItems, [{ type: 'document', url: 'https://media.zernio.com/temp/doc.pdf', title: 'Capa' }]);
  assertEquals(corpo.platformSpecificData, { documentTitle: 'Capa' });
  // a legenda curta vai inteira, com as hashtags que tiver
  assertEquals(carrosselComoDocumento({ caption: 'Oi #ia' }, 'u').content, 'Oi #ia');
});
