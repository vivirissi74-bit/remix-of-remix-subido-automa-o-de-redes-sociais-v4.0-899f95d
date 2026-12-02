// Geração por etapas (12/11/2026): cada processo de edge function vive no máximo
// 400 s e o mesmo processo atende várias gerações. A saga grava o estado a cada
// etapa, passa a geração a um processo novo entre as etapas pesadas e, numa
// retomada, continua da etapa onde estava sem reescrever a peça.
import { assert, assertEquals } from 'jsr:@std/assert@1';
import {
  artesDasPecas,
  deriveResumeStage,
  deveRevezar,
  escolherMelhor,
  estadoDoCtx,
  type ArtesDeps,
  type MelhorVersao,
  type PecaDaArte,
} from '../../functions/_shared/saga.ts';
import type { PartidaDoInteiro } from '../../functions/_shared/slides-inteiros-pedido.ts';

const comPeca = { estado: { core: { idea: 'x' } } };

Deno.test('retomada sem estado salvo reescreve a peça, como antes', () => {
  assertEquals(deriveResumeStage('judging'), 'generating');
  assertEquals(deriveResumeStage('adapting', { estado: null }), 'generating');
  assertEquals(deriveResumeStage('failed', { last_stage: 'judging' }), 'generating');
});

Deno.test('com a peça salva, continua da etapa onde estava', () => {
  for (const etapa of ['linting', 'grounding', 'judging', 'adapting'] as const) {
    assertEquals(deriveResumeStage(etapa, comPeca), etapa);
    assertEquals(deriveResumeStage('failed', { last_stage: etapa, ...comPeca }), etapa);
  }
});

Deno.test('reprovada (rewriting) volta a escrever, agora com a versão anterior', () => {
  assertEquals(deriveResumeStage('rewriting', comPeca), 'generating');
  assertEquals(deriveResumeStage('failed', { last_stage: 'rewriting', ...comPeca }), 'generating');
});

Deno.test('etapas antes da escrita não mudam com o estado', () => {
  assertEquals(deriveResumeStage('classifying', comPeca), 'classifying');
  assertEquals(deriveResumeStage('retrieving', comPeca), 'retrieving');
  assertEquals(deriveResumeStage('awaiting_review', comPeca), null);
  assertEquals(deriveResumeStage('cancelled', comPeca), null);
});

Deno.test('revezamento: só nas etapas pesadas, depois de um minuto, e se ligado', () => {
  assert(deveRevezar('generating', 61_000, true));
  assert(deveRevezar('judging', 90_000, true));
  assert(deveRevezar('adapting', 300_000, true));
  assert(deveRevezar('researching', 61_000, true));
  assert(!deveRevezar('generating', 59_000, true));
  assert(!deveRevezar('linting', 300_000, true));
  assert(!deveRevezar('grounding', 300_000, true));
  assert(!deveRevezar('rewriting', 300_000, true));
  assert(!deveRevezar('generating', 300_000, false));
});

Deno.test('revezamento: num processo velho, faz ao menos uma etapa antes de passar a vez', () => {
  // acabou de chegar (0 etapas aqui) num processo de 300 s: anda, não fica passando a vez
  assert(!deveRevezar('judging', 300_000, true, 0));
  assert(deveRevezar('judging', 300_000, true, 1));
});

Deno.test('estado gravado leva a peça e a auditoria; peça pronta fica só com o dono', () => {
  const ctx = {
    execucao: 'e1',
    core: null,
    linter: null,
    grounding: null,
    judge: { verdict: 'approve' as const, score: 9, rules: [], voice_pass: true, bridge_logical: true, diagnosis: [] },
    diagnosis: null,
    roundFailures: [],
  };
  const estado = estadoDoCtx(ctx);
  assertEquals(estado.execucao, 'e1');
  assertEquals(estado.judge?.score, 9);
  assertEquals(estadoDoCtx(ctx, true), { execucao: 'e1' });
});

const versao = (score: number, idea: string): MelhorVersao => ({
  core: { idea } as MelhorVersao['core'],
  linter: { passed: true, violations: [] } as unknown as MelhorVersao['linter'],
  grounding: { passed: true, flagged: [] } as unknown as MelhorVersao['grounding'],
  judge: { verdict: 'rewrite', score, rules: [], voice_pass: true, bridge_logical: true, diagnosis: [`nota ${score}`] },
});

