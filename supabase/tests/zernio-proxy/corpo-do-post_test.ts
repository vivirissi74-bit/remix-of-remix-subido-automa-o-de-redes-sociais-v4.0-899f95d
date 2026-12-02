import { assertEquals } from 'jsr:@std/assert@1';
import { buildPostBody, corpoDoVideo, type PecaDoPost } from '../../functions/zernio-proxy/corpo-do-post.ts';

const base = { mode: 'now' as const, scheduledAt: null, timezone: 'America/Sao_Paulo', publishedPostId: 'pp-1' };
const carrossel: PecaDoPost = { id: 'p-1', channel_type: 'instagram_carousel', adapted_content: { caption: 'Legenda' } };
const urls = ['https://m/1.png', 'https://m/2.png', 'https://m/3.png'];
const midias = urls.map((url) => ({ url, type: 'image' }));
const story = (url: string, type = 'image') => ({
  platform: 'instagram',
  accountId: 'ig',
  platformSpecificData: { contentType: 'story' },
  customMedia: [{ url, type }],
});

Deno.test('Feed (padrão): o carrossel sai como antes, uma entrada sem contentType', () => {
  const body = buildPostBody(carrossel, 'instagram', 'ig', urls, base);
  assertEquals(body.content, 'Legenda');
  assertEquals(body.platforms, [{ platform: 'instagram', accountId: 'ig' }]);
  assertEquals(body.mediaItems, midias);
  assertEquals(body.metadata, { piece_id: 'p-1', published_post_id: 'pp-1' });
  assertEquals(body.publishNow, true);
});

Deno.test('Story de carrossel: um story por slide, na ordem, cada um com a sua mídia e sem legenda', () => {
  const body = buildPostBody(carrossel, 'instagram', 'ig', urls, { ...base, destino: 'story' });
  assertEquals(body.content, '');
  assertEquals(body.platforms, urls.map((u) => story(u)));
  assertEquals(body.mediaItems, midias);
  assertEquals(body.metadata, {
    piece_id: 'p-1',
    published_post_id: 'pp-1',
    instagram_destino: 'story',
    instagram_entradas: ['story', 'story', 'story'],
  });
});

Deno.test('Feed e Story: a mesma conta no feed (com a legenda) e em um story por slide', () => {
  const body = buildPostBody(carrossel, 'instagram', 'ig', urls, {
    ...base,
    destino: 'ambos',
    mode: 'schedule',
    scheduledAt: '2026-12-01T12:00:00.000Z',
  });
  assertEquals(body.content, 'Legenda');
  assertEquals(body.platforms, [{ platform: 'instagram', accountId: 'ig' }, ...urls.map((u) => story(u))]);
  assertEquals((body.metadata as Record<string, unknown>).instagram_entradas, ['principal', 'story', 'story', 'story']);
  assertEquals(body.scheduledFor, '2026-12-01T12:00:00.000Z');
  assertEquals(body.timezone, 'America/Sao_Paulo');
  assertEquals(body.publishNow, undefined);
});

Deno.test('Story com slide animado: o story daquele slide leva o vídeo', () => {
  const body = buildPostBody(carrossel, 'instagram', 'ig', ['https://m/1.png', 'https://m/2.mp4'], {
    ...base,
    destino: 'story',
    mediaTypes: ['image', 'video'],
  });
  assertEquals(body.platforms, [story('https://m/1.png'), story('https://m/2.mp4', 'video')]);
});

Deno.test('Formato Stories: todas as telas saem, uma entrada por tela (não só a primeira)', () => {
  const stories: PecaDoPost = { id: 'p-2', channel_type: 'instagram_stories', adapted_content: { caption: 'ignorada' } };
  const quatro = ['https://m/a.png', 'https://m/b.png', 'https://m/c.png', 'https://m/d.png'];
  // mesmo sem destino pedido (ou pedindo Feed), o formato Stories sai em stories
  for (const destino of [undefined, 'principal' as const]) {
    const body = buildPostBody(stories, 'instagram', 'ig', quatro, { ...base, destino });
    assertEquals(body.content, '');
    assertEquals(body.platforms, quatro.map((u) => story(u)));
    assertEquals((body.platforms as unknown[]).length, 4);
  }
});

Deno.test('Post único no Story: um story só', () => {
  const post: PecaDoPost = { id: 'p-3', channel_type: 'instagram_post', adapted_content: { caption: 'Oi' } };
  const body = buildPostBody(post, 'instagram', 'ig', ['https://m/card.png'], { ...base, destino: 'ambos' });
  assertEquals(body.platforms, [{ platform: 'instagram', accountId: 'ig' }, story('https://m/card.png')]);
});

Deno.test('LinkedIn: o documento PDF não muda com o destino', () => {
  const body = buildPostBody(carrossel, 'linkedin', 'li', ['https://m/doc.pdf'], {
    ...base,
    comoDocumento: true,
  });
  assertEquals((body.platforms as Array<Record<string, unknown>>).length, 1);
  assertEquals((body.platforms as Array<Record<string, unknown>>)[0].platform, 'linkedin');
});

const video = {
  platform: 'instagram' as const,
  accountId: 'ig',
  jobId: 'job-1',
  caption: 'Legenda do Reel',
  videoUrl: 'https://m/v.mp4',
  scheduledFor: null,
  timezone: 'America/Sao_Paulo',
};

Deno.test('Vídeo, Reel (padrão): como antes, com o selo de IA', () => {
  const body = corpoDoVideo(video);
  assertEquals(body.content, 'Legenda do Reel');
  assertEquals(body.platforms, [{ platform: 'instagram', accountId: 'ig', platformSpecificData: { isAiGenerated: true } }]);
  assertEquals(body.mediaItems, [{ type: 'video', url: 'https://m/v.mp4' }]);
  assertEquals(body.metadata, { director_job_id: 'job-1' });
  assertEquals(body.publishNow, true);
});

Deno.test('Vídeo, Reel e Story: duas entradas da mesma conta, o Story com o mesmo vídeo', () => {
  const body = corpoDoVideo({ ...video, destino: 'ambos', scheduledFor: '2026-12-02T10:00:00.000Z' });
  assertEquals(body.content, 'Legenda do Reel');
  assertEquals(body.platforms, [
    { platform: 'instagram', accountId: 'ig', platformSpecificData: { isAiGenerated: true } },
    story('https://m/v.mp4', 'video'),
  ]);
  assertEquals(body.metadata, {
    director_job_id: 'job-1',
    instagram_destino: 'ambos',
    instagram_entradas: ['principal', 'story'],
  });
  assertEquals(body.scheduledFor, '2026-12-02T10:00:00.000Z');
});

Deno.test('Vídeo, só Story: sem legenda', () => {
  const body = corpoDoVideo({ ...video, destino: 'story' });
  assertEquals(body.content, '');
  assertEquals(body.platforms, [story('https://m/v.mp4', 'video')]);
});

Deno.test('Vídeo no TikTok: o destino do Instagram não vale', () => {
  const body = corpoDoVideo({ ...video, platform: 'tiktok', destino: 'ambos', tiktokSettings: { privacy_level: 'X' } });
  assertEquals(body.platforms, [{ platform: 'tiktok', accountId: 'ig' }]);
  assertEquals(body.metadata, { director_tiktok_job_id: 'job-1' });
  assertEquals(body.tiktokSettings, { privacy_level: 'X' });
});
