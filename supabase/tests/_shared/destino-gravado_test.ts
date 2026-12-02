import { assertEquals } from 'jsr:@std/assert@1';
import { destinoDoEnvio, destinoGravado } from '../../functions/_shared/instagram-destinos.ts';
import {
  envioReaproveitado,
  mergeDirectorPublish,
  retratoMaisVelho,
  reuseRequestId,
} from '../../functions/_shared/zernio.ts';

Deno.test('destino gravado: a marca da linha antes do post, ou a metadata ecoada depois', () => {
  assertEquals(destinoGravado({ instagram_destino: 'story' }), 'story');
  assertEquals(destinoGravado({ metadata: { instagram_destino: 'ambos' } }), 'ambos');
  assertEquals(destinoGravado({}), null);
  assertEquals(destinoGravado(null), null);
  assertEquals(destinoGravado({ instagram_destino: 'outro' }), null);
});

Deno.test('tentativa reaproveitada sai com o destino dela, não com o da tela', () => {
  // a tela recarregada volta ao Feed; a tentativa que falhou era Story
  assertEquals(destinoDoEnvio(true, { instagram_destino: 'story' }, 'principal'), 'story');
  // linha de antes da escolha: saiu no Feed, e o request_id é o mesmo
  assertEquals(destinoDoEnvio(true, {}, 'ambos'), 'principal');
  // tentativa nova: vale o pedido
  assertEquals(destinoDoEnvio(false, { instagram_destino: 'story' }, 'ambos'), 'ambos');
});

Deno.test('vídeo: o reaproveitamento do request_id e o do destino andam juntos', () => {
  const falhou = { status: 'failed' as const, request_id: 'r-1', destino: 'story' as const };
  assertEquals(envioReaproveitado(falhou), true);
  assertEquals(reuseRequestId(falhou), 'r-1');
  assertEquals(envioReaproveitado({ ...falhou, zernio_post_id: 'p' }), false);
  assertEquals(envioReaproveitado({ status: 'cancelled', request_id: 'r-1' }), false);
});

Deno.test('retrato mais velho: publicando/agendado não desfaz em parte, falha nem publicado', () => {
  assertEquals(retratoMaisVelho('partial', 'publishing'), true);
  assertEquals(retratoMaisVelho('failed', 'scheduled'), true);
  assertEquals(retratoMaisVelho('published', 'partial'), true);
  assertEquals(retratoMaisVelho('published', 'published'), false);
  assertEquals(retratoMaisVelho('pending', 'publishing'), false);
  assertEquals(retratoMaisVelho('publishing', 'partial'), false);
});

/** Cliente falso de director_jobs: guarda os artifacts do job. */
function falso(artifacts: Record<string, unknown>) {
  const estado = { artifacts };
  return {
    estado,
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { artifacts: estado.artifacts } }) }) }),
      update: (v: { artifacts: Record<string, unknown> }) => ({
        eq: () => {
          estado.artifacts = v.artifacts;
          return Promise.resolve({ error: null });
        },
      }),
    }),
  };
}

Deno.test('a resposta do POST não rebaixa o "em parte" que o webhook gravou antes', async () => {
  const destinos = [
    { tipo: 'principal', quadro: null, status: 'publicado', url: 'u', erro: null },
    { tipo: 'story', quadro: null, status: 'falhou', url: null, erro: 'x' },
  ];
  const service = falso({ instagram: { status: 'partial', request_id: 'r', destinos, error: 'x' } });
  const state = await mergeDirectorPublish(
    service,
    'job',
    'instagram',
    { status: 'publishing', zernio_post_id: 'p-1', destinos: [] },
    { semRebaixar: true },
  );
  assertEquals(state?.status, 'partial');
  assertEquals(state?.destinos, destinos as never);
  assertEquals(state?.error, 'x');
  // completa o que faltava
  assertEquals(state?.zernio_post_id, 'p-1');
});

Deno.test('retrato atrasado depois do publicado não troca os destinos', async () => {
  const novos = [{ tipo: 'principal', quadro: null, status: 'publicado', url: 'u', erro: null }];
  const service = falso({ instagram: { status: 'published', request_id: 'r', destinos: novos } });
  const state = await mergeDirectorPublish(
    service,
    'job',
    'instagram',
    { status: 'partial', destinos: [], error: 'velho' },
    { semRebaixar: true },
  );
  assertEquals(state?.status, 'published');
  assertEquals(state?.destinos, novos as never);
  assertEquals(state?.error, undefined);
});
