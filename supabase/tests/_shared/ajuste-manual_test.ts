import { assert, assertEquals } from 'jsr:@std/assert@1';

import {
  ajusteDoSlide, comAjusteNoSlide, comTextosNoSlide, conferirTextos, imagemDeFundoDasCamadas, limparAjusteManual,
  limparTexto, listaDeSlides, mesmoAjuste, oQueDoAjuste, textoAtualDoSlide,
} from '../../functions/_shared/ajuste-manual.ts';
import { patchDaVersaoDaPessoa, patchParaUsar, versoesDaPeca } from '../../functions/_shared/versoes-da-peca.ts';

const AGORA = '2026-11-23T15:00:00.000Z';
let n = 0;
const id = () => `p${++n}`;

Deno.test('limparAjusteManual: números no intervalo e nada que não mude o slide', () => {
  const a = limparAjusteManual({
    fundo: { x: 140, y: -3, z: 9, de: 'pecas/1/foto.png' },
    blocos: { titulo: { dx: 4.567, dy: -250 }, corpo: { dx: 0, dy: 0 }, 'img:foto': { dx: 1, dy: 1 } },
  });
  assertEquals(a, {
    fundo: { x: 100, y: 0, z: 3, de: 'pecas/1/foto.png' },
    blocos: { titulo: { dx: 4.57, dy: -100 }, 'img:foto': { dx: 1, dy: 1 } },
  });
});

Deno.test('limparAjusteManual: fundo no centro sem zoom e blocos parados = sem ajuste', () => {
  assertEquals(limparAjusteManual({ fundo: { x: 50, y: 50, z: 1, de: 'a.png' }, blocos: { t: { dx: 0, dy: 0 } } }), null);
  assertEquals(limparAjusteManual(null), null);
  assertEquals(limparAjusteManual([]), null);
});

Deno.test('limparAjusteManual: recusa id que viraria seletor e fundo sem arquivo', () => {
  const a = limparAjusteManual({
    fundo: { x: 10, y: 10, z: 2 },
    blocos: { 'a"]{}': { dx: 3, dy: 3 }, 'x y': { dx: 3, dy: 3 }, ok: { dx: 'a', dy: 1 }, bom: { dx: 2, dy: 0 } },
  });
  assertEquals(a, { blocos: { bom: { dx: 2, dy: 0 } } });
});

Deno.test('mesmoAjuste ignora a ordem e o que não muda o slide', () => {
  assert(mesmoAjuste({ blocos: { a: { dx: 1, dy: 2 }, b: { dx: 3, dy: 0 } } }, { blocos: { b: { dx: 3, dy: 0 }, a: { dx: 1, dy: 2 } } }));
  assert(mesmoAjuste(null, { blocos: { a: { dx: 0, dy: 0 } } }));
  assert(!mesmoAjuste(null, { blocos: { a: { dx: 1, dy: 0 } } }));
});

Deno.test('comAjusteNoSlide guarda os outros ajustes e tira o manual com null', () => {
  const slide: Record<string, unknown> = { index: 0, text: "t", ajustes: { manchete: 1.2 } };
  const com = comAjusteNoSlide(slide, { blocos: { titulo: { dx: 2, dy: 0 } } });
  assertEquals(com.ajustes, { manchete: 1.2, manual: { blocos: { titulo: { dx: 2, dy: 0 } } } });
  assertEquals(ajusteDoSlide(com), { blocos: { titulo: { dx: 2, dy: 0 } } });
  assertEquals(comAjusteNoSlide(com, null).ajustes, { manchete: 1.2 });
  assertEquals('ajustes' in comAjusteNoSlide({ index: 1, ajustes: { manual: {} } }, null), false);
});

Deno.test('a frase da versão', () => {
  assertEquals(listaDeSlides([3, 1, 1]), 'slides 1 e 3');
  assertEquals(oQueDoAjuste([2]), 'Ajuste à mão no slide 2');
  assertEquals(oQueDoAjuste([1, 2, 4]), 'Ajuste à mão nos slides 1, 2 e 4');
  assertEquals(oQueDoAjuste([1], 'quadro'), 'Ajuste à mão no quadro 1');
});

