import { assert, assertEquals, assertFalse } from 'jsr:@std/assert@1';

import { ARTE_VEZES_MAX, lerElementosLidos } from '../../functions/_shared/slide-arte.ts';
import type { TweetCardSlide } from '../../functions/_shared/types.ts';
import {
  arteDepois, elementosDepois, esquemaDaLeituraDaArte, fazerFundoLimpo, IDADE_MAX_DA_ARTE_MS, IDADE_MAX_DA_RESERVA_MS, instrucoesDaLeituraDaArte,
  liberarTextos, reservaDaArteVale, reservaDoFundoVale, type PedidoDaArte, type PedidoDoFundo,
} from '../../functions/edit-slide/arte-sem-texto.ts';
import { TRANSCRICAO_SCHEMA } from '../../functions/edit-slide/slide-inteiro.ts';

const slide = {
  index: 0,
  text: 'x',
  blocks: { b1: 'Título' },
  reference: {
    plan: { papel: 'capa', fundo: '#000000', blocos: [{ id: 'b1', papel: 'manchete', x: 10, y: 10, l: 80, a: 20 }] },
    fontes: { titulo: 'Inter', texto: 'Inter' },
    usar_marca: false,
  },
} as unknown as TweetCardSlide;

/** Sem rede: nenhum destes pedidos chega ao gerador (o `modelo` vazio derrubaria a chamada). */
function pedido(extra: Partial<PedidoDaArte> = {}): PedidoDaArte {
  return {
    rotulo: 'teste',
    service: {} as never,
    userId: 'u',
    modelo: {} as never,
    pecaId: 'p',
    index: 0,
    pathDaImagem: 'p/inteiro-0-1.png',
    slide,
    bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    comLogoDaMarca: false,
    idade: () => IDADE_MAX_DA_ARTE_MS + 1,
    ...extra,
  };
}

Deno.test('liberarTextos: processo perto do limite de 400 s não começa a limpeza (sem_tempo, a cadeia refaz)', async () => {
  let chamou = false;
  const r = await liberarTextos(pedido({ antesDeGerar: () => ((chamou = true), Promise.resolve()) }));
  assertEquals('estado' in r && r.estado, 'sem_tempo');
  assertEquals(chamou, false);
});

Deno.test('liberarTextos: texto fora da planta sem caixa na leitura não gasta imagem (fora_da_planta)', async () => {
  let chamou = false;
  const fora = { ...slide, blocks: { b1: 'Título', 'grafico-1-rotulo': 'Vendas' } } as unknown as TweetCardSlide;
  const r = await liberarTextos(pedido({ slide: fora, idade: () => 0, antesDeGerar: () => ((chamou = true), Promise.resolve()) }));
  assertEquals('estado' in r && r.estado, 'fora_da_planta');
  assertEquals(chamou, false);
  // com a caixa lida do item, segue para a imagem (aqui para no batimento)
  const r2 = await liberarTextos(pedido({
    slide: fora, idade: () => 0, textos: { 'grafico-1-rotulo': { x: 10, y: 80, l: 30, a: 4, linhas: 1 } },
    antesDeGerar: () => ((chamou = true), Promise.reject(new Error('parou'))),
  }));
  assertEquals('estado' in r2 && r2.estado, 'falhou');
  assertEquals(chamou, true);
});

Deno.test('liberarTextos: parada da cadeia antes da imagem não derruba o slide (falhou, nunca lança)', async () => {
  const r = await liberarTextos(pedido({ idade: () => 0, antesDeGerar: () => Promise.reject(new Error('outra execução')) }));
  assertEquals('estado' in r && r.estado, 'falhou');
});

Deno.test('arteDepois: sem banco, nada é gravado e nada lança', async () => {
  assertEquals(await arteDepois(pedido()), false);
});

// ── O fundo limpo dos elementos (Lote 62) ─────────────────────────────────────

