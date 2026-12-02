import { assertEquals, assertMatch, assertNotMatch } from 'jsr:@std/assert@1';

import {
  CLAIMABLE_STATUSES,
  DOWNLOAD_RETRY_WINDOW_MS,
  MAX_ABORTED,
  downloadTriesSoFar,
  shouldRetryDownload,
  RESUMABLE_SCENE_STATUSES,
  SceneBlockedError,
  decideAfterFailure,
  nextAttemptNumber,
  resumePhase,
  sceneErrorMessage,
  sceneFailureMessage,
  settleClaimStatus,
} from '../../functions/_shared/video-pipeline.ts';
import { CatalogError } from '../../functions/_shared/video-catalog.ts';

// ── tentativas (item 8) ─────────────────────────────────────────────────────

Deno.test('nextAttemptNumber: sem falha anterior é a 1ª tentativa', () => {
  assertEquals(nextAttemptNumber(0), 1);
});

Deno.test('nextAttemptNumber: cada falha que conta empurra a tentativa', () => {
  assertEquals(nextAttemptNumber(1), 2);
  assertEquals(nextAttemptNumber(2), 3);
});

Deno.test('nextAttemptNumber: contagem estranha não derruba (vira 1ª)', () => {
  assertEquals(nextAttemptNumber(-3), 1);
  assertEquals(nextAttemptNumber(Number.NaN), 1);
});

Deno.test('decideAfterFailure: 1ª falha repete no mesmo modelo', () => {
  assertEquals(decideAfterFailure({ moderation: false, attempt: 1, hasFallback: true }), 'retry');
});

Deno.test('decideAfterFailure: 2ª falha vai para o fallback quando existe', () => {
  assertEquals(decideAfterFailure({ moderation: false, attempt: 2, hasFallback: true }), 'fallback');
});

Deno.test('decideAfterFailure: 2ª falha sem fallback para a cena', () => {
  assertEquals(decideAfterFailure({ moderation: false, attempt: 2, hasFallback: false }), 'fail');
});

Deno.test('decideAfterFailure: falha no fallback (3ª) para, nunca volta ao laço', () => {
  assertEquals(decideAfterFailure({ moderation: false, attempt: 3, hasFallback: true }), 'fail');
  assertEquals(decideAfterFailure({ moderation: false, attempt: 9, hasFallback: true }), 'fail');
});

Deno.test('decideAfterFailure: moderação é terminal na hora', () => {
  assertEquals(decideAfterFailure({ moderation: true, attempt: 1, hasFallback: true }), 'fail');
});

Deno.test('tentativas em sequência param em no máximo 3 cobranças', () => {
  // Simula a falha determinística: o modelo falha sempre.
  let failures = 0;
  let paid = 0;
  for (let guard = 0; guard < 10; guard++) {
    const attempt = nextAttemptNumber(failures);
    paid++;
    failures++;
    const decision = decideAfterFailure({ moderation: false, attempt, hasFallback: true });
    if (decision === 'fail') break;
  }
  assertEquals(paid, 3);
});

// ── reserva da conclusão (item 11) ──────────────────────────────────────────

Deno.test('settleClaimStatus: sucesso reserva para download', () => {
  for (const status of CLAIMABLE_STATUSES) {
    assertEquals(settleClaimStatus(status, 'succeeded'), 'downloading');
  }
});

Deno.test('settleClaimStatus: falha do provedor reserva como failed', () => {
  assertEquals(settleClaimStatus('processing', 'failed'), 'failed');
  assertEquals(settleClaimStatus('submitted', 'canceled'), 'failed');
  assertEquals(settleClaimStatus('submitted', 'aborted'), 'failed');
});

Deno.test('settleClaimStatus: quem chega depois não conclui de novo', () => {
  for (const status of ['downloading', 'succeeded', 'failed', 'canceled']) {
    assertEquals(settleClaimStatus(status, 'succeeded'), null);
    assertEquals(settleClaimStatus(status, 'failed'), null);
  }
});

Deno.test('settleClaimStatus: predição ainda rodando não é concluída', () => {
  assertEquals(settleClaimStatus('submitted', 'processing'), null);
  assertEquals(settleClaimStatus('submitted', 'starting'), null);
});

Deno.test('settleClaimStatus: órfã adotada em queued pode ser concluída', () => {
  assertEquals(settleClaimStatus('queued', 'succeeded'), 'downloading');
});

// ── retomar (item 7) ────────────────────────────────────────────────────────

Deno.test('resumePhase: recusa na montagem volta para a montagem', () => {
  assertEquals(resumePhase({ pausedKind: 'normalize', scenes: [] }), 'assembling');
  assertEquals(resumePhase({ pausedKind: 'concat', scenes: [] }), 'assembling');
});

Deno.test('resumePhase: recusa no vídeo da cena volta para gerar as cenas', () => {
  const scenes = [{ status: 'generating_video', video_path: null }];
  assertEquals(resumePhase({ pausedKind: 'scene_video', scenes }), 'generating_scenes');
  assertEquals(resumePhase({ pausedKind: 'audio_merge', scenes: [] }), 'generating_scenes');
});