Deno.test('primeiro ajuste à mão: nasce a Original com a peça de antes e a versão da pessoa fica em uso', () => {
  const antes = { slides: [{ index: 0 }], caption: 'c', slide_renders: [] };
  const { patch: p, versaoAntes } = patchDaVersaoDaPessoa(antes, 'Ajuste à mão no slide 1', AGORA, id);
  assertEquals(p.versoes.map((v) => v.tipo), ['original', 'pessoa']);
  assertEquals(p.versoes[0].conteudo, { slides: [{ index: 0 }], caption: 'c' });
  assertEquals(p.versoes[1].conteudo, null);
  assertEquals(p.versoes[1].o_que, 'Ajuste à mão no slide 1');
  assertEquals(p.versao_em_uso, p.versoes[1].id);
  assertEquals(versaoAntes, 'original');
});

// ES2 (revisão de 23/11): depois de "Usar a versão N", a em uso fica no meio da lista;
// o Desfazer voltava para a vizinha da nova (a última da lista), não para a que estava em uso
Deno.test('ajuste depois de "Usar a versão N": o Desfazer volta para a que estava em uso, não para a vizinha', () => {
  const peca = {
    slides: [{ index: 0, text: 'c1' }],
    versoes: [
      { id: 'original', tipo: 'original', o_que: '', em: AGORA, conteudo: { slides: [{ index: 0, text: 'orig' }] } },
      { id: 'c1', tipo: 'claude', o_que: '', em: AGORA, conteudo: null },
      { id: 'c2', tipo: 'claude', o_que: '', em: AGORA, conteudo: { slides: [{ index: 0, text: 'c2' }] } },
    ],
    versao_em_uso: 'c1',
  };
  const { patch, versaoAntes } = patchDaVersaoDaPessoa(peca, 'Ajuste à mão no slide 1', AGORA, id);
  assertEquals(versaoAntes, 'c1');
  const depois = { ...peca, slides: [{ index: 0, text: 'c1', ajustes: { manual: { blocos: { t: { dx: 1, dy: 0 } } } } }], ...patch };
  const volta = patchParaUsar(depois, versaoAntes, AGORA, id)!;
  assertEquals(volta.slides, [{ index: 0, text: 'c1' }]);
});

Deno.test('ajuste com a Original em uso e sem mudança pela tela: o Desfazer volta para a Original', () => {
  const peca = {
    slides: [{ index: 0, text: 'orig' }],
    versoes: [
      { id: 'original', tipo: 'original', o_que: '', em: AGORA, conteudo: { slides: [{ index: 0, text: 'orig' }] } },
      { id: 'c1', tipo: 'claude', o_que: '', em: AGORA, conteudo: { slides: [{ index: 0, text: 'c1' }] } },
    ],
    versao_em_uso: 'original',
  };
  assertEquals(patchDaVersaoDaPessoa(peca, 'x', AGORA, id).versaoAntes, 'original');
});

Deno.test('ajuste com a lista cheia: a versão que estava em uso (a mais antiga) não sai da lista', () => {
  const versoes = [
    { id: 'original', tipo: 'original', o_que: '', em: AGORA, conteudo: { slides: ['o'] } },
    ...Array.from({ length: 9 }, (_, i) => ({ id: `c${i + 1}`, tipo: 'claude', o_que: '', em: AGORA, conteudo: i === 0 ? null : { slides: [i + 1] } })),
  ];
  const peca = { slides: [1], versoes, versao_em_uso: 'c1' };
  const { patch, versaoAntes } = patchDaVersaoDaPessoa(peca, 'x', AGORA, id);
  assertEquals(versaoAntes, 'c1');
  assertEquals(patch.versoes.length, 10);
  assert(patch.versoes.some((v) => v.id === 'c1' && v.conteudo !== null));
  assert(patch.versoes.some((v) => v.id === patch.versao_em_uso));
});

