import { assert, assertEquals, assertNotEquals } from 'jsr:@std/assert@1';
import { CHANNEL_TO_PLATFORM, reuseRequestId, tiktokCannotPost, tiktokSettingsFrom } from '../../functions/_shared/zernio.ts';

Deno.test('tiktokSettingsFrom: sem creator-info vai público, tudo ligado, selo de IA e os consentimentos', () => {
  assertEquals(tiktokSettingsFrom(null), {
    privacy_level: 'PUBLIC_TO_EVERYONE',
    allow_comment: true,
    allow_duet: true,
    allow_stitch: true,
    content_preview_confirmed: true,
    express_consent_given: true,
    video_made_with_ai: true,
  });
});

Deno.test('tiktokSettingsFrom: respeita o que o criador desligou e a privacidade que a conta oferece', () => {
  const info = {
    privacyLevels: [
      { value: 'FOLLOWER_OF_CREATOR', label: 'Seguidores' },
      { value: 'SELF_ONLY', label: 'Só eu' },
    ],
    postingLimits: {
      interactionSettings: {
        allow_comment: { enabled: true },
        allow_duet: { enabled: false },
        allow_stitch: { enabled: false },
      },
    },
  };
  const out = tiktokSettingsFrom(info);
  assertEquals(out.privacy_level, 'FOLLOWER_OF_CREATOR');
  assertEquals(out.allow_comment, true);
  assertEquals(out.allow_duet, false);
  assertEquals(out.allow_stitch, false);
});

Deno.test('tiktokSettingsFrom: público quando a lista inclui', () => {
  const info = { privacyLevels: [{ value: 'SELF_ONLY' }, { value: 'PUBLIC_TO_EVERYONE' }] };
  assertEquals(tiktokSettingsFrom(info).privacy_level, 'PUBLIC_TO_EVERYONE');
});

Deno.test('tiktokCannotPost: só quando o TikTok diz que não', () => {
  assertEquals(tiktokCannotPost({ creator: { canPostMore: false } }), true);
  assertEquals(tiktokCannotPost({ creator: { canPostMore: true } }), false);
  assertEquals(tiktokCannotPost(null), false);
});

Deno.test('reuseRequestId: falha ou reserva sem post reaproveita; com post ou publicado, novo', () => {
  assertEquals(reuseRequestId({ status: 'failed', request_id: 'r1' }), 'r1');
  assertEquals(reuseRequestId({ status: 'pending', request_id: 'r2' }), 'r2');
  assertNotEquals(reuseRequestId({ status: 'failed', request_id: 'r3', zernio_post_id: 'p' }), 'r3');
  // estado do TikTok antigo (sem request_id): id novo
  assert(reuseRequestId({ status: 'failed' }).length > 10);
  assert(reuseRequestId(undefined).length > 10);
});

Deno.test('Reel da Biblioteca publica no Instagram (D6)', () => {
  assertEquals(CHANNEL_TO_PLATFORM.instagram_reel, 'instagram');
});
