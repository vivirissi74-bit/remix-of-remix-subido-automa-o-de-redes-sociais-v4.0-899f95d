import { assertEquals } from 'jsr:@std/assert@1';
import { IG_PENDING_STALE_MS, igPublishInFlight } from '../../functions/_shared/zernio.ts';

const NOW = Date.parse('2026-11-06T20:00:00Z');
const base = { request_id: 'r1' } as const;

Deno.test('igPublishInFlight: publicado ou publicando bloqueia; sem estado ou falhou, não', () => {
  assertEquals(igPublishInFlight(undefined, '', NOW), false);
  assertEquals(igPublishInFlight({ ...base, status: 'failed' }, '', NOW), false);
  assertEquals(igPublishInFlight({ ...base, status: 'publishing' }, '', NOW), true);
  assertEquals(igPublishInFlight({ ...base, status: 'published' }, '', NOW), true);
});

Deno.test('igPublishInFlight: pending recente bloqueia; vencido sem post libera', () => {
  const recente = { ...base, status: 'pending' as const, started_at: NOW - 60_000 };
  assertEquals(igPublishInFlight(recente, '', NOW), true);
  const vencido = { ...base, status: 'pending' as const, started_at: NOW - IG_PENDING_STALE_MS - 1 };
  assertEquals(igPublishInFlight(vencido, '', NOW), false);
  assertEquals(igPublishInFlight({ ...vencido, zernio_post_id: 'p1' }, '', NOW), true);
  // reserva antiga sem started_at: usa o updated_at do job
  const antigo = { ...base, status: 'pending' as const };
  assertEquals(igPublishInFlight(antigo, new Date(NOW - IG_PENDING_STALE_MS - 1).toISOString(), NOW), false);
  assertEquals(igPublishInFlight(antigo, new Date(NOW - 60_000).toISOString(), NOW), true);
});
