// A edição de slide de modelo: o pedido manda sobre o original (relato do Samuel,
// 23/11/2026: "a IA não obedece, ela tenta forçar o que está no modelo"). Os casos
// são os do TESTE 2 desse dia, com as plantas reduzidas ao que importa.
import { assert, assertEquals } from 'jsr:@std/assert@1';
import {
  camadasSystem,
  camadasUser,
  ajusteSemImagens,
  comGrafismosNovos,
  fotoUmaVez,
  grafismoSvg,
  grafismosNovos,
  mudancasDaPlanta,
  plantaParaCamadas,
  semImagensExcluidas,
  validarCamadas,
} from '../../functions/_shared/slide-camadas.ts';
import { edicaoRedesenha, mudouODesenho } from '../../functions/_shared/editar-slide.ts';
import type { PlanGraphic } from '../../functions/_shared/reference-plan.ts';
import type { TweetCardSlide } from '../../functions/_shared/types.ts';

const slide = (blocos: unknown[], grafismos?: PlanGraphic[], extra: Record<string, unknown> = {}) =>
  ({
    index: 2,
    text: '',
    blocks: { b3: 'O rascunho fica pronto.', b5: 'Uma saída hipotética seria…' },
    reference: { plan: { fundo: '#0b1220', blocos: blocos, ...(grafismos ? { grafismos } : {}) } },
    ...extra,
  }) as unknown as TweetCardSlide;

const b3 = { id: 'b3', papel: 'manchete', x: 12.69, y: 15.17, l: 44.63, a: 9.05, cor: '#010102', tamanho: 4.93 };
const b5 = { id: 'b5', papel: 'texto', x: 12.59, y: 26.22, l: 73.8, a: 10.23, cor: '#020103', tamanho: 3.16 };
const b6 = { id: 'b6', papel: 'ornamento', x: 61.2, y: 33.6, l: 2.7, a: 2.2 };

// 70ede3c4, slide 3: o pedido tirou as aspas lidas do original (b6) e pôs um ícone de aspas;
// o redesenho não recebeu o ícone e a tela (que desenha pelas camadas) nunca o mostrou
const aspas: PlanGraphic = {
  tipo: 'icone', x: 88, y: 33.6, l: 3, a: 2.4, cor: '#a6a3a7', cheio: true, espessura: 0.08, tracejado: 'solido',
  d: 'M 3 3 H 11 V 12 L 6 21 H 1 L 5 12 H 3 Z M 15 3 H 23 V 12 L 18 21 H 13 L 17 12 H 15 Z',
};

Deno.test('edição: a abertura põe o pedido acima do original; a geração segue como antes', () => {
  const edicao = camadasSystem({ edicao: true });
  assert(edicao.startsWith('EDIÇÃO DE UM SLIDE PRONTO'));
  assert(edicao.includes('MESMO QUANDO contrariam o original'));
  assert(edicao.includes('Nunca devolva ao jeito do original algo que o pedido mudou'));
  assert(!edicao.includes('Recrie o DESENHO do original em HTML'));
  const geracao = camadasSystem();
  assert(!geracao.includes('EDIÇÃO DE UM SLIDE PRONTO'));
  assert(geracao.includes('Recrie o DESENHO do original em HTML'));
});

Deno.test('70ede3c4 slide 3: aspas tiradas e ícone novo viram mudanças com o SVG pronto', () => {
  const antes = slide([b3, b5, b6]);
  const depois = slide([b3, b5], [aspas]);
  const m = mudancasDaPlanta(antes, depois, 1080, 1350);
  assert(m.some((l) => l.startsWith('sai o elemento b6 (ornamento)')), m.join('\n'));
  assert(m.some((l) => l.startsWith('entra o grafismo icone') && l.includes(aspas.d!)), m.join('\n'));
  assertEquals(grafismosNovos(antes, depois), [aspas]);
});

