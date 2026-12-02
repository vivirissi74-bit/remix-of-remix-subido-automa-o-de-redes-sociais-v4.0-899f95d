// Testes do cliente HeyGen v3: só decisões puras, nenhuma chamada de rede.

import { assert, assertEquals, assertMatch } from 'jsr:@std/assert@1';

import {
  ASSET_ID_RE, buildAvatarVideoBody, buildCreateAvatarBody, completeDirectUpload, createDirectUpload, HeygenAssetRejected, HeygenAssetTooLarge, heygenApiMessage, uploadAssetFromUrl, buildCreateLooksBody, buildVideoAgentBody, colorRolesFromPalette, consentState, HeygenError, heygenBusy,
  heygenHumanError, idempotencyKey, normalizeLook, pickEngine, shortHash, videoResult,
  heygenErrorCode, heygenLogLine, heygenRequest, heygenTwinFailure, HeygenUploadFailed,
  createTwinWithRecovery, findRecentAvatar, HeygenTwinUncertain, maskSecrets, heygenRespostaCrua, heygenSemCredito,
} from '../../functions/_shared/heygen.ts';
import { NotConnectedError } from '../../functions/_shared/not-connected.ts';

Deno.test('pickEngine: respeita o pedido só se a look aceita; senão avatar_iv; lista vazia = sem engine', () => {
  assertEquals(pickEngine(['avatar_v', 'avatar_iv'], 'avatar_v'), 'avatar_v');
  assertEquals(pickEngine(['avatar_iv'], 'avatar_v'), 'avatar_iv');
  assertEquals(pickEngine(['avatar_iii', 'avatar_v'], null), 'avatar_iii');
  assertEquals(pickEngine(['avatar_iii', 'avatar_v', 'avatar_iv'], 'avatar_x'), 'avatar_iv');
  assertEquals(pickEngine([], 'avatar_v'), null);
  assertEquals(pickEngine(['algo_novo'], null), null);
});

Deno.test('idempotencyKey: só caracteres aceitos e até 255', () => {
  assertEquals(idempotencyKey('job 1', 'avatar_video', 0), 'job-1:avatar_video:0');
  assertMatch(idempotencyKey('a/b?c', 'x'), /^[A-Za-z0-9_:.-]+$/);
  assertEquals(idempotencyKey('x'.repeat(300)).length, 255);
  assertEquals(shortHash('https://a.com'), shortHash('https://a.com'));
  assert(shortHash('https://a.com') !== shortHash('https://b.com'));
});

Deno.test('normalizeLook: engines desconhecidos saem; erro vira texto', () => {
  const look = normalizeLook({
    id: 'L1', name: 'Ana', avatar_type: 'photo_avatar', group_id: 'G1',
    supported_api_engines: ['avatar_iv', 'avatar_vi', 'avatar_v'],
    status: 'failed', error: { code: 'bad_photo', message: 'Rosto não encontrado' },
  });
  assertEquals(look.supported_api_engines, ['avatar_iv', 'avatar_v']);
  assertEquals(look.error, 'Rosto não encontrado');
  assertEquals(look.preview_image_url, null);
});

Deno.test('consentState: accepted/rejected/pending e nulo', () => {
  assertEquals(consentState('accepted'), 'accepted');
  assertEquals(consentState('APPROVED'), 'accepted');
  assertEquals(consentState('rejected'), 'rejected');
  assertEquals(consentState('pending'), 'pending');
  assertEquals(consentState('waiting'), 'pending');
  assertEquals(consentState(null), null);
});