Deno.test('resumePhase: recusa na narração ou no quadro antes da aprovação', () => {
  const scenes = [
    { status: 'keyframe_ready', video_path: null },
    { status: 'generating_keyframe', video_path: null },
  ];
  assertEquals(resumePhase({ pausedKind: 'keyframe', scenes }), 'generating_audio');
  assertEquals(resumePhase({ pausedKind: 'tts', scenes }), 'generating_audio');
});

Deno.test('resumePhase: quadro refeito depois da aprovação segue na fase de vídeo', () => {
  const scenes = [
    { status: 'ready', video_path: 'video/x.mp4' },
    { status: 'generating_keyframe', video_path: null },
  ];
  assertEquals(resumePhase({ pausedKind: 'keyframe', scenes }), 'generating_scenes');
});

Deno.test('resumePhase: sem registro da recusa, decide pelas cenas', () => {
  assertEquals(
    resumePhase({ pausedKind: null, scenes: [{ status: 'generating_audio', video_path: null }] }),
    'generating_audio',
  );
  assertEquals(
    resumePhase({ pausedKind: null, scenes: [{ status: 'keyframe_ready', video_path: 'v.mp4' }] }),
    'generating_scenes',
  );
});

Deno.test('RESUMABLE_SCENE_STATUSES: retoma as presas no meio, nunca as terminais', () => {
  for (const s of ['generating_audio', 'generating_keyframe', 'generating_video', 'planned']) {
    assertEquals(RESUMABLE_SCENE_STATUSES.includes(s), true);
  }
  for (const s of ['ready', 'failed', 'cancelled', 'stale']) {
    assertEquals(RESUMABLE_SCENE_STATUSES.includes(s), false);
  }
});

// ── mensagens para a pessoa (itens 9 e 10) ──────────────────────────────────

Deno.test('sceneErrorMessage: frase nossa passa direto', () => {
  const msg = 'A fala desta cena tem 20 s e o modelo aceita até 15 s.';
  assertEquals(sceneErrorMessage(new SceneBlockedError(msg)), msg);
});

Deno.test('sceneErrorMessage: erro técnico vira frase com o próximo passo', () => {
  const msg = sceneErrorMessage(new Error('Falha ao assinar video/x.png: Object not found'));
  assertNotMatch(msg, /assinar|Object not found/);
  assertMatch(msg, /Tentar de novo/);
});

Deno.test('sceneErrorMessage: catálogo sem modelo não mostra o texto de bastidor', () => {
  const msg = sceneErrorMessage(new CatalogError('Nenhum modelo primário ativo para a etapa "tts".'));
  assertNotMatch(msg, /primário|"tts"/);
});

Deno.test('sceneFailureMessage: toda falha de cena manda clicar em Tentar de novo', () => {
  for (const kind of ['moderation', 'exhausted', 'no_output', 'download', 'timeout'] as const) {
    assertMatch(sceneFailureMessage(kind), /Tentar de novo/);
  }
});

// ── aborted não gasta tentativa (revisão 3) ─────────────────────────────────

Deno.test('decideAfterFailure: aborted repete sem gastar tentativa, mesmo na 2ª', () => {
  assertEquals(
    decideAfterFailure({ moderation: false, attempt: 2, hasFallback: true, aborted: true, abortedCount: 1 }),
    'retry',
  );
});

Deno.test('decideAfterFailure: aborted tem teto para não girar para sempre', () => {
  assertEquals(
    decideAfterFailure({
      moderation: false,
      attempt: 1,
      hasFallback: true,
      aborted: true,
      abortedCount: MAX_ABORTED,
    }),
    'fail',
  );
});

// ── download do resultado pago (revisão 2) ──────────────────────────────────

Deno.test('downloadTriesSoFar: lê o contador do error_code', () => {
  assertEquals(downloadTriesSoFar(null), 0);
  assertEquals(downloadTriesSoFar('provider'), 0);
  assertEquals(downloadTriesSoFar('download_retry:1'), 1);
  assertEquals(downloadTriesSoFar('download_retry:2'), 2);
});

Deno.test('shouldRetryDownload: até 3 downloads enquanto a URL vale', () => {
  assertEquals(shouldRetryDownload({ triesSoFar: 0, ageMs: 60_000 }), true);
  assertEquals(shouldRetryDownload({ triesSoFar: 1, ageMs: 60_000 }), true);
  assertEquals(shouldRetryDownload({ triesSoFar: 2, ageMs: 60_000 }), false);
});

Deno.test('shouldRetryDownload: passou da validade da URL, falha a cena', () => {
  assertEquals(shouldRetryDownload({ triesSoFar: 0, ageMs: DOWNLOAD_RETRY_WINDOW_MS + 1 }), false);
  assertEquals(shouldRetryDownload({ triesSoFar: 0, ageMs: Number.POSITIVE_INFINITY }), false);
});