Deno.test('o ícone que o redesenho esqueceu entra por cima; o que ele desenhou não duplica', () => {
  const html = '<div data-slide style="position:relative;width:1080px;height:1350px"><div data-bloco="b3"></div></div>';
  const com = comGrafismosNovos(html, [aspas], 1080, 1350);
  assert(com.includes('<path d="M 3 3 H 11'), com);
  assert(com.endsWith('</div>'));
  // o SVG passa na validação das camadas (lista fechada de tags e atributos)
  const v = validarCamadas(com, ['b3'], []);
  assert(v.ok, v.erros.join(' | '));
  // já desenhado (com outros espaços): fica como está
  const jaTem = html.replace('</div></div>', `<svg><path d="${aspas.d!.replace(/ /g, '  ')}"/></svg></div></div>`);
  assertEquals(comGrafismosNovos(jaTem, [aspas], 1080, 1350), jaTem);
});

Deno.test('grafismos de linha, retângulo e elipse saem em SVG válido', () => {
  const linha: PlanGraphic = { tipo: 'linha', pontos: [{ x: 10, y: 10 }, { x: 40, y: 10 }], cor: '#ff0000', espessura: 0.5, tracejado: 'solido' };
  const caixa: PlanGraphic = { tipo: 'retangulo', x: 5, y: 5, l: 30, a: 10, cor: '#00ff00', espessura: 0.3, tracejado: 'solido', raio: 2, preenchimento: '#112233' };
  const elipse: PlanGraphic = { tipo: 'elipse', x: 25.8, y: 28, l: 48, a: 22.5, cor: '#1e3932', espessura: 1.2, tracejado: 'solido' };
  for (const g of [linha, caixa, elipse]) {
    const svg = grafismoSvg(g, 1080, 1350);
    assert(svg.startsWith('<svg'), g.tipo);
    const v = validarCamadas(`<div data-slide>${svg}</div>`, [], []);
    assert(v.ok, `${g.tipo}: ${v.erros.join(' | ')}`);
  }
  // caminho de ícone com algo além de comandos e números não sai
  assertEquals(grafismoSvg({ ...aspas, d: 'M0 0" onload="x' }, 1080, 1350), '');
});

// e41714dc, slide 2: o pedido levou a foto (b12) para o slide inteiro; o redesenho voltou
// às quatro fotos pequenas nos lugares do original
Deno.test('e41714dc slide 2: a foto que vai para o slide inteiro vira mudança em px', () => {
  const foto = { id: 'b12', papel: 'foto', x: 18, y: 2, l: 64, a: 24 };
  const antes = slide([foto, b3]);
  const depois = slide([{ ...foto, x: 0, y: 0, l: 100, a: 100 }, b3]);
  const m = mudancasDaPlanta(antes, depois, 1080, 1350);
  assert(m.some((l) => l.startsWith('a foto (data-img="foto") vai para left 0px, top 0px, 1080×1350px')), m.join('\n'));
  const planta = plantaParaCamadas(depois, 1080, 1350);
  assert(planta.includes('b12 · foto (data-img="foto"): left 0px, top 0px, 1080×1350px'), planta);
  assert(planta.includes('b3 · texto (data-bloco="b3")'), planta);
});

Deno.test('cor e tamanho da letra pedidos entram nas mudanças', () => {
  const antes = slide([b3]);
  const depois = slide([{ ...b3, cor: '#ff3300', tamanho: 7 }]);
  const m = mudancasDaPlanta(antes, depois, 1080, 1350);
  assert(m.includes('o texto b3 com a cor #ff3300'), m.join('\n'));
  assert(m.some((l) => l.startsWith('o texto b3 com letra de 76px')), m.join('\n'));
});

