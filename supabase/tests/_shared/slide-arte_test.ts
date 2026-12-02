import { assert, assertEquals, assertFalse, assertStringIncludes } from 'jsr:@std/assert@1';

import {
  ALTURA_DA_ARTE, ARTE_VEZES_MAX, arteAFazer, arteCabe, arteDoRegistro, arteEmCurso, arteValeParaOSlide, assinaturaDaArte, caixasDosTextos, camadasDaArte,
  caixasDaReservaDaArte, gruposDeIrmaos, textosDaAssinatura, comDesfazerNaImagem, comDesfechoDaArte, comDesfechoDosElementos, comImagemGuardada, comImagemReservada, comLeituraDaImagem, ehRecorteDaArte, ELEMENTOS_MAX, elementosAFazer, idDoElemento,
  ENTRELINHA_PADRAO, LARGURA_DA_ARTE, LETRA_MIN, letraQueCabe, lerCaixasLidas, lerElementosLidos, letreiroLimpo, lugaresDaArte, ondeEsta,
  pedidoDeTirarTextos, pedidoDoFundoLimpo, semImagemGuardada, semSobreposicao, sobraNoFundo,
  type ArteDoSlide, type ImagemComArte,
} from '../../functions/_shared/slide-arte.ts';
import { validarCamadas } from '../../functions/_shared/slide-camadas.ts';
import { assinaturaDoInteiro, comDesfazer, comImagemNova, inteiroValeParaOSlide, type SlideDaPlanta } from '../../functions/_shared/slide-inteiro.ts';

function slide(blocks: Record<string, string> = { b1: 'O título **forte**', b2: 'O corpo [[em cor]]' }): SlideDaPlanta {
  return {
    blocks,
    reference: {
      plan: {
        papel: 'capa',
        fundo: '#101010',
        blocos: [
          { id: 'f1', papel: 'foto', x: 0, y: 0, l: 100, a: 50 },
          { id: 'b1', papel: 'manchete', x: 10, y: 55, l: 80, a: 15, tamanho: 9, peso: 800, cor: '#ffffff', alinhamento: 'centro', caixa_alta: true },
          { id: 'b2', papel: 'texto', x: 10, y: 75, l: 80, a: 10, tamanho: 3.5, cor: '#cccccc', destaque: '#ff5500', entrelinha: 1.3, espacamento: 0.02 },
        ],
      },
      fontes: { titulo: 'Bebas Neue', texto: 'Inter' },
      usar_marca: false,
    },
  };
}

/** A caixa e a letra de um lugar no HTML das camadas (px do desenho). */
function caixaDe(html: string, id: string) {
  const estilo = new RegExp(`data-bloco="${id}"[^>]*style="([^"]*)"`).exec(html)?.[1] ?? '';
  const v = (prop: string) => Number(new RegExp(`(?:^|;)${prop}:(-?[\\d.]+)`).exec(estilo)?.[1]);
  return { left: v('left'), top: v('top'), width: v('width'), height: v('height'), letra: v('font-size'), entrelinha: v('line-height') };
}
const letraDe = (html: string, id: string) => caixaDe(html, id).letra;

function imagem(s: SlideDaPlanta, arte?: Partial<ArteDoSlide>): ImagemComArte {
  return {
    path: `peca/inteiro-0-${Math.random()}.png`,
    assinatura: assinaturaDoInteiro(s),
    largura: 1024,
    altura: 1280,
    provider: 'lovable-gateway',
    model: 'google/gemini-3-pro-image-preview',
    tentativas: 1,
    origem: 'original',
    conferencia: { copia: 'ok', texto: 'ok' },
    gerado_em: '2026-11-24T10:00:00.000Z',
    ...(arte
      ? { arte: { path: 'peca/arte-0-1.png', largura: 1024, altura: 1280, assinatura: assinaturaDaArte(s), imagens: 1, gerado_em: '2026-11-24T10:01:00.000Z', ...arte } }
      : {}),
  };
}