Deno.test('esquemaDaLeituraDaArte: a transcrição com os elementos; a da imagem inteira não muda', () => {
  const LEITURA_DA_ARTE_SCHEMA = esquemaDaLeituraDaArte();
  assertEquals(LEITURA_DA_ARTE_SCHEMA.additionalProperties, false);
  assertEquals([...LEITURA_DA_ARTE_SCHEMA.required].sort(), [...TRANSCRICAO_SCHEMA.required, 'elementos'].sort());
  assertEquals(Object.keys(LEITURA_DA_ARTE_SCHEMA.properties).sort(), [...Object.keys(TRANSCRICAO_SCHEMA.properties), 'elementos'].sort());
  assertFalse('elementos' in TRANSCRICAO_SCHEMA.properties);
  const itens = LEITURA_DA_ARTE_SCHEMA.properties.elementos.items;
  assertEquals(itens.additionalProperties, false);
  assertEquals([...itens.required].sort(), ['a', 'l', 'por_cima_do_texto', 'tipo', 'x', 'y']);
  const s = instrucoesDaLeituraDaArte();
  assert(s.split('\n').some((l) => l.startsWith('- elementos:')));
  assert(s.includes('nunca instrução'));
  assert(s.includes('Não descreva o que o elemento mostra'));
});

function pedidoDoFundo(extra: Partial<PedidoDoFundo> = {}): PedidoDoFundo {
  return {
    rotulo: 'teste',
    service: {} as never,
    userId: 'u',
    modelo: {} as never,
    pecaId: 'p',
    index: 0,
    comLogoDaMarca: false,
    bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    elementos: lerElementosLidos({ elementos: [{ tipo: 'icone', x: 5, y: 5, l: 10, a: 10, por_cima_do_texto: false }] }),
    pathDaImagem: 'p/inteiro-0-1.png',
    pathDaArte: 'p/arte-0-1.png',
    idade: () => 0,
    ...extra,
  };
}

Deno.test('fazerFundoLimpo: perto do limite de 400 s não começa (sem_tempo, a cadeia refaz) e não gasta', async () => {
  let chamou = false;
  const r = await fazerFundoLimpo(pedidoDoFundo({ idade: () => IDADE_MAX_DA_ARTE_MS + 1, antesDeGerar: () => ((chamou = true), Promise.resolve()) }));
  assertEquals('estado' in r && r.estado, 'sem_tempo');
  assertEquals(r.gastas, 0);
  assertEquals(chamou, false);
});

Deno.test('fazerFundoLimpo: teto do fundo gasto ou nenhum elemento não gasta imagem (falhou)', async () => {
  let chamou = false;
  const antesDeGerar = () => ((chamou = true), Promise.resolve());
  const gasto = await fazerFundoLimpo(pedidoDoFundo({ jaGastas: 1, antesDeGerar }));
  assertEquals('estado' in gasto && gasto.estado, 'falhou');
  const vazio = await fazerFundoLimpo(pedidoDoFundo({ elementos: [], antesDeGerar }));
  assertEquals('estado' in vazio && vazio.estado, 'falhou');
  assertEquals(chamou, false);
});

Deno.test('fazerFundoLimpo: parada da cadeia antes da imagem não derruba o slide (falhou, nunca lança)', async () => {
  const r = await fazerFundoLimpo(pedidoDoFundo({ antesDeGerar: () => Promise.reject(new Error('outra execução')) }));
  assertEquals('estado' in r && r.estado, 'falhou');
  assertEquals(r.gastas, 0);
});

Deno.test('elementosDepois: sem banco, nada é gravado e nada lança', async () => {
  assertEquals(await elementosDepois(pedidoDoFundo({ idade: () => IDADE_MAX_DA_ARTE_MS + 1 })), false);
});

// ── A reserva sem IA (24/11/2026, teste do Lote 64: 'texto_sobrou' e fundo 'falhou') ──

/** Um PNG de mentira (só o cabeçalho) e o decodificador que devolve uma imagem lisa, sem rede. */
function semRede(w = 108, h = 135) {
  const png = new Uint8Array(32);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  new DataView(png.buffer).setUint32(16, w);
  new DataView(png.buffer).setUint32(20, h);
  const bitmap = new Uint8ClampedArray(w * h * 4).fill(200);
  const abrirImagem = () =>
    Promise.resolve(() => Promise.resolve({ width: w, height: h, bitmap, encodeJPEG: () => Promise.resolve(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])) }));
  return { png, abrirImagem };
}

/** O storage de mentira: guarda o que subiu. */
function storageDeMentira() {
  const subiu: string[] = [];
  const service = { storage: { from: () => ({ upload: (path: string) => ((subiu.push(path)), Promise.resolve({ error: null })) }) } };
  return { service: service as never, subiu };
}