Deno.test('melhor versão: fica com a maior nota do juiz', () => {
  let melhor = escolherMelhor(null, versao(6, 'a'));
  melhor = escolherMelhor(melhor, versao(8, 'b'));
  melhor = escolherMelhor(melhor, versao(7, 'c'));
  assertEquals(melhor.core.idea, 'b');
});

Deno.test('melhor versão: no empate fica a mais nova, que já tentou corrigir', () => {
  assertEquals(escolherMelhor(versao(7, 'a'), versao(7, 'b')).core.idea, 'b');
});

Deno.test('a melhor versão é gravada no estado para sobreviver ao revezamento', () => {
  const melhor = versao(8, 'b');
  const estado = estadoDoCtx({
    execucao: 'e1', core: null, linter: null, grounding: null, judge: null, diagnosis: null, roundFailures: [], melhor,
  });
  assertEquals(estado.melhor?.judge.score, 8);
  assertEquals(estadoDoCtx({ execucao: 'e1', core: null, linter: null, grounding: null, judge: null, diagnosis: null, roundFailures: [], melhor }, true), { execucao: 'e1' });
});

// ── Artes das peças (lote 4 de docs/slide-inteiro-plano.md): slides como imagem
// na peça de modelo com o modelo de imagem capaz; senão, fotos e camadas como antes.

const planta = (foto: boolean) => ({
  papel: 'capa',
  fundo: '#000000',
  blocos: [
    { id: 'b1', papel: 'manchete', x: 0, y: 0, l: 100, a: 20 },
    ...(foto ? [{ id: 'f1', papel: 'foto', x: 0, y: 30, l: 100, a: 50 }] : []),
  ],
});

/** Carrossel de modelo: o slide 1 tem lugar de foto. */
const CARROSSEL_DE_MODELO: PecaDaArte = {
  id: 'carrossel',
  channel_type: 'instagram_carousel',
  reference_model_id: 'modelo-1',
  adapted_content: {
    slides: [
      { index: 0, text: 'a', blocks: { b1: 'Título' }, reference: { plan: planta(false), usar_marca: false } },
      { index: 1, text: 'b', visual: 'photo', blocks: { b1: 'Meio' }, reference: { plan: planta(true), usar_marca: false } },
    ],
  },
};
const STORIES: PecaDaArte = {
  id: 'stories',
  channel_type: 'instagram_stories',
  reference_model_id: null,
  adapted_content: { frames: [{ index: 0, text: 'x' }] },
};
const CAPAZ = { driver: 'lovable-gateway', model: 'google/gemini-3-pro-image-preview' };
const FLASH = { driver: 'lovable-gateway', model: 'google/gemini-2.5-flash-image' };
const HOJE = new Date('2026-11-16T12:00:00Z');

function registroDeArtes(modelo: typeof CAPAZ | null, partida: PartidaDoInteiro | Error) {
  const chamadas = {
    inteiro: [] as string[],
    fotos: [] as { id: string; indices: number[]; soFundo: boolean }[],
    camadas: [] as string[],
    naoComecou: [] as { id: string; codigo: string }[],
  };
  const deps: ArtesDeps = {
    registrarNaoComecou: (id, codigo) => {
      chamadas.naoComecou.push({ id, codigo });
      return Promise.resolve();
    },
    agora: HOJE,
    modeloDeImagem: () => Promise.resolve(modelo),
    pedirInteiro: (id) => {
      chamadas.inteiro.push(id);
      return partida instanceof Error ? Promise.reject(partida) : Promise.resolve(partida);
    },
    pedirFotos: (id, indices, soFundo) => {
      chamadas.fotos.push({ id, indices, soFundo });
      return Promise.resolve({ ok: true });
    },
    pedirCamadas: (id) => {
      chamadas.camadas.push(id);
      return Promise.resolve({ ok: true });
    },
  };
  return { chamadas, deps };
}

Deno.test('artes: peça de modelo que começou como imagem não pede foto nem camadas; as outras seguem', async () => {
  const { chamadas, deps } = registroDeArtes(CAPAZ, { status: 'iniciado', total: 2 });
  const r = await artesDasPecas([CARROSSEL_DE_MODELO, STORIES], false, deps);
  assertEquals(r.comoImagem, ['carrossel']);
  assertEquals(chamadas.inteiro, ['carrossel']);
  // nunca foto e slide inteiro para o mesmo slide: o carrossel fica fora das fotos e das camadas
  assertEquals(chamadas.fotos.map((f) => f.id), ['stories']);
  assertEquals(chamadas.camadas, []);
  assertEquals(chamadas.naoComecou, []);
});

