// Testes do pedido da saga para criar a peça inteira como imagem (lote 4 de
// docs/slide-inteiro-plano.md).
import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';

import { CONECTOR_USUARIO } from '../../functions/_shared/conector-interno.ts';
import {
  corpoDaPartida,
  lerPartida,
  pecasParaOInteiro,
  pedirSlidesInteiros,
  type ClienteDaPartida,
} from '../../functions/_shared/slides-inteiros-pedido.ts';
import { fraseDoNaoComecou, lerNaoComecou, partidaRecomeca } from '../../functions/_shared/slide-inteiro-partida.ts';

const CAPAZ = { driver: 'lovable-gateway', model: 'google/gemini-3-pro-image-preview' };
const FLASH = { driver: 'lovable-gateway', model: 'google/gemini-2.5-flash-image' };
const ANTES_DA_TROCA = new Date('2026-11-16T12:00:00Z');
const PECAS = [
  { id: 'carrossel-de-modelo', reference_model_id: 'modelo-1' },
  { id: 'stories', reference_model_id: null },
];

Deno.test('só a peça de modelo, fora da amostra e com o modelo capaz, pede os slides como imagem', () => {
  assertEquals(pecasParaOInteiro(PECAS, { amostra: false, modelo: CAPAZ, agora: ANTES_DA_TROCA }), ['carrossel-de-modelo']);
  // amostra do teste de tom: nada
  assertEquals(pecasParaOInteiro(PECAS, { amostra: true, modelo: CAPAZ, agora: ANTES_DA_TROCA }), []);
  // toda IA de imagem que cria a partir de outra imagem (24/11/2026): 2.5 Flash e GPT Image pela chave também
  assertEquals(pecasParaOInteiro(PECAS, { amostra: false, modelo: FLASH, agora: ANTES_DA_TROCA }), ['carrossel-de-modelo']);
  assertEquals(pecasParaOInteiro(PECAS, { amostra: false, modelo: { driver: 'openai', model: 'gpt-image-2.6-flare' }, agora: ANTES_DA_TROCA }), ['carrossel-de-modelo']);
  // a que não cria a partir de outra imagem: nenhuma chamada
  assertEquals(pecasParaOInteiro(PECAS, { amostra: false, modelo: { driver: 'xai', model: 'grok-imagine-image-2.0' }, agora: ANTES_DA_TROCA }), []);
  assertEquals(pecasParaOInteiro(PECAS, { amostra: false, modelo: null, agora: ANTES_DA_TROCA }), []);
});

Deno.test('só o 202 "iniciado" conta como começou; o resto segue o caminho de antes com o código e o motivo', () => {
  assertEquals(lerPartida(202, { status: 'iniciado', total: 5 }), { status: 'iniciado', total: 5 });
  const codigo = (p: ReturnType<typeof lerPartida>) => (p.status === 'reserva' ? p.codigo : 'iniciado');
  assertEquals(codigo(lerPartida(200, { status: 'nada', total: 0 })), 'nada');
  const modelo = lerPartida(400, { error: { code: 'invalid_config', message: 'Escolha Gemini 3 Pro Image em Ajustes › IA.' } });
  assertEquals(codigo(modelo), 'modelo');
  assertStringIncludes(modelo.status === 'reserva' ? modelo.motivo : '', 'invalid_config');
  assertEquals(codigo(lerPartida(409, { error: { code: 'busy' } })), 'ocupada');
  assertEquals(codigo(lerPartida(409, { error: { code: 'invalid_state' } })), 'sem_originais');
  assertEquals(codigo(lerPartida(403, { error: { code: 'forbidden' } })), 'sem_papel');
  assertEquals(codigo(lerPartida(401, { error: { code: 'unauthorized' } })), 'conector');
  assertEquals(codigo(lerPartida(500, null)), 'falha');
  // 202 de outra coisa não é a partida
  assertEquals(codigo(lerPartida(202, { status: 'na_fila' })), 'falha');
});

Deno.test('o corpo começa a peça inteira em nome de quem criou, sem slide nem retomada', () => {
  assertEquals(corpoDaPartida('p1', 'u1'), { action: 'slide_inteiro', piece_id: 'p1', em_nome_de: 'u1' });
  // criação automática sem dono: vale o administrador do conector
  assertEquals(corpoDaPartida('p1', null), { action: 'slide_inteiro', piece_id: 'p1' });
});

function cliente({ segredo = 'segredo', admin = 'admin-1', inteiroJob }: { segredo?: string | null; admin?: string | null; inteiroJob?: unknown } = {}): ClienteDaPartida {
  const resposta = (data: unknown) => Promise.resolve({ data });
  return {
    rpc: () => resposta(segredo),
    from: (tabela: string) => ({
      select: () => ({
        eq: () => ({
          order: () => ({ limit: () => ({ maybeSingle: () => resposta(admin ? { user_id: admin } : null) }) }),
          maybeSingle: () => resposta(tabela === 'content_pieces' ? { adapted_content: { inteiro_job: inteiroJob } } : null),
        }),
      }),
    }),
  };
}

const JOB_ANDANDO = {
  status: 'running', execucao: 'e', por: 'u1', alvos: [0, 1], feitos: [], reserva: [],
  started_at: '2026-11-16T12:00:00Z', batida_em: '2026-11-16T12:00:00Z', provider: 'lovable-gateway', model: 'm',
};

