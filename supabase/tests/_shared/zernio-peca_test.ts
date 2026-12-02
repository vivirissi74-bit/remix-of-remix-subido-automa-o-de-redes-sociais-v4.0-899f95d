import { assertEquals } from 'jsr:@std/assert@1';
import { pieceAttemptReusable, pieceCancelBlocked, staleTransition, syncMayOverwrite } from '../../functions/_shared/zernio.ts';

Deno.test('pieceAttemptReusable: falha sem post sempre; pendente só vencido e sem post', () => {
  const now = Date.parse('2026-11-12T12:00:00Z');
  assertEquals(pieceAttemptReusable({ status: 'failed', zernio_post_id: null }, now), true);
  assertEquals(pieceAttemptReusable({ status: 'failed', zernio_post_id: 'p1' }, now), false);
  assertEquals(pieceAttemptReusable({ status: 'pending', zernio_post_id: null, updated_at: '2026-11-12T11:40:00Z' }, now), true);
  assertEquals(pieceAttemptReusable({ status: 'pending', zernio_post_id: null, updated_at: '2026-11-12T11:55:00Z' }, now), false);
  assertEquals(pieceAttemptReusable({ status: 'pending', zernio_post_id: 'p1', updated_at: '2026-11-12T11:00:00Z' }, now), false);
  assertEquals(pieceAttemptReusable({ status: 'scheduled', zernio_post_id: null, updated_at: '2026-11-12T11:00:00Z' }, now), false);
  assertEquals(pieceAttemptReusable(null, now), false);
});

Deno.test('staleTransition: agendado atrasado não regride; post de outro id não mexe', () => {
  assertEquals(staleTransition({ status: 'publishing' }, 'scheduled', 'p1'), true);
  assertEquals(staleTransition({ status: 'failed' }, 'scheduled', 'p1'), true);
  assertEquals(staleTransition({ status: 'pending' }, 'scheduled', 'p1'), false);
  assertEquals(staleTransition({ status: 'scheduled', zernio_post_id: 'p1' }, 'published', 'p1'), false);
  assertEquals(staleTransition({ status: 'scheduled', zernio_post_id: 'p1' }, 'published', 'p2'), true);
  assertEquals(staleTransition({ status: 'pending', zernio_post_id: null }, 'failed', 'p2'), false);
});

Deno.test('pieceCancelBlocked: envio em andamento recusa; vencido, agendado ou com post libera', () => {
  const now = Date.parse('2026-11-12T12:00:00Z');
  assertEquals(pieceCancelBlocked({ status: 'pending', zernio_post_id: null, updated_at: '2026-11-12T11:55:00Z' }, now), true);
  assertEquals(pieceCancelBlocked({ status: 'pending', zernio_post_id: null, updated_at: '2026-11-12T11:40:00Z' }, now), false);
  assertEquals(pieceCancelBlocked({ status: 'pending', zernio_post_id: null }, now), true);
  assertEquals(pieceCancelBlocked({ status: 'pending', zernio_post_id: 'p1', updated_at: '2026-11-12T11:59:00Z' }, now), false);
  assertEquals(pieceCancelBlocked({ status: 'scheduled', zernio_post_id: 'p1' }, now), false);
  assertEquals(pieceCancelBlocked(null, now), false);
});

Deno.test('syncMayOverwrite: cancelado não volta; publicado não regride', () => {
  assertEquals(syncMayOverwrite('cancelled', 'published'), false);
  assertEquals(syncMayOverwrite('cancelled', 'scheduled'), false);
  assertEquals(syncMayOverwrite('published', 'published'), true);
  assertEquals(syncMayOverwrite('published', 'failed'), false);
  assertEquals(syncMayOverwrite('scheduled', 'published'), true);
  assertEquals(syncMayOverwrite('publishing', 'failed'), true);
});