Deno.test('ajuste depois de uma edição do Claude: a versão do Claude guarda a peça de antes, e Desfazer volta a ela', () => {
  const comClaude = {
    slides: [{ index: 0, text: 'claude' }],
    versoes: [
      { id: 'original', tipo: 'original', o_que: '', em: AGORA, conteudo: { slides: [{ index: 0, text: 'orig' }] } },
      { id: 'c1', tipo: 'claude', o_que: '', em: AGORA, conteudo: null },
    ],
    versao_em_uso: 'c1',
  };
  const { patch: p } = patchDaVersaoDaPessoa(comClaude, 'Ajuste à mão no slide 1', AGORA, id);
  const depois = { ...comClaude, slides: [{ index: 0, text: 'claude', ajustes: { manual: { blocos: { t: { dx: 1, dy: 0 } } } } }], ...p };
  const { lista, emUso } = versoesDaPeca(depois);
  assertEquals(lista.map((v) => v.tipo), ['original', 'claude', 'pessoa']);
  assertEquals(lista[1].conteudo, { slides: [{ index: 0, text: 'claude' }] });
  const volta = patchParaUsar(depois, 'c1', AGORA, id)!;
  assertEquals(volta.slides, [{ index: 0, text: 'claude' }]);
  assert(emUso && emUso !== 'c1');
});

// ── fundo das camadas, textos ───────────────────────────────────────────────

// slide 1 da peça f06e6c30 do TESTE 2: a foto sangrada (data-img="foto") é o fundo, com degradê por cima
const HTML_FOTO_SANGRADA = '<div data-slide style="position:relative;overflow:hidden;width:1080px;height:1350px;background:#064b74;"><img data-img="foto" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:0;"><div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,42,73,0.48) 0%,rgba(0,48,79,0) 65%);z-index:1;"></div><div data-bloco="b4" style="position:absolute;left:100px;top:332px;width:880px;height:108px;z-index:3;"></div></div>';

Deno.test('fundo das camadas: a foto que cobre o slide é o fundo, mesmo sem se chamar "fundo"', () => {
  assertEquals(imagemDeFundoDasCamadas(HTML_FOTO_SANGRADA, 1080, 1350), 'foto');
  assertEquals(imagemDeFundoDasCamadas('<img data-img="fundo" style="left:40px;width:10px">', 1080, 1350), 'fundo');
  assertEquals(
    imagemDeFundoDasCamadas('<div data-slide><img data-img="foto" style="position:absolute;left:0;top:0;width:1080px;height:1350px"></div>', 1080, 1350),
    'foto',
  );
  // foto num cartão (não cobre o slide) não é fundo: ela se move como caixa
  assertEquals(
    imagemDeFundoDasCamadas('<div data-slide><img data-img="foto" style="position:absolute;left:540px;top:400px;width:420px;height:500px"></div>', 1080, 1350),
    null,
  );
});

Deno.test('limparTexto: sem espaço sobrando nem linha vazia repetida', () => {
  assertEquals(limparTexto('  Olá   mundo \r\n\r\n\n segunda  linha  '), 'Olá mundo\nsegunda linha');
});

Deno.test('comTextosNoSlide: camadas trocam o bloco; o negrito do que não mudou fica', () => {
  const s = comTextosNoSlide({ blocks: { b1: 'Um **forte**', b2: 'Dois' } }, { b1: 'Um forte', b2: 'Três' }, false);
  assertEquals(s.blocks, { b1: 'Um **forte**', b2: 'Três' });
});

Deno.test('comTextosNoSlide: editorial (capa e miolo) atualiza title, paragraphs e text', () => {
  const capa = comTextosNoSlide({ paragraphs: ['Velha'], text: 'Velha' }, { titulo: 'Nova manchete' }, true);
  assertEquals([capa.paragraphs, capa.text], [['Nova manchete'], 'Nova manchete']);
  const miolo = comTextosNoSlide(
    { title: 'T', paragraphs: ['Com **10%** a mais', 'Outro'], text: 'T\nCom 10% a mais\nOutro' },
    { titulo: 'Título novo', corpo: 'Com 10% a mais\nLinha nova' },
    false,
  );
  assertEquals(miolo.title, 'Título novo');
  assertEquals(miolo.paragraphs, ['Com **10%** a mais', 'Linha nova']);
  assertEquals(miolo.text, 'Título novo\nCom 10% a mais\nLinha nova');
});