Deno.test('buildAvatarVideoBody: áudio exclui roteiro; 4k só no avatar_iii; motion/expressiveness por tipo', () => {
  const photo = { id: 'L1', avatar_type: 'photo_avatar', supported_api_engines: ['avatar_iv', 'avatar_v'] as const };
  const a = buildAvatarVideoBody({
    look: { ...photo, supported_api_engines: [...photo.supported_api_engines] },
    audio_url: 'https://x/a.mp3', script: 'ignorado', voice_id: 'v', resolution: '4k', motion_prompt: 'acena',
  });
  assertEquals(a.engine, 'avatar_iv');
  assertEquals(a.body.audio_url, 'https://x/a.mp3');
  assert(!('script' in a.body) && !('voice_id' in a.body));
  assertEquals(a.body.resolution, '1080p');
  assertEquals(a.body.aspect_ratio, '9:16');
  assertEquals(a.body.fit, 'cover', 'look deitado preenche o vídeo vertical, sem faixas');
  assertEquals(a.body.engine, { type: 'avatar_iv' });
  assertEquals(a.body.motion_prompt, 'acena');
  assertEquals(a.body.expressiveness, 'medium');
  assert(!('caption' in a.body));

  const v = buildAvatarVideoBody({
    look: { id: 'L1', avatar_type: 'photo_avatar', supported_api_engines: ['avatar_v'] },
    script: 'Olá', voice_id: 'V1', engine: 'avatar_v', burn_captions: true, aspect_ratio: '16:9',
  });
  assert(!('expressiveness' in v.body), 'avatar_v recusa expressiveness');
  assertEquals(v.body.caption, { file_format: 'srt', style: 'default' });
  assertEquals(v.body.script, 'Olá');
  assertEquals(v.body.voice_id, 'V1');
  assertEquals(v.body.aspect_ratio, '16:9');

  const twin = buildAvatarVideoBody({
    look: { id: 'T', avatar_type: 'digital_twin', supported_api_engines: ['avatar_iii', 'avatar_iv'] },
    script: 'x', engine: 'avatar_iii', resolution: '4k', motion_prompt: 'anda',
  });
  assertEquals(twin.body.resolution, '4k');
  assert(!('motion_prompt' in twin.body), 'twin só aceita motion_prompt no avatar_v');
  assert(!('voice_id' in twin.body), 'sem voice_id: a voz padrão do grupo');

  const none = buildAvatarVideoBody({ look: { id: 'S', avatar_type: 'studio_avatar', supported_api_engines: [] }, script: 'x' });
  assert(!('engine' in none.body));
});

Deno.test('buildVideoAgentBody: modo generate, privado, até 20 arquivos', () => {
  const body = buildVideoAgentBody({
    prompt: 'Um vídeo sobre a marca', brand_kit_id: 'BK', file_urls: Array.from({ length: 25 }, (_, i) => `https://f/${i}`),
  });
  assertEquals(body.mode, 'generate');
  assertEquals(body.visibility, 'private');
  assertEquals(body.orientation, 'portrait');
  assertEquals((body.files as unknown[]).length, 20);
  assert(!('avatar_id' in body));
});

Deno.test('colorRolesFromPalette: só hex válido, primary cai para brand', () => {
  assertEquals(colorRolesFromPalette({ brand: '#abc', accent: 'FF0000', text: '#111111', secondary: 'azul' }), {
    primary: '#AABBCC', accent: '#FF0000',
  });
  assertEquals(colorRolesFromPalette(null), {});
});

Deno.test('erros HeyGen viram frase com o que fazer', () => {
  assert(heygenHumanError(new HeygenError('heygen 401: {}', 401)) instanceof NotConnectedError);
  assertMatch(heygenHumanError(new Error('heygen 402: {"code":"insufficient_credit"}')).message, /sem créditos/);
  assertMatch(heygenHumanError(new HeygenError('heygen 400: invalid engine', 400)).message, /motor/);
  assert(heygenBusy(new HeygenError('heygen 429: slow down', 429)));
  assert(!heygenBusy(new Error('outro')));
});

Deno.test('videoResult: legendado quando pedido, falha com código', () => {
  const done = { id: 'v', status: 'completed', video_url: 'https://v', captioned_video_url: 'https://c', duration: 12, failure_code: null, failure_message: null };
  assertEquals(videoResult(done, 'o vídeo'), 'https://v');
  assertEquals(videoResult(done, 'o vídeo', true), 'https://c');
  assertEquals(videoResult({ ...done, status: 'processing' }, 'o vídeo'), null);
  let msg = '';
  try {
    videoResult({ ...done, status: 'failed', failure_code: 'X1', failure_message: 'ruim' }, 'o vídeo');
  } catch (e) {
    msg = (e as Error).message;
  }
  assertMatch(msg, /\[X1\]: ruim/);
});

Deno.test('buildCreateAvatarBody: foto/twin levam file; prompt leva prompt, até 3 refs e aspecto válido', () => {
  assertEquals(buildCreateAvatarBody({ type: 'photo', name: 'Ana', url: 'https://f' }), {
    type: 'photo', name: 'Ana', file: { type: 'url', url: 'https://f' },
  });
  const p = buildCreateAvatarBody({
    type: 'prompt', name: 'Ana', prompt: 'x'.repeat(1200), referenceUrls: ['a', 'b', 'c', 'd'],
    avatarId: 'L1', groupId: 'G1', aspectRatio: '9:16',
  });
  assertEquals((p.prompt as string).length, 1000);
  assertEquals((p.reference_images as unknown[]).length, 3);
  assertEquals(p.avatar_id, 'L1');
  assertEquals(p.avatar_group_id, 'G1');
  assertEquals(p.aspect_ratio, '9:16');
  assert(!('file' in p));
  const q = buildCreateAvatarBody({ type: 'prompt', name: 'B', prompt: 'p', aspectRatio: '3:2' });
  assert(!('aspect_ratio' in q) && !('reference_images' in q));
});