Deno.test('o pedido vai pelo conector interno, com o segredo e o administrador, e lê a partida', async () => {
  let chamada: { url: string; init: RequestInit } | null = null;
  const buscar = ((url: string, init: RequestInit) => {
    chamada = { url, init };
    return Promise.resolve(new Response(JSON.stringify({ status: 'iniciado', total: 4 }), { status: 202 }));
  }) as unknown as typeof fetch;
  const partida = await pedirSlidesInteiros(cliente(), 'p1', 'u1', buscar);
  assertEquals(partida, { status: 'iniciado', total: 4 });
  assert(chamada);
  const { url, init } = chamada as { url: string; init: RequestInit };
  assert(url.endsWith('/functions/v1/edit-slide'));
  const headers = init.headers as Record<string, string>;
  assertEquals(headers['x-cron-secret'], 'segredo');
  assertEquals(headers[CONECTOR_USUARIO], 'admin-1');
  assertEquals(JSON.parse(String(init.body)), { action: 'slide_inteiro', piece_id: 'p1', em_nome_de: 'u1' });
});

Deno.test('sem o segredo ou sem administrador, não chama e segue o caminho de antes', async () => {
  let chamou = false;
  const buscar = (() => {
    chamou = true;
    return Promise.resolve(new Response('{}', { status: 202 }));
  }) as unknown as typeof fetch;
  const semSegredo = await pedirSlidesInteiros(cliente({ segredo: null }), 'p1', 'u1', buscar);
  assertEquals(semSegredo.status === 'reserva' ? semSegredo.codigo : null, 'conector');
  assertEquals((await pedirSlidesInteiros(cliente({ admin: null }), 'p1', 'u1', buscar)).status, 'reserva');
  assertEquals(chamou, false);
});

Deno.test('sem resposta: começou se a peça já tem a cadeia andando; senão, o caminho de antes', async () => {
  const caiu = (() => Promise.reject(new Error('timeout'))) as unknown as typeof fetch;
  assertEquals((await pedirSlidesInteiros(cliente({ inteiroJob: JOB_ANDANDO }), 'p1', 'u1', caiu)).status, 'iniciado');
  const semCadeia = await pedirSlidesInteiros(cliente({ inteiroJob: undefined }), 'p1', 'u1', caiu);
  assertEquals(semCadeia.status === 'reserva' ? semCadeia.codigo : null, 'falha');
  assertEquals((await pedirSlidesInteiros(cliente({ inteiroJob: { ...JOB_ANDANDO, status: 'error' } }), 'p1', 'u1', caiu)).status, 'reserva');
});

Deno.test('o registro de "não começou" guardado na peça: só código conhecido e data legível', () => {
  assertEquals(lerNaoComecou({ motivo: 'ocupada', em: '2026-11-16T12:00:00.000Z' }), { motivo: 'ocupada', em: '2026-11-16T12:00:00.000Z' });
  assertEquals(lerNaoComecou({ motivo: 'nada', em: '2026-11-16T12:00:00.000Z' }), null);
  assertEquals(lerNaoComecou({ motivo: 'Error: 500 Internal', em: '2026-11-16T12:00:00.000Z' }), null);
  assertEquals(lerNaoComecou({ motivo: 'falha', em: 'ontem' }), null);
  assertEquals(lerNaoComecou(null), null);
});

Deno.test('a frase da tela é fixa por código e muda com o lugar; a criação começa sozinha, sem botão', () => {
  assertEquals(
    fraseDoNaoComecou({ motivo: 'falha' }, 'criar'),
    'Os slides não começaram como imagem. Próximo: abra a peça; a criação começa sozinha.',
  );
  assertEquals(
    fraseDoNaoComecou({ motivo: 'ocupada' }, 'peca'),
    'Os slides não começaram como imagem no Criar. A criação começa sozinha com a peça aberta.',
  );
  // sem as imagens originais, criar de novo não adianta: o próximo passo é salvar o modelo de novo
  assertEquals(
    fraseDoNaoComecou({ motivo: 'sem_originais' }, 'peca'),
    'Os slides não começaram como imagem: o modelo não tem mais as imagens dos slides originais. Próximo: salve o modelo de novo em Biblioteca › Modelos.',
  );
  assertStringIncludes(fraseDoNaoComecou({ motivo: 'sem_originais' }, 'criar'), 'Biblioteca › Modelos');
  for (const motivo of ['modelo', 'ocupada', 'sem_originais', 'sem_papel', 'conector', 'falha'] as const) {
    for (const onde of ['criar', 'peca'] as const) {
      const frase = fraseDoNaoComecou({ motivo }, onde);
      assert(!/conector|edge|vault|409|500|secret|job/i.test(frase), frase);
      // os botões de imagem saíram (16/11/2026, "um botão só")
      assert(!/clique|como imagem”/.test(frase), frase);
    }
  }
});

Deno.test('partidaRecomeca: a criação recomeça sozinha, menos quando o modelo perdeu os originais', () => {
  for (const motivo of ['modelo', 'ocupada', 'sem_papel', 'conector', 'falha'] as const) assert(partidaRecomeca(motivo), motivo);
  assert(!partidaRecomeca('sem_originais'));
});
