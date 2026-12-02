// O ajuste à mão e o texto escrito no slide, aplicados na peça (_shared/aplicar-ajuste.ts):
// o laço que a tela usa (edit-slide, ajuste_manual) e o conector (peca_editar). Os casos são
// os do ajuste à mão da tela, mais a leitura de cada desenho para o Claude.
import { assert, assertEquals, assertFalse, assertStringIncludes } from 'jsr:@std/assert@1';

import {
  ajusteDoClaude, alvosDasCamadas, aplicarAjusteNaPeca, arquivoDoFundo, camadasServem, desenhoDoSlide, elementosDoSlide,
  textosParaOClaude,
} from '../../functions/_shared/aplicar-ajuste.ts';
import { assinaturaDaArte, idDoElemento } from '../../functions/_shared/slide-arte.ts';
import { assinaturaDoInteiro, type SlideDaPlanta } from '../../functions/_shared/slide-inteiro.ts';

type Adapted = Record<string, unknown>;

const editorial = (): Adapted => ({
  slides: [
    { index: 0, text: 'A capa **forte**', paragraphs: ['A capa **forte**'], image_path: 'p/capa.png', visual: 'photo' },
    { index: 1, text: 'Título\nUm parágrafo', title: 'Título', paragraphs: ['Um parágrafo'], grafismos: [{ tipo: 'seta' }] },
  ],
});

function deModelo(blocks: Record<string, string> = { b1: 'O título', b2: 'O corpo' }) {
  return {
    index: 1,
    text: Object.values(blocks).join('\n'),
    blocks,
    image_path: 'p/foto.png',
    reference: {
      plan: {
        papel: 'miolo',
        fundo: '#101010',
        blocos: [
          { id: 'f1', papel: 'foto', x: 0, y: 0, l: 100, a: 50 },
          { id: 'b1', papel: 'manchete', x: 10, y: 55, l: 80, a: 15, tamanho: 6, cor: '#ffffff' },
          { id: 'b2', papel: 'texto', x: 10, y: 75, l: 80, a: 10, tamanho: 3.5, cor: '#cccccc' },
        ],
      },
      fontes: { titulo: 'Inter', texto: 'Inter' },
      usar_marca: false,
    },
  };
}

const capaEditorial = { index: 0, text: 'Capa', paragraphs: ['Capa'] };
const carrossel = (slide: Record<string, unknown>, extra: Adapted = {}): Adapted => ({ slides: [capaEditorial, slide], ...extra });

const HTML_CAMADAS =
  '<div data-slide="" style="position:relative;width:1080px;height:1350px">' +
  '<img data-img="fundo" style="position:absolute;left:0;top:0;width:100%;height:100%">' +
  '<div style="position:absolute;left:100px;top:700px;width:880px;height:400px"><img data-img="cartao" style="width:100%;height:100%"></div>' +
  '<div data-bloco="b1" style="position:absolute;left:108px;top:742px;width:864px;height:200px"></div>' +
  '<div data-bloco="b2" style="position:absolute;left:108px;top:960px;width:864px;height:100px"></div>' +
  '</div>';
const camadas = { versao: 1, html: HTML_CAMADAS, fontes: [], largura: 1080, altura: 1350, provider: 'x', model: 'y', gerado_em: '2026-11-24' };

function registroDaImagem(s: SlideDaPlanta, arte?: Record<string, unknown>, elementos?: unknown[]) {
  return {
    versao: 1,
    metodo: 'imagem',
    atual: {
      path: 'p/inteiro-1.png',
      assinatura: assinaturaDoInteiro(s),
      largura: 1024, altura: 1280, provider: 'g', model: 'm', tentativas: 1, origem: 'original',
      conferencia: { copia: 'ok', texto: 'ok' }, gerado_em: '2026-11-24T10:00:00.000Z',
      ...(arte ? { arte: { path: 'p/arte-1.png', largura: 1024, altura: 1280, assinatura: assinaturaDaArte(s), imagens: 1, gerado_em: '2026-11-24T10:01:00.000Z', ...arte } } : {}),
      ...(elementos ? { elementos } : {}),
    },
  };
}

