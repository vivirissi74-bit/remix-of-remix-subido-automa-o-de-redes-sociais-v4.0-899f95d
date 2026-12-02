// O Contexto (acervo) saiu (decisão do Samuel, 23/11/2026): a geração não busca mais
// no acervo, e o conector/assistente respondem que ele saiu sem ler nem gravar nada.

import { assert } from 'jsr:@std/assert@1';
import { readFileSync } from 'node:fs';

import { ACERVO_SAIU } from '../../functions/_shared/assistant-tools.ts';

const ler = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

Deno.test('a saga não busca no acervo; a etapa retrieving fica como passagem', () => {
  const saga = ler('../../functions/_shared/saga.ts');
  assert(!saga.includes('hybridSearch('), 'saga.ts ainda chama hybridSearch');
  assert(saga.includes("case 'retrieving':"), 'a etapa retrieving precisa continuar existindo para a retomada');
});

Deno.test('conector e assistente: acervo_* respondem que saiu', () => {
  assert(ACERVO_SAIU.includes('saiu do app'));
  const mcp = ler('../../functions/mcp-server/index.ts');
  assert(!mcp.includes('buscarAcervo('), 'o conector ainda busca no acervo');
  assert(!mcp.includes("from('context_items').insert"), 'o conector ainda grava no acervo');
  const chat = ler('../../functions/assistant-chat/index.ts');
  assert(!chat.includes('buscarAcervo('), 'o assistente ainda busca no acervo');
});

Deno.test('prompt-assist e video-brief não leem o acervo', () => {
  assert(!ler('../../functions/prompt-assist/index.ts').includes('hybridSearch('));
  assert(!ler('../../functions/video-brief/index.ts').includes('hybridSearch('));
});

// ── (a) e (b): a etapa retrieving, retomada, avança sem tocar no acervo ─────

import { assertEquals } from 'jsr:@std/assert@1';
import { deriveResumeStage, runRetrieving } from '../../functions/_shared/saga.ts';

/** Banco falso: registra as tabelas e RPCs tocadas; a gravação do checkpoint "pega". */
function bancoFalso(tocadas: string[]) {
  const linha = (tabela: string) => {
    // deno-lint-ignore no-explicit-any
    const cadeia: any = {
      select: () => cadeia,
      update: () => cadeia,
      eq: () => cadeia,
      in: () => cadeia,
      maybeSingle: () => Promise.resolve({ data: { status: 'retrieving' }, error: null }),
      then: (ok: (v: unknown) => unknown) => ok({ data: [{ id: 'job-1' }], error: null }),
    };
    tocadas.push(tabela);
    return cadeia;
  };
  return {
    from: (tabela: string) => linha(tabela),
    rpc: (nome: string) => {
      tocadas.push(`rpc:${nome}`);
      return Promise.resolve({ data: [], error: null });
    },
  };
}

function ctxDeRetomada(tocadas: string[], pesquisa = false) {
  return {
    supabase: bancoFalso(tocadas),
    job: {
      id: 'job-1',
      prompt: 'Três erros de quem começa a investir',
      status: 'retrieving',
      classification: { context_query: 'investir', channel_types: ['instagram_carousel'], angles: [] },
      selected_angle: { id: 'a1', title: 'Ângulo', hook: 'Gancho' },
      context_ids: [],
      web_research: pesquisa ? { requested: true } : null,
    },
    execucao: 'exec-1',
    timings: {},
    pendingExtras: {},
    blocks: [{ item_id: 'velho' }],
    core: null,
    linter: null,
    grounding: null,
    judge: null,
    diagnosis: null,
    roundFailures: [],
    melhor: null,
  };
}

Deno.test('(a) job parado em retrieving: a retomada entra nesta etapa e ela avança sem erro', async () => {
  assertEquals(deriveResumeStage('retrieving', {}), 'retrieving');
  const tocadas: string[] = [];
  assertEquals(await runRetrieving(ctxDeRetomada(tocadas) as never), 'generating');
  assertEquals(await runRetrieving(ctxDeRetomada([], true) as never), 'researching');
});