Deno.test('conferirTextos: limites do formato, bloco que não existe e texto vazio', () => {
  const regras = { headlineMax: 20, titleMax: 10, paragraphMax: 15, paragraphsMax: 2 };
  assertEquals(conferirTextos({ blocks: { b1: 'x' } }, { b1: '  novo  ' }, false, regras), { textos: { b1: 'novo' } });
  assert('erro' in conferirTextos({ blocks: { b1: 'x' } }, { b9: 'novo' }, false, regras));
  assert('erro' in conferirTextos({}, { titulo: 'título comprido demais' }, false, regras));
  assert('erro' in conferirTextos({}, { corpo: 'a\nb\nc' }, false, regras));
  assert('erro' in conferirTextos({}, { corpo: 'x' }, true, regras));
  assert('erro' in conferirTextos({}, { titulo: '   ' }, false, regras));
  assertEquals(conferirTextos({}, { titulo: 'Manchete da capa' }, true, regras), { textos: { titulo: 'Manchete da capa' } });
});

Deno.test('textoAtualDoSlide: o texto de agora, sem negrito (para conferir só o que a pessoa mudou)', () => {
  assertEquals(textoAtualDoSlide({ blocks: { b1: 'Um **forte**' } }, 'b1', false), 'Um forte');
  assertEquals(textoAtualDoSlide({ title: 'T', paragraphs: ['A **b**', 'C'] }, 'corpo', false), 'A b\nC');
  assertEquals(textoAtualDoSlide({ paragraphs: ['Capa **x**'] }, 'titulo', true), 'Capa x');
});

Deno.test('fundo das camadas: foto com inset:0 dentro de um cartão não é o fundo', () => {
  const cartao = '<div data-slide style="width:1080px;height:1350px"><div style="position:absolute;left:540px;top:400px;width:420px;height:500px"><img data-img="foto" style="position:absolute;inset:0;width:100%;height:100%"></div></div>';
  assertEquals(imagemDeFundoDasCamadas(cartao, 1080, 1350), null);
  const comSvg = '<div data-slide><svg viewBox="0 0 1 1"><path d="M0 0"/></svg><img data-img="foto" style="inset:0"></div>';
  assertEquals(imagemDeFundoDasCamadas(comSvg, 1080, 1350), 'foto');
});

Deno.test('comTextosNoSlide: destaque [[ ]] de um texto que não mudou fica', () => {
  const s = comTextosNoSlide({ blocks: { b1: 'Ganhe [[tempo]] hoje' } }, { b1: 'Ganhe tempo hoje' }, false);
  assertEquals(s.blocks, { b1: 'Ganhe [[tempo]] hoje' });
});

Deno.test('comTextosNoSlide: peça antiga sem título guardado não perde o corpo ao mudar só o título', () => {
  const s: Record<string, unknown> = comTextosNoSlide({ text: 'Título velho\nLinha um\nLinha dois' } as Record<string, unknown>, { titulo: 'Título novo' }, false);
  assertEquals(s.title, 'Título novo');
  assertEquals(s.paragraphs, ['Linha um', 'Linha dois']);
  assertEquals(s.text, 'Título novo\nLinha um\nLinha dois');
});

Deno.test('excluídos: ids válidos, sem repetir, em ordem; só excluir já é ajuste', () => {
  assertEquals(limparAjusteManual({ ocultos: ['g:3', 'b5', 'g:3', 'x"]{}', 7] }), { ocultos: ['b5', 'g:3'] });
  assert(!mesmoAjuste({ ocultos: ['b5'] }, null));
  assert(mesmoAjuste({ ocultos: ['b5', 'g:1'] }, { ocultos: ['g:1', 'b5'] }));
});

Deno.test('ordem das camadas: números inteiros no intervalo; o fundo não entra', () => {
  assertEquals(limparAjusteManual({ ordem: { b5: 3.6, fundo: 9, 'g:2': -500, 'x y': 1 } }), { ordem: { b5: 4, 'g:2': -99 } });
  assert(!mesmoAjuste({ ordem: { b5: 1 } }, { ordem: { b5: 2 } }));
});