// ── o laço da tela ───────────────────────────────────────────────────────────

Deno.test('ajuste à mão: entra limpo no slide e o mesmo ajuste de novo não muda nada', () => {
  const r = aplicarAjusteNaPeca('instagram_carousel', editorial(), { '1': { blocos: { titulo: { dx: 5.123, dy: 0 } }, lixo: 1 } }, {});
  assert(r.ok);
  if (!r.ok) return;
  assertEquals((r.adapted.slides as Adapted[])[1].ajustes, { manual: { blocos: { titulo: { dx: 5.12, dy: 0 } } } });
  assertEquals([r.mudaram, r.posicoes, r.unidade], [[1], [2], 'slide']);
  const denovo = aplicarAjusteNaPeca('instagram_carousel', r.adapted, { '1': { blocos: { titulo: { dx: 5.12, dy: 0 } } } }, {});
  assertFalse(denovo.ok);
  if (!denovo.ok) assertEquals([denovo.erro.status, denovo.erro.message], [409, 'Nada mudou nos slides.']);
});

Deno.test('ajuste null tira o ajuste; slide que não existe é 404; formato sem slides é 400', () => {
  const com = editorial();
  (com.slides as Adapted[])[1].ajustes = { manual: { blocos: { corpo: { dx: 1, dy: 1 } } } };
  const r = aplicarAjusteNaPeca('instagram_carousel', com, { '1': null }, {});
  assert(r.ok && !('ajustes' in (r.adapted.slides as Adapted[])[1]));
  const sem = aplicarAjusteNaPeca('instagram_carousel', com, { '7': null }, {});
  assert(!sem.ok && sem.erro.status === 404);
  const li = aplicarAjusteNaPeca('linkedin_post', { text: 'x' }, { '0': null }, {});
  assert(!li.ok && li.erro.status === 400);
});

Deno.test('texto editorial: capa é a manchete, miolo é título e corpo, nos limites do formato', () => {
  const r = aplicarAjusteNaPeca('instagram_carousel', editorial(), {}, { '0': { titulo: 'A capa forte' }, '1': { titulo: 'Novo', corpo: 'Linha 1\nLinha 2' } });
  assert(r.ok);
  if (!r.ok) return;
  const [capa, miolo] = r.adapted.slides as Adapted[];
  // a manchete sem mudança guarda o negrito
  assertEquals(capa.paragraphs, ['A capa **forte**']);
  assertEquals([miolo.title, miolo.paragraphs, miolo.text], ['Novo', ['Linha 1', 'Linha 2'], 'Novo\nLinha 1\nLinha 2']);
  const longo = aplicarAjusteNaPeca('instagram_carousel', editorial(), {}, { '1': { titulo: 'x'.repeat(300) } });
  assert(!longo.ok && longo.erro.status === 422);
  if (!longo.ok) assertStringIncludes(longo.erro.message, 'No slide 2: o título passou de');
  const naCapa = aplicarAjusteNaPeca('instagram_carousel', editorial(), {}, { '0': { corpo: 'x' } });
  assert(!naCapa.ok && naCapa.erro.status === 422);
});

Deno.test('stories: a frase diz "quadro"', () => {
  const r = aplicarAjusteNaPeca('instagram_stories', { frames: [{ index: 0, text: 'a' }, { index: 1, text: 'T\nb', title: 'T', paragraphs: ['b'] }] }, {}, { '1': { titulo: '' } });
  assert(!r.ok);
  if (!r.ok) assertStringIncludes(r.erro.message, 'No quadro 2');
});

