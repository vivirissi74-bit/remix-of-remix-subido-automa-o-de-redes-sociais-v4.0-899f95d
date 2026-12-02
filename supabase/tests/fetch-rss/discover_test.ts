import { assert, assertEquals } from 'jsr:@std/assert@1';
import type { ResolveDns } from '../../functions/_shared/link-reader.ts';
import { fetchFeed } from '../../functions/fetch-rss/fetch-feed.ts';
import { discoverFeedLinks } from '../../functions/fetch-rss/parse.ts';

const dns: ResolveDns = () => Promise.resolve(['93.184.216.34']);

const FEED = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Canal</title>
<item><title>Notícia um</title><link>https://exemplo.com/um</link><guid>1</guid></item></channel></rss>`;
const PAGINA = (head = '') => `<!doctype html><html><head><title>Site</title>${head}</head><body><p>Olá</p></body></html>`;

/** fetch de mentira: responde pelo mapa e registra o que foi pedido. */
function rede(mapa: Record<string, { body: string; type?: string; status?: number }>) {
  const pedidos: string[] = [];
  const fetchFalso = ((input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    pedidos.push(url);
    const r = mapa[url];
    return Promise.resolve(
      r
        ? new Response(r.body, { status: r.status ?? 200, headers: { 'content-type': r.type ?? 'text/html' } })
        : new Response('nada', { status: 404 }),
    );
  }) as typeof fetch;
  return { pedidos, net: { fetch: fetchFalso, resolve: dns } };
}

Deno.test('descoberta: link anunciado vem antes dos caminhos de costume', () => {
  const html = PAGINA(
    `<link rel="stylesheet" href="/a.css"><link rel="alternate" type="application/rss+xml" title="RSS" href="/noticias/feed.rss?x=1&amp;y=2">`,
  );
  const links = discoverFeedLinks(html, 'https://exemplo.com/blog');
  assertEquals(links[0], 'https://exemplo.com/noticias/feed.rss?x=1&y=2');
  assertEquals(links[1], 'https://exemplo.com/blog/feed/');
  assert(links.includes('https://exemplo.com/rss.xml'));
  assert(links.includes('https://exemplo.com/feed/'));
});

Deno.test('descoberta: só http(s) e nunca a própria página', () => {
  const html = PAGINA(
    `<link rel="alternate" type="application/atom+xml" href="javascript:alert(1)"><link rel="alternate" type="application/rss+xml" href="https://exemplo.com/feed/">`,
  );
  const links = discoverFeedLinks(html, 'https://exemplo.com/feed/');
  assert(!links.includes('https://exemplo.com/feed/'));
  assert(links.every((l) => l.startsWith('https://')));
});

Deno.test('fonte com endereço do site: acha o feed em /rss.xml e devolve esse endereço', async () => {
  const { net } = rede({
    'https://exemplo.com/': { body: PAGINA() },
    'https://exemplo.com/rss.xml': { body: FEED, type: 'application/xml' },
  });
  const result = await fetchFeed('https://exemplo.com/', net);
  assert(result.ok);
  assertEquals(result.discovered, true);
  assertEquals(result.finalUrl, 'https://exemplo.com/rss.xml');
  assertEquals(result.items.length, 1);
});

Deno.test('fonte que já é feed: não procura nada', async () => {
  const { net, pedidos } = rede({ 'https://exemplo.com/rss.xml': { body: FEED, type: 'application/xml' } });
  const result = await fetchFeed('https://exemplo.com/rss.xml', net);
  assert(result.ok);
  assertEquals(result.discovered, false);
  assertEquals(pedidos.length, 1);
});

Deno.test('site sem feed: motivo em português com o próximo passo', async () => {
  const { net } = rede({ 'https://exemplo.com/': { body: PAGINA() } });
  const result = await fetchFeed('https://exemplo.com/', net);
  assert(!result.ok);
  assertEquals(result.code, 'not_feed');
  assert(result.reason.includes('não achamos o feed RSS'));
});