Deno.test('buildCreateLooksBody: aspect_ratio só no look_pack', () => {
  assertEquals(buildCreateLooksBody({ type: 'look_pack', referenceLookId: 'L', templateId: 'T', aspectRatio: '9:16' }), {
    type: 'look_pack', reference_look_id: 'L', template_id: 'T', aspect_ratio: '9:16',
  });
  assertEquals(buildCreateLooksBody({ type: 'template', referenceLookId: 'L', templateId: 'T', aspectRatio: '9:16' }), {
    type: 'template', reference_look_id: 'L', template_id: 'T',
  });
});

Deno.test('buildCreateAvatarBody: twin por asset_id (upload direto)', () => {
  assertEquals(buildCreateAvatarBody({ type: 'digital_twin', name: 'Ana', assetId: 'A1' }), {
    type: 'digital_twin', name: 'Ana', file: { type: 'asset_id', asset_id: 'A1' },
  });
});

function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const original = globalThis.fetch;
  const calls: { url: string; init?: RequestInit }[] = [];
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    return Promise.resolve(handler(url, init));
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = original) };
}

Deno.test('uploadAssetFromUrl: cria o upload com o tamanho exato, faz PUT com os cabeçalhos e completa', async () => {
  const bytes = new Uint8Array(1024);
  const stub = stubFetch((url, init) => {
    if (url === 'https://storage/v.mp4') {
      return new Response(bytes, { headers: { 'content-length': '1024' } });
    }
    if (url.endsWith('/v3/assets/direct-uploads')) {
      return Response.json({
        data: { asset_id: 'A1', upload_url: 'https://s3/put', upload_headers: { 'content-type': 'video/mp4', 'x-amz-server-side-encryption': 'AES256' } },
      });
    }
    if (url === 'https://s3/put') return new Response(null, { status: init?.method === 'PUT' ? 200 : 400 });
    if (url.endsWith('/v3/assets/A1/complete')) return Response.json({ data: { asset_id: 'A1', status: 'processing' } });
    return new Response('?', { status: 404 });
  });
  try {
    const id = await uploadAssetFromUrl('k', 'https://storage/v.mp4', { filename: 'a.mp4', contentType: 'video/mp4', idem: 'I' });
    assertEquals(id, 'A1');
    const create = stub.calls.find((c) => c.url.endsWith('/direct-uploads'))!;
    assertEquals(JSON.parse(create.init!.body as string), { filename: 'a.mp4', content_type: 'video/mp4', size_bytes: 1024 });
    assertEquals((create.init!.headers as Record<string, string>)['Idempotency-Key'], 'I');
    const put = stub.calls.find((c) => c.url === 'https://s3/put')!;
    const h = put.init!.headers as Record<string, string>;
    assertEquals(h['x-amz-server-side-encryption'], 'AES256');
    assertEquals(h['content-length'], '1024');
    assert(!('X-Api-Key' in h));
    assert(stub.calls.some((c) => c.url.endsWith('/v3/assets/A1/complete')));
  } finally {
    stub.restore();
  }
});

Deno.test('uploadAssetFromUrl: acima de 200 MB recusa antes de criar o upload', async () => {
  const stub = stubFetch(() => new Response(new Uint8Array(1), { headers: { 'content-length': String(210_000_000) } }));
  try {
    let err: unknown = null;
    try {
      await uploadAssetFromUrl('k', 'https://storage/v.mp4', { filename: 'a.mp4', contentType: 'video/mp4', idem: 'I' });
    } catch (e) {
      err = e;
    }
    assert(err instanceof HeygenAssetTooLarge);
    assertEquals(stub.calls.length, 1);
  } finally {
    stub.restore();
  }
});

