import { assertEquals } from 'jsr:@std/assert@1';
import { requestedChannelsFor } from '../../functions/_shared/saga.ts';

Deno.test('requestedChannelsFor: a chamada manda; na retomada valem os formatos gravados no job', () => {
  assertEquals(requestedChannelsFor(['x_post'], { requested_channel_types: ['instagram_carousel'] }), ['x_post']);
  assertEquals(
    requestedChannelsFor(undefined, { requested_channel_types: ['instagram_carousel', 'linkedin_post'] }),
    ['instagram_carousel', 'linkedin_post'],
  );
  assertEquals(requestedChannelsFor([], { requested_channel_types: ['instagram_post'] }), ['instagram_post']);
});

Deno.test('requestedChannelsFor: valor gravado inválido é ignorado', () => {
  assertEquals(requestedChannelsFor(undefined, { requested_channel_types: ['canal_que_nao_existe'] }), undefined);
  assertEquals(requestedChannelsFor(undefined, { requested_channel_types: 'instagram_post' }), undefined);
  assertEquals(requestedChannelsFor(undefined, null), undefined);
  assertEquals(requestedChannelsFor(undefined, {}), undefined);
});
