// Testes da consulta do Video Agent: falha do trabalho falha o job e não cria outra sessão.
//   bunx deno test --allow-read --allow-env supabase/tests/director-advance/video-agent_test.ts
import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { HeygenError, type HeygenVideo } from '../../functions/_shared/heygen.ts';
import { NotConnectedError } from '../../functions/_shared/not-connected.ts';
import {
  AGENTE_PEDIU_DECISAO, consultarAgente, FalhaDoAgente, type FerramentasDoAgente, heygenTransient,
  type SessaoDoAgente,
} from '../../functions/director-advance/video-agent.ts';

type Sessao = Awaited<ReturnType<FerramentasDoAgente['sessao']>>;

function ferramentas(sessao: Sessao, video?: Partial<HeygenVideo>) {
  const chamadas = { sessao: 0, video: 0, gravar: 0, falhas: [] as string[] };
  const f: FerramentasDoAgente = {
    sessao: () => {
      chamadas.sessao++;
      return Promise.resolve(sessao);
    },
    video: (id) => {
      chamadas.video++;
      return Promise.resolve({
        id, status: 'processing', video_url: null, captioned_video_url: null, duration: null,
        failure_code: null, failure_message: null, ...video,
      } as HeygenVideo);
    },
    gravar: (falha) => {
      chamadas.gravar++;
      chamadas.falhas.push(falha);
      return Promise.resolve();
    },
  };
  return { f, chamadas };
}

/**
 * O recorte do motor: o passo do Video Agent cria a sessão quando não há `session_id`
 * (e só então paga) e, com sessão, consulta; o erro passageiro espera o próximo tick e o
 * resto falha o job (que sai do rodízio: o próximo tick não roda o passo).
 */
type JobDoTeste = { status: string; error?: string; st: SessaoDoAgente; criadas: number };
async function tick(job: JobDoTeste, f: FerramentasDoAgente) {
  if (job.status !== 'videos') return;
  if (!job.st.session_id) {
    job.criadas++;
    job.st.session_id = `sessao-${job.st.attempt ?? 0}`;
    return;
  }
  try {
    await consultarAgente(job.st, f);
  } catch (err) {
    if (heygenTransient(err)) return;
    job.status = 'failed';
    job.error = (err as Error).message;
  }
}

Deno.test('sessão failed: falha o job com a frase e o tick seguinte não cria outra sessão', async () => {
  const { f, chamadas } = ferramentas({ status: 'failed', progress: 0, video_id: null, error: 'roteiro vazio' });
  const job: JobDoTeste = { status: 'videos', st: { session_id: 's1', attempt: 0 }, criadas: 0 };
  await tick(job, f);
  assertEquals(job.status, 'failed');
  assertEquals(job.error, 'O Video Agent não conseguiu gerar o vídeo: roteiro vazio.');
  assertEquals(job.st.session_id, null);
  assertEquals(job.st.attempt, 1); // o Retomar (clique) usa chave nova
  assertEquals(chamadas.gravar, 1);
  // a sessão sai no mesmo update que marca o job como falhou
  assertEquals(chamadas.falhas, ['O Video Agent não conseguiu gerar o vídeo: roteiro vazio.']);
  for (let i = 0; i < 5; i++) await tick(job, f);
  assertEquals(job.criadas, 0);
  assertEquals(chamadas.sessao, 1);
});

Deno.test('pediu decisão: falha o job com a frase', async () => {
  const { f } = ferramentas({ status: 'waiting_for_input', progress: 40, video_id: null, error: null });
  const st: SessaoDoAgente = { session_id: 's1' };
  const err = await assertRejects(() => consultarAgente(st, f), FalhaDoAgente);
  assertEquals(err.message, AGENTE_PEDIU_DECISAO);
  assertEquals(st.session_id, null);
  assert(!heygenTransient(err));
});

Deno.test('vídeo do agente failed: falha com a frase da HeyGen, sem passar por passageiro', async () => {
  const { f } = ferramentas(
    { status: 'completed', progress: 100, video_id: 'v1', error: null },
    { status: 'failed', failure_code: 'X1', failure_message: 'sem créditos de renderização' },
  );
  const st: SessaoDoAgente = { session_id: 's1', attempt: 2 };
  const err = await assertRejects(() => consultarAgente(st, f), FalhaDoAgente);
  assertEquals(err.message, 'A HeyGen não conseguiu gerar o vídeo do Video Agent [X1]: sem créditos de renderização.');
  assertEquals(st.video_id, null);
  assertEquals(st.attempt, 3);
});

Deno.test('rodando: devolve null e não descarta a sessão; pronto devolve a url', async () => {
  const rodando = ferramentas({ status: 'generating', progress: 50, video_id: null, error: null });
  const st: SessaoDoAgente = { session_id: 's1' };
  assertEquals(await consultarAgente(st, rodando.f), null);
  assertEquals(st.session_id, 's1');
  assertEquals(st.progress, 50);
  assertEquals(rodando.chamadas.gravar, 0);

  const pronto = ferramentas(
    { status: 'completed', progress: 100, video_id: 'v9', error: null },
    { status: 'completed', video_url: 'https://cdn/v9.mp4', duration: 31 },
  );
  const r = await consultarAgente(st, pronto.f);
  assertEquals(r?.url, 'https://cdn/v9.mp4');
  assertEquals(st.video_id, 'v9');
});

Deno.test('erro da consulta sobe como veio e a regra de passageiro não mudou', async () => {
  const rede: FerramentasDoAgente = {
    sessao: () => Promise.reject(new TypeError('error sending request')),
    video: () => Promise.reject(new Error('não chamado')),
    gravar: () => Promise.resolve(),
  };
  const st: SessaoDoAgente = { session_id: 's1' };
  const err = await assertRejects(() => consultarAgente(st, rede), TypeError);
  assert(heygenTransient(err));
  assertEquals(st.session_id, 's1'); // queda de rede não descarta a sessão paga

  assert(heygenTransient(new HeygenError('heygen 409: em andamento', 409)));
  assert(heygenTransient(new HeygenError('heygen 429: ocupado', 429)));
  assert(heygenTransient(new HeygenError('heygen 503: gateway', 503)));
  assert(heygenTransient(new Error('heygen 502: texto antigo sem a classe')));
  assert(!heygenTransient(new HeygenError('heygen 400: inválido', 400)));
  assert(!heygenTransient(new HeygenError('sem status')));
  assert(!heygenTransient(new NotConnectedError('heygen', 'sem chave')));
  // a falha marcada vence até um texto que pareça status de servidor
  assert(!heygenTransient(new FalhaDoAgente('O Video Agent não conseguiu gerar o vídeo: heygen 500: x.')));
});
