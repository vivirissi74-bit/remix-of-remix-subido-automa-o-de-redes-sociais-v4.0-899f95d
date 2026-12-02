import { assert, assertEquals, assertMatch } from 'jsr:@std/assert@1';

import {
  applyClipSwap, clipOfShot, computeEditModes, estimateLabel, pickV2vModel, redoAdjustment,
  custoDaRemontagem, resolucaoDoVideo, validateSceneEditRequest,
} from '../../functions/_shared/scene-edit.ts';
import type { VideoModelEntry } from '../../functions/_shared/video-catalog.ts';

const entry = (model_id: string, extra: Partial<VideoModelEntry> = {}): VideoModelEntry => ({
  id: model_id, capability: 'scene_v2v', model_id, kind: 'official', version_hash: null,
  cost: { unit: 'per_second', usd: 0.1 }, limits: {}, input_template: {}, fallback_model_id: null,
  is_primary: false, active: true, required_inputs: [], provider: 'replicate', ...extra,
});

const kling = entry('kwaivgi/kling-v4.0', {
  cost: { unit: 'per_second', usd: 0.141, by_resolution: { '720p': 0.094, '1080p': 0.141 } },
  limits: { duration_min: 3, duration_max: 30, resolutions: ['720p', '1080p'] },
});
const wan = entry('wan-video/wan-2.7-videoedit', { cost: { unit: 'per_second', usd: 0.1 }, limits: { duration_min: 2, duration_max: 10 } });

Deno.test('pickV2vModel: primário se cabe; senão o mais barato que cabe; nada cabe = null', () => {
  // em 1080p o Wan sai mais barato; em 720p (padrão), o Kling
  assertEquals(pickV2vModel([kling, wan], 8, '1080p')?.model_id, 'wan-video/wan-2.7-videoedit');
  assertEquals(pickV2vModel([kling, wan], 8)?.model_id, 'kwaivgi/kling-v4.0');
  assertEquals(pickV2vModel([kling, wan], 14)?.model_id, 'kwaivgi/kling-v4.0');
  assertEquals(pickV2vModel([{ ...kling, is_primary: true }, wan], 8)?.model_id, 'kwaivgi/kling-v4.0');
  assertEquals(pickV2vModel([wan], 14), null);
  assertEquals(pickV2vModel([wan], 1), null);
});

const videos = [
  { shot: 1, path: 'v1.mp4', dur_s: 6 },
  { shot: 2, path: 'v2.mp4', dur_s: 14, members: [2, 3] },
];

Deno.test('computeEditModes: grupo tem escopo inteiro; edit e redo com custo e motivo', () => {
  const m = computeEditModes({
    mode: null, videos, v2v: [wan], replicateConnected: true, hfConnected: true, engine: 'higgsfield', sceneEntry: null,
  });
  assertEquals(Object.keys(m).sort(), ['1', '2', '3']);
  assertEquals(m['3'].scope, [2, 3]);
  assert(m['1'].edit.available);
  assertEquals(m['1'].edit.usd, 0.6);
  assertEquals(m['1'].edit.model_id, 'wan-video/wan-2.7-videoedit');
  assert(!m['2'].edit.available);
  assertMatch(m['2'].edit.reason ?? '', /14 s; os modelos de edição aceitam até 10 s/);
  assert(m['1'].redo.available);
  assertEquals(m['1'].redo.usd, null, 'Higgsfield: crédito, sem US$');
});

Deno.test('computeEditModes: sem Replicate/Higgsfield e modos sem cenas', () => {
  const off = computeEditModes({
    mode: null, videos, v2v: [wan], replicateConnected: false, hfConnected: false, engine: 'replicate', sceneEntry: null,
  });
  assertEquals(off['1'].edit.reason, 'Editar com texto precisa do Replicate conectado.');
  assertEquals(off['1'].redo.reason, 'Refazer esta cena precisa do Replicate conectado.');
  const rp = computeEditModes({
    mode: null, videos, v2v: [], replicateConnected: true, hfConnected: true, engine: 'replicate',
    sceneEntry: entry('bytedance/seedance-2.0', { capability: 'scene_i2v', cost: { unit: 'per_second', usd: 0.18 } }),
  });
  assertEquals(rp['1'].redo.usd, 1.08);
  assertMatch(rp['1'].edit.reason ?? '', /Nenhum modelo de edição/);
  assertEquals(computeEditModes({ mode: 'avatar_video', videos, v2v: [wan], replicateConnected: true, hfConnected: true, engine: 'higgsfield', sceneEntry: null }), {});
});