Deno.test('createDirectUpload: manda filename, tipo, tamanho e Idempotency-Key; devolve url e cabeçalhos do PUT', async () => {
  const stub = stubFetch((url) => {
    if (url.endsWith('/v3/assets/direct-uploads')) {
      return Response.json({ data: { asset_id: 'A9', upload_url: 'https://s3/put', upload_headers: { 'content-type': 'video/mp4' } } });
    }
    return new Response('?', { status: 404 });
  });
  try {
    const up = await createDirectUpload('k', { filename: 'c.mp4', contentType: 'video/mp4', sizeBytes: 150_000_000, idem: 'N1' });
    assertEquals(up, { asset_id: 'A9', upload_url: 'https://s3/put', upload_headers: { 'content-type': 'video/mp4' } });
    const call = stub.calls[0];
    assertEquals(JSON.parse(call.init!.body as string), { filename: 'c.mp4', content_type: 'video/mp4', size_bytes: 150_000_000 });
    assertEquals((call.init!.headers as Record<string, string>)['Idempotency-Key'], 'N1');
  } finally {
    stub.restore();
  }
});

Deno.test('createDirectUpload: acima de 200 MB recusa sem chamar a HeyGen', async () => {
  const stub = stubFetch(() => new Response('?', { status: 500 }));
  try {
    let err: unknown = null;
    try {
      await createDirectUpload('k', { filename: 'c.mp4', contentType: 'video/mp4', sizeBytes: 210_000_000, idem: 'N1' });
    } catch (e) {
      err = e;
    }
    assert(err instanceof HeygenAssetTooLarge);
    assertEquals(stub.calls.length, 0);
  } finally {
    stub.restore();
  }
});

Deno.test('completeDirectUpload: 409 espera e tenta de novo; se continuar, o erro sobe', async () => {
  const answers = [409, 200];
  let calls = 0;
  const stub = stubFetch(() => {
    calls++;
    const status = answers.shift() ?? 409;
    return new Response(status === 200 ? '{"data":{"asset_id":"A1"}}' : '{"error":{"code":"resource_not_ready","message":"x"}}', { status });
  });
  try {
    await completeDirectUpload('k', 'A1', [0, 0]);
    assertEquals(calls, 2);
    let err: unknown = null;
    try {
      await completeDirectUpload('k', 'A1', [0]);
    } catch (e) {
      err = e;
    }
    assert(err instanceof HeygenError);
    assertEquals((err as HeygenError).status, 409);
  } finally {
    stub.restore();
  }
});

Deno.test('completeDirectUpload: 400 (bytes não batem com o tipo) vira frase com o que fazer', async () => {
  const stub = stubFetch(() => new Response('{"error":{"code":"invalid_parameter","message":"x"}}', { status: 400 }));
  try {
    let err: unknown = null;
    try {
      await completeDirectUpload('k', 'A1', []);
    } catch (e) {
      err = e;
    }
    assert(err instanceof HeygenAssetRejected);
  } finally {
    stub.restore();
  }
});

Deno.test('heygenHumanError: erro padrão da API mostra o motivo da HeyGen, sem JSON cru', () => {
  const err = new HeygenError('heygen 400: {"error":{"code":"invalid_parameter","message":"Video is too short.","param":"file"}}', 400);
  assertEquals(heygenHumanError(err, false).message, 'A HeyGen não aceitou o pedido. Resposta da HeyGen: Video is too short.');
  assertEquals(heygenApiMessage('heygen 400: {"error":{"mess'), null);
  assertEquals(heygenApiMessage('outro erro {"message":"x"}'), null);
});

Deno.test('ASSET_ID_RE: id opaco sim, caminho não', () => {
  assert(ASSET_ID_RE.test('a1b2c3d4e5'));
  assert(!ASSET_ID_RE.test('../x'));
  assert(!ASSET_ID_RE.test('a/b/c/d/e'));
});

// ── clone de vídeo: todo erro sai com o motivo e o próximo passo ─────────────

const LIMIT_BODY = '{"error":{"code":"resource_limit_reached","message":"You have reached the limit of 5 verified avatar groups for your plan. Delete an avatar group you no longer use, or upgrade."}}';