Deno.test('o pedido do redesenho leva o pedido, as mudanças e a planta nova', () => {
  const u = camadasUser({
    largura: 1080,
    altura: 1350,
    textos: [],
    imagens: [],
    htmlAtual: '<div data-slide></div>',
    pedido: 'foto de fundo ocupando todo o slide',
    mudancas: ['a foto (data-img="foto") vai para left 0px, top 0px, 1080×1350px'],
    plantaNova: '- b1 · foto (data-img="foto"): left 0px, top 0px, 1080×1350px',
  });
  assert(u.includes('PEDIDO DA PESSOA'));
  assert(u.includes('foto de fundo ocupando todo o slide'));
  assert(u.includes('MUDANÇAS DA PLANTA'));
  assert(u.includes('PLANTA NOVA'));
  assert(u.includes('mesmo onde ele contraria o original'));
});

// f06e6c30, slide 3: a planta já tinha a foto no slide inteiro, as camadas a mostravam só
// na metade de baixo, e o pedido "foto de fundo ocupando todo o slide" mudou só o brief
// da foto: sem redesenho, a tela seguiu com a foto na metade de baixo
Deno.test('f06e6c30 slide 3: foto pedida num slide com camadas pede o redesenho com o pedido', () => {
  const adapted = { camadas: { '2': { html: '<div data-slide></div>' } } };
  const antes = slide([{ id: 'b1', papel: 'foto', x: 0, y: 0, l: 100, a: 100 }, b3], undefined, { image_brief: 'fone num café' });
  const depois = { ...antes, image_brief: 'fone sobre uma rocha, foto de fundo ocupando todo o slide' } as TweetCardSlide;
  assertEquals(mudouODesenho(adapted, 2, antes, depois), false);
  assertEquals(edicaoRedesenha(adapted, 2, antes, depois), true);
  // sem camadas, nada a redesenhar
  assertEquals(edicaoRedesenha({}, 2, antes, depois), false);
  // só o texto: a tela põe o texto novo no mesmo lugar, sem redesenho
  const soTexto = { ...antes, blocks: { ...antes.blocks, b3: 'Outro título.' } } as TweetCardSlide;
  assertEquals(edicaoRedesenha(adapted, 2, antes, soTexto), false);
});

// e41714dc slide 2, 20:20 de 23/11 (print do Samuel: "pq dividiu em 4? eu não pedi isso"):
// a planta tem UMA foto no slide inteiro; o redesenho pôs ela no fundo e mais quatro
// cópias pequenas nos quadros do modelo
const FOTO_EM_5 = '<div data-slide style="position:relative;width:1080px;height:1350px;background:#016243;">' +
  '<img data-img="foto" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0.24;z-index:0;">' +
  '<img data-img="foto" style="position:absolute;left:824px;top:60px;width:190px;height:270px;z-index:2;">' +
  '<img data-img="foto" style="position:absolute;left:315px;top:80px;width:180px;height:250px;z-index:2;">' +
  '<img data-img="foto" style="position:absolute;left:65px;top:1025px;width:165px;height:260px;z-index:2;">' +
  '<img data-img="foto" style="position:absolute;left:590px;top:985px;width:175px;height:300px;z-index:2;">' +
  '<div data-bloco="b5" style="position:absolute;left:290px;top:427px;"></div></div>';

Deno.test('e41714dc slide 2: na edição a foto fica uma vez, na caixa da planta', () => {
  const s2 = slide([{ id: 'b12', papel: 'foto', x: 0, y: 0, l: 100, a: 100 }, b3]);
  const html = fotoUmaVez(FOTO_EM_5, s2, 1080, 1350);
  assertEquals([...html.matchAll(/data-img="foto"/g)].length, 1);
  assert(html.includes('inset:0'), html);
  // foto pequena na planta: fica a cópia mais perto da caixa dela
  const pequena = slide([{ id: 'b12', papel: 'foto', x: 54.6, y: 73, l: 16.2, a: 22.2 }, b3]);
  const so = fotoUmaVez(FOTO_EM_5, pequena, 1080, 1350);
  assertEquals([...so.matchAll(/data-img="foto"/g)].length, 1);
  assert(so.includes('left:590px'), so);
  // sem foto na planta, nada muda
  assertEquals(fotoUmaVez(FOTO_EM_5, slide([b3]), 1080, 1350), FOTO_EM_5);
});