Deno.test('clipOfShot, applyClipSwap (edit empilha, undo desempilha) e ajuste do refazer', () => {
  assertEquals(clipOfShot(videos, 3)?.shot, 2);
  assertEquals(clipOfShot(videos, 9), null);
  const edited = { shot: 2, path: 'v2-e1.mp4', dur_s: 14, members: [2, 3] };
  const a = applyClipSwap(videos, {}, edited, 'edit');
  assertEquals(a.videos[1].path, 'v2-e1.mp4');
  assertEquals(a.versions['2'].map((c) => c.path), ['v2.mp4']);
  const b = applyClipSwap(a.videos, a.versions, a.versions['2'][0], 'undo');
  assertEquals(b.videos[1].path, 'v2.mp4');
  assertEquals(b.versions['2'], []);
  assertEquals(redoAdjustment([2, 3], 3, 'mais luz'), 'Adjustment for scene 2: mais luz');
  assertEquals(redoAdjustment([1], 1, 'x'), 'Adjustment: x');
  assertEquals(redoAdjustment([1], 1, ' '), '');
});

Deno.test('estimateLabel e validação do pedido', () => {
  assertEquals(estimateLabel(1.2), 'Estimativa: até US$ 1,20');
  assertEquals(estimateLabel(null), 'Preço a confirmar');
  assertEquals(validateSceneEditRequest('edit', 'oi'), 'Diga o que mudar na cena.');
  assertEquals(validateSceneEditRequest('redo', ''), null);
  assertEquals(validateSceneEditRequest('x', 'abc'), "kind deve ser 'edit' ou 'redo'.");
  assertMatch(validateSceneEditRequest('edit', 'x'.repeat(501)) ?? '', /500/);
});

Deno.test('computeEditModes: refazer custa pelo motor do vídeo; sem o Higgsfield a remontagem bloqueia', () => {
  const seedance = entry('bytedance/seedance-2.0', { capability: 'scene_i2v', cost: { unit: 'per_second', usd: 0.18 } });
  // vídeo do Replicate: o clipe novo sai do Replicate e cobra por ele
  const rp = computeEditModes({
    mode: null, videos, v2v: [], replicateConnected: true, hfConnected: true, engine: 'replicate', sceneEntry: seedance,
  });
  assert(rp['1'].redo.available);
  assertEquals(rp['1'].redo.usd, 1.08);
  // sem o login do Higgsfield o servidor remonta pelo Replicate (16/11): refazer liberado
  const semHf = computeEditModes({
    mode: null, videos, v2v: [], replicateConnected: true, hfConnected: false, engine: 'replicate', sceneEntry: seedance,
  });
  assert(semHf['1'].redo.available);
  assertEquals(semHf['1'].redo.usd, 1.08);
  // vídeo do Higgsfield sem o login: aí sim precisa dele
  const hf = computeEditModes({
    mode: null, videos, v2v: [], replicateConnected: true, hfConnected: false, engine: 'higgsfield', sceneEntry: null,
  });
  assertMatch(hf['1'].redo.reason ?? '', /Higgsfield/);
  assert(!/conectado/.test(hf['1'].redo.reason ?? '')); // sem botão de login que não existe
});

Deno.test('computeEditModes: sem o login do Higgsfield, com Replicate, corrigir e refazer liberados (remontagem no servidor)', () => {
  const m = computeEditModes({
    mode: null, videos, v2v: [wan], replicateConnected: true, hfConnected: false, engine: 'replicate',
    sceneEntry: entry('bytedance/seedance-2.0', { capability: 'scene_i2v', cost: { unit: 'per_second', usd: 0.18 } }),
  });
  assert(m['1'].edit.available);
  assert(m['1'].redo.available);
});

Deno.test('computeEditModes: sem Replicate nem login, o motivo é a conexão que falta', () => {
  const m = computeEditModes({
    mode: null, videos, v2v: [wan], replicateConnected: false, hfConnected: false, engine: 'replicate', sceneEntry: null,
  });
  assertMatch(m['1'].edit.reason ?? '', /Replicate conectado/);
  assertMatch(m['1'].redo.reason ?? '', /Replicate conectado/);
});