Deno.test('pedidoDeTirarTextos: prosa corrida, sem aspas nem palavra do slide, a arte intacta', () => {
  const p = pedidoDeTirarTextos();
  assertFalse(/["“”]/.test(p), 'sem aspas');
  assertFalse(p.includes('\n'), 'sem cabeçalho nem linha solta');
  assertFalse(/[A-ZÁÉÍÓÚ]{4,}/.test(p), 'sem caixa alta de cabeçalho');
  assertStringIncludes(p, 'sem os textos do slide');
  assertStringIncludes(p, 'fica o que está atrás');
  assertStringIncludes(p, 'o logotipo ou símbolo');
  assertFalse(p.includes('sobraram'));
  assertStringIncludes(pedidoDeTirarTextos({ reforco: true }), 'sobraram letras');
  assertStringIncludes(pedidoDeTirarTextos({ logo: 'marca' }), 'logotipo da marca, inteiro');
});

Deno.test('letreiroLimpo: reprova quando sobra texto do slide; cena e símbolo não contam', () => {
  assert(letreiroLimpo({ textos: [] }));
  assert(letreiroLimpo({ textos: ['•', '→', ' '] }));
  assertFalse(letreiroLimpo({ textos: ['O título'] }));
  assertFalse(letreiroLimpo({ textos: ['3/5'] }));
  assertFalse(letreiroLimpo(null));
  // a transcrição põe o texto da placa da foto em `cena`, que não entra aqui
  assert(letreiroLimpo({ textos: [], cena: ['SAÍDA'] } as { textos: string[] }));
});

Deno.test('camadasDaArte: um lugar por texto da planta, em px do 1080×1350, com a arte como fundo', () => {
  const s = slide();
  const c = camadasDaArte(s, { gerado_em: 'agora' });
  assertEquals([c.largura, c.altura], [LARGURA_DA_ARTE, ALTURA_DA_ARTE]);
  assertEquals(c.fontes, ['Bebas Neue', 'Inter']);
  assertEquals((c.html.match(/data-bloco="/g) ?? []).length, 2);
  assertStringIncludes(c.html, '<img data-img="fundo"');
  assertStringIncludes(c.html, 'width:100%;height:100%;object-fit:cover');
  // sem a leitura, a caixa da planta: b1 x 10% de 1080 = 108px, y 55% de 1350 = 742.5px, l 80% = 864px, a 15% = 202.5px
  assertStringIncludes(c.html, 'data-bloco="b1" data-caixa="1" style="position:absolute;left:108px;top:742.5px;width:864px;height:202.5px;');
  assertStringIncludes(c.html, "font-family:'Bebas Neue', sans-serif;font-size:");
  assertStringIncludes(c.html, 'text-align:center;color:#ffffff;text-transform:uppercase');
  assertStringIncludes(c.html, 'data-bloco="b2" data-caixa="1" data-destaque="#ff5500"');
  assertStringIncludes(c.html, "font-family:'Inter', sans-serif;font-size:");
  assertStringIncludes(c.html, 'line-height:1.3');
  // a letra da planta é o teto (9% = 97.2px), e o título em caixa alta precisa de 2 linhas na caixa
  assert(letraDe(c.html, 'b1') <= 97.2 && letraDe(c.html, 'b1') > 60, String(letraDe(c.html, 'b1')));
  assertStringIncludes(c.html, 'background:#101010');
  // os lugares ficam vazios (a tela põe o texto) e o desenho passa na mesma conferência da IA
  assertFalse(c.html.includes('O título'));
  // data-caixa é da tela (o saneador dela deixa todo data-*); o resto passa na conferência da IA
  const v = validarCamadas(c.html.replace(/ data-caixa="1"/g, ''), ['b1', 'b2'], ['fundo']);
  assert(v.ok, v.erros.join(' | '));
});

Deno.test('arteCabe: texto fora da planta (item de gráfico) só cabe com a caixa lida na imagem', () => {
  assert(arteCabe(slide()));
  assertFalse(arteCabe(slide({ b1: 'Título', 'grafico-1-rotulo': 'Vendas' })));
  assert(arteCabe(slide({ b1: 'Título', 'grafico-1-rotulo': 'Vendas' }), { 'grafico-1-rotulo': { x: 10, y: 80, l: 30, a: 4, linhas: 1 } }));
  // bloco vazio não conta
  assert(arteCabe(slide({ b1: 'Título', b2: '' })));
  assertFalse(arteCabe(null));
});

Deno.test('arteValeParaOSlide: vale com o texto mudado depois; foto ou logotipo trocados derrubam', () => {
  const s = slide();
  const registro = comImagemNova(undefined, imagem(s, {}));
  assert(arteValeParaOSlide(registro, s));
  assert(inteiroValeParaOSlide(registro, s));
  // texto escrito à mão: a imagem inteira fica velha, a arte segue valendo
  const editado = slide({ b1: 'Outro título', b2: 'Outro corpo' });
  assertFalse(inteiroValeParaOSlide(registro, editado));
  assert(arteValeParaOSlide(registro, editado));
  // logotipo da marca pedido depois: a arte não vale mais
  const comMarca = { ...s, reference: { ...s.reference!, usar_marca: true } };
  assertFalse(arteValeParaOSlide(registro, comMarca));
  // peça antiga, sem arte: a imagem inteira como antes
  const antigo = comImagemNova(undefined, imagem(s));
  assertFalse(arteValeParaOSlide(antigo, s));
  assert(inteiroValeParaOSlide(antigo, s));
  assertEquals(arteDoRegistro(antigo), null);
});

Deno.test('desfazer: a imagem de antes volta com a arte dela', () => {
  const antes = slide();
  const depois = slide({ b1: 'Título novo', b2: 'O corpo' });
  const primeira = imagem(antes, { path: 'peca/arte-0-antes.png' });
  const segunda = imagem(depois, { path: 'peca/arte-0-depois.png' });
  const registro = comImagemNova(comImagemNova(undefined, primeira), segunda);
  assertEquals(arteDoRegistro(registro)?.path, 'peca/arte-0-depois.png');
  const desfeito = comDesfazer(registro, assinaturaDoInteiro(antes));
  assert(desfeito);
  assertEquals(arteDoRegistro(desfeito)?.path, 'peca/arte-0-antes.png');
  assert(arteValeParaOSlide(desfeito, antes));
});

Deno.test('comDesfechoDaArte: a arte (ou o estado e o porquê) entra só na imagem de quando foi pedida', () => {
  const s = slide();
  const primeira = comLeituraDaImagem(imagem(s), s, [{ texto: 'O título forte', x: 10, y: 50, l: 80, a: 15, linhas: 2 }]);
  assertEquals(primeira.arte_estado, 'pendente');
  assertEquals(primeira.textos, { b1: { x: 10, y: 50, l: 80, a: 15, linhas: 2 } });
  const registro = comImagemNova(undefined, primeira);
  assert(arteAFazer(registro, s));
  const arte: ArteDoSlide = { path: 'peca/arte-0-9.png', largura: 1024, altura: 1280, assinatura: assinaturaDaArte(s), imagens: 1, gerado_em: 'agora' };
  const com = comDesfechoDaArte(registro, primeira.path, { arte });
  assert(com);
  assertEquals(arteDoRegistro(com)?.path, 'peca/arte-0-9.png');
  // as caixas lidas da imagem valem para a arte que não as trouxe
  assertEquals(arteDoRegistro(com)?.textos, { b1: { x: 10, y: 50, l: 80, a: 15, linhas: 2 } });
  assertEquals((com.atual as ImagemComArte).arte_estado, 'feita');
  assertEquals((com.atual as ImagemComArte).arte_vezes, 1);
  assert(arteValeParaOSlide(com, s));
  assertFalse(arteAFazer(com, s));
  // sem tempo: o estado e o porquê, e a cadeia refaz até ARTE_VEZES_MAX vezes
  let semTempo: unknown = registro;
  for (let k = 1; k <= ARTE_VEZES_MAX; k++) {
    semTempo = comDesfechoDaArte(semTempo, primeira.path, { estado: 'sem_tempo', detalhe: 'processo com 300 s' });
    const atual = (semTempo as { atual: ImagemComArte }).atual;
    assertEquals([atual.arte_estado, atual.arte_detalhe, atual.arte_vezes], ['sem_tempo', 'processo com 300 s', k]);
    assertEquals(arteAFazer(semTempo, s), k < ARTE_VEZES_MAX);
  }
  // falhou depois de gastar o teto de imagens da arte: não volta (o custo visto antes do Gerar);
  // cada imagem é reservada antes de gerar (comImagemReservada)
  const reservada = (r: unknown) => comImagemReservada(r, primeira.path, 'arte', { primeira: true });
  const umaFalha = comDesfechoDaArte(reservada(registro), primeira.path, { estado: 'falhou', detalhe: 'gerador', gastas: 1 });
  assert(arteAFazer(umaFalha, s));
  assertFalse(arteAFazer(comDesfechoDaArte(reservada(umaFalha), primeira.path, { estado: 'falhou', detalhe: 'gerador', gastas: 1 }), s));
  // texto que sobrou ou fora da planta não volta
  assertFalse(arteAFazer(comDesfechoDaArte(registro, primeira.path, { estado: 'texto_sobrou', detalhe: 'x' }), s));
  // imagem antiga (sem arte_estado) nunca ganha arte sozinha
  assertFalse(arteAFazer(comImagemNova(undefined, imagem(s)), s));
  // outra imagem entrou no meio (edição, desfazer): o desfecho fica de fora
  assertEquals(comDesfechoDaArte(registro, 'peca/outra.png', { arte }), null);
  assertEquals(comDesfechoDaArte({ ...registro, metodo: 'camadas' }, primeira.path, { arte }), null);
  assertEquals(comDesfechoDaArte(null, primeira.path, { arte }), null);
});

Deno.test('camadasDaArte: item de gráfico vira bloco de texto na caixa lida', () => {
  const s = slide({ b1: 'Título', 'grafico-1-rotulo': 'Vendas' });
  const textos = { 'grafico-1-rotulo': { x: 10, y: 80, l: 30, a: 4, linhas: 1, cor: '#00ff00' } };
  const c = camadasDaArte(s, { gerado_em: 'agora', textos });
  assertStringIncludes(c.html, 'data-bloco="grafico-1-rotulo" data-caixa="1"');
  assertEquals(caixaDe(c.html, 'grafico-1-rotulo').left, 108);
  assertStringIncludes(c.html, 'color:#00ff00');
});

Deno.test('letraQueCabe: a letra que põe o texto na caixa com as linhas da imagem', () => {
  // caixa de 2 linhas: o teto é altura ÷ (2 × entrelinha)
  const curto = letraQueCabe({ texto: 'Oi mundo', largura: 800, altura: 200, linhas: 2 });
  assertEquals(curto.tamanho, Math.round((200 / (2 * ENTRELINHA_PADRAO)) * 10) / 10);
  assertEquals(curto.quebras, ['Oi mundo']);
  // texto longo: mais linhas e letra menor, mas a pilha nunca passa da altura nem a linha da largura
  const longo = 'A resposta imediata em três pontos de contato destrava a tração de novos negócios.';
  const r = letraQueCabe({ texto: longo, largura: 600, altura: 150, linhas: 2 });
  assert(r.tamanho < curto.tamanho);
  assert(r.quebras.length * ENTRELINHA_PADRAO * r.tamanho <= 150.5, JSON.stringify(r));
  for (const l of r.quebras) assert(l.length * 0.54 * 1.05 * r.tamanho <= 600.5, l);
  assertEquals(r.quebras.join(' '), longo);
  // sem as linhas da imagem, a maior letra que cabe; com o teto da planta, não passa dele
  assert(letraQueCabe({ texto: 'Oi', largura: 800, altura: 300 }).tamanho > 200);
  assertEquals(letraQueCabe({ texto: 'Oi', largura: 800, altura: 300, maximo: 40 }).tamanho, 40);
  // caixa minúscula: o piso
  assertEquals(letraQueCabe({ texto: longo, largura: 50, altura: 10 }).tamanho, LETRA_MIN);
});

Deno.test('semSobreposicao: nenhuma caixa de texto por cima de outra', () => {
  const caixas = [
    { left: 100, top: 100, width: 800, height: 300 },
    { left: 100, top: 250, width: 800, height: 100 },
    { left: 0, top: 900, width: 500, height: 100 },
    { left: 300, top: 905, width: 500, height: 100 },
  ];
  semSobreposicao(caixas);
  for (let i = 0; i < caixas.length; i++) {
    for (let j = i + 1; j < caixas.length; j++) {
      const [a, b] = [caixas[i], caixas[j]];
      const larg = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
      const alt = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
      assert(larg <= 0 || alt <= 0, `${i} e ${j}`);
    }
  }
  // a de cima termina antes da de baixo; a da esquerda antes da da direita
  assertEquals(caixas[0].height, 250 - 6 - 100);
  assertEquals(caixas[2].width, 300 - 6);
});

Deno.test('lerCaixasLidas: só as caixas no formato, cortadas no slide', () => {
  const lidas = lerCaixasLidas({
    caixas: [
      { texto: 'Título', x: 10, y: 20, l: 80, a: 12, linhas: 2, alinhamento: 'centro', cor: '#ffffff' },
      { texto: 'Fora', x: 90, y: 95, l: 30, a: 10, linhas: 1.4, alinhamento: 'meio', cor: 'branco' },
      { texto: '', x: 0, y: 0, l: 10, a: 10, linhas: 1, alinhamento: 'esquerda', cor: '' },
      { texto: 'Sem número', x: 'a', y: 0, l: 10, a: 10 },
      'lixo',
    ],
  });
  assertEquals(lidas, [
    { texto: 'Título', x: 10, y: 20, l: 80, a: 12, linhas: 2, alinhamento: 'centro', cor: '#ffffff' },
    { texto: 'Fora', x: 90, y: 95, l: 10, a: 5, linhas: 1 },
  ]);
  assertEquals(lerCaixasLidas({ caixas: 'x' }), []);
  assertEquals(lerCaixasLidas(null), []);
});

Deno.test('caixasDosTextos: cada texto com a caixa lida do mesmo texto (acento, caixa e marcas não contam)', () => {
  const lidas = [
    { texto: 'O CORPO EM COR', x: 10, y: 70, l: 80, a: 8, linhas: 1 },
    { texto: 'O título forte', x: 10, y: 50, l: 80, a: 15, linhas: 2, cor: '#ffffff' },
    { texto: 'algo que não é do slide', x: 0, y: 0, l: 20, a: 5, linhas: 1 },
  ];
  const r = caixasDosTextos([{ id: 'b1', texto: 'O título **forte**' }, { id: 'b2', texto: 'O corpo [[em cor]]' }, { id: 'b3', texto: 'Rodapé' }], lidas);
  assertEquals(r.b1, { x: 10, y: 50, l: 80, a: 15, linhas: 2, cor: '#ffffff' });
  assertEquals(r.b2, { x: 10, y: 70, l: 80, a: 8, linhas: 1 });
  assertEquals(r.b3, undefined);
  // uma caixa serve a um texto só
  const dois = caixasDosTextos([{ id: 'a', texto: 'Mesmo texto' }, { id: 'b', texto: 'Mesmo texto' }], [lidas[0], { ...lidas[0], texto: 'Mesmo texto' }]);
  assertEquals(Object.keys(dois).length, 1);
});

Deno.test('camadasDaArte: com a leitura, cada texto cai na caixa da imagem; sem ela, na planta, sem sobrepor', () => {
  const longo = 'A resposta imediata em três pontos de contato destrava a tração de novos negócios.';
  const s = slide({ b1: 'O título **forte**', b2: longo });
  // a planta do original põe o subtítulo colado no título (o caso do Lote 60)
  s.reference!.plan.blocos[2] = { ...s.reference!.plan.blocos[2], y: 62, a: 8 };
  const textos = { b1: { x: 12, y: 30, l: 70, a: 14, linhas: 2, alinhamento: 'esquerda' as const, cor: '#fafafa' } };
  const c = camadasDaArte(s, { gerado_em: 'agora', textos });
  const b1 = caixaDe(c.html, 'b1');
  const b2 = caixaDe(c.html, 'b2');
  // b1 na caixa da imagem: x 12% = 129.6px, largura 70% = 756px com 4% de folga, a cor lida
  assertEquals(b1.left, 129.6);
  assertEquals(b1.width, 786.2);
  assertStringIncludes(c.html, 'color:#fafafa');
  // em caixas de linha: a caixa da camada cobre a caixa lida (14% de 1350 = 189px)
  assert(b1.height >= 189 && b1.top <= 405, JSON.stringify(b1));
  // b2 na planta, com a letra que cabe na altura da caixa
  assertEquals(b2.top, 837);
  for (const b of [b1, b2]) {
    const linhas = Math.ceil(b.height / (b.letra * b.entrelinha) + 0.01);
    assert(linhas >= 1 && b.letra >= LETRA_MIN, JSON.stringify(b));
  }
  // nenhum texto por cima do outro
  const larg = Math.min(b1.left + b1.width, b2.left + b2.width) - Math.max(b1.left, b2.left);
  const alt = Math.min(b1.top + b1.height, b2.top + b2.height) - Math.max(b1.top, b2.top);
  assert(larg <= 0 || alt <= 0);
});

Deno.test('arteDoRegistro: as caixas lidas voltam com a arte; arte antiga, sem elas', () => {
  const s = slide();
  const textos = { b1: { x: 10, y: 50, l: 80, a: 15, linhas: 2 }, 'x y': { x: 1, y: 1, l: 5, a: 5, linhas: 1 } };
  const registro = comImagemNova(undefined, imagem(s, { textos } as Partial<ArteDoSlide>));
  assertEquals(arteDoRegistro(registro)?.textos, { b1: { x: 10, y: 50, l: 80, a: 15, linhas: 2 } });
  assertEquals(arteDoRegistro(comImagemNova(undefined, imagem(s, {})))?.textos, undefined);
});

// ── Os elementos da arte em camadas (Lote 62) ─────────────────────────────────

const el = (tipo: string, x: number, y: number, l: number, a: number, extra: Record<string, unknown> = {}) =>
  ({ tipo, x, y, l, a, por_cima_do_texto: false, ...extra });

Deno.test('lerElementosLidos: só no formato, cortados no slide, sem textura nem fundo, o de dentro vai com o maior', () => {
  const lidos = lerElementosLidos({
    elementos: [
      el('icone', 70, 5, 10, 8),
      el('cartao', 10, 40, 80, 40),
      // dentro do cartão: anda com ele (separado, deixaria uma cópia no recorte do cartão)
      el('icone', 15, 45, 8, 6),
      // metade para fora do cartão: camada própria
      el('seta', 85, 50, 12, 6),
      el('foto', 90, 90, 30, 30), // cortada no slide: 10 × 10
      el('forma', 0, 0, 100, 100), // o fundo
      el('icone', 50, 2, 1, 1), // textura
      el('marca_da_nike', 5, 5, 10, 10), // tipo fora da lista
      el('icone', Number.NaN, 5, 10, 10),
      { tipo: 'icone', x: '5', y: 5, l: 10, a: 10 },
      null,
      el('barra', 5, 90, 30, 4, { por_cima_do_texto: true }),
    ],
  });
  assertEquals(lidos.map((e) => e.tipo), ['cartao', 'barra', 'foto', 'icone', 'seta']);
  assertEquals(lidos[0], { tipo: 'cartao', x: 10, y: 40, l: 80, a: 40, frente: false });
  assertEquals(lidos.find((e) => e.tipo === 'foto'), { tipo: 'foto', x: 90, y: 90, l: 10, a: 10, frente: false });
  assert(lidos.find((e) => e.tipo === 'barra')?.frente);
  assertEquals(lerElementosLidos({ elementos: 'x' }), []);
  assertEquals(lerElementosLidos(null), []);
  // no máximo ELEMENTOS_MAX, os maiores
  const muitos = lerElementosLidos({ elementos: Array.from({ length: 30 }, (_v, k) => el('icone', (k % 6) * 16, Math.floor(k / 6) * 19, 10 + (k % 3), 10)) });
  assertEquals(muitos.length, ELEMENTOS_MAX);
});

function arteComElementos(s: SlideDaPlanta) {
  const primeira = comLeituraDaImagem(imagem(s), s, []);
  const registro = comImagemNova(undefined, primeira);
  const arte: ArteDoSlide = { path: 'peca/arte-0-9.png', largura: 1024, altura: 1280, assinatura: assinaturaDaArte(s), imagens: 1, gerado_em: 'agora' };
  const elementos = lerElementosLidos({ elementos: [el('cartao', 10, 40, 80, 30), el('icone', 70, 5, 10, 8)] });
  return { primeira, registro, arte, elementos };
}

Deno.test('comDesfechoDaArte e comDesfechoDosElementos: os elementos ficam pendentes, o fundo limpo os põe em camadas', () => {
  const s = slide();
  const { primeira, registro, arte, elementos } = arteComElementos(s);
  const comArte = comDesfechoDaArte(registro, primeira.path, { arte, elementos });
  assert(comArte);
  const atual = comArte.atual as ImagemComArte;
  assertEquals(atual.elementos_estado, 'pendente');
  assertEquals(atual.elementos, elementos);
  // a arte gravada não guarda os elementos: só a imagem (atual.elementos)
  assertEquals((atual.arte as ArteDoSlide).elementos, undefined);
  // sem o fundo limpo, a arte não tem elementos em camadas
  assertEquals(arteDoRegistro(comArte)?.elementos, undefined);
  assert(elementosAFazer(comArte, s));
  assertFalse(arteAFazer(comArte, s));
  // nenhum elemento na arte: 'nenhum', nada a fazer
  const nenhum = comDesfechoDaArte(registro, primeira.path, { arte, elementos: [] });
  assertEquals((nenhum?.atual as ImagemComArte).elementos_estado, 'nenhum');
  assertFalse(elementosAFazer(nenhum, s));
  // o fundo limpo entra na arte e os elementos voltam com ela
  const reservado = comImagemReservada(comArte, primeira.path, 'elementos', { primeira: true, pathDaArte: arte.path });
  const feito = comDesfechoDosElementos(reservado, primeira.path, arte.path, { fundo_limpo: 'peca/fundo-0-9.png', gastas: 1 });
  assert(feito);
  assertEquals((feito.atual as ImagemComArte).elementos_estado, 'feitos');
  assertEquals((feito.atual as ImagemComArte).elementos_imagens, 1);
  assertEquals(arteDoRegistro(feito)?.fundo_limpo, 'peca/fundo-0-9.png');
  assertEquals(arteDoRegistro(feito)?.elementos, elementos);
  assertFalse(elementosAFazer(feito, s));
  // outra arte ou outra imagem no meio: o desfecho fica de fora
  assertEquals(comDesfechoDosElementos(comArte, primeira.path, 'peca/outra-arte.png', { fundo_limpo: 'peca/fundo-0-9.png' }), null);
  assertEquals(comDesfechoDosElementos(comArte, 'peca/outra.png', arte.path, { fundo_limpo: 'peca/fundo-0-9.png' }), null);
  assertEquals(comDesfechoDosElementos(nenhum, primeira.path, arte.path, { fundo_limpo: 'peca/fundo-0-9.png' }), null);
});

Deno.test('elementosAFazer: sem tempo volta até ARTE_VEZES_MAX; falhou depois de gastar a imagem do fundo não volta', () => {
  const s = slide();
  const { primeira, registro, arte, elementos } = arteComElementos(s);
  const comArte = comDesfechoDaArte(registro, primeira.path, { arte, elementos });
  let semTempo: unknown = comArte;
  for (let k = 1; k <= ARTE_VEZES_MAX; k++) {
    semTempo = comDesfechoDosElementos(semTempo, primeira.path, arte.path, { estado: 'sem_tempo', detalhe: 'processo com 300 s' });
    const atual = (semTempo as { atual: ImagemComArte }).atual;
    assertEquals([atual.elementos_estado, atual.elementos_detalhe, atual.elementos_vezes], ['sem_tempo', 'processo com 300 s', k]);
    // até ARTE_VEZES_MAX pela IA; depois, a reserva sem IA (24/11/2026)
    assert(elementosAFazer(semTempo, s));
    // sem o fundo limpo, o slide segue a arte com os textos em camadas
    assert(arteValeParaOSlide(semTempo, s));
    assertEquals(arteDoRegistro(semTempo)?.fundo_limpo, undefined);
  }
  const reservado = comImagemReservada(comArte, primeira.path, 'elementos', { primeira: true, pathDaArte: arte.path });
  const falhou = comDesfechoDosElementos(reservado, primeira.path, arte.path, { estado: 'falhou', detalhe: '2 de 2 elemento(s) ainda no fundo limpo', gastas: 1 });
  assertEquals((falhou?.atual as ImagemComArte).elementos_estado, 'falhou');
  // o teto do fundo limpo (1 imagem) já foi: a IA não gera outra, falta a reserva sem IA
  assert(elementosAFazer(falhou, s));
  const umaReserva = comDesfechoDosElementos(falhou, primeira.path, arte.path, { estado: 'falhou', detalhe: 'x', reserva: true });
  assertEquals((umaReserva?.atual as ImagemComArte).elementos_reserva_vezes, 1);
  assert(elementosAFazer(umaReserva, s));
  const duasReservas = comDesfechoDosElementos(umaReserva, primeira.path, arte.path, { estado: 'falhou', detalhe: 'x', reserva: true });
  assertFalse(elementosAFazer(duasReservas, s), 'a reserva sem IA também se esgotou');
  // falhou sem gastar (a cota acabou antes): volta
  assert(elementosAFazer(comDesfechoDosElementos(comArte, primeira.path, arte.path, { estado: 'falhou', detalhe: 'cota', gastas: 0 }), s));
  // foto ou logotipo trocados: a arte não vale, nada a fazer
  assertFalse(elementosAFazer(comArte, { ...s, reference: { ...s.reference!, usar_marca: true } }));
  // registro antigo (arte sem elementos lidos): nunca
  assertFalse(elementosAFazer(comDesfechoDaArte(registro, primeira.path, { arte }), s));
});

Deno.test('arteDoRegistro: fundo limpo só com caminho da pasta da peça e elementos no formato', () => {
  const s = slide();
  const { primeira, registro, arte, elementos } = arteComElementos(s);
  const comArte = comDesfechoDaArte(registro, primeira.path, { arte, elementos })!;
  const com = (fundo: string, lista: unknown = elementos) => ({
    ...comArte,
    atual: { ...comArte.atual, arte: { ...arte, fundo_limpo: fundo }, elementos: lista },
  });
  assertEquals(arteDoRegistro(com('peca/fundo-0-1.png'))?.elementos?.length, 2);
  for (const ruim of ['../segredo.png', 'peca/../x.png', '/peca/fundo.png', 'https://x.com/a.png', 'peca/.oculto', '']) {
    assertEquals(arteDoRegistro(com(ruim))?.fundo_limpo, undefined, ruim);
  }
  // elementos fora do formato saem; nenhum sobra: sem o fundo limpo
  assertEquals(arteDoRegistro(com('peca/fundo-0-1.png', [{ tipo: 'icone', x: 'a' }]))?.fundo_limpo, undefined);
  assertEquals(arteDoRegistro(com('peca/fundo-0-1.png', [el('icone', 5, 5, 10, 10), { tipo: 'x' }]))?.elementos?.length, 1);
});

Deno.test('sobraNoFundo: reprova texto e elemento tirado que ficou; o que não foi pedido para sair não reprova', () => {
  const tirados = lerElementosLidos({ elementos: [el('cartao', 10, 40, 80, 30), el('icone', 70, 5, 10, 8)] });
  assertEquals(sobraNoFundo({ textos: [] }, [], tirados), null);
  assertEquals(sobraNoFundo({ textos: ['Título'] }, [], tirados), 'o fundo limpo saiu com texto');
  assertEquals(sobraNoFundo(null, [], tirados), 'o fundo limpo saiu com texto');
  // o ícone continua quase no mesmo lugar
  assertEquals(sobraNoFundo({ textos: [] }, lerElementosLidos({ elementos: [el('icone', 71, 5, 9, 8)] }), tirados), '1 de 2 elemento(s) ainda no fundo limpo');
  // uma forma em outro lugar (não pedida): passa
  assertEquals(sobraNoFundo({ textos: [] }, lerElementosLidos({ elementos: [el('forma', 5, 85, 10, 8)] }), tirados), null);
});

Deno.test('pedidoDoFundoLimpo: prosa corrida, sem aspas, cada elemento pelo tipo e lugar, o resto fica', () => {
  const p = pedidoDoFundoLimpo(lerElementosLidos({ elementos: [el('cartao', 10, 40, 80, 30), el('icone', 5, 5, 10, 8), el('logo', 80, 88, 12, 6)] }));
  assertFalse(/["“”]/.test(p), 'sem aspas');
  assertFalse(p.includes('\n'), 'sem cabeçalho nem linha solta');
  assertFalse(/[A-ZÁÉÍÓÚ]{4,}/.test(p), 'sem caixa alta de cabeçalho');
  assertStringIncludes(p, 'o cartão grande no centro; o ícone no alto à esquerda; o logotipo embaixo à direita');
  assertStringIncludes(p, 'Todo o resto fica igual');
  assertStringIncludes(p, 'nenhuma letra e nenhum elemento novo');
  assertEquals(ondeEsta({ x: 40, y: 0, l: 20, a: 10 }), 'no alto ao centro');
  assertEquals(ondeEsta({ x: 0, y: 45, l: 10, a: 10 }), 'no meio à esquerda');
});

Deno.test('camadasDaArte: com o fundo limpo, cada elemento é uma camada de imagem recortada da arte, atrás dos textos', () => {
  const s = slide();
  const elementos = lerElementosLidos({
    elementos: [el('cartao', 10, 40, 80, 30), el('icone', 0, 0, 10, 8), el('barra', 20, 85, 60, 4, { por_cima_do_texto: true })],
  });
  // sem o fundo limpo: só os textos, como antes
  assertFalse(camadasDaArte(s, { gerado_em: 'agora', elementos }).html.includes('lugar-el'));
  const fundo = 'peca/fundo-0-1.png';
  const c = camadasDaArte(s, { gerado_em: 'agora', fundo_limpo: fundo, elementos });
  const ids = elementos.map((_e, k) => idDoElemento(fundo, k));
  assertEquals(Object.keys(lugaresDaArte({ path: 'peca/arte-0-1.png', fundo_limpo: fundo, elementos })), ids);
  assert(ids.every((id) => ehRecorteDaArte(`lugar-${id}`)));
  assertFalse(ehRecorteDaArte('lugar-f1'));
  // outro fundo limpo (o slide refeito): outros nomes, o ajuste à mão dos de antes não pula para estes
  assertFalse(idDoElemento('peca/fundo-0-2.png', 0) === ids[0]);
  // a ordem do desenho: fundo, os elementos (o maior primeiro), os textos
  const ordem = [...c.html.matchAll(/data-img="([^"]+)"|data-bloco="([^"]+)"/g)].map((m) => m[1] ?? m[2]);
  assertEquals(ordem, ['fundo', ...ids.map((id) => `lugar-${id}`), 'b1', 'b2']);
  // o cartão: moldura na caixa com a folga de 1,5% (x 8,5% de 1080 = 91.8px; y 38,5% de 1350 = 519.75px)
  assertStringIncludes(c.html, 'left:91.8px;top:519.8px;width:896.4px;height:445.5px;overflow:hidden;z-index:1;');
  // e a arte inteira deslocada dentro dela, no tamanho do fundo (o recorte)
  assertStringIncludes(c.html, `<img data-img="lugar-${ids[0]}" style="position:absolute;left:-91.8px;top:-519.8px;width:1080px;height:1350px;max-width:none;object-fit:cover">`);
  // a folga some aos poucos; o ícone encostado no canto não tem degradê do lado da borda
  assertStringIncludes(c.html, 'mask-image:linear-gradient(to right,transparent 0,#000 16.2px,#000 calc(100% - 16.2px),transparent 100%)');
  assertStringIncludes(c.html, 'left:0px;top:0px;width:124.2px;height:128.3px;overflow:hidden;z-index:1;-webkit-mask-image:linear-gradient(to right,transparent 0,#000 0px,');
  // a barra que cobria texto fica na frente dos textos (2 textos: camadas 2 e 3)
  assertStringIncludes(c.html, 'z-index:5;');
  // passa na mesma conferência do desenho da IA, com os nomes das imagens
  const v = validarCamadas(c.html.replace(/ data-caixa="1"/g, ''), ['b1', 'b2'], ['fundo', ...ids.map((id) => `lugar-${id}`)]);
  assert(v.ok, v.erros.join(' | '));
  // 12 elementos cabem no tamanho do desenho
  const doze = lerElementosLidos({ elementos: Array.from({ length: 12 }, (_v, k) => el('icone', (k % 4) * 24, Math.floor(k / 4) * 30, 10, 10)) });
  const grande = camadasDaArte(s, { gerado_em: 'agora', fundo_limpo: fundo, elementos: doze });
  assertEquals((grande.html.match(/data-img="lugar-/g) ?? []).length, 12);
  assert(validarCamadas(grande.html.replace(/ data-caixa="1"/g, ''), ['b1', 'b2'], ['fundo', ...doze.map((_e, k) => `lugar-${idDoElemento(fundo, k)}`)]).ok);
  // elemento fora do formato passado direto não entra (sem NaN no estilo)
  const torto = camadasDaArte(s, { gerado_em: 'agora', fundo_limpo: fundo, elementos: [{ tipo: 'icone', x: Number.NaN, y: 1, l: 5, a: 5, frente: false }] });
  assertFalse(torto.html.includes('NaN'));
  assertFalse(torto.html.includes('lugar-el'));
});

// ── R1 (revisão dos Lotes 60/61): o Desfazer volta a imagem de quando o slide foi empilhado ──

Deno.test('Desfazer depois de texto mudado à mão: a imagem guardada na pilha volta, não a da assinatura', () => {
  const t1 = slide({ b1: 'Título 1', b2: 'Corpo' });
  const i1 = imagem(t1, { path: 'peca/arte-0-1.png' });
  let registro: unknown = comImagemNova(undefined, i1);
  // a pessoa muda o texto à mão (a arte segue valendo, a imagem não muda)
  const t2 = slide({ b1: 'Título 2 à mão', b2: 'Corpo' });
  assert(arteValeParaOSlide(registro, t2));
  // e pede "trocar a foto por uma praia": sai I2, e o slide de agora (T2) vai para a pilha
  const empilhado = comImagemGuardada(t2, registro);
  const i2 = { ...imagem(t2, { path: 'peca/arte-0-2.png' }), path: 'peca/inteiro-0-praia.png' };
  registro = comImagemNova(registro, i2);
  // a assinatura do slide restaurado (T2) não acha I1 (assinada com T1): era o defeito
  assertEquals(comDesfazer(registro, assinaturaDoInteiro(t2)), null);
  // pelo arquivo guardado na pilha, I1 volta, com a arte dela
  const { unidade, caminho } = semImagemGuardada(empilhado);
  assertEquals(unidade, t2);
  assertEquals(caminho, i1.path);
  const desfeito = comDesfazerNaImagem(registro, caminho!);
  assert(desfeito);
  assertEquals(desfeito.atual?.path, i1.path);
  assertEquals(arteDoRegistro(desfeito)?.path, 'peca/arte-0-1.png');
  assert(arteValeParaOSlide(desfeito, unidade as SlideDaPlanta));
  // a imagem guardada já é a atual (mudança sem imagem nova) ou saiu do histórico: nada muda
  assertEquals(comDesfazerNaImagem(comImagemNova(undefined, i1), i1.path), null);
  assertEquals(comDesfazerNaImagem(registro, 'peca/que-nao-existe.png'), null);
  // slide sem registro de imagem: a pilha não ganha o campo
  assertEquals(comImagemGuardada(t2, undefined), t2);
  assertEquals(semImagemGuardada(t2), { unidade: t2, caminho: null });
});

// ── R2 (revisão dos Lotes 60/61): a imagem da arte e a do fundo limpo são reservadas antes de gerar ──

Deno.test('comImagemReservada: a arte conta a imagem antes de gerar; processo que cai depois não gasta além do teto', () => {
  const s = slide();
  const primeira = comLeituraDaImagem(imagem(s), s, []);
  const registro = comImagemNova(undefined, primeira);
  // a primeira imagem da tentativa: imagens e vezes sobem
  const r1 = comImagemReservada(registro, primeira.path, 'arte', { primeira: true });
  assert(r1);
  assertEquals([(r1.atual as ImagemComArte).arte_imagens, (r1.atual as ImagemComArte).arte_vezes], [1, 1]);
  // o processo caiu depois de gerar: o slide segue 'pendente', mas a imagem já contou
  assertEquals((r1.atual as ImagemComArte).arte_estado, 'pendente');
  assert(arteAFazer(r1, s));
  // a segunda da mesma tentativa só soma a imagem
  const r2 = comImagemReservada(r1, primeira.path, 'arte', { primeira: false });
  assertEquals([(r2!.atual as ImagemComArte).arte_imagens, (r2!.atual as ImagemComArte).arte_vezes], [2, 1]);
  // no teto (IMAGENS_DA_ARTE_MAX): não reserva, nada é gerado, e a cadeia não volta
  assertEquals(comImagemReservada(r2, primeira.path, 'arte', { primeira: true }), null);
  assertFalse(arteAFazer(r2, s));
  // outra imagem no meio: não reserva
  assertEquals(comImagemReservada(registro, 'peca/outra.png', 'arte', { primeira: true }), null);
  // o desfecho de uma tentativa que gastou não soma de novo (a reserva já contou)
  const arte: ArteDoSlide = { path: 'peca/arte-0-9.png', largura: 1024, altura: 1280, assinatura: assinaturaDaArte(s), imagens: 1, gerado_em: 'agora' };
  const feita = comDesfechoDaArte(r1, primeira.path, { arte, gastas: 1 });
  assertEquals([(feita!.atual as ImagemComArte).arte_imagens, (feita!.atual as ImagemComArte).arte_vezes], [1, 1]);
  // a que não gerou (sem tempo, cota) conta a vez no desfecho
  const semTempo = comDesfechoDaArte(registro, primeira.path, { estado: 'sem_tempo', detalhe: 'x' });
  assertEquals([(semTempo!.atual as ImagemComArte).arte_imagens, (semTempo!.atual as ImagemComArte).arte_vezes], [0, 1]);
  // com a arte feita, não reserva mais imagem de arte
  assertEquals(comImagemReservada(feita, primeira.path, 'arte', { primeira: true }), null);
});

Deno.test('comImagemReservada: o fundo limpo reserva a imagem dele, só na arte de quando foi pedido', () => {
  const s = slide();
  const { primeira, registro, arte, elementos } = arteComElementos(s);
  const comArte = comDesfechoDaArte(registro, primeira.path, { arte, elementos });
  const r = comImagemReservada(comArte, primeira.path, 'elementos', { primeira: true, pathDaArte: arte.path });
  assert(r);
  assertEquals([(r.atual as ImagemComArte).elementos_imagens, (r.atual as ImagemComArte).elementos_vezes], [1, 1]);
  // o processo caiu depois de gerar o fundo: a imagem contou, a cadeia não gera outra (só a reserva sem IA)
  assert(elementosAFazer(r, s));
  assertEquals(comImagemReservada(r, primeira.path, 'elementos', { primeira: true, pathDaArte: arte.path }), null);
  assertEquals(comImagemReservada(comArte, primeira.path, 'elementos', { primeira: true, pathDaArte: 'peca/outra-arte.png' }), null);
  // o desfecho que gastou não soma de novo
  const feito = comDesfechoDosElementos(r, primeira.path, arte.path, { fundo_limpo: 'peca/fundo-0-9.png', gastas: 1 });
  assertEquals([(feito!.atual as ImagemComArte).elementos_imagens, (feito!.atual as ImagemComArte).elementos_vezes], [1, 1]);
});

// ── R3 (revisão dos Lotes 60/61): a arte fora da cadeia tenta de novo; em curso não começa outra ──

Deno.test('arteEmCurso: a imagem recém-gravada, a reserva recente e o fundo da arte recém-saída; o desfecho encerra', () => {
  const s = slide();
  const agora = Date.parse('2026-11-24T10:03:00.000Z');
  const primeira = comLeituraDaImagem(imagem(s), s, []); // gerado_em 10:00, arte 'pendente'
  const registro = comImagemNova(undefined, primeira);
  assert(arteEmCurso(registro, agora), 'a imagem acabou de entrar: a arte está saindo no mesmo processo');
  assertFalse(arteEmCurso(registro, agora + 8 * 60_000), 'passou o tempo do processo: caiu, pode tentar de novo');
  const reservado = comImagemReservada(registro, primeira.path, 'arte', { primeira: true, agora: '2026-11-24T10:20:00.000Z' });
  assert(arteEmCurso(reservado, Date.parse('2026-11-24T10:22:00.000Z')), 'reservou a imagem há 2 min: está gerando');
  const falhou = comDesfechoDaArte(reservado, primeira.path, { estado: 'falhou', detalhe: 'x', gastas: 1 });
  assertFalse(arteEmCurso(falhou, Date.parse('2026-11-24T10:22:00.000Z')), 'o desfecho encerra a tentativa');
  // o fundo limpo: logo depois da arte, ele está saindo no mesmo processo
  const arte: ArteDoSlide = { path: 'peca/arte-0-9.png', largura: 1024, altura: 1280, assinatura: assinaturaDaArte(s), imagens: 1, gerado_em: '2026-11-24T10:02:00.000Z' };
  const elementos = lerElementosLidos({ elementos: [el('icone', 5, 5, 10, 10)] });
  const comArte = comDesfechoDaArte(registro, primeira.path, { arte, elementos });
  assert(arteEmCurso(comArte, agora));
  assertFalse(arteEmCurso(comArte, agora + 8 * 60_000));
  const semTempo = comDesfechoDosElementos(comArte, primeira.path, arte.path, { estado: 'sem_tempo', detalhe: 'x' });
  assertFalse(arteEmCurso(semTempo, agora));
  assert(elementosAFazer(semTempo, s));
  // imagem antiga (sem arte_estado) nunca está em curso
  assertFalse(arteEmCurso(comImagemNova(undefined, imagem(s)), agora));
});

// ── A reserva sem IA (24/11/2026, teste do Lote 64: 'texto_sobrou' e fundo 'falhou') ──

Deno.test('caixasDaReservaDaArte: a caixa lida de todo texto preenchido, ou null', () => {
  const s = slide();
  const b1 = { x: 10, y: 50, l: 80, a: 15, linhas: 2 };
  const b2 = { x: 10, y: 70, l: 60, a: 5, linhas: 1 };
  assertEquals(caixasDaReservaDaArte(s, { b1, b2 }), [b1, b2]);
  assertEquals(caixasDaReservaDaArte(s, { b1 }), null, 'sem a caixa de b2, ele ficaria na arte e de novo por cima');
  assertEquals(caixasDaReservaDaArte(s, null), null);
  assertEquals(caixasDaReservaDaArte(slide({ b1: 'Só o título', b2: '' }), { b1 }), [b1]);
});

Deno.test('arteAFazer: esgotada a IA (ou com letreiro que sobrou), a reserva sem IA fica a fazer até RESERVA_VEZES_MAX', () => {
  const s = slide();
  const caixas = [
    { texto: 'O título forte', x: 10, y: 50, l: 80, a: 15, linhas: 2 },
    { texto: 'O corpo em cor', x: 10, y: 70, l: 60, a: 5, linhas: 1 },
  ];
  const primeira = comLeituraDaImagem(imagem(s), s, caixas);
  const registro = comImagemNova(undefined, primeira);
  const sobrou = comDesfechoDaArte(registro, primeira.path, { estado: 'texto_sobrou', detalhe: 'x', gastas: 0 });
  assert(arteAFazer(sobrou, s));
  // sem a leitura das caixas, nada a fazer (o aviso da tela fica)
  const semCaixas = comDesfechoDaArte(comImagemNova(undefined, comLeituraDaImagem(imagem(s), s, [])), primeira.path, { estado: 'texto_sobrou', detalhe: 'x' });
  assertFalse(arteAFazer(semCaixas, s));
  // a reserva tentada duas vezes sem sair: para
  const r1 = comDesfechoDaArte(sobrou, primeira.path, { estado: 'falhou', detalhe: 'y', reserva: true });
  assertEquals((r1?.atual as ImagemComArte).arte_reserva_vezes, 1);
  assert(arteAFazer(r1, s));
  const r2 = comDesfechoDaArte(r1, primeira.path, { estado: 'falhou', detalhe: 'y', reserva: true });
  assertFalse(arteAFazer(r2, s));
  // a reserva que sai: arte feita, com a origem marcada (só diagnóstico)
  const arte: ArteDoSlide = { path: 'peca/arte-0-r.jpg', largura: 1080, altura: 1350, assinatura: assinaturaDaArte(s), imagens: 0, gerado_em: 'agora', origem: 'reserva' };
  const feita = comDesfechoDaArte(sobrou, primeira.path, { arte, reserva: true });
  assertEquals((feita?.atual as ImagemComArte).arte_estado, 'feita');
  assertEquals((feita?.atual as ImagemComArte).arte?.origem, 'reserva');
  assert(arteValeParaOSlide(feita, s));
  assertFalse(arteAFazer(feita, s));
});

Deno.test('comDesfechoDosElementos: o fundo limpo da reserva sem IA marca a origem', () => {
  const s = slide();
  const { primeira, registro, arte, elementos } = arteComElementos(s);
  const comArte = comDesfechoDaArte(registro, primeira.path, { arte, elementos });
  const feito = comDesfechoDosElementos(comArte, primeira.path, arte.path, { fundo_limpo: 'peca/fundo-0-r.jpg', gastas: 0, reserva: true });
  assertEquals((feito?.atual as ImagemComArte).elementos_estado, 'feitos');
  assertEquals((feito?.atual as ImagemComArte).elementos_origem, 'reserva');
  assertEquals((feito?.atual as ImagemComArte).elementos_reserva_vezes, 1);
  assertEquals(arteDoRegistro(feito)?.fundo_limpo, 'peca/fundo-0-r.jpg');
  assertFalse(elementosAFazer(feito, s));
});

// ── A letra do texto escrito à mão (teste do Lote 64: "Alçadas sem dono" cresceu ao salvar) ──

Deno.test('camadasDaArte: o texto reescrito à mão, mais curto, fica com a letra do texto da imagem (não cresce)', () => {
  const antes = slide({ b1: 'Regras de alçada vagas', b2: 'O corpo' });
  const lida = { b1: { x: 10, y: 55, l: 40, a: 3, linhas: 1 }, b2: { x: 10, y: 75, l: 80, a: 5, linhas: 1 } };
  const registro = comImagemNova(undefined, imagem(antes, { textos: lida }));
  const arte = arteDoRegistro(registro)!;
  assertEquals(arte.originais, { b1: 'Regras de alçada vagas', b2: 'O corpo' });
  const original = letraDe(camadasDaArte(antes, arte).html, 'b1');
  // o texto escrito à mão e salvo: a assinatura da imagem segue com o de antes
  const depois = slide({ b1: 'Alçadas sem dono', b2: 'O corpo' });
  assert(arteValeParaOSlide(registro, depois));
  assertEquals(letraDe(camadasDaArte(depois, arte).html, 'b1'), original);
  // sem os textos de antes (imagem antiga), a letra é a que cabe no texto de agora: maior
  const { originais: _o, ...semOriginais } = arte;
  assert(letraDe(camadasDaArte(depois, semOriginais).html, 'b1') > original);
});

Deno.test('textosDaAssinatura: lê os textos da assinatura da imagem; fora do formato, null', () => {
  assertEquals(textosDaAssinatura(assinaturaDoInteiro(slide({ b1: 'A', b2: 'B' }))), { b1: 'A', b2: 'B' });
  assertEquals(textosDaAssinatura('["arte",false,"generico"]'), null);
  assertEquals(textosDaAssinatura('[[x'), null);
  assertEquals(textosDaAssinatura(undefined), null);
});

// ── Textos irmãos com a mesma letra (revisão do Lote 65, peça 90eb111f) ──

Deno.test('gruposDeIrmaos: mesma coluna ou linha (ou o mesmo cartão), com a altura de linha parecida', () => {
  const c = (id: string, left: number, top: number, width: number, height: number, linhas = 1) => ({ id, left, top, width, height, linhas });
  const grupos = gruposDeIrmaos([
    c('titulo', 80, 80, 900, 140, 2), // linha de 70: grande demais para ser irmão
    c('item1', 120, 500, 500, 40),
    c('item2', 120, 560, 300, 38), // mesma coluna (borda esquerda)
    c('valor1', 700, 502, 200, 40), // mesma linha do item1
    c('solto', 400, 1200, 300, 41), // nem coluna, nem linha, nem cartão
  ]);
  assertEquals(grupos, [['item1', 'item2', 'valor1']]);
  // dentro do mesmo cartão, mesmo sem alinhar
  const noCartao = gruposDeIrmaos([c('x', 100, 300, 200, 30), c('y', 450, 420, 150, 32)], [{ left: 80, top: 280, width: 600, height: 200 }]);
  assertEquals(noCartao, [['x', 'y']]);
});

Deno.test('camadasDaArte: irmãos na mesma coluna saem com a mesma letra (a menor) e com data-grupo', () => {
  const s = slide({ b1: 'Regras dispersas no time', b2: 'Aprovações erradas' });
  // as duas caixas lidas na mesma coluna, com a mesma altura de linha; b2 bem mais estreita
  const textos = { b1: { x: 10, y: 50, l: 60, a: 3, linhas: 1 }, b2: { x: 10, y: 56, l: 22, a: 3, linhas: 1 } };
  const c = camadasDaArte(s, { gerado_em: 'agora', textos });
  assertEquals(letraDe(c.html, 'b1'), letraDe(c.html, 'b2'));
  assert(/data-bloco="b1"[^>]*data-grupo="g1"/.test(c.html));
  assert(/data-bloco="b2"[^>]*data-grupo="g1"/.test(c.html));
  // sozinho, b1 cabia com uma letra maior
  const so = camadasDaArte(slide({ b1: 'Regras dispersas no time', b2: '' }), { gerado_em: 'agora', textos });
  assert(letraDe(so.html, 'b1') > letraDe(c.html, 'b1'));
});
