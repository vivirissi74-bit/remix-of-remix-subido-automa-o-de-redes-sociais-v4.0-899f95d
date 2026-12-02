import { assertEquals } from 'jsr:@std/assert@1';
import { falhaDoModelo } from '../../functions/_shared/replicate.ts';

Deno.test('falha do modelo vira frase em português, sem o texto cru', () => {
  // texto real do Kling 4.0 no teste de 10/11/2026
  assertEquals(
    falhaDoModelo('Async prediction failed: ModelError: The input was invalid. Please try again with different inputs. (E006) (uIJ6l3ruRD): Each video must be between 3 and 30 seconds. Got 2.2s.'),
    'O modelo aceita vídeo de 3 a 30 s e recebeu 2,2 s.',
  );
  assertEquals(falhaDoModelo('CUDA out of memory'), 'O modelo ficou sem memória para esta cena.');
  assertEquals(falhaDoModelo('The input was invalid (E006)'), 'O modelo recusou o que recebeu nesta cena.');
  assertEquals(falhaDoModelo(null), 'O modelo não conseguiu gerar esta cena.');
});

Deno.test('modelo que saiu do Replicate: frase pede criar de novo, nunca retomar', async () => {
  const { classifyReplicateError, ReplicateError, modeloSaiu, MSG_MODELO_SAIU } = await import('../../functions/_shared/replicate.ts');
  // texto real de 12/11/2026 (Seedance 1.5 Pro)
  const r = classifyReplicateError(422, {
    detail: 'This deployment is currently disabled:\n- This model has been discontinued by its provider. Choose another supported model explicitly. No replacement is selected automatically.',
  });
  assertEquals(r.message, MSG_MODELO_SAIU);
  assertEquals(/crie o v[ií]deo de novo/i.test(r.message), true);
  const err = new ReplicateError(422, r.code, r.message);
  assertEquals(modeloSaiu(err), true);
  assertEquals(modeloSaiu(new Error('x', { cause: err })), true);
  assertEquals(modeloSaiu(new ReplicateError(422, 'input', 'outro')), false);
});

Deno.test('429 que cita pagamento é limite de pedidos (espera), não falta de crédito', async () => {
  const { classifyReplicateError } = await import('../../functions/_shared/replicate.ts');
  const r = classifyReplicateError(429, { detail: 'Request was throttled. Your rate limit is reduced until you add a payment method.' });
  assertEquals(r.code, 'transient');
  assertEquals(classifyReplicateError(402, { detail: 'Insufficient credit' }).code, 'auth');
});

Deno.test('"deployment disabled" sem o motivo de descontinuado não aposenta o modelo', async () => {
  const { classifyReplicateError, MSG_MODELO_SAIU } = await import('../../functions/_shared/replicate.ts');
  const r = classifyReplicateError(422, { detail: 'This deployment is currently disabled: maintenance.' });
  assertEquals(r.message === MSG_MODELO_SAIU, false);
});
