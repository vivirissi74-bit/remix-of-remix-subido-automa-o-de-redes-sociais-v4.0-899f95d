// Testes do arquivo pronto que expirou no Replicate (montagem, legenda e cenas da lane clássica).
//   bunx deno test --allow-read --allow-env supabase/tests/director-advance/saida-expirada_test.ts
import { assert, assertEquals, assertFalse, assertRejects } from 'jsr:@std/assert@1';
import { ReplicateError } from '../../functions/_shared/replicate.ts';
import {
  conferirPendentesDaMontagem, type EstadoDaMontagem, type FerramentasDaMontagem, FRASE_MONTAGEM_EXPIROU,
  fraseCenasExpiradas, MontagemFalhou, reenviarLegenda, saidaExpirou,
} from '../../functions/director-advance/saida-expirada.ts';

const expirou410 = () => new ReplicateError(410, 'input', 'O arquivo gerado expirou no Replicate antes de ser salvo (a URL vale ~1h).');
/** como saveReplicateClip devolve: Error com o ReplicateError na causa */
const expirou404Embrulhado = () =>
  new Error('Replicate: O arquivo gerado expirou. Depois, clique em "Retomar produção".', {
    cause: new ReplicateError(404, 'input', 'O arquivo gerado expirou.'),
  });

function ferramentas(guardar: FerramentasDaMontagem['guardar'], consultar?: FerramentasDaMontagem['consultar']) {
  const chamadas = { consultar: [] as string[], guardar: [] as string[], gravar: 0, cancelar: 0 };
  const f: FerramentasDaMontagem = {
    consultar: (id) => {
      chamadas.consultar.push(id);
      return consultar ? consultar(id) : Promise.resolve(`https://replicate.delivery/${id}.mp4`);
    },
    cancelar: () => {
      chamadas.cancelar++;
      return Promise.resolve();
    },
    guardar: (p, url) => {
      chamadas.guardar.push(p.rp_id);
      return guardar(p, url);
    },
    gravar: () => {
      chamadas.gravar++;
      return Promise.resolve();
    },
    passageiro: (err) => err instanceof ReplicateError && err.retryable,
    maxPassageiras: 15,
    prazoMs: 40 * 60_000,
  };
  return { f, chamadas };
}

Deno.test('saidaExpirou: 404/410 no download; queda, 5xx e saída vazia não', () => {
  assert(saidaExpirou(expirou410()));
  assert(saidaExpirou(expirou404Embrulhado()));
  // cog-ffmpeg que terminou sem gerar o arquivo: falha do passo, não expiração
  assertFalse(saidaExpirou(new Error('Replicate: predição p1 terminou sem arquivo de vídeo.')));
  assertFalse(saidaExpirou(new ReplicateError(0, 'transient', 'Falha de rede ao baixar o arquivo gerado')));
  assertFalse(saidaExpirou(new ReplicateError(503, 'transient', 'Falha ao baixar o arquivo gerado (HTTP 503).')));
  assertFalse(saidaExpirou(new ReplicateError(404, 'transient', 'sumiu por um instante')));
  assertFalse(saidaExpirou(new ReplicateError(413, 'input', 'O arquivo gerado tem 500 MB')));
  assertFalse(saidaExpirou(new Error('O modelo falhou.')));
});

Deno.test('montagem: trilha expirada sai da fila e é reenviada uma vez; expirou de novo, para com a frase, sem repetir', async () => {
  const srv: EstadoDaMontagem = { fase: 'trilha', pend: [{ shot: 0, rp_id: 'rp1', submitted_at: Date.now() }] };
  const { f, chamadas } = ferramentas(() => Promise.reject(expirou404Embrulhado()));

  // 1º tick depois da volta: o arquivo morreu; o id sai e a peça fica marcada
  assertEquals(await conferirPendentesDaMontagem(srv, f), 0);
  assertEquals(srv.pend, []);
  assertEquals(srv.reenviadas, ['trilha']);
  assertEquals(chamadas.gravar, 1);

  // montarLista reenvia a trilha (outra predição)
  srv.pend = [{ shot: 0, rp_id: 'rp2', submitted_at: Date.now() }];
  // expirou de novo: para com a frase, sem o id morto na fila
  const err = await assertRejects(() => conferirPendentesDaMontagem(srv, f), Error);
  assertEquals(err.message, FRASE_MONTAGEM_EXPIROU);
  assertFalse(err instanceof MontagemFalhou); // não vai para a reserva: o motivo é o app fechado
  assertEquals(srv.pend, []);
  assertEquals(chamadas.consultar, ['rp1', 'rp2']);

  // Retomar: nada de consultar o mesmo id de novo
  assertEquals(await conferirPendentesDaMontagem(srv, f), 0);
  assertEquals(chamadas.consultar, ['rp1', 'rp2']);
});

