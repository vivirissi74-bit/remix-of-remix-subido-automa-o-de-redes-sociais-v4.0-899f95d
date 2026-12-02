import { assertEquals } from 'jsr:@std/assert@1';
import {
  DIRECTOR_METADATA_KEY,
  DIRECTOR_PLATFORMS,
  directorCancelApplies,
  directorEventIsStale,
  directorJobFromMetadata,
  directorScheduleFrom,
  directorStatusFromPost,
  igPublishInFlight,
  reuseRequestId,
} from '../../functions/_shared/zernio.ts';

const NOW = Date.parse('2026-11-17T12:00:00Z');

Deno.test('vídeo publica no Instagram, no TikTok e no LinkedIn', () => {
  assertEquals([...DIRECTOR_PLATFORMS], ['instagram', 'tiktok', 'linkedin']);
  // a chave do Instagram é a de sempre: posts antigos continuam achando o job
  assertEquals(DIRECTOR_METADATA_KEY.instagram, 'director_job_id');
});

Deno.test('directorJobFromMetadata: acha a rede e o job pela metadata do post', () => {
  assertEquals(directorJobFromMetadata({ director_job_id: 'j1' }), { platform: 'instagram', jobId: 'j1' });
  assertEquals(directorJobFromMetadata({ director_tiktok_job_id: 'j2' }), { platform: 'tiktok', jobId: 'j2' });
  assertEquals(directorJobFromMetadata({ director_linkedin_job_id: 'j3' }), { platform: 'linkedin', jobId: 'j3' });
  assertEquals(directorJobFromMetadata({ piece_id: 'p1' }), null);
  assertEquals(directorJobFromMetadata({ director_job_id: '' }), null);
});

Deno.test('directorScheduleFrom: sem horário publica agora; com horário, só no futuro e até 180 dias', () => {
  assertEquals(directorScheduleFrom(undefined, NOW), { at: null });
  assertEquals(directorScheduleFrom('', NOW), { at: null });
  assertEquals(directorScheduleFrom(null, NOW), { at: null });
  assertEquals(directorScheduleFrom('2026-11-18T09:30:00-03:00', NOW), { at: '2026-11-18T12:30:00.000Z' });
  assertEquals('error' in directorScheduleFrom('amanhã', NOW), true);
  assertEquals('error' in directorScheduleFrom(123, NOW), true);
  // 5 min à frente: perto demais para o envio do vídeo
  assertEquals('error' in directorScheduleFrom('2026-11-17T12:05:00Z', NOW), true);
  assertEquals('error' in directorScheduleFrom('2027-06-01T12:00:00Z', NOW), true);
});

Deno.test('agendado futuro bloqueia um segundo envio da mesma rede', () => {
  assertEquals(igPublishInFlight({ request_id: 'r', status: 'scheduled' }, '', NOW), true);
  assertEquals(
    igPublishInFlight({ request_id: 'r', status: 'scheduled', scheduled_for: '2026-11-18T12:00:00Z' }, '', NOW),
    true,
  );
  // dentro da folga de 15 min depois da hora: ainda espera a confirmação
  assertEquals(
    igPublishInFlight({ request_id: 'r', status: 'scheduled', scheduled_for: '2026-11-17T11:50:00Z' }, '', NOW),
    true,
  );
});

Deno.test('o agendado nunca trava a rede: hora passada, cancelado ou expirado liberam', () => {
  assertEquals(
    igPublishInFlight({ request_id: 'r', status: 'scheduled', scheduled_for: '2026-11-17T11:30:00Z' }, '', NOW),
    false,
  );
  assertEquals(igPublishInFlight({ request_id: 'r', status: 'cancelled', zernio_post_id: 'p' }, '', NOW), false);
  assertEquals(igPublishInFlight({ request_id: 'r', status: 'expired', zernio_post_id: 'p' }, '', NOW), false);
  // o envio novo ganha outro request_id (o post antigo existiu)
  assertEquals(reuseRequestId({ request_id: 'r', status: 'cancelled', zernio_post_id: 'p' }) === 'r', false);
});

Deno.test('directorStatusFromPost: o estado de agora pelo post do Zernio', () => {
  const atual = { request_id: 'r', status: 'scheduled' as const, scheduled_for: '2026-11-18T12:00:00Z' };
  // apagado no Zernio (404) ou cancelado: livre
  assertEquals(directorStatusFromPost(null, atual, NOW), { status: 'cancelled' });
  assertEquals(directorStatusFromPost({ status: 'cancelled' }, atual, NOW), { status: 'cancelled' });
  assertEquals(directorStatusFromPost({ status: 'canceled' }, atual, NOW), { status: 'cancelled' });
  // agendado futuro continua; o horário do Zernio manda (pode ter mudado lá)
  assertEquals(directorStatusFromPost({ status: 'scheduled', scheduledFor: '2026-11-19T12:00:00Z' }, atual, NOW), {
    status: 'scheduled',
    scheduled_for: '2026-11-19T12:00:00Z',
  });
  // hora passada sem confirmação: expirado
  assertEquals(
    directorStatusFromPost({ status: 'scheduled' }, { ...atual, scheduled_for: '2026-11-17T11:00:00Z' }, NOW),
    { status: 'expired', scheduled_for: '2026-11-17T11:00:00Z' },
  );
  // saiu em parte numa rede só = recusado (não fica "publicando" para sempre)
  assertEquals(directorStatusFromPost({ status: 'partial' }, atual, NOW).status, 'failed');
  assertEquals(directorStatusFromPost({ status: 'failed' }, atual, NOW).status, 'failed');
  assertEquals(directorStatusFromPost({ status: 'published' }, atual, NOW).status, 'published');
  assertEquals(directorStatusFromPost({ status: 'publishing' }, atual, NOW).status, 'publishing');
});

Deno.test('webhook: evento de post antigo não mexe no envio de agora', () => {
  const atual = { request_id: 'r', status: 'scheduled' as const, zernio_post_id: 'novo' };
  assertEquals(directorEventIsStale(atual, 'velho'), true);
  assertEquals(directorEventIsStale(atual, 'novo'), false);
  assertEquals(directorEventIsStale({ request_id: 'r', status: 'pending' }, 'velho'), false);
  assertEquals(directorEventIsStale(atual, undefined), false);
});

Deno.test('webhook: cancelamento libera só o agendamento de agora', () => {
  const agendado = { request_id: 'r', status: 'scheduled' as const, zernio_post_id: 'p1' };
  assertEquals(directorCancelApplies(agendado, 'p1'), true);
  assertEquals(directorCancelApplies({ ...agendado, status: 'expired' }, 'p1'), true);
  assertEquals(directorCancelApplies(agendado, 'p0'), false);
  assertEquals(directorCancelApplies({ ...agendado, status: 'published' }, 'p1'), false);
  // envio novo em andamento, sem post ainda: cancelamento atrasado do antigo não derruba
  assertEquals(directorCancelApplies({ request_id: 'r2', status: 'pending' }, 'p0'), false);
  assertEquals(directorCancelApplies(undefined, 'p1'), false);
});
