import { assertEquals } from 'jsr:@std/assert@1';
import { destinosDoPost } from '../../functions/_shared/instagram-destinos.ts';
import { statusDoEventoComDestinos } from '../../functions/zernio-webhook/destinos.ts';

const story = (status: string) => ({ status, platformSpecificData: { contentType: 'story' } });

Deno.test('evento de um destino num post com vários: o status é o do conjunto', () => {
  const metade = destinosDoPost({ platforms: [{ status: 'published' }, story('pending'), story('pending')] });
  // o feed saiu, os stories ainda não: o envio segue publicando (não vira "publicado" de vez)
  assertEquals(statusDoEventoComDestinos('post.platform.published', metade), 'publishing');
  const mistura = destinosDoPost({ platforms: [{ status: 'published' }, story('failed')] });
  assertEquals(statusDoEventoComDestinos('post.platform.failed', mistura), 'partial');
  const tudo = destinosDoPost({ platforms: [{ status: 'published' }, story('published')] });
  assertEquals(statusDoEventoComDestinos('post.platform.published', tudo), 'published');
});

Deno.test('post de um destino só, ou evento do post inteiro: vale a regra de sempre', () => {
  assertEquals(statusDoEventoComDestinos('post.platform.published', destinosDoPost({ platforms: [{ status: 'published' }] })), null);
  const dois = destinosDoPost({ platforms: [{ status: 'published' }, story('failed')] });
  assertEquals(statusDoEventoComDestinos('post.partial', dois), null);
});