Deno.test('(b) a etapa não consulta context_items, context_chunks nem a busca híbrida', async () => {
  const tocadas: string[] = [];
  const ctx = ctxDeRetomada(tocadas);
  await runRetrieving(ctx as never);
  assertEquals(tocadas.filter((t) => t !== 'generation_jobs'), []);
  assertEquals(ctx.blocks, []);
  // a saga inteira: nenhuma chamada à busca híbrida nem leitura de context_chunks
  const saga = ler('../../functions/_shared/saga.ts');
  assert(!saga.includes('hybridSearch'), 'saga.ts ainda importa ou chama hybridSearch');
  // a etapa em si não lê context_items nem context_chunks (a pesquisa web, desligada na
  // tela, ainda grava o digest dela: é escrita do material do próprio job, não leitura)
  const etapa = saga.slice(saga.indexOf('export async function runRetrieving'), saga.indexOf('async function runResearching'));
  assert(!etapa.includes('context_chunks') && !etapa.includes("from('context_items')"), 'a etapa ainda lê o acervo');
});

// ── (c): Claude com a lista antiga chama acervo_buscar e recebe resposta clara ─

Deno.test('(c) acervo_buscar e acervo_adicionar respondem o aviso, sem ler nem gravar', () => {
  const mcp = ler('../../functions/mcp-server/index.ts');
  for (const nome of ['acervo_buscar', 'acervo_adicionar']) {
    // a ferramenta continua na lista: o Claude com a lista antiga não recebe "ferramenta desconhecida"
    assert(mcp.includes(`name: '${nome}'`), `${nome} saiu da lista de ferramentas`);
    const i = mcp.indexOf(`case '${nome}':`);
    assert(i > 0, `${nome} sem tratamento`);
    const fim = [mcp.indexOf('\n    case ', i + 5), mcp.indexOf('\n    default:', i)].filter((n) => n > 0);
    const corpo = mcp.slice(i, Math.min(...fim));
    assert(corpo.includes('return texto({ aviso: ACERVO_SAIU })'), `${nome} não devolve o aviso`);
    assert(!corpo.includes('await'), `${nome} ainda faz trabalho (pode falhar com 500)`);
  }
});

// ── o pedido é fonte: número que a pessoa escreveu não vira [VERIFICAR] ─────

import { coerceCoreContent, loadContextBlocks, PEDIDO_COMO_FONTE, runGrounding } from '../../functions/_shared/saga.ts';

/** As 8 camadas do funil (o coerceCoreContent exige uma de cada, com texto). */
const funil = (texto: string) =>
  [1, 2, 3, 4, 5, 6, 7, 8].map((layer) => ({
    layer,
    name: `Camada ${layer}`,
    content: layer === 6 ? texto : 'Texto da camada.',
  }));

function ctxDeGrounding(prompt: string, texto: string) {
  const ctx = ctxDeRetomada([]);
  ctx.job.prompt = prompt;
  ctx.job.status = 'grounding';
  ctx.blocks = [];
  // deno-lint-ignore no-explicit-any
  (ctx as any).core = coerceCoreContent({
    idea: 'Ideia',
    hook: { visual: '', written: 'Gancho' },
    funnel_blocks: funil(texto),
    proof: { claim: texto, context_item_id: null },
    verify_flags: [],
  });
  return ctx;
}

const marcou32 = (ctx: unknown) =>
  // deno-lint-ignore no-explicit-any
  (ctx as any).grounding.flagged.some((f: { claim: string }) => f.claim.includes('32'));

