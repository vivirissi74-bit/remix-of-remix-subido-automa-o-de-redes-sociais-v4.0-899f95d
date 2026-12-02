import { assert, assertEquals, assertThrows } from 'jsr:@std/assert@1';
import {
  apiError, apiRequestFor, HF_API_IMAGE, HF_API_VIDEO, hfApiKey, isApiJob, readApiStatus,
} from '../../functions/_shared/hf-api.ts';
import { NotConnectedError } from '../../functions/_shared/not-connected.ts';

const vault = (value: unknown) => ({ rpc: () => Promise.resolve({ data: value }) });

Deno.test('chave: só aceita o formato id:segredo do console', async () => {
  assertEquals(await hfApiKey(vault(null)), null);
  assertEquals(await hfApiKey(vault('qualquer-coisa')), null);
  const key = '0a1b2c3d-0a1b-4c2d-8e3f-0a1b2c3d4e5f:segredo-de-teste';
  assertEquals(await hfApiKey(vault(` ${key} `)), key);
});

Deno.test('quadro: fotos do apresentador viram image_urls, em 9:16', () => {
  const { endpoint, body } = apiRequestFor('generate_image', {
    model: 'cinematic_studio_2_5', aspect_ratio: '9:16', count: 1, resolution: '2k', prompt: ' a street ',
    medias: [
      { value: 'https://x.test/a.jpg', role: 'image_references' },
      { value: '3f0e5a0c-0000-4000-8000-000000000000', role: 'image_references' }, // id do MCP: não é URL
    ],
  });
  assertEquals(endpoint, HF_API_IMAGE);
  assertEquals(body, { prompt: 'a street', aspect_ratio: '9:16', resolution: '2k', quality: 'medium', image_urls: ['https://x.test/a.jpg'] });
});

Deno.test('cena: duração vai como parâmetro inteiro, dentro de 4 a 30 s', () => {
  const cena = (duration: unknown) =>
    apiRequestFor('generate_video', {
      model: 'cinematic_studio_3_0', aspect_ratio: '9:16', duration, resolution: '1080p', prompt: 'walks',
      medias: [{ value: 'https://x.test/kf.png', role: 'start_image' }],
    });
  const { endpoint, body } = cena(7.6);
  assertEquals(endpoint, HF_API_VIDEO);
  assertEquals(body.duration, 8);
  assertEquals(body.resolution, '720p');
  assertEquals(body.generate_audio, false);
  assertEquals(body.image_urls, ['https://x.test/kf.png']);
  assert(String(body.prompt).startsWith('Use <<<image_1>>> as the exact opening frame'));
  assertEquals(cena(2).body.duration, 4);
  assertEquals(cena(99).body.duration, 30);
});

Deno.test('ferramenta sem equivalente na API é recusada', () => {
  assertThrows(() => apiRequestFor('sandbox_exec', {}), Error, 'não existe na API');
});

Deno.test('status: pronto devolve a URL; rodando, null; falha lança', () => {
  assertEquals(readApiStatus({ status: 'queued' }, 'r1'), null);
  assertEquals(readApiStatus({ status: 'in_progress' }, 'r1'), null);
  assertEquals(readApiStatus({ status: 'completed', video: { url: 'https://c.test/v.mp4' } }, 'r1'), 'https://c.test/v.mp4');
  assertEquals(readApiStatus({ status: 'completed', images: [{ url: 'https://c.test/i.png' }] }, 'r1'), 'https://c.test/i.png');
  assertThrows(() => readApiStatus({ status: 'failed', error: 'Generation failed' }, 'r1'), Error, 'failed');
  assertThrows(() => readApiStatus({ status: 'nsfw' }, 'r1'), Error, 'nsfw');
  assertThrows(() => readApiStatus({ status: 'completed' }, 'r1'), Error, 'sem url');
});

Deno.test('erros: chave recusada, sem saldo e fila cheia têm frase própria', () => {
  assert(apiError(401, { detail: 'Invalid credentials' }) instanceof NotConnectedError);
  assert(apiError(403, {}).message.includes('sem saldo'));
  assert(/account_queue_full/.test(apiError(429, { detail: 'account_queue_full' }).message));
});

Deno.test('id do pedido pela chave leva o prefixo api:', () => {
  assert(isApiJob('api:d7e6c0f3-6699-4f6c-bb45-2ad7fd9158ff'));
  assert(!isApiJob('d7e6c0f3-6699-4f6c-bb45-2ad7fd9158ff'));
  assert(!isApiJob(undefined));
});
