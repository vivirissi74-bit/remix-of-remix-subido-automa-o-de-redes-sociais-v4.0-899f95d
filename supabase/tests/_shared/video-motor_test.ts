import { assertEquals } from 'jsr:@std/assert@1';

import { geracaoPagaNoAr, PAUSA_DO_MOTOR_MS, pausaDoMotorMs, prediccoesDoJob, voltouDePausa } from '../../functions/_shared/video-motor.ts';

Deno.test('geracaoPagaNoAr: quadros, cenas e cena extra pendentes', () => {
  assertEquals(geracaoPagaNoAr({ pending_kf: [{ shot: 1 }] }), true);
  assertEquals(geracaoPagaNoAr({ pending_vid: [{ shot: 2 }] }), true);
  assertEquals(geracaoPagaNoAr({ pending_ab: [{ shot: 2 }] }), true);
});

Deno.test('geracaoPagaNoAr: remake, avatar e agente com uma pendência', () => {
  assertEquals(geracaoPagaNoAr({ remake: { pending: { stage: 'visual', id: 'x' } } }), true);
  assertEquals(geracaoPagaNoAr({ avatar: { pending: { id: 'v' } } }), true);
  assertEquals(geracaoPagaNoAr({ agent: { pending: { id: 'v' } } }), true);
});

Deno.test('geracaoPagaNoAr: nada no ar', () => {
  assertEquals(geracaoPagaNoAr(null), false);
  assertEquals(geracaoPagaNoAr({}), false);
  assertEquals(geracaoPagaNoAr({ pending_kf: [], pending_vid: [], remake: { pending: null } }), false);
  // pendência de montagem não é geração paga
  assertEquals(geracaoPagaNoAr({ pending_mux: { log: 'x' }, claude: { tipo: 'montagem' } }), false);
});

Deno.test('voltouDePausa: nunca tocado ou parado há mais de 10 min', () => {
  const agora = Date.parse('2026-11-12T12:00:00Z');
  assertEquals(voltouDePausa(null, agora), true);
  assertEquals(voltouDePausa(undefined, agora), true);
  assertEquals(voltouDePausa('lixo', agora), true);
  assertEquals(voltouDePausa(new Date(agora - PAUSA_DO_MOTOR_MS - 1000).toISOString(), agora), true);
});

Deno.test('voltouDePausa: em produção contínua não regrava o carimbo', () => {
  const agora = Date.parse('2026-11-12T12:00:00Z');
  assertEquals(voltouDePausa(new Date(agora - 60_000).toISOString(), agora), false);
  assertEquals(voltouDePausa(new Date(agora - PAUSA_DO_MOTOR_MS + 1000).toISOString(), agora), false);
});

Deno.test('voltouDePausa: com muitos vídeos ativos, a volta do rodízio não é pausa', () => {
  const agora = Date.parse('2026-11-12T12:00:00Z');
  const ha = (min: number) => new Date(agora - min * 60_000).toISOString();
  // 15 ativos: cada um recebe tick a cada 15 min; o limite vira 30 min
  assertEquals(pausaDoMotorMs(15), 30 * 60_000);
  assertEquals(voltouDePausa(ha(16), agora, 15), false);
  assertEquals(voltouDePausa(ha(31), agora, 15), true);
  // poucos ativos: vale o piso de 10 min
  assertEquals(pausaDoMotorMs(3), PAUSA_DO_MOTOR_MS);
  assertEquals(voltouDePausa(ha(11), agora, 3), true);
  assertEquals(voltouDePausa(null, agora, 15), true);
});

Deno.test('prediccoesDoJob: todo rp_id dos artefatos e a etapa paga do remake', () => {
  const ids = prediccoesDoJob({
    pending_kf: [{ shot: 1, rp_id: 'kf1' }, { shot: 2, hf_job: 'hf' }],
    pending_vid: [{ shot: 1, rp_id: 'v1' }, { shot: 2, rp_id: 'v1' }],
    srv: { fase: 'cenas', pend: [{ shot: 1, rp_id: 'm1' }] },
    srv_legenda: { rp_id: 'leg' },
    remake: { pending: { stage: 'visual', id: 'rem' } },
    outro: { stage: 'voice', id: 'heygen-nao' },
  });
  assertEquals(ids.sort(), ['kf1', 'leg', 'm1', 'rem', 'v1']);
  assertEquals(prediccoesDoJob(null), []);
});