Deno.test('montagem: uma cena expirada não derruba as outras; a pronta é guardada e a que roda fica', async () => {
  const srv: EstadoDaMontagem = {
    fase: 'cenas',
    pend: [
      { shot: 1, rp_id: 'ok', submitted_at: Date.now() },
      { shot: 2, rp_id: 'morta', submitted_at: Date.now() },
      { shot: 3, rp_id: 'rodando', submitted_at: Date.now() },
    ],
  };
  const guardadas: number[] = [];
  const { f } = ferramentas(
    (p) => (p.rp_id === 'morta' ? Promise.reject(expirou410()) : (guardadas.push(p.shot), Promise.resolve())),
    (id) => Promise.resolve(id === 'rodando' ? null : `https://replicate.delivery/${id}.mp4`),
  );
  assertEquals(await conferirPendentesDaMontagem(srv, f), 1);
  assertEquals(guardadas, [1]);
  assertEquals(srv.pend?.map((p) => p.rp_id), ['rodando']);
  assertEquals(srv.reenviadas, ['cena-2']);
});

Deno.test('montagem: normalização expirada sai das normalizadas (a junção normaliza de novo, não para)', async () => {
  const srv: EstadoDaMontagem = {
    fase: 'juntar', normalizadas: [2, 4], pend: [{ shot: 2, rp_id: 'n2', submitted_at: Date.now(), norm: true }],
  };
  const { f } = ferramentas(() => Promise.reject(expirou410()));
  assertEquals(await conferirPendentesDaMontagem(srv, f), 0);
  assertEquals(srv.normalizadas, [4]);
  assertEquals(srv.reenviadas, ['norm-2']);
});

Deno.test('montagem: o que não é expiração segue como antes', async () => {
  // falha do modelo: MontagemFalhou (reserva), fila limpa
  const falhou: EstadoDaMontagem = { fase: 'juntar', pend: [{ shot: 0, rp_id: 'x', submitted_at: Date.now() }] };
  const a = ferramentas(() => Promise.resolve(), () => Promise.reject(new Error('O modelo falhou.')));
  await assertRejects(() => conferirPendentesDaMontagem(falhou, a.f), MontagemFalhou);
  assertEquals(falhou.pend, []);
  // saída vazia logo ao terminar (cog-ffmpeg sem o arquivo): reserva, como antes, sem reenvio
  const vazio: EstadoDaMontagem = { fase: 'juntar', pend: [{ shot: 2, rp_id: 'v', submitted_at: Date.now(), norm: true }], normalizadas: [2] };
  const e = ferramentas(() => Promise.resolve(), () => Promise.reject(new Error('Replicate: predição v terminou sem arquivo de vídeo.')));
  await assertRejects(() => conferirPendentesDaMontagem(vazio, e.f), MontagemFalhou);
  assertEquals(vazio.reenviadas, undefined);
  assertEquals(vazio.normalizadas, [2]);
  // passageira: fica na fila
  const passa: EstadoDaMontagem = { fase: 'juntar', pend: [{ shot: 0, rp_id: 'y', submitted_at: Date.now() }] };
  const b = ferramentas(() => Promise.resolve(), () => Promise.reject(new ReplicateError(503, 'transient', 'instável')));
  assertEquals(await conferirPendentesDaMontagem(passa, b.f), 1);
  assertEquals(passa.pend?.[0].transient_n, 1);
  // erro do armazenamento ao guardar (não é expiração): sobe como veio
  const disco: EstadoDaMontagem = { fase: 'trilha', pend: [{ shot: 0, rp_id: 'z', submitted_at: Date.now() }] };
  const c = ferramentas(() => Promise.reject(new Error('Falha ao salvar no bucket: cheio')));
  await assertRejects(() => conferirPendentesDaMontagem(disco, c.f), Error, 'Falha ao salvar no bucket');
  assertEquals(disco.reenviadas, undefined);
  // prazo estourado sem terminar: cancela e MontagemFalhou
  const velho: EstadoDaMontagem = { fase: 'trilha', pend: [{ shot: 0, rp_id: 'w', submitted_at: Date.now() - 41 * 60_000 }] };
  const d = ferramentas(() => Promise.resolve(), () => Promise.resolve(null));
  await assertRejects(() => conferirPendentesDaMontagem(velho, d.f), MontagemFalhou);
  assertEquals(d.chamadas.cancelar, 1);
});

Deno.test('legenda: expirada reenvia uma vez com id novo; de novo, sai sem legenda', () => {
  const st = { rp_id: 'leg1', submitted_at: 1, transient_n: 2, envio_inicio: 1 } as Parameters<typeof reenviarLegenda>[0];
  assert(reenviarLegenda(st));
  assertEquals(st.rp_id, undefined);
  assertEquals(st.submitted_at, undefined);
  assertEquals(st.envio_inicio, undefined); // o prazo do envio recomeça no reenvio
  assertEquals(st.reenviado, true);
  st.rp_id = 'leg2';
  assertFalse(reenviarLegenda(st));
  assertEquals(st.rp_id, 'leg2'); // quem chama tira srv_legenda inteiro (semLegenda)
});

Deno.test('cenas expiradas numa passada: uma frase com todas', () => {
  assertEquals(
    fraseCenasExpiradas([2]),
    'A cena 2 ficou pronta enquanto o app estava fechado e o arquivo expirou no provedor. ' +
      'Deixe o app aberto e clique em "Retomar produção" para gerar de novo.',
  );
  assert(fraseCenasExpiradas([1, 3, 4]).startsWith('As cenas 1, 3 e 4 ficaram prontas'));
});
