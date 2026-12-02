// IA1 (revisão de 23/11/2026): o grounding só lia as camadas do funil e o CTA.
// Número sem fonte no gancho (a 1ª linha do LinkedIn, a capa do carrossel) ou na
// ideia (a legenda do carrossel) passava limpo, sem [VERIFICAR]. Agora o gancho
// (escrito, falado e visual) e a ideia entram no texto conferido, e a marcação
// é aplicada neles também.

import { assert, assertEquals } from 'jsr:@std/assert@1';

import { verifyGrounding } from '../../functions/_shared/grounding.ts';
import { coerceCoreContent, PEDIDO_COMO_FONTE, runGrounding } from '../../functions/_shared/saga.ts';
import { linkedinPostAdapter } from '../../functions/_shared/adapters/linkedin-post.ts';
import { instagramCarouselAdapter } from '../../functions/_shared/adapters/instagram-carousel.ts';
import { instagramStoriesAdapter } from '../../functions/_shared/adapters/instagram-stories.ts';
import type { CoreContent } from '../../functions/_shared/types.ts';

const funil = (camada2 = 'Texto da camada.') =>
  [1, 2, 3, 4, 5, 6, 7, 8].map((layer) => ({
    layer,
    name: `Camada ${layer}`,
    content: layer === 2 ? camada2 : 'Texto da camada.',
  }));

function peca(campos: { idea?: string; written?: string; spoken?: string; visual?: string; camada2?: string }): CoreContent {
  return coerceCoreContent({
    idea: campos.idea ?? 'Ideia da peça',
    hook: {
      visual: campos.visual ?? '',
      written: campos.written ?? 'Gancho',
      ...(campos.spoken !== undefined ? { spoken: campos.spoken } : {}),
    },
    funnel_blocks: funil(campos.camada2),
    proof: { claim: '', context_item_id: null },
    verify_flags: [],
    cta: 'Comente aqui.',
  });
}

const marcou = (flagged: Array<{ claim: string }>, trecho: string) => flagged.filter((f) => f.claim.includes(trecho)).length;

Deno.test('número sem fonte no gancho e na ideia vira [VERIFICAR]', () => {
  const casos: Array<[Parameters<typeof peca>[0], string]> = [
    [{ written: 'Crescemos 47% em um ano.' }, '47%'],
    [{ spoken: 'Imagine faturar R$ 10 mil por mês.' }, 'R$ 10 mil'],
    [{ visual: 'Gráfico subindo 3x na tela.' }, '3x'],
    [{ idea: 'Como 62% dos clientes decidem em 7 dias' }, '62%'],
  ];
  for (const [campos, trecho] of casos) {
    const report = verifyGrounding({ core: peca(campos), context_ids: [], sources: [] });
    assertEquals(marcou(report.flagged, trecho), 1, `"${trecho}" passou sem [VERIFICAR]`);
    assert(report.text.includes(`[VERIFICAR: ${trecho}]`));
    assert(report.passed, 'número sem fonte não bloqueia a saga');
  }
});

Deno.test('gancho igual à camada 2 não conta a mesma afirmação duas vezes', () => {
  const texto = 'Crescemos 47% em um ano.';
  const report = verifyGrounding({ core: peca({ written: texto, camada2: texto }), context_ids: [], sources: [] });
  assertEquals(marcou(report.flagged, '47%'), 1);
});

Deno.test('número do gancho que está no pedido passa', () => {
  const report = verifyGrounding({
    core: peca({ written: 'Crescemos 47% em um ano.' }),
    context_ids: [PEDIDO_COMO_FONTE],
    sources: [{ item_id: PEDIDO_COMO_FONTE, kind: 'reference', content: 'Conte que crescemos 47% no ano', literal: true }],
  });
  assertEquals(marcou(report.flagged, '47%'), 0);
});

// ── na saga: a marcação persiste no gancho e na ideia (e nos derivados) ─────

function ctxDeGrounding(core: CoreContent) {
  // deno-lint-ignore no-explicit-any
  const cadeia: any = {
    select: () => cadeia,
    update: () => cadeia,
    eq: () => cadeia,
    in: () => cadeia,
    maybeSingle: () => Promise.resolve({ data: { status: 'grounding' }, error: null }),
    then: (ok: (v: unknown) => unknown) => ok({ data: [{ id: 'job-1' }], error: null }),
  };
  return {
    supabase: { from: () => cadeia },
    job: { id: 'job-1', prompt: 'Conte como crescemos', status: 'grounding', context_ids: [] },
    execucao: 'exec-1',
    timings: {},
    pendingExtras: {},
    blocks: [],
    core,
    linter: null,
    grounding: null,
    judge: null,
    diagnosis: null,
    roundFailures: [],
    melhor: null,
  };
}