Deno.test('as fotos excluídas à mão saem do desenho que a IA vê, com os nomes da tela', () => {
  // desenho antigo: as quatro fotinhas, nenhuma cobrindo o slide; a pessoa excluiu as quatro
  const antigo = FOTO_EM_5.replace(/<img data-img="foto" style="position:absolute;inset:0[^>]*>/, '');
  const r = semImagensExcluidas(antigo, ['img:foto', 'img:foto-2', 'img:foto-3', 'img:foto-4', 'g:1'], null);
  assertEquals(r.tiradas, 4);
  assertEquals([...r.html.matchAll(/data-img="foto"/g)].length, 0);
  // só a segunda excluída
  const uma = semImagensExcluidas(antigo, ['img:foto-2'], null);
  assertEquals(uma.tiradas, 1);
  assert(!uma.html.includes('left:315px') && uma.html.includes('left:824px'));
  // a foto que é o fundo fica de fora da contagem (como na tela)
  assertEquals(semImagensExcluidas(FOTO_EM_5, ['img:foto'], 'foto').tiradas, 0);
});

Deno.test('depois do redesenho, o ajuste à mão de imagem e grafismo sai; o de texto fica', () => {
  const manual = {
    blocos: { b5: { dx: 0, dy: -0.93 }, 'g:0': { dx: 0.28, dy: -1.21 }, 'img:foto': { dx: 1, dy: 1 } },
    ocultos: ['img:foto', 'img:foto-2', 'g:3'],
    ordem: { b5: 2, 'g:0': 1, 'img:foto-2': 3 },
    tamanhos: { b5: { x: 1.467, y: 1.467 } },
    enquadros: { 'img:foto': { x: 50, y: 50, z: 1.2 } },
  };
  assertEquals(ajusteSemImagens(manual), {
    blocos: { b5: { dx: 0, dy: -0.93 } },
    ordem: { b5: 2 },
    tamanhos: { b5: { x: 1.467, y: 1.467 } },
  });
  assertEquals(ajusteSemImagens({ ocultos: ['img:foto'] }), null);
});

Deno.test('e41714dc: o grafismo que já existe não vai em SVG para a IA (a elipse voltava por cima do título)', () => {
  const elipse: PlanGraphic = { tipo: 'elipse', x: 25.8, y: 28, l: 48, a: 22.5, cor: '#1e3932', espessura: 1.2, tracejado: 'solido' };
  const s2 = slide([b3], [elipse]);
  const planta = plantaParaCamadas(s2, 1080, 1350);
  assert(!planta.includes('<svg'), planta);
  assert(planta.includes('ficam onde estão'), planta);
  assertEquals(mudancasDaPlanta(s2, s2, 1080, 1350), []);
});

Deno.test('fotoUmaVez lê aspas simples; inset:0 só quando é zero mesmo', () => {
  const s2 = slide([{ id: 'b12', papel: 'foto', x: 0, y: 0, l: 100, a: 100 }, b3]);
  const html = "<div data-slide><img data-img='foto' style='position:absolute;inset:0;'><img data-img='foto' style='position:absolute;left:10px;top:10px;width:50px;height:50px'></div>";
  const r = fotoUmaVez(html, s2, 1080, 1350);
  assertEquals([...r.matchAll(/data-img='foto'/g)].length, 1);
  assert(r.includes('inset:0'), r);
});

Deno.test('grafismo mudado: o de antes sai do desenho e o novo entra', () => {
  const velho: PlanGraphic = { tipo: 'elipse', x: 25.8, y: 28, l: 48, a: 22.5, cor: '#1e3932', espessura: 1.2, tracejado: 'solido' };
  const m = mudancasDaPlanta(slide([b3], [velho]), slide([b3], [{ ...velho, cor: '#ff0000' }]), 1080, 1350);
  assert(m.some((l) => l.startsWith('sai o grafismo elipse de antes')), m.join('\n'));
  assert(m.some((l) => l.startsWith('entra o grafismo elipse')), m.join('\n'));
});

Deno.test('Desfazer: o slide guardado leva o desenho daquele momento e devolve sem o campo', async () => {
  const { comDesenhoGuardado, semDesenhoGuardado, CAMADAS_ANTES } = await import('../../functions/_shared/editar-slide.ts');
  const unidade = { index: 2, text: 'x', ajustes: { manual: { ocultos: ['img:foto'] } } } as never;
  const desenho = { versao: 1, html: '<div data-slide></div>' };
  const guardado = comDesenhoGuardado(unidade, { camadas: { '2': desenho } }, 2);
  assertEquals((guardado as Record<string, unknown>)[CAMADAS_ANTES], desenho);
  const volta = semDesenhoGuardado(guardado);
  assertEquals(volta.desenho, desenho);
  assertEquals(volta.unidade, unidade);
  // slide sem desenho: nada muda, e o Desfazer segue como antes
  assertEquals(comDesenhoGuardado(unidade, { camadas: {} }, 2), unidade);
  assertEquals(semDesenhoGuardado(unidade).desenho, null);
});

Deno.test('Desfazer: só o nível de cima da pilha guarda o desenho', async () => {
  const { comDesenhoGuardado, semDesenhosAntigos, empilhar, CAMADAS_ANTES } = await import('../../functions/_shared/editar-slide.ts');
  const d = (n: number) => ({ versao: 1, html: `<div data-slide>${n}</div>` });
  let pilha = {} as Record<string, never[]>;
  for (const n of [1, 2, 3]) {
    pilha = empilhar(semDesenhosAntigos(pilha, 0), 0, comDesenhoGuardado({ index: 0, text: String(n) } as never, { camadas: { '0': d(n) } }, 0)) as never;
  }
  const niveis = pilha['0'] as Record<string, unknown>[];
  assertEquals(niveis.length, 3);
  assertEquals(niveis.map((v) => CAMADAS_ANTES in v), [false, false, true]);
  assertEquals(niveis[2][CAMADAS_ANTES], d(3));
});

Deno.test('grafismo novo sai do tamanho dele (a tela só deixa mover à mão o que não cobre o slide)', () => {
  const svg = grafismoSvg(aspas, 1080, 1350);
  // 88% × 1080 = 950,4 px; 33,6% × 1350 = 453,6 px; 3% × 1080 = 32,4 px de largura
  assert(svg.includes('left:950.4px;top:453.6px;width:32.4px;height:32.4px'), svg);
  assert(svg.includes('viewBox="0 0 24 24"'), svg);
  const linha = grafismoSvg({ tipo: 'linha', pontos: [{ x: 10, y: 10 }, { x: 40, y: 10 }], cor: '#ff0000', espessura: 0.5, tracejado: 'solido' }, 1080, 1350);
  const w = Number(/width:([\d.]+)px/.exec(linha)![1]);
  assert(w > 300 && w < 400, linha);
});

Deno.test('ajuste que se perde sem a prévia: só o de imagem ou grafismo conta (texto e fundo ficam)', async () => {
  const { ajusteDeImagemOuGrafismo } = await import('../../functions/_shared/slide-camadas.ts');
  assertEquals(ajusteDeImagemOuGrafismo({ blocos: { b5: { dx: 1, dy: 1 } }, ocultos: ['b6'] }), false);
  assertEquals(ajusteDeImagemOuGrafismo({ blocos: { 'img:foto': { dx: 1, dy: 1 } } }), true);
  assertEquals(ajusteDeImagemOuGrafismo({ ocultos: ['g:2'] }), true);
  assertEquals(ajusteDeImagemOuGrafismo({ fundo: { x: 50, y: 50, z: 1.2, de: 'p.jpg' } }), false);
  assertEquals(ajusteDeImagemOuGrafismo(null), false);
});