Deno.test('heygenRequest: o erro guarda código, corpo e chamada para o log, sem a chave', async () => {
  const stub = stubFetch(() => new Response(LIMIT_BODY, { status: 400 }));
  try {
    let err: unknown = null;
    try {
      await heygenRequest('CHAVE-SECRETA', '/v3/avatars', { method: 'POST', body: '{}' });
    } catch (e) {
      err = e;
    }
    assert(err instanceof HeygenError);
    assertEquals((err as HeygenError).status, 400);
    assertEquals(heygenErrorCode(err), 'resource_limit_reached');
    const line = heygenLogLine(err);
    assertMatch(line, /^\/v3\/avatars status=400 code=resource_limit_reached body=\{/);
    assert(!line.includes('CHAVE-SECRETA'));
  } finally {
    stub.restore();
  }
});

Deno.test('heygenHumanError: limite do plano vira frase com o que fazer (o código decide, não a frase em inglês)', () => {
  const err = new HeygenError(`heygen 400: ${LIMIT_BODY}`, 400);
  const message = heygenHumanError(err, false).message;
  assertMatch(message, /limite do plano/);
  assertMatch(message, /Apague em app\.heygen\.com/);
  // erro antigo, sem o campo code: o código sai do texto
  assertEquals(heygenErrorCode(new Error('heygen 400: {"error":{"code":"resource_limit_reached"}}')), 'resource_limit_reached');
  assertEquals(heygenErrorCode(new Error('outra coisa {"code":"x_y_z"}')), null);
});

Deno.test('heygenTwinFailure: limite de clones, vídeo recusado, envio, tempo e rede têm frase própria', () => {
  const limit = heygenTwinFailure(new HeygenError(`heygen 400: ${LIMIT_BODY}`, 400, { code: 'resource_limit_reached', body: LIMIT_BODY }));
  assertEquals(limit.code, 'heygen_limit');
  assertMatch(limit.message, /limite de clones de vídeo do plano/);

  const refused = heygenTwinFailure(new HeygenError('heygen 400: {"error":{"code":"invalid_parameter","message":"Footage must contain a single person"}}', 400));
  assertEquals(refused.code, 'heygen_error');
  assertMatch(refused.message, /não aceitou este vídeo.*Resposta da HeyGen: Footage must contain a single person\. Confira o vídeo/);

  assertMatch(heygenTwinFailure(new HeygenUploadFailed('source', 'status 404')).message, /não está mais no armazenamento.*Envie o vídeo de novo/);
  // 403 do S3 no PUT é link vencido, não chave recusada
  const put = heygenTwinFailure(new HeygenUploadFailed('put', 'status 403 <Error>'));
  assertEquals(put.code, 'upload_failed');
  assert(!/chave/i.test(put.message));

  const timeout = heygenTwinFailure(new DOMException('Signal timed out.', 'TimeoutError'));
  assertEquals([timeout.status, timeout.code], [504, 'heygen_timeout']);
  assertMatch(heygenTwinFailure(new HeygenError('heygen 503: <html>', 503)).message, /instável/);
  assertEquals(heygenTwinFailure(new HeygenError('heygen 401: {}', 401)).code, 'not_connected');
  assertEquals(heygenTwinFailure(new TypeError('error sending request for url')).code, 'heygen_unreachable');

  // nada cai em internal_error (a tela trocaria por "Algo falhou do nosso lado")
  const unknown = heygenTwinFailure(new Error('qualquer coisa'));
  assertEquals(unknown.code, 'twin_failed');
  assertMatch(unknown.message, /Envie o vídeo de novo/);
});

Deno.test('uploadAssetFromUrl: PUT recusado pelo S3 vira HeygenUploadFailed, não erro de chave', async () => {
  const stub = stubFetch((url) => {
    if (url === 'https://storage/v.mp4') return new Response(new Uint8Array(8), { headers: { 'content-length': '8' } });
    if (url.endsWith('/v3/assets/direct-uploads')) return Response.json({ data: { asset_id: 'A1', upload_url: 'https://s3/put', upload_headers: {} } });
    if (url === 'https://s3/put') return new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 });
    return new Response('?', { status: 404 });
  });
  try {
    let err: unknown = null;
    try {
      await uploadAssetFromUrl('k', 'https://storage/v.mp4', { filename: 'a.mp4', contentType: 'video/mp4', idem: 'I' });
    } catch (e) {
      err = e;
    }
    assert(err instanceof HeygenUploadFailed);
    assertEquals((err as HeygenUploadFailed).stage, 'put');
    // tentou em stream e de novo com o arquivo em memória
    assertEquals(stub.calls.filter((c) => c.url === 'https://s3/put').length, 2);
  } finally {
    stub.restore();
  }
});

Deno.test('uploadAssetFromUrl: arquivo que sumiu do armazenamento vira HeygenUploadFailed de origem', async () => {
  const stub = stubFetch(() => new Response('not found', { status: 404 }));
  try {
    let err: unknown = null;
    try {
      await uploadAssetFromUrl('k', 'https://storage/v.mp4', { filename: 'a.mp4', contentType: 'video/mp4', idem: 'I' });
    } catch (e) {
      err = e;
    }
    assert(err instanceof HeygenUploadFailed);
    assertEquals((err as HeygenUploadFailed).stage, 'source');
  } finally {
    stub.restore();
  }
});