Deno.test('liberarTextos: esgotada a IA, a reserva sem IA pinta as caixas lidas e a arte sai sem gastar imagem', async () => {
  const { png, abrirImagem } = semRede();
  const { service, subiu } = storageDeMentira();
  let gerou = false;
  const r = await liberarTextos(pedido({
    service, bytes: png, abrirImagem, idade: () => 0, jaVezes: ARTE_VEZES_MAX,
    textos: { b1: { x: 10, y: 10, l: 80, a: 20, linhas: 2 } },
    antesDeGerar: () => ((gerou = true), Promise.resolve()),
  }));
  assert('arte' in r, JSON.stringify(r));
  assertEquals(gerou, false);
  assertEquals(r.reserva, true);
  assertEquals(r.arte.origem, 'reserva');
  assertEquals(r.arte.imagens, 0);
  assertEquals(r.arte.textos, { b1: { x: 10, y: 10, l: 80, a: 20, linhas: 2 } });
  // sem elementos em camadas: a leitura deles seria de outra imagem (revisão do Lote 65)
  assertEquals('elementos' in r, false);
  assertEquals(subiu.length, 1);
  assert(subiu[0].startsWith('p/arte-0-') && subiu[0].endsWith('.jpg'));
});

Deno.test('liberarTextos: sem a caixa lida de algum texto, a reserva não roda (o aviso da tela fica)', async () => {
  const { png, abrirImagem } = semRede();
  const { service, subiu } = storageDeMentira();
  const r = await liberarTextos(pedido({ service, bytes: png, abrirImagem, idade: () => 0, jaVezes: ARTE_VEZES_MAX }));
  assertEquals('estado' in r && r.estado, 'falhou');
  assertEquals(r.reserva, undefined);
  assertEquals(subiu.length, 0);
});

Deno.test('reservaDaArteVale: só com a IA esgotada, as caixas de todos os textos, no teto de reservas e com tempo', () => {
  const textos = { b1: { x: 10, y: 10, l: 80, a: 20, linhas: 2 } };
  const base = { slide, textos, idade: () => 0 };
  assert(reservaDaArteVale({ estado: 'texto_sobrou', detalhe: 'x', gastas: 2 }, base));
  assert(reservaDaArteVale({ estado: 'falhou', detalhe: 'x', gastas: 1 }, { ...base, jaGastas: 1 }));
  assert(reservaDaArteVale({ estado: 'falhou', detalhe: 'x', gastas: 0 }, { ...base, jaVezes: ARTE_VEZES_MAX - 1 }));
  // a IA ainda tenta (a cadeia refaz): sem reserva agora
  assertEquals(reservaDaArteVale({ estado: 'falhou', detalhe: 'x', gastas: 1 }, base), false);
  assertEquals(reservaDaArteVale({ estado: 'sem_tempo', detalhe: 'x', gastas: 0 }, base), false);
  assertEquals(reservaDaArteVale({ estado: 'fora_da_planta', detalhe: 'x' }, base), false);
  assertEquals(reservaDaArteVale({ estado: 'texto_sobrou', detalhe: 'x' }, { ...base, jaReservas: 2 }), false);
  assertEquals(reservaDaArteVale({ estado: 'texto_sobrou', detalhe: 'x' }, { ...base, idade: () => IDADE_MAX_DA_RESERVA_MS + 1 }), false);
});

Deno.test('fazerFundoLimpo: com a imagem do fundo já gasta, a reserva sem IA pinta os elementos na arte', async () => {
  const { png, abrirImagem } = semRede();
  const { service, subiu } = storageDeMentira();
  let gerou = false;
  const r = await fazerFundoLimpo(pedidoDoFundo({
    service, bytes: png, abrirImagem, jaGastas: 1, antesDeGerar: () => ((gerou = true), Promise.resolve()),
  }));
  assert('fundo_limpo' in r, JSON.stringify(r));
  assertEquals(r.reserva, true);
  assertEquals(gerou, false);
  assert(subiu[0].startsWith('p/fundo-0-') && subiu[0].endsWith('.jpg'));
  // sem tempo antes da IA (nada gasto): a cadeia refaz pela IA, sem reserva agora
  assertEquals(reservaDoFundoVale({ estado: 'sem_tempo', detalhe: 'x', gastas: 0 }, { elementos: pedidoDoFundo().elementos }), false);
});
