import { assertEquals, assertMatch } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { custoDaCorrecao, modeloDaCorrecao } from '../../functions/director-advance/correcao.ts';
import type { VideoModelEntry } from '../../functions/_shared/video-catalog.ts';

const entry = (model_id: string, extra: Partial<VideoModelEntry> = {}): VideoModelEntry => ({
  id: model_id, capability: 'scene_v2v', model_id, kind: 'official', version_hash: null,
  cost: { unit: 'per_second', usd: 0.1 }, limits: {}, input_template: {}, fallback_model_id: null,
  is_primary: false, active: true, required_inputs: [], provider: 'replicate', ...extra,
});
const aleph = entry('runwayml/aleph-2', {
  is_primary: true, label: 'Aleph 2', cost: { unit: 'per_second', usd: 0.336 }, limits: { duration_min: 2, duration_max: 30, max_bytes: 16777216 },
});
const kling = entry('kwaivgi/kling-v4.0', {
  label: 'Kling 4.0', cost: { unit: 'per_second', usd: 0.141, by_resolution: { '720p': 0.094, '1080p': 0.141 } },
  limits: { duration_min: 3, duration_max: 30, resolutions: ['720p', '1080p'] },
});
const wan = entry('wan-video/wan-2.7-videoedit', { limits: { duration_min: 2, duration_max: 10 } });
const outro = entry('x/y', { capability: 'scene_i2v' });

Deno.test('custoDaCorrecao: sem modelo pedido, o primário (Aleph 2) na duração da cena', () => {
  assertEquals(custoDaCorrecao([aleph, kling, wan, outro], { dur_s: 5, resolucao: '720p' }), { usd: 1.68, model_id: 'runwayml/aleph-2' });
});

Deno.test('custoDaCorrecao: modelo pedido, na resolução do vídeo', () => {
  assertEquals(custoDaCorrecao([aleph, kling], { dur_s: 5, resolucao: '720p', model_id: 'kwaivgi/kling-v4.0' }).usd, 0.47);
  assertEquals(custoDaCorrecao([aleph, kling], { dur_s: 5, resolucao: '1080p', model_id: 'kwaivgi/kling-v4.0' }).usd, 0.7);
});

Deno.test('modeloDaCorrecao: travas de duração e catálogo, com o motivo', () => {
  assertMatch(modeloDaCorrecao([wan], { dur_s: 14, resolucao: '720p', model_id: 'wan-video/wan-2.7-videoedit' }).motivo ?? '', /14 s.*até 10 s/);
  assertMatch(modeloDaCorrecao([kling], { dur_s: 5, resolucao: '720p', model_id: 'runwayml/aleph-2' }).motivo ?? '', /não está ativo/);
  assertMatch(modeloDaCorrecao([outro], { dur_s: 5, resolucao: '720p' }).motivo ?? '', /Nenhum modelo de edição/);
  assertEquals(modeloDaCorrecao([{ ...kling, active: false }], { dur_s: 5, resolucao: '720p' }).entry, null);
});

Deno.test('modeloDaCorrecao: a frase diz o limite que barra (curta: o mínimo; longa: o máximo)', () => {
  const kling2 = modeloDaCorrecao([kling], { dur_s: 2, resolucao: '720p', model_id: 'kwaivgi/kling-v4.0' });
  assertEquals(kling2, { entry: null, motivo: 'A cena tem 2 s; o Kling 4.0 aceita a partir de 3 s.' });
  // o número da cena não arredonda para o mínimo (2,6 s não vira "3 s; a partir de 3 s")
  assertEquals(
    modeloDaCorrecao([kling], { dur_s: 2.6, resolucao: '720p', model_id: 'kwaivgi/kling-v4.0' }).motivo,
    'A cena tem 2,6 s; o Kling 4.0 aceita a partir de 3 s.',
  );
  assertEquals(
    modeloDaCorrecao([wan], { dur_s: 14, resolucao: '720p', model_id: 'wan-video/wan-2.7-videoedit' }).motivo,
    'A cena tem 14 s; o wan-video/wan-2.7-videoedit aceita até 10 s.',
  );
});

Deno.test('custoDaCorrecao: modelo sem preço continua sem estimativa', () => {
  const r = custoDaCorrecao([{ ...kling, cost: { unit: 'per_second', usd: 0 } }], { dur_s: 5, resolucao: '720p' });
  assertEquals(r, { usd: null, model_id: 'kwaivgi/kling-v4.0' });
});