Deno.test('texto no slide de modelo: o bloco muda e o texto corrido acompanha a planta', () => {
  const r = aplicarAjusteNaPeca('instagram_carousel', carrossel(deModelo()), {}, { '1': { b2: 'Corpo novo' } });
  assert(r.ok);
  if (!r.ok) return;
  const s = (r.adapted.slides as Adapted[])[1];
  assertEquals([(s.blocks as Record<string, string>).b2, s.text], ['Corpo novo', 'O título\nCorpo novo']);
  const fora = aplicarAjusteNaPeca('instagram_carousel', carrossel(deModelo()), {}, { '1': { b9: 'x' } });
  assert(!fora.ok && fora.erro.status === 422);
});

Deno.test('slide que é imagem só não muda texto; o de arte (texto por cima) muda', () => {
  const s = deModelo();
  const soImagem = carrossel(s, { inteiros: { '1': registroDaImagem(s as unknown as SlideDaPlanta) } });
  const r = aplicarAjusteNaPeca('instagram_carousel', soImagem, {}, { '1': { b1: 'Outro' } });
  assert(!r.ok);
  if (!r.ok) assertEquals([r.erro.status, r.erro.message], [422, 'Este slide é uma imagem só: para mudar um texto, use “O que mudar neste slide”.']);
  // o corte da imagem muda (ajuste do fundo)
  const corte = aplicarAjusteNaPeca('instagram_carousel', soImagem, { '1': { fundo: { x: 30, y: 50, z: 1.5, de: 'p/inteiro-1.png' } } }, {});
  assert(corte.ok);
  const comArte = carrossel(s, { inteiros: { '1': registroDaImagem(s as unknown as SlideDaPlanta, {}) } });
  assert(aplicarAjusteNaPeca('instagram_carousel', comArte, {}, { '1': { b1: 'Outro' } }).ok);
});

// ── a leitura de cada desenho para o Claude ─────────────────────────────────

Deno.test('desenhoDoSlide: editorial, planta, camadas, arte e imagem só', () => {
  const s = deModelo();
  const plantaSo = carrossel(s);
  assertEquals(desenhoDoSlide('instagram_carousel', editorial(), 1)?.desenho, 'editorial');
  assertEquals(desenhoDoSlide('instagram_stories', { frames: [{ index: 0, text: 'a' }] }, 0)?.desenho, 'editorial');
  assertEquals(desenhoDoSlide('instagram_carousel', plantaSo, 1)?.desenho, 'planta');
  assertEquals(desenhoDoSlide('instagram_carousel', { ...plantaSo, camadas: { '1': camadas } }, 1)?.desenho, 'camadas');
  // com as cores da marca, o desenho é a planta
  const marca = carrossel({ ...s, reference: { ...s.reference, usar_marca: true } }, { camadas: { '1': camadas } });
  assertEquals(desenhoDoSlide('instagram_carousel', marca, 1)?.desenho, 'planta');
  const imagem = carrossel(s, { inteiros: { '1': registroDaImagem(s as unknown as SlideDaPlanta) } });
  assertEquals(desenhoDoSlide('instagram_carousel', imagem, 1)?.desenho, 'imagem_so');
  const arte = carrossel(s, { inteiros: { '1': registroDaImagem(s as unknown as SlideDaPlanta, {}) } });
  const lida = desenhoDoSlide('instagram_carousel', arte, 1)!;
  assertEquals(lida.desenho, 'arte');
  assert(lida.camadas?.html.includes('data-bloco="b1"'));
  // a imagem com o texto de antes não vale mais: o slide volta à planta
  const mudou = carrossel({ ...s, blocks: { b1: 'Outro', b2: 'O corpo' } }, { inteiros: { '1': registroDaImagem(s as unknown as SlideDaPlanta) } });
  assertEquals(desenhoDoSlide('instagram_carousel', mudou, 1)?.desenho, 'planta');
  assertEquals(desenhoDoSlide('instagram_carousel', plantaSo, 9), null);
});

