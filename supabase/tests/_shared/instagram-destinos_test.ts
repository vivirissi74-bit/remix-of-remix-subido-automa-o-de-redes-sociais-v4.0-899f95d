import { assertEquals } from 'jsr:@std/assert@1';
import {
  destinosDoPost,
  lerDestinoInstagram,
  statusDosDestinos,
} from '../../functions/_shared/instagram-destinos.ts';
import {
  directorStatusFromPost,
  extractPlatformResult,
  igPublishInFlight,
} from '../../functions/_shared/zernio.ts';

const story = { platformSpecificData: { contentType: 'story' } };

Deno.test('lê o destino: sem pedido é o principal; valor estranho é recusado', () => {
  assertEquals(lerDestinoInstagram(undefined), 'principal');
  assertEquals(lerDestinoInstagram(''), 'principal');
  assertEquals(lerDestinoInstagram('ambos'), 'ambos');
  assertEquals(lerDestinoInstagram('story'), 'story');
  assertEquals(lerDestinoInstagram('reels'), null);
});

Deno.test('estado de cada destino: o feed e cada story, numerados na ordem', () => {
  const post = {
    status: 'partial',
    platforms: [
      { status: 'published', platformPostUrl: 'https://instagram.com/p/1' },
      { ...story, status: 'published' },
      { ...story, status: 'failed', errorMessage: 'Mídia recusada' },
    ],
  };
  assertEquals(destinosDoPost(post), [
    { tipo: 'principal', quadro: null, status: 'publicado', url: 'https://instagram.com/p/1', erro: null },
    { tipo: 'story', quadro: 1, status: 'publicado', url: null, erro: null },
    { tipo: 'story', quadro: 2, status: 'falhou', url: null, erro: 'Mídia recusada' },
  ]);
  assertEquals(statusDosDestinos(destinosDoPost(post)), 'partial');
});

Deno.test('sem contentType na resposta, o tipo vem da metadata enviada', () => {
  const post = {
    status: 'publishing',
    metadata: { instagram_entradas: ['principal', 'story'] },
    platforms: [{ status: 'published' }, { status: 'pending' }],
  };
  const destinos = destinosDoPost(post);
  assertEquals(destinos.map((d) => d.tipo), ['principal', 'story']);
  // um só story: sem número
  assertEquals(destinos[1].quadro, null);
  assertEquals(statusDosDestinos(destinos), 'publishing');
});

Deno.test('status do conjunto: todos no ar, todos recusados, nenhum destino', () => {
  const no = (status: string) => ({ ...story, status });
  assertEquals(statusDosDestinos(destinosDoPost({ platforms: [no('published'), no('published')] })), 'published');
  assertEquals(statusDosDestinos(destinosDoPost({ platforms: [no('failed'), no('failed')] })), 'failed');
  assertEquals(statusDosDestinos([]), null);
});

Deno.test('link e erro de um post com vários destinos: o primeiro link e o primeiro erro', () => {
  const post = {
    platforms: [
      { status: 'published', platformPostUrl: 'https://instagram.com/p/feed' },
      { ...story, status: 'failed', error: 'Story recusado' },
    ],
  };
  assertEquals(extractPlatformResult(post), { publishedUrl: 'https://instagram.com/p/feed', error: 'Story recusado' });
});

Deno.test('vídeo com Reel e Story: "em parte" fica em parte, com o estado de cada destino', () => {
  const post = {
    status: 'partial',
    platforms: [
      { status: 'published', platformPostUrl: 'https://instagram.com/reel/1' },
      { ...story, status: 'failed', error: 'Story recusado' },
    ],
  };
  const patch = directorStatusFromPost(post, {});
  assertEquals(patch.status, 'partial');
  assertEquals(patch.url, 'https://instagram.com/reel/1');
  assertEquals(patch.destinos?.map((d) => d.status), ['publicado', 'falhou']);
  // um destino só: como antes, "em parte" é a rede recusando
  assertEquals(directorStatusFromPost({ status: 'partial', platforms: [{ status: 'failed' }] }, {}).status, 'failed');
});

Deno.test('vídeo em parte no ar não aceita outro envio (duplicaria o Reel)', () => {
  assertEquals(igPublishInFlight({ status: 'partial', request_id: 'r' }, new Date().toISOString()), true);
});