Deno.test('o número escrito no pedido passa no grounding; o inventado vira [VERIFICAR]', async () => {
  const doPedido = ctxDeGrounding('Conte que crescemos 32% em 2025', 'Crescemos 32% em um ano.');
  assertEquals(await runGrounding(doPedido as never), 'judging');
  assert(!marcou32(doPedido), 'o 32% do pedido virou [VERIFICAR]');

  const inventado = ctxDeGrounding('Conte como crescemos', 'Crescemos 32% em um ano.');
  assertEquals(await runGrounding(inventado as never), 'judging');
  assert(marcou32(inventado), 'número fora do pedido precisa virar [VERIFICAR]');
});

Deno.test('número do pedido com outra unidade não sustenta a afirmação', async () => {
  // "7 slides" no pedido não vale como fonte de "7%"
  const ctx = ctxDeGrounding('Carrossel de 7 slides sobre vendas', 'As vendas subiram 7% no mês.');
  assertEquals(await runGrounding(ctx as never), 'judging');
  // deno-lint-ignore no-explicit-any
  assert((ctx as any).grounding.flagged.some((f: { claim: string }) => f.claim.includes('7%')));
});

Deno.test('pedido literal: valor e unidade inteiros, sem casar pedaço de número', async () => {
  const caso = async (prompt: string, texto: string, trecho: string) => {
    const ctx = ctxDeGrounding(prompt, texto);
    await runGrounding(ctx as never);
    // deno-lint-ignore no-explicit-any
    return (ctx as any).grounding.flagged.some((f: { claim: string }) => f.claim.includes(trecho));
  };
  // pedaço de um número maior do pedido não sustenta a afirmação
  assert(await caso('Crescemos 32% no ano', 'Subiu 2% no mês.', '2%'));
  assert(await caso('Faturamos R$ 10 mil', 'Faturamos R$ 10 no mês.', 'R$ 10'));
  assert(await caso('Ficou 13x mais rápido', 'Ficou 3x mais rápido.', '3x'));
  // mesma conta, unidade diferente: prazo em outra medida e moeda trocada
  assert(await caso('Resultado em 6 dias', 'Resultado em 6 meses.', 'em 6 meses'));
  assert(await caso('Custou US$ 100', 'Custou R$ 100 no total.', 'R$ 100'));
  // dinheiro com ponto final no meio do texto também é conferido
  assert(await caso('Conte como crescemos', 'Faturamos R$ 12.000. Depois dobramos.', 'R$ 12.000'));
  // a mesma afirmação escrita de outro jeito passa
  assert(!(await caso('Custou R$ 2,5 mil', 'Custou R$ 2.500 no total.', 'R$')));
  assert(!(await caso('Subiu 32 % no ano', 'Subiu 32% no ano.', '32')));
});

Deno.test('a diretiva da regeneração também é fonte', async () => {
  const ctx = ctxDeGrounding('Conte como crescemos', 'Crescemos 32% em um ano.');
  // deno-lint-ignore no-explicit-any
  (ctx as any).instruction = 'Use o dado: crescemos 32% no ano';
  assertEquals(await runGrounding(ctx as never), 'judging');
  assert(!marcou32(ctx), 'o 32% da diretiva virou [VERIFICAR]');
});

Deno.test('retomada de job antigo: só o resumo da pesquisa web volta, item do acervo não', async () => {
  const filtros: unknown[][] = [];
  // deno-lint-ignore no-explicit-any
  const cadeia: any = {
    select: () => cadeia,
    in: () => cadeia,
    contains: (...args: unknown[]) => {
      filtros.push(args);
      return Promise.resolve({ data: [], error: null });
    },
  };
  await loadContextBlocks({ from: () => cadeia } as never, ['item-do-acervo', 'resumo-da-pesquisa']);
  assertEquals(filtros, [['tags', ['pesquisa-web']]]);
});

Deno.test("prova com o id 'pedido' (a fonte sintética) fica sem item de origem", () => {
  const core = coerceCoreContent({
    funnel_blocks: funil('x'),
    proof: { claim: 'x', context_item_id: PEDIDO_COMO_FONTE },
  });
  assertEquals(core.proof.context_item_id, null);
});