Deno.test('camadasServem: versão, 4:5 e todo texto preenchido com o seu lugar', () => {
  assert(camadasServem(camadas, { b1: 'a', b2: 'b' }));
  assertFalse(camadasServem(camadas, { b1: 'a', b3: 'c' }));
  assert(camadasServem(camadas, { b1: 'a', b3: '' }));
  assertFalse(camadasServem({ ...camadas, altura: 1080 }, {}));
  assertFalse(camadasServem({ ...camadas, versao: 9 }, {}));
  assertFalse(camadasServem(camadas, {}, true));
});

Deno.test('textos e elementos de cada desenho, e o arquivo do fundo', () => {
  const ed = desenhoDoSlide('instagram_carousel', editorial(), 1)!;
  assertEquals(Object.keys(textosParaOClaude('instagram_carousel', ed)), ['titulo', 'corpo']);
  assertEquals(elementosDoSlide(ed), ['titulo', 'corpo', 'chamada', 'assinatura', 'g:0']);
  const capa = desenhoDoSlide('instagram_carousel', editorial(), 0)!;
  const t = textosParaOClaude('instagram_carousel', capa);
  assertEquals([Object.keys(t), t.titulo.texto, t.titulo.papel], [['titulo'], 'A capa forte', 'manchete']);
  assertEquals(arquivoDoFundo(capa), 'p/capa.png');
  assertEquals(elementosDoSlide(capa)[0], 'fundo');

  const s = deModelo();
  const cam = desenhoDoSlide('instagram_carousel', carrossel({ ...s, background_path: 'p/fundo.png' }, { camadas: { '1': camadas } }), 1)!;
  assertEquals(elementosDoSlide(cam).sort(), ['b1', 'b2', 'fundo', 'img:cartao']);
  assertEquals(arquivoDoFundo(cam), 'p/fundo.png');
  const tc = textosParaOClaude('instagram_carousel', cam);
  assertEquals([tc.b1.texto, tc.b1.papel, tc.b1.limite], ['O título', 'manchete', 400]);
  assert(typeof tc.b1.cabe_bem === 'number');

  const planta = desenhoDoSlide('instagram_carousel', carrossel(s), 1)!;
  assertEquals(elementosDoSlide(planta), []);
  const img = desenhoDoSlide('instagram_carousel', carrossel(s, { inteiros: { '1': registroDaImagem(s as unknown as SlideDaPlanta) } }), 1)!;
  assertEquals([elementosDoSlide(img), textosParaOClaude('instagram_carousel', img), arquivoDoFundo(img)], [['fundo'], {}, 'p/inteiro-1.png']);
});

Deno.test('alvosDasCamadas: as caixas dos filhos da raiz em % (o fundo fica de fora)', () => {
  const alvos = alvosDasCamadas(camadas);
  assertEquals(alvos.map((a) => [a.id, a.texto]), [['img:cartao', false], ['b1', true], ['b2', true]]);
  const cartao = alvos[0].caixa;
  assertEquals([Math.round(cartao.l), Math.round(cartao.t), Math.round(cartao.w)], [9, 52, 81]);
});

// ── o ajuste do Claude no formato da tela (com a regra do cartão) ────────────

const ctx = { ids: ['fundo', 'b1', 'b2', 'img:cartao'], fundoDe: 'p/fundo.png', alvos: alvosDasCamadas(camadas) };

Deno.test('ajusteDoClaude: soma ao ajuste de agora, põe o `de` do fundo e recusa id que o slide não tem', () => {
  const atual = { blocos: { b2: { dx: 1, dy: 1 } } };
  const r = ajusteDoClaude(atual, { blocos: { b1: { dx: 0, dy: 5 } }, fundo: { x: 40, y: 50, z: 1.2 } }, ctx);
  assert('ajuste' in r);
  if ('ajuste' in r) {
    assertEquals(r.ajuste?.blocos, { b1: { dx: 0, dy: 5 }, b2: { dx: 1, dy: 1 } });
    assertEquals(r.ajuste?.fundo, { x: 40, y: 50, z: 1.2, de: 'p/fundo.png' });
  }
  const fora = ajusteDoClaude(null, { blocos: { titulo: { dx: 1, dy: 0 } } }, ctx);
  assert('erro' in fora && fora.erro.includes('titulo'));
  assertEquals(ajusteDoClaude(atual, null, ctx), { ajuste: null });
  assert('erro' in ajusteDoClaude(null, { fundo: { x: 1, y: 1, z: 1 } }, { ...ctx, ids: ['b1'] }));
});