Deno.test('tamanhos: entre 20% e 400%; 1 × 1 não conta; o fundo não entra', () => {
  assertEquals(
    limparAjusteManual({ tamanhos: { b5: { x: 9, y: 0.01 }, fundo: { x: 2, y: 2 }, 'g:1': { x: 1, y: 1 }, b6: { x: 1.23456, y: 1.23456 } } }),
    { tamanhos: { b5: { x: 4, y: 0.2 }, b6: { x: 1.235, y: 1.235 } } },
  );
  assert(!mesmoAjuste({ tamanhos: { b5: { x: 2, y: 2 } } }, null));
});

Deno.test('enquadros: só imagem de cartão (img:), números no intervalo, centro sem zoom não conta', () => {
  assertEquals(
    limparAjusteManual({ enquadros: { 'img:foto': { x: 120, y: 30, z: 9 }, b5: { x: 1, y: 1, z: 2 }, 'img:x': { x: 50, y: 50, z: 1 } } }),
    { enquadros: { 'img:foto': { x: 100, y: 30, z: 3 } } },
  );
  assert(!mesmoAjuste({ enquadros: { 'img:foto': { x: 40, y: 50, z: 1 } } }, null));
});

Deno.test('limparAjusteManual: fotos repetidas ganham nome próprio (img:foto-2) e o salvo antes continua', () => {
  const a = limparAjusteManual({
    ocultos: ['img:foto', 'img:foto-3'],
    ordem: { 'img:foto-2': 4, b5: 3 },
    enquadros: { 'img:foto-4': { x: 30, y: 30, z: 2 }, 'img:foto': { x: 10, y: 50, z: 1.5 } },
    blocos: { 'img:foto-2': { dx: 3, dy: 0 } },
  });
  assertEquals(a, {
    ocultos: ['img:foto', 'img:foto-3'],
    ordem: { 'img:foto-2': 4, b5: 3 },
    enquadros: { 'img:foto-4': { x: 30, y: 30, z: 2 }, 'img:foto': { x: 10, y: 50, z: 1.5 } },
    blocos: { 'img:foto-2': { dx: 3, dy: 0 } },
  });
});

Deno.test('limparAjusteManual: o enquadramento guarda o arquivo da foto (de) e compara por ele', () => {
  const a = limparAjusteManual({ enquadros: { 'img:foto': { x: 30, y: 30, z: 2, de: 'p/a.jpg' }, 'img:foto-2': { x: 30, y: 30, z: 2, de: 7 } } });
  assertEquals(a, { enquadros: { 'img:foto': { x: 30, y: 30, z: 2, de: 'p/a.jpg' }, 'img:foto-2': { x: 30, y: 30, z: 2 } } });
  assert(!mesmoAjuste(a, { enquadros: { 'img:foto': { x: 30, y: 30, z: 2, de: 'p/b.jpg' }, 'img:foto-2': { x: 30, y: 30, z: 2 } } }));
  assert(mesmoAjuste(a, JSON.parse(JSON.stringify(a))));
});

// revisão do Lote 65: quem saiu junto com cada excluído fica guardado ("Mostrar de novo" traz só esses)
Deno.test('limparAjusteManual: `juntos` só com excluídos, sem o próprio e sem repetição', () => {
  const a = limparAjusteManual({
    ocultos: ['img:c', 'rotulo', 'valor', 'titulo'],
    juntos: { 'img:c': ['valor', 'rotulo', 'rotulo', 'img:c', 'fora'], titulo: [], 'img:x': ['rotulo'] },
  });
  assertEquals(a?.juntos, { 'img:c': ['rotulo', 'valor'] });
  // sem excluídos, nada de `juntos`
  assertEquals(limparAjusteManual({ juntos: { 'img:c': ['rotulo'] } }), null);
  // não muda o slide: o mesmo ajuste com ou sem ele
  assert(mesmoAjuste({ ocultos: ['img:c', 'rotulo'] }, { ocultos: ['img:c', 'rotulo'], juntos: { 'img:c': ['rotulo'] } }));
});