Deno.test('artes: a cadeia que não começou (recusa, falha) segue o caminho de antes e grava o código na peça', async () => {
  const casos: [PartidaDoInteiro | Error, string][] = [
    [{ status: 'reserva', codigo: 'ocupada', motivo: 'edit-slide 409 busy' }, 'ocupada'],
    [{ status: 'reserva', codigo: 'sem_originais', motivo: 'edit-slide 409 invalid_state' }, 'sem_originais'],
    [new Error('rede'), 'falha'],
  ];
  for (const [partida, codigo] of casos) {
    const { chamadas, deps } = registroDeArtes(CAPAZ, partida);
    const r = await artesDasPecas([CARROSSEL_DE_MODELO, STORIES], false, deps);
    assertEquals(r.comoImagem, []);
    assertEquals(chamadas.inteiro, ['carrossel']);
    assertEquals(chamadas.naoComecou, [{ id: 'carrossel', codigo }]);
    assertEquals(chamadas.fotos, [
      { id: 'carrossel', indices: [1], soFundo: false },
      { id: 'stories', indices: [0], soFundo: false },
    ]);
    assertEquals(chamadas.camadas, ['carrossel']);
  }
});

Deno.test('artes: nenhum slide de modelo a criar ("nada") segue o caminho de antes sem aviso na peça', async () => {
  const { chamadas, deps } = registroDeArtes(CAPAZ, { status: 'reserva', codigo: 'nada', motivo: 'nenhum slide' });
  await artesDasPecas([CARROSSEL_DE_MODELO], false, deps);
  assertEquals(chamadas.naoComecou, []);
  assertEquals(chamadas.camadas, ['carrossel']);
});

Deno.test('artes: falha ao gravar o motivo não derruba as fotos e as camadas', async () => {
  const { chamadas, deps } = registroDeArtes(CAPAZ, { status: 'reserva', codigo: 'falha', motivo: 'x' });
  await artesDasPecas([CARROSSEL_DE_MODELO], false, { ...deps, registrarNaoComecou: () => Promise.reject(new Error('rpc')) });
  assertEquals(chamadas.fotos.map((f) => f.id), ['carrossel']);
  assertEquals(chamadas.camadas, ['carrossel']);
});

Deno.test('artes: com a IA de imagem que não cria a partir de outra imagem, nada muda: sem chamada ao edit-slide, fotos e camadas', async () => {
  for (const modelo of [{ driver: 'xai', model: 'grok-imagine-image-2.0' }, null]) {
    const { chamadas, deps } = registroDeArtes(modelo, { status: 'iniciado', total: 2 });
    const r = await artesDasPecas([CARROSSEL_DE_MODELO, STORIES], false, deps);
    assertEquals(r.comoImagem, []);
    assertEquals(chamadas.inteiro, []);
    assertEquals(chamadas.fotos.map((f) => f.id), ['carrossel', 'stories']);
    assertEquals(chamadas.camadas, ['carrossel']);
  }
});

Deno.test('artes: a amostra do teste de tom não pede nada', async () => {
  const { chamadas, deps } = registroDeArtes(CAPAZ, { status: 'iniciado', total: 2 });
  const r = await artesDasPecas([CARROSSEL_DE_MODELO, STORIES], true, deps);
  assertEquals(r.comoImagem, []);
  assertEquals(chamadas, { inteiro: [], fotos: [], camadas: [], naoComecou: [] });
});

Deno.test('artes: sem peça de modelo, nem lê o modelo de imagem', async () => {
  let leu = false;
  const { chamadas, deps } = registroDeArtes(CAPAZ, { status: 'iniciado', total: 1 });
  await artesDasPecas([STORIES], false, { ...deps, modeloDeImagem: () => { leu = true; return Promise.resolve(CAPAZ); } });
  assertEquals(leu, false);
  assertEquals(chamadas.inteiro, []);
  assertEquals(chamadas.fotos.map((f) => f.id), ['stories']);
});