Deno.test('runGrounding marca o gancho e a ideia; LinkedIn e legenda do carrossel saem marcados', async () => {
  const core = peca({
    idea: 'Como 62% dos clientes decidem',
    written: 'Crescemos 47% em um ano.',
    spoken: 'Foram 47% a mais.',
    visual: 'Gráfico subindo 3x.',
  });
  const ctx = ctxDeGrounding(core);
  assertEquals(await runGrounding(ctx as never), 'judging');

  assertEquals(core.hook.written, 'Crescemos [VERIFICAR: 47%] em um ano.');
  assertEquals(core.hook.spoken, 'Foram [VERIFICAR: 47%] a mais.');
  assertEquals(core.hook.visual, 'Gráfico subindo [VERIFICAR: 3x].');
  assertEquals(core.idea, 'Como [VERIFICAR: 62%] dos clientes decidem');
  for (const flag of ['[VERIFICAR: 47%]', '[VERIFICAR: 3x]', '[VERIFICAR: 62%]']) {
    assert(core.verify_flags.includes(flag), `${flag} fora de verify_flags`);
  }

  const linkedin = linkedinPostAdapter.structure(core) as { text: string };
  assert(linkedin.text.startsWith('Crescemos [VERIFICAR: 47%] em um ano.'));
  const carrossel = instagramCarouselAdapter.structure(core) as { caption: string };
  assert(carrossel.caption.includes('[VERIFICAR: 62%]'));
});

// ── correções do revisor: número dentro de número, prova por pedaço, contagem ─

Deno.test('a marcação pega o número inteiro: "5%" não entra em "25%", nem "30%" em "130%"', async () => {
  const core = peca({ idea: 'De 25% para 5% em um ano.', written: 'Saltou 130% e depois 30%.' });
  const ctx = ctxDeGrounding(core);
  ctx.job.prompt = 'Conte que saímos de 25% de perda';
  await runGrounding(ctx as never);
  assertEquals(core.idea, 'De 25% para [VERIFICAR: 5%] em um ano.');
  assertEquals(core.hook.written, 'Saltou [VERIFICAR: 130%] e depois [VERIFICAR: 30%].');
});

Deno.test('marcação que o gerador já fez não é embrulhada, e o mesmo número fora dela é marcado', async () => {
  const core = peca({ written: 'Subiu [VERIFICAR: 30% no ano] e 30% no mês.' });
  await runGrounding(ctxDeGrounding(core) as never);
  assertEquals(core.hook.written, 'Subiu [VERIFICAR: 30% no ano] e [VERIFICAR: 30%] no mês.');
});

Deno.test('número do gancho que só é pedaço do número da prova não é divergência (não reescreve)', () => {
  const core = coerceCoreContent({
    idea: 'Ideia',
    hook: { visual: '', written: 'Só 5% das marcas fazem isso.' },
    funnel_blocks: funil(),
    proof: { claim: 'aumento de 25% nas vendas', context_item_id: 'case-1' },
    verify_flags: [],
    cta: 'Comente.',
  });
  const report = verifyGrounding({
    core,
    context_ids: ['case-1'],
    sources: [{ item_id: 'case-1', kind: 'case', content: 'As vendas tiveram aumento de 25% no trimestre.' }],
  });
  assert(report.passed, 'o 5% virou falha estrutural por ser pedaço de 25%');
  assertEquals(report.flagged.find((f) => f.claim === '5%')?.reason, 'not_found_in_context');
});

Deno.test('a mesma afirmação em dois trechos conta uma vez só na auditoria', () => {
  const report = verifyGrounding({
    core: peca({ written: 'Cresceu 30% em um mês!', camada2: 'Cresceu 30% em um mês.' }),
    context_ids: [],
    sources: [],
  });
  assertEquals(marcou(report.flagged, '30%'), 1);
  assertEquals(report.checked.filter((c) => c.claim === '30%').length, 1);
  // o texto devolvido continua marcado nos dois lugares
  assertEquals(report.text.split('[VERIFICAR: 30%]').length - 1, 2);
});

Deno.test('o brief da imagem da capa sai sem o marcador (o modelo de imagem não desenha "[VERIFICAR")', async () => {
  const core = peca({ written: '', visual: 'Gráfico subindo 3x.' });
  await runGrounding(ctxDeGrounding(core) as never);
  assertEquals(core.hook.visual, 'Gráfico subindo [VERIFICAR: 3x].');
  const carrossel = instagramCarouselAdapter.structure(core) as { slides: Array<{ text: string; image_brief?: string }> };
  assertEquals(carrossel.slides[0].image_brief, 'Gráfico subindo 3x.');
  // sem gancho escrito, o visual vira o texto da capa: aí o marcador fica
  assert(carrossel.slides[0].text.includes('[VERIFICAR: 3x]'));
  const stories = instagramStoriesAdapter.structure(core) as { frames: Array<{ image_brief?: string }> };
  assertEquals(stories.frames[0].image_brief, 'Gráfico subindo 3x.');
});

Deno.test('marcação já feita no gancho não é embrulhada de novo', async () => {
  const core = peca({ written: 'Crescemos [VERIFICAR: 47%] em um ano.', camada2: 'Crescemos 47% em um ano.' });
  await runGrounding(ctxDeGrounding(core) as never);
  assertEquals(core.hook.written, 'Crescemos [VERIFICAR: 47%] em um ano.');
});