// ── correções da revisão ─────────────────────────────────────────────────────

const AVATAR_OK = { data: { avatar_item: { id: 'L1', group_id: 'G1', status: 'processing' }, avatar_group: { id: 'G1', name: 'Dan' } } };
const idemOf = (c: { init?: RequestInit }) => (c.init?.headers as Record<string, string>)['Idempotency-Key'];

Deno.test('createTwinWithRecovery: 5xx repete UMA vez com a mesma Idempotency-Key', async () => {
  let n = 0;
  const stub = stubFetch((url) => {
    if (url.endsWith('/v3/avatars')) return ++n === 1 ? new Response('<html>bad gateway</html>', { status: 502 }) : Response.json(AVATAR_OK);
    return new Response('?', { status: 404 });
  });
  try {
    const r = await createTwinWithRecovery('k', { name: 'Dan', assetId: 'A1' }, 'IDEM', { retryWaitMs: 0 });
    assertEquals([r.look.id, r.recovered], ['L1', true]);
    const posts = stub.calls.filter((c) => c.url.endsWith('/v3/avatars'));
    assertEquals(posts.map(idemOf), ['IDEM', 'IDEM']);
  } finally {
    stub.restore();
  }
});

Deno.test('createTwinWithRecovery: sem resposta nas duas vezes, acha o grupo recém-criado pelo nome', async () => {
  const now = Math.floor(Date.now() / 1000);
  const stub = stubFetch((url) => {
    if (url.endsWith('/v3/avatars')) return new Response('', { status: 504 });
    if (url.includes('/v3/avatars?ownership=private')) {
      return Response.json({ data: [
        { id: 'OLD', name: 'Dan', created_at: now - 86_400 },
        { id: 'OUTRO', name: 'Maria', created_at: now },
        { id: 'G9', name: 'Dan', created_at: now, status: 'processing' },
      ] });
    }
    if (url.includes('/v3/avatars/looks?') && url.includes('group_id=G9')) return Response.json({ data: [{ id: 'L9', status: 'processing', avatar_type: 'digital_twin' }] });
    return new Response('?', { status: 404 });
  });
  try {
    const r = await createTwinWithRecovery('k', { name: 'Dan', assetId: 'A1' }, 'IDEM', { retryWaitMs: 0 });
    assertEquals([r.look.id, r.look.group_id, r.group?.id, r.recovered], ['L9', 'G9', 'G9', true]);
    assertEquals(stub.calls.filter((c) => c.url.endsWith('/v3/avatars')).length, 2);
  } finally {
    stub.restore();
  }
});

Deno.test('createTwinWithRecovery: não achou → HeygenTwinUncertain, e a frase manda conferir na HeyGen', async () => {
  const stub = stubFetch((url) => {
    if (url.endsWith('/v3/avatars')) return new Response('', { status: 503 });
    if (url.includes('/v3/avatars?ownership=private')) return Response.json({ data: [] });
    return new Response('?', { status: 404 });
  });
  try {
    let err: unknown = null;
    try {
      await createTwinWithRecovery('k', { name: 'Dan', assetId: 'A1' }, 'IDEM', { retryWaitMs: 0 });
    } catch (e) {
      err = e;
    }
    assert(err instanceof HeygenTwinUncertain);
    const f = heygenTwinFailure(err);
    assertEquals(f.code, 'heygen_unconfirmed');
    assertMatch(f.message, /não deu para confirmar se o clone foi criado.*app\.heygen\.com.*"Dan"/);
    assert(!/não foi criado/.test(f.message));
  } finally {
    stub.restore();
  }
});

Deno.test('createTwinWithRecovery: recusa (4xx) sobe na hora, sem repetir nem procurar', async () => {
  const stub = stubFetch(() => new Response(LIMIT_BODY, { status: 400 }));
  try {
    let err: unknown = null;
    try {
      await createTwinWithRecovery('k', { name: 'Dan', assetId: 'A1' }, 'IDEM', { retryWaitMs: 0 });
    } catch (e) {
      err = e;
    }
    assertEquals(heygenErrorCode(err), 'resource_limit_reached');
    assertEquals(stub.calls.length, 1);
  } finally {
    stub.restore();
  }
});