Deno.test('resolucaoDoVideo: a do modelo de cena; sem a linha, a configurada; sem nada, 720p', () => {
  const i2v = entry('kwaivgi/kling-v4.0', { capability: 'scene_i2v', limits: { resolutions: ['720p', '1080p'] } });
  assertEquals(resolucaoDoVideo(i2v, '1080p'), '1080p');
  assertEquals(resolucaoDoVideo(i2v, undefined), '720p');
  assertEquals(resolucaoDoVideo(entry('x', { capability: 'scene_i2v', limits: { resolutions: ['1080p'] } }), '720p'), '1080p');
  assertEquals(resolucaoDoVideo(null, '1080p'), '1080p');
  assertEquals(resolucaoDoVideo(null, 'lixo'), '720p');
});

Deno.test('computeEditModes: Corrigir custa na resolução do vídeo, não em 1080p', () => {
  const k = { ...kling, is_primary: true };
  const em720 = computeEditModes({
    mode: null, videos: [{ shot: 1, path: 'v1.mp4', dur_s: 5 }], v2v: [k], replicateConnected: true,
    hfConnected: false, engine: 'replicate', sceneEntry: null, sceneResolution: '720p',
  });
  assertEquals(em720['1'].edit.usd, 0.47); // 0,094 × 5
  const em1080 = computeEditModes({
    mode: null, videos: [{ shot: 1, path: 'v1.mp4', dur_s: 5 }], v2v: [k], replicateConnected: true,
    hfConnected: false, engine: 'replicate', sceneEntry: null, sceneResolution: '1080p',
  });
  assertEquals(em1080['1'].edit.usd, 0.7); // 0,141 × 5 = 0,705
});

Deno.test('Refazer mostra quadro + clipe + remontagem; Corrigir soma a remontagem (V-F496, 16/11)', () => {
  const i2v = entry('kwaivgi/kling-v4.0', {
    capability: 'scene_i2v', cost: { unit: 'per_second', usd: 0.157, by_resolution: { '720p': 0.157, '1080p': 0.235 } },
    limits: { resolutions: ['720p', '1080p'] },
  });
  const quadro = entry('google/nano-banana-pro', { capability: 'keyframe', cost: { unit: 'per_run', usd: 0.067 } });
  const m = computeEditModes({
    mode: null, videos: [{ shot: 1, path: 'v1.mp4', dur_s: 3 }], v2v: [{ ...kling, is_primary: true }],
    replicateConnected: true, hfConnected: false, engine: 'replicate', sceneEntry: i2v, sceneResolution: '720p',
    keyframeEntry: quadro, remontagemUsd: 0.011,
  });
  assertEquals(m['1'].redo.usd, 0.55); // 0,471 + 0,067 + 0,011
  assertEquals(m['1'].edit.usd, 0.29); // 0,282 + 0,011
});

Deno.test('custoDaRemontagem: dois merges, juntar e o cog-ffmpeg pelo catálogo; sem linha, o preço do seed', () => {
  const run = (cap: string, usd: number, model_id = cap) =>
    entry(model_id, { capability: cap as VideoModelEntry['capability'], cost: { unit: 'per_run', usd }, is_primary: true });
  assertEquals(
    Number(custoDaRemontagem([run('util_audio_merge', 0.003), run('util_concat', 0.004), run('util_captions', 0.006, 'magpai-app/cog-ffmpeg')]).toFixed(3)),
    0.016,
  );
  assertEquals(Number(custoDaRemontagem([]).toFixed(3)), 0.011);
});

Deno.test('sem preço continua "Sem estimativa": nem a remontagem nem um quadro desconhecido viram o total', () => {
  const semPreco = { ...kling, is_primary: true, cost: { unit: 'per_second' as const, usd: 0 } };
  const i2v = entry('kwaivgi/kling-v4.0', { capability: 'scene_i2v', cost: { unit: 'per_second', usd: 0.157 } });
  const base = {
    mode: null, videos: [{ shot: 1, path: 'v1.mp4', dur_s: 3 }], replicateConnected: true, hfConnected: false,
    engine: 'replicate' as const, sceneEntry: i2v, sceneResolution: '720p', remontagemUsd: 0.011,
  };
  assertEquals(computeEditModes({ ...base, v2v: [semPreco], keyframeEntry: null })['1'].edit.usd, null);
  // quadro que não resolveu ou sem preço: o Refazer fica sem estimativa
  assertEquals(computeEditModes({ ...base, v2v: [], keyframeEntry: null })['1'].redo.usd, null);
  const quadroGratis = entry('x', { capability: 'keyframe', cost: { unit: 'per_run', usd: 0 } });
  assertEquals(computeEditModes({ ...base, v2v: [], keyframeEntry: quadroGratis })['1'].redo.usd, null);
});
