import { assertEquals } from 'jsr:@std/assert@1';
import { extractPlatformResult } from '../../functions/_shared/zernio.ts';

// Formato real da resposta do Zernio (publicação de 11/11/2026): o link do post
// vem em platforms[0].platformPostUrl. Antes só líamos publishedUrl e a tela
// ficava sem o link para abrir a publicação.
Deno.test('link do post publicado vem de platforms[0].platformPostUrl', () => {
  const post = {
    status: 'published',
    platforms: [
      {
        platform: 'instagram',
        platformPostId: '18102332570427392',
        platformPostUrl: 'https://www.instagram.com/p/DfnhXAzDGqf/',
        status: 'published',
      },
    ],
  };
  assertEquals(extractPlatformResult(post).publishedUrl, 'https://www.instagram.com/p/DfnhXAzDGqf/');
});

Deno.test('sem link em lugar nenhum: nulo, nunca inventado', () => {
  assertEquals(extractPlatformResult({ platforms: [{ status: 'publishing' }] }).publishedUrl, null);
});