Deno.test('createTwinWithRecovery: com o prazo quase no fim, pula a repetição e vai direto à busca', async () => {
  const stub = stubFetch((url) => {
    if (url.endsWith('/v3/avatars')) return new Response('', { status: 502 });
    return Response.json({ data: [] });
  });
  try {
    let err: unknown = null;
    try {
      await createTwinWithRecovery('k', { name: 'Dan', assetId: 'A1' }, 'IDEM', { retryWaitMs: 0, deadline: Date.now() + 5_000 });
    } catch (e) {
      err = e;
    }
    assert(err instanceof HeygenTwinUncertain);
    assertEquals(stub.calls.filter((c) => c.url.endsWith('/v3/avatars')).length, 1);
  } finally {
    stub.restore();
  }
});

Deno.test('findRecentAvatar: grupo antigo com o mesmo nome não conta', async () => {
  const stub = stubFetch(() => Response.json({ data: [{ id: 'OLD', name: 'Dan', created_at: 1_000 }] }));
  try {
    assertEquals(await findRecentAvatar('k', 'Dan', Date.now()), null);
  } finally {
    stub.restore();
  }
});

Deno.test('maskSecrets: URL assinada não vai para a tela nem para o log', () => {
  const url = 'https://x.supabase.co/storage/v1/object/sign/renders/director/uploads/a.mp4?token=eyJhbGciOi.SEGREDO';
  const s3 = 'https://s3/put?X-Amz-Signature=abc123&X-Amz-Credential=AKIA%2Fx&Signature=zzz&Key-Pair-Id=K38';
  assert(!maskSecrets(url).includes('SEGREDO'));
  for (const leak of ['abc123', 'AKIA', 'zzz', 'K38']) assert(!maskSecrets(s3).includes(leak));
  const err = new HeygenError(`heygen 400: {"error":{"code":"invalid_parameter","message":"Could not download ${url}"}}`, 400, {
    body: `{"error":{"code":"invalid_parameter","message":"Could not download ${url}"}}`, path: '/v3/avatars',
  });
  assert(!heygenLogLine(err).includes('SEGREDO'));
  assert(!heygenHumanError(err, false).message.includes('SEGREDO'));
  assert(!heygenTwinFailure(err).message.includes('SEGREDO'));
  assert(!heygenLogLine(new HeygenUploadFailed('put', `status 403 ${s3}`)).includes('abc123'));
});

Deno.test('erro da HeyGen sem JSON (HTML ou vazio) vira frase em português, nunca o corpo cru', () => {
  const html = heygenHumanError(new HeygenError('heygen 400: <html><body>Bad Request</body></html>', 400), false).message;
  assertMatch(html, /não aceitou o pedido \(código 400\).*app\.heygen\.com/);
  assert(!html.includes('<html>'));
  assertMatch(heygenHumanError(new HeygenError('heygen 502: ', 502), false).message, /instável agora \(código 502\)/);
  const twin = heygenTwinFailure(new HeygenError('heygen 422: <html>', 422)).message;
  assertMatch(twin, /não aceitou este vídeo para o clone \(código 422\).*Confira o vídeo/);
  assert(!twin.includes('<html>'));
});

Deno.test('heygenTwinFailure: 429, 402 e resposta sem avatar têm frase do clone', () => {
  const busy = heygenTwinFailure(new HeygenError('heygen 429: {"error":{"code":"rate_limit_exceeded","message":"Too many requests."}}', 429));
  assertEquals(busy.code, 'heygen_busy');
  assert(!/vídeos simultâneos/.test(busy.message));
  const plan = heygenTwinFailure(new HeygenError('heygen 402: {"error":{"code":"insufficient_credit","message":"x"}}', 402));
  assertEquals(plan.code, 'heygen_plan');
  assertMatch(plan.message, /criar o clone de vídeo/);
  assert(!/para este vídeo/.test(plan.message));
  // HeygenError sem status: a HeyGen respondeu, só não veio o avatar
  const empty = heygenTwinFailure(new HeygenError('A HeyGen não devolveu o id do avatar criado.'));
  assertEquals(empty.code, 'heygen_unconfirmed');
  assert(!/antes de a HeyGen responder/.test(empty.message));
  // "network" solto num texto qualquer não é erro de rede
  assertEquals(heygenTwinFailure(new Error('reset de estado: network de teste')).code, 'twin_failed');
  // o envio que passou do prazo diz que nada foi criado
  const slow = heygenTwinFailure(new HeygenUploadFailed('timeout', 'prazo do envio'));
  assertMatch(slow.message, /demorou demais.*nada foi criado/);
});

