// Testes do construtor de voz: só decisões puras, nenhuma chamada de rede.

import { assert, assertEquals, assertMatch } from 'jsr:@std/assert@1';

import {
  avatarVoiceAsClone, buildHeygenCloneBody, buildHeygenTtsBody, CLONE_PLAN_MESSAGE, cloneErrorMessage, clonePlanVerdict, costLabel, defaultFitsGender,
  DESIGN_PREVIEW_TEXT, ElevenHttpError, elevenHuman, heygenCloneFailure, isClonePlanRefusal, VoiceError, voicePaths, voiceRefOf, wavDurationSeconds,
  cloneRefusalMessage, presenterUsesVoice, remakeCloneStopMessage, voiceInUseMessage,
} from '../../functions/_shared/voices.ts';

const off = { connected: false, can_clone: null, slots_used: null, slot_limit: null };

Deno.test('voicePaths: IVC só com plano e vaga; senão HeyGen; nada conectado bloqueia com saída', () => {
  const p1 = voicePaths({ eleven: { connected: true, can_clone: true, slots_used: 1, slot_limit: 10 }, heygen: { connected: true } });
  assertEquals(p1.own.provider, 'elevenlabs');
  // Pay-as-you-go sem IVC (a conta do dono): clone vai para a HeyGen
  const p2 = voicePaths({ eleven: { connected: true, can_clone: false, slots_used: 0, slot_limit: 0 }, heygen: { connected: true } });
  assertEquals(p2.own.provider, 'heygen');
  assertEquals(p2.describe.provider, 'elevenlabs');
  const p3 = voicePaths({ eleven: { connected: true, can_clone: true, slots_used: 10, slot_limit: 10 }, heygen: { connected: false } });
  assertEquals(p3.own.provider, null);
  assertMatch(p3.own.blocked_reason ?? '', /cheias \(10\/10\)/);
  const p4 = voicePaths({ eleven: off, heygen: { connected: false } });
  assertEquals(p4.own.blocked_reason, 'Conecte o ElevenLabs ou a HeyGen para criar vozes.');
  assertEquals(p4.paste.provider, null);
  const p5 = voicePaths({ eleven: off, heygen: { connected: true } });
  assertEquals([p5.own.provider, p5.describe.provider, p5.library.provider, p5.paste.provider], ['heygen', 'heygen', 'heygen', null]);
});

Deno.test('voicePaths: num fluxo HeyGen, o clone nasce na HeyGen', () => {
  const eleven = { connected: true, can_clone: true, slots_used: 1, slot_limit: 10 };
  assertEquals(voicePaths({ eleven, heygen: { connected: true } }, 'heygen').own.provider, 'heygen');
  // sem HeyGen conectada, o pedido não vira beco sem saída
  assertEquals(voicePaths({ eleven, heygen: { connected: false } }, 'heygen').own.provider, 'elevenlabs');
});