Deno.test('regra do cartão: excluir leva os de dentro, mostrar traz só esses, mover e crescer levam junto', () => {
  // b1 estava excluído antes, sozinho: não volta com o cartão
  const antes = { ocultos: ['b1'] };
  const fora = ajusteDoClaude(antes, { ocultos: ['b1', 'img:cartao'] }, ctx);
  assert('ajuste' in fora);
  if (!('ajuste' in fora)) return;
  assertEquals(fora.ajuste?.ocultos, ['b1', 'b2', 'img:cartao']);
  assertEquals(fora.ajuste?.juntos, { 'img:cartao': ['b2'] });
  const volta = ajusteDoClaude(fora.ajuste, { ocultos: ['b1'] }, ctx);
  assert('ajuste' in volta && JSON.stringify(volta.ajuste?.ocultos) === '["b1"]' && !volta.ajuste?.juntos);

  const andou = ajusteDoClaude(null, { blocos: { 'img:cartao': { dx: 0, dy: -10 } } }, ctx);
  assert('ajuste' in andou);
  if ('ajuste' in andou) assertEquals(andou.ajuste?.blocos, { 'img:cartao': { dx: 0, dy: -10 }, b1: { dx: 0, dy: -10 }, b2: { dx: 0, dy: -10 } });
  // o texto que o Claude moveu por conta própria fica onde ele pôs
  const proprio = ajusteDoClaude(null, { blocos: { 'img:cartao': { dx: 5, dy: 0 }, b1: { dx: -3, dy: 0 } } }, ctx);
  if ('ajuste' in proprio) assertEquals(proprio.ajuste?.blocos?.b1, { dx: -3, dy: 0 });

  const cresceu = ajusteDoClaude(null, { tamanhos: { 'img:cartao': { x: 1.2, y: 1.2 } } }, ctx);
  assert('ajuste' in cresceu);
  if ('ajuste' in cresceu) {
    assertEquals(cresceu.ajuste?.tamanhos?.['img:cartao'], { x: 1.2, y: 1.2 });
    assertEquals(cresceu.ajuste?.tamanhos?.b1, { x: 1.2, y: 1.2 });
    assert(cresceu.ajuste?.blocos?.b2, 'o texto de baixo se afasta do centro do cartão');
  }
});

Deno.test('arte com fundo limpo: o cartão lido é elemento e leva o texto de dentro', () => {
  const s = deModelo();
  const fundo = 'p/fundo-1.png';
  const registro = registroDaImagem(
    s as unknown as SlideDaPlanta,
    { fundo_limpo: fundo, textos: { b1: { x: 12, y: 56, l: 76, a: 10, linhas: 1 }, b2: { x: 12, y: 76, l: 76, a: 6, linhas: 1 } } },
    [{ tipo: 'cartao', x: 8, y: 52, l: 84, a: 36, frente: false }],
  );
  const lido = desenhoDoSlide('instagram_carousel', carrossel(s, { inteiros: { '1': registro } }), 1)!;
  assertEquals(lido.desenho, 'arte');
  const cartao = `img:lugar-${idDoElemento(fundo, 0)}`;
  const ids = elementosDoSlide(lido);
  assert(ids.includes(cartao) && ids.includes('fundo'));
  assertEquals(arquivoDoFundo(lido), fundo);
  const r = ajusteDoClaude(null, { ocultos: [cartao] }, { ids, fundoDe: fundo, alvos: alvosDasCamadas(lido.camadas!) });
  assert('ajuste' in r);
  if ('ajuste' in r) assertEquals(r.ajuste?.juntos, { [cartao]: ['b1', 'b2'] });
});