Deno.test('uploadAssetFromUrl: prazo estourado no envio vira HeygenUploadFailed de tempo', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (() => Promise.reject(new DOMException('Signal timed out.', 'TimeoutError'))) as typeof fetch;
  try {
    let err: unknown = null;
    try {
      await uploadAssetFromUrl('k', 'https://storage/v.mp4', { filename: 'a.mp4', contentType: 'video/mp4', idem: 'I', deadline: Date.now() + 50 });
    } catch (e) {
      err = e;
    }
    assert(err instanceof HeygenUploadFailed);
    assertEquals((err as HeygenUploadFailed).stage, 'timeout');
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test('findRecentAvatar: avatar de foto com o mesmo nome e hora não é o clone', async () => {
  const now = Math.floor(Date.now() / 1000);
  const stub = stubFetch((url) =>
    url.includes('/v3/avatars/looks?')
      ? Response.json({ data: [{ id: 'LP', status: 'completed', avatar_type: 'photo_avatar' }] })
      : Response.json({ data: [{ id: 'GP', name: 'Dan', created_at: now }] }));
  try {
    assertEquals(await findRecentAvatar('k', 'Dan', Date.now()), null);
  } finally {
    stub.restore();
  }
});

Deno.test('createTwinWithRecovery: firstCapMs solta o teto de 60 s da primeira tentativa (caminho sem envio)', async () => {
  const seen: number[] = [];
  const original = AbortSignal.timeout;
  AbortSignal.timeout = ((ms: number) => {
    seen.push(ms);
    return original.call(AbortSignal, ms);
  }) as typeof AbortSignal.timeout;
  const stub = stubFetch(() => Response.json(AVATAR_OK));
  try {
    const deadline = Date.now() + 120_000;
    await createTwinWithRecovery('k', { name: 'Dan', assetId: 'A1' }, 'I', { deadline });
    await createTwinWithRecovery('k', { name: 'Dan', assetId: 'A1' }, 'I', { deadline, firstCapMs: 120_000 });
    assertEquals(seen[0], 60_000);
    assert(seen[1] > 90_000 && seen[1] <= 95_000);
  } finally {
    stub.restore();
    AbortSignal.timeout = original;
  }
});

Deno.test('heygenHumanError: só 402 ou "insufficient_credit" viram "sem créditos"', () => {
  const sem = /sem créditos/;
  assertMatch(heygenHumanError(new HeygenError('heygen 402: {}', 402, { body: '{}' })).message, sem);
  assertMatch(heygenHumanError(new HeygenError('heygen 400: {"error":{"code":"insufficient_credit"}}', 400)).message, sem);
  // recusa por outro motivo (ex.: avatar sem consentimento) não pode virar falta de crédito
  const consent = heygenHumanError(new HeygenError(
    'heygen 400: {"error":{"code":"invalid_parameter","message":"Avatar is pending consent"}}', 400,
    { code: 'invalid_parameter', body: '{"error":{"code":"invalid_parameter","message":"Avatar is pending consent"}}' },
  ));
  assert(!sem.test(consent.message));
  assertMatch(consent.message, /pending consent/);
  assert(!heygenSemCredito(new HeygenError('heygen 400: {}', 400, { code: 'invalid_parameter' })));
  assert(heygenSemCredito(new HeygenError('heygen 400: {}', 400, { code: 'insufficient_credit' })));
  // vídeo que falhou lá com o motivo em texto
  assert(heygenSemCredito(new HeygenError('A HeyGen não conseguiu gerar o vídeo: Insufficient credit.')));
});

Deno.test('heygenRespostaCrua: guarda status, código e corpo sem segredo; erro de fora da HeyGen = null', () => {
  const body = '{"error":{"code":"insufficient_credit","message":"see https://x.io/a.mp4?Signature=abc&Policy=def"}}';
  const r = heygenRespostaCrua(new HeygenError(`heygen 402: ${body}`, 402, { code: 'insufficient_credit', body, path: '/v3/videos' }));
  assertEquals(r?.provedor, 'heygen');
  assertEquals(r?.status, 402);
  assertEquals(r?.codigo, 'insufficient_credit');
  assertEquals(r?.caminho, '/v3/videos');
  assert(r && !r.corpo.includes('abc') && !r.corpo.includes('def'));
  assert(r && r.corpo.length <= 1500);
  assertEquals(heygenRespostaCrua(new Error('rede caiu')), null);
  // vídeo que falhou lá (sem status HTTP) também fica guardado
  assertEquals(heygenRespostaCrua(new HeygenError('A HeyGen não conseguiu gerar o vídeo [x]: y.'))?.status, null);
});