Deno.test('wavDurationSeconds: lê o cabeçalho PCM; não-WAV = null', () => {
  const rate = 44100;
  const seconds = 2;
  const dataSize = rate * 2 * seconds; // mono 16-bit
  const buf = new Uint8Array(44 + dataSize);
  const v = new DataView(buf.buffer);
  const put = (o: number, s: string) => [...s].forEach((c, i) => (buf[o + i] = c.charCodeAt(0)));
  put(0, 'RIFF'); v.setUint32(4, 36 + dataSize, true); put(8, 'WAVE');
  put(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  put(36, 'data'); v.setUint32(40, dataSize, true);
  assertEquals(wavDurationSeconds(buf), 2);
  assertEquals(wavDurationSeconds(new Uint8Array(100)), null);
});

Deno.test('buildHeygenCloneBody: instant, pt, similarity max, nome ≤64, gênero só válido', () => {
  const b = buildHeygenCloneBody({ name: 'x'.repeat(80), url: 'https://a/s.wav', gender: 'female' });
  assertEquals(b.mode, 'instant');
  assertEquals((b.name as string).length, 64);
  assertEquals(b.audio, [{ type: 'url', url: 'https://a/s.wav' }]);
  assertEquals([b.language, b.similarity, b.remove_background_noise, b.gender], ['pt', 'max', true, 'female']);
  assert(!('gender' in buildHeygenCloneBody({ name: 'a', url: 'u', gender: 'outro' })));
});

Deno.test('buildHeygenTtsBody: clone instantâneo com expressiveness_boost 0.5', () => {
  const b = buildHeygenTtsBody({ text: 'Olá', voiceId: 'V' });
  assertEquals([b.model, b.voice_id, b.language, b.expressiveness_boost], ['heygen-voice-1', 'V', 'pt', 0.5]);
});

Deno.test('voiceRefOf: só voz pronta; clone HeyGen fala pelo TTS próprio', () => {
  const base = { provider: 'heygen' as const, provider_voice_id: 'V', source: 'clone' as const, status: 'ready' as const, gender: null };
  assertEquals(voiceRefOf(base), { provider: 'heygen', voice_id: 'V', heygen_model: true, gender: null });
  assertEquals(voiceRefOf({ ...base, source: 'library' })?.heygen_model, false);
  assertEquals(voiceRefOf({ ...base, status: 'processing' }), null);
  assertEquals(voiceRefOf({ ...base, provider_voice_id: null }), null);
  assertEquals(voiceRefOf(null), null);
});

Deno.test('erros: ElevenLabs e HeyGen viram frase e status do contrato', () => {
  const plan = elevenHuman(new ElevenHttpError(403, '{"detail":{"status":"free_users_not_allowed","message":"x"}}'), 'adicionar a voz');
  assert(plan instanceof VoiceError && plan.status === 403);
  const slots = elevenHuman(new ElevenHttpError(400, '{"detail":{"status":"voice_limit_reached","message":"limit"}}'), 'clonar');
  assertEquals((slots as VoiceError).code, 'slots_full');
  assertEquals((elevenHuman(new ElevenHttpError(401, 'bad'), 'clonar') as VoiceError).status, 412);
  assertEquals((elevenHuman(new ElevenHttpError(404, 'nope'), 'ler') as VoiceError).status, 404);
  assertMatch(heygenCloneFailure('INVALID_AUDIO'), /Grave de novo/);
  assertMatch(heygenCloneFailure('TRAINING_FAILED'), /TRAINING_FAILED/);
});

Deno.test('costLabel, gênero da voz padrão e texto das prévias', () => {
  assertEquals(costLabel({ usd: 0, verified: true }, 'x'), 'incluso no seu plano do provedor');
  assertEquals(costLabel({ usd: 0, verified: true }, 'x', 'elevenlabs'), 'incluso no seu plano da ElevenLabs');
  assertEquals(costLabel({ usd: 0, verified: true }, 'x', 'heygen'), 'incluso no seu plano da HeyGen');
  assertEquals(costLabel({ usd: 1, verified: false }, 'x'), 'a confirmar');
  assertEquals(costLabel(null, 'fixo'), 'fixo');
  assert(defaultFitsGender({ gender: 'female' }, 'female'));
  assert(defaultFitsGender({ gender: null }, null));
  assert(!defaultFitsGender({ gender: null }, 'male'));
  assert(DESIGN_PREVIEW_TEXT.length >= 100 && DESIGN_PREVIEW_TEXT.length <= 1000);
});

Deno.test('avatarVoiceAsClone: só voz do avatar, HeyGen, que é clone HeyGen Voice pronto', () => {
  const clone = { provider: 'heygen' as const, provider_voice_id: 'V', source: 'clone' as const, status: 'ready' as const, gender: null };
  const choice = { provider: 'heygen', voice_id: 'V', source: 'avatar' };
  assertEquals(avatarVoiceAsClone(choice, clone), { provider: 'heygen', voice_id: 'V', heygen_model: true, gender: null });
  assertEquals(avatarVoiceAsClone(choice, { ...clone, source: 'library' }), null, 'catálogo segue como voice_id');
  assertEquals(avatarVoiceAsClone({ ...choice, source: 'job' }, clone), null);
  assertEquals(avatarVoiceAsClone({ ...choice, provider: 'elevenlabs' }, clone), null);
  assertEquals(avatarVoiceAsClone(choice, { ...clone, status: 'processing' }), null);
  assertEquals(avatarVoiceAsClone(choice, { ...clone, provider_voice_id: 'OUTRA' }), null);
  assertEquals(avatarVoiceAsClone(choice, null), null);
});

Deno.test('clone sem plano: frase do clone (Starter), não a da biblioteca (Creator)', () => {
  const ivc = '{"detail":{"status":"can_not_use_instant_voice_cloning","message":"Your subscription does not include instant voice cloning."}}';
  const e1 = elevenHuman(new ElevenHttpError(403, ivc), 'clonar a voz') as VoiceError;
  assertEquals([e1.status, e1.code, e1.message], [403, 'plan', CLONE_PLAN_MESSAGE]);
  // só a frase, sem o status
  const e2 = elevenHuman(new ElevenHttpError(400, '{"detail":"Your subscription does not include instant voice cloning."}'), 'clonar') as VoiceError;
  assertEquals(e2.message, CLONE_PLAN_MESSAGE);
  // paid_plan_required, mesmo vindo como 402, é plano e não crédito
  const e3 = elevenHuman(new ElevenHttpError(402, '{"detail":{"status":"paid_plan_required","message":"x"}}'), 'clonar') as VoiceError;
  assertEquals(e3.message, CLONE_PLAN_MESSAGE);
  // a voz da biblioteca continua com a frase do Creator
  const lib = elevenHuman(new ElevenHttpError(403, '{"detail":{"status":"free_users_not_allowed","message":"Free users cannot use library voices"}}'), 'adicionar') as VoiceError;
  assertMatch(lib.message, /biblioteca exige o plano Creator/);
  assert(isClonePlanRefusal('', 'Instant voice cloning is not allowed on your plan'));
  assert(!isClonePlanRefusal('', 'Your subscription does not include library voices'));
});

Deno.test('cloneErrorMessage: frase pronta para o director-advance; desconhecido = null', () => {
  assertEquals(cloneErrorMessage(403, '{"detail":{"status":"can_not_use_instant_voice_cloning","message":"m"}}'), CLONE_PLAN_MESSAGE);
  assertMatch(cloneErrorMessage(401, '{"detail":{"status":"missing_permissions","message":"The API key you used is missing the permission voices_write to execute this operation."}}') ?? '', /voices_write/);
  assertMatch(cloneErrorMessage(400, '{"detail":{"status":"voice_limit_reached","message":"limit"}}') ?? '', /vagas de voz/);
  assertEquals(cloneErrorMessage(500, 'boom'), null);
  assertEquals(cloneErrorMessage(404, 'nope'), null);
});

Deno.test('clonePlanVerdict: só true libera; sem user_read ou erro = não deu para conferir', () => {
  assertEquals(clonePlanVerdict(200, '{"tier":"starter","can_use_instant_voice_cloning":true}'), { ok: true, tier: 'starter', reason: null });
  const free = clonePlanVerdict(200, '{"tier":"free","can_use_instant_voice_cloning":false}');
  assertEquals(free.ok, false);
  // o nome "free" que a ElevenLabs devolve não chega cru à pessoa
  assertEquals(free.reason, CLONE_PLAN_MESSAGE);
  assertMatch(free.reason ?? '', /Seu plano da ElevenLabs não clona voz: o clone começa no plano Starter/);
  const noPerm = clonePlanVerdict(401, '{"detail":{"status":"missing_permissions","message":"The API key you used is missing the permission user_read to execute this operation."}}');
  assertEquals(noPerm.ok, null);
  assertMatch(noPerm.reason ?? '', /Não deu para conferir o seu plano.*"User"/);
  assertEquals(clonePlanVerdict(500, 'x').ok, null);
  assertEquals(clonePlanVerdict(200, '{"tier":"x"}').ok, null);
  assertEquals(clonePlanVerdict(200, 'não é json').ok, null);
});

Deno.test('remakeCloneStopMessage: motivo + o vídeo parou sem trocar de voz + saídas (D10)', () => {
  const msg = remakeCloneStopMessage(CLONE_PLAN_MESSAGE);
  assertMatch(msg, /^Seu plano da ElevenLabs não clona voz/);
  assert(!/Mude o plano ou escolha uma voz pronta\./.test(msg));
  assertMatch(msg, /sem trocar a sua voz por outra/);
  assertMatch(msg, /Outra voz/);
  assertMatch(msg, /Retomar produção/);
});

Deno.test('cloneRefusalMessage: só oferece a HeyGen quando ela está conectada (D10)', () => {
  assertEquals(cloneRefusalMessage('Recusado.', false), 'Recusado.');
  assertEquals(cloneRefusalMessage('Recusado.', true), 'Recusado. Se preferir, clone pela HeyGen.');
});

Deno.test('presenterUsesVoice: confere cada lugar onde o cadastro guarda voz (D12)', () => {
  const el = { id: 'row-1', provider: 'elevenlabs' as const, provider_voice_id: 'EL1234567890' };
  const hg = { id: 'row-2', provider: 'heygen' as const, provider_voice_id: 'hg-voice' };
  assert(presenterUsesVoice({ elevenlabs_voice_id: 'EL1234567890' }, el));
  assert(presenterUsesVoice({ heygen_voice: { provider: 'elevenlabs', voice_id: 'EL1234567890' } }, el));
  assert(presenterUsesVoice({ heygen_voice: { provider: 'heygen', voice_id: 'hg-voice' } }, hg));
  assert(presenterUsesVoice({ provider_voice_id: 'hg-voice' }, hg));
  assert(presenterUsesVoice({ brand_voice_id: 'row-2' }, hg));
  assert(presenterUsesVoice({ provider: 'heygen', voice_id: 'hg-voice' }, hg));
  // mesmo id em outro provedor, voz do catálogo do Replicate ou nada salvo: não usa
  assert(!presenterUsesVoice({ heygen_voice: { provider: 'heygen', voice_id: 'EL1234567890' } }, el));
  assert(!presenterUsesVoice({ provider: 'replicate', voice_id: 'hg-voice' }, hg));
  assert(!presenterUsesVoice({ elevenlabs_voice_id: 'hg-voice' }, hg));
  assert(!presenterUsesVoice(null, el));
  assert(!presenterUsesVoice({ elevenlabs_voice_id: 'x' }, { ...el, provider_voice_id: null }));
});

Deno.test('voiceInUseMessage: quem usa, com o gênero do cadastro (D12)', () => {
  assertEquals(
    voiceInUseMessage([{ name: 'Samuel', gender: 'male' }]),
    'Essa voz está em uso pelo apresentador Samuel. Troque a voz dele antes de apagar.',
  );
  assertEquals(
    voiceInUseMessage([{ name: 'Ana', gender: 'female' }]),
    'Essa voz está em uso pela apresentadora Ana. Troque a voz dela antes de apagar.',
  );
  assertEquals(
    voiceInUseMessage([{ name: 'Ana' }, { name: 'Bia' }, { name: 'Caio' }]),
    'Essa voz está em uso pelos apresentadores Ana, Bia e Caio. Troque a voz deles antes de apagar.',
  );
});
